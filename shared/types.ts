export type TeamId = 'valoria' | 'carmesi';

export type GameMode = 'skirmish' | 'duel' | 'banner';

export type UnitClassId = 'knight' | 'vanguard' | 'spearman' | 'archer';

export type AttackDirection = 'up' | 'down' | 'left' | 'right';

export type CombatState =
  | 'idle'
  | 'windup'
  | 'release'
  | 'recovery'
  | 'block'
  | 'stun'
  | 'kick'
  | 'reload'
  | 'dead';

export type SquadOrder = 'charge' | 'follow' | 'shieldwall' | 'skirmish';

export type BotDifficulty = 'recruit' | 'veteran' | 'champion';

export type WeaponKind = 'sword' | 'greatsword' | 'spear' | 'bow' | 'dagger';

export interface WeaponSpec {
  id: WeaponKind;
  name: string;
  damage: number;
  thrustBonus: number;
  reach: number;
  arcHalfAngle: number; // radians
  windupTime: number;
  maxChargeBonus: number;
  releaseTime: number;
  recoveryTime: number;
  shieldDamage: number;
  twoHanded: boolean;
  isRanged?: boolean;
  projectileSpeed?: number;
}

export const WEAPON_SPECS: Record<WeaponKind, WeaponSpec> = {
  sword: {
    id: 'sword',
    name: 'Espada larga',
    damage: 28,
    thrustBonus: 4,
    reach: 2.35,
    arcHalfAngle: 0.92,
    windupTime: 0.34,
    maxChargeBonus: 0.42,
    releaseTime: 0.22,
    recoveryTime: 0.26,
    shieldDamage: 16,
    twoHanded: false,
  },
  greatsword: {
    id: 'greatsword',
    name: 'Espadón a dos manos',
    damage: 44,
    thrustBonus: 6,
    reach: 3.15,
    arcHalfAngle: 1.05,
    windupTime: 0.46,
    maxChargeBonus: 0.55,
    releaseTime: 0.26,
    recoveryTime: 0.34,
    shieldDamage: 30,
    twoHanded: true,
  },
  spear: {
    id: 'spear',
    name: 'Lanza de fresno',
    damage: 32,
    thrustBonus: 12,
    reach: 3.65,
    arcHalfAngle: 0.52,
    windupTime: 0.38,
    maxChargeBonus: 0.48,
    releaseTime: 0.24,
    recoveryTime: 0.28,
    shieldDamage: 14,
    twoHanded: false,
  },
  dagger: {
    id: 'dagger',
    name: 'Espada corta',
    damage: 22,
    thrustBonus: 6,
    reach: 2.0,
    arcHalfAngle: 0.88,
    windupTime: 0.21,
    maxChargeBonus: 0.32,
    releaseTime: 0.17,
    recoveryTime: 0.17,
    shieldDamage: 12,
    twoHanded: false,
  },
  bow: {
    id: 'bow',
    name: 'Arco recurvado',
    damage: 36,
    thrustBonus: 0,
    reach: 0,
    arcHalfAngle: 0,
    windupTime: 0.58,
    maxChargeBonus: 0.45,
    releaseTime: 0.12,
    recoveryTime: 0.32,
    shieldDamage: 14,
    twoHanded: true,
    isRanged: true,
    projectileSpeed: 44,
  },
};

export interface UnitClassSpec {
  id: UnitClassId;
  name: string;
  subtitle: string;
  maxHp: number;
  armor: number; // damage reduction fraction 0..0.45
  moveSpeed: number;
  primary: WeaponKind;
  secondary: WeaponKind;
  shieldMaxHp: number; // 0 if no shield
  startsMounted: boolean;
}

export const UNIT_CLASSES: Record<UnitClassId, UnitClassSpec> = {
  knight: {
    id: 'knight',
    name: 'Caballero',
    subtitle: 'Espada, lanza en ristre (2) y caballo de guerra',
    maxHp: 130,
    armor: 0.28,
    moveSpeed: 5.5,
    primary: 'sword',
    secondary: 'spear',
    shieldMaxHp: 120,
    startsMounted: true,
  },
  vanguard: {
    id: 'vanguard',
    name: 'Mandoble',
    subtitle: 'Espadón de tajo múltiple y contraataque veloz',
    maxHp: 125,
    armor: 0.22,
    moveSpeed: 5.9,
    primary: 'greatsword',
    secondary: 'sword',
    shieldMaxHp: 0,
    startsMounted: false,
  },
  spearman: {
    id: 'spearman',
    name: 'Lancero',
    subtitle: 'Pica antijinete (bloqueo/estocada) y escudo',
    maxHp: 115,
    armor: 0.2,
    moveSpeed: 6.1,
    primary: 'spear',
    secondary: 'sword',
    shieldMaxHp: 100,
    startsMounted: false,
  },
  archer: {
    id: 'archer',
    name: 'Arquero',
    subtitle: 'Arco con zoom (Clic der.) y espada corta ágil',
    maxHp: 95,
    armor: 0.12,
    moveSpeed: 6.5,
    primary: 'bow',
    secondary: 'dagger',
    shieldMaxHp: 0,
    startsMounted: false,
  },
};

export interface ArenaObstacle {
  id: string;
  kind: 'pillar' | 'ruin_wall' | 'boulder' | 'hay' | 'barricade' | 'brazier';
  x: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
}

export const ARENA_RADIUS_SKIRMISH = 58;
export const ARENA_RADIUS_DUEL = 22;

export function getArenaRadius(mode: GameMode): number {
  return mode === 'duel' ? ARENA_RADIUS_DUEL : ARENA_RADIUS_SKIRMISH;
}

export const ARENA_OBSTACLES: ArenaObstacle[] = [
  // Central hilltop ruined courtyard pillars (wide ring so melee & horses flow cleanly)
  { id: 'p1', kind: 'pillar', x: -11, z: -11, radius: 1.15, height: 4.8, rotY: 0.2 },
  { id: 'p2', kind: 'pillar', x: 11, z: -11, radius: 1.15, height: 4.2, rotY: 0.7 },
  { id: 'p3', kind: 'pillar', x: -11, z: 11, radius: 1.15, height: 5.1, rotY: 1.1 },
  { id: 'p4', kind: 'pillar', x: 11, z: 11, radius: 1.15, height: 3.9, rotY: 2.0 },
  // Torch braziers flanking the center
  { id: 'br1', kind: 'brazier', x: -6.5, z: -6.5, radius: 0.7, height: 1.9, rotY: 0 },
  { id: 'br2', kind: 'brazier', x: 6.5, z: -6.5, radius: 0.7, height: 1.9, rotY: 0 },
  { id: 'br3', kind: 'brazier', x: -6.5, z: 6.5, radius: 0.7, height: 1.9, rotY: 0 },
  { id: 'br4', kind: 'brazier', x: 6.5, z: 6.5, radius: 0.7, height: 1.9, rotY: 0 },
  // Outer tactical cover for archers & flanking infantry
  { id: 'bar1', kind: 'barricade', x: -24, z: -14, radius: 2.1, height: 1.5, rotY: 0.45 },
  { id: 'bar2', kind: 'barricade', x: 24, z: 14, radius: 2.1, height: 1.5, rotY: 0.45 },
  { id: 'bar3', kind: 'barricade', x: -24, z: 15, radius: 2.1, height: 1.5, rotY: -0.4 },
  { id: 'bar4', kind: 'barricade', x: 24, z: -15, radius: 2.1, height: 1.5, rotY: -0.4 },
  { id: 'hay1', kind: 'hay', x: -19, z: 0, radius: 1.45, height: 1.4, rotY: 0.3 },
  { id: 'hay2', kind: 'hay', x: 19, z: 0, radius: 1.45, height: 1.4, rotY: 1.2 },
  { id: 'b1', kind: 'boulder', x: -34, z: -24, radius: 2.6, height: 2.3, rotY: 0.8 },
  { id: 'b2', kind: 'boulder', x: 36, z: -22, radius: 2.8, height: 2.5, rotY: 1.6 },
  { id: 'b3', kind: 'boulder', x: -35, z: 25, radius: 2.4, height: 2.0, rotY: 2.2 },
  { id: 'b4', kind: 'boulder', x: 33, z: 27, radius: 2.7, height: 2.2, rotY: 0.5 },
  { id: 'rw1', kind: 'ruin_wall', x: -29, z: 2, radius: 2.5, height: 3.1, rotY: Math.PI / 2 },
  { id: 'rw2', kind: 'ruin_wall', x: 29, z: -2, radius: 2.5, height: 3.1, rotY: Math.PI / 2 },
];

export function getActiveObstacles(mode: GameMode): ArenaObstacle[] {
  if (mode === 'duel') {
    return ARENA_OBSTACLES.filter((o) => o.kind === 'brazier');
  }
  return ARENA_OBSTACLES;
}

/**
 * Shared deterministic ground height function used by BOTH the authoritative
 * server simulation and the Three.js terrain generator so horses, soldiers,
 * shadows, and arrows stay perfectly grounded everywhere.
 */
export function groundHeightAt(x: number, z: number): number {
  const r2 = x * x + z * z;
  const r = Math.sqrt(r2);
  // Flat hilltop plateau in the center courtyard (r < 14m)
  const hill = 2.6 * Math.exp(-r2 / 2400);
  const undulation =
    (Math.sin(x * 0.045) * Math.cos(z * 0.04) * 0.9 +
      Math.sin((x + z) * 0.025) * 0.7) *
    Math.min(1, Math.max(0, (r - 12) / 18));
  // Gentle surrounding valley slopes outside the arena perimeter
  const rim = r > 58 ? Math.pow((r - 58) / 28, 1.65) * 7.5 : 0;
  return hill + undulation + rim;
}

export interface RoomSummary {
  id: string;
  name: string;
  mode: GameMode;
  humanCount: number;
  maxHumans: number;
  botCountPerTeam: number;
  difficulty: BotDifficulty;
  phase: MatchPhase;
  round: number;
  valoriaScore: number;
  carmesiScore: number;
}

export type MatchPhase = 'active' | 'round_end';

export interface EntitySnapshot {
  id: string;
  name: string;
  team: TeamId;
  classId: UnitClassId;
  isBot: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  shieldHp: number;
  shieldMaxHp: number;
  activeSlot: 0 | 1;
  weapon: WeaponKind;
  mounted: boolean;
  horseHp: number;
  horseSpeed: number;
  combatState: CombatState;
  stateTime: number;
  stateDuration: number;
  attackDir: AttackDirection;
  blockDir: AttackDirection;
  stamina: number;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  arrows: number;
  respawnTimer: number;
  couchedReady?: boolean;
  riposteReady?: boolean;
}

export interface HorseSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  riderId: string | null;
  team: TeamId;
}

export interface ProjectileSnapshot {
  id: string;
  ownerId: string;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  stuck: boolean;
}

export interface CombatEvent {
  type:
    | 'hit'
    | 'shield_block'
    | 'parry'
    | 'chamber'
    | 'kick_break'
    | 'kill'
    | 'arrow_fire'
    | 'horn'
    | 'swing'
    | 'trample';
  x: number;
  y: number;
  z: number;
  attackerId?: string;
  targetId?: string;
  attackerName?: string;
  targetName?: string;
  attackerTeam?: TeamId;
  targetTeam?: TeamId;
  damage?: number;
  speedBonusPct?: number;
  dir?: AttackDirection;
  weapon?: WeaponKind;
  tag?: 'couch' | 'cleave' | 'brace' | 'headshot' | 'riposte' | 'shield_bash';
}

export interface KillFeedItem {
  id: number;
  attackerName: string;
  attackerTeam: TeamId;
  targetName: string;
  targetTeam: TeamId;
  weapon: string;
  time: number;
}

export interface WorldSnapshot {
  tick: number;
  roomId: string;
  roomName: string;
  mode: GameMode;
  phase: MatchPhase;
  round: number;
  roundTimer: number;
  phaseTimer: number;
  winner: TeamId | 'draw' | null;
  valoriaScore: number;
  carmesiScore: number;
  valoriaAlive: number;
  carmesiAlive: number;
  valoriaTickets: number;
  carmesiTickets: number;
  bannerProgress: number; // -1 (carmesi) .. +1 (valoria)
  bannerOwner: TeamId | null;
  valoriaOrder: SquadOrder;
  carmesiOrder: SquadOrder;
  difficulty: BotDifficulty;
  botCountPerTeam: number;
  entities: EntitySnapshot[];
  horses: HorseSnapshot[];
  projectiles: ProjectileSnapshot[];
  events: CombatEvent[];
}

export interface ClientInputState {
  seq: number;
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  sprint: boolean;
  yaw: number;
  pitch: number;
  attackHeld: boolean;
  blockHeld: boolean;
  kickPressed: boolean;
  mountPressed: boolean;
  attackDir: AttackDirection;
  blockDir: AttackDirection;
  activeSlot: 0 | 1;
}

export type ClientMessage =
  | { type: 'list_rooms' }
  | {
      type: 'create_room';
      roomName: string;
      mode: GameMode;
      botCountPerTeam: number;
      difficulty: BotDifficulty;
      playerName: string;
      team: TeamId;
      classId: UnitClassId;
    }
  | {
      type: 'join_room';
      roomId: string;
      playerName: string;
      team: TeamId;
      classId: UnitClassId;
    }
  | { type: 'leave_room' }
  | { type: 'input'; input: ClientInputState }
  | { type: 'order'; order: SquadOrder }
  | { type: 'set_loadout'; team: TeamId; classId: UnitClassId }
  | { type: 'set_bots'; botCountPerTeam: number; difficulty: BotDifficulty }
  | { type: 'restart_round' }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'rooms'; rooms: RoomSummary[] }
  | {
      type: 'joined';
      roomId: string;
      playerId: string;
      roomName: string;
      mode: GameMode;
    }
  | { type: 'snapshot'; snapshot: WorldSnapshot }
  | { type: 'error'; message: string }
  | { type: 'pong'; t: number };

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function mirrorDirectionForDefender(dir: AttackDirection): AttackDirection {
  // Intuitively match the exact incoming arrow direction displayed on HUD
  return dir;
}
