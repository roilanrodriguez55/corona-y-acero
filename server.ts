import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { ClientMessage, ServerMessage } from './shared/types.ts';
import { GameServerManager } from './server/simulation.ts';

const PORT = Number(process.env.PORT || 3000);
const isDev = process.env.NODE_ENV !== 'production';

interface ClientSession {
  ws: WebSocket;
  roomId: string | null;
  playerId: string | null;
}

const manager = new GameServerManager();
const sessions = new Map<WebSocket, ClientSession>();

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function detachFromRoom(session: ClientSession): void {
  if (!session.roomId || !session.playerId) return;
  const room = manager.rooms.get(session.roomId);
  if (room) {
    room.removeHuman(session.playerId);
  }
  session.roomId = null;
  session.playerId = null;
}

function broadcastRooms(): void {
  const payload: ServerMessage = { type: 'rooms', rooms: manager.listRooms() };
  const raw = JSON.stringify(payload);
  for (const s of sessions.values()) {
    if (s.ws.readyState === WebSocket.OPEN && !s.roomId) {
      s.ws.send(raw);
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: manager.listRooms() });
  });

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const session: ClientSession = { ws, roomId: null, playerId: null };
    sessions.set(ws, session);
    send(ws, { type: 'rooms', rooms: manager.listRooms() });

    ws.on('message', (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(data)) as ClientMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'list_rooms': {
          send(ws, { type: 'rooms', rooms: manager.listRooms() });
          break;
        }
        case 'ping': {
          send(ws, { type: 'pong', t: msg.t });
          break;
        }
        case 'create_room': {
          detachFromRoom(session);
          const room = manager.createRoom({
            name: msg.roomName,
            mode: msg.mode,
            botCountPerTeam: msg.botCountPerTeam,
            difficulty: msg.difficulty,
          });
          const player = room.addHuman(msg.playerName, msg.team, msg.classId);
          session.roomId = room.id;
          session.playerId = player.id;
          send(ws, {
            type: 'joined',
            roomId: room.id,
            playerId: player.id,
            roomName: room.name,
            mode: room.mode,
          });
          broadcastRooms();
          break;
        }
        case 'join_room': {
          const room = manager.rooms.get(msg.roomId.toUpperCase()) ?? manager.rooms.get(msg.roomId);
          if (!room) {
            send(ws, { type: 'error', message: 'Sala no encontrada.' });
            return;
          }
          if (room.getHumanCount() >= room.maxHumans) {
            send(ws, { type: 'error', message: 'La sala está llena.' });
            return;
          }
          detachFromRoom(session);
          const player = room.addHuman(msg.playerName, msg.team, msg.classId);
          session.roomId = room.id;
          session.playerId = player.id;
          send(ws, {
            type: 'joined',
            roomId: room.id,
            playerId: player.id,
            roomName: room.name,
            mode: room.mode,
          });
          broadcastRooms();
          break;
        }
        case 'leave_room': {
          detachFromRoom(session);
          send(ws, { type: 'rooms', rooms: manager.listRooms() });
          broadcastRooms();
          break;
        }
        case 'input': {
          if (!session.roomId || !session.playerId) return;
          const room = manager.rooms.get(session.roomId);
          if (room) room.setHumanInput(session.playerId, msg.input);
          break;
        }
        case 'order': {
          if (!session.roomId || !session.playerId) return;
          const room = manager.rooms.get(session.roomId);
          if (room) room.setOrder(session.playerId, msg.order);
          break;
        }
        case 'set_loadout': {
          if (!session.roomId || !session.playerId) return;
          const room = manager.rooms.get(session.roomId);
          if (room) room.setLoadout(session.playerId, msg.team, msg.classId);
          break;
        }
        case 'set_bots': {
          if (!session.roomId) return;
          const room = manager.rooms.get(session.roomId);
          if (room) room.setBotsConfig(msg.botCountPerTeam, msg.difficulty);
          broadcastRooms();
          break;
        }
        case 'restart_round': {
          if (!session.roomId) return;
          const room = manager.rooms.get(session.roomId);
          if (room) room.requestRestartRound();
          break;
        }
      }
    });

    ws.on('close', () => {
      detachFromRoom(session);
      sessions.delete(ws);
      broadcastRooms();
    });
  });

  // Authoritative 30Hz physics/combat loop; broadcast snapshots at 20Hz
  const SIM_HZ = 30;
  const SIM_DT = 1 / SIM_HZ;
  let lastTime = Date.now();
  let broadcastCounter = 0;

  setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    manager.stepAll(Math.max(SIM_DT * 0.5, dt));

    broadcastCounter++;
    if (broadcastCounter >= 1) {
      broadcastCounter = 0;
      const roomPayloads = new Map<string, string>();
      for (const s of sessions.values()) {
        if (!s.roomId || s.ws.readyState !== WebSocket.OPEN) continue;
        let payload = roomPayloads.get(s.roomId);
        if (!payload) {
          const room = manager.rooms.get(s.roomId);
          if (!room) continue;
          const msg: ServerMessage = { type: 'snapshot', snapshot: room.buildSnapshot() };
          payload = JSON.stringify(msg);
          roomPayloads.set(s.roomId, payload);
        }
        s.ws.send(payload);
      }
    }
  }, Math.round(1000 / SIM_HZ));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Corona y Acero server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
