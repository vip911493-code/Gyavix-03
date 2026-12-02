import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { soundEngine } from './audio';
import { CharacterAnimator } from './characterAnimator';
import {
  createWorldEnvironment,
  WorldEnvironment,
} from './environment';
import { getWorldById, getWorldForLevel, WorldTheme } from './worlds';
import {
  createLobbyShowcaseWorld,
  LobbyShowcaseWorld,
} from './lobbyWorld';
import { POWER_DEFS, POWER_ORDER, DEFAULT_APPEARANCE, DEFAULT_UNLOCKED_POWERS, getLevelCoins, resolveAppearanceSpec } from './economy';
import { LEVELS } from './levels';
import {
  applyPlayerAppearance,
  BossVisual,
  CoinVisual,
  createBossMinionModel,
  createBossModel,
  createCheckpointModel,
  createCoinModel,
  createCrystalModel,
  createHazardModel,
  createLockedDoorModel,
  createPlatformMesh,
  createPlayerModel,
  createPortalModel,
  createPuzzleSwitchModel,
  createResonanceNodeModel,
  createTutorialCueModel,
  CrystalVisual,
  DoorVisual,
  GRAVITY_ACCENT_HEX,
  PlayerRig,
  PortalVisual,
  ResonanceNodeVisual,
  SwitchVisual,
} from './models';
import {
  createDynamicPlatformMap,
  evalElectricFloorActive,
  evalHazardPos,
  evalPlatformAngle,
  evalPlatformPos,
  evalRotatingLaserAngle,
  evalTimedPlatformSolid,
  findGravitySurfaceHit,
  getGravityVector,
  PhysicsState,
  stepPhysics,
} from './physics';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { clampRenderScale } from './storage';
import {
  BossVfxPool,
  PooledBeamSlot,
  PooledMineSlot,
  PooledProjectileSlot,
  PooledResonanceSlot,
  PooledShockwaveSlot,
} from './vfxPools';
import {
  BossHudSnapshot,
  CameraMode,
  CoinDef,
  CoopTeammateHudInfo,
  FailSummary,
  GamePhase,
  GraphicsQuality,
  GravityDir,
  HudSnapshot,
  LevelDef,
  PlayerAppearance,
  PowerHudSlot,
  PowerId,
  ShadowQuality,
  Vec3Tuple,
  VictorySummary,
} from './types';
import {
  CoopRoomStateSync,
  MultiplayerGameEvent,
  RemotePlayerSyncState,
} from './multiplayerTypes';
import { isPlatformSolid } from './physics';

// Module-scope reusable math objects (Zero-GC render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatTarget = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _eulerA = new THREE.Euler();
const _mat4 = new THREE.Matrix4();
const _scaleVec = new THREE.Vector3();
const _colorA = new THREE.Color();

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface BossProjectile {
  slot: PooledProjectileSlot;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  life: number;
  homing: boolean;
  reflected: boolean;
}

interface BossMine {
  slot: PooledMineSlot;
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  pos: THREE.Vector3;
  radius: number;
  life: number;
  armTimer: number;
}

interface BossBeamZone {
  slot: PooledBeamSlot;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  halfWidth: number;
  isTelegraph: boolean;
  life: number;
  maxLife: number;
  kind: 'beam' | 'column' | 'cross';
  center?: Vec3Tuple;
  angle?: number;
  rotSpeed?: number;
  beamLen?: number;
}

interface ResonanceBeamFx {
  slot: PooledResonanceSlot;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface BossShockwave {
  slot: PooledShockwaveSlot;
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  halfWidth: number;
  halfHeight: number;
  life: number;
  maxLife: number;
}

interface BossMinion {
  group: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  ringMesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  life: number;
  shootTimer: number;
  colorHex: number;
}

interface BossRuntimeState {
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  pos: Vec3Tuple;
  introTimer: number;
  hurtFlash: number;
  exposedTimer: number;
  dashStrikeCooldown: number;
  defeated: boolean;
  defeatTimer: number;
  attackIndex: number;
  attackStage: 'cooldown' | 'telegraph' | 'active';
  stageTimer: number;
  warningLabel: string | null;
  pendingAttack: string | null;
  telegraphAim: Vec3Tuple;
  telegraphDir: GravityDir;
  sweepBaseY: number;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onVictory: (summary: VictorySummary) => void;
  onFailed: (summary: FailSummary) => void;
  onPauseRequest: () => void;
  onRestartRequest: () => void;
  onContextLost: (lost: boolean) => void;
  onLocalSyncState?: (state: Omit<RemotePlayerSyncState, 'clientId' | 'name'>) => void;
  onLocalSyncEvent?: (event: MultiplayerGameEvent) => void;
  onCoopSwitchesHeld?: (heldSwitchIds: string[], latchedSwitchIds: string[]) => void;
  onCoopCollect?: (kind: 'crystal' | 'coin', id: string, value?: number) => void;
  onCoopDowned?: (pos: Vec3Tuple) => void;
  onCoopReviveTeammate?: (targetClientId?: string) => void;
  onCoopPortalState?: (atPortal: boolean) => void;
}

const GRAVITY_Z_ANGLES: Record<GravityDir, number> = {
  down: 0,
  right: Math.PI / 2,
  up: Math.PI,
  left: -Math.PI / 2,
};

export class GravitySceneEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private isMobilePerf: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;

  // Dynamic level & lobby containers
  private levelGroup = new THREE.Group();
  private bossAttackGroup = new THREE.Group();
  private floatingWorld!: WorldEnvironment;
  private activeWorld: WorldTheme = getWorldById('sky-islands');
  private worldTransitionTimer = 0;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private lobbyWorld!: LobbyShowcaseWorld;
  private lobbyYawOffset = 0;
  private lobbyDragActive = false;
  private lobbyLastPointerX = 0;
  private lobbyDragDist = 0;
  private platformMeshes = new Map<string, THREE.Group>();
  private hazardMeshes = new Map<string, THREE.Group>();
  private crystalVisuals = new Map<string, CrystalVisual>();
  private crystalBasePos = new Map<string, { x: number; y: number }>();
  private coinVisuals = new Map<string, CoinVisual>();
  private coinBasePos = new Map<string, { x: number; y: number }>();
  private checkpointVisuals = new Map<
    string,
    { group: THREE.Group; ring: THREE.Mesh; mat: THREE.MeshStandardMaterial; activated: boolean }
  >();
  private switchVisuals = new Map<string, SwitchVisual>();
  private doorVisuals = new Map<string, DoorVisual>();
  private portalVisual: PortalVisual | null = null;
  private bossVisual: BossVisual | null = null;
  private nodeVisuals = new Map<string, ResonanceNodeVisual>();
  private bossState: BossRuntimeState | null = null;
  private bossProjectiles: BossProjectile[] = [];
  private bossMines: BossMine[] = [];
  private bossBeams: BossBeamZone[] = [];
  private bossShockwaves: BossShockwave[] = [];
  private bossMinions: BossMinion[] = [];
  private resonanceBeams: ResonanceBeamFx[] = [];
  private bossVfxPool!: BossVfxPool;
  private portalLockedCooldown = 0;
  private wasPortalLocked = false;
  private playerLightBoost = 0;
  private playerRig: PlayerRig;
  private characterAnimator = new CharacterAnimator();
  private playerLight: THREE.PointLight;
  private appearance: PlayerAppearance = { ...DEFAULT_APPEARANCE };

  // Online Multiplayer 2nd Player 3D Rig & Sync State
  private multiplayerActive = false;
  private remotePlayerRig: PlayerRig;
  private remotePlayerAnim = new CharacterAnimator();
  private remotePhysics: PhysicsState;
  private remoteState: RemotePlayerSyncState | null = null;
  private remoteTargetPos = new THREE.Vector3();
  private remoteDisplayPos = new THREE.Vector3();
  private remoteAppearanceKey = '';
  private remoteNameSprite: THREE.Sprite | null = null;
  private remoteNameTexture: THREE.CanvasTexture | null = null;
  private remoteNameLabel = '';
  private remoteShieldMesh: THREE.Mesh;
  private syncEmitTimer = 0;

  // Online Co-op Mission Runtime State
  private coopMode = false;
  private coopSpawnIndex: 0 | 1 = 0;
  private coopLocalClientId: string | null = null;
  private coopDowned = false;
  private coopWaitingAtPortal = false;
  private coopReviveProgress = 0;
  private coopRevivesCount = 0;
  private coopLastSafePos: Vec3Tuple = { x: 0, y: 0, z: 0 };
  private coopLastSafeGravity: GravityDir = 'down';
  private coopCompletedSyncGroups = new Set<string>();
  private coopDownedPlayers: Record<string, Vec3Tuple> = {};
  private coopPlayersAtPortal = new Set<string>();
  private coopLastSentHeldKey = '';
  private coopLastSentPortalState = false;
  private coopStasisMesh: THREE.Mesh;
  private coopRemoteBeaconMesh: THREE.Mesh;
  private coopBeaconMat: THREE.MeshBasicMaterial;

  // Gravity Energy Effects & Special Power Visuals
  private shockwaveMesh: THREE.Mesh;
  private shockwaveMat: THREE.MeshBasicMaterial;
  private shockwaveLife = 1.0;
  private powerShieldMesh: THREE.Mesh;
  private powerShieldMat: THREE.MeshBasicMaterial;
  private blastSphereMesh: THREE.Mesh;
  private blastSphereMat: THREE.MeshBasicMaterial;
  private blastSphereLife = 1.0;
  private freezeAuraMesh: THREE.Mesh;
  private freezeAuraMat: THREE.MeshBasicMaterial;
  private landingReticleGroup: THREE.Group;
  private landingReticleRingMat: THREE.MeshBasicMaterial;
  private landingReticleCoreMat: THREE.MeshBasicMaterial;
  private fluxMesh: THREE.InstancedMesh;
  private fluxData: Float32Array;
  private fluxBoost = 0;

  // Special Gravity Powers runtime
  private unlockedPowers = new Set<PowerId>(DEFAULT_UNLOCKED_POWERS);
  private powerCooldowns: Record<PowerId, number> = {
    blast: 0,
    shield: 0,
    freeze: 0,
    dash: 0,
  };
  private shieldTimer = 0;
  private timeFreezeTimer = 0;
  private dashTimer = 0;
  private dashDir: Vec3Tuple = { x: 1, y: 0, z: 0 };
  private dashInvulnTimer = 0;
  private damageGraceTimer = 0;

  // Pooled burst particles (InstancedMesh)
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];

  // Ambient floating dust motes (InstancedMesh)
  private ambientMotes: THREE.InstancedMesh;
  private ambientMotesMat: THREE.MeshBasicMaterial;
  private moteOffsets: Float32Array;

  // Simulation state
  private phase: GamePhase = 'menu';
  private cameraMode: CameraMode = 'world';
  private graphicsQuality: GraphicsQuality = 'high';
  private shadowQuality: ShadowQuality = 'medium';
  private renderScale = 1.0;
  private currentShadowSize = 0;
  private lastBgHex = 0x13203d;
  private currentLevel: LevelDef = LEVELS[0];
  private levelCoins: CoinDef[] = [];
  private physics!: PhysicsState;
  private activeSpawn = { x: 0, y: 0, z: 0 };
  private activeSpawnGravity: GravityDir = 'down';
  private collectedCrystals = new Set<string>();
  private collectedCoins = new Set<string>();
  private usedGravityDirs = new Set<GravityDir>(['down']);
  private sessionCoinsEarned = 0;
  private gravityShiftsUsed = 0;
  private score = 0;
  private elapsedTime = 0;
  private hazardSimTime = 0;
  private bossSimTime = 0;
  private deaths = 0;
  private readonly maxShields = 3;
  private shields = 3;
  private respawnTimer = 0;
  private lastGravityShiftMs = 0;
  private hitstopTimer = 0;
  private cameraShake = 0;
  private fovKick = 0;
  private victoryCinematicTimer = 0;
  private victoryCinematicStage = 0;

  // Camera smoothing state
  private camPos = new THREE.Vector3(0, 2, 22);
  private camLook = new THREE.Vector3(0, 0, 0);
  private camRoll = 0;
  private playerVisualRoll = 0;

  // Inputs (separated held vs edge-triggered)
  private keysHeld = new Set<string>();
  private joyX = 0;
  private joyY = 0;
  private jumpQueued = false;
  private hudEmitTimer = 0;
  private lastCueId: string | null = null;

  // Loop & GPU resource management
  private frameId = 0;
  private lastFrameMs = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private delayedResizeTimers: number[] = [];
  private envTex: THREE.Texture | null = null;
  private sharedTextures = new Set<THREE.Texture>();
  private renderSuspended = false;
  private needsSingleRender = true;
  private loopRunning = false;
  private loopTickFn: (() => void) | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.isMobilePerf =
      typeof navigator !== 'undefined' &&
      (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ||
        window.innerWidth <= 960);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(
      this.isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio || 1, this.isMobilePerf ? 1.5 : 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x13203d);
    this.scene.fog = new THREE.FogExp2(0x162447, 0.0105);

    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.2, 240);
    this.camera.position.copy(this.camPos);

    // Mandatory Studio Environment Reflection
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.85;
    pmrem.dispose();

    this.textures = createProceduralTextures(
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    [
      this.textures.hullPanelMap,
      this.textures.hullRoughnessMap,
      this.textures.hullAoMap,
      this.textures.hullNormalMap,
      this.textures.islandRockMap,
      this.textures.rockNormalMap,
      this.textures.waterNormalMap,
      this.textures.energyBridgeMap,
      this.textures.cloudBankMap,
      this.textures.hazardStripeMap,
      this.textures.glowSpriteMap,
      this.textures.portalVortexMap,
    ].forEach((tex) => this.sharedTextures.add(tex));

    this.bossVfxPool = new BossVfxPool(!this.isSoftwareGl);
    this.setupLighting();
    this.floatingWorld = createWorldEnvironment(
      this.activeWorld,
      this.textures,
      this.isSoftwareGl,
      this.isMobilePerf,
    );
    this.lobbyWorld = createLobbyShowcaseWorld(
      this.textures,
      this.isSoftwareGl,
    );

    this.scene.add(this.floatingWorld.group);
    this.scene.add(this.lobbyWorld.group);
    this.scene.add(this.levelGroup);

    // Player character + local dynamic point light
    this.playerRig = createPlayerModel();
    this.scene.add(this.playerRig.root);
    this.playerLight = new THREE.PointLight(0x22d3ee, 2.2, 8.5, 1.8);
    this.playerRig.root.add(this.playerLight);

    // Online Multiplayer 2nd Player Rig + Shield + Overhead Nameplate
    this.remotePlayerRig = createPlayerModel();
    this.remotePlayerRig.root.visible = false;
    this.scene.add(this.remotePlayerRig.root);
    this.remoteShieldMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 1),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        wireframe: true,
      }),
    );
    this.remoteShieldMesh.visible = false;
    this.remotePlayerRig.root.add(this.remoteShieldMesh);
    this.remotePhysics = {
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      gravity: 'down',
      grounded: true,
      groundedPlatformId: null,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      gravityCooldown: 0,
      squash: 1,
      facingYaw: Math.PI / 2,
      runCycle: 0,
      activeSwitches: new Set<string>(),
      openedDoors: new Set<string>(),
      dynamicPlatforms: new Map(),
    };

    this.coopStasisMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.92, 1),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        wireframe: true,
      }),
    );
    this.coopStasisMesh.visible = false;
    this.playerRig.root.add(this.coopStasisMesh);

    this.coopBeaconMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      wireframe: true,
    });
    this.coopRemoteBeaconMesh = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.65, 0.08, 36, 8),
      this.coopBeaconMat,
    );
    this.coopRemoteBeaconMesh.visible = false;
    this.scene.add(this.coopRemoteBeaconMesh);

    // 1. Gravity Shift Shockwave Ring
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shockwaveMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.7, 0.045, 8, 32),
      this.shockwaveMat,
    );
    this.shockwaveMesh.visible = false;
    this.scene.add(this.shockwaveMesh);

    // 1b. Special Power Visuals (Gravity Shield Dome, Gravity Blast Sphere, Time Freeze Halo)
    this.powerShieldMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      wireframe: true,
    });
    this.powerShieldMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 1),
      this.powerShieldMat,
    );
    this.powerShieldMesh.visible = false;
    this.playerRig.root.add(this.powerShieldMesh);

    this.blastSphereMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      wireframe: true,
    });
    this.blastSphereMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 14),
      this.blastSphereMat,
    );
    this.blastSphereMesh.visible = false;
    this.scene.add(this.blastSphereMesh);

    this.freezeAuraMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.freezeAuraMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.05, 8, 32),
      this.freezeAuraMat,
    );
    this.freezeAuraMesh.rotation.x = Math.PI / 2;
    this.freezeAuraMesh.visible = false;
    this.playerRig.root.add(this.freezeAuraMesh);

    // 2. Gravity Surface Landing Reticle (projects onto active floor/wall/ceiling)
    this.landingReticleGroup = new THREE.Group();
    this.landingReticleRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.landingReticleCoreMat = new THREE.MeshBasicMaterial({
      map: this.textures.glowSpriteMap,
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const reticleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.5, 28),
      this.landingReticleRingMat,
    );
    reticleRing.rotation.x = -Math.PI / 2;
    const reticleGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1.4),
      this.landingReticleCoreMat,
    );
    reticleGlow.rotation.x = -Math.PI / 2;
    this.landingReticleGroup.add(reticleRing);
    this.landingReticleGroup.add(reticleGlow);
    this.landingReticleGroup.visible = false;
    this.scene.add(this.landingReticleGroup);

    // 3. Directional Gravity Flux Streamlines (36 instanced energy streaks)
    const fluxCount = 36;
    const fluxGeo = new THREE.BoxGeometry(0.035, 0.55, 0.035);
    const fluxMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.fluxMesh = new THREE.InstancedMesh(fluxGeo, fluxMat, fluxCount);
    this.fluxMesh.frustumCulled = false;
    this.fluxData = new Float32Array(fluxCount * 4);
    for (let i = 0; i < fluxCount; i++) {
      this.fluxData[i * 4 + 0] = (Math.random() - 0.5) * 4.2; // local u
      this.fluxData[i * 4 + 1] = Math.random(); // cycle progress 0..1
      this.fluxData[i * 4 + 2] = (Math.random() - 0.5) * 3.0; // local z
      this.fluxData[i * 4 + 3] = 0.7 + Math.random() * 0.7; // speed factor
    }
    this.scene.add(this.fluxMesh);

    // Pooled burst particles (96 shards)
    const pGeo = new THREE.OctahedronGeometry(0.11, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, 96);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < 96; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.5,
        scale: 1,
        color: new THREE.Color(0x22d3ee),
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _colorA.setHex(0x22d3ee));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.particleMesh);

    // Ambient floating dust motes (72 motes)
    const moteCount = 72;
    const moteGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    this.ambientMotesMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.38,
    });
    this.ambientMotes = new THREE.InstancedMesh(moteGeo, this.ambientMotesMat, moteCount);
    this.ambientMotes.frustumCulled = false;
    this.moteOffsets = new Float32Array(moteCount * 4);
    for (let i = 0; i < moteCount; i++) {
      this.moteOffsets[i * 4 + 0] = 10 + (Math.random() - 0.5) * 68;
      this.moteOffsets[i * 4 + 1] = (Math.random() - 0.5) * 32;
      this.moteOffsets[i * 4 + 2] = -2 - Math.random() * 14;
      this.moteOffsets[i * 4 + 3] = Math.random() * Math.PI * 2;
    }
    this.scene.add(this.ambientMotes);

    // Load initial level for background showcase
    this.loadLevel(LEVELS[0], true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastFrameMs = performance.now();
    this.startLoop();
  }

  private setupLighting() {
    // Atmospheric sky/ground hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0xa5d8ff, 0x162447, 0.95);
    this.scene.add(this.hemiLight);

    // Directional key light with dynamic frustum tracking & adjustable shadow map resolution
    this.keyLight = new THREE.DirectionalLight(0xffe6cc, 2.05);
    this.keyLight.position.set(14, 24, 18);
    this.keyLight.target.position.set(0, 0, 0);
    this.keyLight.castShadow = !this.isSoftwareGl;
    const shadowSize = this.isMobilePerf ? 512 : 1024;
    this.currentShadowSize = shadowSize;
    this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 75;
    const d = 28;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Silhouette rim backlight
    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    this.rimLight.position.set(-16, -6, -18);
    this.scene.add(this.rimLight);
  }

  private updateKeyLightTracking(focusX: number, focusY: number) {
    if (!this.keyLight || !this.keyLight.castShadow) return;
    if (
      Math.abs(this.keyLight.target.position.x - focusX) > 0.35 ||
      Math.abs(this.keyLight.target.position.y - focusY) > 0.35
    ) {
      this.keyLight.target.position.set(focusX, focusY, 0);
      this.keyLight.position.set(focusX + 14, focusY + 24, 18);
      this.keyLight.target.updateMatrixWorld();
    }
  }

  public getActiveWorld(): WorldTheme {
    return this.activeWorld;
  }

  private applyWorldTheme(world: WorldTheme, triggerCinematic = false) {
    this.activeWorld = world;

    if (!this.floatingWorld || this.floatingWorld.worldId !== world.id) {
      if (this.floatingWorld) {
        this.scene.remove(this.floatingWorld.group);
        this.disposeMeshHierarchy(this.floatingWorld.group);
      }
      this.floatingWorld = createWorldEnvironment(
        world,
        this.textures,
        this.isSoftwareGl,
        this.isMobilePerf,
      );
      this.scene.add(this.floatingWorld.group);
    }

    this.hemiLight.color.setHex(world.lights.hemiSkyHex);
    this.hemiLight.groundColor.setHex(world.lights.hemiGroundHex);
    this.hemiLight.intensity = world.lights.hemiIntensity;
    this.keyLight.color.setHex(world.lights.keyHex);
    this.keyLight.intensity = world.lights.keyIntensity;
    this.rimLight.color.setHex(world.lights.rimHex);
    this.rimLight.intensity = world.lights.rimIntensity;
    this.renderer.toneMappingExposure = world.lights.exposure;

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(world.fog.bgHex);
    } else {
      this.scene.background = new THREE.Color(world.fog.bgHex);
    }
    this.lastBgHex = world.fog.bgHex;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(world.fog.fogHex);
      this.scene.fog.density = world.fog.fogDensity;
    }

    this.ambientMotesMat.color.setHex(world.particles.colorHex);
    this.ambientMotesMat.opacity = world.particles.opacity;

    if (triggerCinematic) {
      this.worldTransitionTimer = 0.85;
      this.fovKick = Math.max(this.fovKick, 3.0);
    }
  }

  private disposeMaterialTextures(mat: THREE.Material) {
    if (mat.userData?.sharedMaterial) return;
    const m = mat as unknown as Record<string, unknown>;
    const texKeys = [
      'map',
      'roughnessMap',
      'aoMap',
      'emissiveMap',
      'metalnessMap',
      'alphaMap',
      'normalMap',
      'bumpMap',
    ];
    for (const key of texKeys) {
      const tex = m[key];
      if (
        tex instanceof THREE.Texture &&
        !this.sharedTextures.has(tex) &&
        !this.textures.isOwnedTexture(tex)
      ) {
        tex.dispose();
      }
    }
    mat.dispose();
  }

  private disposeMeshHierarchy(root: THREE.Object3D) {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !mesh.geometry.userData?.sharedGeometry) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => this.disposeMaterialTextures(m));
      }
    });
  }

  private clearBossAttacks() {
    this.bossVfxPool?.releaseAll(this.bossAttackGroup);
    while (this.bossAttackGroup.children.length > 0) {
      const child = this.bossAttackGroup.children[0];
      this.bossAttackGroup.remove(child);
      this.disposeMeshHierarchy(child);
    }
    this.bossProjectiles = [];
    this.bossMines = [];
    this.bossBeams = [];
    this.bossShockwaves = [];
    this.bossMinions = [];
    this.resonanceBeams = [];
  }

  private clearLevelObjects() {
    this.clearBossAttacks();
    while (this.levelGroup.children.length > 0) {
      const child = this.levelGroup.children[0];
      this.levelGroup.remove(child);
      this.disposeMeshHierarchy(child);
    }
    this.platformMeshes.clear();
    this.hazardMeshes.clear();
    this.crystalVisuals.clear();
    this.crystalBasePos.clear();
    this.coinVisuals.clear();
    this.coinBasePos.clear();
    this.checkpointVisuals.clear();
    this.switchVisuals.clear();
    this.doorVisuals.clear();
    this.nodeVisuals.clear();
    this.bossVisual = null;
    this.bossState = null;
    this.portalVisual = null;
  }

  public loadLevel(level: LevelDef, isMenuShowcase = false) {
    this.clearLevelObjects();
    this.currentLevel = level;
    this.levelCoins = getLevelCoins(level);

    const targetWorld = isMenuShowcase
      ? getWorldById('sky-islands')
      : getWorldForLevel(level.number, level.id);
    const worldChanged = this.activeWorld.id !== targetWorld.id;
    this.applyWorldTheme(targetWorld, !isMenuShowcase && worldChanged);

    const showLobby = isMenuShowcase || this.phase === 'menu';
    if (this.lobbyWorld) {
      this.lobbyWorld.group.visible = showLobby;
    }
    this.levelGroup.visible = !showLobby;

    // Build platforms
    for (const p of level.platforms) {
      const mesh = createPlatformMesh(p, this.textures, this.isSoftwareGl, targetWorld);
      this.levelGroup.add(mesh);
      this.platformMeshes.set(p.id, mesh);
    }

    // Build hazards
    for (const h of level.hazards) {
      const mesh = createHazardModel(h, this.textures, targetWorld);
      this.levelGroup.add(mesh);
      this.hazardMeshes.set(h.id, mesh);
    }

    // Build crystals
    for (const c of level.crystals) {
      const vis = createCrystalModel(c, this.textures, this.isSoftwareGl);
      this.levelGroup.add(vis.group);
      this.crystalVisuals.set(c.id, vis);
      this.crystalBasePos.set(c.id, { x: c.pos.x, y: c.pos.y });
    }

    // Build collectible gold coins
    for (const coin of this.levelCoins) {
      const vis = createCoinModel(coin, this.textures);
      this.levelGroup.add(vis.group);
      this.coinVisuals.set(coin.id, vis);
      this.coinBasePos.set(coin.id, { x: coin.pos.x, y: coin.pos.y });
    }

    // Build checkpoints
    for (const cp of level.checkpoints) {
      const vis = createCheckpointModel(cp);
      this.levelGroup.add(vis.group);
      this.checkpointVisuals.set(cp.id, { ...vis, activated: false });
    }

    // Build puzzle switches
    for (const sw of level.switches ?? []) {
      const vis = createPuzzleSwitchModel(sw);
      this.levelGroup.add(vis.group);
      this.switchVisuals.set(sw.id, vis);
    }

    // Build locked doors
    for (const door of level.doors ?? []) {
      const vis = createLockedDoorModel(door);
      this.levelGroup.add(vis.group);
      this.doorVisuals.set(door.id, vis);
    }

    // Build tutorial cues
    for (const cue of level.cues) {
      const cueGroup = createTutorialCueModel(cue);
      if (cueGroup) {
        this.levelGroup.add(cueGroup);
      }
    }

    // Build Boss + Resonance Nodes if level has a Boss
    if (level.boss) {
      this.bossVisual = createBossModel(level.boss, this.textures);
      this.levelGroup.add(this.bossVisual.group);
      for (const node of level.boss.nodes) {
        const nv = createResonanceNodeModel(node);
        this.levelGroup.add(nv.group);
        this.nodeVisuals.set(node.id, nv);
      }
      this.levelGroup.add(this.bossAttackGroup);
    }

    // Build exit portal for standard sectors or campaign finale chambers
    if (!level.boss || level.portalUnlockOnBossDefeat) {
      this.portalVisual = createPortalModel(level.portalPos, this.textures, targetWorld);
      this.levelGroup.add(this.portalVisual.group);
    }

    this.resetLevelState(isMenuShowcase);
    if (!isMenuShowcase && !this.isSoftwareGl) {
      // Pre-warm newly created level & liquid shaders before first gameplay tick
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public resetLevelState(isMenuShowcase = false) {
    const level = this.currentLevel;
    const useP2Spawn = this.coopMode && this.coopSpawnIndex === 1 && !isMenuShowcase;
    const initialPos = useP2Spawn && level.spawnPosP2 ? level.spawnPosP2 : level.spawnPos;
    const initialGrav =
      useP2Spawn && level.initialGravityP2 ? level.initialGravityP2 : level.initialGravity;

    this.activeSpawn = { ...initialPos };
    this.activeSpawnGravity = initialGrav;
    this.coopDowned = false;
    this.coopWaitingAtPortal = false;
    this.coopReviveProgress = 0;
    this.coopRevivesCount = 0;
    this.coopCompletedSyncGroups.clear();
    this.coopDownedPlayers = {};
    this.coopPlayersAtPortal.clear();
    this.coopLastSentHeldKey = '';
    this.coopLastSentPortalState = false;
    this.coopLastSafePos = { ...initialPos };
    this.coopLastSafeGravity = initialGrav;
    this.coopStasisMesh.visible = false;
    this.coopRemoteBeaconMesh.visible = false;
    this.collectedCrystals.clear();
    this.collectedCoins.clear();
    this.usedGravityDirs = new Set<GravityDir>([initialGrav]);
    this.sessionCoinsEarned = 0;
    this.gravityShiftsUsed = 0;
    this.score = 0;
    this.elapsedTime = 0;
    this.hazardSimTime = 0;
    this.bossSimTime = 0;
    this.deaths = 0;
    this.shields = this.maxShields;
    this.respawnTimer = 0;
    this.lastGravityShiftMs = 0;
    this.hitstopTimer = 0;
    this.cameraShake = 0;
    this.fovKick = 0;
    this.victoryCinematicTimer = 0;
    this.victoryCinematicStage = 0;
    this.portalLockedCooldown = 0;
    this.playerLightBoost = 0;
    this.lastCueId = null;

    // Reset Special Powers
    this.powerCooldowns = { blast: 0, shield: 0, freeze: 0, dash: 0 };
    this.shieldTimer = 0;
    this.timeFreezeTimer = 0;
    this.dashTimer = 0;
    this.dashInvulnTimer = 0;
    this.damageGraceTimer = 0;
    this.powerShieldMesh.visible = false;
    this.blastSphereMesh.visible = false;
    this.blastSphereLife = 1.0;
    this.freezeAuraMesh.visible = false;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(this.activeWorld.fog.bgHex);
    } else {
      this.scene.background = new THREE.Color(this.activeWorld.fog.bgHex);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(this.activeWorld.fog.fogHex);
      this.scene.fog.density = this.activeWorld.fog.fogDensity;
    }

    // Reset Boss State
    this.clearBossAttacks();
    if (level.boss) {
      this.bossState = {
        hp: level.boss.maxHp,
        maxHp: level.boss.maxHp,
        phase: 1,
        pos: { ...level.boss.homePos },
        introTimer: isMenuShowcase ? 0 : 2.2,
        hurtFlash: 0,
        exposedTimer: 0,
        dashStrikeCooldown: 0,
        defeated: false,
        defeatTimer: 0,
        attackIndex: 0,
        attackStage: 'cooldown',
        stageTimer: 1.45,
        warningLabel: null,
        pendingAttack: null,
        telegraphAim: { ...level.spawnPos },
        telegraphDir: 'up',
        sweepBaseY: -2.0,
      };
      if (this.bossVisual) {
        this.bossVisual.group.visible = true;
        this.bossVisual.group.scale.set(1, 1, 1);
        this.bossVisual.group.position.set(
          level.boss.homePos.x,
          level.boss.homePos.y + 5.5,
          level.boss.homePos.z,
        );
      }
      this.nodeVisuals.forEach((nv) => {
        nv.cooldown = 0;
        nv.mat.color.setHex(0x10b981);
        nv.mat.emissive.setHex(0x10b981);
        nv.mat.emissiveIntensity = 1.9;
        nv.orb.visible = true;
      });
      if (!isMenuShowcase) {
        soundEngine.playBossIntro(level.boss.number);
      }
    } else {
      this.bossState = null;
    }

    this.physics = {
      pos: { ...this.activeSpawn },
      vel: { x: 0, y: 0, z: 0 },
      gravity: this.activeSpawnGravity,
      grounded: false,
      groundedPlatformId: null,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      gravityCooldown: 0,
      squash: 1,
      facingYaw: Math.PI / 2,
      runCycle: 0,
      activeSwitches: new Set<string>(),
      openedDoors: new Set<string>(),
      dynamicPlatforms: createDynamicPlatformMap(level),
    };
    this.wasPortalLocked = this.computePortalLockState().locked;

    this.playerVisualRoll = GRAVITY_Z_ANGLES[this.activeSpawnGravity];
    this.playerRig.root.quaternion.setFromAxisAngle(_zAxis, this.playerVisualRoll);
    this.characterAnimator.reset();
    this.camRoll = this.cameraMode === 'roll' ? this.playerVisualRoll : 0;
    this.shockwaveLife = 1.0;
    this.shockwaveMesh.visible = false;
    this.fluxBoost = 0;
    this.updatePlayerPolarityVisuals(this.activeSpawnGravity);

    // Restore platforms
    for (const p of level.platforms) {
      const mesh = this.platformMeshes.get(p.id);
      if (!mesh) continue;
      mesh.visible = true;
      mesh.position.set(p.pos.x, p.pos.y, p.pos.z);
      mesh.rotation.z = evalPlatformAngle(p, 0);
      const { coreMat, trimMat, bracketMat, baseAccent, isInvisible } = mesh.userData as {
        coreMat?: THREE.Material & { opacity?: number };
        trimMat?: THREE.MeshStandardMaterial;
        bracketMat?: THREE.MeshStandardMaterial;
        baseAccent?: number;
        isInvisible?: boolean;
      };
      if (coreMat && typeof coreMat.opacity === 'number') {
        coreMat.opacity = isInvisible ? 0.14 : p.kind === 'timed' ? 0.82 : 1;
      }
      if (bracketMat && isInvisible) {
        bracketMat.opacity = 0.24;
      }
      if (trimMat && baseAccent !== undefined) {
        trimMat.opacity = isInvisible ? 0.34 : 1;
        trimMat.emissive.setHex(baseAccent);
      }
    }

    // Restore crystal & coin visibility
    this.crystalVisuals.forEach((vis) => {
      vis.group.visible = true;
    });
    this.coinVisuals.forEach((vis) => {
      vis.group.visible = true;
    });

    // Reset checkpoints
    this.checkpointVisuals.forEach((cp) => {
      cp.activated = false;
      cp.mat.emissive.setHex(0x38bdf8);
      cp.mat.emissiveIntensity = 0.4;
    });

    // Reset switches
    this.switchVisuals.forEach((sw) => {
      sw.activated = false;
      sw.pad.position.y = 0.21;
      sw.mat.color.setHex(sw.accentHex);
      sw.mat.emissive.setHex(sw.accentHex);
      sw.mat.emissiveIntensity = 0.9;
    });

    // Reset locked doors
    this.doorVisuals.forEach((door) => {
      door.opened = false;
      door.openProgress = 0;
      door.barrierGroup.visible = true;
      door.barrierGroup.scale.set(1, 1, 1);
    });

    this.playerRig.root.visible = isMenuShowcase || this.phase !== 'failed';
    this.landingReticleGroup.visible = !isMenuShowcase;
    this.fluxMesh.visible = !isMenuShowcase;
    if (isMenuShowcase) {
      this.playerRig.root.position.set(0, -0.78, 0);
      this.playerRig.bodyGroup.rotation.y = 0;
      this.playerRig.bodyGroup.scale.set(1, 1, 1);
      this.camPos.set(0, 0.28, 5.25);
      this.camLook.set(0, -0.34, -0.8);
    } else {
      this.playerRig.root.position.set(
        this.physics.pos.x,
        this.physics.pos.y,
        this.physics.pos.z,
      );
      this.camPos.set(
        this.physics.pos.x + 2,
        this.physics.pos.y + 2,
        this.worldTransitionTimer > 0 ? 23.0 : 18.5,
      );
      this.camLook.set(this.physics.pos.x + 1, this.physics.pos.y, 0);
    }
    if (!isMenuShowcase && this.worldTransitionTimer > 0) {
      this.spawnBurst(this.physics.pos, this.activeWorld.accentHex, 24, 6.2);
    }

    this.emitHudSnapshot(true);
  }

  private isLoopIdle(): boolean {
    return (
      this.renderSuspended ||
      this.phase === 'paused' ||
      (typeof document !== 'undefined' && document.hidden)
    );
  }

  private requestSingleRender(wakeIfIdle = true) {
    this.needsSingleRender = true;
    if (this.disposed || !this.loopTickFn) return;
    if (!this.loopRunning || wakeIfIdle) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.loopRunning = true;
      this.lastFrameMs = performance.now();
      if (this.isSoftwareGl) {
        this.frameId = window.setTimeout(this.loopTickFn, 0);
      } else {
        this.frameId = requestAnimationFrame(this.loopTickFn);
      }
    }
  }

  public setRenderSuspended(suspended: boolean) {
    if (this.renderSuspended === suspended) return;
    this.renderSuspended = suspended;
    this.requestSingleRender(true);
  }

  public setPhase(phase: GamePhase) {
    this.phase = phase;
    const isMenu = phase === 'menu';
    const showPlayEffects = phase === 'playing' || phase === 'paused';
    if (this.lobbyWorld) {
      this.lobbyWorld.group.visible = isMenu;
    }
    this.levelGroup.visible = !isMenu;
    this.playerRig.root.visible = phase !== 'failed';
    this.landingReticleGroup.visible = showPlayEffects;
    this.fluxMesh.visible = showPlayEffects;
    if (isMenu) {
      this.remotePlayerRig.root.visible = false;
      this.coopStasisMesh.visible = false;
      this.coopRemoteBeaconMesh.visible = false;
      if (this.remoteNameSprite) {
        this.remoteNameSprite.visible = false;
      }
      this.lobbyYawOffset = 0;
      this.lobbyDragActive = false;
      this.playerRig.root.position.set(0, -0.78, 0);
      this.playerRig.root.quaternion.setFromAxisAngle(_zAxis, 0);
      this.playerRig.bodyGroup.rotation.y = 0;
      this.playerRig.bodyGroup.scale.set(1, 1, 1);
      this.camPos.set(0, 0.28, 5.25);
      this.camLook.set(0, -0.34, -0.8);
      this.updatePlayerPolarityVisuals('down');
    }
    if (phase === 'playing') {
      this.keysHeld.clear();
    } else {
      this.keysHeld.clear();
      this.joyX = 0;
      this.joyY = 0;
    }
    this.requestSingleRender(true);
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    this.requestSingleRender(false);
  }

  public setAppearance(appearance: PlayerAppearance) {
    this.appearance = { ...appearance };
    applyPlayerAppearance(this.playerRig, this.appearance);
    const activeDir = this.phase === 'menu' ? 'down' : this.physics.gravity;
    this.updatePlayerPolarityVisuals(activeDir);
    this.requestSingleRender(true);
  }

  public setMultiplayerActive(active: boolean) {
    this.multiplayerActive = active;
    this.syncEmitTimer = 0;
    if (!active) {
      this.coopMode = false;
      this.coopDowned = false;
      this.coopWaitingAtPortal = false;
      this.coopStasisMesh.visible = false;
      this.coopRemoteBeaconMesh.visible = false;
      this.setRemotePlayerState(null);
    }
    this.requestSingleRender(true);
  }

  public setCoopMode(enabled: boolean, spawnIndex: 0 | 1 = 0, localClientId: string | null = null) {
    this.coopMode = enabled;
    this.coopSpawnIndex = spawnIndex;
    this.coopLocalClientId = localClientId;
    if (!enabled) {
      this.coopDowned = false;
      this.coopWaitingAtPortal = false;
      this.coopReviveProgress = 0;
      this.coopStasisMesh.visible = false;
      this.coopRemoteBeaconMesh.visible = false;
    }
    this.requestSingleRender(true);
  }

  public restoreElapsedTime(seconds: number) {
    this.elapsedTime = Math.max(0, seconds);
    this.hazardSimTime = Math.max(0, seconds);
    this.emitHudSnapshot(true);
  }

  public applyCoopStateSync(coopState: CoopRoomStateSync) {
    if (!this.coopMode || !this.physics) return;

    const prevSwitches = this.physics.activeSwitches;
    const prevDoors = this.physics.openedDoors;
    const nextSwitches = new Set<string>([
      ...coopState.latchedSwitches,
      ...coopState.heldSwitches,
    ]);
    const nextDoors = new Set<string>(coopState.openedDoors);

    for (const swId of nextSwitches) {
      if (!prevSwitches.has(swId)) {
        const swDef = this.currentLevel.switches?.find((s) => s.id === swId);
        if (swDef) {
          this.spawnBurst(swDef.pos, 0x10b981, 14, 4.4);
        }
        soundEngine.playSwitchActivate();
      }
    }
    for (const grpId of coopState.completedSyncGroups) {
      if (!this.coopCompletedSyncGroups.has(grpId)) {
        soundEngine.playPortalUnlock();
      }
    }
    for (const dId of nextDoors) {
      if (!prevDoors.has(dId)) {
        const dDef = this.currentLevel.doors?.find((d) => d.id === dId);
        if (dDef) {
          this.spawnBurst(dDef.pos, 0x10b981, 20, 5.8);
        }
        this.cameraShake = Math.max(this.cameraShake, 0.22);
        soundEngine.playDoorUnlock();
      }
    }

    this.physics.activeSwitches = nextSwitches;
    this.physics.openedDoors = nextDoors;
    this.coopCompletedSyncGroups = new Set(coopState.completedSyncGroups);
    this.coopDownedPlayers = { ...coopState.downedPlayers };
    this.coopPlayersAtPortal = new Set(coopState.playersAtPortal);
    this.coopRevivesCount = coopState.revivesCount;

    for (const cId of coopState.collectedCrystalIds) {
      if (!this.collectedCrystals.has(cId)) {
        this.collectedCrystals.add(cId);
        const cr = this.currentLevel.crystals.find((c) => c.id === cId);
        if (cr) {
          this.score += cr.value ?? 100;
          const vis = this.crystalVisuals.get(cId);
          if (vis) vis.group.visible = false;
        }
      }
    }
    for (const cnId of coopState.collectedCoinIds) {
      if (!this.collectedCoins.has(cnId)) {
        this.collectedCoins.add(cnId);
        const coin = this.levelCoins.find((c) => c.id === cnId);
        if (coin) {
          this.sessionCoinsEarned += coin.value ?? 15;
          this.score += 50;
          const vis = this.coinVisuals.get(cnId);
          if (vis) vis.group.visible = false;
        }
      }
    }

    if (this.coopLocalClientId) {
      const serverSaysLocalDowned = Boolean(coopState.downedPlayers[this.coopLocalClientId]);
      if (this.coopDowned && !serverSaysLocalDowned) {
        // Revived by partner!
        this.coopDowned = false;
        this.shields = this.maxShields;
        this.damageGraceTimer = 2.0;
        this.coopStasisMesh.visible = false;
        this.playerRig.root.visible = true;
        this.spawnBurst(this.physics.pos, 0x10b981, 28, 6.8);
        soundEngine.playPortalUnlock();
      } else if (!this.coopDowned && serverSaysLocalDowned) {
        this.coopDowned = true;
      }
      this.coopWaitingAtPortal = coopState.playersAtPortal.includes(this.coopLocalClientId);
    }

    this.emitHudSnapshot(true);
    this.requestSingleRender(false);
  }

  public requestTrapDowned() {
    if (!this.coopMode || this.coopDowned || this.phase !== 'playing') return;
    this.enterCoopDowned('Requested emergency stasis rescue pod.');
  }

  public tryManualCoopRevive() {
    if (!this.coopMode || this.coopDowned || this.phase !== 'playing') return;
    const remoteDown = this.getRemoteDownedEntry();
    if (!remoteDown) return;
    const dist = Math.hypot(
      this.physics.pos.x - remoteDown.pos.x,
      this.physics.pos.y - remoteDown.pos.y,
      this.physics.pos.z - remoteDown.pos.z,
    );
    if (dist <= 3.2) {
      this.coopReviveProgress = 0;
      this.spawnBurst(remoteDown.pos, 0x10b981, 24, 6.2);
      soundEngine.playPortalUnlock();
      this.callbacks.onCoopReviveTeammate?.(remoteDown.clientId);
    }
  }

  public triggerCoopVictory(
    sharedTimeSeconds: number,
    stars: number,
    partnerName?: string | null,
    coopRevives = 0,
    coopSyncGroupsDone = 0,
  ) {
    if (this.phase === 'victory') return;
    this.phase = 'victory';
    this.elapsedTime = sharedTimeSeconds;
    this.coopWaitingAtPortal = false;
    soundEngine.playPortalWin();
    this.spawnBurst(this.currentLevel.portalPos, 0x10b981, 42, 8.5);
    this.emitVictorySummary({
      isCoop: true,
      elapsedTime: sharedTimeSeconds,
      stars,
      coopPartnerName: partnerName ?? this.remoteState?.name ?? 'Partner',
      coopRevives,
      coopSyncGroupsDone,
    });
  }

  public triggerCoopBothDowned(reason = 'Both pilots entered stasis collapse!') {
    if (this.phase === 'failed') return;
    this.phase = 'failed';
    this.respawnTimer = 0;
    this.landingReticleGroup.visible = false;
    this.fluxMesh.visible = false;
    soundEngine.playLevelFail();
    this.emitHudSnapshot(true);
    this.callbacks.onFailed({
      levelId: this.currentLevel.id,
      levelNumber: this.currentLevel.number,
      levelName: this.currentLevel.name,
      crystalsCollected: this.collectedCrystals.size,
      totalCrystals: this.currentLevel.crystals.length,
      elapsedTime: this.elapsedTime,
      score: this.score,
      reason,
    });
  }

  private getRemoteDownedEntry(): { clientId: string; pos: Vec3Tuple } | null {
    for (const [cid, pos] of Object.entries(this.coopDownedPlayers)) {
      if (cid !== this.coopLocalClientId) {
        return { clientId: cid, pos };
      }
    }
    return null;
  }

  public clearRemotePlayer() {
    this.setRemotePlayerState(null);
  }

  private ensureRemoteNameSprite(name: string) {
    const clean = name.trim().slice(0, 18) || 'Player 2';
    if (this.remoteNameSprite && this.remoteNameLabel === clean) return;
    this.remoteNameLabel = clean;

    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 72;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const r = 18;
      ctx.fillStyle = 'rgba(7, 15, 34, 0.88)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(8, 10, canvas.width - 16, canvas.height - 20, r);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(34, canvas.height / 2, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(clean, 52, canvas.height / 2 + 1, canvas.width - 72);
    }

    if (this.remoteNameTexture) {
      this.remoteNameTexture.dispose();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.remoteNameTexture = tex;

    if (!this.remoteNameSprite) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(2.5, 0.56, 1);
      sprite.renderOrder = 20;
      this.scene.add(sprite);
      this.remoteNameSprite = sprite;
    } else {
      const mat = this.remoteNameSprite.material as THREE.SpriteMaterial;
      mat.map = tex;
      mat.needsUpdate = true;
    }
  }

  public setRemotePlayerState(state: RemotePlayerSyncState | null) {
    if (!state) {
      this.remoteState = null;
      this.remotePlayerRig.root.visible = false;
      this.remoteShieldMesh.visible = false;
      if (this.remoteNameSprite) {
        this.remoteNameSprite.visible = false;
      }
      return;
    }

    const firstPacket = !this.remoteState;
    this.remoteState = state;
    this.remoteTargetPos.set(state.pos.x, state.pos.y, state.pos.z);
    if (firstPacket) {
      this.remoteDisplayPos.copy(this.remoteTargetPos);
      this.remotePlayerAnim.reset();
    }

    const appKey = `${state.appearance.skinId}|${state.appearance.armorId}|${state.appearance.effectId}|${state.appearance.primaryColorId}|${state.appearance.accentColorId}`;
    if (appKey !== this.remoteAppearanceKey) {
      this.remoteAppearanceKey = appKey;
      applyPlayerAppearance(this.remotePlayerRig, state.appearance);
    }

    const spec = resolveAppearanceSpec(state.appearance);
    const hex = state.gravity === 'down' ? spec.energyEmissiveHex : GRAVITY_ACCENT_HEX[state.gravity];
    this.remotePlayerRig.ringMaterial.color.setHex(hex);
    this.remotePlayerRig.ringMaterial.emissive.setHex(hex);
    this.remotePlayerRig.bootMaterials.forEach((m) => {
      m.color.setHex(hex);
      m.emissive.setHex(hex);
    });

    this.ensureRemoteNameSprite(state.name);
    if (this.remoteNameSprite) {
      this.remoteNameSprite.visible = this.multiplayerActive && this.phase !== 'menu' && !state.dead;
    }
    this.requestSingleRender(false);
  }

  public triggerRemotePlayerEvent(ev: MultiplayerGameEvent) {
    if (!this.multiplayerActive || this.phase === 'menu') return;
    if (ev.kind === 'jump') {
      this.spawnBurst(ev.pos, GRAVITY_ACCENT_HEX[ev.gravity], 8, 3.6);
    } else if (ev.kind === 'gravity_shift') {
      this.remotePlayerAnim.triggerGravitySwitch();
      this.spawnBurst(ev.pos, GRAVITY_ACCENT_HEX[ev.gravity], 16, 5.4);
    } else if (ev.kind === 'respawn') {
      this.remotePlayerAnim.reset();
      this.spawnBurst(ev.pos, GRAVITY_ACCENT_HEX[ev.gravity], 18, 5.2);
    } else if (ev.kind === 'crystal') {
      this.spawnBurst(ev.pos, 0x38bdf8, 12, 4.4);
    } else if (ev.kind === 'finish') {
      this.spawnBurst(this.currentLevel.portalPos, 0x10b981, 24, 7.2);
    }
  }

  private emitLocalSyncState(force = false) {
    if (!this.multiplayerActive || !this.callbacks.onLocalSyncState || !this.physics) return;
    if (!force && this.syncEmitTimer < 0.033) return;
    this.syncEmitTimer = 0;
    this.callbacks.onLocalSyncState({
      pos: { x: this.physics.pos.x, y: this.physics.pos.y, z: this.physics.pos.z },
      vel: { x: this.physics.vel.x, y: this.physics.vel.y, z: this.physics.vel.z },
      gravity: this.physics.gravity,
      grounded: this.physics.grounded,
      facingYaw: this.physics.facingYaw,
      squash: this.physics.squash,
      appearance: this.appearance,
      shieldActive: this.shieldTimer > 0,
      timeFrozen: this.timeFreezeTimer > 0,
      dashActive: this.dashTimer > 0,
      dead: this.respawnTimer > 0 || this.phase === 'failed',
      score: this.score,
      crystalsCollected: this.collectedCrystals.size,
      ts: Date.now(),
    });
  }

  private updateRemotePlayerVisuals(dt: number, totalTime: number) {
    if (!this.multiplayerActive || !this.remoteState || this.phase === 'menu') {
      this.remotePlayerRig.root.visible = false;
      this.coopRemoteBeaconMesh.visible = false;
      if (this.remoteNameSprite) this.remoteNameSprite.visible = false;
      return;
    }

    const st = this.remoteState;
    const distSq = this.remoteDisplayPos.distanceToSquared(this.remoteTargetPos);
    if (distSq > 36) {
      this.remoteDisplayPos.copy(this.remoteTargetPos);
    } else {
      const alpha = 1 - Math.exp(-22 * dt);
      this.remoteDisplayPos.lerp(this.remoteTargetPos, alpha);
    }

    const remoteDown = this.coopMode ? this.getRemoteDownedEntry() : null;
    if (remoteDown) {
      this.coopRemoteBeaconMesh.visible = true;
      this.coopRemoteBeaconMesh.position.set(
        remoteDown.pos.x,
        remoteDown.pos.y,
        remoteDown.pos.z,
      );
      this.coopRemoteBeaconMesh.rotation.z = totalTime * 2.8;
      this.coopRemoteBeaconMesh.rotation.y = totalTime * 2.1;
      const pulse = 0.85 + 0.2 * Math.sin(totalTime * 7);
      this.coopRemoteBeaconMesh.scale.setScalar(pulse);
    } else {
      this.coopRemoteBeaconMesh.visible = false;
    }

    if (st.dead && !remoteDown) {
      this.remotePlayerRig.root.visible = false;
      if (this.remoteNameSprite) this.remoteNameSprite.visible = false;
      return;
    }

    const displayName = remoteDown ? `REVIVE ${st.name}` : st.name;
    this.ensureRemoteNameSprite(displayName);

    this.remotePlayerRig.root.visible = true;
    this.remotePlayerRig.root.position.copy(this.remoteDisplayPos);
    const targetRoll = GRAVITY_Z_ANGLES[st.gravity];
    _quatTarget.setFromAxisAngle(_zAxis, targetRoll);
    this.remotePlayerRig.root.quaternion.slerp(_quatTarget, 1 - Math.exp(-15 * dt));

    this.remotePlayerRig.bodyGroup.rotation.y = st.facingYaw;
    const sq = st.squash || 1;
    const invSq = 1 / Math.sqrt(Math.max(0.5, sq));
    this.remotePlayerRig.bodyGroup.scale.set(invSq, sq, invSq);

    this.remotePhysics.pos.x = this.remoteDisplayPos.x;
    this.remotePhysics.pos.y = this.remoteDisplayPos.y;
    this.remotePhysics.pos.z = this.remoteDisplayPos.z;
    this.remotePhysics.vel.x = st.vel.x;
    this.remotePhysics.vel.y = st.vel.y;
    this.remotePhysics.vel.z = st.vel.z;
    this.remotePhysics.gravity = st.gravity;
    this.remotePhysics.grounded = st.grounded;
    this.remotePhysics.facingYaw = st.facingYaw;
    this.remotePhysics.squash = sq;
    this.remotePlayerAnim.update(this.remotePlayerRig, this.remotePhysics, dt, totalTime);

    this.remoteShieldMesh.visible = Boolean(st.shieldActive);
    if (this.remoteShieldMesh.visible) {
      this.remoteShieldMesh.rotation.y = totalTime * 2.2;
      this.remoteShieldMesh.rotation.x = totalTime * 1.4;
    }

    if (this.remoteNameSprite) {
      const gVec = getGravityVector(st.gravity);
      this.remoteNameSprite.visible = true;
      const labelOrigin = remoteDown ? remoteDown.pos : this.remoteDisplayPos;
      this.remoteNameSprite.position.set(
        labelOrigin.x - gVec.x * 1.42,
        labelOrigin.y - gVec.y * 1.42,
        labelOrigin.z + 0.15,
      );
    }
  }

  public setGraphicsQuality(quality: GraphicsQuality) {
    this.graphicsQuality = quality;
    this.applyGraphicsSettings(true);
  }

  public setShadowQuality(shadowQuality: ShadowQuality) {
    this.shadowQuality = shadowQuality;
    this.applyGraphicsSettings(true);
  }

  public setRenderScale(scale: number) {
    this.renderScale = clampRenderScale(scale);
    this.applyGraphicsSettings(true);
  }

  private applyGraphicsSettings(requestRender = true) {
    const quality = this.graphicsQuality;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const scale = clampRenderScale(this.renderScale);

    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(Math.max(0.6, scale));
      this.renderer.shadowMap.enabled = false;
      if (this.keyLight) this.keyLight.castShadow = false;
      this.ambientMotes.visible = false;
      this.fluxMesh.count = 18;
      this.textures.setMaxAnisotropy(1);
    } else {
      const presetMaxDpr =
        quality === 'low'
          ? 1.0
          : quality === 'medium'
            ? 1.35
            : quality === 'high'
              ? this.isMobilePerf
                ? 1.6
                : 1.85
              : this.isMobilePerf
                ? 1.85
                : Math.min(2.0, dpr);

      const effectiveRatio = Math.max(0.6, Math.min(dpr, presetMaxDpr) * scale);
      this.renderer.setPixelRatio(effectiveRatio);

      const shadowsEnabled = this.shadowQuality !== 'off';
      this.renderer.shadowMap.enabled = shadowsEnabled;
      if (this.keyLight) {
        this.keyLight.castShadow = shadowsEnabled;
        if (shadowsEnabled) {
          const targetSize =
            this.shadowQuality === 'high'
              ? this.isMobilePerf
                ? 1536
                : 2048
              : this.shadowQuality === 'medium'
                ? 1024
                : 512;
          if (targetSize !== this.currentShadowSize) {
            this.keyLight.shadow.map?.dispose();
            this.keyLight.shadow.map = null;
            this.keyLight.shadow.mapSize.set(targetSize, targetSize);
            this.currentShadowSize = targetSize;
          }
        }
      }

      if (quality === 'low') {
        this.ambientMotes.visible = false;
        this.fluxMesh.count = 16;
        this.scene.environmentIntensity = 0.56;
        this.textures.setMaxAnisotropy(1);
      } else if (quality === 'medium') {
        this.ambientMotes.visible = true;
        this.fluxMesh.count = 24;
        this.scene.environmentIntensity = 0.72;
        this.textures.setMaxAnisotropy(2);
      } else if (quality === 'high') {
        this.ambientMotes.visible = true;
        this.fluxMesh.count = 32;
        this.scene.environmentIntensity = 0.88;
        this.textures.setMaxAnisotropy(
          Math.min(4, this.renderer.capabilities.getMaxAnisotropy()),
        );
      } else {
        // ultra
        this.ambientMotes.visible = true;
        this.fluxMesh.count = 40;
        this.scene.environmentIntensity = 1.02;
        this.textures.setMaxAnisotropy(
          Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
        );
      }
    }

    this.renderer.shadowMap.needsUpdate = true;
    if (requestRender) {
      this.requestSingleRender(true);
    }
  }

  public setJoystick(x: number, y: number) {
    this.joyX = THREE.MathUtils.clamp(x, -1, 1);
    this.joyY = THREE.MathUtils.clamp(y, -1, 1);
  }

  public triggerJump() {
    soundEngine.unlock();
    this.jumpQueued = true;
  }

  public setUnlockedPowers(powers: PowerId[]) {
    this.unlockedPowers = new Set<PowerId>([...DEFAULT_UNLOCKED_POWERS, ...powers]);
    this.emitHudSnapshot(true);
  }

  public skipBossIntro() {
    if (this.bossState && this.bossState.introTimer > 0) {
      this.bossState.introTimer = 0;
      this.emitHudSnapshot(true);
    }
  }

  public triggerPower(id: PowerId) {
    if (this.phase !== 'playing' || this.respawnTimer > 0) return;
    if (this.bossState && this.bossState.introTimer > 0) return;
    if (!this.unlockedPowers.has(id)) return;
    if (this.powerCooldowns[id] > 0) return;

    soundEngine.unlock();
    const def = POWER_DEFS[id];
    this.powerCooldowns[id] = def.cooldown;

    if (id === 'blast') {
      soundEngine.playPowerBlast();
      this.cameraShake = Math.max(this.cameraShake, 0.36);
      this.fovKick = 4.2;
      this.blastSphereLife = 0;
      this.blastSphereMesh.position.set(
        this.physics.pos.x,
        this.physics.pos.y,
        this.physics.pos.z,
      );
      this.blastSphereMesh.visible = true;
      this.spawnBurst(this.physics.pos, 0x22d3ee, 28, 8.2);

      // Repel & reflect projectiles back toward boss
      for (const proj of this.bossProjectiles) {
        const dx = proj.pos.x - this.physics.pos.x;
        const dy = proj.pos.y - this.physics.pos.y;
        if (dx * dx + dy * dy <= 9.5 * 9.5 && !proj.reflected) {
          proj.reflected = true;
          proj.homing = false;
          proj.life = Math.max(proj.life, 2.2);
          (proj.mesh.material as THREE.MeshStandardMaterial).color.setHex(0x22d3ee);
          (proj.mesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x22d3ee);
          if (this.bossState) {
            const tx = this.bossState.pos.x - proj.pos.x;
            const ty = this.bossState.pos.y - proj.pos.y;
            const len = Math.max(0.01, Math.hypot(tx, ty));
            proj.vel.set((tx / len) * 18.5, (ty / len) * 18.5, 0);
          } else {
            proj.vel.multiplyScalar(-1.6);
          }
        }
      }

      // Clear proximity mines caught in blast radius
      for (let i = this.bossMines.length - 1; i >= 0; i--) {
        const mine = this.bossMines[i];
        const dx = mine.pos.x - this.physics.pos.x;
        const dy = mine.pos.y - this.physics.pos.y;
        if (dx * dx + dy * dy <= 8.5 * 8.5) {
          this.spawnBurst(mine.pos, 0x22d3ee, 14, 5.2);
          this.bossVfxPool.releaseMine(this.bossAttackGroup, mine.slot);
          this.bossMines.splice(i, 1);
          this.score += 75;
        }
      }

      // Destroy summoned hunter drones caught in blast radius
      for (let i = this.bossMinions.length - 1; i >= 0; i--) {
        const minion = this.bossMinions[i];
        const dx = minion.pos.x - this.physics.pos.x;
        const dy = minion.pos.y - this.physics.pos.y;
        if (dx * dx + dy * dy <= 10.2 * 10.2) {
          this.spawnBurst(minion.pos, minion.colorHex, 18, 6.2);
          this.bossAttackGroup.remove(minion.group);
          this.disposeMeshHierarchy(minion.group);
          this.bossMinions.splice(i, 1);
          this.score += 85;
        }
      }

      // Direct core shockwave damage to Boss (2x bonus when Core is Exposed!)
      if (this.bossState && !this.bossState.defeated) {
        const bDist = Math.hypot(
          this.bossState.pos.x - this.physics.pos.x,
          this.bossState.pos.y - this.physics.pos.y,
        );
        if (bDist <= 17.5) {
          const blastDmg = this.bossState.exposedTimer > 0 ? 150 : 75;
          this.damageBoss(blastDmg);
        }
      }
    } else if (id === 'shield') {
      soundEngine.playPowerShield();
      this.shieldTimer = def.duration;
      this.powerShieldMesh.visible = true;
      this.spawnBurst(this.physics.pos, 0x10b981, 20, 5.4);
    } else if (id === 'freeze') {
      soundEngine.playPowerFreeze();
      this.timeFreezeTimer = def.duration;
      this.freezeAuraMesh.visible = true;
      this.spawnBurst(this.physics.pos, 0xa78bfa, 22, 6.2);
    } else if (id === 'dash') {
      soundEngine.playPowerDash();
      this.dashTimer = def.duration;
      this.dashInvulnTimer = 0.38;
      this.fovKick = 4.0;
      const move = this.getCombinedMoveInput();
      const g = this.physics.gravity;
      if (g === 'down' || g === 'up') {
        const sx =
          Math.abs(move.x) > 0.15
            ? Math.sign(move.x)
            : Math.abs(this.physics.vel.x) > 0.35
              ? Math.sign(this.physics.vel.x)
              : g === 'down'
                ? Math.sin(this.physics.facingYaw) >= 0
                  ? 1
                  : -1
                : Math.sin(this.physics.facingYaw) >= 0
                  ? -1
                  : 1;
        this.dashDir = { x: sx, y: 0, z: Math.abs(move.y) > 0.25 ? Math.sign(-move.y) * 0.35 : 0 };
        this.physics.vel.x = sx * 22.5;
        this.physics.vel.y = 0;
      } else {
        const sy =
          Math.abs(move.y) > 0.15
            ? Math.sign(move.y)
            : Math.abs(this.physics.vel.y) > 0.35
              ? Math.sign(this.physics.vel.y)
              : 1;
        this.dashDir = { x: 0, y: sy, z: Math.abs(move.x) > 0.25 ? Math.sign(move.x) * 0.35 : 0 };
        this.physics.vel.y = sy * 22.5;
        this.physics.vel.x = 0;
      }
      this.spawnBurst(this.physics.pos, 0x38bdf8, 18, 6.5);
    }

    this.emitHudSnapshot(true);
  }

  public shiftGravity(dir: GravityDir, forceDisruption = false) {
    if (this.phase !== 'playing' || this.respawnTimer > 0) return;
    if (!forceDisruption && this.bossState && this.bossState.introTimer > 0) return;
    soundEngine.unlock();

    if (!forceDisruption && this.physics.gravity === dir) {
      // Subtle tactile pulse when tapping the active direction
      this.shockwaveLife = 0;
      this.shockwaveMesh.position.set(this.physics.pos.x, this.physics.pos.y, this.physics.pos.z);
      this.shockwaveMesh.visible = true;
      soundEngine.playUiClick();
      return;
    }

    const nowMs = performance.now();
    if (!forceDisruption && nowMs - this.lastGravityShiftMs < 90) return;

    this.physics.gravity = dir;
    this.physics.grounded = false;
    this.physics.groundedPlatformId = null;
    this.physics.coyoteTimer = 0;
    this.physics.gravityCooldown = 0;
    this.lastGravityShiftMs = nowMs;
    if (!forceDisruption) {
      this.gravityShiftsUsed += 1;
      this.usedGravityDirs.add(dir);
    }

    // Velocity impulse along new gravity vector for snappy responsiveness
    const gVec = getGravityVector(dir);
    this.physics.vel.x += gVec.x * 2.6;
    this.physics.vel.y += gVec.y * 2.6;

    this.fovKick = 2.8;
    this.cameraShake = Math.max(this.cameraShake, 0.16);
    this.playerLightBoost = 2.2;
    this.shockwaveLife = 0;
    this.shockwaveMesh.position.set(this.physics.pos.x, this.physics.pos.y, this.physics.pos.z);
    this.shockwaveMesh.visible = true;
    this.fluxBoost = 1.0;
    this.characterAnimator.triggerGravitySwitch();

    this.updatePlayerPolarityVisuals(dir);
    this.spawnBurst(this.physics.pos, GRAVITY_ACCENT_HEX[dir], 16, 5.6);
    this.spawnBurst(this.physics.pos, 0xe0f2fe, 8, 4.2);
    soundEngine.playGravityShift(dir);
    if (this.multiplayerActive && !forceDisruption) {
      this.callbacks.onLocalSyncEvent?.({
        kind: 'gravity_shift',
        pos: { ...this.physics.pos },
        gravity: dir,
      });
      this.emitLocalSyncState(true);
    }
    this.emitHudSnapshot(true);
  }

  private updatePlayerPolarityVisuals(dir: GravityDir) {
    const spec = resolveAppearanceSpec(this.appearance);
    // Keep down polarity synced with equipped Energy Effect & Accent customization,
    // while directional shifts (up/left/right) preserve clear directional polarity cues.
    const hex = dir === 'down' ? spec.energyEmissiveHex : GRAVITY_ACCENT_HEX[dir];
    this.playerRig.ringMaterial.color.setHex(hex);
    this.playerRig.ringMaterial.emissive.setHex(hex);
    this.playerRig.bootMaterials.forEach((m) => {
      m.color.setHex(hex);
      m.emissive.setHex(hex);
    });
    this.playerLight.color.setHex(hex);
    this.shockwaveMat.color.setHex(hex);
    this.landingReticleRingMat.color.setHex(hex);
    this.landingReticleCoreMat.color.setHex(hex);
    (this.fluxMesh.material as THREE.MeshBasicMaterial).color.setHex(hex);
  }

  private spawnBurst(
    origin: { x: number; y: number; z: number },
    hex: number,
    count: number,
    speed: number,
  ) {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const slot = this.particles[i];
      if (!slot.active) {
        slot.active = true;
        slot.pos.set(origin.x, origin.y, origin.z);
        const theta = Math.random() * Math.PI * 2;
        const phi = (Math.random() - 0.5) * Math.PI;
        const spd = speed * (0.45 + Math.random() * 0.75);
        slot.vel.set(
          Math.cos(theta) * Math.cos(phi) * spd,
          Math.sin(phi) * spd,
          Math.sin(theta) * Math.cos(phi) * spd,
        );
        slot.life = 0;
        slot.maxLife = 0.35 + Math.random() * 0.25;
        slot.scale = 0.8 + Math.random() * 0.8;
        slot.color.setHex(hex);
        spawned++;
      }
    }
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (this.phase !== 'playing') return;

    if (e.code === 'Escape') {
      e.preventDefault();
      this.callbacks.onPauseRequest();
      return;
    }
    if (e.code === 'KeyR') {
      e.preventDefault();
      this.callbacks.onRestartRequest();
      return;
    }

    if (this.bossState && this.bossState.introTimer > 0) {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this.skipBossIntro();
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) this.triggerJump();
      return;
    }

    // Special Gravity Powers: Q=Blast, E=Shield, F=Time Freeze, Shift/C=Dash
    if (!e.repeat) {
      if (e.code === 'KeyQ') {
        e.preventDefault();
        this.triggerPower('blast');
        return;
      }
      if (e.code === 'KeyE') {
        e.preventDefault();
        this.triggerPower('shield');
        return;
      }
      if (e.code === 'KeyF') {
        e.preventDefault();
        this.triggerPower('freeze');
        return;
      }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyC') {
        e.preventDefault();
        this.triggerPower('dash');
        return;
      }
    }

    // 4-direction gravity shortcuts: Arrow keys or I/J/K/L
    if (!e.repeat) {
      if (e.code === 'ArrowUp' || e.code === 'KeyI') {
        e.preventDefault();
        this.shiftGravity('up');
        return;
      }
      if (e.code === 'ArrowDown' || e.code === 'KeyK') {
        e.preventDefault();
        this.shiftGravity('down');
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyJ') {
        e.preventDefault();
        this.shiftGravity('left');
        return;
      }
      if (e.code === 'ArrowRight' || e.code === 'KeyL') {
        e.preventDefault();
        this.shiftGravity('right');
        return;
      }
    }

    this.keysHeld.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysHeld.delete(e.code);
  };

  private handleBlur = () => {
    this.keysHeld.clear();
    this.joyX = 0;
    this.joyY = 0;
  };

  private handleResize = () => {
    if (this.disposed) return;
    const cssRotated =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(orientation: portrait)').matches ?? false);
    const vv =
      !cssRotated && typeof window !== 'undefined' ? window.visualViewport : null;
    const w = Math.max(
      1,
      this.container.clientWidth || Math.round(vv?.width ?? window.innerWidth),
    );
    const h = Math.max(
      1,
      this.container.clientHeight || Math.round(vv?.height ?? window.innerHeight),
    );
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyGraphicsSettings(false);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.requestSingleRender(true);
  };

  private handleOrientationChange = () => {
    this.handleResize();
    [40, 140, 320, 560].forEach((ms) => {
      const id = window.setTimeout(() => this.handleResize(), ms);
      this.delayedResizeTimers.push(id);
    });
  };

  private handleVisibilityChange = () => {
    this.keysHeld.clear();
    this.joyX = 0;
    this.joyY = 0;
    if (!document.hidden) {
      this.lastFrameMs = performance.now();
      this.handleResize();
      this.requestSingleRender(true);
    }
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = () => {
    this.callbacks.onContextLost(false);
    this.requestSingleRender(true);
  };

  private handleLobbyPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'menu' || this.renderSuspended) return;
    this.lobbyDragActive = true;
    const rotated = window.matchMedia?.('(orientation: portrait)').matches ?? false;
    this.lobbyLastPointerX = rotated ? e.clientY : e.clientX;
    this.lobbyDragDist = 0;
  };

  private handleLobbyPointerMove = (e: PointerEvent) => {
    if (!this.lobbyDragActive || this.phase !== 'menu') return;
    const rotated = window.matchMedia?.('(orientation: portrait)').matches ?? false;
    const pos = rotated ? e.clientY : e.clientX;
    const dx = pos - this.lobbyLastPointerX;
    this.lobbyLastPointerX = pos;
    this.lobbyDragDist += Math.abs(dx);
    this.lobbyYawOffset = THREE.MathUtils.clamp(
      this.lobbyYawOffset + dx * 0.0085,
      -1.35,
      1.35,
    );
  };

  private handleLobbyPointerUp = () => {
    if (!this.lobbyDragActive) return;
    this.lobbyDragActive = false;
    if (this.phase === 'menu' && !this.renderSuspended && this.lobbyDragDist < 10) {
      soundEngine.unlock();
      soundEngine.playUiClick();
      this.characterAnimator.triggerGravitySwitch();
      this.playerLightBoost = 1.6;
      const spec = resolveAppearanceSpec(this.appearance);
      this.spawnBurst({ x: 0, y: -0.6, z: 0 }, spec.energyEmissiveHex, 14, 4.2);
    }
  };

  private bindEvents() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    document.addEventListener('fullscreenchange', this.handleOrientationChange);
    document.addEventListener('webkitfullscreenchange', this.handleOrientationChange);
    document.addEventListener('mozfullscreenchange', this.handleOrientationChange);
    document.addEventListener('MSFullscreenChange', this.handleOrientationChange);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    screen.orientation?.addEventListener?.('change', this.handleOrientationChange);
    window.visualViewport?.addEventListener('resize', this.handleResize);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );
    this.renderer.domElement.addEventListener('pointerdown', this.handleLobbyPointerDown);
    window.addEventListener('pointermove', this.handleLobbyPointerMove, { passive: true });
    window.addEventListener('pointerup', this.handleLobbyPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.handleLobbyPointerUp, { passive: true });
  }

  private getCombinedMoveInput(): { x: number; y: number } {
    let kx = 0;
    let ky = 0;
    if (this.keysHeld.has('KeyA')) kx -= 1;
    if (this.keysHeld.has('KeyD')) kx += 1;
    if (this.keysHeld.has('KeyW')) ky += 1;
    if (this.keysHeld.has('KeyS')) ky -= 1;

    const x = THREE.MathUtils.clamp(kx + this.joyX, -1, 1);
    const y = THREE.MathUtils.clamp(ky + this.joyY, -1, 1);
    return { x, y };
  }

  private triggerDamageOrShieldBlock(reason: string, forceFatal = false) {
    if (!forceFatal && (this.shieldTimer > 0 || this.dashInvulnTimer > 0 || this.damageGraceTimer > 0)) {
      if (this.shieldTimer > 0 && this.damageGraceTimer <= 0) {
        this.damageGraceTimer = 0.55;
        this.spawnBurst(this.physics.pos, 0x10b981, 14, 5.2);
        soundEngine.playPowerShield();
      }
      return;
    }
    this.triggerRespawn(reason);
  }

  private enterCoopDowned(_reason: string) {
    if (this.coopDowned) return;
    this.coopDowned = true;
    this.deaths += 1;
    this.shields = 0;
    this.hitstopTimer = 0.06;
    this.cameraShake = 0.36;
    this.physics.pos = { ...this.coopLastSafePos };
    this.physics.vel = { x: 0, y: 0, z: 0 };
    this.physics.gravity = this.coopLastSafeGravity;
    this.updatePlayerPolarityVisuals(this.coopLastSafeGravity);
    this.coopStasisMesh.visible = true;
    this.playerRig.root.visible = true;
    this.playerRig.root.position.set(this.physics.pos.x, this.physics.pos.y, this.physics.pos.z);
    this.spawnBurst(this.physics.pos, 0xf59e0b, 22, 6.0);
    soundEngine.playHazardHit();
    if (this.coopWaitingAtPortal) {
      this.coopWaitingAtPortal = false;
      this.coopLastSentPortalState = false;
      this.callbacks.onCoopPortalState?.(false);
    }
    if (this.coopLastSentHeldKey) {
      this.coopLastSentHeldKey = '';
      this.callbacks.onCoopSwitchesHeld?.([], []);
    }
    this.callbacks.onCoopDowned?.({ ...this.physics.pos });
    this.emitLocalSyncState(true);
    this.emitHudSnapshot(true);
  }

  private triggerRespawn(reason = 'Shield integrity depleted by chamber hazard.') {
    if (this.coopMode) {
      if (this.coopDowned) return;
      this.shields = Math.max(0, this.shields - 1);
      if (this.shields <= 0 || reason.includes('boundary')) {
        this.enterCoopDowned(reason);
        return;
      }
      this.deaths += 1;
      this.hitstopTimer = 0.06;
      this.cameraShake = 0.38;
      this.spawnBurst(this.physics.pos, 0xf43f5e, 20, 6.8);
      this.playerRig.root.visible = false;
      this.respawnTimer = 0.28;
      soundEngine.playHazardHit();
      this.emitHudSnapshot(true);
      return;
    }

    this.deaths += 1;
    this.shields = Math.max(0, this.shields - 1);
    this.hitstopTimer = 0.06;
    this.cameraShake = 0.42;
    this.spawnBurst(this.physics.pos, 0xf43f5e, 24, 7.5);
    this.playerRig.root.visible = false;

    if (this.shields <= 0) {
      this.phase = 'failed';
      this.respawnTimer = 0;
      this.landingReticleGroup.visible = false;
      this.fluxMesh.visible = false;
      soundEngine.playLevelFail();
      this.emitHudSnapshot(true);
      this.callbacks.onFailed({
        levelId: this.currentLevel.id,
        levelNumber: this.currentLevel.number,
        levelName: this.currentLevel.name,
        isBoss: Boolean(this.currentLevel.boss),
        bossName: this.currentLevel.boss?.name,
        bossHpRemainingPct: this.bossState
          ? Math.max(0, Math.round((this.bossState.hp / this.bossState.maxHp) * 100))
          : undefined,
        crystalsCollected: this.collectedCrystals.size,
        totalCrystals: this.currentLevel.crystals.length,
        elapsedTime: this.elapsedTime,
        score: this.score,
        reason,
      });
      return;
    }

    this.respawnTimer = 0.28;
    soundEngine.playHazardHit();
    this.emitHudSnapshot(true);
  }

  private finishVictory() {
    this.phase = 'victory';
    soundEngine.playPortalWin();
    if (this.multiplayerActive) {
      this.callbacks.onLocalSyncEvent?.({
        kind: 'finish',
        elapsedTime: this.elapsedTime,
        score: this.score,
        deaths: this.deaths,
        crystalsCollected: this.collectedCrystals.size,
      });
      this.emitLocalSyncState(true);
    }
    const fxOrigin = this.bossState ? this.bossState.pos : this.currentLevel.portalPos;
    this.spawnBurst(fxOrigin, 0x10b981, 36, 8.0);
    if (this.currentLevel.number === 100 && !this.coopMode) {
      this.cameraShake = 0.72;
      this.fovKick = 5.4;
      this.playerLightBoost = 2.6;
      this.victoryCinematicTimer = 1.95;
      this.victoryCinematicStage = 0;
      this.spawnBurst(fxOrigin, 0xfbbf24, 34, 10.8);
      this.spawnBurst({ x: fxOrigin.x - 3.4, y: fxOrigin.y + 2.4, z: 0 }, 0x22d3ee, 20, 9.4);
      this.spawnBurst({ x: fxOrigin.x + 3.4, y: fxOrigin.y + 2.4, z: 0 }, 0xf43f5e, 20, 9.4);
      return;
    }

    this.emitVictorySummary();
  }

  private emitVictorySummary(coopOverride?: {
    isCoop: boolean;
    elapsedTime: number;
    stars: number;
    coopPartnerName?: string | null;
    coopRevives?: number;
    coopSyncGroupsDone?: number;
  }) {
    const totalCrystals = this.currentLevel.crystals.length;
    const collected = this.collectedCrystals.size;
    const elapsed = coopOverride ? coopOverride.elapsedTime : this.elapsedTime;
    const baseScore = this.currentLevel.boss ? 1200 : coopOverride ? 750 : 500;
    const crystalBonus = this.score;
    const timeBonus = Math.max(
      0,
      Math.round((this.currentLevel.parTime - elapsed) * 12),
    );
    const noDeathBonus = this.deaths === 0 ? 300 : 0;
    const totalScore = baseScore + crystalBonus + timeBonus + noDeathBonus;

    let stars = 1;
    if (coopOverride) {
      stars = coopOverride.stars;
    } else if (this.currentLevel.boss) {
      stars = this.deaths === 0 ? 3 : this.deaths <= 1 ? 2 : 1;
    } else {
      if (collected >= Math.ceil(totalCrystals * 0.6)) stars = 2;
      if (collected === totalCrystals && this.deaths <= 1) stars = 3;
    }

    const coinsEarned = this.currentLevel.boss
      ? this.currentLevel.boss.rewardCoins + this.sessionCoinsEarned
      : 40 + collected * 20 + stars * 15 + this.sessionCoinsEarned;

    this.callbacks.onVictory({
      levelId: this.currentLevel.id,
      levelNumber: this.currentLevel.number,
      levelName: this.currentLevel.name,
      isBoss: Boolean(this.currentLevel.boss),
      isCoop: Boolean(coopOverride?.isCoop),
      coopPartnerName: coopOverride?.coopPartnerName ?? null,
      coopRevives: coopOverride?.coopRevives ?? this.coopRevivesCount,
      coopSyncGroupsDone:
        coopOverride?.coopSyncGroupsDone ?? this.coopCompletedSyncGroups.size,
      bossId: this.currentLevel.boss?.id,
      bossName: this.currentLevel.boss?.name,
      bossRewardTitle: this.currentLevel.boss?.uniqueRewardName ?? null,
      crystalsCollected: collected,
      totalCrystals,
      collectedCrystalIds: Array.from(this.collectedCrystals),
      coinsCollected: this.collectedCoins.size,
      totalCoins: this.levelCoins.length,
      collectedCoinIds: Array.from(this.collectedCoins),
      gravityShiftsUsed: this.gravityShiftsUsed,
      usedGravityDirs: Array.from(this.usedGravityDirs),
      elapsedTime: elapsed,
      deaths: this.deaths,
      baseScore,
      crystalBonus,
      timeBonus,
      noDeathBonus,
      totalScore,
      coinsEarned,
      crystalsEarned: 0,
      firstClearBonusCoins: 0,
      collectibleCoinsEarned: this.sessionCoinsEarned,
      completionCoinsEarned: 0,
      duplicateRewardsPrevented: false,
      newlyUnlockedAchievements: 0,
      newlyUnlockedPowers: [],
      stars,
      isNewBest: false,
    });
  }

  private damageBoss(amount: number) {
    if (!this.bossState || this.bossState.defeated) return;
    const boss = this.currentLevel.boss;
    const maxPhases = boss?.maxPhases ?? 2;
    this.bossState.hp = Math.max(0, this.bossState.hp - amount);
    this.bossState.hurtFlash = 0.28;
    this.cameraShake = Math.max(this.cameraShake, 0.34);
    this.score += 150;
    this.spawnBurst(this.bossState.pos, 0x22d3ee, 24, 7.2);

    if (maxPhases >= 3) {
      if (this.bossState.hp <= this.bossState.maxHp * 0.67 && this.bossState.phase === 1) {
        this.bossState.phase = 2;
        this.bossState.warningLabel = 'PHASE II · SOLAR OVERDRIVE';
        this.spawnBurst(this.bossState.pos, 0x38bdf8, 34, 8.8);
        soundEngine.playBossWarning();
      } else if (this.bossState.hp <= this.bossState.maxHp * 0.34 && this.bossState.phase === 2) {
        this.bossState.phase = 3;
        this.bossState.warningLabel = 'PHASE III · CELESTIAL APOCALYPSE';
        this.spawnBurst(this.bossState.pos, 0xf43f5e, 42, 10.2);
        soundEngine.playBossWarning();
      }
    } else if (this.bossState.hp <= this.bossState.maxHp * 0.5 && this.bossState.phase === 1) {
      this.bossState.phase = 2;
      this.bossState.warningLabel = 'PHASE II OVERDRIVE';
      this.spawnBurst(this.bossState.pos, 0xf43f5e, 32, 8.5);
      soundEngine.playBossWarning();
    }

    if (this.bossState.hp <= 0) {
      this.bossState.defeated = true;
      this.bossState.exposedTimer = 0;
      this.bossState.defeatTimer = 1.35;
      this.bossState.warningLabel = null;
      this.clearBossAttacks();
      soundEngine.playBossDefeat();
      this.cameraShake = 0.65;
      this.spawnBurst(this.bossState.pos, 0xfbbf24, 48, 10.5);
    } else {
      soundEngine.playBossHit();
    }
    this.emitHudSnapshot(true);
  }

  private spawnResonanceBeam(from: Vec3Tuple, to: Vec3Tuple) {
    const slot = this.bossVfxPool.acquireLance(
      this.bossAttackGroup,
      from.x,
      from.y,
      from.z,
      to.x,
      to.y,
      to.z,
    );
    this.resonanceBeams.push({
      slot,
      mesh: slot.mesh,
      mat: slot.mat,
      life: 0,
      maxLife: 0.45,
    });
  }

  private spawnBossProjectile(origin: Vec3Tuple, velX: number, velY: number, colorHex: number, homing = false) {
    const slot = this.bossVfxPool.acquireProjectile(
      this.bossAttackGroup,
      origin.x,
      origin.y,
      colorHex,
    );
    this.bossProjectiles.push({
      slot,
      mesh: slot.mesh,
      pos: new THREE.Vector3(origin.x, origin.y, 0),
      vel: new THREE.Vector3(velX, velY, 0),
      radius: 0.34,
      life: 4.5,
      homing,
      reflected: false,
    });
  }

  private spawnBossMine(pos: Vec3Tuple, colorHex: number) {
    const slot = this.bossVfxPool.acquireMine(
      this.bossAttackGroup,
      pos.x,
      pos.y,
      colorHex,
    );
    this.bossMines.push({
      slot,
      group: slot.group,
      ringMat: slot.ringMat,
      pos: new THREE.Vector3(pos.x, pos.y, 0),
      radius: 0.52,
      life: 10.5,
      armTimer: 0.85,
    });
  }

  private spawnBossBeamZone(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    halfWidth: number,
    isTelegraph: boolean,
    maxLife: number,
    colorHex: number,
    kind: 'beam' | 'column' | 'cross' = 'beam',
    rotSpeed = 0,
  ) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.max(0.5, Math.hypot(dx, dy));
    const thickness = isTelegraph ? halfWidth * 1.4 : halfWidth * 1.9;
    const cx = (x1 + x2) * 0.5;
    const cy = (y1 + y2) * 0.5;
    const angle = Math.atan2(dy, dx);
    const slot = this.bossVfxPool.acquireBeam(
      this.bossAttackGroup,
      cx,
      cy,
      len,
      thickness,
      angle,
      colorHex,
      isTelegraph ? 0.32 : 0.82,
    );
    this.bossBeams.push({
      slot,
      mesh: slot.mesh,
      mat: slot.mat,
      x1,
      y1,
      x2,
      y2,
      halfWidth,
      isTelegraph,
      life: 0,
      maxLife,
      kind,
      center: { x: cx, y: cy, z: 0 },
      angle,
      rotSpeed,
      beamLen: len,
    });
  }

  private spawnBossShockwave(
    pos: Vec3Tuple,
    velX: number,
    velY: number,
    halfWidth: number,
    halfHeight: number,
    colorHex: number,
    maxLife = 3.2,
  ) {
    const slot = this.bossVfxPool.acquireShockwave(
      this.bossAttackGroup,
      pos.x,
      pos.y,
      halfWidth,
      halfHeight,
      colorHex,
    );
    this.bossShockwaves.push({
      slot,
      group: slot.group,
      mat: slot.mat,
      pos: new THREE.Vector3(pos.x, pos.y, 0),
      vel: new THREE.Vector3(velX, velY, 0),
      halfWidth,
      halfHeight,
      life: maxLife,
      maxLife,
    });
  }

  private spawnBossMinion(pos: Vec3Tuple, colorHex: number, secondaryHex: number) {
    if (this.bossMinions.length >= 3) return;
    const vis = createBossMinionModel(colorHex, secondaryHex);
    vis.group.position.set(pos.x, pos.y, 0);
    this.bossAttackGroup.add(vis.group);
    this.spawnBurst(pos, colorHex, 14, 5.0);
    this.bossMinions.push({
      group: vis.group,
      coreMat: vis.coreMat,
      ringMesh: vis.ring,
      pos: new THREE.Vector3(pos.x, pos.y, 0),
      vel: new THREE.Vector3(0, 0, 0),
      radius: 0.56,
      life: 14.0,
      shootTimer: 1.85,
      colorHex,
    });
  }

  private computePortalLockState(): { locked: boolean; note: string | null } {
    if (this.currentLevel.boss && !this.currentLevel.portalUnlockOnBossDefeat) {
      return { locked: false, note: null };
    }
    if (this.currentLevel.portalUnlockOnBossDefeat && this.bossState && !this.bossState.defeated) {
      return {
        locked: true,
        note: `Portal Sealed · Vanquish ${this.currentLevel.boss?.name ?? 'Final Boss'}`,
      };
    }
    const reqSwitches = this.currentLevel.portalUnlockSwitches ?? [];
    const activeSwitches = this.physics?.activeSwitches;
    const missingSwitches = reqSwitches.filter(
      (id) => !activeSwitches?.has(id),
    ).length;
    const reqCrystals = this.currentLevel.portalRequiredCrystals ?? 0;
    const missingCrystals = Math.max(0, reqCrystals - this.collectedCrystals.size);

    if (missingSwitches === 0 && missingCrystals === 0) {
      return { locked: false, note: null };
    }

    if (missingSwitches > 0 && missingCrystals > 0) {
      return {
        locked: true,
        note: `Portal Locked · ${missingSwitches} switch${missingSwitches > 1 ? 'es' : ''} & ${missingCrystals} crystal${missingCrystals > 1 ? 's' : ''} remaining`,
      };
    }
    if (missingSwitches > 0) {
      return {
        locked: true,
        note: `Portal Locked · Activate ${missingSwitches} more switch${missingSwitches > 1 ? 'es' : ''}`,
      };
    }
    return {
      locked: true,
      note: `Portal Locked · Collect ${missingCrystals} more crystal${missingCrystals > 1 ? 's' : ''}`,
    };
  }

  private buildPowerHudSlots(): PowerHudSlot[] {
    return POWER_ORDER.map((id) => {
      const def = POWER_DEFS[id];
      const activeRemaining =
        id === 'shield'
          ? this.shieldTimer
          : id === 'freeze'
            ? this.timeFreezeTimer
            : id === 'dash'
              ? this.dashTimer
              : 0;
      return {
        id,
        unlocked: this.unlockedPowers.has(id),
        cooldownRemaining: this.powerCooldowns[id],
        cooldownTotal: def.cooldown,
        activeRemaining,
        activeTotal: def.duration,
      };
    });
  }

  private buildBossHudSnapshot(): BossHudSnapshot | null {
    const boss = this.currentLevel.boss;
    const st = this.bossState;
    if (!boss || !st) return null;
    return {
      id: boss.id,
      number: boss.number,
      worldNumber: boss.worldNumber,
      name: boss.name,
      title: boss.title,
      battleTip: boss.battleTip,
      hp: st.hp,
      maxHp: st.maxHp,
      phase: st.phase,
      maxPhases: boss.maxPhases,
      introActive: st.introTimer > 0,
      introRemaining: Math.max(0, st.introTimer),
      warningLabel: st.warningLabel,
      exposedRemaining: Math.max(0, st.exposedTimer),
      minionsActive: this.bossMinions.length,
      defeated: st.defeated,
    };
  }

  private emitHudSnapshot(force = false) {
    if (!force && this.hudEmitTimer < 0.08) return;
    this.hudEmitTimer = 0;

    // Determine nearest active tutorial cue
    let activeCueTitle: string | null = null;
    let activeCueSubtitle: string | null = null;
    if (this.phase === 'playing') {
      for (const cue of this.currentLevel.cues) {
        const rad = cue.triggerRadius ?? 3.4;
        const dx = this.physics.pos.x - cue.pos.x;
        const dy = this.physics.pos.y - cue.pos.y;
        const dz = this.physics.pos.z - cue.pos.z;
        if (dx * dx + dy * dy + dz * dz <= rad * rad) {
          activeCueTitle = cue.title;
          activeCueSubtitle = cue.subtitle;
          this.lastCueId = cue.id;
          break;
        }
      }
      if (!activeCueTitle && this.lastCueId) {
        this.lastCueId = null;
      }
    }

    const lockState = this.computePortalLockState();

    // Project teammate position for off-screen / on-screen HUD marker in Co-op Mode
    let coopTeammate: CoopTeammateHudInfo | null = null;
    let coopCanReviveTeammate = false;
    let coopStatusBanner: string | null = null;

    if (this.coopMode) {
      const remoteDown = this.getRemoteDownedEntry();
      const targetPos = remoteDown
        ? remoteDown.pos
        : this.remoteState
          ? {
              x: this.remoteDisplayPos.x,
              y: this.remoteDisplayPos.y,
              z: this.remoteDisplayPos.z,
            }
          : null;

      if (targetPos) {
        const dist = Math.hypot(
          this.physics.pos.x - targetPos.x,
          this.physics.pos.y - targetPos.y,
          this.physics.pos.z - targetPos.z,
        );
        coopCanReviveTeammate = Boolean(remoteDown) && !this.coopDowned && dist <= 3.2;

        _vec3A.set(targetPos.x, targetPos.y, targetPos.z).project(this.camera);
        let sx = (_vec3A.x + 1) * 0.5;
        let sy = (1 - _vec3A.y) * 0.5;
        if (_vec3A.z > 1) {
          sx = 1 - sx;
          sy = 1 - sy;
        }
        const onScreen = sx >= 0.05 && sx <= 0.95 && sy >= 0.07 && sy <= 0.93 && _vec3A.z <= 1;
        const edgeAngleRad = Math.atan2(sy - 0.5, sx - 0.5);
        const remoteAtPortal = Boolean(
          this.remoteState && this.coopPlayersAtPortal.has(this.remoteState.clientId),
        );

        coopTeammate = {
          name: this.remoteState?.name ?? 'Partner',
          distance: Math.round(dist * 10) / 10,
          onScreen,
          screenX: THREE.MathUtils.clamp(sx, 0.06, 0.94),
          screenY: THREE.MathUtils.clamp(sy, 0.08, 0.92),
          edgeAngleRad,
          gravity: this.remoteState?.gravity ?? 'down',
          downed: Boolean(remoteDown),
          atPortal: remoteAtPortal,
          shields: remoteDown ? 0 : 3,
        };
      }

      if (this.coopDowned) {
        coopStatusBanner = 'STASIS LOCKED · Waiting for your partner to approach and revive you!';
      } else if (remoteDown) {
        coopStatusBanner =
          this.coopReviveProgress > 0.02
            ? `REVIVING PARTNER… ${Math.round(this.coopReviveProgress * 100)}%`
            : `PARTNER DOWNED (${coopTeammate?.distance ?? 0}m) · Move next to their Stasis Beacon to revive!`;
      } else if (this.coopWaitingAtPortal) {
        coopStatusBanner = 'PORTAL ANCHORED · Waiting for your partner to enter the Warp Portal!';
      }
    }

    const totalSyncGroups = this.currentLevel.coopSimultaneousGroups?.length ?? 0;

    this.callbacks.onHudUpdate({
      levelId: this.currentLevel.id,
      levelNumber: this.currentLevel.number,
      levelName: this.currentLevel.name,
      objective: this.currentLevel.objective,
      score: this.score,
      crystalsCollected: this.collectedCrystals.size,
      totalCrystals: this.currentLevel.crystals.length,
      coinsCollected: this.collectedCoins.size,
      totalCoins: this.levelCoins.length,
      sessionCoinsEarned: this.sessionCoinsEarned,
      gravity: this.physics.gravity,
      elapsedTime: this.elapsedTime,
      timeRemaining: this.currentLevel.timeLimit
        ? Math.max(0, this.currentLevel.timeLimit - this.elapsedTime)
        : null,
      deaths: this.deaths,
      shields: this.shields,
      maxShields: this.maxShields,
      switchesActive: this.physics.activeSwitches.size,
      totalSwitches: this.currentLevel.switches?.length ?? 0,
      portalLocked: lockState.locked,
      portalStatusNote: lockState.note,
      activeCueTitle,
      activeCueSubtitle,
      boss: this.buildBossHudSnapshot(),
      powers: this.buildPowerHudSlots(),
      shieldActive: this.shieldTimer > 0,
      timeFrozen: this.timeFreezeTimer > 0,
      isCoop: this.coopMode,
      coopWaitingAtPortal: this.coopWaitingAtPortal,
      coopDowned: this.coopDowned,
      coopReviveProgress: this.coopReviveProgress,
      coopCanReviveTeammate,
      coopSyncGroupsDone: this.coopCompletedSyncGroups.size,
      coopSyncGroupsTotal: totalSyncGroups,
      coopRevivesCount: this.coopRevivesCount,
      coopStatusBanner,
      coopTeammate,
    });
  }

  private updateParticles(dt: number) {
    let anyChanged = false;
    for (let i = 0; i < this.particles.length; i++) {
      const slot = this.particles[i];
      if (!slot.active) continue;
      anyChanged = true;
      slot.life += dt;
      if (slot.life >= slot.maxLife) {
        slot.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      slot.pos.addScaledVector(slot.vel, dt);
      slot.vel.multiplyScalar(Math.exp(-3.5 * dt));
      const t = 1 - slot.life / slot.maxLife;
      const s = slot.scale * t;
      _eulerA.set(slot.life * 6, slot.life * 4, 0);
      _quatA.setFromEuler(_eulerA);
      _scaleVec.set(s, s, s);
      _mat4.compose(slot.pos, _quatA, _scaleVec);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, slot.color);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private updateAmbientMotes(totalTime: number) {
    const count = this.ambientMotes.count;
    const pCfg = this.activeWorld.particles;
    const spd = pCfg.speed;
    const [sx, sy, sz] = pCfg.scale;

    for (let i = 0; i < count; i++) {
      const bx = this.moteOffsets[i * 4 + 0];
      const by = this.moteOffsets[i * 4 + 1];
      const bz = this.moteOffsets[i * 4 + 2];
      const phase = this.moteOffsets[i * 4 + 3];

      let px = bx;
      let py = by;
      let pz = bz;

      if (pCfg.mode === 'rise') {
        px = bx + Math.sin(totalTime * 0.7 + phase) * 0.9;
        py = -16 + ((((by + 16 + totalTime * spd * 1.6) % 32) + 32) % 32);
      } else if (pCfg.mode === 'fall' || pCfg.mode === 'matrix') {
        px = bx + (pCfg.mode === 'matrix' ? 0 : Math.sin(totalTime * 0.8 + phase) * 1.1);
        py = 16 - ((((16 - by + totalTime * spd * 1.9) % 32) + 32) % 32);
      } else if (pCfg.mode === 'void') {
        const ang = totalTime * 0.45 * spd + phase;
        px = bx + Math.cos(ang) * 1.4;
        py = by + Math.sin(ang * 1.2) * 1.1;
      } else if (pCfg.mode === 'orbit') {
        px = bx + Math.cos(totalTime * 0.35 * spd + phase) * 1.2;
        py = by + Math.sin(totalTime * 0.45 * spd + phase) * 0.9;
      } else {
        px = bx + Math.sin(totalTime * 0.4 * spd + phase) * 0.8;
        py = by + Math.cos(totalTime * 0.35 * spd + phase) * 0.8;
      }

      _vec3A.set(px, py, pz);
      if (pCfg.mode === 'matrix' || pCfg.mode === 'rise') {
        _eulerA.set(0, 0, 0);
      } else {
        _eulerA.set(totalTime * 0.5 + phase, totalTime * 0.3, 0);
      }
      _quatA.setFromEuler(_eulerA);
      _scaleVec.set(sx, sy, sz);
      _mat4.compose(_vec3A, _quatA, _scaleVec);
      this.ambientMotes.setMatrixAt(i, _mat4);
    }
    this.ambientMotes.instanceMatrix.needsUpdate = true;
  }

  private syncPlatformMeshes(simTime: number, totalTime: number) {
    for (const p of this.currentLevel.platforms) {
      const mesh = this.platformMeshes.get(p.id);
      if (!mesh) continue;
      const pos = evalPlatformPos(p, simTime);
      const { coreMat, trimMat, bracketMat, baseAccent, isInvisible } = mesh.userData as {
        coreMat?: THREE.Material & { opacity?: number };
        trimMat?: THREE.MeshStandardMaterial;
        bracketMat?: THREE.MeshStandardMaterial;
        baseAccent?: number;
        isInvisible?: boolean;
      };

      if (p.kind === 'rotating') {
        mesh.position.set(pos.x, pos.y, pos.z);
        mesh.rotation.z = evalPlatformAngle(p, simTime);
      } else if (p.kind === 'timed') {
        const timed = evalTimedPlatformSolid(p, simTime);
        mesh.position.set(pos.x, pos.y, pos.z);
        if (timed.solid) {
          mesh.visible = true;
          const flicker = timed.warning ? 0.4 + 0.45 * Math.sin(totalTime * 28) : isInvisible ? 0.55 : 0.82;
          if (coreMat && typeof coreMat.opacity === 'number') coreMat.opacity = flicker;
          if (trimMat) {
            trimMat.opacity = flicker;
            trimMat.emissive.setHex(timed.warning ? 0xf59e0b : (baseAccent ?? 0xa78bfa));
          }
        } else {
          mesh.visible = timed.warning && Math.floor(totalTime * 14) % 2 === 0;
          if (coreMat && typeof coreMat.opacity === 'number') coreMat.opacity = 0.25;
          if (trimMat) {
            trimMat.opacity = 0.45;
            trimMat.emissive.setHex(0x6366f1);
          }
        }
      } else if (p.kind === 'falling' || p.kind === 'vanish') {
        const dyn = this.physics.dynamicPlatforms.get(p.id);
        if (!dyn || dyn.state === 'solid') {
          mesh.visible = true;
          mesh.position.set(pos.x, pos.y, pos.z);
          if (coreMat && typeof coreMat.opacity === 'number') coreMat.opacity = isInvisible ? 0.42 : 1;
          if (trimMat && baseAccent !== undefined) {
            trimMat.opacity = isInvisible ? 0.65 : 1;
            trimMat.emissive.setHex(baseAccent);
          }
        } else if (dyn.state === 'shaking') {
          mesh.visible = true;
          const jitterX = Math.sin(totalTime * 62) * 0.08;
          const jitterY = Math.cos(totalTime * 54) * 0.06;
          mesh.position.set(pos.x + jitterX, pos.y + jitterY, pos.z);
          if (trimMat) trimMat.emissive.setHex(0xf43f5e);
        } else {
          if (p.kind === 'falling' && dyn.fallOffset < 6.5) {
            mesh.visible = true;
            mesh.position.set(pos.x, pos.y - dyn.fallOffset, pos.z);
            const alpha = Math.max(0, 1 - dyn.fallOffset / 6.5);
            if (coreMat && typeof coreMat.opacity === 'number') coreMat.opacity = alpha;
            if (trimMat) trimMat.opacity = alpha;
          } else {
            mesh.visible = false;
          }
        }
      } else if (p.moveAxis) {
        mesh.position.set(pos.x, pos.y, pos.z);
      }

      if (p.requiredSwitchIds && p.requiredSwitchIds.length > 0) {
        const bridgeSolid = isPlatformSolid(p, this.physics, simTime);
        mesh.visible = true;
        mesh.position.set(pos.x, pos.y, pos.z);
        if (bridgeSolid) {
          if (coreMat && typeof coreMat.opacity === 'number') coreMat.opacity = 0.94;
          if (trimMat) {
            trimMat.opacity = 1;
            trimMat.emissive.setHex(0x10b981);
          }
          if (bracketMat) bracketMat.opacity = 0.95;
        } else {
          const ghostPulse = 0.5 + 0.5 * Math.sin(totalTime * 4.2);
          if (coreMat && typeof coreMat.opacity === 'number') {
            coreMat.opacity = 0.14 + ghostPulse * 0.06;
          }
          if (trimMat) {
            trimMat.opacity = 0.36 + ghostPulse * 0.18;
            trimMat.emissive.setHex(baseAccent ?? 0x38bdf8);
          }
          if (bracketMat) bracketMat.opacity = 0.25;
        }
        continue;
      }

      if (isInvisible && p.kind !== 'timed' && p.kind !== 'falling' && p.kind !== 'vanish') {
        const dx = Math.max(0, Math.abs(this.physics.pos.x - pos.x) - p.size.x * 0.5);
        const dy = Math.max(0, Math.abs(this.physics.pos.y - pos.y) - p.size.y * 0.5);
        const dist = Math.hypot(dx, dy);
        const standing = this.physics.groundedPlatformId === p.id;
        const proximity = standing ? 1 : THREE.MathUtils.clamp(1 - dist / 4.8, 0, 1);
        const pulse = 0.5 + 0.5 * Math.sin(totalTime * 4.5 + pos.x);
        if (coreMat && typeof coreMat.opacity === 'number') {
          coreMat.opacity = THREE.MathUtils.lerp(0.11 + pulse * 0.05, 0.62, proximity);
        }
        if (trimMat) {
          trimMat.opacity = THREE.MathUtils.lerp(0.28 + pulse * 0.14, 0.92, proximity);
        }
        if (bracketMat) {
          bracketMat.opacity = THREE.MathUtils.lerp(0.18, 0.72, proximity);
        }
      }
    }
  }

  private stepSimulation(dt: number, totalTime: number) {
    if (this.phase === 'menu') {
      this.floatingWorld.update(totalTime);
      this.lobbyWorld.update(totalTime);
      if (this.ambientMotes.visible) {
        this.updateAmbientMotes(totalTime);
      }
      this.updateParticles(dt);

      // Gently settle user drag offset back toward forward hero pose
      if (!this.lobbyDragActive && Math.abs(this.lobbyYawOffset) > 0.002) {
        this.lobbyYawOffset *= Math.exp(-0.75 * dt);
      }

      // Main playable character standing in the center of the floating lobby island
      this.playerRig.root.visible = true;
      this.playerRig.root.position.set(0, -0.78, 0);
      this.playerRig.root.quaternion.setFromAxisAngle(_zAxis, 0);
      this.playerRig.bodyGroup.rotation.y =
        Math.sin(totalTime * 0.65) * 0.13 + this.lobbyYawOffset;
      this.physics.vel.x = 0;
      this.physics.vel.y = 0;
      this.physics.grounded = true;
      this.characterAnimator.update(this.playerRig, this.physics, dt, totalTime);

      if (this.playerLightBoost > 0.02) {
        this.playerLightBoost *= Math.exp(-6.0 * dt);
      } else {
        this.playerLightBoost = 0;
      }
      this.playerLight.intensity = 2.6 + this.playerLightBoost;

      // Smooth cinematic orbital camera framing center hero, glowing portals & giant exoplanet
      const aspect = this.camera.aspect || 1.77;
      const distZ = aspect < 1.35 ? 5.9 : aspect > 1.95 ? 4.85 : 5.25;
      const orbitX = Math.sin(totalTime * 0.24) * 0.48 - this.lobbyYawOffset * 0.55;
      const orbitY = 0.26 + Math.cos(totalTime * 0.19) * 0.16;
      const camAlpha = 1 - Math.exp(-2.8 * dt);
      this.camPos.lerp(_vec3A.set(orbitX, orbitY, distZ), camAlpha);
      this.camLook.lerp(_vec3B.set(orbitX * 0.16, -0.34, -0.8), camAlpha);
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      this.updateKeyLightTracking(0, 0);
      return;
    }

    const lockState = this.computePortalLockState();

    // During non-active phases, sync platform visuals immediately;
    // during active 'playing', sync right after stepPhysics so rider feet stay locked to moving surfaces.
    if (this.phase !== 'playing') {
      this.syncPlatformMeshes(this.elapsedTime, totalTime);
    }

    const hazardAnimTime = this.hazardSimTime;

    // Animate hazards (moving, rotating laser, spinner saw, pulsing electric floor; pauses during Time Freeze)
    for (const h of this.currentLevel.hazards) {
      const mesh = this.hazardMeshes.get(h.id);
      if (!mesh) continue;
      if (h.moveAxis) {
        const pos = evalHazardPos(h, hazardAnimTime);
        mesh.position.set(pos.x, pos.y, pos.z);
      }
      if (h.kind === 'rotating-laser' && mesh.userData.rotorGroup) {
        (mesh.userData.rotorGroup as THREE.Group).rotation.z =
          evalRotatingLaserAngle(h, hazardAnimTime);
      } else if (h.kind === 'spinner' && mesh.userData.discGroup) {
        (mesh.userData.discGroup as THREE.Group).rotation.z =
          hazardAnimTime * (h.rotSpeed ?? 4.5);
      } else if (h.kind === 'electric-floor' && mesh.userData.arcGroup) {
        const elec = evalElectricFloorActive(h, hazardAnimTime);
        const arcGroup = mesh.userData.arcGroup as THREE.Group;
        const arcMat = mesh.userData.arcMat as THREE.MeshBasicMaterial;
        const fieldMat = mesh.userData.fieldMat as THREE.MeshBasicMaterial;
        const coilMat = mesh.userData.coilMat as THREE.MeshStandardMaterial;

        if (elec.active) {
          arcGroup.visible = true;
          arcMat.opacity = 0.65 + 0.35 * Math.abs(Math.sin(totalTime * 42));
          fieldMat.opacity = 0.28 + 0.14 * Math.sin(totalTime * 30);
          coilMat.emissive.setHex(0xfacc15);
          coilMat.emissiveIntensity = 2.4;
          if (this.timeFreezeTimer <= 0 && Math.random() < dt * 2.5) {
            this.spawnBurst(h.pos, 0xfacc15, 2, 2.8);
          }
          if (this.phase === 'playing' && this.timeFreezeTimer <= 0) {
            const dx = this.physics.pos.x - h.pos.x;
            const dy = this.physics.pos.y - h.pos.y;
            if (dx * dx + dy * dy < 11 * 11) {
              soundEngine.playTrapPulse();
            }
          }
        } else if (elec.warning) {
          arcGroup.visible = Math.floor(totalTime * 16) % 2 === 0;
          arcMat.opacity = 0.45;
          fieldMat.opacity = 0.15;
          coilMat.emissive.setHex(0xf59e0b);
          coilMat.emissiveIntensity = 1.6;
        } else {
          arcGroup.visible = false;
          coilMat.emissive.setHex(0x0284c7);
          coilMat.emissiveIntensity = 0.55;
        }
      }
    }

    // Animate collectibles (crystals & gold coins — O(1) Map lookup, zero .find allocations)
    this.crystalVisuals.forEach((vis, id) => {
      if (!vis.group.visible) return;
      const basePos = this.crystalBasePos.get(id);
      if (basePos) {
        vis.group.position.y =
          basePos.y + Math.sin(totalTime * 2.6 + basePos.x) * 0.14;
      }
      vis.core.rotation.y = totalTime * 2.0;
      vis.ringA.rotation.z = totalTime * 2.5;
      vis.ringB.rotation.x = -totalTime * 2.1;
    });

    this.coinVisuals.forEach((vis, id) => {
      if (!vis.group.visible) return;
      const basePos = this.coinBasePos.get(id);
      if (basePos) {
        vis.group.position.y =
          basePos.y + Math.sin(totalTime * 3.1 + basePos.x * 1.3) * 0.11;
      }
      vis.disc.rotation.z = totalTime * 3.2;
    });

    // Animate checkpoints
    this.checkpointVisuals.forEach((cp) => {
      cp.ring.rotation.z = totalTime * 1.6;
      const pulse = 0.25 + Math.sin(totalTime * 4) * 0.04;
      cp.ring.position.y = pulse;
    });

    // Animate puzzle switches
    this.switchVisuals.forEach((vis, id) => {
      const isOn = this.physics.activeSwitches.has(id);
      if (isOn !== vis.activated) {
        vis.activated = isOn;
        vis.pad.position.y = isOn ? 0.12 : 0.21;
        const hex = isOn ? 0x10b981 : vis.accentHex;
        vis.mat.color.setHex(hex);
        vis.mat.emissive.setHex(hex);
        vis.mat.emissiveIntensity = isOn ? 2.1 : 0.9;
      }
      vis.ring.rotation.z = totalTime * (isOn ? 2.8 : 1.1);
    });

    // Animate locked doors (supports reversible hold-to-open gates in Co-op)
    this.doorVisuals.forEach((vis, id) => {
      vis.opened = this.physics.openedDoors.has(id);
      if (vis.opened && vis.openProgress < 1) {
        vis.openProgress = Math.min(1, vis.openProgress + dt * 3.4);
        vis.barrierGroup.scale.y = Math.max(0.01, 1 - vis.openProgress);
        if (vis.openProgress >= 0.98) {
          vis.barrierGroup.visible = false;
        }
      } else if (!vis.opened && vis.openProgress > 0) {
        vis.barrierGroup.visible = true;
        vis.openProgress = Math.max(0, vis.openProgress - dt * 3.4);
        vis.barrierGroup.scale.y = Math.max(0.01, 1 - vis.openProgress);
      }
      vis.lockRing.rotation.z = totalTime * 3.0;
      vis.lockRing.rotation.y = totalTime * 2.0;
    });

    // Animate exit portal, lock shield & unlock chime/burst
    if (this.phase === 'playing' && this.wasPortalLocked && !lockState.locked) {
      this.wasPortalLocked = false;
      soundEngine.playPortalUnlock();
      const pPos = this.currentLevel.portalPos;
      this.spawnBurst({ x: pPos.x, y: pPos.y + 1.65, z: pPos.z }, 0x10b981, 26, 6.6);
      this.spawnBurst({ x: pPos.x, y: pPos.y + 1.65, z: pPos.z }, 0x38bdf8, 12, 4.8);
      this.emitHudSnapshot(true);
    } else if (this.phase === 'playing') {
      this.wasPortalLocked = lockState.locked;
    }

    if (this.portalVisual) {
      this.portalVisual.uPortalTime.value = totalTime;
      this.portalVisual.innerRingA.rotation.z = totalTime * 1.4;
      this.portalVisual.innerRingB.rotation.z = -totalTime * 2.1;
      this.portalVisual.vortexDisc.rotation.z = -totalTime * 1.8;
      this.portalVisual.lockGroup.visible = lockState.locked;
      const pulse = 0.5 + 0.5 * Math.sin(totalTime * 3.4);
      if (lockState.locked) {
        this.portalVisual.lockGroup.rotation.z = -totalTime * 1.4;
        this.portalVisual.vortexMat.opacity = 0.42;
        this.portalVisual.ringMatA.emissive.setHex(0xf43f5e);
        this.portalVisual.haloMat.color.setHex(0xf43f5e);
        this.portalVisual.haloMat.opacity = 0.34 + pulse * 0.14;
        this.portalVisual.halo.scale.setScalar(4.0 + pulse * 0.35);
      } else {
        this.portalVisual.vortexMat.opacity = 0.88 + pulse * 0.1;
        this.portalVisual.ringMatA.emissive.setHex(this.activeWorld.portal.ringAEmissiveHex);
        this.portalVisual.ringMatA.emissiveIntensity = 1.85 + pulse * 0.65;
        this.portalVisual.haloMat.color.setHex(this.activeWorld.portal.haloHex);
        this.portalVisual.haloMat.opacity = 0.62 + pulse * 0.22;
        this.portalVisual.halo.scale.setScalar(4.7 + pulse * 0.55);
        if (this.graphicsQuality !== 'low' && Math.random() < dt * 2.8) {
          const pPos = this.currentLevel.portalPos;
          this.spawnBurst(
            {
              x: pPos.x + (Math.random() - 0.5) * 1.6,
              y: pPos.y + 1.65 + (Math.random() - 0.5) * 1.6,
              z: pPos.z,
            },
            this.activeWorld.portal.ringAHex,
            1,
            2.1,
          );
        }
      }
    }

    this.floatingWorld.update(totalTime);
    if (this.ambientMotes.visible) {
      this.updateAmbientMotes(totalTime);
    }
    this.updateParticles(dt);

    if (this.phase === 'victory' && this.victoryCinematicTimer > 0) {
      this.victoryCinematicTimer = Math.max(0, this.victoryCinematicTimer - dt);
      const tProg = 1 - this.victoryCinematicTimer / 1.95;
      const pPos = this.currentLevel.portalPos;
      this.playerRig.root.visible = true;
      this.playerRig.root.position.set(
        THREE.MathUtils.lerp(this.playerRig.root.position.x, pPos.x, 1 - Math.exp(-6 * dt)),
        THREE.MathUtils.lerp(this.playerRig.root.position.y, pPos.y + 1.85 + Math.sin(tProg * Math.PI) * 1.1, 1 - Math.exp(-5 * dt)),
        0,
      );
      this.playerRig.bodyGroup.rotation.y += dt * 4.5;
      this.powerShieldMesh.visible = true;
      this.powerShieldMat.color.setHex(0xfbbf24);
      this.powerShieldMat.opacity = 0.42;
      this.powerShieldMesh.rotation.y = totalTime * 4.0;
      this.playerLight.intensity = 3.8 + Math.sin(totalTime * 18) * 0.8;

      const angle = (tProg - 0.5) * 0.65;
      this.camPos.lerp(
        _vec3A.set(pPos.x + Math.sin(angle) * 4.2, pPos.y + 2.1, 11.2 - tProg * 2.2),
        1 - Math.exp(-4.5 * dt),
      );
      this.camLook.lerp(_vec3B.set(pPos.x, pPos.y + 1.4, 0), 1 - Math.exp(-6 * dt));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);

      if (this.victoryCinematicStage === 0 && this.victoryCinematicTimer <= 1.55) {
        this.victoryCinematicStage = 1;
        this.spawnBurst({ x: pPos.x - 3.0, y: pPos.y + 3.2, z: 0 }, 0xfbbf24, 24, 9.5);
        this.spawnBurst({ x: pPos.x + 3.0, y: pPos.y + 3.2, z: 0 }, 0x38bdf8, 24, 9.5);
        soundEngine.playCrystal(2);
      } else if (this.victoryCinematicStage === 1 && this.victoryCinematicTimer <= 1.05) {
        this.victoryCinematicStage = 2;
        this.spawnBurst({ x: pPos.x, y: pPos.y + 4.0, z: 0 }, 0x10b981, 28, 10.2);
        this.spawnBurst({ x: pPos.x - 4.2, y: pPos.y + 1.5, z: 0 }, 0xa78bfa, 20, 8.8);
        soundEngine.playPortalUnlock();
      } else if (this.victoryCinematicStage === 2 && this.victoryCinematicTimer <= 0.52) {
        this.victoryCinematicStage = 3;
        this.spawnBurst({ x: pPos.x, y: pPos.y + 2.2, z: 0 }, 0xfbbf24, 36, 11.5);
        this.spawnBurst({ x: pPos.x + 4.0, y: pPos.y + 2.6, z: 0 }, 0xf43f5e, 22, 9.5);
        this.cameraShake = 0.45;
      }

      if (this.victoryCinematicTimer <= 0) {
        this.powerShieldMat.color.setHex(0x10b981);
        this.powerShieldMesh.visible = false;
        this.emitVictorySummary();
      }
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.syncPlatformMeshes(this.elapsedTime, totalTime);
      return;
    }

    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.physics.pos = { ...this.activeSpawn };
        this.physics.vel = { x: 0, y: 0, z: 0 };
        this.physics.gravity = this.activeSpawnGravity;
        this.physics.grounded = false;
        this.physics.groundedPlatformId = null;
        this.physics.dynamicPlatforms = createDynamicPlatformMap(this.currentLevel);
        this.playerVisualRoll = GRAVITY_Z_ANGLES[this.activeSpawnGravity];
        this.playerRig.root.quaternion.setFromAxisAngle(_zAxis, this.playerVisualRoll);
        this.characterAnimator.reset();
        this.updatePlayerPolarityVisuals(this.activeSpawnGravity);
        this.playerRig.root.visible = true;
        this.spawnBurst(
          this.physics.pos,
          GRAVITY_ACCENT_HEX[this.activeSpawnGravity],
          18,
          5.0,
        );
        if (this.multiplayerActive) {
          this.callbacks.onLocalSyncEvent?.({
            kind: 'respawn',
            pos: { ...this.physics.pos },
            gravity: this.physics.gravity,
            deaths: this.deaths,
          });
          this.emitLocalSyncState(true);
        }
      }
      this.updateRemotePlayerVisuals(dt, totalTime);
      this.syncPlatformMeshes(this.elapsedTime, totalTime);
      return;
    }

    // Update Power Cooldowns & Active Power VFX
    for (const pId of POWER_ORDER) {
      if (this.powerCooldowns[pId] > 0) {
        this.powerCooldowns[pId] = Math.max(0, this.powerCooldowns[pId] - dt);
      }
    }
    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
      this.powerShieldMesh.visible = true;
      this.powerShieldMesh.rotation.y = totalTime * 2.2;
      this.powerShieldMesh.rotation.x = totalTime * 1.4;
      this.powerShieldMat.opacity = this.shieldTimer < 1.0 ? 0.14 + 0.16 * Math.sin(totalTime * 22) : 0.28;
    } else {
      this.powerShieldMesh.visible = false;
    }

    if (this.timeFreezeTimer > 0) {
      this.timeFreezeTimer = Math.max(0, this.timeFreezeTimer - dt);
      this.freezeAuraMesh.visible = true;
      this.freezeAuraMesh.rotation.z = -totalTime * 2.6;
      this.freezeAuraMat.opacity = 0.4 + 0.2 * Math.sin(totalTime * 8);
      if (this.lastBgHex !== 0x1b1540) {
        this.lastBgHex = 0x1b1540;
        (this.scene.background as THREE.Color).setHex(0x1b1540);
      }
    } else {
      this.freezeAuraMesh.visible = false;
      const worldBg = this.activeWorld.fog.bgHex;
      if (this.lastBgHex !== worldBg) {
        this.lastBgHex = worldBg;
        (this.scene.background as THREE.Color).setHex(worldBg);
      }
    }

    if (this.blastSphereMesh.visible) {
      this.blastSphereLife += dt * 3.1;
      if (this.blastSphereLife >= 1) {
        this.blastSphereMesh.visible = false;
      } else {
        const s = 0.8 + this.blastSphereLife * 7.8;
        this.blastSphereMesh.scale.set(s, s, s);
        this.blastSphereMat.opacity = (1 - this.blastSphereLife) * 0.65;
      }
    }

    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
    }
    if (this.dashInvulnTimer > 0) {
      this.dashInvulnTimer = Math.max(0, this.dashInvulnTimer - dt);
    }
    if (this.damageGraceTimer > 0) {
      this.damageGraceTimer = Math.max(0, this.damageGraceTimer - dt);
    }

    // Handle Boss Intro Camera Pan before active physics
    if (this.bossState && this.bossState.introTimer > 0) {
      this.bossState.introTimer = Math.max(0, this.bossState.introTimer - dt);
      this.hudEmitTimer += dt;
      const bossDef = this.currentLevel.boss!;
      const progress = 1 - this.bossState.introTimer / 2.2;
      const ease = 1 - Math.pow(1 - progress, 3);
      if (this.bossVisual) {
        this.bossVisual.group.position.set(
          bossDef.homePos.x,
          bossDef.homePos.y + (1 - ease) * 5.5,
          bossDef.homePos.z,
        );
        this.bossVisual.ringA.rotation.z = totalTime * 2.1;
        this.bossVisual.ringB.rotation.z = -totalTime * 2.8;
      }
      this.playerRig.root.position.set(this.physics.pos.x, this.physics.pos.y, this.physics.pos.z);
      this.characterAnimator.update(this.playerRig, this.physics, dt, totalTime);

      const focusX = THREE.MathUtils.lerp(this.physics.pos.x, bossDef.homePos.x, Math.sin(progress * Math.PI) * 0.85);
      const focusY = THREE.MathUtils.lerp(this.physics.pos.y, bossDef.homePos.y, Math.sin(progress * Math.PI) * 0.85);
      this.camPos.lerp(_vec3A.set(focusX, focusY + 1.0, 17.2), 1 - Math.exp(-5 * dt));
      this.camLook.lerp(_vec3B.set(focusX, focusY, 0), 1 - Math.exp(-5 * dt));
      this.camera.position.copy(this.camPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.camLook);
      this.syncPlatformMeshes(this.elapsedTime, totalTime);
      this.emitHudSnapshot(false);
      return;
    }

    const prevTime = this.elapsedTime;
    this.elapsedTime += dt;
    if (this.currentLevel.timeLimit && this.elapsedTime >= this.currentLevel.timeLimit) {
      this.shields = 1;
      this.triggerDamageOrShieldBlock('Temporal containment window expired!', true);
      return;
    }
    const isFrozen = this.timeFreezeTimer > 0;
    if (!isFrozen) {
      this.hazardSimTime += dt;
      this.bossSimTime += dt;
    }
    this.hudEmitTimer += dt;
    if (this.portalLockedCooldown > 0) {
      this.portalLockedCooldown = Math.max(0, this.portalLockedCooldown - dt);
    }

    const move = this.coopDowned ? { x: 0, y: 0 } : this.getCombinedMoveInput();
    const jumpPressed = this.coopDowned ? false : this.jumpQueued;
    this.jumpQueued = false;

    if (this.coopMode && this.coopDowned) {
      this.physics.pos = { ...this.coopLastSafePos };
      this.physics.vel = { x: 0, y: 0, z: 0 };
      this.coopStasisMesh.visible = true;
      this.coopStasisMesh.rotation.y = totalTime * 2.2;
      this.coopStasisMesh.rotation.x = totalTime * 1.4;
      this.syncPlatformMeshes(this.elapsedTime, totalTime);
      this.playerRig.root.position.set(this.physics.pos.x, this.physics.pos.y, this.physics.pos.z);
      this.characterAnimator.update(this.playerRig, this.physics, dt, totalTime);
      this.updateRemotePlayerVisuals(dt, totalTime);
      this.syncEmitTimer += dt;
      this.emitLocalSyncState(false);
      this.emitHudSnapshot(false);
      return;
    }
    this.coopStasisMesh.visible = false;

    const events = stepPhysics(
      this.physics,
      this.currentLevel,
      {
        joyX: move.x,
        joyY: move.y,
        jumpJustPressed: jumpPressed,
        cameraMode: this.cameraMode,
        collectedCrystalsCount: this.collectedCrystals.size,
        hazardTime: this.hazardSimTime,
        authoritativeCoopSync: this.coopMode,
      },
      prevTime,
      this.elapsedTime,
      dt,
    );

    if (this.coopMode) {
      const heldKey = events.touchingSwitchIds.slice().sort().join(',');
      if (heldKey !== this.coopLastSentHeldKey || events.newlyLatchedSwitchIds.length > 0) {
        this.coopLastSentHeldKey = heldKey;
        this.callbacks.onCoopSwitchesHeld?.(
          events.touchingSwitchIds,
          events.newlyLatchedSwitchIds,
        );
      }

      // Auto-revive progress when standing near a downed partner's Stasis Beacon
      const remoteDown = this.getRemoteDownedEntry();
      if (remoteDown) {
        const dist = Math.hypot(
          this.physics.pos.x - remoteDown.pos.x,
          this.physics.pos.y - remoteDown.pos.y,
          this.physics.pos.z - remoteDown.pos.z,
        );
        if (dist <= 2.45) {
          this.coopReviveProgress += dt / 0.95;
          if (this.coopReviveProgress >= 1) {
            this.coopReviveProgress = 0;
            this.spawnBurst(remoteDown.pos, 0x10b981, 24, 6.2);
            soundEngine.playPortalUnlock();
            this.callbacks.onCoopReviveTeammate?.(remoteDown.clientId);
          }
        } else {
          this.coopReviveProgress = Math.max(0, this.coopReviveProgress - dt * 2.5);
        }
      } else {
        this.coopReviveProgress = 0;
      }
    }

    // Sync platform visuals to exact post-physics elapsedTime so riders never lag 1 frame behind
    this.syncPlatformMeshes(this.elapsedTime, totalTime);

    // Maintain dash glide velocity cleanly across physics steps & allow dash-strike on drones / exposed boss core
    if (this.dashTimer > 0) {
      if (this.dashDir.x !== 0) {
        this.physics.vel.x = this.dashDir.x * 21.5;
        this.physics.vel.y *= 0.25;
      } else if (this.dashDir.y !== 0) {
        this.physics.vel.y = this.dashDir.y * 21.5;
        this.physics.vel.x *= 0.25;
      }
      if (Math.random() < dt * 26) {
        this.spawnBurst(this.physics.pos, 0x38bdf8, 2, 2.2);
      }

      if (this.currentLevel.boss && this.bossState && !this.bossState.defeated) {
        for (let i = this.bossMinions.length - 1; i >= 0; i--) {
          const minion = this.bossMinions[i];
          const dx = minion.pos.x - this.physics.pos.x;
          const dy = minion.pos.y - this.physics.pos.y;
          if (dx * dx + dy * dy <= 2.1 * 2.1) {
            this.spawnBurst(minion.pos, minion.colorHex, 18, 6.2);
            this.bossAttackGroup.remove(minion.group);
            this.disposeMeshHierarchy(minion.group);
            this.bossMinions.splice(i, 1);
            this.score += 95;
            soundEngine.playBossHit();
          }
        }
        if (this.bossState.exposedTimer > 0 && this.bossState.dashStrikeCooldown <= 0) {
          const bDist = Math.hypot(
            this.bossState.pos.x - this.physics.pos.x,
            this.bossState.pos.y - this.physics.pos.y,
          );
          if (bDist <= 3.6) {
            this.bossState.dashStrikeCooldown = 0.48;
            this.damageBoss(85);
          }
        }
      }
    }

    if (events.jumped) {
      soundEngine.playJump();
      this.spawnBurst(
        this.physics.pos,
        GRAVITY_ACCENT_HEX[this.physics.gravity],
        8,
        3.6,
      );
      if (this.multiplayerActive) {
        this.callbacks.onLocalSyncEvent?.({
          kind: 'jump',
          pos: { ...this.physics.pos },
          gravity: this.physics.gravity,
        });
        this.emitLocalSyncState(true);
      }
    }
    if (events.landedIntensity > 0) {
      soundEngine.playLand(events.landedIntensity);
      this.characterAnimator.triggerLanding(events.landedIntensity);
      this.spawnBurst(
        this.physics.pos,
        GRAVITY_ACCENT_HEX[this.physics.gravity],
        6,
        2.5,
      );
    }
    if (events.triggeredFallPlatformIds.length > 0) {
      soundEngine.playPlatformWarn();
    }
    for (const swId of events.activatedSwitchIds) {
      const swDef = this.currentLevel.switches?.find((s) => s.id === swId);
      if (swDef) {
        this.spawnBurst(swDef.pos, 0x10b981, 16, 4.8);
      }
      soundEngine.playSwitchActivate();
      this.emitHudSnapshot(true);
    }
    for (const dId of events.openedDoorIds) {
      const dDef = this.currentLevel.doors?.find((d) => d.id === dId);
      if (dDef) {
        this.spawnBurst(dDef.pos, 0x10b981, 22, 6.0);
      }
      this.cameraShake = Math.max(this.cameraShake, 0.24);
      soundEngine.playDoorUnlock();
      this.emitHudSnapshot(true);
    }

    if (events.outOfBounds) {
      this.triggerDamageOrShieldBlock('Drifted beyond the orbital containment boundary.', true);
      return;
    }
    if (events.hitHazard) {
      this.triggerDamageOrShieldBlock('Shield integrity depleted by chamber hazard.');
      if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0 || this.coopDowned) return;
    } else if (this.coopMode && this.physics.grounded && this.physics.groundedPlatformId) {
      const gp = this.currentLevel.platforms.find((p) => p.id === this.physics.groundedPlatformId);
      if (!gp || (!gp.requiredSwitchIds?.length && gp.kind !== 'falling' && gp.kind !== 'vanish' && gp.kind !== 'timed')) {
        this.coopLastSafePos = { ...this.physics.pos };
        this.coopLastSafeGravity = this.physics.gravity;
      }
    }

    // Collect crystals (duplicate-safe within run)
    for (const c of this.currentLevel.crystals) {
      if (this.collectedCrystals.has(c.id)) continue;
      const dx = this.physics.pos.x - c.pos.x;
      const dy = this.physics.pos.y - c.pos.y;
      const dz = this.physics.pos.z - c.pos.z;
      if (dx * dx + dy * dy + dz * dz < 1.15 * 1.15) {
        this.collectedCrystals.add(c.id);
        this.score += c.value ?? 100;
        const vis = this.crystalVisuals.get(c.id);
        if (vis) vis.group.visible = false;
        this.spawnBurst(c.pos, 0x38bdf8, 18, 5.6);
        this.spawnBurst(c.pos, 0xfbbf24, 10, 4.0);
        soundEngine.playCrystal(this.collectedCrystals.size - 1);
        if (this.coopMode) {
          this.callbacks.onCoopCollect?.('crystal', c.id, c.value ?? 100);
        }
        if (this.multiplayerActive) {
          this.callbacks.onLocalSyncEvent?.({
            kind: 'crystal',
            crystalId: c.id,
            pos: { ...c.pos },
          });
        }
        this.emitHudSnapshot(true);
      }
    }

    // Collect gold coins (duplicate-safe within run)
    for (const coin of this.levelCoins) {
      if (this.collectedCoins.has(coin.id)) continue;
      const dx = this.physics.pos.x - coin.pos.x;
      const dy = this.physics.pos.y - coin.pos.y;
      const dz = this.physics.pos.z - coin.pos.z;
      if (dx * dx + dy * dy + dz * dz < 1.05 * 1.05) {
        this.collectedCoins.add(coin.id);
        const coinVal = coin.value ?? 15;
        this.sessionCoinsEarned += coinVal;
        this.score += 50;
        const vis = this.coinVisuals.get(coin.id);
        if (vis) vis.group.visible = false;
        this.spawnBurst(coin.pos, 0xfbbf24, 14, 5.0);
        soundEngine.playCoinCollect();
        if (this.coopMode) {
          this.callbacks.onCoopCollect?.('coin', coin.id, coinVal);
        }
        this.emitHudSnapshot(true);
      }
    }

    // Activate checkpoints
    for (const cp of this.currentLevel.checkpoints) {
      const vis = this.checkpointVisuals.get(cp.id);
      if (!vis || vis.activated) continue;
      const dx = this.physics.pos.x - cp.pos.x;
      const dy = this.physics.pos.y - cp.pos.y;
      const dz = this.physics.pos.z - cp.pos.z;
      if (dx * dx + dy * dy + dz * dz < 1.45 * 1.45) {
        vis.activated = true;
        vis.mat.emissive.setHex(0x10b981);
        vis.mat.emissiveIntensity = 1.8;
        this.activeSpawn = {
          x: cp.pos.x + (cp.gravity === 'left' ? 0.6 : cp.gravity === 'right' ? -0.6 : 0),
          y: cp.pos.y + (cp.gravity === 'down' ? 0.6 : cp.gravity === 'up' ? -0.6 : 0),
          z: cp.pos.z,
        };
        this.activeSpawnGravity = cp.gravity;
        if (this.coopMode) {
          this.coopLastSafePos = { ...this.activeSpawn };
          this.coopLastSafeGravity = this.activeSpawnGravity;
        }
        this.spawnBurst(cp.pos, 0x10b981, 16, 4.5);
        soundEngine.playCheckpoint();
      }
    }

    // Step Boss Battle Simulation
    if (this.currentLevel.boss && this.bossState) {
      this.stepBossBattle(dt, totalTime, isFrozen);
      if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0) return;
    }

    if (!this.currentLevel.boss || this.currentLevel.portalUnlockOnBossDefeat) {
      // Check exit portal arrival (standard sectors & campaign finale)
      const pPos = this.currentLevel.portalPos;
      const pdx = this.physics.pos.x - pPos.x;
      const pdy = this.physics.pos.y - (pPos.y + 1.2);
      const pdz = this.physics.pos.z - pPos.z;
      const inPortalSphere = pdx * pdx + pdy * pdy + pdz * pdz < 1.55 * 1.55;
      const curLock = this.computePortalLockState();

      if (this.coopMode) {
        const atUnlockedPortal = inPortalSphere && !curLock.locked && !this.coopDowned;
        this.coopWaitingAtPortal = atUnlockedPortal;
        if (atUnlockedPortal !== this.coopLastSentPortalState) {
          this.coopLastSentPortalState = atUnlockedPortal;
          this.callbacks.onCoopPortalState?.(atUnlockedPortal);
        }
        if (inPortalSphere && curLock.locked && this.portalLockedCooldown <= 0) {
          this.portalLockedCooldown = 1.1;
          soundEngine.playPlatformWarn();
          this.spawnBurst(pPos, 0xf43f5e, 14, 4.5);
          this.emitHudSnapshot(true);
        }
      } else if (inPortalSphere) {
        if (!curLock.locked) {
          this.finishVictory();
          return;
        } else if (this.portalLockedCooldown <= 0) {
          this.portalLockedCooldown = 1.1;
          soundEngine.playPlatformWarn();
          this.spawnBurst(pPos, 0xf43f5e, 14, 4.5);
          this.emitHudSnapshot(true);
        }
      }
    }

    // Update Player 3D Rig with smooth quaternion slerp
    this.playerRig.root.position.set(
      this.physics.pos.x,
      this.physics.pos.y,
      this.physics.pos.z,
    );

    const targetRoll = GRAVITY_Z_ANGLES[this.physics.gravity];
    _quatTarget.setFromAxisAngle(_zAxis, targetRoll);
    this.playerRig.root.quaternion.slerp(_quatTarget, 1 - Math.exp(-15 * dt));
    this.playerVisualRoll = targetRoll;

    // Local facing yaw + squash & stretch
    this.playerRig.bodyGroup.rotation.y = this.physics.facingYaw;
    const sq = this.physics.squash;
    const invSq = 1 / Math.sqrt(Math.max(0.5, sq));
    this.playerRig.bodyGroup.scale.set(invSq, sq, invSq);

    // 7-state procedural character animation (idle, walk, run, jump, fall, land, gravitySwitch)
    const animOut = this.characterAnimator.update(this.playerRig, this.physics, dt, totalTime);
    if (animOut.stepTriggered) {
      soundEngine.playFootstep(animOut.isRunning);
    }

    if (this.playerLightBoost > 0.02) {
      this.playerLightBoost *= Math.exp(-7.5 * dt);
    } else {
      this.playerLightBoost = 0;
    }
    this.playerLight.intensity = 2.4 + this.playerLightBoost;

    // Update Gravity Energy Effects:
    // A. Shockwave Ring
    if (this.shockwaveMesh.visible) {
      this.shockwaveLife += dt * 2.9;
      if (this.shockwaveLife >= 1) {
        this.shockwaveMesh.visible = false;
      } else {
        const s = 0.6 + this.shockwaveLife * 2.6;
        this.shockwaveMesh.scale.set(s, s, s);
        this.shockwaveMat.opacity = (1 - this.shockwaveLife) * 0.85;
        this.shockwaveMesh.quaternion.copy(this.playerRig.root.quaternion);
        this.shockwaveMesh.rotateX(Math.PI / 2);
      }
    }

    // B. Surface Projection Landing Reticle
    const surfHit = findGravitySurfaceHit(
      this.physics.pos,
      this.physics.gravity,
      this.currentLevel,
      this.elapsedTime,
      this.physics,
    );
    if (surfHit.hit) {
      const gVec = getGravityVector(this.physics.gravity);
      this.landingReticleGroup.visible = true;
      this.landingReticleGroup.position.set(
        surfHit.point.x - gVec.x * 0.03,
        surfHit.point.y - gVec.y * 0.03,
        surfHit.point.z,
      );
      this.landingReticleGroup.quaternion.copy(_quatTarget);
      const reticleScale = THREE.MathUtils.clamp(1.15 - surfHit.distance * 0.05, 0.55, 1.15);
      this.landingReticleGroup.scale.set(reticleScale, 1, reticleScale);
      this.landingReticleRingMat.opacity = this.physics.grounded ? 0.52 : 0.82;
      this.landingReticleCoreMat.opacity = this.physics.grounded ? 0.35 : 0.62;
    } else {
      this.landingReticleGroup.visible = false;
    }

    // C. Directional Gravity Flux Streamlines
    this.fluxBoost = Math.max(0, this.fluxBoost - dt * 2.2);
    const fluxSpeed = (this.physics.grounded ? 0.55 : 1.45) + this.fluxBoost * 1.8;
    const gVec = getGravityVector(this.physics.gravity);
    const isHoriz = gVec.x !== 0;
    const fluxCount = this.fluxMesh.count;
    for (let i = 0; i < fluxCount; i++) {
      const u = this.fluxData[i * 4 + 0];
      let prog = this.fluxData[i * 4 + 1] + dt * fluxSpeed * this.fluxData[i * 4 + 3];
      if (prog > 1) prog -= 1;
      this.fluxData[i * 4 + 1] = prog;
      const zOff = this.fluxData[i * 4 + 2];

      const travel = (prog - 0.5) * 6.5;
      const px = this.physics.pos.x + (isHoriz ? gVec.x * travel : u);
      const py = this.physics.pos.y + (isHoriz ? u : gVec.y * travel);
      const pz = this.physics.pos.z + zOff;

      _vec3A.set(px, py, pz);
      _quatA.setFromAxisAngle(_zAxis, isHoriz ? Math.PI / 2 : 0);
      const fade = Math.sin(prog * Math.PI);
      _scaleVec.set(1, (0.6 + this.fluxBoost * 0.9) * fade, 1);
      _mat4.compose(_vec3A, _quatA, _scaleVec);
      this.fluxMesh.setMatrixAt(i, _mat4);
    }
    this.fluxMesh.instanceMatrix.needsUpdate = true;

    // Smooth cinematic dolly-in on world transitions
    let worldDistOffset = 0;
    if (this.worldTransitionTimer > 0) {
      this.worldTransitionTimer = Math.max(0, this.worldTransitionTimer - dt);
      const frac = this.worldTransitionTimer / 0.85;
      worldDistOffset = frac * frac * 4.5;
    }

    // Update Camera with mobile-safe distance across landscape aspect ratios (16:9, 19.5:9, 20:9)
    const aspect = this.camera.aspect || 1.77;
    const isBossArena = Boolean(this.currentLevel.boss);
    const mobileDist =
      (isBossArena
        ? aspect < 1.3
          ? 23.0
          : aspect > 1.95
            ? 21.0
            : 19.8
        : aspect < 1.3
          ? 21.0
          : aspect > 1.95
            ? 19.4
            : 18.0) + worldDistOffset;
    const lookAheadX = THREE.MathUtils.clamp(this.physics.vel.x * 0.25, -2.5, 2.5);
    const lookAheadY = THREE.MathUtils.clamp(this.physics.vel.y * 0.22, -2.0, 2.0);
    const gravBiasX =
      this.cameraMode === 'world'
        ? this.physics.gravity === 'right'
          ? -1.4
          : this.physics.gravity === 'left'
            ? 1.4
            : 0
        : 0;
    const gravBiasY =
      this.cameraMode === 'world'
        ? this.physics.gravity === 'up'
          ? -1.25
          : this.isMobilePerf
            ? 0.25
            : 0.65
        : 0;

    const targetCamX = isBossArena
      ? THREE.MathUtils.lerp(this.physics.pos.x + lookAheadX * 0.5, this.bossState?.pos.x ?? 0, 0.28)
      : this.physics.pos.x + lookAheadX + gravBiasX;
    const targetCamY = isBossArena
      ? THREE.MathUtils.lerp(this.physics.pos.y + lookAheadY * 0.5, this.bossState?.pos.y ?? 1.5, 0.24)
      : this.physics.pos.y + lookAheadY + gravBiasY;

    _vec3A.set(targetCamX, targetCamY, mobileDist);
    _vec3B.set(
      isBossArena ? targetCamX * 0.85 : this.physics.pos.x + lookAheadX * 0.55 + gravBiasX * 0.5,
      isBossArena ? targetCamY * 0.85 : this.physics.pos.y + lookAheadY * 0.4 + gravBiasY * 0.35,
      0,
    );

    const camAlpha = 1 - Math.exp(-6.2 * dt);
    this.camPos.lerp(_vec3A, camAlpha);
    this.camLook.lerp(_vec3B, camAlpha);

    // Camera Shake decay (clamped for comfort on mobile screens)
    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShake > 0.005) {
      const clampedShake = Math.min(0.45, this.cameraShake);
      shakeX = (Math.random() - 0.5) * clampedShake * 0.5;
      shakeY = (Math.random() - 0.5) * clampedShake * 0.5;
      this.cameraShake *= Math.exp(-12 * dt);
    } else {
      this.cameraShake = 0;
    }

    // FOV Kick recovery (smooth & bounded to avoid motion sickness)
    if (this.fovKick > 0.05) {
      this.fovKick *= Math.exp(-7.5 * dt);
    } else {
      this.fovKick = 0;
    }
    const targetFov = 50 + Math.min(3.0, this.fovKick);
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // Natural gentle camera rotation during gravity changes
    const desiredCamRoll =
      this.cameraMode === 'roll'
        ? targetRoll
        : this.physics.gravity === 'left'
          ? -0.052
          : this.physics.gravity === 'right'
            ? 0.052
            : 0;
    let cDiff = desiredCamRoll - this.camRoll;
    while (cDiff > Math.PI) cDiff -= Math.PI * 2;
    while (cDiff < -Math.PI) cDiff += Math.PI * 2;
    this.camRoll += cDiff * (1 - Math.exp(-6.8 * dt));

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.up.set(-Math.sin(this.camRoll), Math.cos(this.camRoll), 0);
    this.camera.lookAt(this.camLook);
    this.updateKeyLightTracking(this.camLook.x, this.camLook.y);

    this.updateRemotePlayerVisuals(dt, totalTime);
    this.syncEmitTimer += dt;
    this.emitLocalSyncState(false);

    this.emitHudSnapshot(false);
  }

  private stepBossBattle(dt: number, totalTime: number, isFrozen: boolean) {
    const boss = this.currentLevel.boss;
    const st = this.bossState;
    const vis = this.bossVisual;
    if (!boss || !st || !vis) return;

    // Update Resonance Lance beams visual fade (pooled)
    for (let i = this.resonanceBeams.length - 1; i >= 0; i--) {
      const rb = this.resonanceBeams[i];
      rb.life += dt;
      if (rb.life >= rb.maxLife) {
        this.bossVfxPool.releaseLance(this.bossAttackGroup, rb.slot);
        this.resonanceBeams.splice(i, 1);
      } else {
        rb.mat.opacity = (1 - rb.life / rb.maxLife) * 0.92;
      }
    }

    // Defeat Explosion Sequence
    if (st.defeated) {
      st.defeatTimer -= dt;
      const frac = Math.max(0, st.defeatTimer / 1.35);
      vis.group.scale.set(frac, frac, frac);
      vis.group.rotation.z += dt * 7;
      if (Math.random() < dt * 18) {
        this.spawnBurst(st.pos, Math.random() > 0.5 ? 0xfbbf24 : 0xf43f5e, 6, 7.5);
      }
      if (st.defeatTimer <= 0) {
        vis.group.visible = false;
        if (this.currentLevel.portalUnlockOnBossDefeat) {
          this.spawnBurst(this.currentLevel.portalPos, 0x10b981, 44, 9.5);
          this.emitHudSnapshot(true);
        } else {
          this.finishVictory();
        }
      }
      return;
    }

    if (st.exposedTimer > 0) {
      st.exposedTimer = Math.max(0, st.exposedTimer - dt);
    }
    if (st.dashStrikeCooldown > 0) {
      st.dashStrikeCooldown = Math.max(0, st.dashStrikeCooldown - dt);
    }

    // Resonance Nodes: cool down & fire lance when stepped on (also opens Core Exposed window)
    for (const node of boss.nodes) {
      const nv = this.nodeVisuals.get(node.id);
      if (!nv) continue;
      if (nv.cooldown > 0) {
        nv.cooldown = Math.max(0, nv.cooldown - dt);
        if (nv.cooldown === 0) {
          nv.mat.color.setHex(0x10b981);
          nv.mat.emissive.setHex(0x10b981);
          nv.mat.emissiveIntensity = 1.9;
          nv.orb.visible = true;
        }
      }
      nv.ring.rotation.z = totalTime * (nv.cooldown > 0 ? 0.6 : 2.6);
      nv.orb.rotation.y = totalTime * 2.4;

      if (nv.cooldown <= 0) {
        const dx = this.physics.pos.x - node.pos.x;
        const dy = this.physics.pos.y - node.pos.y;
        const dz = this.physics.pos.z - node.pos.z;
        if (dx * dx + dy * dy + dz * dz < 1.35 * 1.35) {
          nv.cooldown = 5.2;
          nv.mat.color.setHex(0x475569);
          nv.mat.emissive.setHex(0x1e293b);
          nv.mat.emissiveIntensity = 0.5;
          nv.orb.visible = false;
          this.spawnResonanceBeam(node.pos, st.pos);
          this.spawnBurst(node.pos, 0x10b981, 18, 5.8);
          st.exposedTimer = Math.max(st.exposedTimer, 3.4);
          soundEngine.playBossAttack('exposed', boss.number);
          this.damageBoss(node.damage);
          if (st.defeated) return;
        }
      }
    }

    // Boss Hurt Flash, Exposed Core & Phase Visual Animation
    if (st.hurtFlash > 0) {
      st.hurtFlash = Math.max(0, st.hurtFlash - dt);
      vis.coreMat.emissive.setHex(0xffffff);
      vis.coreMat.emissiveIntensity = 3.6;
      vis.ringA.scale.setScalar(1.0);
    } else if (st.exposedTimer > 0) {
      vis.coreMat.emissive.setHex(0xfef08a);
      vis.coreMat.emissiveIntensity = 3.1 + Math.sin(totalTime * 18) * 0.85;
      vis.ringA.scale.setScalar(1.18 + Math.sin(totalTime * 12) * 0.08);
    } else {
      vis.coreMat.emissive.setHex(boss.accentHex);
      vis.coreMat.emissiveIntensity = isFrozen ? 0.9 : st.phase === 3 ? 3.1 : st.phase === 2 ? 2.75 : 2.2;
      vis.ringA.scale.setScalar(1.0);
    }

    if (!isFrozen) {
      const speedMul = st.phase === 3 ? 1.48 : st.phase === 2 ? 1.28 : 1.0;
      const bt = this.bossSimTime * speedMul;

      const prevX = st.pos.x;
      // Unique Movement Kinematics per Boss (10 World Bosses + 3 Campaign Bosses)
      if (boss.id === 'boss-valkyrie') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.85) * 6.8;
        st.pos.y = boss.homePos.y + 0.4 + Math.sin(bt * 1.7) * 1.65;
      } else if (boss.id === 'boss-hydra') {
        const anchors = [
          { x: boss.homePos.x - 6.4, y: boss.homePos.y + 1.0 },
          { x: boss.homePos.x + 6.4, y: boss.homePos.y + 1.0 },
          { x: boss.homePos.x, y: boss.homePos.y + 2.0 },
          { x: boss.homePos.x, y: boss.homePos.y - 2.4 },
        ];
        const idx = Math.floor(bt / 3.2) % anchors.length;
        const target = anchors[idx];
        st.pos.x += (target.x - st.pos.x) * (1 - Math.exp(-3.8 * dt));
        st.pos.y += (target.y - st.pos.y) * (1 - Math.exp(-3.8 * dt));
      } else if (boss.id === 'boss-temple-titan') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.52) * 5.8;
        st.pos.y = boss.homePos.y + Math.abs(Math.sin(bt * 1.05)) * 1.6 - 0.5;
      } else if (boss.id === 'boss-frost-leviathan') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.72) * 7.2;
        st.pos.y = boss.homePos.y + Math.sin(bt * 2.1) * 1.55;
      } else if (boss.id === 'boss-magma-colossus') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.62) * 6.2;
        st.pos.y = boss.homePos.y + Math.cos(bt * 1.24) * 1.85;
      } else if (boss.id === 'boss-orbital-dreadnought') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.76) * 7.4;
        st.pos.y = boss.homePos.y + 0.55 + Math.cos(bt * 0.95) * 1.2;
      } else if (boss.id === 'boss-xeno-queen') {
        st.pos.x = boss.homePos.x + Math.cos(bt * 0.88) * 6.8;
        st.pos.y = boss.homePos.y + Math.sin(bt * 1.76) * 1.9;
      } else if (boss.id === 'boss-cyber-architect') {
        const anchors = [
          { x: boss.homePos.x - 6.8, y: boss.homePos.y + 1.8 },
          { x: boss.homePos.x + 6.8, y: boss.homePos.y + 1.8 },
          { x: boss.homePos.x + 6.8, y: boss.homePos.y - 1.5 },
          { x: boss.homePos.x - 6.8, y: boss.homePos.y - 1.5 },
        ];
        const idx = Math.floor(bt / 2.6) % anchors.length;
        const target = anchors[idx];
        st.pos.x += (target.x - st.pos.x) * (1 - Math.exp(-5.0 * dt));
        st.pos.y += (target.y - st.pos.y) * (1 - Math.exp(-5.0 * dt));
      } else if (boss.id === 'boss-celestial-omega' || boss.id === 'boss-aetherion') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.74) * 7.4;
        st.pos.y = boss.homePos.y + Math.sin(bt * 1.48) * 2.2;
      } else if (boss.id === 'boss-omega-core') {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.68) * 6.2;
        st.pos.y = boss.homePos.y + Math.sin(bt * 1.36) * 2.1;
      } else if (boss.id === 'boss-void-warden') {
        st.pos.x = boss.homePos.x + Math.cos(bt * 0.78) * 6.4;
        st.pos.y = boss.homePos.y + Math.sin(bt * 1.15) * 2.2;
      } else {
        st.pos.x = boss.homePos.x + Math.sin(bt * 0.72) * 5.6;
        st.pos.y = boss.homePos.y - 0.1 + Math.cos(bt * 1.25) * 2.15;
      }

      const velX = (st.pos.x - prevX) / Math.max(0.001, dt);
      const bankTilt = THREE.MathUtils.clamp(-velX * 0.022, -0.18, 0.18);
      const telegraphPulse =
        st.attackStage === 'telegraph' ? Math.sin(totalTime * 22) * 0.04 : 0;
      const hurtRecoil = st.hurtFlash > 0 ? 0.94 : 1.0;
      const breathe = (1 + Math.sin(bt * 2.8) * 0.024 + telegraphPulse) * hurtRecoil;

      vis.group.position.set(st.pos.x, st.pos.y, st.pos.z);
      vis.group.scale.set(breathe, breathe, breathe);
      vis.group.rotation.z += (bankTilt - vis.group.rotation.z) * (1 - Math.exp(-9 * dt));
      vis.group.rotation.x =
        st.attackStage === 'telegraph'
          ? 0.12 + Math.sin(totalTime * 14) * 0.05
          : Math.sin(bt * 1.4) * 0.05;

      vis.ringA.rotation.z = this.bossSimTime * 1.8 * speedMul;
      vis.ringA.rotation.x = Math.PI * 0.22 + Math.sin(this.bossSimTime * 0.9) * 0.14;
      vis.ringB.rotation.z = -this.bossSimTime * 2.4 * speedMul;
      vis.coreMesh.rotation.y = this.bossSimTime * 2.0;
      vis.coreMesh.scale.setScalar(
        st.attackStage === 'telegraph' ? 1.18 + Math.sin(totalTime * 26) * 0.08 : 1.0,
      );
      vis.satellites.forEach((sat, idx) => {
        if (boss.id === 'boss-valkyrie') {
          sat.rotation.x = Math.sin(this.bossSimTime * 2.2 + idx * Math.PI) * 0.14;
          sat.rotation.z = Math.cos(this.bossSimTime * 1.8 + idx * Math.PI) * 0.05;
        } else {
          const ang =
            (idx / Math.max(1, vis.satellites.length)) * Math.PI * 2 +
            this.bossSimTime * (st.attackStage === 'telegraph' ? 2.1 : 1.35);
          const orbitScale = st.attackStage === 'telegraph' ? 1.1 : 1.0;
          sat.position.set(
            Math.cos(ang) * 2.25 * orbitScale,
            Math.sin(ang) * 1.6 * orbitScale,
            0.15 + Math.sin(this.bossSimTime * 2.4 + idx) * 0.18,
          );
          sat.rotation.z = ang * 0.25;
        }
      });

      // Attack State Machine
      st.stageTimer -= dt;
      if (st.stageTimer <= 0) {
        if (st.attackStage === 'cooldown') {
          st.attackStage = 'telegraph';
          st.telegraphAim = { ...this.physics.pos };
          this.prepareBossTelegraph(boss.id, st);
          soundEngine.playBossWarning();
          this.emitHudSnapshot(true);
        } else if (st.attackStage === 'telegraph') {
          st.attackStage = 'active';
          this.executeBossAttack(boss.id, st);
          st.attackIndex += 1;
          this.emitHudSnapshot(true);
        } else {
          st.attackStage = 'cooldown';
          if (st.attackIndex % 2 === 0) {
            st.exposedTimer = Math.max(st.exposedTimer, boss.maxPhases >= 3 ? 3.2 : 3.5);
            st.warningLabel = 'ATTACK OPENING · STRIKE EXPOSED CORE!';
            st.stageTimer = st.phase === 3 ? 2.1 : st.phase === 2 ? 2.25 : 2.45;
            soundEngine.playBossAttack('exposed', boss.number);
          } else {
            st.warningLabel = null;
            st.stageTimer = st.phase === 3 ? 1.25 : st.phase === 2 ? 1.5 : 1.95;
          }
          this.emitHudSnapshot(true);
        }
      }
    }

    // Update Projectiles (enemy projectiles freeze when Time Freeze active, reflected projectiles keep flying!)
    for (let i = this.bossProjectiles.length - 1; i >= 0; i--) {
      const p = this.bossProjectiles[i];
      if (!isFrozen || p.reflected) {
        p.life -= dt;
        if (p.homing && !p.reflected) {
          const tx = this.physics.pos.x - p.pos.x;
          const ty = this.physics.pos.y - p.pos.y;
          const len = Math.max(0.1, Math.hypot(tx, ty));
          p.vel.x += (tx / len) * 6.5 * dt;
          p.vel.y += (ty / len) * 6.5 * dt;
          const spd = p.vel.length();
          if (spd > 9.5) p.vel.multiplyScalar(9.5 / spd);
        }
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.z += dt * 7;
        p.mesh.rotation.x += dt * 4;
      }

      let remove =
        p.life <= 0 ||
        Math.abs(p.pos.x - boss.homePos.x) > 19.5 ||
        Math.abs(p.pos.y - boss.homePos.y) > 16.0;

      if (!remove && p.reflected) {
        const dx = p.pos.x - st.pos.x;
        const dy = p.pos.y - st.pos.y;
        if (dx * dx + dy * dy < 1.95 * 1.95) {
          remove = true;
          const orbDmg = st.exposedTimer > 0 ? 70 : 40;
          this.damageBoss(orbDmg);
          if (st.defeated) return;
        }
      } else if (!remove && !p.reflected) {
        const dx = p.pos.x - this.physics.pos.x;
        const dy = p.pos.y - this.physics.pos.y;
        if (Math.abs(this.physics.pos.z) < 2.2 && dx * dx + dy * dy < (p.radius + 0.42) * (p.radius + 0.42)) {
          remove = true;
          this.triggerDamageOrShieldBlock(`Struck by ${boss.name} plasma barrage.`);
          if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0) return;
        }
      }

      if (remove) {
        this.bossVfxPool.releaseProjectile(this.bossAttackGroup, p.slot);
        this.bossProjectiles.splice(i, 1);
      }
    }

    // Update Ground / Ceiling Shockwaves
    for (let i = this.bossShockwaves.length - 1; i >= 0; i--) {
      const sw = this.bossShockwaves[i];
      if (!isFrozen) {
        sw.life -= dt;
        sw.pos.addScaledVector(sw.vel, dt);
        sw.group.position.copy(sw.pos);
        sw.mat.opacity = THREE.MathUtils.clamp((sw.life / sw.maxLife) * 1.1, 0.25, 0.88);
      }
      let remove = sw.life <= 0 || Math.abs(sw.pos.x - boss.homePos.x) > 18.5;
      if (!remove && Math.abs(this.physics.pos.z) < 2.2) {
        if (
          Math.abs(this.physics.pos.x - sw.pos.x) < sw.halfWidth + 0.36 &&
          Math.abs(this.physics.pos.y - sw.pos.y) < sw.halfHeight + 0.42
        ) {
          remove = true;
          this.spawnBurst(sw.pos, 0xfbbf24, 16, 5.2);
          this.triggerDamageOrShieldBlock(`Struck by ${boss.name} seismic shockwave.`);
          if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0) return;
        }
      }
      if (remove) {
        this.bossVfxPool.releaseShockwave(this.bossAttackGroup, sw.slot);
        this.bossShockwaves.splice(i, 1);
      }
    }

    // Update Summoned Hunter Drones (Boss Minions)
    for (let i = this.bossMinions.length - 1; i >= 0; i--) {
      const m = this.bossMinions[i];
      if (!isFrozen) {
        m.life -= dt;
        m.shootTimer -= dt;
        const tx = this.physics.pos.x - m.pos.x;
        const ty = this.physics.pos.y - m.pos.y;
        const dist = Math.max(0.1, Math.hypot(tx, ty));
        const desiredSpeed = dist > 4.2 ? 3.3 : 1.1;
        m.vel.x = THREE.MathUtils.lerp(m.vel.x, (tx / dist) * desiredSpeed, 1 - Math.exp(-3.2 * dt));
        m.vel.y = THREE.MathUtils.lerp(m.vel.y, (ty / dist) * desiredSpeed, 1 - Math.exp(-3.2 * dt));
        m.pos.addScaledVector(m.vel, dt);
        m.group.position.copy(m.pos);
        m.group.rotation.z = THREE.MathUtils.clamp(-m.vel.x * 0.085, -0.32, 0.32);
        m.group.rotation.x = THREE.MathUtils.clamp(m.vel.y * 0.05, -0.22, 0.22);
        m.ringMesh.rotation.z += dt * 4.5;
        m.coreMat.emissiveIntensity = 1.6 + Math.sin(totalTime * 12 + i) * 0.5;
        if (m.shootTimer <= 0 && dist < 16) {
          m.shootTimer = 2.65;
          this.spawnBossProjectile(
            { x: m.pos.x, y: m.pos.y, z: 0 },
            (tx / dist) * 7.8,
            (ty / dist) * 7.8,
            m.colorHex,
          );
        }
      }
      let remove = m.life <= 0;
      if (!remove && Math.abs(this.physics.pos.z) < 2.2) {
        const dx = m.pos.x - this.physics.pos.x;
        const dy = m.pos.y - this.physics.pos.y;
        if (dx * dx + dy * dy < (m.radius + 0.42) * (m.radius + 0.42)) {
          remove = true;
          this.spawnBurst(m.pos, m.colorHex, 16, 5.5);
          this.triggerDamageOrShieldBlock(`Ambushed by ${boss.name} hunter drone.`);
          if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0) return;
        }
      }
      if (remove) {
        this.bossAttackGroup.remove(m.group);
        this.disposeMeshHierarchy(m.group);
        this.bossMinions.splice(i, 1);
      }
    }

    // Update Stasis Mines
    for (let i = this.bossMines.length - 1; i >= 0; i--) {
      const m = this.bossMines[i];
      if (!isFrozen) {
        m.life -= dt;
        m.armTimer = Math.max(0, m.armTimer - dt);
        m.group.rotation.z += dt * 2.2;
        m.ringMat.emissiveIntensity = m.armTimer > 0 ? 0.7 : 2.2 + Math.sin(totalTime * 16) * 0.8;
      }
      let remove = m.life <= 0;
      if (!remove && m.armTimer <= 0) {
        const dx = m.pos.x - this.physics.pos.x;
        const dy = m.pos.y - this.physics.pos.y;
        if (Math.abs(this.physics.pos.z) < 2.2 && dx * dx + dy * dy < (m.radius + 0.42) * (m.radius + 0.42)) {
          remove = true;
          this.spawnBurst(m.pos, 0xa78bfa, 16, 5.5);
          this.triggerDamageOrShieldBlock('Detonated temporal proximity mine.');
          if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0) return;
        }
      }
      if (remove) {
        this.bossVfxPool.releaseMine(this.bossAttackGroup, m.slot);
        this.bossMines.splice(i, 1);
      }
    }

    // Update Telegraph Warning Zones & Active Beams
    for (let i = this.bossBeams.length - 1; i >= 0; i--) {
      const b = this.bossBeams[i];
      if (!isFrozen) {
        b.life += dt;
        if (b.kind === 'cross' && !b.isTelegraph && b.rotSpeed && b.center && b.beamLen) {
          b.angle = (b.angle ?? 0) + b.rotSpeed * dt;
          b.mesh.rotation.z = b.angle;
          const half = b.beamLen * 0.5;
          b.x1 = b.center.x - Math.cos(b.angle) * half;
          b.y1 = b.center.y - Math.sin(b.angle) * half;
          b.x2 = b.center.x + Math.cos(b.angle) * half;
          b.y2 = b.center.y + Math.sin(b.angle) * half;
        }
      }

      if (b.isTelegraph) {
        b.mat.opacity = 0.2 + 0.28 * Math.abs(Math.sin(totalTime * 18));
      } else {
        b.mat.opacity = 0.72 + 0.22 * Math.sin(totalTime * 28);
        if (Math.abs(this.physics.pos.z) < 2.2) {
          const vx = b.x2 - b.x1;
          const vy = b.y2 - b.y1;
          const lenSq = Math.max(0.001, vx * vx + vy * vy);
          const proj = THREE.MathUtils.clamp(
            ((this.physics.pos.x - b.x1) * vx + (this.physics.pos.y - b.y1) * vy) / lenSq,
            0,
            1,
          );
          const cx = b.x1 + vx * proj;
          const cy = b.y1 + vy * proj;
          const dist = Math.hypot(this.physics.pos.x - cx, this.physics.pos.y - cy);
          if (dist < b.halfWidth + 0.34) {
            this.triggerDamageOrShieldBlock(`Vaporized by ${boss.name} energy beam.`);
            if ((this.phase as GamePhase) !== 'playing' || this.respawnTimer > 0) return;
          }
        }
      }

      if (b.life >= b.maxLife) {
        this.bossVfxPool.releaseBeam(this.bossAttackGroup, b.slot);
        this.bossBeams.splice(i, 1);
      }
    }
  }

  private pickDisruptionDir(attackIndex: number): GravityDir {
    const dirs: GravityDir[] = (['down', 'up', 'left', 'right'] as GravityDir[]).filter(
      (d) => d !== this.physics.gravity,
    );
    return dirs[attackIndex % dirs.length];
  }

  private prepareBossTelegraph(bossId: string, st: BossRuntimeState) {
    const hx = this.currentLevel.boss?.homePos.x ?? 0;
    const hy = this.currentLevel.boss?.homePos.y ?? 1.8;

    if (bossId === 'boss-valkyrie') {
      const cycle = st.attackIndex % 3;
      if (cycle === 0) {
        st.pendingAttack = 'volley';
        st.warningLabel = 'INCOMING PLASMA VOLLEY';
        st.stageTimer = 0.88;
        const dx = st.telegraphAim.x - st.pos.x;
        const dy = st.telegraphAim.y - st.pos.y;
        const len = Math.max(0.1, Math.hypot(dx, dy));
        this.spawnBossBeamZone(st.pos.x, st.pos.y, st.pos.x + (dx / len) * 18, st.pos.y + (dy / len) * 18, 0.35, true, 0.88, 0xfbbf24);
      } else if (cycle === 1) {
        st.pendingAttack = 'sweep';
        st.warningLabel = 'THERMAL SWEEP BEAM';
        st.stageTimer = 1.0;
        st.sweepBaseY = this.physics.pos.y > 1.5 ? 4.2 : -3.4;
        this.spawnBossBeamZone(hx - 12.5, st.sweepBaseY, hx + 12.5, st.sweepBaseY, 0.42, true, 1.0, 0xf43f5e);
      } else {
        st.pendingAttack = 'shockwave';
        st.warningLabel = 'SKYSHOCK FLOOR WAVE · JUMP OR SHIFT!';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.8, hx + 13, hy - 6.8, 0.45, true, 0.95, 0x38bdf8);
      }
    } else if (bossId === 'boss-hydra') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `GRAVITY DISRUPTION → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.15;
      } else if (cycle === 1) {
        st.pendingAttack = 'barrage';
        st.warningLabel = 'NEON RING BARRAGE · BLAST TO REFLECT';
        st.stageTimer = 0.88;
      } else if (cycle === 2) {
        st.pendingAttack = 'mines';
        st.warningLabel = 'TEMPORAL STASIS MINES';
        st.stageTimer = 0.85;
      } else {
        st.pendingAttack = 'summon';
        st.warningLabel = 'SUMMONING CYBER DRONES · BLAST/DASH';
        st.stageTimer = 0.9;
      }
    } else if (bossId === 'boss-temple-titan') {
      const cycle = st.attackIndex % 3;
      if (cycle === 0) {
        st.pendingAttack = 'dual-shockwave';
        st.warningLabel = 'SOLARIUM EARTHQUAKE WAVES';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.9, hx + 13, hy - 6.9, 0.5, true, 0.95, 0xf59e0b);
      } else if (cycle === 1) {
        st.pendingAttack = 'meteor-slam';
        st.warningLabel = 'SOLAR PILLAR COLUMNS';
        st.stageTimer = 1.05;
        const px = THREE.MathUtils.clamp(st.telegraphAim.x, hx - 9.5, hx + 9.5);
        for (const ox of [px, px - 5.4, px + 5.4]) {
          const cx = THREE.MathUtils.clamp(ox, hx - 12, hx + 12);
          this.spawnBossBeamZone(cx, hy - 9.0, cx, hy + 8.5, 0.65, true, 1.05, 0xf59e0b, 'column');
        }
      } else {
        st.pendingAttack = 'volley';
        st.warningLabel = 'SUNFIRE FAN VOLLEY';
        st.stageTimer = 0.85;
      }
    } else if (bossId === 'boss-frost-leviathan') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'barrage';
        st.warningLabel = 'CRYO PRISM BARRAGE';
        st.stageTimer = 0.85;
      } else if (cycle === 1) {
        st.pendingAttack = 'sweep';
        st.warningLabel = 'GLACIAL AURORA BEAM';
        st.stageTimer = 1.0;
        st.sweepBaseY = this.physics.pos.y > hy ? hy + 2.4 : hy - 4.0;
        this.spawnBossBeamZone(hx - 13, st.sweepBaseY, hx + 13, st.sweepBaseY, 0.44, true, 1.0, 0x38bdf8);
      } else if (cycle === 2) {
        st.pendingAttack = 'shockwave';
        st.warningLabel = 'CRYO FLOOR SURGE';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.8, hx + 13, hy - 6.8, 0.46, true, 0.95, 0x67e8f9);
      } else {
        st.pendingAttack = 'summon';
        st.warningLabel = 'FROST SEEKER DRONES DEPLOYING';
        st.stageTimer = 0.85;
      }
    } else if (bossId === 'boss-magma-colossus') {
      const cycle = st.attackIndex % 3;
      if (cycle === 0) {
        st.pendingAttack = 'meteor-slam';
        st.warningLabel = 'CALDERA MAGMA ERUPTION';
        st.stageTimer = 1.0;
        const px = THREE.MathUtils.clamp(st.telegraphAim.x, hx - 9.5, hx + 9.5);
        for (const ox of [px, px - 5.2, px + 5.2]) {
          const cx = THREE.MathUtils.clamp(ox, hx - 12, hx + 12);
          this.spawnBossBeamZone(cx, hy - 9.0, cx, hy + 8.5, 0.68, true, 1.0, 0xf97316, 'column');
        }
      } else if (cycle === 1) {
        st.pendingAttack = 'dual-shockwave';
        st.warningLabel = 'DUAL PYROCLAST SHOCKWAVES';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.8, hx + 13, hy - 6.8, 0.48, true, 0.95, 0xf97316);
        this.spawnBossBeamZone(hx - 13, hy + 7.2, hx + 13, hy + 7.2, 0.48, true, 0.95, 0xfacc15);
      } else {
        st.pendingAttack = 'homing-void';
        st.warningLabel = 'MOLTEN METEOR ORBS · USE BLAST';
        st.stageTimer = 0.9;
      }
    } else if (bossId === 'boss-orbital-dreadnought') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'cross-laser';
        st.warningLabel = 'AEGIS ORBITAL CROSS-LASER';
        st.stageTimer = 1.1;
        this.spawnBossBeamZone(st.pos.x - 13, st.pos.y, st.pos.x + 13, st.pos.y, 0.36, true, 1.1, 0x38bdf8);
        this.spawnBossBeamZone(st.pos.x, st.pos.y - 10, st.pos.x, st.pos.y + 10, 0.36, true, 1.1, 0xf97316);
      } else if (cycle === 1) {
        st.pendingAttack = 'summon';
        st.warningLabel = 'DEPLOYING SENTRY DRONES';
        st.stageTimer = 0.85;
      } else if (cycle === 2) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `ARTIFICIAL GRAVITY LOCK → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.15;
      } else {
        st.pendingAttack = 'barrage';
        st.warningLabel = 'ORBITAL RAILGUN VOLLEY';
        st.stageTimer = 0.88;
      }
    } else if (bossId === 'boss-xeno-queen') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'summon';
        st.warningLabel = 'BROOD HIVE SWARMERS INCOMING';
        st.stageTimer = 0.85;
      } else if (cycle === 1) {
        st.pendingAttack = 'mines';
        st.warningLabel = 'ACIDIC SPORE MINES';
        st.stageTimer = 0.85;
      } else if (cycle === 2) {
        st.pendingAttack = 'homing-void';
        st.warningLabel = 'XENO BIO-PLASMA SEEKERS';
        st.stageTimer = 0.9;
      } else {
        st.pendingAttack = 'shockwave';
        st.warningLabel = 'VENOM ACID WAVE';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.8, hx + 13, hy - 6.8, 0.45, true, 0.95, 0x84cc16);
      }
    } else if (bossId === 'boss-cyber-architect') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'cross-laser';
        st.warningLabel = 'CYBER FIREWALL GRID';
        st.stageTimer = 1.05;
        this.spawnBossBeamZone(st.pos.x - 13, st.pos.y, st.pos.x + 13, st.pos.y, 0.36, true, 1.05, 0x22d3ee);
        this.spawnBossBeamZone(st.pos.x, st.pos.y - 10, st.pos.x, st.pos.y + 10, 0.36, true, 1.05, 0xd946ef);
      } else if (cycle === 1) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `SYSTEM POLARITY OVERRIDE → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.1;
      } else if (cycle === 2) {
        st.pendingAttack = 'summon';
        st.warningLabel = 'COMPILING HUNTER DRONES';
        st.stageTimer = 0.85;
      } else {
        st.pendingAttack = 'dual-shockwave';
        st.warningLabel = 'DIGITAL SURGE WAVE';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.8, hx + 13, hy - 6.8, 0.45, true, 0.95, 0x22d3ee);
      }
    } else if (bossId === 'boss-celestial-omega') {
      const cycle = st.attackIndex % (st.phase === 3 ? 5 : 4);
      if (cycle === 0) {
        st.pendingAttack = 'cross-laser';
        st.warningLabel =
          st.phase === 3 ? 'OMEGA APOCALYPSE STAR-CROSS' : 'CELESTIAL STAR-CROSS BEAM';
        st.stageTimer = 1.05;
        this.spawnBossBeamZone(st.pos.x - 14, st.pos.y, st.pos.x + 14, st.pos.y, 0.38, true, 1.05, 0xfbbf24);
        this.spawnBossBeamZone(st.pos.x, st.pos.y - 11, st.pos.x, st.pos.y + 11, 0.38, true, 1.05, 0x38bdf8);
      } else if (cycle === 1) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `COSMIC GRAVITY COLLAPSE → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.1;
      } else if (cycle === 2) {
        st.pendingAttack = 'meteor-slam';
        st.warningLabel = 'SUPERNOVA PILLAR SLAM';
        st.stageTimer = 0.95;
        const px = THREE.MathUtils.clamp(st.telegraphAim.x, hx - 10, hx + 10);
        for (const ox of [px, px - 5.2, px + 5.2]) {
          const cx = THREE.MathUtils.clamp(ox, hx - 12, hx + 12);
          this.spawnBossBeamZone(cx, hy - 9.5, cx, hy + 8.5, 0.65, true, 0.95, 0xf43f5e, 'column');
        }
      } else if (cycle === 3) {
        st.pendingAttack = st.phase >= 2 ? 'summon' : 'homing-void';
        st.warningLabel =
          st.phase >= 2
            ? 'ASTRAL GUARDIANS SUMMONING · BLAST/DASH'
            : 'INFINITY SEEKER ORBS · BLAST TO REFLECT';
        st.stageTimer = 0.88;
      } else {
        st.pendingAttack = 'dual-shockwave';
        st.warningLabel = 'COSMIC TWIN SHOCKWAVES · FREEZE OR SHIFT!';
        st.stageTimer = 0.95;
        this.spawnBossBeamZone(hx - 13, hy - 6.8, hx + 13, hy - 6.8, 0.48, true, 0.95, 0xfbbf24);
        this.spawnBossBeamZone(hx - 13, hy + 7.2, hx + 13, hy + 7.2, 0.48, true, 0.95, 0x38bdf8);
      }
    } else if (bossId === 'boss-omega-core') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'cross-laser';
        st.warningLabel = 'OMEGA CROSS-BEAM';
        st.stageTimer = 1.15;
        this.spawnBossBeamZone(st.pos.x - 13, st.pos.y, st.pos.x + 13, st.pos.y, 0.36, true, 1.15, 0xfbbf24);
        this.spawnBossBeamZone(st.pos.x, st.pos.y - 11, st.pos.x, st.pos.y + 11, 0.36, true, 1.15, 0xfbbf24);
      } else if (cycle === 1) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `POLARITY SURGE → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.25;
      } else if (cycle === 2) {
        st.pendingAttack = 'sweep';
        st.warningLabel = 'EVENT HORIZON SWEEP';
        st.stageTimer = 1.05;
        st.sweepBaseY = this.physics.pos.y > hy ? hy + 2.2 : hy - 4.2;
        this.spawnBossBeamZone(hx - 13, st.sweepBaseY, hx + 13, st.sweepBaseY, 0.42, true, 1.05, 0xf43f5e);
      } else {
        st.pendingAttack = 'homing-void';
        st.warningLabel = 'APEX SEEKER ORBS · USE BLAST';
        st.stageTimer = 0.95;
      }
    } else if (bossId === 'boss-void-warden') {
      const cycle = st.attackIndex % 3;
      if (cycle === 0) {
        st.pendingAttack = 'barrage';
        st.warningLabel = 'VOID FAN BARRAGE';
        st.stageTimer = 0.85;
      } else if (cycle === 1) {
        st.pendingAttack = 'mines';
        st.warningLabel = 'DARK STASIS MINES';
        st.stageTimer = 0.85;
      } else {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `VOID POLARITY FLIP → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.2;
      }
    } else if (bossId === 'boss-aetherion') {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'cross-laser';
        st.warningLabel = 'AETHERION STAR-CROSS BEAM';
        st.stageTimer = 1.1;
        this.spawnBossBeamZone(st.pos.x - 14, st.pos.y, st.pos.x + 14, st.pos.y, 0.36, true, 1.1, 0xfbbf24);
        this.spawnBossBeamZone(st.pos.x, st.pos.y - 11, st.pos.x, st.pos.y + 11, 0.36, true, 1.1, 0x22d3ee);
      } else if (cycle === 1) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `CELESTIAL POLARITY SHIFT → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.2;
      } else if (cycle === 2) {
        st.pendingAttack = 'meteor-slam';
        st.warningLabel = 'SUPERNOVA PILLAR SLAM';
        st.stageTimer = 1.0;
        const px = THREE.MathUtils.clamp(st.telegraphAim.x, hx - 10, hx + 10);
        for (const ox of [px, px - 5.2, px + 5.2]) {
          const cx = THREE.MathUtils.clamp(ox, hx - 12, hx + 12);
          this.spawnBossBeamZone(cx, hy - 10, cx, hy + 7.5, 0.65, true, 1.0, 0xf43f5e, 'column');
        }
      } else {
        st.pendingAttack = 'homing-void';
        st.warningLabel = 'INFINITY SEEKER ORBS · USE BLAST';
        st.stageTimer = 0.9;
      }
    } else {
      const cycle = st.attackIndex % 4;
      if (cycle === 0) {
        st.pendingAttack = 'cross-laser';
        st.warningLabel = 'SINGULARITY CROSS-LASER';
        st.stageTimer = 1.1;
        this.spawnBossBeamZone(st.pos.x - 13, st.pos.y, st.pos.x + 13, st.pos.y, 0.36, true, 1.1, 0xfbbf24);
        this.spawnBossBeamZone(st.pos.x, st.pos.y - 11, st.pos.x, st.pos.y + 11, 0.36, true, 1.1, 0xfbbf24);
      } else if (cycle === 1) {
        st.pendingAttack = 'gravity-pulse';
        st.telegraphDir = this.pickDisruptionDir(st.attackIndex);
        st.warningLabel = `EVENT HORIZON SHIFT → ${st.telegraphDir.toUpperCase()}`;
        st.stageTimer = 1.15;
      } else if (cycle === 2) {
        st.pendingAttack = 'meteor-slam';
        st.warningLabel = 'METEOR GRAVITY SLAM';
        st.stageTimer = 1.0;
        const px = THREE.MathUtils.clamp(st.telegraphAim.x, hx - 9.5, hx + 9.5);
        for (const ox of [px, px - 5.5, px + 5.5]) {
          const cx = THREE.MathUtils.clamp(ox, hx - 11.5, hx + 11.5);
          this.spawnBossBeamZone(cx, hy - 8.5, cx, hy + 8.5, 0.68, true, 1.0, 0xf43f5e, 'column');
        }
      } else {
        st.pendingAttack = 'homing-void';
        st.warningLabel = 'HOMING VOID ORBS · USE BLAST';
        st.stageTimer = 0.9;
      }
    }
  }

  private executeBossAttack(bossId: string, st: BossRuntimeState) {
    const boss = this.currentLevel.boss;
    const bossNum = boss?.number ?? 1;
    const accent = boss?.accentHex ?? 0xf43f5e;
    const secondary = boss?.secondaryHex ?? 0x22d3ee;
    const hx = boss?.homePos.x ?? 0;
    const hy = boss?.homePos.y ?? 1.8;

    if (st.pendingAttack === 'volley') {
      soundEngine.playBossAttack('projectile', bossNum);
      const dx = st.telegraphAim.x - st.pos.x;
      const dy = st.telegraphAim.y - st.pos.y;
      const baseAngle = Math.atan2(dy, dx);
      const speed = st.phase >= 2 ? 12.2 : 10.0;
      const spread = st.phase >= 2 ? [-0.3, -0.1, 0.1, 0.3] : [-0.24, 0, 0.24];
      for (const a of spread) {
        this.spawnBossProjectile(
          st.pos,
          Math.cos(baseAngle + a) * speed,
          Math.sin(baseAngle + a) * speed,
          accent,
        );
      }
      st.stageTimer = 0.85;
    } else if (st.pendingAttack === 'barrage') {
      soundEngine.playBossAttack('projectile', bossNum);
      const dx = this.physics.pos.x - st.pos.x;
      const dy = this.physics.pos.y - st.pos.y;
      const base = Math.atan2(dy, dx);
      const count = st.phase >= 2 ? 6 : 5;
      const spd = st.phase >= 2 ? 11.2 : 9.4;
      for (let i = 0; i < count; i++) {
        const ang = base + (i - (count - 1) * 0.5) * 0.25;
        this.spawnBossProjectile(st.pos, Math.cos(ang) * spd, Math.sin(ang) * spd, accent);
      }
      st.stageTimer = 0.95;
    } else if (st.pendingAttack === 'sweep') {
      soundEngine.playBossAttack('beam', bossNum);
      this.spawnBossBeamZone(hx - 13, st.sweepBaseY, hx + 13, st.sweepBaseY, 0.44, false, 1.15, accent);
      st.stageTimer = 1.15;
    } else if (st.pendingAttack === 'cross-laser') {
      soundEngine.playBossAttack('beam', bossNum);
      const rot = st.phase === 3 ? 1.12 : st.phase === 2 ? 0.92 : 0.65;
      this.spawnBossBeamZone(st.pos.x - 14, st.pos.y, st.pos.x + 14, st.pos.y, 0.36, false, 1.65, accent, 'cross', rot);
      this.spawnBossBeamZone(st.pos.x, st.pos.y - 11, st.pos.x, st.pos.y + 11, 0.36, false, 1.65, secondary, 'cross', rot);
      st.stageTimer = 1.7;
    } else if (st.pendingAttack === 'gravity-pulse') {
      soundEngine.playBossAttack('gravity', bossNum);
      if (this.shieldTimer > 0) {
        this.spawnBurst(this.physics.pos, 0x10b981, 18, 5.6);
        soundEngine.playPowerShield();
      } else {
        this.shiftGravity(st.telegraphDir, true);
      }
      st.stageTimer = 0.85;
    } else if (st.pendingAttack === 'mines') {
      soundEngine.playBossAttack('mine', bossNum);
      const px = THREE.MathUtils.clamp(this.physics.pos.x, hx - 9.5, hx + 9.5);
      this.spawnBossMine({ x: px - 2.6, y: THREE.MathUtils.clamp(this.physics.pos.y + 1.8, hy - 5.5, hy + 4.5), z: 0 }, accent);
      this.spawnBossMine({ x: px + 2.6, y: THREE.MathUtils.clamp(this.physics.pos.y - 1.4, hy - 5.5, hy + 4.5), z: 0 }, secondary);
      if (st.phase >= 2) {
        this.spawnBossMine({ x: px, y: THREE.MathUtils.clamp(this.physics.pos.y + 0.3, hy - 5.5, hy + 4.5), z: 0 }, accent);
      }
      st.stageTimer = 0.85;
    } else if (st.pendingAttack === 'meteor-slam') {
      soundEngine.playBossAttack('slam', bossNum);
      const px = THREE.MathUtils.clamp(st.telegraphAim.x, hx - 10, hx + 10);
      for (const ox of [px, px - 5.2, px + 5.2]) {
        const cx = THREE.MathUtils.clamp(ox, hx - 12, hx + 12);
        this.spawnBossBeamZone(cx, hy - 9.5, cx, hy + 8.5, 0.66, false, 0.68, accent, 'column');
      }
      this.cameraShake = Math.max(this.cameraShake, 0.36);
      st.stageTimer = 0.78;
    } else if (st.pendingAttack === 'shockwave' || st.pendingAttack === 'dual-shockwave') {
      soundEngine.playBossAttack('shockwave', bossNum);
      this.cameraShake = Math.max(this.cameraShake, 0.32);
      const floorY = hy - 6.75;
      const spd = st.phase === 3 ? 11.4 : st.phase === 2 ? 9.8 : 8.4;
      this.spawnBossShockwave({ x: st.pos.x - 0.8, y: floorY, z: 0 }, -spd, 0, 0.72, 0.75, accent, 3.0);
      this.spawnBossShockwave({ x: st.pos.x + 0.8, y: floorY, z: 0 }, spd, 0, 0.72, 0.75, accent, 3.0);
      if (st.pendingAttack === 'dual-shockwave' && (st.phase >= 2 || bossId === 'boss-magma-colossus' || bossId === 'boss-celestial-omega')) {
        const ceilY = hy + 7.15;
        this.spawnBossShockwave({ x: st.pos.x - 0.8, y: ceilY, z: 0 }, -spd * 0.9, 0, 0.68, 0.68, secondary, 3.0);
        this.spawnBossShockwave({ x: st.pos.x + 0.8, y: ceilY, z: 0 }, spd * 0.9, 0, 0.68, 0.68, secondary, 3.0);
      }
      st.stageTimer = 0.95;
    } else if (st.pendingAttack === 'summon') {
      soundEngine.playBossAttack('summon', bossNum);
      const count = st.phase >= 2 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const offX = i === 0 ? -4.2 : 4.2;
        this.spawnBossMinion(
          { x: THREE.MathUtils.clamp(st.pos.x + offX, hx - 10, hx + 10), y: st.pos.y - 1.2, z: 0 },
          accent,
          secondary,
        );
      }
      st.stageTimer = 0.95;
    } else {
      soundEngine.playBossAttack('projectile', bossNum);
      const count = st.phase === 3 ? 5 : st.phase === 2 ? 4 : 3;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + 0.35;
        this.spawnBossProjectile(
          st.pos,
          Math.cos(ang) * 7.2,
          Math.sin(ang) * 7.2,
          bossId === 'boss-celestial-omega' || bossId === 'boss-aetherion' ? 0xfbbf24 : accent,
          true,
        );
      }
      st.stageTimer = 1.05;
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) {
        this.loopRunning = false;
        return;
      }
      const idle = this.isLoopIdle();
      if (idle && !this.needsSingleRender) {
        this.loopRunning = false;
        return;
      }
      this.needsSingleRender = false;

      const now = performance.now();
      const rawDt = (now - this.lastFrameMs) / 1000;
      this.lastFrameMs = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (!idle) {
        this.stepSimulation(dt, now * 0.001);
      }
      if (typeof document === 'undefined' || !document.hidden) {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isLoopIdle()) {
        // Zero background timers/battery drain when paused, hidden, or modal-suspended
        this.loopRunning = false;
        return;
      } else if (this.isSoftwareGl) {
        this.loopRunning = true;
        this.afterDraw(tick);
      } else {
        this.loopRunning = true;
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.loopTickFn = tick;
    this.loopRunning = true;

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose() {
    this.disposed = true;
    this.loopRunning = false;
    this.loopTickFn = null;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.delayedResizeTimers.forEach((id) => clearTimeout(id));
    this.delayedResizeTimers = [];
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    document.removeEventListener('fullscreenchange', this.handleOrientationChange);
    document.removeEventListener('webkitfullscreenchange', this.handleOrientationChange);
    document.removeEventListener('mozfullscreenchange', this.handleOrientationChange);
    document.removeEventListener('MSFullscreenChange', this.handleOrientationChange);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    screen.orientation?.removeEventListener?.('change', this.handleOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );
    this.renderer.domElement.removeEventListener('pointerdown', this.handleLobbyPointerDown);
    window.removeEventListener('pointermove', this.handleLobbyPointerMove);
    window.removeEventListener('pointerup', this.handleLobbyPointerUp);
    window.removeEventListener('pointercancel', this.handleLobbyPointerUp);

    this.clearLevelObjects();
    this.bossVfxPool?.dispose();
    this.lobbyWorld?.dispose();
    if (this.remoteNameTexture) {
      this.remoteNameTexture.dispose();
      this.remoteNameTexture = null;
    }
    this.disposeMeshHierarchy(this.scene);
    this.envTex?.dispose();
    this.envTex = null;
    this.textures.dispose();
    this.sharedTextures.clear();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
