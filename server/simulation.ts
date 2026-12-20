import {
  AttackDirection,
  BotDifficulty,
  clamp,
  ClientInputState,
  CombatEvent,
  CombatState,
  EntitySnapshot,
  GameMode,
  getActiveObstacles,
  getArenaRadius,
  groundHeightAt,
  HorseSnapshot,
  MatchPhase,
  mirrorDirectionForDefender,
  normalizeAngle,
  ProjectileSnapshot,
  RoomSummary,
  SquadOrder,
  TeamId,
  UNIT_CLASSES,
  UnitClassId,
  WEAPON_SPECS,
  WeaponKind,
  WorldSnapshot,
} from '../shared/types.ts';

const VALORIA_NAMES = [
  'Aldric',
  'Rodrigo',
  'Valerio',
  'Martín',
  'Alonso',
  'Gael',
  'Tomás',
  'Lucía',
  'Beatriz',
  'Mateo',
  'Esteban',
  'Roldán',
];

const CARMESI_NAMES = [
  'Kael',
  'Drago',
  'Ivar',
  'Ordoño',
  'Severo',
  'Ramiro',
  'Brando',
  'Varga',
  'Nora',
  'Tarek',
  'Marek',
  'Fierro',
];

const BOT_CLASSES: UnitClassId[] = ['knight', 'vanguard', 'spearman', 'archer', 'spearman', 'vanguard'];
const ALL_DIRS: AttackDirection[] = ['up', 'left', 'right', 'down'];

const DIFFICULTY_PARAMS: Record<
  BotDifficulty,
  { blockChance: number; reactDelay: number; feintChance: number; aggro: number; aimSpread: number }
> = {
  recruit: { blockChance: 0.24, reactDelay: 0.45, feintChance: 0.03, aggro: 0.55, aimSpread: 0.14 },
  veteran: { blockChance: 0.54, reactDelay: 0.24, feintChance: 0.14, aggro: 0.78, aimSpread: 0.075 },
  champion: { blockChance: 0.78, reactDelay: 0.12, feintChance: 0.28, aggro: 0.94, aimSpread: 0.035 },
};

interface InternalHorse {
  id: string;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  hp: number;
  maxHp: number;
  riderId: string | null;
  trampleCooldown: number;
}

interface InternalEntity {
  id: string;
  name: string;
  team: TeamId;
  classId: UnitClassId;
  isBot: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  shieldHp: number;
  shieldMaxHp: number;
  activeSlot: 0 | 1;
  horseId: string | null;
  combatState: CombatState;
  stateTime: number;
  stateDuration: number;
  attackDir: AttackDirection;
  blockDir: AttackDirection;
  windupCharge: number; // 0..1
  swingHitIds: Set<string>;
  stamina: number;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  arrows: number;
  respawnTimer: number;
  lastDamagerId: string | null;
  hitFlash: number;
  riposteTimer: number;
  couchedCooldown: number;
  // Input state (human or AI)
  input: ClientInputState;
  prevAttackHeld: boolean;
  // AI brain
  aiThinkTimer: number;
  aiActionTimer: number;
  aiStrafeDir: number;
  aiTargetId: string | null;
  aiShouldFeint: boolean;
  aiKickCooldown: number;
}

interface InternalProjectile {
  id: string;
  ownerId: string;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  age: number;
  stuck: boolean;
}

let nextRoomSeq = 1;
let nextEntitySeq = 1;
let nextProjSeq = 1;

function randomDir(): AttackDirection {
  return ALL_DIRS[Math.floor(Math.random() * ALL_DIRS.length)];
}

function emptyInput(): ClientInputState {
  return {
    seq: 0,
    moveForward: 0,
    moveRight: 0,
    sprint: false,
    yaw: 0,
    pitch: 0,
    attackHeld: false,
    blockHeld: false,
    kickPressed: false,
    mountPressed: false,
    attackDir: 'right',
    blockDir: 'right',
    activeSlot: 0,
  };
}

function activeWeaponOf(e: InternalEntity): WeaponKind {
  const cls = UNIT_CLASSES[e.classId];
  return e.activeSlot === 0 ? cls.primary : cls.secondary;
}

function forwardXZ(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

function rightXZ(yaw: number): { x: number; z: number } {
  return { x: Math.cos(yaw), z: -Math.sin(yaw) };
}

export class GameRoom {
  public readonly id: string;
  public name: string;
  public mode: GameMode;
  public difficulty: BotDifficulty;
  public botCountPerTeam: number;
  public readonly maxHumans = 12;
  public isDefaultPublic: boolean;
  public lastHumanAt: number = Date.now();

  private tick = 0;
  private phase: MatchPhase = 'active';
  private round = 1;
  private roundTimer = 210;
  private phaseTimer = 0;
  private winner: TeamId | 'draw' | null = null;
  private valoriaScore = 0;
  private carmesiScore = 0;
  private valoriaTickets = 40;
  private carmesiTickets = 40;
  private bannerProgress = 0; // -1..+1
  private bannerOwner: TeamId | null = null;
  private valoriaOrder: SquadOrder = 'charge';
  private carmesiOrder: SquadOrder = 'charge';

  private entities = new Map<string, InternalEntity>();
  private horses = new Map<string, InternalHorse>();
  private projectiles: InternalProjectile[] = [];
  private pendingEvents: CombatEvent[] = [];

  constructor(options: {
    id?: string;
    name: string;
    mode: GameMode;
    botCountPerTeam: number;
    difficulty: BotDifficulty;
    isDefaultPublic?: boolean;
  }) {
    this.id = options.id ?? `SALA-${String(nextRoomSeq++).padStart(2, '0')}`;
    this.name = options.name.trim().slice(0, 32) || 'Campos de Valoria';
    this.mode = options.mode;
    this.difficulty = options.difficulty;
    this.botCountPerTeam = clamp(Math.round(options.botCountPerTeam), 0, options.mode === 'duel' ? 1 : 8);
    this.isDefaultPublic = Boolean(options.isDefaultPublic);
    this.setupRound(false);
  }

  public getHumanCount(): number {
    let count = 0;
    for (const e of this.entities.values()) {
      if (!e.isBot) count++;
    }
    return count;
  }

  public getSummary(): RoomSummary {
    return {
      id: this.id,
      name: this.name,
      mode: this.mode,
      humanCount: this.getHumanCount(),
      maxHumans: this.maxHumans,
      botCountPerTeam: this.botCountPerTeam,
      difficulty: this.difficulty,
      phase: this.phase,
      round: this.round,
      valoriaScore: this.valoriaScore,
      carmesiScore: this.carmesiScore,
    };
  }

  public addHuman(name: string, team: TeamId, classId: UnitClassId): InternalEntity {
    const id = `p-${nextEntitySeq++}`;
    const safeName = (name || 'Guerrero').trim().slice(0, 18) || 'Guerrero';
    const ent = this.createEntity(id, safeName, team, classId, false);
    this.entities.set(id, ent);
    this.lastHumanAt = Date.now();
    this.balanceBots();
    this.spawnEntity(ent, 0);
    return ent;
  }

  public removeHuman(playerId: string): void {
    const ent = this.entities.get(playerId);
    if (!ent) return;
    if (ent.horseId) {
      const h = this.horses.get(ent.horseId);
      if (h) h.riderId = null;
    }
    this.entities.delete(playerId);
    this.lastHumanAt = Date.now();
    this.balanceBots();
  }

  public setHumanInput(playerId: string, input: ClientInputState): void {
    const ent = this.entities.get(playerId);
    if (!ent || ent.isBot) return;
    ent.input = {
      ...input,
      moveForward: clamp(input.moveForward, -1, 1),
      moveRight: clamp(input.moveRight, -1, 1),
      pitch: clamp(input.pitch, -0.75, 0.75),
    };
    if (ent.combatState !== 'windup' && ent.combatState !== 'release') {
      if (input.activeSlot === 0 || input.activeSlot === 1) {
        ent.activeSlot = input.activeSlot;
      }
    }
  }

  public setOrder(playerId: string, order: SquadOrder): void {
    const ent = this.entities.get(playerId);
    if (!ent) return;
    if (ent.team === 'valoria') {
      this.valoriaOrder = order;
    } else {
      this.carmesiOrder = order;
    }
    this.pendingEvents.push({
      type: 'horn',
      x: ent.x,
      y: ent.y,
      z: ent.z,
      attackerTeam: ent.team,
    });
  }

  public setLoadout(playerId: string, team: TeamId, classId: UnitClassId): void {
    const ent = this.entities.get(playerId);
    if (!ent) return;
    ent.team = team;
    ent.classId = classId;
    const spec = UNIT_CLASSES[classId];
    ent.maxHp = spec.maxHp;
    ent.shieldMaxHp = spec.shieldMaxHp;
    if (ent.combatState === 'dead' || this.phase === 'round_end') {
      return;
    }
    // Cleanly re-equip and respawn on team/class change
    this.spawnEntity(ent, 0);
    this.balanceBots();
  }

  public setBotsConfig(botCountPerTeam: number, difficulty: BotDifficulty): void {
    this.botCountPerTeam = clamp(Math.round(botCountPerTeam), 0, this.mode === 'duel' ? 1 : 8);
    this.difficulty = difficulty;
    this.balanceBots();
  }

  public requestRestartRound(): void {
    this.round += 1;
    this.setupRound(true);
  }

  private createEntity(
    id: string,
    name: string,
    team: TeamId,
    classId: UnitClassId,
    isBot: boolean,
  ): InternalEntity {
    const spec = UNIT_CLASSES[classId];
    return {
      id,
      name,
      team,
      classId,
      isBot,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: team === 'valoria' ? 0 : Math.PI,
      pitch: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      shieldHp: spec.shieldMaxHp,
      shieldMaxHp: spec.shieldMaxHp,
      activeSlot: 0,
      horseId: null,
      combatState: 'idle',
      stateTime: 0,
      stateDuration: 0,
      attackDir: 'right',
      blockDir: 'right',
      windupCharge: 0,
      swingHitIds: new Set(),
      stamina: 100,
      kills: 0,
      deaths: 0,
      assists: 0,
      score: 0,
      arrows: 24,
      respawnTimer: 0,
      lastDamagerId: null,
      hitFlash: 0,
      riposteTimer: 0,
      couchedCooldown: 0,
      input: emptyInput(),
      prevAttackHeld: false,
      aiThinkTimer: Math.random() * 0.3,
      aiActionTimer: Math.random() * 0.5,
      aiStrafeDir: Math.random() < 0.5 ? -1 : 1,
      aiTargetId: null,
      aiShouldFeint: false,
      aiKickCooldown: 1 + Math.random() * 2,
    };
  }

  private balanceBots(): void {
    const teams: TeamId[] = ['valoria', 'carmesi'];
    for (const team of teams) {
      const bots: InternalEntity[] = [];
      let humans = 0;
      for (const e of this.entities.values()) {
        if (e.team !== team) continue;
        if (e.isBot) bots.push(e);
        else humans++;
      }

      let targetBots = this.botCountPerTeam;
      if (this.mode === 'duel') {
        // In 1v1 duel: 1 bot on a team ONLY if that team has 0 humans
        targetBots = humans === 0 ? Math.max(1, Math.min(1, this.botCountPerTeam || 1)) : 0;
      }

      while (bots.length < targetBots) {
        const names = team === 'valoria' ? VALORIA_NAMES : CARMESI_NAMES;
        const name = names[(bots.length + nextEntitySeq) % names.length];
        const cls =
          this.mode === 'duel'
            ? (bots.length % 2 === 0 ? 'vanguard' : 'knight')
            : BOT_CLASSES[bots.length % BOT_CLASSES.length];
        const bot = this.createEntity(`b-${nextEntitySeq++}`, name, team, cls, true);
        this.entities.set(bot.id, bot);
        this.spawnEntity(bot, bots.length);
        bots.push(bot);
      }

      while (bots.length > targetBots) {
        const removed = bots.pop();
        if (!removed) break;
        if (removed.horseId) {
          this.horses.delete(removed.horseId);
        }
        this.entities.delete(removed.id);
      }
    }
  }

  private spawnHorseFor(ent: InternalEntity): void {
    if (ent.horseId) {
      const existing = this.horses.get(ent.horseId);
      if (existing) {
        existing.riderId = null;
      }
      ent.horseId = null;
    }
    const cls = UNIT_CLASSES[ent.classId];
    if (!cls.startsMounted || this.mode === 'duel') return;
    const id = `h-${ent.id}`;
    const horse: InternalHorse = {
      id,
      team: ent.team,
      x: ent.x,
      y: ent.y,
      z: ent.z,
      yaw: ent.yaw,
      speed: 0,
      hp: 165,
      maxHp: 165,
      riderId: ent.id,
      trampleCooldown: 0,
    };
    this.horses.set(id, horse);
    ent.horseId = id;
  }

  private spawnEntity(ent: InternalEntity, slotIndex: number): void {
    const cls = UNIT_CLASSES[ent.classId];
    ent.maxHp = cls.maxHp;
    ent.hp = cls.maxHp;
    ent.shieldMaxHp = cls.shieldMaxHp;
    ent.shieldHp = cls.shieldMaxHp;
    ent.activeSlot = 0;
    ent.combatState = 'idle';
    ent.stateTime = 0;
    ent.stateDuration = 0;
    ent.windupCharge = 0;
    ent.swingHitIds.clear();
    ent.stamina = 100;
    ent.arrows = 24;
    ent.respawnTimer = 0;
    ent.lastDamagerId = null;
    ent.riposteTimer = 0;
    ent.couchedCooldown = 0;
    ent.vx = 0;
    ent.vy = 0;
    ent.vz = 0;
    ent.prevAttackHeld = false;

    const spread = (slotIndex - 2.5) * 3.2;
    const jitter = (Math.random() - 0.5) * 1.4;
    if (this.mode === 'duel') {
      ent.x = slotIndex * 2.5 - (ent.isBot ? 0 : 0);
      ent.z = ent.team === 'valoria' ? 11 : -11;
      ent.yaw = ent.team === 'valoria' ? 0 : Math.PI;
    } else {
      ent.x = spread + jitter;
      ent.z = ent.team === 'valoria' ? 35 + (slotIndex % 2) * 3.2 : -35 - (slotIndex % 2) * 3.2;
      ent.yaw = ent.team === 'valoria' ? 0 : Math.PI;
    }
    ent.y = groundHeightAt(ent.x, ent.z);
    this.spawnHorseFor(ent);
  }

  private setupRound(playHorn: boolean): void {
    this.phase = 'active';
    this.winner = null;
    this.phaseTimer = 0;
    this.roundTimer = this.mode === 'duel' ? 120 : 210;
    this.valoriaTickets = this.mode === 'duel' ? 1 : 35;
    this.carmesiTickets = this.mode === 'duel' ? 1 : 35;
    this.bannerProgress = 0;
    this.bannerOwner = null;
    this.horses.clear();
    this.projectiles = [];
    this.balanceBots();

    let vi = 0;
    let ci = 0;
    for (const ent of this.entities.values()) {
      ent.horseId = null;
      if (ent.team === 'valoria') {
        this.spawnEntity(ent, vi++);
      } else {
        this.spawnEntity(ent, ci++);
      }
    }
    if (playHorn) {
      this.pendingEvents.push({ type: 'horn', x: 0, y: 2, z: 0 });
    }
  }

  public step(dt: number): void {
    const safeDt = clamp(dt, 0.001, 0.05);
    this.tick++;

    if (this.phase === 'round_end') {
      this.phaseTimer -= safeDt;
      if (this.phaseTimer <= 0) {
        this.round++;
        this.setupRound(true);
      }
      this.updateProjectiles(safeDt);
      return;
    }

    this.roundTimer = Math.max(0, this.roundTimer - safeDt);

    // Update bots first so they populate entity.input
    for (const ent of this.entities.values()) {
      if (ent.isBot && ent.combatState !== 'dead') {
        this.updateBotAI(ent, safeDt);
      }
    }

    // Update entities & combat state machines
    for (const ent of this.entities.values()) {
      this.updateEntity(ent, safeDt);
    }

    // Update loose horses (cooldowns & friction)
    for (const horse of this.horses.values()) {
      horse.trampleCooldown = Math.max(0, horse.trampleCooldown - safeDt);
      if (!horse.riderId) {
        horse.speed *= Math.max(0, 1 - safeDt * 3.5);
        if (Math.abs(horse.speed) > 0.2) {
          const f = forwardXZ(horse.yaw);
          horse.x += f.x * horse.speed * safeDt;
          horse.z += f.z * horse.speed * safeDt;
          this.resolveArenaBounds(horse, 1.0);
          horse.y = groundHeightAt(horse.x, horse.z);
        }
      }
    }

    // Soft separation between living units so crowds feel solid
    this.resolveUnitSeparation();

    // Update arrows
    this.updateProjectiles(safeDt);

    // Banner capture mode logic
    if (this.mode === 'banner') {
      let valIn = 0;
      let carIn = 0;
      for (const e of this.entities.values()) {
        if (e.combatState === 'dead') continue;
        if (e.x * e.x + e.z * e.z < 9.5 * 9.5) {
          if (e.team === 'valoria') valIn++;
          else carIn++;
        }
      }
      const diff = valIn - carIn;
      if (diff !== 0) {
        this.bannerProgress = clamp(this.bannerProgress + Math.sign(diff) * Math.min(3, Math.abs(diff)) * 0.11 * safeDt, -1, 1);
      }
      if (this.bannerProgress >= 0.98) this.bannerOwner = 'valoria';
      else if (this.bannerProgress <= -0.98) this.bannerOwner = 'carmesi';
      else if (Math.abs(this.bannerProgress) < 0.15) this.bannerOwner = null;

      if (this.bannerOwner === 'valoria') {
        this.carmesiTickets = Math.max(0, this.carmesiTickets - 1.15 * safeDt);
      } else if (this.bannerOwner === 'carmesi') {
        this.valoriaTickets = Math.max(0, this.valoriaTickets - 1.15 * safeDt);
      }
    }

    // Check round end conditions
    let valAlive = 0;
    let carAlive = 0;
    for (const e of this.entities.values()) {
      if (e.combatState !== 'dead') {
        if (e.team === 'valoria') valAlive++;
        else carAlive++;
      }
    }

    if (this.mode === 'duel') {
      if (valAlive === 0 || carAlive === 0) {
        if (valAlive === 0 && carAlive === 0) this.endRound('draw');
        else if (carAlive === 0) this.endRound('valoria');
        else this.endRound('carmesi');
      }
    } else if (this.valoriaTickets <= 0 || this.carmesiTickets <= 0) {
      if (this.valoriaTickets <= 0 && this.carmesiTickets <= 0) this.endRound('draw');
      else if (this.carmesiTickets <= 0) this.endRound('valoria');
      else this.endRound('carmesi');
    } else if (this.roundTimer <= 0) {
      if (this.valoriaTickets > this.carmesiTickets) this.endRound('valoria');
      else if (this.carmesiTickets > this.valoriaTickets) this.endRound('carmesi');
      else this.endRound('draw');
    }
  }

  private endRound(winner: TeamId | 'draw'): void {
    this.phase = 'round_end';
    this.phaseTimer = 4.6;
    this.winner = winner;
    if (winner === 'valoria') this.valoriaScore++;
    if (winner === 'carmesi') this.carmesiScore++;
    this.pendingEvents.push({ type: 'horn', x: 0, y: 2, z: 0 });
  }

  private updateEntity(ent: InternalEntity, dt: number): void {
    ent.hitFlash = Math.max(0, ent.hitFlash - dt);
    ent.riposteTimer = Math.max(0, ent.riposteTimer - dt);
    ent.couchedCooldown = Math.max(0, ent.couchedCooldown - dt);

    if (ent.combatState === 'dead') {
      if (this.mode !== 'duel') {
        ent.respawnTimer -= dt;
        const tickets = ent.team === 'valoria' ? this.valoriaTickets : this.carmesiTickets;
        if (ent.respawnTimer <= 0 && tickets > 0) {
          this.spawnEntity(ent, Math.floor(Math.random() * 5));
        }
      }
      return;
    }

    const input = ent.input;
    const cls = UNIT_CLASSES[ent.classId];
    const weapon = WEAPON_SPECS[activeWeaponOf(ent)];

    // Mount / Dismount toggle (F)
    if (input.mountPressed) {
      input.mountPressed = false;
      if (ent.horseId) {
        const h = this.horses.get(ent.horseId);
        if (h) {
          h.riderId = null;
          const r = rightXZ(ent.yaw);
          ent.x += r.x * 1.4;
          ent.z += r.z * 1.4;
        }
        ent.horseId = null;
      } else {
        // Find nearby riderless horse
        let bestHorse: InternalHorse | null = null;
        let bestDistSq = 3.2 * 3.2;
        for (const h of this.horses.values()) {
          if (h.riderId || h.hp <= 0) continue;
          const dx = h.x - ent.x;
          const dz = h.z - ent.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestHorse = h;
          }
        }
        if (bestHorse) {
          bestHorse.riderId = ent.id;
          bestHorse.team = ent.team;
          ent.horseId = bestHorse.id;
          ent.x = bestHorse.x;
          ent.z = bestHorse.z;
        }
      }
    }

    // Stamina regen
    if (ent.combatState === 'idle' || ent.combatState === 'recovery') {
      ent.stamina = Math.min(100, ent.stamina + dt * 20);
    } else if (ent.combatState === 'block') {
      ent.stamina = Math.min(100, ent.stamina + dt * 6);
    }

    // Movement (on foot vs mounted cavalry)
    const horse = ent.horseId ? this.horses.get(ent.horseId) ?? null : null;
    if (horse && horse.hp > 0) {
      ent.yaw = normalizeAngle(input.yaw);
      ent.pitch = input.pitch;
      // Smooth cavalry throttle (trot -> canter -> gallop)
      const desiredSpeed =
        input.moveForward > 0.1
          ? (input.sprint ? 15.2 : 11.2)
          : input.moveForward < -0.1
          ? -3.8
          : 0;
      const accel = desiredSpeed > horse.speed ? 14.5 : 18.0;
      if (horse.speed < desiredSpeed) horse.speed = Math.min(desiredSpeed, horse.speed + accel * dt);
      else horse.speed = Math.max(desiredSpeed, horse.speed - accel * dt);

      // Intuitive steering: A/D always turns cleanly; when riding forward without A/D, horse glides toward camera aim!
      const speedTurnScale = clamp(1.0 - Math.abs(horse.speed) * 0.018, 0.72, 1.0);
      if (Math.abs(input.moveRight) > 0.05) {
        horse.yaw = normalizeAngle(horse.yaw - input.moveRight * dt * 2.85 * speedTurnScale);
      } else if (input.moveForward > 0.1) {
        const yawDiff = normalizeAngle(ent.yaw - horse.yaw);
        horse.yaw = normalizeAngle(horse.yaw + clamp(yawDiff * 4.2, -dt * 3.1, dt * 3.1));
      }

      const hf = forwardXZ(horse.yaw);
      ent.vx = hf.x * horse.speed;
      ent.vz = hf.z * horse.speed;
      horse.x += ent.vx * dt;
      horse.z += ent.vz * dt;
      this.resolveArenaBounds(horse, 1.05);
      horse.y = groundHeightAt(horse.x, horse.z);
      ent.x = horse.x;
      ent.z = horse.z;
      ent.y = horse.y;

      // Couched Lance automatic charge (Caballero with Spear at gallop >= 9.6 m/s)
      if (
        activeWeaponOf(ent) === 'spear' &&
        horse.speed >= 9.6 &&
        ent.couchedCooldown <= 0 &&
        ent.combatState !== 'stun'
      ) {
        const cf = forwardXZ(horse.yaw);
        for (const other of this.entities.values()) {
          if (other.id === ent.id || other.team === ent.team || other.combatState === 'dead') continue;
          const dx = other.x - (horse.x + cf.x * 1.45);
          const dz = other.z - (horse.z + cf.z * 1.45);
          if (dx * dx + dz * dz < 1.85 * 1.85 && Math.abs(other.y - ent.y) <= 2.9) {
            const tf = forwardXZ(other.yaw);
            const len = Math.max(0.01, Math.hypot(other.x - horse.x, other.z - horse.z));
            const ndx = (other.x - horse.x) / len;
            const ndz = (other.z - horse.z) / len;
            const targetFacingDot = (-ndx) * tf.x + (-ndz) * tf.z;
            const isBracedSpear =
              !other.horseId &&
              activeWeaponOf(other) === 'spear' &&
              targetFacingDot > 0.25 &&
              (other.combatState === 'block' || other.combatState === 'windup' || other.combatState === 'release');
            if (isBracedSpear) {
              // Spearman wins the clash with anti-cavalry brace!
              this.triggerAntiCavalryBrace(other, ent, horse);
              break;
            }
            const couchDmg = Math.round((46 + horse.speed * 1.8) * (1 - UNIT_CLASSES[other.classId].armor * 0.65));
            this.applyDirectDamage(ent, other, couchDmg, 'spear', false, Math.round(horse.speed * 4), 'down', 'couch');
            if (other.shieldHp > 0 && other.combatState === 'block') {
              other.shieldHp = Math.max(0, other.shieldHp - 42);
            }
            if (!other.horseId && other.hp > 0) {
              other.combatState = 'stun';
              other.stateTime = 0;
              other.stateDuration = 0.65;
            } else if (other.horseId) {
              const oh = this.horses.get(other.horseId);
              if (oh) oh.hp = Math.max(0, oh.hp - Math.round(couchDmg * 0.55));
            }
            ent.couchedCooldown = 2.6;
            horse.trampleCooldown = 0.75;
            horse.speed *= 0.82;
            break;
          }
        }
      }

      // Cavalry trample impact on enemy infantry (and Lancero Anti-Cavalry Brace check!)
      if (horse.speed > 7.2 && horse.trampleCooldown <= 0) {
        for (const other of this.entities.values()) {
          if (other.id === ent.id || other.team === ent.team || other.combatState === 'dead') continue;
          if (other.horseId) continue;
          const dx = other.x - horse.x;
          const dz = other.z - horse.z;
          if (dx * dx + dz * dz < 1.85 * 1.85) {
            const len = Math.max(0.1, Math.hypot(dx, dz));
            const ndx = dx / len;
            const ndz = dz / len;
            const tf = forwardXZ(other.yaw);
            const targetFacingDot = (-ndx) * tf.x + (-ndz) * tf.z;
            const isSpearBracing =
              activeWeaponOf(other) === 'spear' &&
              targetFacingDot > 0.25 &&
              (other.combatState === 'block' ||
                ((other.combatState === 'windup' || other.combatState === 'release') &&
                  (other.attackDir === 'down' || other.attackDir === 'up')));
            if (isSpearBracing) {
              this.triggerAntiCavalryBrace(other, ent, horse);
              break;
            }

            const trampleDmg = Math.round(12 + (horse.speed - 7.0) * 2.4);
            this.applyDirectDamage(ent, other, trampleDmg, 'sword', true);
            other.x += ndx * 1.3;
            other.z += ndz * 1.3;
            other.combatState = 'stun';
            other.stateTime = 0;
            other.stateDuration = 0.55;
            horse.speed *= 0.68;
            horse.trampleCooldown = 0.7;
            this.pendingEvents.push({
              type: 'trample',
              x: other.x,
              y: other.y + 1.0,
              z: other.z,
              attackerId: ent.id,
              targetId: other.id,
              damage: trampleDmg,
            });
            break;
          }
        }
      }
    } else {
      ent.horseId = null;
      ent.yaw = normalizeAngle(input.yaw);
      ent.pitch = input.pitch;

      const f = forwardXZ(ent.yaw);
      const r = rightXZ(ent.yaw);
      let mx = f.x * input.moveForward + r.x * input.moveRight;
      let mz = f.z * input.moveForward + r.z * input.moveRight;
      const mlen = Math.hypot(mx, mz);
      if (mlen > 1) {
        mx /= mlen;
        mz /= mlen;
      }

      let speedMult = 1;
      if (ent.combatState === 'block') speedMult = 0.66;
      else if (ent.combatState === 'windup') speedMult = 0.8;
      else if (ent.combatState === 'release') speedMult = 1.08;
      else if (ent.combatState === 'stun' || ent.combatState === 'kick') speedMult = 0.3;
      else if (input.sprint && input.moveForward > 0.2 && ent.stamina > 8) {
        speedMult = 1.28;
        ent.stamina = Math.max(0, ent.stamina - dt * 10);
      }
      if (input.moveForward < -0.1) speedMult *= 0.84;

      // Subtle step-in lunge during melee release
      let lungeX = 0;
      let lungeZ = 0;
      if (ent.combatState === 'release' && !WEAPON_SPECS[activeWeaponOf(ent)].isRanged && ent.stateTime < 0.14) {
        lungeX = f.x * 2.2;
        lungeZ = f.z * 2.2;
      }

      const targetVx = mx * cls.moveSpeed * speedMult + lungeX;
      const targetVz = mz * cls.moveSpeed * speedMult + lungeZ;
      const blend = 1 - Math.exp(-(mlen > 0.05 ? 16 : 20) * dt);
      ent.vx += (targetVx - ent.vx) * blend;
      ent.vz += (targetVz - ent.vz) * blend;

      ent.x += ent.vx * dt;
      ent.z += ent.vz * dt;
      this.resolveArenaBounds(ent, 0.58);
      ent.y = groundHeightAt(ent.x, ent.z);
    }

    // Combat state machine
    ent.stateTime += dt;
    ent.blockDir = input.blockDir;

    const attackJustReleased = ent.prevAttackHeld && !input.attackHeld;
    const kickPressed = input.kickPressed;
    input.kickPressed = false;
    ent.prevAttackHeld = input.attackHeld;

    switch (ent.combatState) {
      case 'idle': {
        if (kickPressed && !ent.horseId && ent.stamina >= 18) {
          ent.combatState = 'kick';
          ent.stateTime = 0;
          ent.stateDuration = 0.36;
          ent.stamina -= 18;
          ent.swingHitIds.clear();
          break;
        }
        if (input.blockHeld && !weapon.isRanged) {
          ent.combatState = 'block';
          ent.stateTime = 0;
          ent.blockDir = input.blockDir;
          break;
        }
        if (input.attackHeld) {
          if (weapon.isRanged && ent.arrows <= 0) break;
          ent.combatState = 'windup';
          ent.stateTime = 0;
          const hasRiposte = !weapon.isRanged && ent.riposteTimer > 0;
          ent.stateDuration = hasRiposte ? weapon.windupTime * 0.74 : weapon.windupTime;
          ent.attackDir = input.attackDir;
          ent.windupCharge = 0;
          ent.swingHitIds.clear();
        }
        break;
      }

      case 'block': {
        if (kickPressed && !ent.horseId && ent.stamina >= 18) {
          ent.combatState = 'kick';
          ent.stateTime = 0;
          ent.stateDuration = 0.36;
          ent.stamina -= 18;
          ent.swingHitIds.clear();
          break;
        }
        if (!input.blockHeld) {
          ent.combatState = 'idle';
          ent.stateTime = 0;
        } else {
          ent.blockDir = input.blockDir;
        }
        break;
      }

      case 'windup': {
        // M&B signature FEINT: right-click cancels windup straight into block (except bow, where RMB focuses zoom!)
        if (input.blockHeld && !weapon.isRanged) {
          ent.combatState = 'block';
          ent.stateTime = 0;
          ent.blockDir = input.blockDir;
          ent.windupCharge = 0;
          break;
        }
        ent.windupCharge = clamp(ent.stateTime / (ent.stateDuration * 1.4), 0, 1);
        // Release when button is let go (after brief minimum windup) OR held long enough for bots
        if (attackJustReleased && ent.stateTime >= ent.stateDuration * 0.45) {
          this.beginRelease(ent, weapon);
        } else if (!input.attackHeld && ent.stateTime >= ent.stateDuration * 0.45) {
          this.beginRelease(ent, weapon);
        }
        break;
      }

      case 'release': {
        if (!weapon.isRanged) {
          this.checkMeleeHits(ent, weapon);
        }
        if (ent.stateTime >= ent.stateDuration) {
          ent.combatState = 'recovery';
          ent.stateTime = 0;
          ent.stateDuration = weapon.recoveryTime;
        }
        break;
      }

      case 'kick': {
        if (ent.stateTime >= 0.14 && ent.stateTime <= 0.25) {
          this.checkKickHit(ent);
        }
        if (ent.stateTime >= ent.stateDuration) {
          ent.combatState = 'idle';
          ent.stateTime = 0;
        }
        break;
      }

      case 'recovery':
      case 'stun':
      case 'reload': {
        if (ent.stateTime >= ent.stateDuration) {
          ent.combatState = 'idle';
          ent.stateTime = 0;
        }
        break;
      }
    }
  }

  private beginRelease(ent: InternalEntity, weapon: (typeof WEAPON_SPECS)[WeaponKind]): void {
    ent.combatState = 'release';
    ent.stateTime = 0;
    ent.stateDuration = weapon.releaseTime;
    ent.swingHitIds.clear();

    if (weapon.isRanged) {
      if (ent.arrows <= 0) return;
      ent.arrows--;
      const f = forwardXZ(ent.yaw);
      const speed = (weapon.projectileSpeed ?? 44) * (0.7 + ent.windupCharge * 0.52);
      const cosP = Math.cos(ent.pitch);
      const sinP = Math.sin(ent.pitch);
      const proj: InternalProjectile = {
        id: `pr-${nextProjSeq++}`,
        ownerId: ent.id,
        team: ent.team,
        x: ent.x + f.x * 0.75,
        y: ent.y + 1.54 + (ent.horseId ? 0.65 : 0),
        z: ent.z + f.z * 0.75,
        vx: f.x * cosP * speed,
        vy: sinP * speed + 1.9,
        vz: f.z * cosP * speed,
        damage: Math.round(weapon.damage * (0.72 + ent.windupCharge * weapon.maxChargeBonus)),
        age: 0,
        stuck: false,
      };
      this.projectiles.push(proj);
      this.pendingEvents.push({
        type: 'arrow_fire',
        x: proj.x,
        y: proj.y,
        z: proj.z,
        attackerId: ent.id,
        attackerTeam: ent.team,
      });
    } else {
      this.pendingEvents.push({
        type: 'swing',
        x: ent.x,
        y: ent.y + 1.35,
        z: ent.z,
        attackerId: ent.id,
        dir: ent.attackDir,
        weapon: weapon.id,
      });
    }
  }

  private triggerAntiCavalryBrace(spearman: InternalEntity, rider: InternalEntity, horse: InternalHorse): void {
    const braceDmg = Math.round(32 + Math.abs(horse.speed) * 1.9);
    horse.hp = Math.max(0, horse.hp - braceDmg);
    horse.speed = -1.8;
    horse.trampleCooldown = 0.9;

    const dx = horse.x - spearman.x;
    const dz = horse.z - spearman.z;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    horse.x += (dx / len) * 1.1;
    horse.z += (dz / len) * 1.1;
    rider.x = horse.x;
    rider.z = horse.z;
    rider.couchedCooldown = 1.6;

    if (horse.hp <= 0) {
      horse.riderId = null;
      rider.horseId = null;
      rider.combatState = 'stun';
      rider.stateTime = 0;
      rider.stateDuration = 0.85;
    } else {
      rider.combatState = 'stun';
      rider.stateTime = 0;
      rider.stateDuration = 0.45;
    }

    this.applyDirectDamage(spearman, rider, Math.round(braceDmg * 0.65), 'spear', false, 0, 'down', 'brace');
  }

  private checkKickHit(ent: InternalEntity): void {
    const f = forwardXZ(ent.yaw);
    const hasShield =
      ent.shieldHp > 0 && ent.activeSlot === 0 && !WEAPON_SPECS[activeWeaponOf(ent)].twoHanded;
    const maxDist = hasShield ? 2.05 : 1.85;

    for (const target of this.entities.values()) {
      if (target.id === ent.id || target.team === ent.team || target.combatState === 'dead') continue;
      if (ent.swingHitIds.has(target.id)) continue;
      const dx = target.x - ent.x;
      const dz = target.z - ent.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist || dist < 0.01) continue;
      const dot = (dx * f.x + dz * f.z) / dist;
      if (dot < 0.45) continue;

      ent.swingHitIds.add(target.id);
      const brokeGuard = target.combatState === 'block';
      target.combatState = 'stun';
      target.stateTime = 0;
      target.stateDuration = brokeGuard ? 0.82 : hasShield ? 0.54 : 0.45;
      const pushDist = hasShield ? 1.05 : 0.68;
      target.x += (dx / dist) * pushDist;
      target.z += (dz / dist) * pushDist;
      if (brokeGuard || hasShield) {
        this.applyDirectDamage(ent, target, brokeGuard ? 10 : 5, activeWeaponOf(ent), true);
      }
      this.pendingEvents.push({
        type: 'kick_break',
        x: (ent.x + target.x) * 0.5,
        y: target.y + 1.05,
        z: (ent.z + target.z) * 0.5,
        attackerId: ent.id,
        targetId: target.id,
        tag: hasShield ? 'shield_bash' : undefined,
      });
    }
  }

  private checkMeleeHits(attacker: InternalEntity, weapon: (typeof WEAPON_SPECS)[WeaponKind]): void {
    const reachBonus = attacker.horseId ? 0.6 : 0;
    const maxReach = weapon.reach + reachBonus;
    const af = forwardXZ(attacker.yaw);
    const maxCleaveTargets = weapon.id === 'greatsword' && attacker.attackDir !== 'down' ? 2 : 1;

    for (const target of this.entities.values()) {
      if (attacker.swingHitIds.size >= maxCleaveTargets) break;
      if (target.id === attacker.id || target.team === attacker.team || target.combatState === 'dead') {
        continue;
      }
      if (attacker.swingHitIds.has(target.id)) continue;

      const dx = target.x - attacker.x;
      const dz = target.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxReach || dist < 0.05) continue;
      const dy = Math.abs(target.y - attacker.y);
      if (dy > (attacker.horseId || target.horseId ? 2.95 : 2.55)) continue;

      const ndx = dx / dist;
      const ndz = dz / dist;
      const dot = ndx * af.x + ndz * af.z;
      const cosArc = Math.cos(attacker.attackDir === 'down' ? weapon.arcHalfAngle * 0.68 : weapon.arcHalfAngle);
      if (dot < cosArc) continue;

      attacker.swingHitIds.add(target.id);

      // Compute relative speed / momentum bonus (signature Mount & Blade mechanic!)
      const relSpeed = (attacker.vx - target.vx) * ndx + (attacker.vz - target.vz) * ndz;
      const speedBonus = clamp(relSpeed / 14, -0.2, 0.68);
      const speedBonusPct = Math.round(speedBonus * 100);

      // Is target facing the attacker?
      const tf = forwardXZ(target.yaw);
      const targetFacingDot = (-ndx) * tf.x + (-ndz) * tf.z;
      const isFacing = targetFacingDot > 0.1;

      const contactX = (attacker.x + target.x) * 0.5;
      const contactY = target.y + 1.35 + (target.horseId ? 0.45 : 0);
      const contactZ = (attacker.z + target.z) * 0.5;

      // 1. CHAMBER BLOCK (target winds up or starts swinging in matching direction while facing)
      if (
        isFacing &&
        (target.combatState === 'windup' || (target.combatState === 'release' && target.stateTime < 0.1)) &&
        !WEAPON_SPECS[activeWeaponOf(target)].isRanged &&
        target.attackDir === mirrorDirectionForDefender(attacker.attackDir)
      ) {
        attacker.combatState = 'stun';
        attacker.stateTime = 0;
        attacker.stateDuration = 0.62;
        target.riposteTimer = 0.9;
        target.score += 35;
        this.pendingEvents.push({
          type: 'chamber',
          x: contactX,
          y: contactY,
          z: contactZ,
          attackerId: attacker.id,
          targetId: target.id,
          dir: attacker.attackDir,
        });
        return;
      }

      // 2. SHIELD BLOCK (frontal omnidirectional until shield breaks)
      const targetHasActiveShield =
        target.combatState === 'block' && target.shieldHp > 0 && target.activeSlot === 0;
      const targetCanShield =
        targetHasActiveShield && !WEAPON_SPECS[activeWeaponOf(target)].twoHanded;

      if (isFacing && targetCanShield) {
        target.shieldHp = Math.max(0, target.shieldHp - weapon.shieldDamage);
        attacker.combatState = 'recovery';
        attacker.stateTime = 0;
        attacker.stateDuration = weapon.recoveryTime * 0.9;
        target.score += 10;
        this.pendingEvents.push({
          type: 'shield_block',
          x: contactX,
          y: contactY,
          z: contactZ,
          attackerId: attacker.id,
          targetId: target.id,
          dir: attacker.attackDir,
        });
        if (target.shieldHp <= 0) {
          target.combatState = 'stun';
          target.stateTime = 0;
          target.stateDuration = 0.65;
          this.pendingEvents.push({
            type: 'kick_break',
            x: contactX,
            y: contactY,
            z: contactZ,
            attackerId: attacker.id,
            targetId: target.id,
          });
        }
        if (maxCleaveTargets === 1) return;
        continue;
      }

      // 3. DIRECTIONAL WEAPON PARRY
      if (
        isFacing &&
        target.combatState === 'block' &&
        target.blockDir === mirrorDirectionForDefender(attacker.attackDir)
      ) {
        attacker.combatState = 'stun';
        attacker.stateTime = 0;
        attacker.stateDuration = 0.44;
        target.riposteTimer = 0.85;
        target.score += 20;
        this.pendingEvents.push({
          type: 'parry',
          x: contactX,
          y: contactY,
          z: contactZ,
          attackerId: attacker.id,
          targetId: target.id,
          dir: attacker.attackDir,
        });
        if (maxCleaveTargets === 1) return;
        continue;
      }

      // 4. HIT LANDED!
      const isRiposte = attacker.riposteTimer > 0;
      const isCleaveHit = attacker.swingHitIds.size > 1;
      const riposteMult = isRiposte ? 1.18 : 1.0;
      const cleaveMult = isCleaveHit ? 0.78 : 1.0;
      if (isRiposte) attacker.riposteTimer = 0;

      // Spearman anti-cavalry thrust bonus on mounted targets
      const antiCavBonus = weapon.id === 'spear' && target.horseId ? 1.45 : 1.0;

      const baseDmg =
        weapon.damage + (attacker.attackDir === 'down' ? weapon.thrustBonus : 0);
      const chargedDmg = baseDmg * (1 + attacker.windupCharge * weapon.maxChargeBonus);
      const rawDmg = chargedDmg * (1 + speedBonus) * riposteMult * cleaveMult * antiCavBonus;
      const finalDmg = Math.max(6, Math.round(rawDmg * (1 - UNIT_CLASSES[target.classId].armor)));

      const hitTag: CombatEvent['tag'] = isCleaveHit
        ? 'cleave'
        : isRiposte
        ? 'riposte'
        : weapon.id === 'spear' && target.horseId
        ? 'brace'
        : undefined;

      this.applyDirectDamage(attacker, target, finalDmg, weapon.id, false, speedBonusPct, attacker.attackDir, hitTag);

      // Interrupt target unless greatsword poise protects mid-release
      const targetPoise =
        activeWeaponOf(target) === 'greatsword' &&
        target.combatState === 'release' &&
        target.stateTime > 0.06;
      if (!target.horseId && target.hp > 0 && !targetPoise) {
        target.combatState = 'stun';
        target.stateTime = 0;
        target.stateDuration = weapon.id === 'greatsword' ? 0.34 : 0.24;
      }
      // Damage enemy mount (heavily amplified for spear vs horse!)
      if (target.horseId) {
        const h = this.horses.get(target.horseId);
        if (h) {
          const horseDmgFactor = weapon.id === 'spear' ? 0.95 : 0.42;
          h.hp = Math.max(0, h.hp - Math.round(finalDmg * horseDmgFactor));
          if (h.hp <= 0) {
            h.riderId = null;
            target.horseId = null;
            target.combatState = 'stun';
            target.stateTime = 0;
            target.stateDuration = 0.8;
          }
        }
      }
    }
  }

  private applyDirectDamage(
    attacker: InternalEntity | null,
    target: InternalEntity,
    damage: number,
    weapon: WeaponKind,
    silentHit: boolean,
    speedBonusPct = 0,
    dir?: AttackDirection,
    tag?: CombatEvent['tag'],
  ): void {
    target.hp = Math.max(0, target.hp - damage);
    target.hitFlash = 0.25;
    if (attacker) {
      target.lastDamagerId = attacker.id;
      attacker.score += damage;
    }

    if (!silentHit) {
      this.pendingEvents.push({
        type: 'hit',
        x: target.x,
        y: target.y + 1.4,
        z: target.z,
        attackerId: attacker?.id,
        targetId: target.id,
        attackerTeam: attacker?.team,
        targetTeam: target.team,
        damage,
        speedBonusPct,
        dir,
        weapon,
        tag,
      });
    }

    if (target.hp <= 0) {
      target.combatState = 'dead';
      target.deaths++;
      target.respawnTimer = this.mode === 'duel' ? 99 : 4.2;
      if (target.horseId) {
        const h = this.horses.get(target.horseId);
        if (h) h.riderId = null;
        target.horseId = null;
      }
      if (target.team === 'valoria') {
        this.valoriaTickets = Math.max(0, this.valoriaTickets - 1);
      } else {
        this.carmesiTickets = Math.max(0, this.carmesiTickets - 1);
      }
      if (attacker) {
        attacker.kills++;
        attacker.score += 100;
      }
      this.pendingEvents.push({
        type: 'kill',
        x: target.x,
        y: target.y + 1.2,
        z: target.z,
        attackerId: attacker?.id,
        attackerName: attacker?.name ?? 'Campo',
        attackerTeam: attacker?.team ?? (target.team === 'valoria' ? 'carmesi' : 'valoria'),
        targetId: target.id,
        targetName: target.name,
        targetTeam: target.team,
        weapon,
      });
    }
  }

  private updateProjectiles(dt: number): void {
    const obstacles = getActiveObstacles(this.mode);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      if (p.stuck) {
        if (p.age > 9) this.projectiles.splice(i, 1);
        continue;
      }
      if (p.age > 5) {
        this.projectiles.splice(i, 1);
        continue;
      }
      p.vy -= 12.6 * dt; // Balanced bow gravity arc
      const nx = p.x + p.vx * dt;
      const ny = p.y + p.vy * dt;
      const nz = p.z + p.vz * dt;

      // Ground check
      const gh = groundHeightAt(nx, nz);
      if (ny <= gh + 0.08) {
        p.x = nx;
        p.y = gh + 0.08;
        p.z = nz;
        p.stuck = true;
        p.age = 0;
        continue;
      }

      // Obstacle check
      let hitObs = false;
      for (const obs of obstacles) {
        if (ny > groundHeightAt(obs.x, obs.z) + obs.height) continue;
        const dx = nx - obs.x;
        const dz = nz - obs.z;
        if (dx * dx + dz * dz < obs.radius * obs.radius) {
          hitObs = true;
          break;
        }
      }
      if (hitObs) {
        p.x = nx;
        p.y = ny;
        p.z = nz;
        p.stuck = true;
        p.age = 0;
        continue;
      }

      // Entity hit check (headshot bonus + mount hits)
      let hitEntity = false;
      for (const target of this.entities.values()) {
        if (target.id === p.ownerId || target.team === p.team || target.combatState === 'dead') continue;
        const dx = nx - target.x;
        const dz = nz - target.z;
        const bodyTop = target.y + (target.horseId ? 2.65 : 1.98);
        const riderFloor = target.y + (target.horseId ? 1.1 : 0);
        if (dx * dx + dz * dz < 0.72 * 0.72 && ny >= riderFloor && ny <= bodyTop) {
          const attacker = this.entities.get(p.ownerId) ?? null;
          const tf = forwardXZ(target.yaw);
          const pl = Math.max(0.1, Math.hypot(p.vx, p.vz));
          const facingArrow = (-p.vx / pl) * tf.x + (-p.vz / pl) * tf.z > 0.15;
          const hasShield =
            target.combatState === 'block' &&
            target.shieldHp > 0 &&
            !WEAPON_SPECS[activeWeaponOf(target)].twoHanded &&
            target.activeSlot === 0;
          if (facingArrow && hasShield) {
            target.shieldHp = Math.max(0, target.shieldHp - 18);
            this.pendingEvents.push({
              type: 'shield_block',
              x: nx,
              y: ny,
              z: nz,
              attackerId: p.ownerId,
              targetId: target.id,
            });
          } else {
            const headshotThreshold = target.y + (target.horseId ? 2.18 : 1.44);
            const isHeadshot = ny >= headshotThreshold;
            const headMult = isHeadshot ? 1.55 : 1.0;
            const finalDmg = Math.max(8, Math.round(p.damage * headMult * (1 - UNIT_CLASSES[target.classId].armor * 0.65)));
            this.applyDirectDamage(attacker, target, finalDmg, 'bow', false, 0, undefined, isHeadshot ? 'headshot' : undefined);
          }
          hitEntity = true;
          break;
        }
        // Hit enemy warhorse beneath rider
        if (target.horseId && dx * dx + dz * dz < 0.92 * 0.92 && ny >= target.y + 0.25 && ny < target.y + 1.3) {
          const h = this.horses.get(target.horseId);
          if (h && h.hp > 0) {
            h.hp = Math.max(0, h.hp - Math.round(p.damage * 0.95));
            this.pendingEvents.push({
              type: 'hit',
              x: nx,
              y: ny,
              z: nz,
              attackerId: p.ownerId,
              targetId: target.id,
              damage: Math.round(p.damage * 0.95),
              weapon: 'bow',
            });
            if (h.hp <= 0) {
              h.riderId = null;
              target.horseId = null;
              target.combatState = 'stun';
              target.stateTime = 0;
              target.stateDuration = 0.8;
            }
            hitEntity = true;
            break;
          }
        }
      }
      if (hitEntity) {
        this.projectiles.splice(i, 1);
        continue;
      }

      p.x = nx;
      p.y = ny;
      p.z = nz;
    }
  }

  private resolveArenaBounds(obj: { x: number; z: number }, radius: number): void {
    const arenaR = getArenaRadius(this.mode) - radius;
    const dist = Math.hypot(obj.x, obj.z);
    if (dist > arenaR && dist > 0.001) {
      obj.x = (obj.x / dist) * arenaR;
      obj.z = (obj.z / dist) * arenaR;
    }
    const obstacles = getActiveObstacles(this.mode);
    for (const obs of obstacles) {
      const dx = obj.x - obs.x;
      const dz = obj.z - obs.z;
      const minD = obs.radius + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        obj.x = obs.x + (dx / d) * minD;
        obj.z = obs.z + (dz / d) * minD;
      }
    }
  }

  private resolveUnitSeparation(): void {
    const alive: InternalEntity[] = [];
    for (const e of this.entities.values()) {
      if (e.combatState !== 'dead') alive.push(e);
    }
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j];
        const minDist = (a.horseId ? 1.15 : 0.62) + (b.horseId ? 1.15 : 0.62);
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDist * minDist && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (minDist - d) * 0.45;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
          if (a.horseId) {
            const h = this.horses.get(a.horseId);
            if (h) {
              h.x = a.x;
              h.z = a.z;
            }
          }
          if (b.horseId) {
            const h = this.horses.get(b.horseId);
            if (h) {
              h.x = b.x;
              h.z = b.z;
            }
          }
        }
      }
    }
  }

  private updateBotAI(bot: InternalEntity, dt: number): void {
    const diff = DIFFICULTY_PARAMS[this.difficulty];
    bot.aiThinkTimer -= dt;
    bot.aiActionTimer -= dt;
    bot.aiKickCooldown -= dt;

    // Find closest enemy + team commander (first human on team)
    let target: InternalEntity | null = null;
    let bestDist = Infinity;
    let commander: InternalEntity | null = null;

    for (const e of this.entities.values()) {
      if (e.combatState === 'dead') continue;
      if (e.team === bot.team) {
        if (!e.isBot && !commander) commander = e;
        continue;
      }
      const d = Math.hypot(e.x - bot.x, e.z - bot.z);
      if (d < bestDist) {
        bestDist = d;
        target = e;
      }
    }

    const order: SquadOrder = bot.team === 'valoria' ? this.valoriaOrder : this.carmesiOrder;
    const inp = bot.input;
    inp.moveForward = 0;
    inp.moveRight = 0;
    inp.sprint = false;
    inp.attackHeld = false;
    inp.blockHeld = false;
    inp.kickPressed = false;
    inp.mountPressed = false;

    if (!target) return;

    const dx = target.x - bot.x;
    const dz = target.z - bot.z;
    const dist = Math.hypot(dx, dz);
    const angleToTarget = Math.atan2(-dx, -dz);

    // Check if enemy is actively swinging at us
    const enemyAttacking =
      (target.combatState === 'windup' || target.combatState === 'release') &&
      dist < 4.3 &&
      !WEAPON_SPECS[activeWeaponOf(target)].isRanged;

    // Smoothly turn yaw toward enemy
    let desiredYaw = angleToTarget;
    let moveTargetDist = dist;

    // Honor player's Mount & Blade squad orders!
    if (this.mode !== 'duel' && order === 'follow' && commander && dist > 6.5) {
      const cx = commander.x - bot.x;
      const cz = commander.z - bot.z;
      moveTargetDist = Math.hypot(cx, cz);
      if (moveTargetDist > 4.2) {
        desiredYaw = Math.atan2(-cx, -cz);
        inp.moveForward = 1;
        inp.sprint = moveTargetDist > 9;
        bot.yaw = desiredYaw;
        inp.yaw = desiredYaw;
        return;
      }
    } else if (this.mode !== 'duel' && order === 'shieldwall' && dist > 4.5) {
      const anchorX = commander ? commander.x : 0;
      const anchorZ = commander ? commander.z : bot.team === 'valoria' ? 6 : -6;
      const dAnchor = Math.hypot(anchorX - bot.x, anchorZ - bot.z);
      if (dAnchor > 5.5) {
        desiredYaw = Math.atan2(-(anchorX - bot.x), -(anchorZ - bot.z));
        inp.moveForward = 0.85;
        inp.yaw = desiredYaw;
        return;
      } else {
        inp.yaw = angleToTarget;
        inp.blockHeld = bot.shieldHp > 0;
        return;
      }
    }

    const yawDiff = normalizeAngle(desiredYaw - bot.yaw);
    inp.yaw = normalizeAngle(bot.yaw + clamp(yawDiff, -dt * 7.5, dt * 7.5));
    inp.pitch = clamp((target.y - bot.y) / Math.max(4, dist) + (bot.classId === 'archer' ? dist * 0.0085 : 0), -0.45, 0.45);

    // Switch archer to dagger in close quarters, and knight to lance on long cavalry runs
    if (bot.classId === 'archer') {
      if (dist < 6.0 || bot.arrows <= 0) bot.activeSlot = 1;
      else bot.activeSlot = 0;
    } else if (bot.classId === 'knight' && bot.horseId) {
      bot.activeSlot = dist > 10.5 ? 1 : 0;
    }

    const weapon = WEAPON_SPECS[activeWeaponOf(bot)];

    // Archer ranged behavior
    if (weapon.isRanged) {
      if (dist > 22) inp.moveForward = 0.7;
      else if (dist < 11) inp.moveForward = -0.85;
      else {
        if (bot.aiThinkTimer <= 0) {
          bot.aiThinkTimer = 0.9 + Math.random() * 0.9;
          bot.aiStrafeDir = -bot.aiStrafeDir;
        }
        inp.moveRight = bot.aiStrafeDir * 0.65;
      }
      if (Math.abs(yawDiff) < 0.25 && dist < 44) {
        inp.yaw = normalizeAngle(angleToTarget + (Math.random() - 0.5) * diff.aimSpread);
        if (bot.combatState === 'idle') {
          inp.attackHeld = true;
          bot.aiActionTimer = 0.68 + Math.random() * 0.3;
        } else if (bot.combatState === 'windup' && bot.aiActionTimer > 0) {
          inp.attackHeld = true;
        }
      }
      return;
    }

    // Melee & Cavalry AI
    if (bot.aiThinkTimer <= 0) {
      bot.aiThinkTimer = 0.45 + Math.random() * 0.65;
      bot.aiStrafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    // Block incoming attack based on difficulty
    if (enemyAttacking && Math.random() < diff.blockChance && bot.combatState !== 'release') {
      inp.blockHeld = true;
      inp.blockDir = mirrorDirectionForDefender(target.attackDir);
      if (dist < weapon.reach * 0.95) inp.moveForward = -0.35;
      inp.moveRight = bot.aiStrafeDir * 0.45;
      return;
    }

    // Maintain combat spacing
    if (bot.horseId) {
      if (dist > 4.2) {
        inp.moveForward = 1;
        inp.sprint = dist > 9;
      } else {
        inp.moveForward = 0.85;
        inp.moveRight = bot.aiStrafeDir * 0.35;
      }
    } else if (dist > weapon.reach * 0.88) {
      inp.moveForward = 1;
      inp.sprint = dist > 7.5;
      inp.moveRight = order === 'skirmish' ? bot.aiStrafeDir * 0.65 : bot.aiStrafeDir * 0.25;
    } else if (dist < weapon.reach * 0.52) {
      inp.moveForward = -0.6;
      inp.moveRight = bot.aiStrafeDir * 0.65;
    } else {
      inp.moveRight = bot.aiStrafeDir * 0.65;
    }

    // Occasionally kick a blocking player
    if (
      !bot.horseId &&
      target.combatState === 'block' &&
      dist < 1.75 &&
      bot.aiKickCooldown <= 0 &&
      Math.random() < 0.38
    ) {
      inp.kickPressed = true;
      bot.aiKickCooldown = 2.6 + Math.random() * 2.0;
      return;
    }

    // Attack timing + occasional feint on Veteran/Champion
    if (bot.combatState === 'windup') {
      if (bot.aiShouldFeint && bot.stateTime > 0.16 && bot.stateTime < 0.28) {
        bot.aiShouldFeint = false;
        inp.blockHeld = true; // cancel into feint!
        inp.blockDir = randomDir();
      } else if (bot.stateTime < weapon.windupTime * 1.15) {
        inp.attackHeld = true;
      } else {
        inp.attackHeld = false; // release!
      }
    } else if (bot.combatState === 'idle' && dist <= weapon.reach + (bot.horseId ? 1.8 : 0.45)) {
      if (bot.aiActionTimer <= 0 && Math.random() < diff.aggro) {
        inp.attackDir = bot.classId === 'spearman' && Math.random() < 0.65 ? 'down' : randomDir();
        inp.attackHeld = true;
        bot.aiShouldFeint = Math.random() < diff.feintChance;
        bot.aiActionTimer = 0.4 + Math.random() * 0.55;
      }
    }
  }

  public buildSnapshot(): WorldSnapshot {
    let valAlive = 0;
    let carAlive = 0;
    const entities: EntitySnapshot[] = [];
    for (const e of this.entities.values()) {
      if (e.combatState !== 'dead') {
        if (e.team === 'valoria') valAlive++;
        else carAlive++;
      }
      const h = e.horseId ? this.horses.get(e.horseId) : null;
      entities.push({
        id: e.id,
        name: e.name,
        team: e.team,
        classId: e.classId,
        isBot: e.isBot,
        x: e.x,
        y: e.y,
        z: e.z,
        vx: e.vx,
        vz: e.vz,
        yaw: e.yaw,
        pitch: e.pitch,
        hp: Math.round(e.hp),
        maxHp: e.maxHp,
        shieldHp: Math.round(e.shieldHp),
        shieldMaxHp: e.shieldMaxHp,
        activeSlot: e.activeSlot,
        weapon: activeWeaponOf(e),
        mounted: Boolean(h && h.hp > 0),
        horseHp: h ? Math.round(h.hp) : 0,
        horseSpeed: h ? Number(h.speed.toFixed(1)) : 0,
        combatState: e.combatState,
        stateTime: Number(e.stateTime.toFixed(3)),
        stateDuration: Number(e.stateDuration.toFixed(3)),
        attackDir: e.attackDir,
        blockDir: e.blockDir,
        stamina: Math.round(e.stamina),
        kills: e.kills,
        deaths: e.deaths,
        assists: e.assists,
        score: e.score,
        arrows: e.arrows,
        respawnTimer: Math.max(0, Number(e.respawnTimer.toFixed(1))),
        couchedReady: Boolean(
          h && h.hp > 0 && activeWeaponOf(e) === 'spear' && h.speed >= 9.6 && e.couchedCooldown <= 0,
        ),
        riposteReady: e.riposteTimer > 0,
      });
    }

    const horses: HorseSnapshot[] = [];
    for (const h of this.horses.values()) {
      horses.push({
        id: h.id,
        x: h.x,
        y: h.y,
        z: h.z,
        yaw: h.yaw,
        hp: Math.round(h.hp),
        maxHp: h.maxHp,
        speed: Number(h.speed.toFixed(1)),
        riderId: h.riderId,
        team: h.team,
      });
    }

    const projectiles: ProjectileSnapshot[] = this.projectiles.map((p) => ({
      id: p.id,
      ownerId: p.ownerId,
      team: p.team,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
      stuck: p.stuck,
    }));

    const events = this.pendingEvents;
    this.pendingEvents = [];

    return {
      tick: this.tick,
      roomId: this.id,
      roomName: this.name,
      mode: this.mode,
      phase: this.phase,
      round: this.round,
      roundTimer: Math.ceil(this.roundTimer),
      phaseTimer: Number(Math.max(0, this.phaseTimer).toFixed(1)),
      winner: this.winner,
      valoriaScore: this.valoriaScore,
      carmesiScore: this.carmesiScore,
      valoriaAlive: valAlive,
      carmesiAlive: carAlive,
      valoriaTickets: Math.ceil(this.valoriaTickets),
      carmesiTickets: Math.ceil(this.carmesiTickets),
      bannerProgress: Number(this.bannerProgress.toFixed(3)),
      bannerOwner: this.bannerOwner,
      valoriaOrder: this.valoriaOrder,
      carmesiOrder: this.carmesiOrder,
      difficulty: this.difficulty,
      botCountPerTeam: this.botCountPerTeam,
      entities,
      horses,
      projectiles,
      events,
    };
  }
}

export class GameServerManager {
  public rooms = new Map<string, GameRoom>();

  constructor() {
    // Seed two lively public rooms ready to join immediately
    const skirmish = new GameRoom({
      id: 'VALORIA-1',
      name: 'Campos de Valoria',
      mode: 'skirmish',
      botCountPerTeam: 5,
      difficulty: 'veteran',
      isDefaultPublic: true,
    });
    const duel = new GameRoom({
      id: 'DUELO-1',
      name: 'Arena de Duelos 1v1',
      mode: 'duel',
      botCountPerTeam: 1,
      difficulty: 'veteran',
      isDefaultPublic: true,
    });
    this.rooms.set(skirmish.id, skirmish);
    this.rooms.set(duel.id, duel);
  }

  public createRoom(options: {
    name: string;
    mode: GameMode;
    botCountPerTeam: number;
    difficulty: BotDifficulty;
  }): GameRoom {
    const room = new GameRoom(options);
    this.rooms.set(room.id, room);
    return room;
  }

  public listRooms(): RoomSummary[] {
    return Array.from(this.rooms.values()).map((r) => r.getSummary());
  }

  public stepAll(dt: number): void {
    const now = Date.now();
    for (const [id, room] of this.rooms.entries()) {
      // Only simulate rooms with humans connected (saves CPU) except keep public rooms paused gently when empty
      if (room.getHumanCount() > 0) {
        room.step(dt);
      } else if (!room.isDefaultPublic && now - room.lastHumanAt > 120_000) {
        this.rooms.delete(id);
      }
    }
  }
}
