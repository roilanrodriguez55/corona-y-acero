import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Swords,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BotDifficulty,
  GameMode,
  KillFeedItem,
  RoomSummary,
  SquadOrder,
  TeamId,
  UNIT_CLASSES,
  UnitClassId,
  WEAPON_SPECS,
  WorldSnapshot,
} from '../shared/types';
import { CombatReticle } from './components/CombatReticle';
import { GameNetClient } from './game/net';
import { BattlefieldRenderer, HudFrameData } from './game/renderer';

const MODE_LABELS: Record<GameMode, string> = {
  skirmish: 'Batalla campal',
  duel: 'Duelo 1v1',
  banner: 'Estandarte',
};

const DIFF_LABELS: Record<BotDifficulty, string> = {
  recruit: 'Recluta',
  veteran: 'Veterano',
  champion: 'Campeón',
};

const ORDER_ITEMS: Array<{ id: SquadOrder; key: string; label: string }> = [
  { id: 'charge', key: 'F1', label: 'Cargar' },
  { id: 'follow', key: 'F2', label: 'Seguir' },
  { id: 'shieldwall', key: 'F3', label: 'Muro' },
  { id: 'skirmish', key: 'F4', label: 'Dispersar' },
];

const CLASS_ORDER: UnitClassId[] = ['knight', 'vanguard', 'spearman', 'archer'];

function formatClock(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<BattlefieldRenderer | null>(null);
  const netRef = useRef<GameNetClient | null>(null);

  const [connected, setConnected] = useState(false);
  const [pingMs, setPingMs] = useState(0);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Lobby form state
  const [lobbyTab, setLobbyTab] = useState<'solo' | 'multi'>('solo');
  const [playerName, setPlayerName] = useState(() => localStorage.getItem('cy_name') || 'Roldán');
  const [roomName, setRoomName] = useState('Colina del Rey');
  const [selectedMode, setSelectedMode] = useState<GameMode>('skirmish');
  const [selectedTeam, setSelectedTeam] = useState<TeamId>('valoria');
  const [selectedClass, setSelectedClass] = useState<UnitClassId>('knight');
  const [botCount, setBotCount] = useState(5);
  const [difficulty, setDifficulty] = useState<BotDifficulty>('veteran');
  const [joinCode, setJoinCode] = useState('');

  // Match state
  const [inMatch, setInMatch] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [hud, setHud] = useState<HudFrameData | null>(null);
  const [killFeed, setKillFeed] = useState<KillFeedItem[]>([]);
  const [muted, setMuted] = useState(false);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleKillFeed = useCallback((item: KillFeedItem) => {
    setKillFeed((prev) => [item, ...prev].slice(0, 5));
  }, []);

  useEffect(() => {
    localStorage.setItem('cy_name', playerName);
  }, [playerName]);

  // Prune old kill feed entries
  useEffect(() => {
    if (!inMatch) return;
    const t = window.setInterval(() => {
      const now = performance.now();
      setKillFeed((prev) => prev.filter((k) => now - k.time < 6500));
    }, 1000);
    return () => window.clearInterval(t);
  }, [inMatch]);

  // Initialize WebSocket client & Three.js engine once
  useEffect(() => {
    if (!mountRef.current) return;

    const net = new GameNetClient({
      onStatus: setConnected,
      onRooms: setRooms,
      onJoined: (info) => {
        setErrorMsg(null);
        setRoomId(info.roomId);
        setPlayerId(info.playerId);
        setInMatch(true);
        setKillFeed([]);
        rendererRef.current?.setSessionState(true, info.playerId, info.mode);
        rendererRef.current?.audio.unlock();
        rendererRef.current?.audio.playWarHorn(0.18);
      },
      onSnapshot: (snap) => {
        setSnapshot(snap);
        rendererRef.current?.pushSnapshot(snap);
      },
      onError: (msg) => {
        setErrorMsg(msg);
        window.setTimeout(() => setErrorMsg(null), 4000);
      },
      onPing: setPingMs,
    });
    netRef.current = net;

    const engine = new BattlefieldRenderer(mountRef.current, {
      onSendInput: (input) => net.sendInput(input),
      onOrderKey: (order) => net.sendOrder(order),
      onHudUpdate: (data) => setHud(data),
      onKillFeed: handleKillFeed,
      onToggleScoreboard: setShowScoreboard,
    });
    rendererRef.current = engine;

    return () => {
      engine.dispose();
      net.dispose();
      rendererRef.current = null;
      netRef.current = null;
    };
  }, [handleKillFeed]);

  const startSoloWithBots = () => {
    rendererRef.current?.audio.unlock();
    netRef.current?.createRoom({
      roomName: selectedMode === 'duel' ? 'Duelo de Honor' : 'Escaramuza con Bots',
      mode: selectedMode,
      botCountPerTeam: selectedMode === 'duel' ? 1 : botCount,
      difficulty,
      playerName: playerName.trim() || 'Roldán',
      team: selectedTeam,
      classId: selectedClass,
    });
  };

  const createMultiRoom = () => {
    rendererRef.current?.audio.unlock();
    netRef.current?.createRoom({
      roomName: roomName.trim() || 'Colina del Rey',
      mode: selectedMode,
      botCountPerTeam: selectedMode === 'duel' ? 1 : botCount,
      difficulty,
      playerName: playerName.trim() || 'Roldán',
      team: selectedTeam,
      classId: selectedClass,
    });
  };

  const joinExistingRoom = (id: string) => {
    rendererRef.current?.audio.unlock();
    netRef.current?.joinRoom({
      roomId: id.trim(),
      playerName: playerName.trim() || 'Roldán',
      team: selectedTeam,
      classId: selectedClass,
    });
  };

  const leaveMatch = () => {
    netRef.current?.leaveRoom();
    rendererRef.current?.setSessionState(false, null);
    setInMatch(false);
    setPlayerId(null);
    setRoomId(null);
    setSnapshot(null);
    setHud(null);
    setShowScoreboard(false);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    rendererRef.current?.audio.setMuted(next);
  };

  const copyRoomCode = async () => {
    if (!roomId) return;
    try {
      await navigator.clipboard.writeText(roomId);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const activeOrder = useMemo<SquadOrder>(() => {
    if (!snapshot || !hud?.player) return 'charge';
    return hud.player.team === 'valoria' ? snapshot.valoriaOrder : snapshot.carmesiOrder;
  }, [snapshot, hud?.player]);

  const sortedValoria = useMemo(
    () =>
      (snapshot?.entities ?? [])
        .filter((e) => e.team === 'valoria')
        .sort((a, b) => b.score - a.score),
    [snapshot?.entities],
  );
  const sortedCarmesi = useMemo(
    () =>
      (snapshot?.entities ?? [])
        .filter((e) => e.team === 'carmesi')
        .sort((a, b) => b.score - a.score),
    [snapshot?.entities],
  );

  const player = hud?.player ?? null;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#1b1a17] text-[#f3efe6]">
      {/* Dedicated Three.js WebGL Mount (never re-rendered by React HUD updates) */}
      <div ref={mountRef} className="fixed inset-0 z-0 h-full w-full" />

      {/* Error Toast */}
      {errorMsg && (
        <div className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded border border-[#c9534b]/60 bg-[#2b1412]/95 px-4 py-2 text-sm text-[#fde2df]">
          {errorMsg}
        </div>
      )}

      {/* ============== LOBBY OVERLAY ============== */}
      {!inMatch && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-gradient-to-b from-[#161411]/60 via-[#161411]/45 to-[#161411]/75 p-4">
          <div className="flex w-full max-w-[960px] flex-col overflow-hidden rounded-lg border border-[#d6b87a]/25 bg-[#171512]/92 shadow-2xl md:flex-row">
            {/* Left Column: Title, Player Identity & Loadout */}
            <div className="flex flex-1 flex-col justify-between gap-6 border-b border-white/10 p-6 md:border-b-0 md:border-r md:p-8">
              <div>
                <p className="text-xs font-medium tracking-wider text-[#d6b87a]">
                  {connected ? `Servidor conectado · ${pingMs} ms` : 'Conectando al servidor...'}
                </p>
                <h1 className="font-display mt-2 text-4xl font-bold tracking-tight text-[#f7f2e7] md:text-[42px]">
                  Corona y Acero
                </h1>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-[#cfc8ba]">
                  Combate medieval en tiempo real con ataques y bloqueos en cuatro direcciones,
                  contragolpe maestro, caballería y órdenes de escuadrón.
                </p>
              </div>

              <div className="space-y-5">
                {/* Player Name & Team */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-[#cfc8ba]">Nombre de guerrero</span>
                    <input
                      type="text"
                      maxLength={18}
                      value={playerName}
                      onChange={(e) => setPlayerName(e.target.value)}
                      className="w-full rounded border border-white/15 bg-[#0f0e0c] px-3 py-2 text-sm text-[#f3efe6] outline-none transition-colors focus:border-[#d6b87a]"
                      placeholder="Roldán"
                    />
                  </label>
                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-[#cfc8ba]">Facción</span>
                    <div className="grid grid-cols-2 gap-1 rounded border border-white/10 bg-[#0f0e0c] p-1">
                      <button
                        type="button"
                        onClick={() => setSelectedTeam('valoria')}
                        className={`rounded px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          selectedTeam === 'valoria'
                            ? 'bg-[#214585] text-[#f7f2e7]'
                            : 'text-[#bdb6a7] hover:text-white'
                        }`}
                      >
                        Valoria
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTeam('carmesi')}
                        className={`rounded px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          selectedTeam === 'carmesi'
                            ? 'bg-[#862323] text-[#f7f2e7]'
                            : 'text-[#bdb6a7] hover:text-white'
                        }`}
                      >
                        Carmesí
                      </button>
                    </div>
                  </div>
                </div>

                {/* Class Loadout Picker */}
                <div>
                  <span className="mb-2 block text-xs font-medium text-[#cfc8ba]">Clase y armamento</span>
                  <div className="grid grid-cols-2 gap-2">
                    {CLASS_ORDER.map((cid) => {
                      const spec = UNIT_CLASSES[cid];
                      const active = selectedClass === cid;
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => setSelectedClass(cid)}
                          className={`rounded border px-3 py-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#d6b87a] bg-[#2a251c]'
                              : 'border-white/10 bg-[#12100e] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between text-sm font-semibold text-[#f3efe6]">
                            <span>{spec.name}</span>
                            <span className="text-[11px] font-normal text-[#d6b87a] tabular-nums">
                              {spec.maxHp} HP
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-[#b9b2a3]">{spec.subtitle}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Solo con Bots / Multijugador Salas */}
            <div className="flex w-full flex-col justify-between gap-5 p-6 md:w-[390px] md:p-8">
              <div>
                {/* Segmented Mode Tabs */}
                <div className="grid grid-cols-2 gap-1 rounded border border-white/10 bg-[#0f0e0c] p-1">
                  <button
                    type="button"
                    onClick={() => setLobbyTab('solo')}
                    className={`rounded px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      lobbyTab === 'solo'
                        ? 'bg-[#d6b87a] text-[#171512]'
                        : 'text-[#cfc8ba] hover:text-white'
                    }`}
                  >
                    Solo con bots
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLobbyTab('multi');
                      netRef.current?.listRooms();
                    }}
                    className={`rounded px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      lobbyTab === 'multi'
                        ? 'bg-[#d6b87a] text-[#171512]'
                        : 'text-[#cfc8ba] hover:text-white'
                    }`}
                  >
                    Multijugador
                  </button>
                </div>

                {/* Common Match Settings */}
                <div className="mt-5 space-y-4">
                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-[#cfc8ba]">Modo de batalla</span>
                    <div className="grid grid-cols-3 gap-1 rounded border border-white/10 bg-[#0f0e0c] p-1">
                      {(['skirmish', 'duel', 'banner'] as GameMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSelectedMode(m)}
                          className={`rounded px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            selectedMode === m
                              ? 'bg-[#2c2720] text-[#f3efe6]'
                              : 'text-[#a8a092] hover:text-white'
                          }`}
                        >
                          {MODE_LABELS[m]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {lobbyTab === 'solo' ? (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#cfc8ba]">
                            <span>Bots / equipo</span>
                            <span className="tabular-nums text-[#d6b87a]">
                              {selectedMode === 'duel' ? 1 : botCount}
                            </span>
                          </span>
                          <input
                            type="range"
                            min={1}
                            max={8}
                            disabled={selectedMode === 'duel'}
                            value={selectedMode === 'duel' ? 1 : botCount}
                            onChange={(e) => setBotCount(Number(e.target.value))}
                            className="w-full accent-[#d6b87a]"
                          />
                        </label>
                        <div>
                          <span className="mb-1.5 block text-xs font-medium text-[#cfc8ba]">Nivel IA</span>
                          <select
                            value={difficulty}
                            onChange={(e) => setDifficulty(e.target.value as BotDifficulty)}
                            className="w-full rounded border border-white/15 bg-[#0f0e0c] px-2.5 py-1.5 text-xs text-[#f3efe6] outline-none focus:border-[#d6b87a]"
                          >
                            <option value="recruit">Recluta</option>
                            <option value="veteran">Veterano</option>
                            <option value="champion">Campeón</option>
                          </select>
                        </div>
                      </div>

                      <p className="border-t border-white/10 pt-3 text-xs leading-relaxed text-[#b2aa9c]">
                        Inicia una sala privada instantánea contra bots tácticos. También puedes
                        compartir el código de sala si un amigo quiere unirse a mitad de batalla.
                      </p>
                    </>
                  ) : (
                    <>
                      {/* Join by Code */}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={joinCode}
                          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                          placeholder="Código de sala (ej. VALORIA-1)"
                          className="min-w-0 flex-1 rounded border border-white/15 bg-[#0f0e0c] px-3 py-1.5 text-xs text-[#f3efe6] outline-none focus:border-[#d6b87a]"
                        />
                        <button
                          type="button"
                          onClick={() => joinCode.trim() && joinExistingRoom(joinCode)}
                          className="rounded border border-white/15 bg-[#25211b] px-3 py-1.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#312b23] whitespace-nowrap"
                        >
                          Unirse
                        </button>
                      </div>

                      {/* Room list */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-xs text-[#cfc8ba]">
                          <span>Salas activas</span>
                          <button
                            type="button"
                            onClick={() => netRef.current?.listRooms()}
                            className="flex items-center gap-1 text-[#d6b87a] hover:underline"
                          >
                            <RefreshCw className="h-3 w-3" /> Actualizar
                          </button>
                        </div>
                        <div className="scroll-subtle max-h-44 space-y-1.5 overflow-y-auto pr-1">
                          {rooms.length === 0 ? (
                            <p className="py-4 text-center text-xs text-[#8f887b]">No hay salas disponibles</p>
                          ) : (
                            rooms.map((r) => (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => joinExistingRoom(r.id)}
                                className="flex w-full items-center justify-between rounded border border-white/10 bg-[#12100e] px-3 py-2 text-left transition-colors hover:border-[#d6b87a]/60"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-semibold text-[#f3efe6]">{r.name}</div>
                                  <div className="text-[11px] text-[#a69e90]">
                                    {MODE_LABELS[r.mode]} · {r.id} · IA {DIFF_LABELS[r.difficulty]}
                                  </div>
                                </div>
                                <div className="ml-3 shrink-0 text-right text-[11px] text-[#d6b87a] tabular-nums">
                                  <Users className="mr-1 inline h-3 w-3" />
                                  {r.humanCount}/{r.maxHumans}
                                  <div className="text-[#9e9688]">+{r.botCountPerTeam * 2} bots</div>
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Create Room name */}
                      <div className="flex gap-2 border-t border-white/10 pt-3">
                        <input
                          type="text"
                          maxLength={28}
                          value={roomName}
                          onChange={(e) => setRoomName(e.target.value)}
                          placeholder="Nombre de tu sala"
                          className="min-w-0 flex-1 rounded border border-white/15 bg-[#0f0e0c] px-3 py-1.5 text-xs text-[#f3efe6] outline-none focus:border-[#d6b87a]"
                        />
                        <button
                          type="button"
                          onClick={createMultiRoom}
                          disabled={!connected}
                          className="flex items-center gap-1 rounded border border-[#d6b87a]/50 bg-[#2a241b] px-3 py-1.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#383024] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Plus className="h-3.5 w-3.5" /> Crear
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={!connected}
                onClick={lobbyTab === 'solo' ? startSoloWithBots : () => (rooms[0] ? joinExistingRoom(rooms[0].id) : createMultiRoom())}
                className="flex w-full items-center justify-center gap-2 rounded bg-[#d6b87a] px-5 py-3 text-sm font-bold text-[#171512] transition-colors hover:bg-[#e2c78d] disabled:opacity-50"
              >
                <Swords className="h-4 w-4" />
                {lobbyTab === 'solo' ? 'Entrar al combate' : 'Unirse a la batalla'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============== ACTIVE IN-GAME HUD ============== */}
      {inMatch && snapshot && (
        <>
          {/* World-space projected nameplate markers */}
          <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
            {hud?.markers.map((m) => (
              <div
                key={m.id}
                className="absolute -translate-x-1/2 -translate-y-full text-center"
                style={{ left: `${m.screenX}%`, top: `${m.screenY}%` }}
              >
                <div
                  className="text-[10px] font-semibold leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                  style={{ color: m.team === 'valoria' ? '#93c5fd' : '#fca5a5' }}
                >
                  {m.name}
                </div>
                <div className="mx-auto mt-0.5 h-[3px] w-10 overflow-hidden rounded-sm bg-black/65">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(0, Math.min(100, m.hpRatio * 100))}%`,
                      backgroundColor: m.team === 'valoria' ? '#3b82f6' : '#dc2626',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Center Directional Combat Reticle */}
          {player && player.combatState !== 'dead' && hud && (
            <CombatReticle
              attackDir={hud.attackDir}
              blockDir={hud.blockDir}
              incomingDir={hud.incomingDir}
              incomingUrgency={hud.incomingUrgency}
              combatState={player.combatState}
              localChargeRatio={hud.localChargeRatio}
              weapon={player.weapon}
              classId={player.classId}
              arrows={player.arrows}
              bowZooming={hud.bowZooming}
              couchedReady={Boolean(player.couchedReady)}
              riposteReady={Boolean(player.riposteReady)}
              feedback={hud.combatFeedback}
            />
          )}

          {/* Top-Center Compact Battle Score Bar */}
          <div className="pointer-events-auto fixed left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-4 rounded border border-[#d6b87a]/25 bg-[#161411]/88 px-4 py-2">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold text-[#93c5fd]">Valoria</span>
              <span className="text-base font-bold text-[#f3efe6] tabular-nums">
                {snapshot.mode === 'duel' ? snapshot.valoriaScore : snapshot.valoriaTickets}
              </span>
            </div>

            <div className="border-x border-white/10 px-3 text-center">
              <div className="font-display text-sm font-semibold text-[#f3efe6] tabular-nums">
                {formatClock(snapshot.roundTimer)}
              </div>
              <div className="text-[10px] text-[#bdb5a5]">
                Ronda {snapshot.round} · {MODE_LABELS[snapshot.mode]}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-base font-bold text-[#f3efe6] tabular-nums">
                {snapshot.mode === 'duel' ? snapshot.carmesiScore : snapshot.carmesiTickets}
              </span>
              <span className="text-xs font-semibold text-[#fca5a5]">Carmesí</span>
            </div>
          </div>

          {/* Top-Left Room Code & Connection */}
          <div className="fixed left-4 top-4 z-30 flex items-center gap-2 rounded border border-white/10 bg-[#161411]/82 px-3 py-1.5 text-xs text-[#d7d0c2]">
            <span className="font-semibold text-[#f3efe6]">{snapshot.roomId}</span>
            <button
              type="button"
              onClick={copyRoomCode}
              title="Copiar código para invitar"
              className="text-[#d6b87a] hover:text-[#f0d397]"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {copiedCode && <span className="text-[10px] text-[#d6b87a]">Copiado</span>}
            <span className="text-white/25">·</span>
            <span className="tabular-nums text-[#b2aa9c]">{pingMs} ms</span>
          </div>

          {/* Top-Right Actions & Kill Feed */}
          <div className="fixed right-4 top-4 z-30 flex flex-col items-end gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => rendererRef.current?.toggleCameraMode()}
                title="Cambiar cámara (V)"
                className="flex items-center gap-1 rounded border border-white/10 bg-[#161411]/85 px-2.5 py-1.5 text-xs text-[#e6dfd1] hover:border-[#d6b87a]/50"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{hud?.cameraMode === 'first' ? '1ª' : '3ª'}</span>
              </button>
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? 'Activar sonido' : 'Silenciar'}
                className="rounded border border-white/10 bg-[#161411]/85 p-1.5 text-[#e6dfd1] hover:border-[#d6b87a]/50"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setShowScoreboard((v) => !v)}
                className="rounded border border-white/10 bg-[#161411]/85 px-2.5 py-1.5 text-xs text-[#e6dfd1] hover:border-[#d6b87a]/50"
              >
                Tabla
              </button>
              <button
                type="button"
                onClick={leaveMatch}
                title="Salir al menú"
                className="rounded border border-white/10 bg-[#161411]/85 p-1.5 text-[#fca5a5] hover:border-[#f87171]/60"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Minimal Kill Feed */}
            <div className="pointer-events-none flex flex-col items-end gap-1">
              {killFeed.map((k) => (
                <div
                  key={k.id}
                  className="rounded bg-[#161411]/78 px-2.5 py-1 text-[11px] font-medium"
                >
                  <span style={{ color: k.attackerTeam === 'valoria' ? '#93c5fd' : '#fca5a5' }}>
                    {k.attackerName}
                  </span>
                  <span className="mx-1.5 text-[#9e9688]">{k.weapon}</span>
                  <span style={{ color: k.targetTeam === 'valoria' ? '#93c5fd' : '#fca5a5' }}>
                    {k.targetName}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Banner Capture Bar (only in Banner mode) */}
          {snapshot.mode === 'banner' && (
            <div className="pointer-events-none fixed left-1/2 top-20 z-20 w-56 -translate-x-1/2 text-center">
              <div className="mb-1 text-[10px] font-medium text-[#e6dfd1] drop-shadow">
                Control del estandarte central
              </div>
              <div className="relative h-2 w-full overflow-hidden rounded-sm border border-white/15 bg-black/60">
                <div
                  className="absolute top-0 h-full transition-transform duration-150"
                  style={{
                    left: '50%',
                    width: '50%',
                    transformOrigin: snapshot.bannerProgress >= 0 ? 'left center' : 'right center',
                    transform:
                      snapshot.bannerProgress >= 0
                        ? `scaleX(${snapshot.bannerProgress})`
                        : `translateX(-100%) scaleX(${Math.abs(snapshot.bannerProgress)})`,
                    backgroundColor: snapshot.bannerProgress >= 0 ? '#3b82f6' : '#dc2626',
                  }}
                />
                <div className="absolute left-1/2 top-0 h-full w-px bg-white/70" />
              </div>
            </div>
          )}

          {/* Pointer-lock hint (only when not locked & alive) */}
          {player && player.combatState !== 'dead' && !hud?.pointerLocked && (
            <div className="pointer-events-none fixed left-1/2 top-28 z-20 -translate-x-1/2 rounded bg-[#161411]/75 px-3 py-1 text-[11px] text-[#d9d0be]">
              Haz clic en el campo para fijar la mira y apuntar con el ratón
            </div>
          )}

          {/* Bottom-Left Vital Bars & Unit Weapon Kit */}
          {player && (
            <div className="fixed bottom-5 left-5 z-30 w-64 space-y-2 rounded border border-white/10 bg-[#161411]/88 p-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-1 text-[11px]">
                <span className="font-semibold tracking-wide text-[#d6b87a]">
                  {UNIT_CLASSES[player.classId].name}
                </span>
                <span className="tabular-nums text-[#b8b0a1]">
                  {player.weapon === 'bow' ? `${player.arrows} flechas` : `${player.stamina} vigor`}
                </span>
              </div>

              {/* HP */}
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#e6dfd1]">Salud</span>
                  <span className="tabular-nums text-[#f3efe6]">
                    {player.hp}/{player.maxHp}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-sm bg-black/60">
                  <div
                    className="h-full bg-[#b93832]"
                    style={{ width: `${(player.hp / Math.max(1, player.maxHp)) * 100}%` }}
                  />
                </div>
              </div>

              {/* Shield durability (when class carries a shield) */}
              {player.shieldMaxHp > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1 text-[#d1cabd]">
                      <Shield className="h-3 w-3 text-[#d6b87a]" /> Escudo
                    </span>
                    <span className="tabular-nums text-[#d6b87a]">
                      {player.shieldHp}/{player.shieldMaxHp}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-black/60">
                    <div
                      className="h-full bg-[#d6b87a]"
                      style={{ width: `${(player.shieldHp / Math.max(1, player.shieldMaxHp)) * 100}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Horse stats when mounted */}
              {player.mounted && (
                <div className="flex items-center justify-between border-t border-white/10 pt-1.5 text-[11px] text-[#cfc8ba]">
                  <span>Montura · {player.horseHp} HP</span>
                  <span
                    className={`tabular-nums ${
                      player.couchedReady ? 'font-semibold text-[#fde047]' : 'text-[#d6b87a]'
                    }`}
                  >
                    {player.couchedReady ? 'Carga lista' : `${Math.abs(player.horseSpeed).toFixed(1)} m/s`}
                  </span>
                </div>
              )}

              {/* 1 / 2 Weapon Slot Switcher */}
              <div className="grid grid-cols-2 gap-1 border-t border-white/10 pt-1.5">
                {[UNIT_CLASSES[player.classId].primary, UNIT_CLASSES[player.classId].secondary].map((wk, idx) => {
                  const active = player.activeSlot === idx;
                  return (
                    <button
                      key={`${wk}-${idx}`}
                      type="button"
                      onClick={() => rendererRef.current?.setActiveSlot(idx as 0 | 1)}
                      className={`truncate rounded px-2 py-1 text-left text-[10px] font-medium transition-colors ${
                        active
                          ? 'bg-[#d6b87a]/20 text-[#f3efe6] ring-1 ring-[#d6b87a]/55'
                          : 'bg-black/35 text-[#9e9688] hover:text-[#dfd8ca]'
                      }`}
                    >
                      <span className="mr-1 text-[#d6b87a]">{idx + 1}.</span>
                      {WEAPON_SPECS[wk].name}
                    </button>
                  );
                })}
              </div>

              {/* Compact unit-specific tactical reminder */}
              <div className="text-[10px] leading-snug text-[#a9a192]">
                {player.classId === 'knight' && 'Pulsa 2 + galope para lanza en ristre.'}
                {player.classId === 'vanguard' && 'Tajo doble lateral; para y contraataca.'}
                {player.classId === 'spearman' && 'Bloquea o pica para frenar cargas a caballo.'}
                {player.classId === 'archer' && 'Clic der. zoom · Cabeza = daño crítico.'}
              </div>
            </div>
          )}

          {/* Bottom-Center Collapsible Squad Orders Dock (Mount & Blade F1-F4) */}
          <div className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center">
            <button
              type="button"
              onClick={() => setDockOpen((v) => !v)}
              className="mb-1 flex items-center gap-1 rounded-t border border-b-0 border-white/15 bg-[#161411]/88 px-3 py-0.5 text-[10px] font-medium text-[#cfc8ba] hover:text-white"
            >
              {dockOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
              Órdenes
            </button>
            {dockOpen && (
              <div className="flex items-center gap-1.5 rounded border border-[#d6b87a]/20 bg-[#161411]/90 p-1.5">
                {ORDER_ITEMS.map((o) => {
                  const isActive = activeOrder === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => netRef.current?.sendOrder(o.id)}
                      className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#d6b87a] text-[#171512]'
                          : 'bg-[#23201b] text-[#e6dfd1] hover:bg-[#312c24]'
                      }`}
                    >
                      <span className={`mr-1.5 text-[10px] ${isActive ? 'text-[#3a311f]' : 'text-[#d6b87a]'}`}>
                        {o.key}
                      </span>
                      {o.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom-Right Compact Keybind Helper */}
          <div className="fixed bottom-5 right-5 z-30 flex flex-col items-end gap-2">
            {showHelp && (
              <div className="w-60 space-y-1 rounded border border-white/10 bg-[#161411]/92 p-3 text-[11px] leading-relaxed text-[#d7d0c2]">
                <div className="mb-1 font-semibold text-[#d6b87a]">Controles medievales</div>
                <div>WASD · Moverse / Galopar</div>
                <div>Ratón / Flechas · Dirección de golpe</div>
                <div>Clic izq. · Cargar golpe o tensar arco</div>
                <div>Clic der. · Bloquear / Amagar / Zoom (arco)</div>
                <div>E · Patada o golpe con escudo</div>
                <div>F · Montar / Desmontar caballo</div>
                <div>Q o 1/2 · Cambiar arma</div>
                <div>V · Cámara 3ª / 1ª persona</div>
                <div>F1–F4 · Órdenes al escuadrón</div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              className="rounded border border-white/10 bg-[#161411]/86 px-3 py-1.5 text-xs font-medium text-[#d7d0c2] hover:border-[#d6b87a]/50"
            >
              {showHelp ? 'Ocultar controles' : 'Controles'}
            </button>
          </div>

          {/* Respawn Banner */}
          {player && player.combatState === 'dead' && snapshot.phase === 'active' && (
            <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center bg-black/35">
              <div className="rounded border border-[#c9534b]/40 bg-[#181512]/90 px-6 py-4 text-center">
                <div className="font-display text-2xl font-bold text-[#fca5a5]">Has caído en batalla</div>
                <p className="mt-1 text-xs text-[#cfc8ba] tabular-nums">
                  {snapshot.mode === 'duel'
                    ? 'Esperando al final del duelo...'
                    : `Regreso en ${player.respawnTimer.toFixed(1)} s`}
                </p>
              </div>
            </div>
          )}

          {/* Round End Overlay */}
          {snapshot.phase === 'round_end' && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
              <div className="w-full max-w-md rounded-lg border border-[#d6b87a]/40 bg-[#181512]/95 p-6 text-center">
                <div className="text-xs font-medium tracking-wider text-[#d6b87a]">
                  Fin de la ronda {snapshot.round}
                </div>
                <h2 className="font-display mt-2 text-3xl font-bold text-[#f7f2e7]">
                  {snapshot.winner === 'valoria'
                    ? 'Victoria de Valoria'
                    : snapshot.winner === 'carmesi'
                    ? 'Victoria Carmesí'
                    : 'Empate en el campo'}
                </h2>
                <div className="mt-3 flex items-center justify-center gap-6 text-sm tabular-nums">
                  <span className="text-[#93c5fd]">Valoria · {snapshot.valoriaScore}</span>
                  <span className="text-[#fca5a5]">Carmesí · {snapshot.carmesiScore}</span>
                </div>
                <p className="mt-4 text-xs text-[#b5ad9e] tabular-nums">
                  Siguiente ronda en {snapshot.phaseTimer.toFixed(1)} s
                </p>
                <div className="mt-5 flex justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => netRef.current?.restartRound()}
                    className="rounded bg-[#d6b87a] px-4 py-2 text-xs font-bold text-[#171512] hover:bg-[#e4ca90]"
                  >
                    Siguiente ronda
                  </button>
                  <button
                    type="button"
                    onClick={leaveMatch}
                    className="rounded border border-white/15 bg-[#25211c] px-4 py-2 text-xs font-semibold text-[#e6dfd1] hover:bg-[#322d26]"
                  >
                    Volver al menú
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Scoreboard / Loadout Switch Modal (Tab) */}
          {showScoreboard && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4">
              <div className="w-full max-w-3xl rounded-lg border border-[#d6b87a]/30 bg-[#171512]/96 p-6">
                <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h3 className="font-display text-xl font-bold text-[#f7f2e7]">{snapshot.roomName}</h3>
                    <p className="text-xs text-[#b2aa9c]">
                      Sala {snapshot.roomId} · {MODE_LABELS[snapshot.mode]} · IA {DIFF_LABELS[snapshot.difficulty]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScoreboard(false)}
                    className="rounded border border-white/15 px-3 py-1 text-xs text-[#e6dfd1] hover:bg-white/10"
                  >
                    Cerrar
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {[
                    { title: 'Reino de Valoria', color: '#93c5fd', list: sortedValoria },
                    { title: 'Clan Carmesí', color: '#fca5a5', list: sortedCarmesi },
                  ].map((group) => (
                    <div key={group.title}>
                      <div className="mb-2 flex items-center justify-between text-xs font-semibold" style={{ color: group.color }}>
                        <span>{group.title}</span>
                        <span className="tabular-nums text-[#a8a092]">Bajas / Muertes / Puntos</span>
                      </div>
                      <div className="space-y-1">
                        {group.list.map((e) => (
                          <div
                            key={e.id}
                            className={`flex items-center justify-between rounded px-2.5 py-1.5 text-xs ${
                              e.id === playerId ? 'bg-[#d6b87a]/18 text-[#fff6e0]' : 'bg-white/5 text-[#ded7c8]'
                            }`}
                          >
                            <span className="truncate">
                              {e.name}
                              <span className="ml-1.5 text-[10px] text-[#9e9688]">
                                {e.isBot ? 'IA' : 'Jugador'} · {UNIT_CLASSES[e.classId].name}
                              </span>
                            </span>
                            <span className="ml-2 shrink-0 tabular-nums">
                              {e.kills} / {e.deaths} / {e.score}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Quick Loadout Switch during battle */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs text-[#b5ad9e]">Cambiar clase:</span>
                    {CLASS_ORDER.map((cid) => (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => {
                          setSelectedClass(cid);
                          netRef.current?.setLoadout(player?.team ?? selectedTeam, cid);
                          setShowScoreboard(false);
                        }}
                        className={`rounded border px-2.5 py-1 text-xs ${
                          player?.classId === cid
                            ? 'border-[#d6b87a] bg-[#2a241b] text-[#f3efe6]'
                            : 'border-white/10 bg-[#12100e] text-[#cfc8ba] hover:border-white/30'
                        }`}
                      >
                        {UNIT_CLASSES[cid].name}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-[#b5ad9e]">Equipo:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTeam('valoria');
                        netRef.current?.setLoadout('valoria', player?.classId ?? selectedClass);
                        setShowScoreboard(false);
                      }}
                      className="rounded border border-white/10 bg-[#1f3a6d] px-2.5 py-1 text-xs text-white"
                    >
                      Valoria
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTeam('carmesi');
                        netRef.current?.setLoadout('carmesi', player?.classId ?? selectedClass);
                        setShowScoreboard(false);
                      }}
                      className="rounded border border-white/10 bg-[#7a2020] px-2.5 py-1 text-xs text-white"
                    >
                      Carmesí
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
