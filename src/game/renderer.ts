import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AttackDirection,
  clamp,
  ClientInputState,
  EntitySnapshot,
  GameMode,
  getActiveObstacles,
  getArenaRadius,
  groundHeightAt,
  KillFeedItem,
  normalizeAngle,
  SquadOrder,
  TeamId,
  WorldSnapshot,
} from '../../shared/types';
import { MedievalAudio } from './audio';
import {
  buildMedievalTent,
  buildOakTree,
  buildObstacleMesh,
  buildPineTree,
  buildSupplyCart,
  CharacterRig,
  createCharacterRig,
  createHorseRig,
  HorseRig,
} from './models';
import { createProceduralTextures, ProceduralTextureSet } from './textures';

export interface HudFrameData {
  player: EntitySnapshot | null;
  incomingDir: AttackDirection | null;
  incomingUrgency: number; // 0..1
  attackDir: AttackDirection;
  blockDir: AttackDirection;
  pointerLocked: boolean;
  cameraMode: 'third' | 'first';
  bowZooming: boolean;
  localChargeRatio: number;
  combatFeedback: { text: string; kind: 'hit' | 'parry' | 'chamber' | 'kick' | 'speed'; age: number } | null;
  markers: Array<{
    id: string;
    name: string;
    team: TeamId;
    isBot: boolean;
    hpRatio: number;
    screenX: number;
    screenY: number;
    dist: number;
  }>;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
}

const _vec3 = new THREE.Vector3();
const _targetCam = new THREE.Vector3();
const _lookAt = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class BattlefieldRenderer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  public audio: MedievalAudio;
  private isSoftwareGl: boolean;

  private obstaclesGroup = new THREE.Group();
  private perimeterGroup = new THREE.Group();
  private bannerFlagMesh!: THREE.Mesh;
  private bannerMat!: THREE.MeshStandardMaterial;
  private brazierFlames: THREE.Mesh[] = [];
  private brazierLights: THREE.PointLight[] = [];
  private flagsToWave: THREE.Mesh[] = [];

  private entityRigs = new Map<
    string,
    {
      rig: CharacterRig;
      team: TeamId;
      classId: string;
      smoothX: number;
      smoothY: number;
      smoothZ: number;
      smoothYaw: number;
      walkCycle: number;
      hipYaw: number;
      flash: number;
    }
  >();
  private horseRigs = new Map<
    string,
    {
      rig: HorseRig;
      smoothX: number;
      smoothY: number;
      smoothZ: number;
      smoothYaw: number;
      prevYaw: number;
      bank: number;
      gallopCycle: number;
      hoofTimer: number;
    }
  >();
  private arrowMeshes = new Map<string, THREE.Mesh>();
  private arrowGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.95, 5);
  private arrowMat = new THREE.MeshStandardMaterial({ color: 0xdccaa4, roughness: 0.8 });

  private particles: Particle[] = [];
  private sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
  private bloodMat = new THREE.MeshBasicMaterial({ color: 0x9e1b1b });
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd270 });
  private dustMat = new THREE.MeshBasicMaterial({ color: 0xb9aa8c, transparent: true, opacity: 0.55 });

  private currentMode: GameMode = 'skirmish';
  private snapshot: WorldSnapshot | null = null;
  private playerId: string | null = null;
  private inMatch = false;

  // Player controls & camera
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0.06;
  private attackDir: AttackDirection = 'right';
  private blockDir: AttackDirection = 'right';
  private attackHeld = false;
  private blockHeld = false;
  private kickQueued = false;
  private mountQueued = false;
  private activeSlot: 0 | 1 = 0;
  private inputSeq = 0;
  private pointerLocked = false;
  private cameraMode: 'third' | 'first' = 'third';
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hasLastMouse = false;
  private dirAccumX = 0;
  private dirAccumY = 0;
  private localAttackTimer = 0;
  private localPredX = 0;
  private localPredZ = 0;
  private hasLocalPred = false;
  private localPredMounted = false;
  private camShake = 0;
  private hitstopTimer = 0;
  private inputAccum = 0;
  private hudAccum = 0;
  private killFeedSeq = 1;
  private lobbyAngle = 0;
  private combatFeedback: HudFrameData['combatFeedback'] = null;
  private smoothedCamPos = new THREE.Vector3(0, 12, 34);
  private smoothedLookAt = new THREE.Vector3(0, 2, 0);
  private baseFov = 62;
  private mountedRiderMap = new Map<string, { smoothYaw: number; bounceY: number; bank: number; speed: number }>();

  private frameId = 0;
  private clock = new THREE.Clock();
  private disposed = false;

  private onSendInput: (input: ClientInputState) => void;
  private onOrderKey: (order: SquadOrder) => void;
  private onHudUpdate: (data: HudFrameData) => void;
  private onKillFeed: (item: KillFeedItem) => void;
  private onToggleScoreboard: (visible: boolean) => void;

  constructor(
    container: HTMLElement,
    callbacks: {
      onSendInput: (input: ClientInputState) => void;
      onOrderKey: (order: SquadOrder) => void;
      onHudUpdate: (data: HudFrameData) => void;
      onKillFeed: (item: KillFeedItem) => void;
      onToggleScoreboard: (visible: boolean) => void;
    },
  ) {
    this.container = container;
    this.onSendInput = callbacks.onSendInput;
    this.onOrderKey = callbacks.onOrderKey;
    this.onHudUpdate = callbacks.onHudUpdate;
    this.onKillFeed = callbacks.onKillFeed;
    this.onToggleScoreboard = callbacks.onToggleScoreboard;

    this.audio = new MedievalAudio();
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0xcab999);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0xcab999, 0.0078);

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.15,
      360,
    );

    // Studio environment map for crisp metallic steel reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    this.setupLighting();
    this.buildSkyAndTerrain();
    this.scene.add(this.obstaclesGroup);
    this.scene.add(this.perimeterGroup);
    this.rebuildArenaProps('skirmish');
    this.arrowGeo.rotateX(Math.PI / 2);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private setupLighting(): void {
    // Cool sky / warm earth hemisphere fill
    const hemi = new THREE.HemisphereLight(0xcce2f5, 0x6e5c3e, 0.85);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    // Warm golden-hour directional sun key light
    const sun = new THREE.DirectionalLight(0xffdfb0, 1.9);
    sun.position.set(52, 68, 42);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    const d = 58;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 190;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);

    // Cool rim backlight for silhouette separation
    const rim = new THREE.DirectionalLight(0x9cb8d8, 0.45);
    rim.position.set(-45, 28, -50);
    this.scene.add(rim);
  }

  private buildSkyAndTerrain(): void {
    // Subtle sunlit gradient sky dome
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sCtx = skyCanvas.getContext('2d')!;
    const grad = sCtx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#4f7399');
    grad.addColorStop(0.45, '#9ab2c2');
    grad.addColorStop(0.68, '#d9c6a3');
    grad.addColorStop(1.0, '#baa480');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 4, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(240, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    this.scene.add(skyDome);

    // Rolling terrain mesh driven by shared groundHeightAt()
    const size = 240;
    const segs = 96;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = groundHeightAt(x, z);
      pos.setY(i, y);
      const r = Math.hypot(x, z);
      if (r < 12.5) {
        c.setHex(0xb8a98d); // dusty stone courtyard center
      } else if (r < 18) {
        c.setHex(0x9a996e);
      } else if (r > 60) {
        c.setHex(0x7c8754);
      } else {
        c.setHex(0x90a360);
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      map: this.textures.terrainGrass,
      bumpMap: this.textures.terrainBump,
      bumpScale: 0.08,
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    });
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);

    // Central weathered stone courtyard ring with deep mortar bump
    const ringGeo = new THREE.RingGeometry(8.5, 13.8, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      map: this.textures.castleStone,
      bumpMap: this.textures.castleStoneBump,
      bumpScale: 0.06,
      color: 0xc8bfb0,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = groundHeightAt(0, 0) + 0.04;
    ring.receiveShadow = true;
    this.scene.add(ring);

    // Central tall capture banner pole
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b3522, roughness: 0.85, metalness: 0.05 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 9.2, 8), poleMat);
    pole.position.y = groundHeightAt(0, 0) + 4.5;
    pole.castShadow = true;
    this.scene.add(pole);

    const finial = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28),
      new THREE.MeshStandardMaterial({ color: 0xd9b355, roughness: 0.28, metalness: 0.88 }),
    );
    finial.position.y = groundHeightAt(0, 0) + 9.2;
    this.scene.add(finial);

    this.bannerMat = new THREE.MeshStandardMaterial({
      color: 0xe6dcc8,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    this.bannerFlagMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.45, 6, 2), this.bannerMat);
    this.bannerFlagMesh.position.set(1.35, groundHeightAt(0, 0) + 7.4, 0);
    this.bannerFlagMesh.castShadow = true;
    this.scene.add(this.bannerFlagMesh);
    this.flagsToWave.push(this.bannerFlagMesh);

    // Faction approach banners at Valoria & Carmesi spawns
    const addTeamStandard = (team: TeamId, x: number, z: number) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6.4, 6), poleMat);
      p.position.set(x, groundHeightAt(x, z) + 3.2, z);
      p.castShadow = true;
      const fm = new THREE.MeshStandardMaterial({
        map: team === 'valoria' ? this.textures.bannerValoria : this.textures.bannerCarmesi,
        roughness: 0.86,
        side: THREE.DoubleSide,
      });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.5, 2, 4), fm);
      flag.position.set(x, groundHeightAt(x, z) + 4.9, z + 0.18);
      this.scene.add(p, flag);
      this.flagsToWave.push(flag);
    };
    addTeamStandard('valoria', -10, 32);
    addTeamStandard('valoria', 10, 32);
    addTeamStandard('carmesi', -10, -32);
    addTeamStandard('carmesi', 10, -32);

    // Heraldic spawn camp tents & wooden supply carts for real battlefield scale
    const vTent1 = buildMedievalTent('valoria', this.textures);
    vTent1.position.set(-19, groundHeightAt(-19, 44), 44);
    vTent1.rotation.y = 2.7;
    const vTent2 = buildMedievalTent('valoria', this.textures);
    vTent2.position.set(19, groundHeightAt(19, 45), 45);
    vTent2.rotation.y = -2.7;
    const vCart = buildSupplyCart(this.textures);
    vCart.position.set(12, groundHeightAt(12, 41), 41);
    vCart.rotation.y = 0.65;

    const cTent1 = buildMedievalTent('carmesi', this.textures);
    cTent1.position.set(-19, groundHeightAt(-19, -44), -44);
    cTent1.rotation.y = 0.45;
    const cTent2 = buildMedievalTent('carmesi', this.textures);
    cTent2.position.set(19, groundHeightAt(19, -45), -45);
    cTent2.rotation.y = -0.45;
    const cCart = buildSupplyCart(this.textures);
    cCart.position.set(-12, groundHeightAt(-12, -41), -41);
    cCart.rotation.y = -2.45;

    this.scene.add(vTent1, vTent2, vCart, cTent1, cTent2, cCart);

    // Instanced meadow grass tufts across the sunlit battlefield
    const tuftCount = 320;
    const tuftGeo = new THREE.PlaneGeometry(0.95, 0.72);
    const tuftMat = new THREE.MeshStandardMaterial({
      map: this.textures.grassTuft,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
    });
    const grassInstA = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const grassInstB = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    const gDummy = new THREE.Object3D();
    for (let i = 0; i < tuftCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 14 + Math.random() * 52;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      const y = groundHeightAt(x, z);
      const s = 0.75 + Math.random() * 0.75;
      const rot = Math.random() * Math.PI;
      gDummy.position.set(x, y + 0.3 * s, z);
      gDummy.rotation.set(0, rot, 0);
      gDummy.scale.setScalar(s);
      gDummy.updateMatrix();
      grassInstA.setMatrixAt(i, gDummy.matrix);
      gDummy.rotation.set(0, rot + Math.PI / 2, 0);
      gDummy.updateMatrix();
      grassInstB.setMatrixAt(i, gDummy.matrix);
    }
    grassInstA.computeBoundingSphere();
    grassInstB.computeBoundingSphere();
    this.scene.add(grassInstA, grassInstB);

    // Realistic mixed Pine & Oak European forest ringing the valley perimeter
    const treeTotal = 64;
    for (let i = 0; i < treeTotal; i++) {
      const ang = (i / treeTotal) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
      const dist = 65 + Math.random() * 38;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      const y = groundHeightAt(x, z);
      const scale = 0.88 + Math.random() * 0.48;
      const tree = i % 3 === 0 ? buildOakTree(this.textures, scale) : buildPineTree(this.textures, scale);
      tree.position.set(x, y - 0.15, z);
      tree.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(tree);
    }
  }

  private rebuildArenaProps(mode: GameMode): void {
    this.currentMode = mode;
    this.obstaclesGroup.clear();
    this.perimeterGroup.clear();
    this.brazierFlames = [];
    this.brazierLights = [];

    for (const obs of getActiveObstacles(mode)) {
      const mesh = buildObstacleMesh(obs, this.textures);
      mesh.position.set(obs.x, groundHeightAt(obs.x, obs.z), obs.z);
      const flame = mesh.getObjectByName('brazier_flame') as THREE.Mesh | undefined;
      if (flame) {
        this.brazierFlames.push(flame);
        if (!this.isSoftwareGl) {
          const light = new THREE.PointLight(0xff8a36, 10, 14, 1.8);
          light.position.set(0, 2.2, 0);
          mesh.add(light);
          this.brazierLights.push(light);
        }
      }
      this.obstaclesGroup.add(mesh);
    }

    // Natural perimeter fence/palisade markers so playable bounds read clearly
    const arenaR = getArenaRadius(mode);
    const postCount = mode === 'duel' ? 28 : 44;
    const postMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodPlank,
      color: 0x6b4e34,
      roughness: 0.9,
    });
    const postGeo = new THREE.CylinderGeometry(0.18, 0.24, mode === 'duel' ? 1.55 : 2.35, 6);
    const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      const ang = (i / postCount) * Math.PI * 2;
      const x = Math.cos(ang) * arenaR;
      const z = Math.sin(ang) * arenaR;
      const y = groundHeightAt(x, z);
      dummy.position.set(x, y + (mode === 'duel' ? 0.65 : 1.05), z);
      dummy.rotation.set(0, ang, (Math.random() - 0.5) * 0.08);
      dummy.scale.set(1, 0.9 + Math.random() * 0.25, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    posts.computeBoundingSphere();
    this.perimeterGroup.add(posts);
  }

  public setSessionState(inMatch: boolean, playerId: string | null, mode?: GameMode): void {
    this.inMatch = inMatch;
    this.playerId = playerId;
    if (mode && mode !== this.currentMode) {
      this.rebuildArenaProps(mode);
    }
    if (!inMatch) {
      this.snapshot = null;
      this.hasLocalPred = false;
      this.hasLastMouse = false;
      this.attackHeld = false;
      this.blockHeld = false;
      this.clearDynamicEntities();
      this.releasePointerLock();
    }
  }

  public setCameraMode(mode: 'third' | 'first'): void {
    this.cameraMode = mode;
  }

  public setActiveSlot(slot: 0 | 1): void {
    this.activeSlot = slot;
  }

  public toggleCameraMode(): 'third' | 'first' {
    this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third';
    return this.cameraMode;
  }

  public requestPointerLock(): void {
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Fallback mouse aiming works seamlessly even if iframe restricts pointer lock
    }
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
  }

  public pushSnapshot(snap: WorldSnapshot): void {
    if (snap.mode !== this.currentMode) {
      this.rebuildArenaProps(snap.mode);
    }
    this.snapshot = snap;

    // Process combat events immediately for crisp SFX, particles, and feedback
    for (const ev of snap.events) {
      const involvesMe = ev.attackerId === this.playerId || ev.targetId === this.playerId;
      switch (ev.type) {
        case 'swing':
          if (involvesMe) this.audio.playSwing(ev.weapon === 'greatsword', 0.22);
          break;
        case 'arrow_fire':
          this.audio.playBowRelease(involvesMe ? 0.26 : 0.12);
          break;
        case 'hit':
          this.spawnBurst(ev.x, ev.y, ev.z, ev.tag === 'couch' || ev.tag === 'brace' ? 'spark' : 'blood', ev.tag ? 11 : 7);
          this.audio.playHit((ev.damage ?? 0) >= 34, involvesMe ? 0.34 : 0.16);
          if (ev.tag === 'headshot' && involvesMe) {
            this.audio.playHeadshotPing(0.28);
          } else if ((ev.tag === 'couch' || ev.tag === 'brace') && involvesMe) {
            this.audio.playParry(true, 0.28);
          }
          if (ev.attackerId === this.playerId) {
            const tagPrefix =
              ev.tag === 'headshot'
                ? '¡Cabeza! '
                : ev.tag === 'couch'
                ? '¡Lanza en ristre! '
                : ev.tag === 'brace'
                ? '¡Antijinete! '
                : ev.tag === 'cleave'
                ? 'Tajo doble · '
                : ev.tag === 'riposte'
                ? 'Contraataque · '
                : '';
            const speedText = !tagPrefix && ev.speedBonusPct && ev.speedBonusPct >= 12 ? ` · +${ev.speedBonusPct}% vel.` : '';
            this.combatFeedback = {
              text: `${tagPrefix}-${ev.damage ?? 0}${speedText}`,
              kind: ev.tag === 'couch' || ev.tag === 'headshot' || ev.tag === 'riposte' || speedText ? 'speed' : ev.tag === 'brace' ? 'parry' : 'hit',
              age: 0,
            };
            this.camShake = Math.max(this.camShake, ev.tag === 'couch' || ev.weapon === 'greatsword' ? 0.24 : 0.14);
          } else if (ev.targetId === this.playerId) {
            this.camShake = Math.max(this.camShake, 0.26);
          }
          break;
        case 'shield_block':
          this.spawnBurst(ev.x, ev.y, ev.z, 'spark', 6);
          this.audio.playShieldBlock(involvesMe ? 0.34 : 0.15);
          if (involvesMe) {
            this.combatFeedback = { text: 'Bloqueo con escudo', kind: 'parry', age: 0 };
            this.camShake = Math.max(this.camShake, 0.12);
          }
          break;
        case 'parry':
          this.spawnBurst(ev.x, ev.y, ev.z, 'spark', 11);
          this.audio.playParry(false, involvesMe ? 0.36 : 0.18);
          if (involvesMe) {
            this.combatFeedback = { text: 'Parada · Contraataque listo', kind: 'parry', age: 0 };
            this.hitstopTimer = 0.04;
            this.camShake = Math.max(this.camShake, 0.18);
          }
          break;
        case 'chamber':
          this.spawnBurst(ev.x, ev.y, ev.z, 'spark', 18);
          this.audio.playParry(true, 0.42);
          if (involvesMe) {
            this.combatFeedback = { text: 'Contragolpe maestro', kind: 'chamber', age: 0 };
            this.hitstopTimer = 0.065;
            this.camShake = Math.max(this.camShake, 0.28);
          }
          break;
        case 'kick_break':
          this.spawnBurst(ev.x, ev.y, ev.z, 'dust', 9);
          this.audio.playKickBreak(involvesMe ? 0.34 : 0.15);
          if (involvesMe) {
            this.combatFeedback = {
              text: ev.tag === 'shield_bash' ? 'Golpe de escudo' : 'Guardia rota',
              kind: 'kick',
              age: 0,
            };
            this.camShake = Math.max(this.camShake, 0.2);
          }
          break;
        case 'trample':
          this.spawnBurst(ev.x, ev.y, ev.z, 'dust', 10);
          this.audio.playHit(true, involvesMe ? 0.34 : 0.16);
          if (involvesMe) this.camShake = Math.max(this.camShake, 0.3);
          break;
        case 'horn':
          this.audio.playWarHorn(0.18);
          break;
        case 'kill':
          if (ev.attackerName && ev.targetName && ev.attackerTeam && ev.targetTeam) {
            const weaponLabel =
              ev.weapon === 'bow'
                ? 'Arco'
                : ev.weapon === 'greatsword'
                ? 'Espadón'
                : ev.weapon === 'spear'
                ? 'Lanza'
                : ev.weapon === 'dagger'
                ? 'Daga'
                : 'Espada';
            this.onKillFeed({
              id: this.killFeedSeq++,
              attackerName: ev.attackerName,
              attackerTeam: ev.attackerTeam,
              targetName: ev.targetName,
              targetTeam: ev.targetTeam,
              weapon: weaponLabel,
              time: performance.now(),
            });
          }
          break;
      }
    }
  }

  private spawnBurst(x: number, y: number, z: number, kind: 'blood' | 'spark' | 'dust', count: number): void {
    const mat = kind === 'blood' ? this.bloodMat : kind === 'spark' ? this.sparkMat : this.dustMat;
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 90) break;
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const speed = kind === 'spark' ? 5.5 + Math.random() * 5.0 : 2.2 + Math.random() * 3.2;
      const ang = Math.random() * Math.PI * 2;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(ang) * speed,
        vy: 1.8 + Math.random() * (kind === 'spark' ? 4.2 : 2.6),
        vz: Math.sin(ang) * speed,
        life: 0,
        maxLife: kind === 'dust' ? 0.55 : 0.36 + Math.random() * 0.2,
        gravity: kind === 'dust' ? -1.2 : 14,
      });
    }
  }

  private clearDynamicEntities(): void {
    for (const entry of this.entityRigs.values()) this.scene.remove(entry.rig.root);
    this.entityRigs.clear();
    for (const entry of this.horseRigs.values()) this.scene.remove(entry.rig.root);
    this.horseRigs.clear();
    for (const m of this.arrowMeshes.values()) this.scene.remove(m);
    this.arrowMeshes.clear();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.hasLastMouse = false;
    this.dirAccumX = 0;
    this.dirAccumY = 0;
  };

  private handlePointerLeave = (): void => {
    this.hasLastMouse = false;
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.attackHeld = false;
    this.blockHeld = false;
    this.hasLastMouse = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.inMatch) e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!this.inMatch) return;
    this.keys.add(e.code);

    if (e.code === 'KeyE') this.kickQueued = true;
    if (e.code === 'KeyF') this.mountQueued = true;
    if (e.code === 'Digit1') this.activeSlot = 0;
    if (e.code === 'Digit2') this.activeSlot = 1;
    if (e.code === 'KeyQ') this.activeSlot = this.activeSlot === 0 ? 1 : 0;
    if (e.code === 'KeyV') this.toggleCameraMode();
    if (e.code === 'Tab') {
      e.preventDefault();
      this.onToggleScoreboard(true);
    }

    // Mount & Blade Squad Orders (F1 - F4)
    if (e.code === 'F1') {
      e.preventDefault();
      this.onOrderKey('charge');
    } else if (e.code === 'F2') {
      e.preventDefault();
      this.onOrderKey('follow');
    } else if (e.code === 'F3') {
      e.preventDefault();
      this.onOrderKey('shieldwall');
    } else if (e.code === 'F4') {
      e.preventDefault();
      this.onOrderKey('skirmish');
    }

    // Optional keyboard directional overrides (Arrow keys or I/J/K/L)
    if (e.code === 'ArrowUp' || e.code === 'KeyI') this.setDirection('up');
    else if (e.code === 'ArrowDown' || e.code === 'KeyK') this.setDirection('down');
    else if (e.code === 'ArrowLeft' || e.code === 'KeyJ') this.setDirection('left');
    else if (e.code === 'ArrowRight' || e.code === 'KeyL') this.setDirection('right');
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Tab') {
      this.onToggleScoreboard(false);
    }
  };

  private setDirection(dir: AttackDirection, allowAttack = true, allowBlock = true): void {
    if (allowAttack) this.attackDir = dir;
    if (allowBlock) this.blockDir = dir;
  }

  private isLocalAttackLocked(): boolean {
    if (this.attackHeld) return true;
    const local = this.snapshot?.entities.find((ent) => ent.id === this.playerId);
    return !!local && (local.combatState === 'windup' || local.combatState === 'release');
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.inMatch) return;
    let dx = 0;
    let dy = 0;
    if (this.pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else {
      if (!this.hasLastMouse) {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.hasLastMouse = true;
        return;
      }
      dx = e.clientX - this.lastMouseX;
      dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }

    // Reject sudden re-entry/OS cursor warp spikes
    dx = clamp(dx, -90, 90);
    dy = clamp(dy, -90, 90);

    const localEnt = this.snapshot?.entities.find((ent) => ent.id === this.playerId);
    const isBowZoom = !!localEnt && localEnt.weapon === 'bow' && this.blockHeld;
    const sens = (this.pointerLocked ? 0.0026 : 0.0034) * (isBowZoom ? 0.62 : 1.0);
    this.yaw = normalizeAngle(this.yaw - dx * sens);
    this.pitch = clamp(this.pitch - dy * sens, -0.58, 0.58);

    // Mount & Blade directional gesture with deadzone accumulator.
    // Attack direction locks during windup/release so aiming the camera never flips a swing!
    this.dirAccumX += dx;
    this.dirAccumY += dy;
    const accMag = Math.hypot(this.dirAccumX, this.dirAccumY);
    if (accMag >= 12) {
      const absX = Math.abs(this.dirAccumX);
      const absY = Math.abs(this.dirAccumY);
      const attackLocked = this.isLocalAttackLocked();
      if (absX > absY * 1.2) {
        this.setDirection(this.dirAccumX < 0 ? 'left' : 'right', !attackLocked, true);
        this.dirAccumX = 0;
        this.dirAccumY = 0;
      } else if (absY > absX * 1.2) {
        this.setDirection(this.dirAccumY < 0 ? 'up' : 'down', !attackLocked, true);
        this.dirAccumX = 0;
        this.dirAccumY = 0;
      } else if (accMag >= 28) {
        this.dirAccumX *= 0.4;
        this.dirAccumY *= 0.4;
      }
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.inMatch) return;
    if (e.target !== this.renderer.domElement) return;
    this.audio.unlock();
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.hasLastMouse = true;
    this.dirAccumX = 0;
    this.dirAccumY = 0;
    if (!this.pointerLocked) {
      this.requestPointerLock();
    }
    if (e.button === 0) {
      const localEnt = this.snapshot?.entities.find((ent) => ent.id === this.playerId);
      if (localEnt && localEnt.weapon === 'bow' && localEnt.arrows <= 0) {
        this.combatFeedback = { text: 'Sin flechas · Pulsa Q (Espada corta)', kind: 'kick', age: 0 };
        return;
      }
      this.attackHeld = true;
      this.localAttackTimer = 0;
    }
    if (e.button === 2) {
      this.blockHeld = true;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 0) this.attackHeld = false;
    if (e.button === 2) this.blockHeld = false;
  };

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const rawDt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= rawDt;
      } else {
        this.updateScene(rawDt, elapsed);
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateScene(dt: number, elapsed: number): void {
    // Animate fluttering flags & flickering braziers
    for (let i = 0; i < this.flagsToWave.length; i++) {
      const flag = this.flagsToWave[i];
      flag.rotation.y = Math.sin(elapsed * 2.4 + i) * 0.14;
      flag.rotation.z = Math.cos(elapsed * 1.9 + i) * 0.05;
    }
    for (let i = 0; i < this.brazierFlames.length; i++) {
      const fl = this.brazierFlames[i];
      const s = 0.88 + Math.sin(elapsed * 14 + i * 2) * 0.18;
      fl.scale.set(s, 0.85 + Math.cos(elapsed * 18 + i) * 0.25, s);
      if (this.brazierLights[i]) {
        this.brazierLights[i].intensity = 8.5 + Math.sin(elapsed * 16 + i * 1.7) * 2.4;
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const fade = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.1, fade));
    }

    if (this.combatFeedback) {
      this.combatFeedback.age += dt;
      if (this.combatFeedback.age > 0.95) this.combatFeedback = null;
    }

    this.camShake = Math.max(0, this.camShake - dt * 1.4);

    if (!this.inMatch || !this.snapshot) {
      // Sweeping golden-hour battlefield orbit behind the lobby
      this.lobbyAngle += dt * 0.14;
      this.camera.position.set(Math.cos(this.lobbyAngle) * 34, 15.5, Math.sin(this.lobbyAngle) * 34);
      this.camera.lookAt(0, 3.2, 0);
      return;
    }

    const snap = this.snapshot;

    // Banner height & faction color
    const bannerBase = groundHeightAt(0, 0);
    this.bannerFlagMesh.position.y = bannerBase + 4.4 + (1 - Math.abs(snap.bannerProgress)) * 3.1;
    if (snap.bannerProgress > 0.25) this.bannerMat.color.setHex(0x2854a4);
    else if (snap.bannerProgress < -0.25) this.bannerMat.color.setHex(0xa62626);
    else this.bannerMat.color.setHex(0xe6dcc8);

    // Send throttled player input (25Hz)
    this.inputAccum += dt;
    if (this.inputAccum >= 0.04) {
      this.inputAccum = 0;
      const moveForward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
      const moveRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
      this.onSendInput({
        seq: ++this.inputSeq,
        moveForward,
        moveRight,
        sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
        yaw: this.yaw,
        pitch: this.pitch,
        attackHeld: this.attackHeld,
        blockHeld: this.blockHeld,
        kickPressed: this.kickQueued,
        mountPressed: this.mountQueued,
        attackDir: this.attackDir,
        blockDir: this.blockDir,
        activeSlot: this.activeSlot,
      });
      this.kickQueued = false;
      this.mountQueued = false;
    }

    // Decay mouse direction accumulator when hand pauses so old micro-drifts don't bias new gestures
    const accDecay = Math.exp(-8 * dt);
    this.dirAccumX *= accDecay;
    this.dirAccumY *= accDecay;

    if (this.attackHeld) {
      this.localAttackTimer += dt;
    } else {
      this.localAttackTimer = 0;
    }

    // Sync horses and collect rider transform lookup for mounted alignment
    const seenHorses = new Set<string>();
    this.mountedRiderMap.clear();
    for (const h of snap.horses) {
      seenHorses.add(h.id);
      let entry = this.horseRigs.get(h.id);
      if (!entry) {
        const rig = createHorseRig(h.team, this.textures);
        this.scene.add(rig.root);
        entry = {
          rig,
          smoothX: h.x,
          smoothY: h.y,
          smoothZ: h.z,
          smoothYaw: h.yaw,
          prevYaw: h.yaw,
          bank: 0,
          gallopCycle: 0,
          hoofTimer: 0,
        };
        this.horseRigs.set(h.id, entry);
      }
      const isLocalMount = h.riderId === this.playerId;
      const blend = 1 - Math.exp(-(isLocalMount ? 24 : 18) * dt);
      entry.smoothX += (h.x - entry.smoothX) * blend;
      entry.smoothY += (h.y - entry.smoothY) * blend;
      entry.smoothZ += (h.z - entry.smoothZ) * blend;
      entry.smoothYaw += normalizeAngle(h.yaw - entry.smoothYaw) * blend;

      const yawRate = normalizeAngle(entry.smoothYaw - entry.prevYaw) / Math.max(0.008, dt);
      entry.prevYaw = entry.smoothYaw;
      const absSpeed = Math.abs(h.speed);
      const targetBank = clamp(yawRate * absSpeed * 0.011, -0.22, 0.22);
      entry.bank = THREE.MathUtils.damp(entry.bank, targetBank, 9, dt);

      entry.rig.root.position.set(entry.smoothX, entry.smoothY, entry.smoothZ);
      entry.rig.root.rotation.y = entry.smoothYaw;
      entry.rig.root.visible = h.hp > 0;

      entry.gallopCycle += dt * (1.8 + absSpeed * 1.12);
      const amp = clamp(absSpeed / 11.5, 0, 1) * 0.64;
      const phases = [0, 0.85, Math.PI, Math.PI + 0.85];
      for (let li = 0; li < 4; li++) {
        const s = Math.sin(entry.gallopCycle + phases[li]);
        entry.rig.upperLegs[li].rotation.x = s * amp;
        entry.rig.lowerLegs[li].rotation.x = Math.max(0, -s) * amp * (li < 2 ? 0.95 : -0.65);
      }
      const bounceY = Math.abs(Math.sin(entry.gallopCycle)) * amp * 0.14;
      entry.rig.bodyPivot.position.y = bounceY;
      entry.rig.bodyPivot.rotation.x = Math.sin(entry.gallopCycle) * amp * 0.055;
      entry.rig.bodyPivot.rotation.z = entry.bank;
      entry.rig.headPivot.rotation.x = -0.05 + Math.cos(entry.gallopCycle) * amp * 0.11;
      entry.rig.headPivot.rotation.y = clamp(yawRate * 0.12, -0.24, 0.24);
      entry.rig.tailPivot.rotation.x = 0.22 + clamp(absSpeed / 14, 0, 1) * 0.48 + Math.sin(elapsed * 4.5) * 0.12;
      for (let mi = 0; mi < entry.rig.maneLocks.length; mi++) {
        entry.rig.maneLocks[mi].rotation.z = Math.sin(elapsed * 6 + mi * 0.8) * (0.14 + absSpeed * 0.022);
      }

      if (h.riderId && h.hp > 0) {
        this.mountedRiderMap.set(h.riderId, {
          smoothYaw: entry.smoothYaw,
          bounceY,
          bank: entry.bank,
          speed: absSpeed,
        });
      }

      if (isLocalMount && absSpeed > 3.2) {
        entry.hoofTimer -= dt;
        if (entry.hoofTimer <= 0) {
          entry.hoofTimer = clamp(0.45 - absSpeed * 0.02, 0.18, 0.42);
          this.audio.playHoofbeat(0.11);
          this.spawnBurst(entry.smoothX, entry.smoothY + 0.1, entry.smoothZ, 'dust', 2);
        }
      }
    }
    for (const [id, entry] of this.horseRigs.entries()) {
      if (!seenHorses.has(id)) {
        this.scene.remove(entry.rig.root);
        this.horseRigs.delete(id);
      }
    }

    // Current local keyboard movement vector for instant client-side footwork response
    const localMoveF = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const localMoveR = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const localSprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Sync characters
    const seenEnts = new Set<string>();
    let localPlayer: EntitySnapshot | null = null;
    for (const e of snap.entities) {
      seenEnts.add(e.id);
      const isLocal = e.id === this.playerId;
      if (isLocal) localPlayer = e;
      let entry = this.entityRigs.get(e.id);
      if (!entry || entry.team !== e.team || entry.classId !== e.classId) {
        if (entry) this.scene.remove(entry.rig.root);
        const rig = createCharacterRig(e.team, e.classId, this.textures);
        this.scene.add(rig.root);
        entry = {
          rig,
          team: e.team,
          classId: e.classId,
          smoothX: e.x,
          smoothY: e.y,
          smoothZ: e.z,
          smoothYaw: e.yaw,
          walkCycle: Math.random() * Math.PI * 2,
          hipYaw: 0,
          flash: 0,
        };
        this.entityRigs.set(e.id, entry);
      }

      if (isLocal && e.combatState !== 'dead') {
        if (!this.hasLocalPred || e.mounted !== this.localPredMounted || Math.hypot(e.x - this.localPredX, e.z - this.localPredZ) > 3.2) {
          this.localPredX = e.x;
          this.localPredZ = e.z;
          this.hasLocalPred = true;
          this.localPredMounted = e.mounted;
        }
        if (!e.mounted) {
          // Instant client-side footwork prediction reconciled smoothly to server snapshot
          const moveLen = Math.hypot(localMoveF, localMoveR);
          if (moveLen > 0.01 && e.combatState !== 'stun' && e.combatState !== 'kick') {
            const nf = localMoveF / moveLen;
            const nr = localMoveR / moveLen;
            const sinY = Math.sin(this.yaw);
            const cosY = Math.cos(this.yaw);
            const baseSpd = e.classId === 'archer' ? 6.4 : e.classId === 'vanguard' ? 6.2 : 5.7;
            let spdMult = localSprint && nf > 0.1 && !this.blockHeld && !this.attackHeld ? 1.26 : 1.0;
            if (nf < -0.1) spdMult *= 0.84;
            if (this.blockHeld) spdMult *= 0.66;
            else if (this.attackHeld) spdMult *= 0.8;
            const predSpd = baseSpd * spdMult;
            const wx = (-sinY * nf + cosY * nr) * predSpd;
            const wz = (-cosY * nf - sinY * nr) * predSpd;
            this.localPredX += wx * dt;
            this.localPredZ += wz * dt;
          }
          // Gentle continuous reconciliation toward authoritative server position
          const rec = 1 - Math.exp(-10 * dt);
          this.localPredX += (e.x - this.localPredX) * rec;
          this.localPredZ += (e.z - this.localPredZ) * rec;
          entry.smoothX = this.localPredX;
          entry.smoothZ = this.localPredZ;
        } else {
          const blend = 1 - Math.exp(-24 * dt);
          entry.smoothX += (e.x - entry.smoothX) * blend;
          entry.smoothZ += (e.z - entry.smoothZ) * blend;
          this.localPredX = entry.smoothX;
          this.localPredZ = entry.smoothZ;
        }
        entry.smoothY += (groundHeightAt(entry.smoothX, entry.smoothZ) - entry.smoothY) * (1 - Math.exp(-22 * dt));
      } else {
        const blend = 1 - Math.exp(-18 * dt);
        entry.smoothX += (e.x - entry.smoothX) * blend;
        entry.smoothY += (e.y - entry.smoothY) * blend;
        entry.smoothZ += (e.z - entry.smoothZ) * blend;
        if (isLocal) this.hasLocalPred = false;
      }

      const mountInfo = e.mounted ? this.mountedRiderMap.get(e.id) : undefined;
      const aimYaw = isLocal ? this.yaw : e.yaw;
      const targetRootYaw = mountInfo ? mountInfo.smoothYaw : aimYaw;
      entry.smoothYaw += normalizeAngle(targetRootYaw - entry.smoothYaw) * (1 - Math.exp(-(isLocal ? 28 : 18) * dt));

      const rig = entry.rig;
      const rideLift = e.mounted ? 0.9 + (mountInfo ? mountInfo.bounceY : 0) : 0;
      rig.root.position.set(entry.smoothX, entry.smoothY + rideLift, entry.smoothZ);
      rig.root.rotation.y = entry.smoothYaw;
      rig.contactShadow.visible = !e.mounted && e.combatState !== 'dead';

      // Hide own head in 1st-person view
      rig.headPivot.visible = !(isLocal && this.cameraMode === 'first');

      // Show active weapon & shield
      (Object.keys(rig.weaponMeshes) as Array<keyof typeof rig.weaponMeshes>).forEach((k) => {
        rig.weaponMeshes[k].visible = k === e.weapon;
      });
      rig.shieldMesh.visible = e.shieldHp > 0 && e.activeSlot === 0 && e.weapon !== 'greatsword' && e.weapon !== 'bow';

      // Instant local combat pose preview while keeping server authoritative for stun/dead/kick/release
      let effState = e.combatState;
      let effAttackDir = e.attackDir;
      let effBlockDir = e.blockDir;
      let effStateT = clamp(e.stateTime / Math.max(0.08, e.stateDuration), 0, 1);
      if (isLocal && e.combatState === 'idle') {
        if (this.blockHeld && e.weapon !== 'bow') {
          effState = 'block';
          effBlockDir = this.blockDir;
        } else if (this.attackHeld && !(e.weapon === 'bow' && e.arrows <= 0)) {
          effState = 'windup';
          effAttackDir = this.attackDir;
          effStateT = clamp(this.localAttackTimer / (e.weapon === 'bow' ? 0.58 : 0.34), 0, 1);
        }
      } else if (isLocal && e.combatState === 'block' && this.blockHeld) {
        effBlockDir = this.blockDir;
      }

      const speed = Math.hypot(e.vx, e.vz);
      const localMoving = isLocal && !e.mounted && Math.hypot(localMoveF, localMoveR) > 0.1;
      const moveSpeedVis = localMoving ? Math.max(speed, 4.8) : speed;
      entry.walkCycle += dt * (moveSpeedVis * 1.95);

      // Death pose: fall back flat on the grass with relaxed arms
      if (e.combatState === 'dead') {
        rig.slashArcMesh.visible = false;
        rig.upperBodyPivot.rotation.set(
          THREE.MathUtils.damp(rig.upperBodyPivot.rotation.x, 0, 10, dt),
          THREE.MathUtils.damp(rig.upperBodyPivot.rotation.y, 0, 10, dt),
          THREE.MathUtils.damp(rig.upperBodyPivot.rotation.z, 0, 10, dt),
        );
        rig.bodyPivot.rotation.x = THREE.MathUtils.damp(rig.bodyPivot.rotation.x, Math.PI / 2, 10, dt);
        rig.bodyPivot.rotation.y = THREE.MathUtils.damp(rig.bodyPivot.rotation.y, 0, 10, dt);
        rig.bodyPivot.rotation.z = THREE.MathUtils.damp(rig.bodyPivot.rotation.z, 0, 10, dt);
        rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, 0.18, 10, dt);
        rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, 0.15, 8, dt);
        rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, 0.65, 8, dt);
        rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, 0.15, 8, dt);
        rig.leftArmPivot.rotation.z = THREE.MathUtils.damp(rig.leftArmPivot.rotation.z, -0.65, 8, dt);
        continue;
      }

      // Stride, hip twist & riding posture
      let targetHipYaw = 0;
      let targetBodyRoll = 0;
      let bodyBobY = 0;
      let legPitchL = 0;
      let legPitchR = 0;
      let legRollL = 0;
      let legRollR = 0;

      if (e.mounted) {
        targetHipYaw = 0;
        targetBodyRoll = mountInfo ? mountInfo.bank * 0.65 : 0;
        bodyBobY = mountInfo ? Math.sin(elapsed * 4 + entry.walkCycle * 0.1) * 0.015 : 0;
        // Snug riding pose angled forward slightly into stirrups
        legPitchL = 0.34;
        legPitchR = 0.34;
        legRollL = -0.44;
        legRollR = 0.44;
      } else {
        const stride = clamp(moveSpeedVis / 5.5, 0, 1) * 0.68;
        let strideSign = 1;
        if (moveSpeedVis > 0.35) {
          let moveAngle = aimYaw;
          if (localMoving) {
            moveAngle = normalizeAngle(this.yaw - Math.atan2(localMoveR, localMoveF));
          } else {
            moveAngle = Math.atan2(-e.vx, -e.vz);
          }
          let relMove = normalizeAngle(moveAngle - aimYaw);
          if (Math.abs(relMove) > Math.PI * 0.56) {
            // Backpedaling: reverse stride cycle instead of twisting hips backwards
            strideSign = -1;
            relMove = normalizeAngle(relMove + Math.PI);
          }
          targetHipYaw = clamp(relMove, -0.95, 0.95);
        }
        legPitchL = Math.sin(entry.walkCycle) * stride * strideSign;
        legPitchR = -Math.sin(entry.walkCycle) * stride * strideSign;
        bodyBobY =
          Math.abs(Math.sin(entry.walkCycle)) * clamp(moveSpeedVis / 6, 0, 1) * 0.075 -
          (effState === 'idle' && moveSpeedVis < 0.4 ? 0.025 : 0.035);
      }

      entry.hipYaw = THREE.MathUtils.damp(entry.hipYaw, targetHipYaw, 14, dt);
      rig.bodyPivot.rotation.y = entry.hipYaw;
      rig.bodyPivot.rotation.z = THREE.MathUtils.damp(rig.bodyPivot.rotation.z, targetBodyRoll, 12, dt);
      rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, bodyBobY, 16, dt);

      // Torso twist, lean & arm poses (+rotation.x = forward toward -Z, YXZ order!)
      let torsoPitch = e.mounted ? 0.1 : clamp(moveSpeedVis / 12, 0, 1) * 0.09;
      let torsoYaw = mountInfo ? clamp(normalizeAngle(aimYaw - mountInfo.smoothYaw), -1.85, 1.85) : -entry.hipYaw;
      let torsoRoll = 0;

      // Athletic combat-ready idle stance (arms slightly forward in guard!)
      const hasShield = rig.shieldMesh.visible;
      const isTwoHander = e.weapon === 'greatsword';
      const isSpear = e.weapon === 'spear';
      const idleSwing = Math.sin(entry.walkCycle) * clamp(moveSpeedVis / 6, 0, 1) * 0.24 * (e.mounted ? 0 : 1);
      const breathe = Math.sin(elapsed * 2.4 + entry.walkCycle * 0.05) * 0.025;
      let rPitch = (e.weapon === 'bow' ? 0.35 : isSpear ? 0.48 : 0.54) + breathe + idleSwing * 0.35;
      let rYaw = isTwoHander ? 0.16 : -0.18;
      let rRoll = 0.08;
      let lPitch = (hasShield ? 0.62 : isTwoHander ? 0.72 : 0.28) + breathe - idleSwing * (isTwoHander ? 0.2 : 0.85);
      let lYaw = isTwoHander ? -0.42 : 0;
      let lRoll = hasShield ? 0.16 : isTwoHander ? 0.24 : -0.06;
      let bodyPitch = 0;

      let showSlashArc = false;
      let slashArcOpacity = 0;

      // Caballero: Couched Lance posture at full gallop!
      if (e.couchedReady && effState === 'idle') {
        torsoPitch = 0.18;
        torsoYaw += -0.18;
        rPitch = 1.48;
        rYaw = -0.06;
        rRoll = 0.08;
        lPitch = 0.86;
      } else if (effState === 'windup') {
        const t = effStateT;
        if (e.weapon === 'bow') {
          // Side-on archery draw: left arm forward holding bow, right arm drawing string toward cheek
          torsoYaw += -0.45;
          torsoPitch = -0.04;
          lPitch = 1.5;
          lRoll = 0.04;
          rPitch = 1.44 + t * 0.1;
          rYaw = -0.25 - t * 0.12;
          rRoll = 0.16;
        } else if (isSpear && effAttackDir !== 'down') {
          // Spearman coils spear back by shoulder/hip for crisp angled jab/sweep
          torsoYaw += (effAttackDir === 'left' ? 0.36 : -0.36) * t;
          torsoPitch = (effAttackDir === 'up' ? -0.14 : -0.05) * t;
          rPitch = THREE.MathUtils.lerp(0.62, effAttackDir === 'up' ? 1.72 : 0.95, t);
          rYaw = (effAttackDir === 'left' ? 0.55 : effAttackDir === 'right' ? -0.55 : -0.12) * t;
          lPitch = hasShield ? 0.78 : 0.5;
        } else if (effAttackDir === 'up') {
          torsoPitch = -0.18 * t;
          rPitch = THREE.MathUtils.lerp(0.85, 2.55, t);
          rYaw = isTwoHander ? 0.18 : -0.1;
          rRoll = 0.06;
          lPitch = isTwoHander ? THREE.MathUtils.lerp(0.95, 2.25, t) : hasShield ? 0.72 : 0.95;
          if (isTwoHander) {
            lYaw = -0.36;
            lRoll = 0.25;
          }
        } else if (effAttackDir === 'left') {
          torsoYaw += 0.46 * t;
          rPitch = 1.12;
          rYaw = THREE.MathUtils.lerp(0.1, 1.18, t);
          rRoll = -0.45 * t;
          lPitch = isTwoHander ? 1.16 : hasShield ? 0.68 : 0.45;
          if (isTwoHander) {
            lYaw = THREE.MathUtils.lerp(-0.2, 0.78, t);
            lRoll = -0.35 * t;
          }
        } else if (effAttackDir === 'right') {
          torsoYaw += -0.48 * t;
          rPitch = 1.12;
          rYaw = THREE.MathUtils.lerp(-0.1, -1.18, t);
          rRoll = 0.48 * t;
          lPitch = isTwoHander ? 1.16 : hasShield ? 0.68 : 0.45;
          if (isTwoHander) {
            lYaw = THREE.MathUtils.lerp(-0.3, -1.18, t);
            lRoll = 0.42 * t;
          }
        } else {
          // down / thrust coil
          torsoYaw += -0.34 * t;
          torsoPitch = -0.08 * t;
          rPitch = THREE.MathUtils.lerp(0.45, 0.72, t);
          rYaw = -0.28 * t;
          rRoll = 0.14;
          if (isTwoHander) {
            lPitch = THREE.MathUtils.lerp(0.65, 0.92, t);
            lYaw = -0.46;
          }
        }
      } else if (effState === 'release') {
        const t = effStateT;
        const ease = 1 - Math.pow(1 - t, 3);
        showSlashArc = e.weapon !== 'bow' && !isSpear && effAttackDir !== 'down' && t < 0.88;
        slashArcOpacity = Math.sin(clamp(t / 0.88, 0, 1) * Math.PI) * (isTwoHander ? 0.52 : 0.4);

        if (isSpear) {
          // Spear always emphasizes crisp long-reach thrusting/angling forward
          const lunge = Math.sin(t * Math.PI);
          const sideSign = effAttackDir === 'left' ? -1 : effAttackDir === 'right' ? 1 : 0;
          torsoYaw += 0.28 * lunge * (sideSign || 1);
          torsoPitch = (effAttackDir === 'up' ? 0.12 : 0.22) * lunge;
          rPitch = THREE.MathUtils.lerp(effAttackDir === 'up' ? 1.68 : 0.88, 1.54, lunge);
          rYaw = THREE.MathUtils.lerp(sideSign * -0.45, sideSign * 0.28, ease);
          lPitch = hasShield ? 0.84 : 0.55;
        } else if (effAttackDir === 'up') {
          torsoPitch = THREE.MathUtils.lerp(-0.18, 0.28, ease);
          rPitch = THREE.MathUtils.lerp(2.55, 0.48, ease);
          rYaw = isTwoHander ? 0.16 : 0;
          rRoll = 0.04;
          if (isTwoHander) {
            lPitch = THREE.MathUtils.lerp(2.25, 0.62, ease);
            lYaw = -0.35;
          }
          rig.slashArcMesh.position.set(0.14, 0.36, -0.45);
          rig.slashArcMesh.rotation.set(0, Math.PI / 2, THREE.MathUtils.lerp(0.95, -0.35, ease));
        } else if (effAttackDir === 'left') {
          torsoYaw += THREE.MathUtils.lerp(0.46, -0.44, ease);
          torsoPitch = 0.14;
          rPitch = 1.12;
          rYaw = THREE.MathUtils.lerp(1.18, -1.2, ease);
          rRoll = -0.25;
          if (isTwoHander) {
            lPitch = 1.18;
            lYaw = THREE.MathUtils.lerp(0.78, -1.12, ease);
            lRoll = -0.2;
          }
          rig.slashArcMesh.position.set(0, 0.3, -0.35);
          rig.slashArcMesh.rotation.set(Math.PI / 2, 0, THREE.MathUtils.lerp(-0.85, -2.35, ease));
        } else if (effAttackDir === 'right') {
          torsoYaw += THREE.MathUtils.lerp(-0.48, 0.44, ease);
          torsoPitch = 0.14;
          rPitch = 1.12;
          rYaw = THREE.MathUtils.lerp(-1.18, 1.25, ease);
          rRoll = 0.25;
          if (isTwoHander) {
            lPitch = 1.18;
            lYaw = THREE.MathUtils.lerp(-1.18, 0.86, ease);
            lRoll = 0.2;
          }
          rig.slashArcMesh.position.set(0, 0.3, -0.35);
          rig.slashArcMesh.rotation.set(Math.PI / 2, 0, THREE.MathUtils.lerp(-2.35, -0.85, ease));
        } else {
          // thrust forward
          const lunge = Math.sin(t * Math.PI);
          torsoYaw += 0.24 * lunge;
          torsoPitch = 0.22 * lunge;
          rPitch = THREE.MathUtils.lerp(0.72, 1.48, lunge);
          rYaw = THREE.MathUtils.lerp(-0.22, 0.04, lunge);
          if (isTwoHander) {
            lPitch = THREE.MathUtils.lerp(0.92, 1.42, lunge);
            lYaw = -0.44;
          }
        }
      } else if (effState === 'block') {
        if (hasShield) {
          // Solid shield wall stance raised in front of torso & face; Lancero braces spear forward over shield!
          lPitch = 1.32;
          lRoll = 0.36;
          torsoYaw += -0.22;
          torsoPitch = 0.08;
          rPitch = isSpear ? 1.38 : 0.68;
          rYaw = isSpear ? -0.14 : -0.35;
        } else {
          // Crisp directional weapon parry directly in front of head/chest (two-handed supports hilt!)
          torsoPitch = 0.06;
          if (effBlockDir === 'up') {
            rPitch = 2.08;
            rYaw = 0.15;
            rRoll = -0.95;
            if (isTwoHander) {
              lPitch = 1.98;
              lYaw = -0.28;
              lRoll = 0.45;
            }
          } else if (effBlockDir === 'left') {
            rPitch = 1.16;
            rYaw = 0.62;
            rRoll = -0.58;
            torsoYaw += -0.22;
            if (isTwoHander) {
              lPitch = 1.12;
              lYaw = 0.12;
              lRoll = -0.35;
            }
          } else if (effBlockDir === 'right') {
            rPitch = 1.16;
            rYaw = -0.62;
            rRoll = 0.58;
            torsoYaw += 0.22;
            if (isTwoHander) {
              lPitch = 1.12;
              lYaw = -0.52;
              lRoll = 0.35;
            }
          } else {
            rPitch = 0.78;
            rYaw = 0.25;
            rRoll = -0.82;
            if (isTwoHander) {
              lPitch = 0.92;
              lYaw = -0.3;
              lRoll = -0.28;
            }
          }
        }
      } else if (effState === 'kick') {
        if (hasShield) {
          // Shield bash thrust!
          lPitch = 1.58;
          lRoll = 0.18;
          torsoYaw += 0.28;
          torsoPitch = 0.18;
          rPitch = 0.4;
        } else {
          legPitchR = 1.25;
          legPitchL = -0.18;
          bodyPitch = -0.2;
          torsoPitch = -0.12;
          rPitch = 0.45;
          lPitch = 0.72;
        }
      } else if (effState === 'stun') {
        bodyPitch = -0.22;
        torsoPitch = -0.2;
        rPitch = 0.2;
        rRoll = 0.52;
        lPitch = 0.3;
        lRoll = -0.45;
      }

      // Apply slash arc visibility & opacity
      rig.slashArcMesh.visible = showSlashArc;
      if (showSlashArc) {
        const sMat = rig.slashArcMesh.material as THREE.MeshBasicMaterial;
        sMat.opacity = slashArcOpacity;
      }

      // Damp joints smoothly for weighty, fluid biomechanics
      rig.bodyPivot.rotation.x = THREE.MathUtils.damp(rig.bodyPivot.rotation.x, bodyPitch, 16, dt);
      rig.upperBodyPivot.rotation.x = THREE.MathUtils.damp(rig.upperBodyPivot.rotation.x, torsoPitch, 18, dt);
      rig.upperBodyPivot.rotation.y = THREE.MathUtils.damp(rig.upperBodyPivot.rotation.y, torsoYaw, 18, dt);
      rig.upperBodyPivot.rotation.z = THREE.MathUtils.damp(rig.upperBodyPivot.rotation.z, torsoRoll, 16, dt);

      const headPitchTarget = isLocal ? clamp(this.pitch * 0.55, -0.32, 0.32) : 0;
      rig.headPivot.rotation.x = THREE.MathUtils.damp(rig.headPivot.rotation.x, headPitchTarget - torsoPitch * 0.35, 16, dt);
      rig.headPivot.rotation.y = THREE.MathUtils.damp(rig.headPivot.rotation.y, mountInfo ? 0 : -torsoYaw * 0.22, 16, dt);

      rig.leftLegPivot.rotation.x = THREE.MathUtils.damp(rig.leftLegPivot.rotation.x, legPitchL, 18, dt);
      rig.rightLegPivot.rotation.x = THREE.MathUtils.damp(rig.rightLegPivot.rotation.x, legPitchR, 18, dt);
      rig.leftLegPivot.rotation.z = THREE.MathUtils.damp(rig.leftLegPivot.rotation.z, legRollL, 18, dt);
      rig.rightLegPivot.rotation.z = THREE.MathUtils.damp(rig.rightLegPivot.rotation.z, legRollR, 18, dt);

      rig.capeMesh.rotation.x = 0.14 + clamp(moveSpeedVis / 12, 0, 1) * 0.65 + Math.sin(elapsed * 5 + entry.walkCycle) * 0.08;
      if (rig.spearPennant) {
        rig.spearPennant.rotation.y = Math.sin(elapsed * 6 + entry.walkCycle) * (0.18 + clamp(moveSpeedVis / 12, 0, 1) * 0.25);
      }

      const armDamp = effState === 'release' ? 28 : 19;
      rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, rPitch, armDamp, dt);
      rig.rightArmPivot.rotation.y = THREE.MathUtils.damp(rig.rightArmPivot.rotation.y, rYaw, armDamp, dt);
      rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, rRoll, armDamp, dt);
      rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, lPitch, armDamp, dt);
      rig.leftArmPivot.rotation.y = THREE.MathUtils.damp(rig.leftArmPivot.rotation.y, lYaw, armDamp, dt);
      rig.leftArmPivot.rotation.z = THREE.MathUtils.damp(rig.leftArmPivot.rotation.z, lRoll, armDamp, dt);
    }
    for (const [id, entry] of this.entityRigs.entries()) {
      if (!seenEnts.has(id)) {
        this.scene.remove(entry.rig.root);
        this.entityRigs.delete(id);
      }
    }

    // Sync arrows
    const seenArrows = new Set<string>();
    for (const pr of snap.projectiles) {
      seenArrows.add(pr.id);
      let m = this.arrowMeshes.get(pr.id);
      if (!m) {
        m = new THREE.Mesh(this.arrowGeo, this.arrowMat);
        this.scene.add(m);
        this.arrowMeshes.set(pr.id, m);
      }
      m.position.set(pr.x, pr.y, pr.z);
      _vec3.set(pr.x + pr.vx, pr.y + pr.vy, pr.z + pr.vz);
      m.lookAt(_vec3);
    }
    for (const [id, m] of this.arrowMeshes.entries()) {
      if (!seenArrows.has(id)) {
        this.scene.remove(m);
        this.arrowMeshes.delete(id);
      }
    }

    // Crisp, responsive camera tracking with dynamic gallop/sprint FOV
    if (localPlayer) {
      const pEntry = this.entityRigs.get(localPlayer.id);
      const localMount = localPlayer.mounted ? this.mountedRiderMap.get(localPlayer.id) : undefined;
      const px = pEntry ? pEntry.smoothX : localPlayer.x;
      const py = pEntry ? pEntry.smoothY + (localPlayer.mounted ? 0.9 + (localMount ? localMount.bounceY * 0.45 : 0) : 0) : localPlayer.y;
      const pz = pEntry ? pEntry.smoothZ : localPlayer.z;
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      const moveSpd = localMount ? localMount.speed : Math.hypot(localPlayer.vx, localPlayer.vz);
      const isBowZooming = localPlayer.weapon === 'bow' && this.blockHeld && localPlayer.combatState !== 'dead';
      const targetFov = isBowZooming ? 41 : this.baseFov + clamp((moveSpd - 6) * 0.85, 0, 8);
      if (Math.abs(this.camera.fov - targetFov) > 0.08) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, isBowZooming ? 12 : 7, dt);
        this.camera.updateProjectionMatrix();
      }

      if (this.cameraMode === 'first' && localPlayer.combatState !== 'dead') {
        _targetCam.set(px - sinY * 0.12, py + 1.66, pz - cosY * 0.12);
        _lookAt.set(
          px - sinY * 14,
          py + 1.66 + Math.sin(this.pitch) * 14,
          pz - cosY * 14,
        );
        this.smoothedCamPos.copy(_targetCam);
        this.smoothedLookAt.copy(_lookAt);
      } else {
        const dist = localPlayer.mounted ? 6.0 : 4.55;
        const height = localPlayer.mounted ? 3.05 : 2.52;
        const shoulder = 0.68;
        _targetCam.set(
          px + sinY * dist + cosY * shoulder,
          py + height - Math.sin(this.pitch) * 2.0,
          pz + cosY * dist - sinY * shoulder,
        );
        const minCamY = groundHeightAt(_targetCam.x, _targetCam.z) + 0.85;
        if (_targetCam.y < minCamY) _targetCam.y = minCamY;
        _lookAt.set(
          px - sinY * 6.8,
          py + 1.56 + Math.sin(this.pitch) * 5.4,
          pz - cosY * 6.8,
        );
        this.smoothedCamPos.lerp(_targetCam, 1 - Math.exp(-26 * dt));
        this.smoothedLookAt.lerp(_lookAt, 1 - Math.exp(-32 * dt));
      }

      const sx = (Math.random() - 0.5) * this.camShake;
      const sy = (Math.random() - 0.5) * this.camShake;
      this.camera.position.set(this.smoothedCamPos.x + sx, this.smoothedCamPos.y + sy, this.smoothedCamPos.z);
      this.camera.lookAt(this.smoothedLookAt);
    }

    // Update React HUD snapshot (~20Hz)
    this.hudAccum += dt;
    if (this.hudAccum >= 0.05) {
      this.hudAccum = 0;
      let incomingDir: AttackDirection | null = null;
      let incomingUrgency = 0;
      const markers: HudFrameData['markers'] = [];

      if (localPlayer && localPlayer.combatState !== 'dead') {
        let closestAttackDist = 4.6;
        for (const other of snap.entities) {
          if (other.id === localPlayer.id || other.combatState === 'dead') continue;
          const dist = Math.hypot(other.x - localPlayer.x, other.z - localPlayer.z);
          if (
            other.team !== localPlayer.team &&
            (other.combatState === 'windup' || other.combatState === 'release') &&
            other.weapon !== 'bow' &&
            dist < closestAttackDist
          ) {
            closestAttackDist = dist;
            incomingDir = other.attackDir;
            incomingUrgency = other.combatState === 'release' ? 1 : 0.65;
          }
          // Project nearby entity nameplate markers
          if (dist < 28) {
            _vec3.set(other.x, other.y + (other.mounted ? 3.25 : 2.35), other.z);
            _vec3.project(this.camera);
            if (_vec3.z < 1 && Math.abs(_vec3.x) < 1.05 && Math.abs(_vec3.y) < 1.05) {
              markers.push({
                id: other.id,
                name: other.name,
                team: other.team,
                isBot: other.isBot,
                hpRatio: other.hp / Math.max(1, other.maxHp),
                screenX: (_vec3.x * 0.5 + 0.5) * 100,
                screenY: (-_vec3.y * 0.5 + 0.5) * 100,
                dist: Math.round(dist),
              });
            }
          }
        }
      }

      const bowZooming = Boolean(localPlayer && localPlayer.weapon === 'bow' && this.blockHeld && localPlayer.combatState !== 'dead');
      const localChargeRatio =
        localPlayer && (localPlayer.combatState === 'windup' || (this.attackHeld && localPlayer.combatState === 'idle'))
          ? clamp(
              (localPlayer.combatState === 'windup' ? localPlayer.stateTime : this.localAttackTimer) /
                (localPlayer.weapon === 'bow' ? 0.72 : Math.max(0.12, localPlayer.stateDuration * 1.35)),
              0,
              1,
            )
          : 0;

      this.onHudUpdate({
        player: localPlayer,
        incomingDir,
        incomingUrgency,
        attackDir: this.attackDir,
        blockDir: this.blockDir,
        pointerLocked: this.pointerLocked,
        cameraMode: this.cameraMode,
        bowZooming,
        localChargeRatio,
        combatFeedback: this.combatFeedback ? { ...this.combatFeedback } : null,
        markers: markers.slice(0, 10),
      });
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.releasePointerLock();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
