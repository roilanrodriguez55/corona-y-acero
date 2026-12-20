import type {
  BotDifficulty,
  ClientInputState,
  ClientMessage,
  GameMode,
  RoomSummary,
  ServerMessage,
  SquadOrder,
  TeamId,
  UnitClassId,
  WorldSnapshot,
} from '../../shared/types';

export interface NetCallbacks {
  onStatus: (connected: boolean) => void;
  onRooms: (rooms: RoomSummary[]) => void;
  onJoined: (info: { roomId: string; playerId: string; roomName: string; mode: GameMode }) => void;
  onSnapshot: (snapshot: WorldSnapshot) => void;
  onError: (message: string) => void;
  onPing: (ms: number) => void;
}

export class GameNetClient {
  private ws: WebSocket | null = null;
  private cb: NetCallbacks;
  private reconnectTimer = 0;
  private pingTimer = 0;
  private disposed = false;

  constructor(callbacks: NetCallbacks) {
    this.cb = callbacks;
    this.connect();
  }

  private connect(): void {
    if (this.disposed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.cb.onStatus(true);
      this.send({ type: 'list_rooms' });
      window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping', t: performance.now() });
      }, 3000);
    };

    ws.onmessage = (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'rooms':
          this.cb.onRooms(msg.rooms);
          break;
        case 'joined':
          this.cb.onJoined({
            roomId: msg.roomId,
            playerId: msg.playerId,
            roomName: msg.roomName,
            mode: msg.mode,
          });
          break;
        case 'snapshot':
          this.cb.onSnapshot(msg.snapshot);
          break;
        case 'error':
          this.cb.onError(msg.message);
          break;
        case 'pong':
          this.cb.onPing(Math.max(1, Math.round(performance.now() - msg.t)));
          break;
      }
    };

    ws.onclose = () => {
      this.cb.onStatus(false);
      window.clearInterval(this.pingTimer);
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1600);
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public listRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  public createRoom(params: {
    roomName: string;
    mode: GameMode;
    botCountPerTeam: number;
    difficulty: BotDifficulty;
    playerName: string;
    team: TeamId;
    classId: UnitClassId;
  }): void {
    this.send({ type: 'create_room', ...params });
  }

  public joinRoom(params: {
    roomId: string;
    playerName: string;
    team: TeamId;
    classId: UnitClassId;
  }): void {
    this.send({ type: 'join_room', ...params });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  public sendInput(input: ClientInputState): void {
    this.send({ type: 'input', input });
  }

  public sendOrder(order: SquadOrder): void {
    this.send({ type: 'order', order });
  }

  public setLoadout(team: TeamId, classId: UnitClassId): void {
    this.send({ type: 'set_loadout', team, classId });
  }

  public setBots(botCountPerTeam: number, difficulty: BotDifficulty): void {
    this.send({ type: 'set_bots', botCountPerTeam, difficulty });
  }

  public restartRound(): void {
    this.send({ type: 'restart_round' });
  }

  public dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.reconnectTimer);
    window.clearInterval(this.pingTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
