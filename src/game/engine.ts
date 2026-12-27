import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { TacticalAudioEngine } from './audio';
import {
  createBulletHoleTexture,
  createMuzzleFlashTexture,
  createNoiseDetailTexture,
  createPaperTargetSheet,
  createSmokeTexture,
  type PaperTargetSheet,
} from './textures';
import {
  applyLightingPreset,
  bakeInteriorEnvironmentProbe,
  BodycamLensShader,
  createDustMotes,
  createLightPanelsAndCones,
  enhanceRangeMaterials,
  enhanceWeaponMaterials,
  type RangeLightRig,
} from './realism';
import {
  attachOpticsToReceiver,
  OPTIC_CONFIGS,
  type OpticAssembly,
} from './optics';
import {
  calculateReloadResult,
  calculateRingScore,
  clampLaneDistance,
  clampPlayerBounds,
  computeAccuracyPct,
  computeWeaponSpread,
  createSpring,
  cycleOpticId,
  DRILL_DURATION_SEC,
  getPrecisionRank,
  INITIAL_RESERVE,
  MAG_SIZE,
  speedOfSoundDelay,
  stepSpring,
  type GameMode,
  type GamePhase,
  type LightingPreset,
  type OpticId,
} from './rules';

export interface HudSnapshot {
  phase: GamePhase;
  mode: GameMode;
  lighting: LightingPreset;
  loadProgress: number;
  loadError: string | null;
  pointerLocked: boolean;
  ammo: number;
  reserve: number;
  autoFire: boolean;
  reloading: boolean;
  ads: boolean;
  adsBlend: number;
  opticId: OpticId;
  holdingBreath: boolean;
  bodycam: boolean;
  muted: boolean;
  score: number;
  bestScore: number;
  shots: number;
  hits: number;
  accuracy: number;
  activeLaneDistance: number;
  activeLaneNumber: number;
  timeRemaining: number;
  hitMarker: 'none' | 'normal' | 'crit';
  spreadPx: number;
  lastCallout: string;
  lastCalloutTone: 'gold' | 'red' | 'white';
  rank: string;
}

interface TargetLane {
  index: number;
  holder: THREE.Object3D;
  pivot: THREE.Group;
  paperMesh: THREE.Mesh;
  sheet: PaperTargetSheet;
  holderOffsetZ: number;
  z: number;
  goalZ: number;
  swing: number;
  swingVel: number;
}

interface Particle {
  obj: THREE.Object3D;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  grow: number;
  isShell: boolean;
  bounces: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

const HIP_POS = new THREE.Vector3(0.005, 1.62, 0.06);
const BASE_ADS_X = 0.0674;
const BASE_RECEIVER_Y = 1.51;

const MAX_PARTICLES = 76;
const MAX_HOLES = 90;
const STORAGE_BEST_KEY = 'vanguard_range_best_score_v2';

function detectSoftwareGl(): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') || probe.getContext('webgl');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) || '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

/**
 * Builds an authentic bottle-necked 5.45x39mm brass cartridge casing
 * (extractor rim, groove, tapered case body, bottleneck shoulder, open neck).
 */
function create545CasingGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0005, -0.0195),
    new THREE.Vector2(0.005, -0.0195), // extractor rim
    new THREE.Vector2(0.005, -0.0178),
    new THREE.Vector2(0.0041, -0.0172), // extractor groove
    new THREE.Vector2(0.0049, -0.016),
    new THREE.Vector2(0.0044, 0.008), // tapered body
    new THREE.Vector2(0.0031, 0.0145), // shoulder taper
    new THREE.Vector2(0.0031, 0.0198), // neck mouth
    new THREE.Vector2(0.0025, 0.0198), // open neck lip
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.computeVertexNormals();
  return geo;
}

export class VanguardRangeEngine {
  private container: HTMLElement;
  private onHud: (snap: HudSnapshot) => void;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private gunScene: THREE.Scene;
  private cam: THREE.PerspectiveCamera;
  private gunCam: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private lensPass: ShaderPass | null = null;
  private audio = new TacticalAudioEngine();
  private lightRig!: RangeLightRig;

  private lastFrameMs = performance.now();
  private elapsedTime = 0;
  private frameId = 0;
  private disposed = false;

  // Shared zero-allocation resources
  private smokeTex: THREE.CanvasTexture;
  private flashTex: THREE.CanvasTexture;
  private holeMat: THREE.MeshBasicMaterial;
  private noiseTex: THREE.DataTexture;
  private shellGeo: THREE.LatheGeometry;
  private shellMat = new THREE.MeshStandardMaterial({
    color: 0xd1a444,
    metalness: 0.96,
    roughness: 0.22,
  });
  private chipGeo = new THREE.TetrahedronGeometry(0.01);
  private sparkGeo = new THREE.BoxGeometry(0.0045, 0.0045, 0.044);
  private tracerGeo = new THREE.BoxGeometry(0.006, 0.006, 1.08);
  private chipMat = new THREE.MeshStandardMaterial({ color: 0x8f8980, roughness: 0.95 });
  private paperChipMat = new THREE.MeshStandardMaterial({ color: 0xe6dec9, roughness: 0.95 });
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd078 });
  private tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffd380,
    transparent: true,
    opacity: 0.92,
  });
  private holeGeo = new THREE.PlaneGeometry(0.052, 0.052);

  // Scene hierarchies & real weapon bone handles!
  private pivot = new THREE.Group();
  private rig = new THREE.Group();
  private flashSprite: THREE.Sprite;
  private flashLight: THREE.PointLight;
  private gunFlashLight: THREE.PointLight;
  private motes: THREE.Points | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Record<string, THREE.AnimationAction> = {};
  private currentAction: THREE.AnimationAction | null = null;

  // Direct mechanical bones extracted from ak74u.glb
  private boneReceiver: THREE.Object3D | null = null;
  private boneBolt: THREE.Object3D | null = null;
  private boneTrigger: THREE.Object3D | null = null;
  private boneSelector: THREE.Object3D | null = null;
  private opticAssembly: OpticAssembly | null = null;
  private opticId: OpticId = 'iron';
  private boltBaseZ = 0;
  private triggerBaseRotX = 0;
  private selectorBaseRotX = 0;
  private boltKick = 0;
  private triggerPull = 0;
  private selectorTargetAngle = 0;
  private selectorCurrentAngle = 0;

  private lanes: TargetLane[] = [];
  private paperTargets: THREE.Mesh[] = [];
  private rangeSolids: THREE.Object3D[] = [];
  private particles: Particle[] = [];
  private bulletHoles: THREE.Mesh[] = [];

  // Game & player state
  private phase: GamePhase = 'loading';
  private mode: GameMode = 'range';
  private lighting: LightingPreset = 'warm';
  private loadProgress = 0;
  private loadError: string | null = null;
  private pointerLocked = false;
  private bodycam = false;

  private ammo = MAG_SIZE;
  private reserve = INITIAL_RESERVE;
  private autoFire = true;
  private busy: '' | 'draw' | 'reload' | 'inspect' = '';
  private reloadTimer = 0;
  private score = 0;
  private bestScore = 0;
  private shots = 0;
  private hits = 0;
  private timeRemaining = DRILL_DURATION_SEC;

  private triggerDown = false;
  private adsWanted = false;
  private ads = 0;
  private holdingBreath = false;
  private sprintBlend = 0;
  private crouchBlend = 0;
  private lastShotMs = 0;
  private burstIndex = 0;
  private heat = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private swayX = 0;
  private swayY = 0;
  private roll = 0;
  private yaw = Math.PI;
  private pitch = 0;
  private eyeY = 1.65;
  private jumpY = 0;
  private jumpVy = 0;
  private bobPhase = 0;
  private lastStepIndex = 0;
  private playerPos = new THREE.Vector3(0.83, 0, -5.6);
  private spawnLaneX = 0.83;
  private playerVel = new THREE.Vector3();
  private draggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private trauma = 0;

  // Multi-axis second-order recoil & handling springs
  private kz = createSpring(190, 20); // sharp rearward kick
  private kx = createSpring(160, 17); // upward muzzle flip
  private ky = createSpring(140, 16); // lateral torque
  private kr = createSpring(128, 13); // cant/roll snap
  private landSpring = createSpring(118, 14); // jump landing weight

  private keys = new Set<string>();
  private hitMarker: 'none' | 'normal' | 'crit' = 'none';
  private hitMarkerTimer = 0;
  private lastCallout = '';
  private lastCalloutTone: 'gold' | 'red' | 'white' = 'white';
  private calloutTimer = 0;
  private hudThrottleTimer = 0;
  private tourAngle = 0;
  private drawTimeoutId = 0;

  constructor(container: HTMLElement, onHud: (snap: HudSnapshot) => void) {
    this.container = container;
    this.onHud = onHud;
    this.isSoftwareGl = detectSoftwareGl();

    try {
      const saved = localStorage.getItem(STORAGE_BEST_KEY);
      if (saved) this.bestScore = Math.max(0, Number(saved) || 0);
    } catch {
      // ignore storage errors
    }

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.autoClear = false;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.gunScene = new THREE.Scene();

    this.cam = new THREE.PerspectiveCamera(72, w / h, 0.08, 60);
    this.cam.rotation.order = 'YXZ';
    this.scene.add(this.cam);

    this.gunCam = new THREE.PerspectiveCamera(60, w / h, 0.01, 4);
    this.gunScene.add(this.pivot);
    this.pivot.add(this.rig);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const baseEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = baseEnv;
    this.gunScene.environment = baseEnv;
    pmrem.dispose();

    this.shellGeo = create545CasingGeometry();
    this.noiseTex = createNoiseDetailTexture(128);
    this.smokeTex = createSmokeTexture();
    this.flashTex = createMuzzleFlashTexture();
    this.holeMat = new THREE.MeshBasicMaterial({
      map: createBulletHoleTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    this.flashLight = new THREE.PointLight(0xffa43c, 0, 8.0, 1.8);
    this.scene.add(this.flashLight);
    this.gunFlashLight = new THREE.PointLight(0xffa43c, 0, 1.9, 1.8);
    this.flashSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.flashTex,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        color: 0xffd288,
      }),
    );
    this.flashSprite.position.set(0.067, 1.5, -0.68);
    this.flashSprite.visible = false;
    this.gunFlashLight.position.copy(this.flashSprite.position);

    const hemi = new THREE.HemisphereLight(0xd2e0f7, 0x281e15, 0.19);
    this.scene.add(hemi);

    const spots: THREE.SpotLight[] = [];
    const spotConfigs: Array<[number, number, boolean]> = [
      [-1.5, -4.5, true],
      [2.8, 1.5, false],
      [-3.5, 4.8, false],
    ];
    for (const [sx, sz, shadow] of spotConfigs) {
      const sp = new THREE.SpotLight(0xffebd0, 38, 18, 1.18, 0.78, 1.45);
      sp.position.set(sx, 2.9, sz);
      sp.target.position.set(sx, 0, sz + 1.2);
      if (shadow && !this.isSoftwareGl) {
        sp.castShadow = true;
        sp.shadow.mapSize.set(1024, 1024);
        sp.shadow.bias = -0.0005;
        sp.shadow.normalBias = 0.02;
      }
      this.scene.add(sp, sp.target);
      spots.push(sp);
    }

    const gunKey = new THREE.DirectionalLight(0xffedd4, 1.95);
    gunKey.position.set(-0.6, 1.1, 0.5);
    gunKey.target.position.set(0, -0.15, -0.3);
    const gunHemi = new THREE.HemisphereLight(0xc8d8f0, 0x281e16, 0.54);
    const gunRim = new THREE.DirectionalLight(0x88b4f4, 0.92);
    gunRim.position.set(0.8, 0.4, -1.2);
    this.gunScene.add(gunKey, gunKey.target, gunHemi, gunRim);

    this.lightRig = {
      hemi,
      spots,
      panelMeshes: [],
      volumetricCones: [],
      gunKey,
      gunHemi,
      gunRim,
      ledMaterials: [],
    };

    if (!this.isSoftwareGl) {
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.cam));
      const gunPass = new RenderPass(this.gunScene, this.gunCam);
      gunPass.clear = false;
      gunPass.clearDepth = true;
      this.composer.addPass(gunPass);
      this.lensPass = new ShaderPass(BodycamLensShader);
      this.lensPass.uniforms.uPixel.value.set(1 / w, 1 / h);
      this.composer.addPass(this.lensPass);
      this.composer.addPass(new OutputPass());
    }

    this.bindEvents();
    this.pushHud();
    void this.loadAssets();
    this.startLoop();
  }

  private async loadAssets(): Promise<void> {
    const loader = new GLTFLoader();
    const progress: Record<string, number> = { range: 0, gun: 0 };

    const updateProgress = () => {
      const total = (progress.range + progress.gun) / 2;
      this.loadProgress = Math.min(99, Math.round(total * 100));
      this.pushHud();
    };

    const loadOne = (key: string, url: string, fallbackBytes: number) =>
      loader.loadAsync(url, (evt) => {
        progress[key] = Math.min(1, evt.loaded / (evt.total || fallbackBytes));
        updateProgress();
      });

    try {
      const [rangeGltf, gunGltf] = await Promise.all([
        loadOne('range', '/models/shooting_range.glb', 15_678_736),
        loadOne('gun', '/models/ak74u.glb', 17_161_172),
      ]);

      if (this.disposed) return;

      this.scene.add(rangeGltf.scene);
      this.scene.updateMatrixWorld(true);

      rangeGltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.receiveShadow = !this.isSoftwareGl;
          m.castShadow = !this.isSoftwareGl && !/ceiling|wall|floor/i.test(m.name);
          this.rangeSolids.push(m);
        }
      });

      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      this.lightRig.ledMaterials = enhanceRangeMaterials(rangeGltf.scene, this.noiseTex, maxAniso);

      const { panelMeshes, volumetricCones } = createLightPanelsAndCones(this.scene, rangeGltf.scene);
      this.lightRig.panelMeshes = panelMeshes;
      this.lightRig.volumetricCones = volumetricCones;

      // Motorized target lanes
      const holders: THREE.Object3D[] = [];
      rangeGltf.scene.traverse((obj) => {
        if (/Target_?Holder/i.test(obj.name) && !/Shape/i.test(obj.name)) {
          holders.push(obj);
        }
      });

      holders.sort((a, b) => {
        const ba = new THREE.Box3().setFromObject(a).getCenter(_v1).x;
        const bb = new THREE.Box3().setFromObject(b).getCenter(_v2).x;
        return ba - bb;
      });

      const paperGeo = new THREE.PlaneGeometry(0.5, 0.75);
      holders.forEach((holder, i) => {
        const box = new THREE.Box3().setFromObject(holder);
        const center = box.getCenter(new THREE.Vector3());
        this.scene.attach(holder);

        const sheet = createPaperTargetSheet(i + 1, maxAniso);
        const pivot = new THREE.Group();
        const paperMat = new THREE.MeshStandardMaterial({
          map: sheet.texture,
          color: 0xffffff,
          roughness: 0.9,
          metalness: 0.0,
          side: THREE.DoubleSide,
        });
        const paperMesh = new THREE.Mesh(paperGeo, paperMat);
        paperMesh.position.y = -0.375;
        paperMesh.rotation.y = Math.PI;
        paperMesh.castShadow = !this.isSoftwareGl;
        paperMesh.receiveShadow = !this.isSoftwareGl;
        pivot.add(paperMesh);
        pivot.position.set(center.x, box.min.y + 0.95, center.z - 0.08);
        this.scene.add(pivot);

        const lane: TargetLane = {
          index: i + 1,
          holder,
          pivot,
          paperMesh,
          sheet,
          holderOffsetZ: holder.position.z - center.z,
          z: center.z,
          goalZ: center.z,
          swing: 0,
          swingVel: 0,
        };
        paperMesh.userData.lane = lane;
        this.lanes.push(lane);
        this.paperTargets.push(paperMesh);
      });

      if (this.lanes.length > 0) {
        const midLane = this.lanes[Math.floor(this.lanes.length / 2)];
        this.spawnLaneX = midLane.pivot.position.x;
        this.playerPos.set(this.spawnLaneX, 0, -5.6);
      }

      // Rigged AKS-74U viewmodel + bind REAL mechanical bones!
      this.rig.add(gunGltf.scene);
      gunGltf.scene.add(this.flashSprite, this.gunFlashLight);
      enhanceWeaponMaterials(gunGltf.scene, maxAniso, this.isSoftwareGl);

      gunGltf.scene.traverse((obj) => {
        if (obj.name === 'Bone_043') {
          this.boneReceiver = obj;
        } else if (obj.name === 'recam_045') {
          this.boneBolt = obj;
          this.boltBaseZ = obj.position.z;
        } else if (obj.name === 'gatillo_047') {
          this.boneTrigger = obj;
          this.triggerBaseRotX = obj.rotation.x;
        } else if (obj.name === 'seg_046') {
          this.boneSelector = obj;
          this.selectorBaseRotX = obj.rotation.x;
        }
      });

      if (this.boneReceiver) {
        this.opticAssembly = await attachOpticsToReceiver(this.boneReceiver);
        const urlOptic = new URLSearchParams(window.location.search).get('optic') as OpticId | null;
        if (urlOptic && urlOptic in OPTIC_CONFIGS) {
          this.opticId = urlOptic;
        }
        this.opticAssembly.setOptic(this.opticId);
      }

      this.mixer = new THREE.AnimationMixer(gunGltf.scene);
      for (const clip of gunGltf.animations) {
        const action = this.mixer.clipAction(clip);
        if (clip.name !== 'IDLE') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        this.actions[clip.name] = action;
      }
      this.mixer.addEventListener('finished', () => {
        if (this.busy === 'reload') {
          const outcome = calculateReloadResult(this.ammo, this.reserve, MAG_SIZE);
          this.ammo = outcome.nextAmmo;
          this.reserve = outcome.nextReserve;
        }
        this.busy = '';
        this.playAnim('IDLE', 0.16);
        this.pushHud();
      });
      this.playAnim('IDLE', 0);

      applyLightingPreset(this.lighting, this.scene, this.gunScene, this.renderer, this.lightRig);
      if (!this.isSoftwareGl) {
        const probeEnv = bakeInteriorEnvironmentProbe(
          this.renderer,
          this.scene,
          new THREE.Vector3(this.spawnLaneX, 1.65, -3.5),
        );
        this.scene.environment = probeEnv;
        this.gunScene.environment = probeEnv;
      }

      this.motes = createDustMotes(this.scene, this.smokeTex);

      if (!this.isSoftwareGl) {
        this.renderer.shadowMap.needsUpdate = true;
        this.renderer.compile(this.scene, this.cam);
        this.renderer.compile(this.gunScene, this.gunCam);
      }

      this.loadProgress = 100;

      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        this.startGame(this.mode);
      } else {
        this.setPhase('title');
      }
    } catch (err) {
      console.error('Failed loading GLB assets:', err);
      this.loadError = 'تعذّر تحميل النماذج ثلاثية الأبعاد. يرجى تحديث الصفحة.';
      this.pushHud();
    }
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    document.body.dataset.state = next === 'loading' ? 'title' : next;
    if (next !== 'playing') {
      this.triggerDown = false;
      this.adsWanted = false;
      this.holdingBreath = false;
      this.keys.clear();
      this.audio.clearScheduled();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    }
    this.pushHud();
  }

  public startGame(mode?: GameMode): void {
    this.audio.unlock();
    this.audio.clearScheduled();
    if (mode) this.mode = mode;

    this.score = 0;
    this.shots = 0;
    this.hits = 0;
    this.ammo = MAG_SIZE;
    this.reserve = INITIAL_RESERVE;
    this.timeRemaining = DRILL_DURATION_SEC;
    this.busy = 'draw';
    this.reloadTimer = 0;
    this.heat = 0;
    this.burstIndex = 0;
    this.yaw = Math.PI;
    this.pitch = 0;
    this.playerPos.set(this.spawnLaneX, 0, -5.6);
    this.playerVel.set(0, 0, 0);
    this.eyeY = 1.65;
    this.jumpY = 0;
    this.jumpVy = 0;
    this.lastCallout = '';

    for (const l of this.lanes) {
      l.sheet.reset();
    }

    this.setPhase('playing');
    this.rig.position.copy(HIP_POS).negate();
    this.pivot.rotation.set(0, 0, 0);
    this.playAnim('DRAW', 0, 1.35);
    this.audio.playDraw();
    clearTimeout(this.drawTimeoutId);
    this.drawTimeoutId = window.setTimeout(() => {
      if (!this.disposed && this.busy === 'draw') {
        this.busy = '';
        this.playAnim('IDLE', 0.14);
      }
    }, 640);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
    if (this.phase === 'playing') {
      this.startGame(mode);
    } else {
      this.pushHud();
    }
  }

  public setLighting(preset: LightingPreset): void {
    this.lighting = preset;
    applyLightingPreset(preset, this.scene, this.gunScene, this.renderer, this.lightRig);
    this.pushHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.pushHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.setPhase('paused');
    } else if (this.phase === 'paused') {
      this.audio.unlock();
      this.setPhase('playing');
    }
  }

  public returnToTitle(): void {
    this.setPhase('title');
  }

  public toggleBodycam(): void {
    this.bodycam = !this.bodycam;
    this.pushHud();
  }

  public toggleAutoFire(): void {
    this.autoFire = !this.autoFire;
    this.selectorTargetAngle = this.autoFire ? 0 : 0.24;
    this.kr.v += this.autoFire ? -0.32 : 0.32;
    this.audio.playSelectorSwitch();
    this.showCallout(this.autoFire ? 'نمط الإطلاق: آلي' : 'نمط الإطلاق: فردي', 'white');
    this.pushHud();
  }

  public setOptic(id: OpticId): void {
    if (this.opticId === id) return;
    this.opticId = id;
    this.opticAssembly?.setOptic(id);
    this.kr.v += 0.34;
    this.kx.v += 0.16;
    this.audio.playSelectorSwitch();
    this.showCallout(`المنظار: ${OPTIC_CONFIGS[id].label}`, 'gold');
    this.pushHud();
  }

  public cycleOptic(): void {
    this.setOptic(cycleOpticId(this.opticId));
  }

  public requestPointerLock(): void {
    this.audio.unlock();
    if (this.phase === 'playing' && this.renderer.domElement.requestPointerLock) {
      try {
        this.renderer.domElement.requestPointerLock();
      } catch {
        // Ignore pointer lock rejection in sandboxed iframes
      }
    }
  }

  public moveActiveLane(deltaMeters: number): void {
    const lane = this.getActiveLane();
    if (!lane) return;
    lane.goalZ = clampLaneDistance(lane.goalZ + deltaMeters);
    this.audio.playRailMotor();
    this.pushHud();
  }

  public triggerReload(): void {
    if (this.phase !== 'playing' || this.busy === 'reload') return;
    const outcome = calculateReloadResult(this.ammo, this.reserve, MAG_SIZE);
    if (!outcome.canReload) return;
    this.busy = 'reload';
    this.reloadTimer = 0;
    this.playAnim(outcome.clipName, 0.12);
    // Sync mechanical weapon weight bumps to exact ak74u.glb bone spike timestamps!
    this.audio.playReload(outcome.clipName === 'RELOAD2', (beat) => {
      if (beat === 'safety') {
        this.kr.v -= 0.22;
      } else if (beat === 'magout') {
        this.kx.v += 0.38;
        this.kr.v -= 0.52;
      } else if (beat === 'magin') {
        this.kx.v += 0.58;
        this.kz.v += 0.28;
        this.kr.v += 0.68;
      } else if (beat === 'boltback') {
        this.kz.v += 0.42;
        this.boltKick = 0.068;
        this.kr.v -= 0.45;
      } else if (beat === 'boltrelease') {
        this.kz.v -= 0.55;
        this.kx.v += 0.48;
        this.kr.v += 0.52;
        this.boltKick = 0.0;
      }
    });
    this.pushHud();
  }

  public triggerInspect(): void {
    if (this.phase !== 'playing' || this.busy) return;
    this.busy = 'inspect';
    this.playAnim('INSPEC', 0.18);
    this.audio.playInspect();
  }

  private playAnim(name: string, fade = 0.1, timeScale = 1): void {
    const next = this.actions[name];
    if (!next) return;
    next.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).play();
    if (this.currentAction && this.currentAction !== next) {
      this.currentAction.crossFadeTo(next, fade, false);
    }
    this.currentAction = next;
  }

  private getActiveLane(): TargetLane | null {
    if (this.lanes.length === 0) return null;
    let best = this.lanes[0];
    let bestDist = Math.abs(best.pivot.position.x - this.playerPos.x);
    for (let i = 1; i < this.lanes.length; i++) {
      const d = Math.abs(this.lanes[i].pivot.position.x - this.playerPos.x);
      if (d < bestDist) {
        best = this.lanes[i];
        bestDist = d;
      }
    }
    return best;
  }

  private spawnParticle(
    obj: THREE.Object3D,
    vel: THREE.Vector3,
    life: number,
    gravity = 0,
    grow = 0,
    isShell = false,
    angVel?: THREE.Vector3,
  ): void {
    if (this.particles.length >= MAX_PARTICLES) {
      const old = this.particles.shift()!;
      this.scene.remove(old.obj);
      if (!old.isShell && old.obj instanceof THREE.Sprite) {
        old.obj.material.dispose();
      }
    }
    this.scene.add(obj);
    this.particles.push({
      obj,
      vel,
      angVel: angVel || new THREE.Vector3(14, 7, 10),
      life,
      maxLife: life,
      gravity,
      grow,
      isShell,
      bounces: 0,
    });
  }

  private spawnSmokePuff(pos: THREE.Vector3, count: number, scale: number, spreadVel: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.3,
        color: 0xd8d3cc,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.copy(pos);
      sp.scale.setScalar(scale);
      this.spawnParticle(
        sp,
        new THREE.Vector3(
          (Math.random() - 0.5) * spreadVel,
          0.16 + Math.random() * spreadVel * 0.65,
          (Math.random() - 0.5) * spreadVel,
        ),
        0.65 + Math.random() * 0.3,
        0,
        0.38,
      );
    }
  }

  private spawnDebris(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    speed: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      const v = normal
        .clone()
        .multiplyScalar(speed * (0.35 + Math.random() * 0.85))
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * speed,
            (Math.random() - 0.35) * speed,
            (Math.random() - 0.5) * speed,
          ),
        );
      this.spawnParticle(m, v, 0.25 + Math.random() * 0.45, 9.8, 0, true);
    }
  }

  private fireShot(): void {
    if (this.ammo <= 0) {
      this.audio.playDryFire();
      return;
    }

    this.ammo--;
    this.shots++;
    this.burstIndex++;
    const isLastRound = this.ammo === 0;
    this.audio.playGunshot(this.adsWanted, isLastRound);
    // CRITICAL FIX: never play 'OLSER' (holster animation!) while aiming down sights —
    // always play 'SHOOT' so the receiver and mounted optic stay rock-solid aligned!
    this.playAnim('SHOOT', 0.02, this.adsWanted ? 2.0 : 1.65);

    // Direct mechanical bone impulses (bolt carrier kick + trigger squeeze!)
    this.boltKick = isLastRound ? 0.072 : 0.058;
    this.triggerPull = 0.34;

    const opticCfg = OPTIC_CONFIGS[this.opticId];
    const breathMult = this.holdingBreath && this.adsWanted ? 0.56 : 1.0;
    const k = (this.adsWanted ? opticCfg.adsRecoilScale : 1.0) * breathMult;
    const adsStabilize = this.adsWanted ? 0.26 : 1.0;

    // Authentic AK-74U recoil pattern with zero-slip axial ADS damping
    this.kz.v += (this.adsWanted ? 0.68 : 1.02 + Math.random() * 0.14) * (this.adsWanted ? 0.85 : 1.0);
    this.kx.v += (0.95 + Math.min(0.32, this.burstIndex * 0.04)) * k;
    this.ky.v += Math.sin(this.burstIndex * 1.15) * 0.22 * k * adsStabilize;
    this.kr.v += (Math.random() - 0.5) * 1.45 * k * adsStabilize;
    this.heat = Math.min(1, this.heat + 0.072);
    this.trauma = Math.min(1, this.trauma + 0.18 * k);

    this.pitch = Math.min(
      1.38,
      this.pitch + (0.0052 + Math.min(0.0026, this.burstIndex * 0.00035)) * k,
    );
    this.yaw += Math.sin(this.shots * 0.78) * 0.002 * k * adsStabilize;
    this.recoilPitch += (0.013 + Math.random() * 0.005) * k;
    this.recoilYaw += (Math.random() - 0.5) * 0.008 * k * adsStabilize;

    // Multi-layered muzzle flash + dynamic light bounce
    this.flashSprite.visible = true;
    this.flashSprite.scale.setScalar(0.15 + Math.random() * 0.12);
    this.flashSprite.material.rotation = Math.random() * Math.PI * 2;
    this.flashLight.intensity = 9.5;
    this.gunFlashLight.intensity = 2.6;

    this.cam.updateMatrixWorld();
    const muzzleWorld = _v1.set(this.adsWanted ? 0 : 0.09, -0.09, -0.76).applyMatrix4(this.cam.matrixWorld);
    this.flashLight.position.copy(muzzleWorld);
    this.spawnSmokePuff(muzzleWorld, this.heat > 0.35 ? 2 : 1, 0.09 + this.heat * 0.04, 0.22);

    // Eject authentic bottle-necked 5.45x39mm brass casing spinning forward-right!
    const shell = new THREE.Mesh(this.shellGeo, this.shellMat);
    const ejectLocal = new THREE.Vector3(this.adsWanted ? 0.065 : 0.135, -0.082, -0.32);
    shell.position.copy(ejectLocal.applyMatrix4(this.cam.matrixWorld));
    const ejectVel = new THREE.Vector3(
      1.85 + Math.random() * 0.65,
      1.35 + Math.random() * 0.55,
      0.18 + (Math.random() - 0.5) * 0.65,
    ).applyQuaternion(this.cam.quaternion);
    const spin = new THREE.Vector3(
      18 + Math.random() * 14,
      (Math.random() - 0.5) * 18,
      14 + Math.random() * 12,
    );
    this.spawnParticle(shell, ejectVel, 4.0, 9.8, 0, true, spin);

    // Fast 2-stage ballistic spread raycast
    const moveSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    let spread = computeWeaponSpread(this.ads, moveSpeed, this.heat, this.keys.has('KeyC'));
    if (this.holdingBreath && this.adsWanted) spread *= 0.45;
    _ndc.set((Math.random() - 0.5) * 2 * spread, (Math.random() - 0.5) * 2 * spread);
    _raycaster.setFromCamera(_ndc, this.cam);

    const paperHit = _raycaster.intersectObjects(this.paperTargets, false)[0];
    const hit = paperHit || _raycaster.intersectObjects(this.rangeSolids, false)[0];
    if (!hit) {
      this.pushHud();
      return;
    }

    const soundDelay = speedOfSoundDelay(hit.distance);

    if (this.shots % 3 === 0) {
      const tracer = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      tracer.position.copy(muzzleWorld);
      tracer.lookAt(hit.point);
      const tVel = hit.point.clone().sub(muzzleWorld).normalize().multiplyScalar(140);
      this.spawnParticle(tracer, tVel, Math.max(0.03, hit.distance / 140), 0, 0, false);
    }

    const lane = hit.object.userData.lane as TargetLane | undefined;
    if (lane && hit.uv) {
      this.hits++;
      const res = calculateRingScore(hit.uv.x, hit.uv.y);
      lane.sheet.punchHole(res.canvasX, res.canvasY);
      lane.swingVel += res.isBullseye ? 1.95 : 1.3;
      this.score += res.points;
      this.spawnDebris(hit.point, new THREE.Vector3(0, 0, -1), this.chipGeo, this.paperChipMat, 6, 0.78);
      this.audio.playTargetHit(res.isBullseye, soundDelay);
      this.setHitMarker(res.isBullseye ? 'crit' : 'normal');
      this.showCallout(
        res.isBullseye ? 'مركز الهدف · +10' : `الحلقة ${res.ring} · +${res.points}`,
        res.isBullseye ? 'gold' : 'white',
      );
      this.updateBestScore();
      this.pushHud();
      return;
    }

    const normal = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      : new THREE.Vector3(0, 0, -1);
    if (normal.dot(_raycaster.ray.direction) > 0) normal.negate();

    const decal = new THREE.Mesh(this.holeGeo, this.holeMat);
    decal.position.copy(hit.point).addScaledVector(normal, 0.004);
    decal.lookAt(_v3.copy(hit.point).add(normal));
    decal.rotateZ(Math.random() * Math.PI * 2);
    decal.scale.setScalar(0.85 + Math.random() * 0.55);
    this.scene.add(decal);
    this.bulletHoles.push(decal);
    if (this.bulletHoles.length > MAX_HOLES) {
      this.scene.remove(this.bulletHoles.shift()!);
    }

    const matName =
      (hit.object as THREE.Mesh).material && ((hit.object as THREE.Mesh).material as THREE.Material).name
        ? ((hit.object as THREE.Mesh).material as THREE.Material).name
        : '';
    if (/glass/i.test(matName)) {
      this.spawnDebris(hit.point, normal, this.sparkGeo, this.sparkMat, 7, 2.2);
      this.audio.playImpact('glass', soundDelay);
    } else if (/chrome|rail|black|gray|button|handle|metal/i.test(matName)) {
      this.spawnDebris(hit.point, normal, this.sparkGeo, this.sparkMat, 11, 2.9);
      this.audio.playImpact('metal', soundDelay);
    } else {
      this.spawnSmokePuff(hit.point, 2, 0.09, 0.45);
      this.spawnDebris(hit.point, normal, this.chipGeo, this.chipMat, 6, 1.25);
      this.audio.playImpact('concrete', soundDelay);
    }
    this.pushHud();
  }

  private setHitMarker(kind: 'normal' | 'crit'): void {
    this.hitMarker = kind;
    this.hitMarkerTimer = 0.12;
  }

  private showCallout(text: string, tone: 'gold' | 'red' | 'white'): void {
    this.lastCallout = text;
    this.lastCalloutTone = tone;
    this.calloutTimer = 1.3;
  }

  private updateBestScore(): void {
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        localStorage.setItem(STORAGE_BEST_KEY, String(this.bestScore));
      } catch {
        // ignore
      }
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);

    if (this.phase === 'title' && (e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
      this.startGame(this.mode);
      return;
    }

    if (e.repeat) return;

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (this.phase === 'playing' || this.phase === 'paused') this.togglePause();
      return;
    }
    if (e.code === 'KeyM') {
      this.toggleMute();
      return;
    }
    if (this.phase !== 'playing') return;

    if (e.code === 'KeyR') this.triggerReload();
    else if (e.code === 'KeyF') this.triggerInspect();
    else if (e.code === 'KeyQ') this.toggleAutoFire();
    else if (e.code === 'KeyB') this.toggleBodycam();
    else if (e.code === 'KeyV') this.cycleOptic();
    else if (e.code === 'Digit3') this.setOptic('iron');
    else if (e.code === 'Digit4') this.setOptic('holo');
    else if (e.code === 'Digit5') this.setOptic('reddot');
    else if (e.code === 'Digit6') this.setOptic('acog');
    else if (e.code === 'Digit7') this.setOptic('lpvo');
    else if (e.code === 'KeyT') this.moveActiveLane(2.0);
    else if (e.code === 'KeyG') this.moveActiveLane(-2.0);
    else if (e.code === 'KeyE') this.adsWanted = true;
    else if (e.code === 'KeyH') this.holdingBreath = true;
    else if (e.code === 'KeyJ') {
      this.triggerDown = true;
      this.lastShotMs = Math.min(this.lastShotMs, performance.now() - 96);
    } else if (e.code === 'Digit1') this.setMode('range');
    else if (e.code === 'Digit2') this.setMode('drill');
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyE') this.adsWanted = false;
    if (e.code === 'KeyH') this.holdingBreath = false;
    if (e.code === 'KeyJ') {
      this.triggerDown = false;
      this.burstIndex = 0;
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    let dx = 0;
    let dy = 0;
    if (this.pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.draggingLook) {
      dx = e.clientX - this.lastDragX;
      dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    } else {
      return;
    }

    const sens = this.adsWanted ? 0.00112 : 0.0023;
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -1.35, 1.35);
    this.swayX = THREE.MathUtils.clamp(this.swayX + dx * 0.00032, -0.06, 0.06);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00032, -0.06, 0.06);
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing' || e.target !== this.renderer.domElement) return;
    this.audio.unlock();

    if (e.button === 2) {
      this.adsWanted = true;
      return;
    }
    if (e.button === 0) {
      this.draggingLook = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      if (!this.pointerLocked) this.requestPointerLock();
      if (this.busy === 'inspect') {
        this.busy = '';
        this.playAnim('IDLE', 0.1);
      }
      this.triggerDown = true;
      this.lastShotMs = Math.min(this.lastShotMs, performance.now() - 96);
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) this.adsWanted = false;
    if (e.button === 0) {
      this.triggerDown = false;
      this.draggingLook = false;
      this.burstIndex = 0;
    }
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (!this.pointerLocked) {
      this.triggerDown = false;
      this.adsWanted = false;
    }
    this.pushHud();
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.triggerDown = false;
    this.adsWanted = false;
    this.holdingBreath = false;
    this.draggingLook = false;
  };

  private onResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.cam.aspect = w / h;
    this.gunCam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.gunCam.updateProjectionMatrix();
    if (this.composer && this.lensPass) {
      this.composer.setSize(w, h);
      this.lensPass.uniforms.uPixel.value.set(1 / w, 1 / h);
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = () => {
      if (this.disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(Math.max((nowMs - this.lastFrameMs) / 1000, 0), 0.05);
      this.lastFrameMs = nowMs;
      this.elapsedTime += dt;

      this.update(dt, this.elapsedTime, nowMs);
      this.renderFrame();

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  private update(dt: number, t: number, now: number): void {
    if (this.motes) {
      this.motes.position.set(Math.sin(t * 0.08) * 0.25, Math.sin(t * 0.12) * 0.07, 0);
    }

    if (this.phase === 'title' || this.phase === 'loading') {
      this.tourAngle += dt * 0.14;
      const cx = Math.sin(this.tourAngle) * 1.45 + 0.55;
      const cz = -3.9 + Math.cos(this.tourAngle * 0.7) * 0.55;
      this.cam.position.set(cx, 1.7 + Math.sin(t * 0.5) * 0.035, cz);
      this.cam.lookAt(0.2 + Math.sin(this.tourAngle * 0.5) * 0.8, 1.45, 4.4);
      this.mixer?.update(dt);
      return;
    }

    if (this.phase === 'playing') {
      if (this.mode === 'drill') {
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        if (this.timeRemaining <= 0) {
          this.setPhase('gameover');
          return;
        }
      }

      if (this.triggerDown && this.busy !== 'reload' && now - this.lastShotMs >= 94) {
        if (this.busy === 'draw' || this.busy === 'inspect') {
          this.busy = '';
          this.playAnim('IDLE', 0.08);
        }
        this.lastShotMs = now;
        this.fireShot();
        if (!this.autoFire) this.triggerDown = false;
      }

      if (this.busy === 'reload') {
        this.reloadTimer += dt;
        if (this.reloadTimer > 3.6) {
          const outcome = calculateReloadResult(this.ammo, this.reserve, MAG_SIZE);
          this.ammo = outcome.nextAmmo;
          this.reserve = outcome.nextReserve;
          this.busy = '';
          this.playAnim('IDLE', 0.15);
          this.pushHud();
        }
      }

      const fwd =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      const strafe =
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
      const len = Math.hypot(fwd, strafe);
      const sprinting = this.keys.has('ShiftLeft') && len > 0 && !this.adsWanted && !this.triggerDown;
      const moveSpeed = (this.adsWanted ? 1.15 : sprinting ? 3.5 : 2.15) / (len || 1);
      const accel = Math.min(1, dt * 10);

      const targetVx = (-Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * strafe) * moveSpeed;
      const targetVz = (-Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * strafe) * moveSpeed;
      this.playerVel.x += (targetVx - this.playerVel.x) * accel;
      this.playerVel.z += (targetVz - this.playerVel.z) * accel;

      const clamped = clampPlayerBounds(
        this.playerPos.x + this.playerVel.x * dt,
        this.playerPos.z + this.playerVel.z * dt,
      );
      this.playerPos.x = clamped.x;
      this.playerPos.z = clamped.z;

      if (this.keys.has('Space') && this.jumpY === 0) this.jumpVy = 2.75;
      if (this.jumpY > 0 || this.jumpVy > 0) {
        this.jumpVy -= 9.8 * dt;
        this.jumpY += this.jumpVy * dt;
        if (this.jumpY <= 0) {
          if (this.jumpVy < -1.0) this.landSpring.v -= 0.85;
          this.jumpY = 0;
          this.jumpVy = 0;
        }
      }

      if (len > 0 && this.jumpY === 0) {
        this.bobPhase += dt * (sprinting ? 12.6 : 8.8);
        const stepIdx = Math.floor(this.bobPhase / Math.PI);
        if (stepIdx !== this.lastStepIndex) {
          this.lastStepIndex = stepIdx;
          this.audio.playFootstep(sprinting);
        }
      }
      this.sprintBlend += ((sprinting && !this.busy ? 1 : 0) - this.sprintBlend) * Math.min(1, dt * 8);
      this.crouchBlend += ((this.keys.has('KeyC') ? 1 : 0) - this.crouchBlend) * Math.min(1, dt * 9);
    }

    // ADS transition + hold-breath stabilization
    this.ads += ((this.adsWanted && !this.busy ? 1 : 0) - this.ads) * Math.min(1, dt * 13);
    this.eyeY += ((this.keys.has('KeyC') ? 1.18 : 1.65) - this.eyeY) * Math.min(1, dt * 9);
    const landY = stepSpring(this.landSpring, dt);

    // Organic figure-8 breathing sway (nearly frozen when holding breath in ADS)
    const breathAmp = this.holdingBreath && this.adsWanted ? 0.0005 : this.adsWanted ? 0.0014 : 0.0034;
    const breathX = Math.sin(t * 1.15) * breathAmp;
    const breathY = Math.sin(t * 2.3) * breathAmp * 0.65;

    // Barrel heat smoke wisps after rapid fire
    this.heat *= Math.exp(-dt * 0.72);
    if (!this.triggerDown && this.heat > 0.25 && Math.random() < dt * 12) {
      this.cam.updateMatrixWorld();
      const mw = _v1.set(this.adsWanted ? 0 : 0.09, -0.09, -0.74).applyMatrix4(this.cam.matrixWorld);
      this.spawnSmokePuff(mw, 1, 0.045, 0.055);
    }
    this.recoilPitch *= Math.exp(-dt * 7.5);
    this.recoilYaw *= Math.exp(-dt * 7.5);
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    const shake = this.trauma * this.trauma;

    const bobScale = 1 - this.ads * 0.85;
    this.cam.position.set(
      this.playerPos.x,
      this.eyeY +
        this.jumpY +
        landY +
        Math.abs(Math.sin(this.bobPhase)) * 0.022 * bobScale +
        breathY * 0.6,
      this.playerPos.z,
    );

    const strafeRoll = ((this.keys.has('KeyA') ? 1 : 0) - (this.keys.has('KeyD') ? 1 : 0)) * 0.017;
    this.roll += (strafeRoll - this.roll) * Math.min(1, dt * 7);
    this.cam.rotation.set(
      this.pitch + this.recoilPitch + Math.sin(t * 47.0) * 0.012 * shake,
      this.yaw + this.recoilYaw + Math.cos(t * 53.0) * 0.012 * shake,
      this.roll,
    );

    const opticCfg = OPTIC_CONFIGS[this.opticId];
    const targetAdsPos = _v2.set(
      BASE_ADS_X,
      BASE_RECEIVER_Y + opticCfg.sightY,
      opticCfg.adsZ,
    );

    const fovZoom = opticCfg.adsFov;
    const breathFov = this.holdingBreath && this.adsWanted ? (opticCfg.hasScopeOverlay ? 2.5 : 4) : 0;
    this.cam.fov = 72 + (fovZoom - 72) * this.ads - breathFov;
    this.cam.updateProjectionMatrix();
    this.gunCam.fov = 60 + (opticCfg.gunFov - 60) * this.ads;
    this.gunCam.updateProjectionMatrix();

    // Update rifle rig locked accurately to active optic's window/tube center
    this.rig.position.copy(HIP_POS).lerp(targetAdsPos, this.ads).negate();
    this.rig.position.x += Math.cos(this.bobPhase) * 0.009 * bobScale + breathX * (1 - this.ads * 0.65);
    this.rig.position.y += -Math.abs(Math.sin(this.bobPhase)) * 0.009 * bobScale + breathY * (1 - this.ads * 0.65);
    this.rig.position.z += stepSpring(this.kz, dt);

    const swayDecay = Math.exp(-dt * 9.5);
    this.swayX *= swayDecay;
    this.swayY *= swayDecay;
    const swayMult = 1 - this.ads * 0.9;
    this.pivot.rotation.set(
      this.swayY * swayMult + stepSpring(this.kx, dt) - this.sprintBlend * 0.12,
      this.swayX * swayMult + stepSpring(this.ky, dt) + this.sprintBlend * 0.24,
      this.roll * (1 - this.ads) * 2.1 +
        this.crouchBlend * (1 - this.ads) * 0.065 +
        stepSpring(this.kr, dt),
    );
    this.pivot.position.y = landY * 0.44 * (1 - this.ads * 0.5) - this.sprintBlend * 0.036;

    // Advance AnimationMixer first, then layer live mechanical bone overrides!
    this.mixer?.update(dt);

    this.boltKick *= Math.exp(-dt * 28);
    this.triggerPull *= Math.exp(-dt * 24);
    this.selectorCurrentAngle = THREE.MathUtils.damp(
      this.selectorCurrentAngle,
      this.selectorTargetAngle,
      20,
      dt,
    );

    if (this.boneBolt && this.busy !== 'reload') {
      this.boneBolt.position.z = this.boltBaseZ - this.boltKick;
    }
    if (this.boneTrigger) {
      this.boneTrigger.rotation.x = this.triggerBaseRotX - this.triggerPull;
    }
    if (this.boneSelector && this.busy !== 'reload') {
      this.boneSelector.rotation.x = this.selectorBaseRotX + this.selectorCurrentAngle;
    }

    if (this.lensPass) {
      this.lensPass.uniforms.uTime.value = t;
    }

    this.flashLight.intensity *= Math.exp(-dt * 38);
    this.gunFlashLight.intensity *= Math.exp(-dt * 38);
    if (this.flashLight.intensity < 2.2) this.flashSprite.visible = false;

    for (const l of this.lanes) {
      const diff = l.goalZ - l.z;
      if (Math.abs(diff) > 0.005) {
        l.z += Math.sign(diff) * Math.min(Math.abs(diff), dt * 3.1);
        l.holder.position.z = l.z + l.holderOffsetZ;
        l.pivot.position.z = l.z - 0.08;
      }
      l.swingVel += (-32 * l.swing - 2.3 * l.swingVel) * dt;
      l.swing += l.swingVel * dt;
      l.pivot.rotation.x = l.swing * 0.36;
    }

    // Update bouncing bottle-necked 5.45mm brass casings & debris
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.obj.position.addScaledVector(p.vel, dt);

      if (p.isShell) {
        if (p.obj.position.y < 0.011) {
          p.obj.position.y = 0.011;
          if (
            p.vel.y < -0.55 &&
            p.obj instanceof THREE.Mesh &&
            p.obj.geometry === this.shellGeo &&
            p.bounces < 4
          ) {
            this.audio.playShellBounce(p.bounces);
            p.bounces++;
          }
          p.vel.y *= -0.36;
          p.vel.x *= 0.64;
          p.vel.z *= 0.64;
          p.angVel.multiplyScalar(0.58);
          p.obj.rotation.x = Math.PI / 2;
        } else {
          p.obj.rotation.x += p.angVel.x * dt;
          p.obj.rotation.y += p.angVel.y * dt;
          p.obj.rotation.z += p.angVel.z * dt;
        }
      } else if (p.grow > 0) {
        p.obj.scale.addScalar(p.grow * dt);
        const sm = (p.obj as THREE.Sprite).material as THREE.SpriteMaterial;
        if (sm) sm.opacity = 0.28 * (p.life / p.maxLife);
        p.vel.multiplyScalar(1 - dt * 2.1);
      }

      if (p.life <= 0) {
        this.scene.remove(p.obj);
        if (!p.isShell && p.obj instanceof THREE.Sprite) {
          p.obj.material.dispose();
        }
        this.particles.splice(i, 1);
      }
    }

    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      if (this.hitMarkerTimer <= 0) this.hitMarker = 'none';
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.lastCallout = '';
    }

    this.hudThrottleTimer += dt;
    if (this.hudThrottleTimer >= 0.1) {
      this.hudThrottleTimer = 0;
      this.pushHud();
    }
  }

  private renderFrame(): void {
    const opticCfg = OPTIC_CONFIGS[this.opticId];
    const inMagOverlay = opticCfg.hasScopeOverlay && this.ads > 0.78 && this.phase === 'playing';
    const showGun =
      !inMagOverlay &&
      (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'gameover');
    this.pivot.visible = showGun;

    if (this.bodycam && this.composer) {
      this.composer.render();
    } else {
      this.renderer.clear();
      this.renderer.render(this.scene, this.cam);
      if (showGun) {
        this.renderer.clearDepth();
        this.renderer.render(this.gunScene, this.gunCam);
      }
    }
  }

  private pushHud(): void {
    const lane = this.getActiveLane();
    const acc = computeAccuracyPct(this.shots, this.hits);
    const moveSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    let spread = computeWeaponSpread(this.ads, moveSpeed, this.heat, this.keys.has('KeyC'));
    if (this.holdingBreath && this.adsWanted) spread *= 0.45;

    this.onHud({
      phase: this.phase,
      mode: this.mode,
      lighting: this.lighting,
      loadProgress: this.loadProgress,
      loadError: this.loadError,
      pointerLocked: this.pointerLocked,
      ammo: this.ammo,
      reserve: this.reserve,
      autoFire: this.autoFire,
      reloading: this.busy === 'reload',
      ads: this.adsWanted,
      adsBlend: Number(this.ads.toFixed(3)),
      opticId: this.opticId,
      holdingBreath: this.holdingBreath && this.adsWanted,
      bodycam: this.bodycam,
      muted: this.audio.isMuted(),
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      shots: this.shots,
      hits: this.hits,
      accuracy: acc,
      activeLaneDistance: lane ? Number((lane.z - this.playerPos.z).toFixed(1)) : 0,
      activeLaneNumber: lane ? lane.index : 1,
      timeRemaining: Math.ceil(this.timeRemaining),
      hitMarker: this.hitMarker,
      spreadPx: Math.round(8 + spread * 460),
      lastCallout: this.lastCallout,
      lastCalloutTone: this.lastCalloutTone,
      rank: getPrecisionRank(acc, this.score),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearTimeout(this.drawTimeoutId);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);

    this.opticAssembly?.dispose();
    this.audio.dispose();
    this.noiseTex.dispose();
    this.smokeTex.dispose();
    this.flashTex.dispose();
    this.holeMat.dispose();
    this.holeGeo.dispose();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.chipGeo.dispose();
    this.sparkGeo.dispose();
    this.tracerGeo.dispose();
    this.chipMat.dispose();
    this.paperChipMat.dispose();
    this.sparkMat.dispose();
    this.tracerMat.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
