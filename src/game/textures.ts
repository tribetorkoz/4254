import * as THREE from 'three';

/**
 * Generates a tileable 3-channel multi-octave fractal noise DataTexture
 * used for world-space triplanar PBR micro-detail (albedo variation,
 * roughness breakup, and screen-space normal bumps).
 */
export function createNoiseDetailTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);

  const hash = (x: number, y: number, seed: number): number => {
    const v = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return v - Math.floor(v);
  };

  const valueNoise = (u: number, v: number, period: number, seed: number): number => {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const q = (mx: number, my: number) =>
      hash(((ix + mx) % period + period) % period, ((iy + my) % period + period) % period, seed);
    return (
      (q(0, 0) * (1 - sx) + q(1, 0) * sx) * (1 - sy) +
      (q(0, 1) * (1 - sx) + q(1, 1) * sx) * sy
    );
  };

  const fbm = (u: number, v: number, basePeriod: number, seed: number): number =>
    valueNoise(u, v, basePeriod, seed) * 0.5 +
    valueNoise(u, v, basePeriod * 2, seed + 1) * 0.25 +
    valueNoise(u, v, basePeriod * 4, seed + 2) * 0.15 +
    valueNoise(u, v, basePeriod * 8, seed + 3) * 0.1;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(fbm(u, v, 4, 0) * 255); // R: macro grime/variation
      data[idx + 1] = Math.round(fbm(u, v, 16, 5) * 255); // G: medium grain/concrete pores
      data[idx + 2] = Math.round(valueNoise(u, v, 128, 11) * 255); // B: fine micro-speckle
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  srgb = true,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export function createSmokeTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(210, 205, 198, 0.85)');
    grad.addColorStop(0.45, 'rgba(175, 170, 164, 0.42)');
    grad.addColorStop(1, 'rgba(140, 136, 130, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

export function createMuzzleFlashTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(256, 256, (g) => {
    g.translate(128, 128);
    // Hot white-orange core glow
    const core = g.createRadialGradient(0, 0, 4, 0, 0, 74);
    core.addColorStop(0, 'rgba(255, 255, 240, 1)');
    core.addColorStop(0.28, 'rgba(255, 212, 118, 0.92)');
    core.addColorStop(0.65, 'rgba(255, 110, 20, 0.35)');
    core.addColorStop(1, 'rgba(255, 60, 0, 0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(0, 0, 74, 0, Math.PI * 2);
    g.fill();

    // Jagged AK muzzle brake gas jets
    const spikes = 10;
    for (let i = 0; i < spikes; i++) {
      const angle = (i / spikes) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const len = i % 2 === 0 ? 78 + Math.random() * 44 : 42 + Math.random() * 28;
      const halfW = i % 2 === 0 ? 13 : 9;
      g.save();
      g.rotate(angle);
      const q = g.createLinearGradient(0, 0, len, 0);
      q.addColorStop(0, 'rgba(255, 252, 224, 0.98)');
      q.addColorStop(0.35, 'rgba(255, 178, 64, 0.8)');
      q.addColorStop(1, 'rgba(255, 72, 0, 0)');
      g.fillStyle = q;
      g.beginPath();
      g.moveTo(0, -halfW);
      g.lineTo(len, 0);
      g.lineTo(0, halfW);
      g.closePath();
      g.fill();
      g.restore();
    }
  });
}

export function createBulletHoleTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 128, (g) => {
    g.translate(64, 64);
    const crater = g.createRadialGradient(0, 0, 6, 0, 0, 48);
    crater.addColorStop(0, 'rgba(5, 5, 6, 0.98)');
    crater.addColorStop(0.24, 'rgba(18, 16, 15, 0.92)');
    crater.addColorStop(0.38, 'rgba(165, 158, 146, 0.65)');
    crater.addColorStop(0.55, 'rgba(60, 56, 52, 0.25)');
    crater.addColorStop(1, 'rgba(20, 20, 20, 0)');
    g.fillStyle = crater;
    g.fillRect(-64, -64, 128, 128);

    // Radiating concrete micro-cracks
    g.strokeStyle = 'rgba(14, 13, 12, 0.72)';
    g.lineWidth = 1.6;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
      const len = 22 + Math.random() * 34;
      g.beginPath();
      g.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
      g.lineTo(
        Math.cos(a + (Math.random() - 0.5) * 0.2) * (len * 0.55),
        Math.sin(a + (Math.random() - 0.5) * 0.2) * (len * 0.55),
      );
      g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      g.stroke();
    }
  });
}

export function createScorchTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, 'rgba(255, 225, 160, 0.95)');
    grad.addColorStop(0.3, 'rgba(255, 120, 28, 0.7)');
    grad.addColorStop(0.7, 'rgba(40, 34, 30, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  return makeCanvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.18)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

export interface PaperTargetSheet {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  reset: () => void;
  punchHole: (x: number, y: number) => void;
}

export function createPaperTargetSheet(laneNumber: number, maxAnisotropy: number): PaperTargetSheet {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);

  const paintBase = () => {
    // Recycled tactical cardstock tone
    ctx.fillStyle = '#e5dcc5';
    ctx.fillRect(0, 0, 512, 768);

    // Subtle paper fiber grain
    for (let i = 0; i < 4200; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.07)';
      ctx.fillRect(Math.random() * 512, Math.random() * 768, 2.5, 2.5);
    }

    // Card edge framing border
    ctx.strokeStyle = 'rgba(30,28,24,0.35)';
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, 476, 732);

    // Subtle upper lane index marking
    ctx.fillStyle = '#24221e';
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`LANE ${String(laneNumber).padStart(2, '0')}`, 256, 68);
    ctx.font = '18px monospace';
    ctx.fillStyle = 'rgba(36,34,30,0.65)';
    ctx.fillText('5.45x39MM BALLISTIC QUALIFICATION', 256, 98);

    // Concentric silhouette torso halo
    ctx.save();
    ctx.strokeStyle = 'rgba(24,24,24,0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(72, 168, 368, 470, 120);
    ctx.stroke();
    ctx.restore();

    // Precision scoring rings centered at (256, 384)
    for (let ring = 7; ring >= 1; ring--) {
      const r = ring * 26 + 22;
      const isDark = ring <= 3;
      ctx.beginPath();
      ctx.arc(256, 384, r, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#191a1c' : '#e5dcc5';
      ctx.fill();
      ctx.strokeStyle = isDark ? '#d8d2c3' : '#252420';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Ring score numbers
      const scoreNum = 10 - ring;
      if (scoreNum >= 4 && scoreNum <= 8) {
        ctx.fillStyle = isDark ? '#d8d2c3' : '#252420';
        ctx.font = 'bold 16px monospace';
        ctx.fillText(String(scoreNum), 256, 384 - r + 19);
      }
    }

    // Center red X-ring bullseye
    ctx.fillStyle = '#bd2d1e';
    ctx.beginPath();
    ctx.arc(256, 384, 21, 0, Math.PI * 2);
    ctx.fill();

    // Inner crosshair ticks
    ctx.strokeStyle = '#f2ead4';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(246, 384);
    ctx.lineTo(266, 384);
    ctx.moveTo(256, 374);
    ctx.lineTo(256, 394);
    ctx.stroke();

    // Bottom calibration bar
    ctx.fillStyle = 'rgba(30,28,24,0.45)';
    ctx.font = '15px monospace';
    ctx.fillText('10PT X-RING · CENTER MASS', 256, 712);

    texture.needsUpdate = true;
  };

  paintBase();

  const punchHole = (x: number, y: number) => {
    // Torn tan paper collar
    ctx.fillStyle = '#7e7054';
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
    // Slight powder ring
    ctx.fillStyle = 'rgba(30,26,20,0.4)';
    ctx.beginPath();
    ctx.arc(x, y, 12.5, 0, Math.PI * 2);
    ctx.fill();
    // Crisp dark puncture hole
    ctx.fillStyle = '#070708';
    ctx.beginPath();
    ctx.arc(x, y, 6.2, 0, Math.PI * 2);
    ctx.fill();
    texture.needsUpdate = true;
  };

  return { canvas, ctx, texture, reset: paintBase, punchHole };
}
