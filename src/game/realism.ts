import * as THREE from 'three';
import type { LightingPreset } from './rules';

/**
 * High-performance photorealistic material calibration for shooting_range.glb
 * and ak74u.glb.
 *
 * Uses native Three.js PBR properties + real baked interior CubeCamera PMREM
 * reflections + lightweight 1-tap procedural roughness/bump maps (no costly
 * 6-tap fragment triplanar shaders or heavy RectAreaLight LTC lookups) so
 * visuals look razor-sharp and realistic while running silky smooth on any GPU.
 */

interface PbrCalibration {
  pattern: RegExp;
  roughness: number;
  metalness?: number;
  envMapIntensity: number;
  bumpScale?: number;
  tintHex?: number;
  useDetailMap?: boolean;
}

const RANGE_CALIBRATION: PbrCalibration[] = [
  // Sealed semi-gloss tactical concrete floor — reflects overhead LED panels crisply
  { pattern: /floor/i, roughness: 0.3, metalness: 0.08, envMapIntensity: 1.35, bumpScale: 0.008, useDetailMap: true },
  // Acoustic ceiling tiles — soft matte texture
  { pattern: /tile/i, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.45, bumpScale: 0.012, useDetailMap: true },
  // Brushed chrome target rails & door handles — crisp mirror-metal reflections
  { pattern: /chrome|rail|handle/i, roughness: 0.16, metalness: 1.0, envMapIntensity: 1.75 },
  // Matte concrete walls, ballistic backstop & outer shell — deep natural contrast
  { pattern: /wall|outer|ceiling/i, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.48, bumpScale: 0.014, useDetailMap: true },
  // Shooting bay divider booths & bench counters — subtle satin dark composite
  { pattern: /counter|divider|door/i, roughness: 0.38, metalness: 0.12, envMapIntensity: 0.92, bumpScale: 0.005, useDetailMap: true },
  // Hardware trim & switches
  { pattern: /gray|black|button/i, roughness: 0.48, metalness: 0.18, envMapIntensity: 0.85 },
  // Rubberized backstop / lane mats
  { pattern: /rubber/i, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3, bumpScale: 0.015, useDetailMap: true },
];

const WEAPON_CALIBRATION: PbrCalibration[] = [
  // Oiled blued-steel AKS-74U receiver, dust cover & barrel
  { pattern: /krinkov/i, roughness: 0.28, metalness: 0.88, envMapIntensity: 1.55, bumpScale: 0.003 },
  // Ribbed bakelite / polymer magazine
  { pattern: /magazine/i, roughness: 0.44, metalness: 0.14, envMapIntensity: 1.0 },
  // Tactical uniform sleeves & hands (warm matte fabric/skin separation)
  { pattern: /ch08/i, roughness: 0.72, metalness: 0.02, envMapIntensity: 0.62 },
];

function configureAniso(mat: THREE.MeshStandardMaterial, aniso: number): void {
  if (mat.map) mat.map.anisotropy = aniso;
  if (mat.normalMap) mat.normalMap.anisotropy = aniso;
  if (mat.roughnessMap) mat.roughnessMap.anisotropy = aniso;
}

export function enhanceRangeMaterials(
  root: THREE.Object3D,
  detailTex: THREE.Texture,
  maxAnisotropy: number,
): THREE.MeshStandardMaterial[] {
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const seen = new Set<THREE.Material>();
  const aniso = Math.min(8, maxAnisotropy);

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!mat || seen.has(mat)) return;
    seen.add(mat);

    configureAniso(mat, aniso);

    if (/small.?led/i.test(mat.name)) {
      mat.emissive.set(0xfff0d4);
      mat.emissiveIntensity = 3.6;
      emissiveMaterials.push(mat);
      return;
    }

    if (/glass/i.test(mat.name)) {
      mat.roughness = 0.06;
      mat.metalness = 0.12;
      mat.envMapIntensity = 1.9;
      return;
    }

    const cal = RANGE_CALIBRATION.find((c) => c.pattern.test(mat.name));
    if (!cal) return;

    mat.roughness = cal.roughness;
    if (cal.metalness !== undefined) mat.metalness = cal.metalness;
    mat.envMapIntensity = cal.envMapIntensity;

    // Bind lightweight single-tap procedural micro-detail bumpMap only when artist didn't supply one
    if (cal.useDetailMap && !mat.normalMap && !mat.bumpMap) {
      mat.bumpMap = detailTex;
      mat.bumpScale = cal.bumpScale ?? 0.008;
    }
    if (cal.useDetailMap && !mat.roughnessMap) {
      mat.roughnessMap = detailTex;
    }
    mat.needsUpdate = true;
  });

  return emissiveMaterials;
}

export function enhanceWeaponMaterials(
  root: THREE.Object3D,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): void {
  const seen = new Set<THREE.Material>();
  const aniso = Math.min(8, maxAnisotropy);

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.frustumCulled = false;
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = !isSoftwareGl;

    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mat || seen.has(mat)) return;
    seen.add(mat);

    configureAniso(mat, aniso);

    const cal = WEAPON_CALIBRATION.find((c) => c.pattern.test(mat.name));
    if (cal) {
      mat.roughness = cal.roughness;
      if (cal.metalness !== undefined) mat.metalness = cal.metalness;
      mat.envMapIntensity = cal.envMapIntensity;
    } else {
      mat.envMapIntensity = 1.15;
    }
    mat.needsUpdate = true;
  });
}

export interface RangeLightRig {
  hemi: THREE.HemisphereLight;
  spots: THREE.SpotLight[];
  panelMeshes: THREE.Mesh[];
  volumetricCones: THREE.Mesh[];
  gunKey: THREE.DirectionalLight;
  gunHemi: THREE.HemisphereLight;
  gunRim: THREE.DirectionalLight;
  ledMaterials: THREE.MeshStandardMaterial[];
}

function createVolumetricBeamMaterial(colorHex: number, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(abs(dot(normalize(vNormalView), viewDir)), 2.5);
        float vFade = smoothstep(0.0, 0.78, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        gl_FragColor = vec4(uColor, fresnel * vFade * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

export function createLightPanelsAndCones(
  scene: THREE.Scene,
  rangeRoot: THREE.Object3D,
): {
  panelMeshes: THREE.Mesh[];
  volumetricCones: THREE.Mesh[];
} {
  const panelMeshes: THREE.Mesh[] = [];
  const volumetricCones: THREE.Mesh[] = [];

  const up = new THREE.Vector3(0, 1, 0);
  const ray = new THREE.Raycaster();
  const panelGeo = new THREE.PlaneGeometry(1.5, 0.34);
  const coneGeo = new THREE.ConeGeometry(2.1, 2.85, 22, 1, true);
  coneGeo.translate(0, -1.425, 0);

  const panelPositions: Array<[number, number]> = [
    [-4.2, -6.2],
    [0.0, -6.2],
    [4.2, -6.2],
    [-4.2, 0.2],
    [4.2, 0.2],
    [-4.2, 5.6],
    [4.2, 5.6],
  ];

  for (const [x, z] of panelPositions) {
    ray.set(new THREE.Vector3(x, 1.8, z), up);
    const hit = ray.intersectObject(rangeRoot, true)[0];
    const y = hit ? hit.point.y - 0.025 : 2.88;

    const panelMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.0, 0.94, 0.84),
    });
    const mesh = new THREE.Mesh(panelGeo, panelMat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = Math.PI / 2;
    scene.add(mesh);
    panelMeshes.push(mesh);

    const cone = new THREE.Mesh(coneGeo, createVolumetricBeamMaterial(0xffe6bf, 0.055));
    cone.position.set(x, y, z);
    scene.add(cone);
    volumetricCones.push(cone);
  }

  return { panelMeshes, volumetricCones };
}

export function applyLightingPreset(
  preset: LightingPreset,
  scene: THREE.Scene,
  gunScene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  rig: RangeLightRig,
): void {
  const setCone = (c: THREE.Mesh, hex: number, opacity: number) => {
    const m = c.material as THREE.ShaderMaterial;
    if (m.uniforms?.uColor) {
      m.uniforms.uColor.value.set(hex);
      m.uniforms.uOpacity.value = opacity;
    }
  };

  if (preset === 'warm') {
    renderer.toneMappingExposure = 1.02;
    scene.background = new THREE.Color(0x090a0d);
    scene.fog = new THREE.FogExp2(0x0a0b0e, 0.024);
    scene.environmentIntensity = 0.45;
    gunScene.environmentIntensity = 1.2;

    rig.hemi.color.set(0xd2e0f7);
    rig.hemi.groundColor.set(0x281e15);
    rig.hemi.intensity = 0.19;

    rig.spots.forEach((s) => {
      s.color.set(0xffebd0);
      s.intensity = 38;
    });
    rig.panelMeshes.forEach((m) => {
      (m.material as THREE.MeshBasicMaterial).color.setRGB(1.0, 0.94, 0.82);
    });
    rig.volumetricCones.forEach((c) => setCone(c, 0xffe4b8, 0.055));
    rig.ledMaterials.forEach((m) => {
      m.emissive.set(0xffedd0);
      m.emissiveIntensity = 3.8;
    });
    rig.gunKey.color.set(0xffedd4);
    rig.gunKey.intensity = 1.95;
    rig.gunHemi.color.set(0xc8d8f0);
    rig.gunHemi.groundColor.set(0x281e16);
    rig.gunHemi.intensity = 0.54;
    rig.gunRim.color.set(0x88b4f4);
    rig.gunRim.intensity = 0.92;
  } else if (preset === 'tactical') {
    renderer.toneMappingExposure = 1.06;
    scene.background = new THREE.Color(0x070a0f);
    scene.fog = new THREE.FogExp2(0x090d14, 0.026);
    scene.environmentIntensity = 0.5;
    gunScene.environmentIntensity = 1.25;

    rig.hemi.color.set(0xaecbff);
    rig.hemi.groundColor.set(0x181e28);
    rig.hemi.intensity = 0.24;

    rig.spots.forEach((s) => {
      s.color.set(0xd6e8ff);
      s.intensity = 42;
    });
    rig.panelMeshes.forEach((m) => {
      (m.material as THREE.MeshBasicMaterial).color.setRGB(0.84, 0.92, 1.0);
    });
    rig.volumetricCones.forEach((c) => setCone(c, 0xbcd8ff, 0.06));
    rig.ledMaterials.forEach((m) => {
      m.emissive.set(0xd2e6ff);
      m.emissiveIntensity = 4.0;
    });
    rig.gunKey.color.set(0xdcebff);
    rig.gunKey.intensity = 2.0;
    rig.gunHemi.color.set(0xb2ccf0);
    rig.gunHemi.groundColor.set(0x1a222c);
    rig.gunHemi.intensity = 0.58;
    rig.gunRim.color.set(0xffcf94);
    rig.gunRim.intensity = 0.85;
  } else {
    // Low-light tactical night range
    renderer.toneMappingExposure = 0.96;
    scene.background = new THREE.Color(0x040507);
    scene.fog = new THREE.FogExp2(0x05070b, 0.038);
    scene.environmentIntensity = 0.28;
    gunScene.environmentIntensity = 0.78;

    rig.hemi.color.set(0x465d80);
    rig.hemi.groundColor.set(0x140e0b);
    rig.hemi.intensity = 0.16;

    rig.spots.forEach((s, idx) => {
      s.color.set(idx < 2 ? 0xffa442 : 0x6c96cc);
      s.intensity = idx < 2 ? 26 : 16;
    });
    rig.panelMeshes.forEach((m, idx) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      if (idx < 3) mat.color.setRGB(1.0, 0.62, 0.28);
      else mat.color.setRGB(0.45, 0.68, 0.95);
    });
    rig.volumetricCones.forEach((c, idx) =>
      setCone(c, idx < 3 ? 0xffa442 : 0x6292cc, 0.072),
    );
    rig.ledMaterials.forEach((m) => {
      m.emissive.set(0xffa94d);
      m.emissiveIntensity = 2.8;
    });
    rig.gunKey.color.set(0xffcb90);
    rig.gunKey.intensity = 1.35;
    rig.gunHemi.color.set(0x5d7ca8);
    rig.gunHemi.groundColor.set(0x150f0c);
    rig.gunHemi.intensity = 0.36;
    rig.gunRim.color.set(0x528cd0);
    rig.gunRim.intensity = 0.98;
  }

  // Request one static shadow bake when lighting changes
  renderer.shadowMap.needsUpdate = true;
}

export function bakeInteriorEnvironmentProbe(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  position: THREE.Vector3,
): THREE.Texture {
  const cubeRT = new THREE.WebGLCubeRenderTarget(128, {
    type: THREE.HalfFloatType,
  });
  const cubeCam = new THREE.CubeCamera(0.08, 40, cubeRT);
  const pmrem = new THREE.PMREMGenerator(renderer);
  cubeCam.position.copy(position);
  cubeCam.update(renderer, scene);
  const envTex = pmrem.fromCubemap(cubeRT.texture).texture;
  cubeRT.dispose();
  pmrem.dispose();
  return envTex;
}

export function createDustMotes(scene: THREE.Scene, smokeTex: THREE.Texture): THREE.Points {
  const count = 320;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 16.0;
    positions[i * 3 + 1] = 0.3 + Math.random() * 2.5;
    positions[i * 3 + 2] = -7.2 + Math.random() * 14.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    map: smokeTex,
    size: 0.024,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xfff3de,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return pts;
}

export const BodycamLensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uPixel: { value: new THREE.Vector2(0.001, 0.001) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uPixel;
    varying vec2 vUv;

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 uv = 0.5 + c * (1.0 + 0.2 * r2) / 1.1;
      vec2 ca = c * r2 * 0.01;
      vec3 col = vec3(
        texture2D(tDiffuse, uv + ca).r,
        texture2D(tDiffuse, uv).g,
        texture2D(tDiffuse, uv - ca).b
      );
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(lum), col, 0.86);
      col = (col - 0.5) * 1.08 + 0.5;
      float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 73.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += grain * 0.03 * (1.0 - lum * 0.5);
      col *= 1.0 - r2 * 0.55;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
