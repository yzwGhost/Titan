import * as THREE from 'three';

/** Deterministic PRNG so the whole scene is reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm(x: number, y: number, octaves: number, seed: number): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  let sum = 0;
  for (let i = 0; i < octaves; i++) {
    v += valueNoise(x * f, y * f, seed + i * 13.7) * amp;
    sum += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return v / sum;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finishTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Soft banded toon ramp sampled by MeshToonMaterial. */
export function createGradientMap(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const band = (edge: number, a: number, b: number) => {
      const k = THREE.MathUtils.smoothstep(t, edge - 0.07, edge + 0.07);
      return a + (b - a) * k;
    };
    let v = 0.34;
    v = band(0.24, v, 0.6);
    v = band(0.58, v, 0.86);
    v = band(0.86, v, 1.0);
    const c = Math.round(v * 255);
    data[i * 4] = c;
    data[i * 4 + 1] = c;
    data[i * 4 + 2] = c;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Subtle mottled concrete / rock grain, tinted by material colour. */
export function createConcreteTexture(seed = 3, contrast = 0.16, streaks = false): THREE.CanvasTexture {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 26, y / 26, 4, seed);
      const fine = valueNoise(x / 3.1, y / 3.1, seed + 5);
      let v = 0.9 + (n - 0.5) * contrast * 2.2 + (fine - 0.5) * 0.07;
      if (streaks) {
        const s = valueNoise(x / 9, y / 70, seed + 21);
        v -= Math.max(0, s - 0.55) * 0.35;
      }
      if (fine > 0.86) v -= 0.08;
      const g = Math.max(0, Math.min(255, Math.round(v * 255)));
      const i = (y * size + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTexture(c);
}

/** Layered rock face with rough fracture lines. */
export function createRockTexture(seed = 11): THREE.CanvasTexture {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 30, y / 12, 4, seed);
      const crack = Math.abs(fbm(x / 40 + 3.7, y / 18, 3, seed + 9) - 0.5);
      let v = 0.86 + (n - 0.5) * 0.4;
      if (crack < 0.035) v -= (0.035 - crack) * 4.5;
      const g = Math.max(0, Math.min(255, Math.round(v * 255)));
      const i = (y * size + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTexture(c);
}

/** Riveted steel plate seams. */
export function createPanelTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d9dde0';
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 18, y / 18, 3, 31);
      const fine = valueNoise(x / 2.5, y / 2.5, 17);
      const v = 0.86 + (n - 0.5) * 0.14 + (fine - 0.5) * 0.05;
      const g = Math.round(v * 220);
      const i = (y * size + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(60,68,76,0.55)';
  ctx.lineWidth = 2;
  for (let p = 0; p <= size; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(45,52,58,0.5)';
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      for (let k = 0; k < 5; k++) {
        const rx = gx * 64 + 8 + k * 12;
        ctx.beginPath();
        ctx.arc(rx, gy * 64 + 6, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rx, gy * 64 + 58, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return finishTexture(c);
}

export function createHazardTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8b52e';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#272c31';
  for (let i = -h; i < w + h; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 22, 0);
    ctx.lineTo(i + 22 + h, h);
    ctx.lineTo(i + h, h);
    ctx.closePath();
    ctx.fill();
  }
  const img = ctx.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = fbm(x / 22, y / 12, 3, 77);
      const k = 0.82 + n * 0.25;
      img.data[i] = Math.min(255, img.data[i] * k);
      img.data[i + 1] = Math.min(255, img.data[i + 1] * k);
      img.data[i + 2] = Math.min(255, img.data[i + 2] * k);
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTexture(c);
}

/** Noise normal map for wind-rippled snow. */
export function createSnowNormalMap(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const hAt = (x: number, y: number) => fbm(x / 16, y / 16, 3, 41) * 0.7 + fbm(x / 5, y / 5, 2, 43) * 0.3;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = hAt(x + 1, y) - hAt(x - 1, y);
      const dy = hAt(x, y + 1) - hAt(x, y - 1);
      const nx = -dx * 3.2;
      const ny = -dy * 3.2;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/** 4-bay x 4-floor facade tile; one repeat covers 12m x 12.8m. */
export function createFacadeTextures(seed: number, litRatio: number, wall = '#9aa4ab'): FacadeTextures {
  const size = 512;
  const cols = 4;
  const rows = 4;
  const mk = makeCanvas(size, size);
  const ctx = mk.getContext('2d')!;
  const me = makeCanvas(size, size);
  const ectx = me.getContext('2d')!;
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);
  const cw = size / cols;
  const ch = size / rows;

  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n = fbm(x / 40, y / 30, 3, seed);
      const k = 0.86 + n * 0.24;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);

  const rnd = mulberry32(seed * 977 + 3);
  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < cols; b++) {
      const x0 = b * cw;
      const y0 = r * ch;
      ctx.strokeStyle = 'rgba(52,60,68,0.55)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x0 + 1.5, y0 + 1.5, cw - 3, ch - 3);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x0 + 5, y0 + 5, cw - 10, 4);
      const wx = x0 + cw * 0.2;
      const wy = y0 + ch * 0.3;
      const ww = cw * 0.6;
      const wh = ch * 0.36;
      ctx.fillStyle = '#2b3a45';
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      const lit = rnd() < litRatio;
      if (lit) {
        const grad = ctx.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, '#ffdca4');
        grad.addColorStop(1, '#e9a45b');
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, ww, wh);
        const eg = ectx.createLinearGradient(0, wy, 0, wy + wh);
        eg.addColorStop(0, '#ffe3b4');
        eg.addColorStop(1, '#e79a4d');
        ectx.fillStyle = eg;
        ectx.fillRect(wx, wy, ww, wh);
        ectx.fillStyle = 'rgba(20,20,20,0.65)';
        ectx.fillRect(wx + ww * 0.48, wy, ww * 0.04, wh);
        ctx.fillStyle = 'rgba(20,20,20,0.65)';
        ctx.fillRect(wx + ww * 0.48, wy, ww * 0.04, wh);
      } else {
        ctx.fillStyle = '#334752';
        ctx.fillRect(wx, wy, ww, wh);
        const glass = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        glass.addColorStop(0, 'rgba(150,185,205,0.55)');
        glass.addColorStop(0.5, 'rgba(60,85,100,0.1)');
        glass.addColorStop(1, 'rgba(120,150,170,0.35)');
        ctx.fillStyle = glass;
        ctx.fillRect(wx, wy, ww, wh);
      }
      ctx.fillStyle = 'rgba(40,48,55,0.6)';
      ctx.fillRect(wx - 6, wy + wh + 4, ww + 12, 4);
      const grime = ctx.createLinearGradient(0, wy + wh + 8, 0, y0 + ch);
      grime.addColorStop(0, 'rgba(40,48,55,0.28)');
      grime.addColorStop(1, 'rgba(40,48,55,0)');
      ctx.fillStyle = grime;
      ctx.fillRect(wx, wy + wh + 8, ww, y0 + ch - (wy + wh + 8));
    }
  }
  return { map: finishTexture(mk), emissiveMap: finishTexture(me) };
}

/** Scrolling pulse strips for energy pipeline glow (additive). */
export function createCityFacadeTextures(seed: number, litRatio: number, wall = '#3c4f5c'): FacadeTextures {
  const size = 256;
  const cols = 10;
  const rows = 20;
  const mk = makeCanvas(size, size);
  const ctx = mk.getContext('2d')!;
  const me = makeCanvas(size, size);
  const ectx = me.getContext('2d')!;
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, size, size);
  const cw = size / cols;
  const ch = size / rows;
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n = fbm(x / 26, y / 22, 3, seed);
      const k = 0.82 + n * 0.28;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);
  const rnd = mulberry32(seed * 733 + 11);
  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < cols; b++) {
      const x0 = b * cw;
      const y0 = r * ch;
      ctx.fillStyle = 'rgba(24,32,40,0.35)';
      ctx.fillRect(x0, y0 + ch - 2, cw, 2);
      const wx = x0 + cw * 0.18;
      const wy = y0 + ch * 0.28;
      const ww = cw * 0.64;
      const wh = ch * 0.4;
      ctx.fillStyle = '#1f2c35';
      ctx.fillRect(wx, wy, ww, wh);
      if (rnd() < litRatio) {
        const cool = rnd() < 0.3;
        const grad = ctx.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, cool ? '#d7ecff' : '#ffdfa8');
        grad.addColorStop(1, cool ? '#9bc6e8' : '#e7a056');
        ctx.fillStyle = grad;
        ctx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        const eg = ectx.createLinearGradient(0, wy, 0, wy + wh);
        eg.addColorStop(0, cool ? '#d7ecff' : '#ffe2b0');
        eg.addColorStop(1, cool ? '#8fbfe4' : '#e5964b');
        ectx.fillStyle = eg;
        ectx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
      } else {
        ctx.fillStyle = '#3d5566';
        ctx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        ctx.fillStyle = 'rgba(150,185,205,0.22)';
        ctx.fillRect(wx + 1, wy + 1, ww - 2, wh * 0.35);
      }
    }
  }
  return { map: finishTexture(mk), emissiveMap: finishTexture(me) };
}

/** Scrolling pulse strips for energy pipeline glow (additive). */
export function createPulseTexture(seed = 1): THREE.CanvasTexture {
  const w = 32;
  const h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  const rnd = mulberry32(seed * 91 + 7);
  const base = ctx.createLinearGradient(0, 0, w, 0);
  base.addColorStop(0, 'rgba(0,40,70,0)');
  base.addColorStop(0.5, 'rgba(80,170,230,0.35)');
  base.addColorStop(1, 'rgba(0,40,70,0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let k = 0; k < 2; k++) {
    const cy = (k + 0.5) * (h / 2) + (rnd() - 0.5) * 10;
    const g = ctx.createLinearGradient(0, cy - 24, 0, cy + 24);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.35, 'rgba(90,190,255,0.5)');
    g.addColorStop(0.5, 'rgba(230,250,255,1)');
    g.addColorStop(0.65, 'rgba(90,190,255,0.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    const ww = 16 + Math.floor(rnd() * 10);
    ctx.fillRect((w - ww) / 2, cy - 24, ww, 48);
  }
  const tex = finishTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Vertical luminous gradient used for the energy halo above the core. */
export function createBeamTexture(): THREE.CanvasTexture {
  const c = makeCanvas(32, 128);
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(200,240,255,0.85)');
  g.addColorStop(0.25, 'rgba(120,200,255,0.45)');
  g.addColorStop(1, 'rgba(80,160,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 128);
  const h = ctx.createLinearGradient(0, 0, 32, 0);
  h.addColorStop(0, 'rgba(0,0,0,1)');
  h.addColorStop(0.5, 'rgba(0,0,0,0)');
  h.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, 32, 128);
  const tex = finishTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Soft radial dot used for lamp halos. */
export function createGlowMap(): THREE.CanvasTexture {
  const s = 64;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Snow surface tint variation with wind streaks. */
export function createSnowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 22, y / 22, 3, 53);
      const s = fbm((x + y * 0.4) / 60, (y - x * 0.15) / 9, 2, 59);
      let v = 0.92 + (n - 0.5) * 0.08 + (s - 0.5) * 0.1;
      v = Math.max(0.78, Math.min(1, v));
      const g = Math.round(v * 255);
      const i = (y * size + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTexture(c);
}

export function createRoadTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 14, y / 14, 3, 71);
      const r = valueNoise(x / 3, y / 3, 73);
      let v = 0.82 + (n - 0.5) * 0.25 + (r - 0.5) * 0.07;
      const patch = fbm(x / 40, y / 40, 2, 79);
      if (patch > 0.6) v += 0.12;
      const g = Math.max(0, Math.min(255, Math.round(v * 240)));
      const i = (y * size + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finishTexture(c);
}
