import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { OpticId } from './rules';

export interface OpticConfig {
  id: OpticId;
  label: string;
  shortLabel: string;
  zoomLabel: string;
  /** Center of optic window / sightline in opticMount Y (meters above Bone_043). */
  sightY: number;
  /** Eye relief camera Z offset in ADS mode. */
  adsZ: number;
  /** World camera FOV when fully ADS. */
  adsFov: number;
  /** Viewmodel camera FOV when fully ADS. */
  gunFov: number;
  /** Recoil kick multiplier during ADS (tighter = steadier sight picture). */
  adsRecoilScale: number;
  /** Uses magnified full-screen scope ring/reticle overlay when adsBlend is high. */
  hasScopeOverlay: boolean;
  /** Reticle style drawn on the overlay or 3D glass. */
  reticleKind: 'iron' | 'holo' | 'reddot' | 'acog' | 'lpvo';
}

export const OPTIC_CONFIGS: Record<OpticId, OpticConfig> = {
  iron: {
    id: 'iron',
    label: 'منظار حديدي',
    shortLabel: 'حديدي',
    zoomLabel: '1.3×',
    sightY: 0.075,
    adsZ: 0.04,
    adsFov: 50,
    gunFov: 41,
    adsRecoilScale: 0.56,
    hasScopeOverlay: false,
    reticleKind: 'iron',
  },
  holo: {
    id: 'holo',
    label: 'هولوجرافيك EXPS3',
    shortLabel: 'هولو',
    zoomLabel: '1.5×',
    sightY: 0.105,
    adsZ: 0.075,
    adsFov: 46,
    gunFov: 44,
    adsRecoilScale: 0.44,
    hasScopeOverlay: false,
    reticleKind: 'holo',
  },
  reddot: {
    id: 'reddot',
    label: 'نقطة حمراء T-2',
    shortLabel: 'نقطة حمراء',
    zoomLabel: '1.65×',
    sightY: 0.108,
    adsZ: 0.072,
    adsFov: 42,
    gunFov: 42,
    adsRecoilScale: 0.42,
    hasScopeOverlay: false,
    reticleKind: 'reddot',
  },
  acog: {
    id: 'acog',
    label: 'تكتيكي ACOG 4×',
    shortLabel: 'ACOG 4×',
    zoomLabel: '4×',
    sightY: 0.107,
    adsZ: 0.095,
    adsFov: 24,
    gunFov: 36,
    adsRecoilScale: 0.34,
    hasScopeOverlay: true,
    reticleKind: 'acog',
  },
  lpvo: {
    id: 'lpvo',
    label: 'قناص LPVO 6×',
    shortLabel: 'LPVO 6×',
    zoomLabel: '6×',
    sightY: 0.108,
    adsZ: 0.105,
    adsFov: 15,
    gunFov: 34,
    adsRecoilScale: 0.28,
    hasScopeOverlay: true,
    reticleKind: 'lpvo',
  },
};

export const OPTIC_ORDER: OpticId[] = ['iron', 'holo', 'reddot', 'acog', 'lpvo'];

/** Exact verified mount top of the B-13 Picatinny rail above Bone_043. */
const RAIL_TOP_Y = 0.0735;
const RAIL_CENTER_Z = -0.042;
const CENTER_X = 0.0;

function createHoloReticleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Subtle soft glow + crisp 65-MOA EOTech holographic ring
  const drawRing = (stroke: string, width: number, blur = 0) => {
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    if (blur > 0) ctx.filter = `blur(${blur}px)`;
    ctx.beginPath();
    ctx.arc(128, 128, 66, 0, Math.PI * 2);
    ctx.stroke();

    // 4 cardinal hash ticks (12, 3, 6, 9 o'clock)
    ctx.beginPath();
    ctx.moveTo(128, 48);
    ctx.lineTo(128, 68);
    ctx.moveTo(128, 188);
    ctx.lineTo(128, 208);
    ctx.moveTo(48, 128);
    ctx.lineTo(68, 128);
    ctx.moveTo(188, 128);
    ctx.lineTo(208, 128);
    ctx.stroke();
    ctx.restore();
  };

  drawRing('rgba(255,40,30,0.45)', 9, 4);
  drawRing('rgba(255,62,48,0.96)', 3.2, 0);

  // Center 1-MOA dot
  ctx.save();
  ctx.filter = 'blur(2.5px)';
  ctx.fillStyle = 'rgba(255,40,25,0.75)';
  ctx.beginPath();
  ctx.arc(128, 128, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#ff6a55';
  ctx.beginPath();
  ctx.arc(128, 128, 3.6, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRedDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 24);
  grad.addColorStop(0, 'rgba(255,95,70,1)');
  grad.addColorStop(0.22, 'rgba(255,32,22,0.95)');
  grad.addColorStop(0.45, 'rgba(255,20,16,0.35)');
  grad.addColorStop(1, 'rgba(255,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 24, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffe6df';
  ctx.beginPath();
  ctx.arc(64, 64, 3.0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds an authentic AK B-13 side-dovetail Picatinny rail bracket that wraps
 * the left side of the AKS-74U receiver and provides a MIL-STD-1913 top rail.
 */
function buildPicatinnyRail(metalDark: THREE.MeshStandardMaterial, metalEdge: THREE.MeshStandardMaterial): THREE.Group {
  const rail = new THREE.Group();
  rail.name = 'B13_Picatinny_Rail';

  // Left-side dovetail clamp bar
  const sideBar = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.048, 0.118), metalDark);
  sideBar.position.set(-0.0205, 0.041, RAIL_CENTER_Z + 0.005);
  rail.add(sideBar);

  // Lower dovetail locking block
  const clampBlock = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.015, 0.068), metalEdge);
  clampBlock.position.set(-0.022, 0.025, RAIL_CENTER_Z + 0.01);
  rail.add(clampBlock);

  // Quick-detach throw lever
  const qdLever = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.008, 0.036), metalEdge);
  qdLever.position.set(-0.0265, 0.025, RAIL_CENTER_Z - 0.004);
  rail.add(qdLever);

  // Angled upper riser arm spanning over dust cover
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.007, 0.095), metalDark);
  arm.position.set(-0.011, 0.0655, RAIL_CENTER_Z + 0.002);
  rail.add(arm);

  // Top Picatinny rail spine
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.0212, 0.005, 0.128), metalDark);
  spine.position.set(CENTER_X, 0.0695, RAIL_CENTER_Z);
  rail.add(spine);

  // Individual MIL-STD-1913 recoil lugs (12 crisp slots!)
  const lugGeo = new THREE.BoxGeometry(0.0216, 0.0038, 0.0054);
  for (let i = 0; i < 12; i++) {
    const lug = new THREE.Mesh(lugGeo, metalEdge);
    lug.position.set(CENTER_X, RAIL_TOP_Y - 0.0018, RAIL_CENTER_Z - 0.056 + i * 0.0102);
    rail.add(lug);
  }

  return rail;
}

/**
 * Builds a rounded beveled rectangular hollow shroud (EOTech EXPS3 protective hood).
 */
function buildRoundedFrame(
  outerW: number,
  outerH: number,
  innerW: number,
  innerH: number,
  depth: number,
  outerR: number,
  innerR: number,
  mat: THREE.Material,
): THREE.Mesh {
  const shape = new THREE.Shape();
  const hw = outerW / 2;
  const hh = outerH / 2;
  shape.moveTo(-hw + outerR, -hh);
  shape.lineTo(hw - outerR, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + outerR);
  shape.lineTo(hw, hh - outerR);
  shape.quadraticCurveTo(hw, hh, hw - outerR, hh);
  shape.lineTo(-hw + outerR, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - outerR);
  shape.lineTo(-hw, -hh + outerR);
  shape.quadraticCurveTo(-hw, -hh, -hw + outerR, -hh);

  const hole = new THREE.Path();
  const ihw = innerW / 2;
  const ihh = innerH / 2;
  hole.moveTo(-ihw + innerR, -ihh);
  hole.lineTo(-ihw + innerR, ihh);
  hole.quadraticCurveTo(-ihw, ihh, -ihw, ihh - innerR);
  hole.lineTo(-ihw, -ihh + innerR);
  hole.quadraticCurveTo(-ihw, -ihh, -ihw + innerR, -ihh);
  hole.lineTo(ihw - innerR, -ihh);
  hole.quadraticCurveTo(ihw, -ihh, ihw, -ihh + innerR);
  hole.lineTo(ihw, ihh - innerR);
  hole.quadraticCurveTo(ihw, ihh, ihw - innerR, ihh);
  hole.lineTo(-ihw + innerR, ihh);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0012,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.center();
  return new THREE.Mesh(geo, mat);
}

/**
 * 1) EOTech EXPS3 Holographic Sight (wide hollow armored window + AR glass + floating 65-MOA reticle).
 */
function buildHoloOptic(
  anodized: THREE.MeshStandardMaterial,
  polymer: THREE.MeshStandardMaterial,
  steel: THREE.MeshStandardMaterial,
  holoTex: THREE.CanvasTexture,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Optic_EOTech_EXPS3';
  const zPos = RAIL_CENTER_Z + 0.004;
  const winY = OPTIC_CONFIGS.holo.sightY;

  // QD riser base clamped flush on Picatinny rail
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.0155, 0.072), anodized);
  base.position.set(0, RAIL_TOP_Y + 0.0075, zPos);
  g.add(base);

  // Forward battery compartment (classic EXPS3 horizontal cylinder!)
  const battery = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0105, 0.0105, 0.044, 16),
    polymer,
  );
  battery.rotation.z = Math.PI / 2;
  battery.position.set(0, RAIL_TOP_Y + 0.0155, zPos - 0.042);
  g.add(battery);

  const battCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0112, 0.0112, 0.0045, 16),
    steel,
  );
  battCap.rotation.z = Math.PI / 2;
  battCap.position.set(0.0235, RAIL_TOP_Y + 0.0155, zPos - 0.042);
  g.add(battCap);

  // Lower polymer chassis deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.0065, 0.056), polymer);
  deck.position.set(0, winY - 0.0185, zPos);
  g.add(deck);

  // Protective outer aluminum hood (thick, beveled, crystal-clear open window!)
  const hood = buildRoundedFrame(0.044, 0.036, 0.033, 0.025, 0.044, 0.006, 0.0035, anodized);
  hood.position.set(0, winY, zPos);
  g.add(hood);

  // Inner matte polymer bezel around glass
  const innerBezel = buildRoundedFrame(0.034, 0.026, 0.029, 0.022, 0.04, 0.0035, 0.0025, polymer);
  innerBezel.position.set(0, winY, zPos);
  g.add(innerBezel);

  // Left-side brightness control buttons (EXPS3 signature!)
  const btnGeo = new THREE.BoxGeometry(0.003, 0.006, 0.007);
  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(btnGeo, polymer);
    btn.position.set(-0.0225, winY - 0.004, zPos - 0.008 + i * 0.0085);
    g.add(btn);
  }

  // Right-side windage & elevation recessed screws
  const screwGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.004, 12);
  const s1 = new THREE.Mesh(screwGeo, steel);
  s1.rotation.z = Math.PI / 2;
  s1.position.set(0.0225, winY - 0.003, zPos - 0.007);
  const s2 = s1.clone();
  s2.position.set(0.0225, winY - 0.003, zPos + 0.008);
  g.add(s1, s2);

  // Multi-coated faint amber/emerald AR glass lens
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x88d4c8,
    metalness: 0.15,
    roughness: 0.05,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    reflectivity: 0.9,
    side: THREE.DoubleSide,
  });
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.029, 0.022), lensMat);
  lens.position.set(0, winY, zPos - 0.011);
  g.add(lens);

  // Floating collimated 65-MOA holographic reticle right on the glass plane
  const retMat = new THREE.MeshBasicMaterial({
    map: holoTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xff5a42,
    side: THREE.DoubleSide,
  });
  const ret = new THREE.Mesh(new THREE.PlaneGeometry(0.0185, 0.0185), retMat);
  ret.position.set(0, winY, zPos - 0.006);
  g.add(ret);

  // QD lever on left side of base
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.008, 0.026), steel);
  lever.position.set(-0.018, RAIL_TOP_Y + 0.007, zPos + 0.008);
  g.add(lever);

  return g;
}

/**
 * 2) Aimpoint Micro T-2 Red Dot (sleek anodized tubular body + lower-1/3 riser + sapphire AR glass + 2-MOA dot).
 */
function buildRedDotOptic(
  anodized: THREE.MeshStandardMaterial,
  steel: THREE.MeshStandardMaterial,
  brassAccent: THREE.MeshStandardMaterial,
  dotTex: THREE.CanvasTexture,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Optic_Aimpoint_T2';
  const zPos = RAIL_CENTER_Z - 0.002;
  const tubeY = OPTIC_CONFIGS.reddot.sightY;

  // Skeletonized machined lower-1/3 riser mount
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.044), anodized);
  clamp.position.set(0, RAIL_TOP_Y + 0.004, zPos);
  g.add(clamp);

  const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.0065, 0.016, 0.032), anodized);
  pillarL.position.set(-0.0075, RAIL_TOP_Y + 0.014, zPos);
  const pillarR = pillarL.clone();
  pillarR.position.x = 0.0075;
  g.add(pillarL, pillarR);

  // Locking cross-bolt
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.031, 10), steel);
  bolt.rotation.z = Math.PI / 2;
  bolt.position.set(0, RAIL_TOP_Y + 0.0045, zPos);
  g.add(bolt);

  // Hollow machined cylindrical aluminum optic tube (LatheGeometry = smooth circular open bore!)
  const rIn = 0.0138;
  const rOut = 0.0172;
  const halfLen = 0.026;
  const pts = [
    new THREE.Vector2(rIn, -halfLen),
    new THREE.Vector2(rOut + 0.001, -halfLen),
    new THREE.Vector2(rOut + 0.001, -halfLen + 0.006),
    new THREE.Vector2(rOut, -halfLen + 0.007),
    new THREE.Vector2(rOut, halfLen - 0.007),
    new THREE.Vector2(rOut + 0.0014, halfLen - 0.0055),
    new THREE.Vector2(rOut + 0.0014, halfLen),
    new THREE.Vector2(rIn, halfLen),
    new THREE.Vector2(rIn, -halfLen),
  ];
  const tubeGeo = new THREE.LatheGeometry(pts, 28);
  tubeGeo.rotateX(Math.PI / 2);
  const tube = new THREE.Mesh(tubeGeo, anodized);
  tube.position.set(0, tubeY, zPos);
  g.add(tube);

  // Elevated knurled turret caps (top elevation + right windage)
  const capGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 0.008, 16);
  const topTurret = new THREE.Mesh(capGeo, anodized);
  topTurret.position.set(0, tubeY + rOut + 0.003, zPos - 0.001);
  g.add(topTurret);

  const sideTurret = new THREE.Mesh(capGeo, anodized);
  sideTurret.rotation.z = Math.PI / 2;
  sideTurret.position.set(rOut + 0.003, tubeY, zPos - 0.001);
  g.add(sideTurret);

  // Signature brightness dial on rear-right (brass/bronze ring trim)
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.007, 16), steel);
  dial.rotation.z = Math.PI / 2;
  dial.position.set(rOut + 0.002, tubeY + 0.004, zPos + 0.013);
  const dialRing = new THREE.Mesh(new THREE.TorusGeometry(0.0068, 0.001, 8, 16), brassAccent);
  dialRing.rotation.y = Math.PI / 2;
  dialRing.position.set(rOut + 0.0055, tubeY + 0.004, zPos + 0.013);
  g.add(dial, dialRing);

  // Sapphire AR-coated lens glass
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x5ea8ff,
    metalness: 0.18,
    roughness: 0.04,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    reflectivity: 0.95,
    side: THREE.DoubleSide,
  });
  const lens = new THREE.Mesh(new THREE.CircleGeometry(rIn - 0.0004, 24), lensMat);
  lens.position.set(0, tubeY, zPos - 0.004);
  g.add(lens);

  // Razor-sharp 2-MOA crimson red dot
  const retMat = new THREE.MeshBasicMaterial({
    map: dotTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xff4538,
    side: THREE.DoubleSide,
  });
  const ret = new THREE.Mesh(new THREE.PlaneGeometry(0.011, 0.011), retMat);
  ret.position.set(0, tubeY, zPos);
  g.add(ret);

  return g;
}

/**
 * Helper to normalize a downloaded CC0 GLB scope tube so its bore aligns along Z
 * (`-Z` forward, `+Y` up) and fits exact real-world tactical meter dimensions.
 */
function prepareGlbScopeBody(
  scene: THREE.Group,
  targetLengthMeters: number,
  bodyMat: THREE.MeshStandardMaterial,
  ringMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const wrap = new THREE.Group();
  const inner = scene.clone(true);

  inner.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const m = obj as THREE.Mesh;
    // Hide solid Glass end-caps so the hollow downloaded bore stays 100% open & clear!
    if (/glass/i.test(m.name)) {
      m.visible = false;
      return;
    }
    if (/darkmetal/i.test(m.name)) {
      m.material = ringMat;
    } else {
      m.material = bodyMat;
    }
    m.castShadow = false;
    m.receiveShadow = false;
  });

  // Downloaded q1/q3 GLBs run along X (-1..+1); rotate +90deg Y so bore runs along Z!
  inner.rotation.y = Math.PI / 2;
  inner.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = targetLengthMeters / Math.max(size.z, 0.001);

  inner.scale.setScalar(scale);
  inner.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  wrap.add(inner);
  return wrap;
}

/**
 * 3) Trijicon ACOG TA31 4× Combat Optic (built on downloaded `optic_acog.glb` + iconic glowing red fiber-optic rod).
 */
function buildAcogOptic(
  acogGlb: THREE.Group | null,
  anodized: THREE.MeshStandardMaterial,
  steel: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Optic_ACOG_4x';
  const zPos = RAIL_CENTER_Z + 0.01;
  const tubeY = OPTIC_CONFIGS.acog.sightY;

  // Dual thumb-screw forged base
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.019, 0.072), anodized);
  base.position.set(0, RAIL_TOP_Y + 0.0095, zPos);
  g.add(base);

  for (const dz of [-0.018, 0.018]) {
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 6), steel);
    nut.rotation.z = Math.PI / 2;
    nut.position.set(0, RAIL_TOP_Y + 0.0085, zPos + dz);
    g.add(nut);
  }

  if (acogGlb) {
    const glbBody = prepareGlbScopeBody(acogGlb, 0.132, anodized, steel);
    glbBody.position.set(0, tubeY, zPos);
    g.add(glbBody);
  } else {
    // Fallback hollow tube if GLB somehow fails to load
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.016, 0.125, 24, 1, true),
      anodized,
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, tubeY, zPos);
    g.add(tube);
  }

  // Signature glowing red fiber-optic collector rod on the top spine!
  const fiberMat = new THREE.MeshStandardMaterial({
    color: 0xff3b2f,
    emissive: new THREE.Color(0xff2a1e),
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.1,
  });
  const fiberTube = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.072, 12), fiberMat);
  fiberTube.rotation.x = Math.PI / 2;
  fiberTube.position.set(0, tubeY + 0.0225, zPos - 0.004);
  g.add(fiberTube);

  const fiberPostF = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.01, 0.008), anodized);
  fiberPostF.position.set(0, tubeY + 0.0195, zPos - 0.038);
  const fiberPostR = fiberPostF.clone();
  fiberPostR.position.z = zPos + 0.03;
  g.add(fiberPostF, fiberPostR);

  // Protective armored turret caps
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.006, 0.008, 12), steel);
  turret.position.set(0, tubeY + 0.018, zPos + 0.004);
  const turretR = turret.clone();
  turretR.rotation.z = Math.PI / 2;
  turretR.position.set(0.019, tubeY, zPos + 0.004);
  g.add(turret, turretR);

  // Coated emerald objective glass inside front bezel
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x3ec688,
    metalness: 0.25,
    roughness: 0.04,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    reflectivity: 0.95,
    side: THREE.DoubleSide,
  });
  const frontLens = new THREE.Mesh(new THREE.CircleGeometry(0.013, 24), lensMat);
  frontLens.position.set(0, tubeY, zPos - 0.056);
  g.add(frontLens);

  return g;
}

/**
 * 4) Vortex Razor LPVO 1-6× Variable Sniper Scope (built on downloaded `optic_lpvo.glb` + tactical bronze finish + throw lever).
 */
function buildLpvoOptic(
  lpvoGlb: THREE.Group | null,
  bronzeMat: THREE.MeshStandardMaterial,
  anodized: THREE.MeshStandardMaterial,
  steel: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Optic_LPVO_6x';
  const zPos = RAIL_CENTER_Z + 0.008;
  const tubeY = OPTIC_CONFIGS.lpvo.sightY;

  // Dual cantilever matte-black scope mount base
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.012, 0.088), anodized);
  bridge.position.set(0, RAIL_TOP_Y + 0.006, zPos);
  g.add(bridge);

  for (const dz of [-0.032, 0.032]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0165, 0.0038, 10, 24), anodized);
    ring.position.set(0, tubeY, zPos + dz);
    g.add(ring);

    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.016, 0.014), anodized);
    riser.position.set(0, RAIL_TOP_Y + 0.018, zPos + dz);
    g.add(riser);
  }

  if (lpvoGlb) {
    const glbBody = prepareGlbScopeBody(lpvoGlb, 0.215, bronzeMat, anodized);
    glbBody.position.set(0, tubeY, zPos);
    g.add(glbBody);
  } else {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.0145, 0.205, 24, 1, true),
      bronzeMat,
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, tubeY, zPos);
    g.add(tube);
  }

  // Precision exposed target turrets (elevation + windage + parallax)
  const elev = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.013, 18), steel);
  elev.position.set(0, tubeY + 0.021, zPos);
  const wind = elev.clone();
  wind.rotation.z = Math.PI / 2;
  wind.position.set(0.021, tubeY, zPos);
  g.add(elev, wind);

  // Magnification ring + tactical throw lever
  const magRing = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0028, 10, 24), anodized);
  magRing.position.set(0, tubeY, zPos + 0.058);
  const throwLever = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.018, 0.006), bronzeMat);
  throwLever.position.set(-0.013, tubeY + 0.018, zPos + 0.058);
  throwLever.rotation.z = 0.6;
  g.add(magRing, throwLever);

  // Deep sapphire multi-coated objective lens
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x4b92ff,
    metalness: 0.28,
    roughness: 0.04,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    reflectivity: 0.96,
    side: THREE.DoubleSide,
  });
  const frontLens = new THREE.Mesh(new THREE.CircleGeometry(0.0145, 24), lensMat);
  frontLens.position.set(0, tubeY, zPos - 0.098);
  g.add(frontLens);

  return g;
}

export interface OpticAssembly {
  mountRoot: THREE.Group;
  setOptic: (id: OpticId) => void;
  dispose: () => void;
}

/**
 * Loads the real downloaded CC0 scope GLBs (`/models/optics/optic_acog.glb`, `/models/optics/optic_lpvo.glb`),
 * builds the B-13 Picatinny rail + 4 professional optic assemblies, and locks them
 * directly onto the AKS-74U receiver bone (`Bone_043`).
 */
export async function attachOpticsToReceiver(boneReceiver: THREE.Object3D): Promise<OpticAssembly> {
  const loader = new GLTFLoader();
  let acogGlb: THREE.Group | null = null;
  let lpvoGlb: THREE.Group | null = null;

  try {
    const [a, l] = await Promise.all([
      loader.loadAsync('/models/optics/optic_acog.glb'),
      loader.loadAsync('/models/optics/optic_lpvo.glb'),
    ]);
    acogGlb = a.scene;
    lpvoGlb = l.scene;
  } catch (err) {
    console.warn('Optional optic GLB fallback active:', err);
  }

  // Exact orthonormal basis matching Bone_043 local space -> standard (+X right, +Y up, -Z forward)
  const mountRoot = new THREE.Group();
  mountRoot.name = 'AKS74U_Optic_Mount';
  mountRoot.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, -1, 0),
    ),
  );
  boneReceiver.add(mountRoot);

  // Shared high-grade PBR weapon optic materials
  const anodized = new THREE.MeshStandardMaterial({
    color: 0x1a1d22,
    metalness: 0.78,
    roughness: 0.34,
  });
  const polymer = new THREE.MeshStandardMaterial({
    color: 0x141619,
    metalness: 0.12,
    roughness: 0.68,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: 0x5c626b,
    metalness: 0.9,
    roughness: 0.28,
  });
  const brassAccent = new THREE.MeshStandardMaterial({
    color: 0xb58d46,
    metalness: 0.92,
    roughness: 0.26,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0x6b5336,
    metalness: 0.82,
    roughness: 0.32,
  });

  const holoTex = createHoloReticleTexture();
  const dotTex = createRedDotTexture();

  const rail = buildPicatinnyRail(anodized, steel);
  const holo = buildHoloOptic(anodized, polymer, steel, holoTex);
  const reddot = buildRedDotOptic(anodized, steel, brassAccent, dotTex);
  const acog = buildAcogOptic(acogGlb, anodized, steel);
  const lpvo = buildLpvoOptic(lpvoGlb, bronzeMat, anodized, steel);

  mountRoot.add(rail, holo, reddot, acog, lpvo);

  const map: Record<OpticId, THREE.Group | null> = {
    iron: null,
    holo,
    reddot,
    acog,
    lpvo,
  };

  const setOptic = (id: OpticId) => {
    rail.visible = id !== 'iron';
    for (const k of OPTIC_ORDER) {
      const grp = map[k];
      if (grp) grp.visible = k === id;
    }
  };

  setOptic('iron');

  const dispose = () => {
    boneReceiver.remove(mountRoot);
    holoTex.dispose();
    dotTex.dispose();
    anodized.dispose();
    polymer.dispose();
    steel.dispose();
    brassAccent.dispose();
    bronzeMat.dispose();
  };

  return { mountRoot, setOptic, dispose };
}
