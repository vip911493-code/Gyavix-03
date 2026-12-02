import * as THREE from 'three';

export interface ProceduralTextureSet {
  hullPanelMap: THREE.CanvasTexture;
  hullRoughnessMap: THREE.CanvasTexture;
  hullAoMap: THREE.CanvasTexture;
  hullNormalMap: THREE.CanvasTexture;
  islandRockMap: THREE.CanvasTexture;
  rockNormalMap: THREE.CanvasTexture;
  waterNormalMap: THREE.CanvasTexture;
  energyBridgeMap: THREE.CanvasTexture;
  cloudBankMap: THREE.CanvasTexture;
  hazardStripeMap: THREE.CanvasTexture;
  glowSpriteMap: THREE.CanvasTexture;
  portalVortexMap: THREE.CanvasTexture;
  getRepeatedTexture: (
    base: THREE.CanvasTexture,
    repeatX: number,
    repeatY: number,
  ) => THREE.CanvasTexture;
  setMaxAnisotropy: (anisotropy: number) => void;
  isOwnedTexture: (tex: THREE.Texture) => boolean;
  dispose: () => void;
}

function buildNormalTextureFromHeight(
  size: number,
  sampleHeight: (x: number, y: number) => number,
  strength: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = sampleHeight(x, y);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createProceduralTextures(
  maxAnisotropy: number,
): ProceduralTextureSet {
  // 1. Sci-fi Hull Plating (Albedo + Subtle Glowing Trace)
  const hullCanvas = document.createElement('canvas');
  hullCanvas.width = 512;
  hullCanvas.height = 512;
  const hctx = hullCanvas.getContext('2d')!;

  hctx.fillStyle = '#24324a';
  hctx.fillRect(0, 0, 512, 512);

  // Brushed alloy micro-striations
  for (let i = 0; i < 650; i++) {
    const y = Math.random() * 512;
    const w = 40 + Math.random() * 140;
    const x = Math.random() * (512 - w);
    hctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)';
    hctx.fillRect(x, y, w, 1.5);
  }

  // Modular armor panel seams
  hctx.strokeStyle = '#0f172a';
  hctx.lineWidth = 4;
  for (let gx = 0; gx <= 512; gx += 128) {
    hctx.beginPath();
    hctx.moveTo(gx, 0);
    hctx.lineTo(gx, 512);
    hctx.stroke();
  }
  for (let gy = 0; gy <= 512; gy += 128) {
    hctx.beginPath();
    hctx.moveTo(0, gy);
    hctx.lineTo(512, gy);
    hctx.stroke();
  }

  // Inner panel bevel highlights & corner rivets
  hctx.strokeStyle = 'rgba(186, 214, 248, 0.18)';
  hctx.lineWidth = 1.5;
  for (let gx = 0; gx < 512; gx += 128) {
    for (let gy = 0; gy < 512; gy += 128) {
      hctx.strokeRect(gx + 10, gy + 10, 108, 108);
      hctx.fillStyle = 'rgba(186, 214, 248, 0.34)';
      const r = 2.5;
      hctx.fillRect(gx + 16, gy + 16, r, r);
      hctx.fillRect(gx + 108, gy + 16, r, r);
      hctx.fillRect(gx + 16, gy + 108, r, r);
      hctx.fillRect(gx + 108, gy + 108, r, r);
    }
  }

  // Glowing cyan micro-circuit trace
  hctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
  hctx.lineWidth = 2.5;
  hctx.beginPath();
  hctx.moveTo(0, 64);
  hctx.lineTo(128, 64);
  hctx.lineTo(160, 96);
  hctx.lineTo(352, 96);
  hctx.lineTo(384, 64);
  hctx.lineTo(512, 64);
  hctx.stroke();

  const hullPanelMap = new THREE.CanvasTexture(hullCanvas);
  hullPanelMap.colorSpace = THREE.SRGBColorSpace;
  hullPanelMap.wrapS = THREE.RepeatWrapping;
  hullPanelMap.wrapT = THREE.RepeatWrapping;
  hullPanelMap.anisotropy = maxAnisotropy;

  // 2. Hull Roughness Map (linear data texture)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#7e7e7e';
  rctx.fillRect(0, 0, 256, 256);
  rctx.strokeStyle = '#d4d4d4';
  rctx.lineWidth = 3;
  for (let g = 0; g <= 256; g += 64) {
    rctx.beginPath();
    rctx.moveTo(g, 0);
    rctx.lineTo(g, 256);
    rctx.stroke();
    rctx.beginPath();
    rctx.moveTo(0, g);
    rctx.lineTo(256, g);
    rctx.stroke();
  }
  const hullRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  hullRoughnessMap.wrapS = THREE.RepeatWrapping;
  hullRoughnessMap.wrapT = THREE.RepeatWrapping;
  hullRoughnessMap.anisotropy = maxAnisotropy;

  // 3. Hull Ambient Occlusion Map (linear data texture for uv2 AO)
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 256;
  aoCanvas.height = 256;
  const actx = aoCanvas.getContext('2d')!;
  actx.fillStyle = '#ffffff';
  actx.fillRect(0, 0, 256, 256);
  // Soft seam darkening for realistic panel depth
  for (let gx = 0; gx < 256; gx += 64) {
    for (let gy = 0; gy < 256; gy += 64) {
      const grad = actx.createRadialGradient(gx + 32, gy + 32, 10, gx + 32, gy + 32, 44);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.72, 'rgba(220,220,220,1)');
      grad.addColorStop(1, 'rgba(120,120,120,1)');
      actx.fillStyle = grad;
      actx.fillRect(gx, gy, 64, 64);
    }
  }
  const hullAoMap = new THREE.CanvasTexture(aoCanvas);
  hullAoMap.wrapS = THREE.RepeatWrapping;
  hullAoMap.wrapT = THREE.RepeatWrapping;
  hullAoMap.anisotropy = maxAnisotropy;

  // 4. Floating Island Basalt & Mineral Cliff Texture
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = 512;
  rockCanvas.height = 512;
  const kctx = rockCanvas.getContext('2d')!;
  const rockGrad = kctx.createLinearGradient(0, 0, 0, 512);
  rockGrad.addColorStop(0, '#334155');
  rockGrad.addColorStop(0.45, '#1e293b');
  rockGrad.addColorStop(1, '#0f172a');
  kctx.fillStyle = rockGrad;
  kctx.fillRect(0, 0, 512, 512);

  // Stratified sedimentary cliff bands & rocky facets
  for (let i = 0; i < 160; i++) {
    const y = Math.random() * 512;
    const h = 4 + Math.random() * 14;
    kctx.fillStyle =
      Math.random() > 0.45 ? 'rgba(100, 116, 139, 0.16)' : 'rgba(8, 13, 24, 0.34)';
    kctx.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    kctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    kctx.lineWidth = 2 + Math.random() * 2;
    kctx.beginPath();
    kctx.moveTo(x, y);
    kctx.lineTo(x + (Math.random() - 0.5) * 60, y + 40 + Math.random() * 90);
    kctx.stroke();
  }
  // Subtle luminescent blue crystal veins inside the floating rock
  kctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
  kctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const sx = Math.random() * 512;
    let sy = 80 + Math.random() * 320;
    kctx.beginPath();
    kctx.moveTo(sx, sy);
    for (let step = 0; step < 4; step++) {
      sy += 18 + Math.random() * 24;
      kctx.lineTo(sx + (Math.random() - 0.5) * 28, sy);
    }
    kctx.stroke();
  }
  const islandRockMap = new THREE.CanvasTexture(rockCanvas);
  islandRockMap.colorSpace = THREE.SRGBColorSpace;
  islandRockMap.wrapS = THREE.RepeatWrapping;
  islandRockMap.wrapT = THREE.RepeatWrapping;
  islandRockMap.anisotropy = maxAnisotropy;

  // 5. Glowing Blue Energy Bridge Hard-Light Texture
  const bridgeCanvas = document.createElement('canvas');
  bridgeCanvas.width = 256;
  bridgeCanvas.height = 256;
  const bctx = bridgeCanvas.getContext('2d')!;
  bctx.fillStyle = '#073654';
  bctx.fillRect(0, 0, 256, 256);

  // Luminous diagonal plasma chevrons & border conduits
  bctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  bctx.lineWidth = 4;
  for (let x = -256; x < 512; x += 64) {
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.lineTo(x + 64, 128);
    bctx.lineTo(x, 256);
    bctx.stroke();
  }
  bctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
  bctx.fillRect(0, 0, 256, 18);
  bctx.fillRect(0, 238, 256, 18);
  bctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
  bctx.lineWidth = 2;
  bctx.strokeRect(4, 4, 248, 248);

  const energyBridgeMap = new THREE.CanvasTexture(bridgeCanvas);
  energyBridgeMap.colorSpace = THREE.SRGBColorSpace;
  energyBridgeMap.wrapS = THREE.RepeatWrapping;
  energyBridgeMap.wrapT = THREE.RepeatWrapping;
  energyBridgeMap.anisotropy = maxAnisotropy;

  // 6. Soft Sky Cloud Bank Texture
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = 256;
  cloudCanvas.height = 256;
  const cctx = cloudCanvas.getContext('2d')!;
  cctx.clearRect(0, 0, 256, 256);
  const puffs = [
    [128, 134, 88, 0.65],
    [82, 146, 62, 0.55],
    [176, 144, 66, 0.55],
    [114, 102, 58, 0.5],
    [156, 108, 54, 0.45],
  ];
  for (const [cx, cy, r, a] of puffs) {
    const cg = cctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    cg.addColorStop(0, `rgba(226, 232, 255, ${a})`);
    cg.addColorStop(0.55, `rgba(148, 163, 214, ${a * 0.45})`);
    cg.addColorStop(1, 'rgba(100, 116, 180, 0)');
    cctx.fillStyle = cg;
    cctx.beginPath();
    cctx.arc(cx, cy, r, 0, Math.PI * 2);
    cctx.fill();
  }
  const cloudBankMap = new THREE.CanvasTexture(cloudCanvas);
  cloudBankMap.colorSpace = THREE.SRGBColorSpace;

  // 7. Industrial Hazard Caution Stripes
  const hazCanvas = document.createElement('canvas');
  hazCanvas.width = 256;
  hazCanvas.height = 256;
  const zctx = hazCanvas.getContext('2d')!;
  zctx.fillStyle = '#191d26';
  zctx.fillRect(0, 0, 256, 256);
  zctx.fillStyle = '#f59e0b';
  for (let i = -256; i < 512; i += 48) {
    zctx.beginPath();
    zctx.moveTo(i, 0);
    zctx.lineTo(i + 24, 0);
    zctx.lineTo(i + 24 + 256, 256);
    zctx.lineTo(i + 256, 256);
    zctx.closePath();
    zctx.fill();
  }
  zctx.fillStyle = 'rgba(10, 14, 22, 0.28)';
  zctx.fillRect(0, 0, 256, 256);

  const hazardStripeMap = new THREE.CanvasTexture(hazCanvas);
  hazardStripeMap.colorSpace = THREE.SRGBColorSpace;
  hazardStripeMap.wrapS = THREE.RepeatWrapping;
  hazardStripeMap.wrapT = THREE.RepeatWrapping;
  hazardStripeMap.anisotropy = maxAnisotropy;

  // 8. Radial Glow Sprite
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 128;
  glowCanvas.height = 128;
  const gctx = glowCanvas.getContext('2d')!;
  const grad = gctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.28, 'rgba(180, 240, 255, 0.65)');
  grad.addColorStop(0.65, 'rgba(56, 189, 248, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 128, 128);

  const glowSpriteMap = new THREE.CanvasTexture(glowCanvas);
  glowSpriteMap.colorSpace = THREE.SRGBColorSpace;

  // 9. Portal Swirling Vortex Texture
  const portCanvas = document.createElement('canvas');
  portCanvas.width = 256;
  portCanvas.height = 256;
  const pctx = portCanvas.getContext('2d')!;
  pctx.fillStyle = '#03131c';
  pctx.fillRect(0, 0, 256, 256);
  const pgrad = pctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  pgrad.addColorStop(0, 'rgba(220, 255, 250, 0.95)');
  pgrad.addColorStop(0.35, 'rgba(16, 185, 129, 0.85)');
  pgrad.addColorStop(0.7, 'rgba(6, 182, 212, 0.45)');
  pgrad.addColorStop(1, 'rgba(3, 15, 28, 0)');
  pctx.fillStyle = pgrad;
  pctx.fillRect(0, 0, 256, 256);

  pctx.strokeStyle = 'rgba(209, 250, 229, 0.55)';
  pctx.lineWidth = 3;
  for (let arm = 0; arm < 5; arm++) {
    pctx.beginPath();
    const baseAngle = (arm / 5) * Math.PI * 2;
    for (let t = 0; t < 36; t++) {
      const r = t * 3.2;
      const a = baseAngle + t * 0.14;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r;
      if (t === 0) pctx.moveTo(x, y);
      else pctx.lineTo(x, y);
    }
    pctx.stroke();
  }

  const portalVortexMap = new THREE.CanvasTexture(portCanvas);
  portalVortexMap.colorSpace = THREE.SRGBColorSpace;

  // 10. Hull Panel Tangent-Space Normal Map (beveled sci-fi seams + micro-rivets)
  const hullNormalMap = buildNormalTextureFromHeight(
    256,
    (x, y) => {
      const lx = x % 64;
      const ly = y % 64;
      const seam = lx < 2 || lx >= 62 || ly < 2 || ly >= 62 ? -0.85 : 0;
      const innerBevel =
        lx === 5 || lx === 58 || ly === 5 || ly === 58 ? -0.35 : 0;
      const dxRivet = Math.min(Math.abs(lx - 10), Math.abs(lx - 54));
      const dyRivet = Math.min(Math.abs(ly - 10), Math.abs(ly - 54));
      const rivet = dxRivet <= 2 && dyRivet <= 2 ? 0.55 : 0;
      const grain = Math.sin((y / 256) * Math.PI * 24) * 0.04;
      return seam + innerBevel + rivet + grain;
    },
    2.4,
    maxAnisotropy,
  );

  // 11. Stratified Basalt & Mineral Cliff Normal Map (seamless procedural fBm waves)
  const rockNormalMap = buildNormalTextureFromHeight(
    256,
    (x, y) => {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const strata = Math.sin(v * 6 + Math.sin(u * 2) * 0.8) * 0.42;
      const ridgeA = Math.sin(u * 5 + v * 3) * Math.cos(u * 3 - v * 4) * 0.35;
      const ridgeB = Math.sin(u * 11 - v * 9) * 0.16;
      return strata + ridgeA + ridgeB;
    },
    2.6,
    maxAnisotropy,
  );

  // 12. Tileable Multi-Octave Liquid Ripple Normal Map
  const waterNormalMap = buildNormalTextureFromHeight(
    256,
    (x, y) => {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const w1 = Math.sin(u * 3 + v * 2) * Math.cos(v * 4 - u * 1);
      const w2 = Math.sin(u * 7 - v * 5) * 0.45;
      const w3 = Math.cos(u * 11 + v * 9) * 0.2;
      return w1 + w2 + w3;
    },
    2.1,
    maxAnisotropy,
  );

  const baseTextures = new Set<THREE.Texture>([
    hullPanelMap,
    hullRoughnessMap,
    hullAoMap,
    hullNormalMap,
    islandRockMap,
    rockNormalMap,
    waterNormalMap,
    energyBridgeMap,
    cloudBankMap,
    hazardStripeMap,
    glowSpriteMap,
    portalVortexMap,
  ]);
  const repeatCache = new Map<string, THREE.CanvasTexture>();

  const getRepeatedTexture = (
    base: THREE.CanvasTexture,
    repeatX: number,
    repeatY: number,
  ): THREE.CanvasTexture => {
    const rx = Math.max(1, Math.round(repeatX));
    const ry = Math.max(1, Math.round(repeatY));
    if (rx === 1 && ry === 1) return base;
    const key = `${base.uuid}:${rx}x${ry}`;
    const existing = repeatCache.get(key);
    if (existing) return existing;
    const cloned = base.clone();
    cloned.repeat.set(rx, ry);
    cloned.needsUpdate = true;
    repeatCache.set(key, cloned);
    baseTextures.add(cloned);
    return cloned;
  };

  const setMaxAnisotropy = (anisotropy: number) => {
    const clamped = Math.max(1, Math.round(anisotropy));
    baseTextures.forEach((tex) => {
      if (tex.wrapS === THREE.RepeatWrapping) {
        tex.anisotropy = clamped;
        tex.needsUpdate = true;
      }
    });
  };

  const isOwnedTexture = (tex: THREE.Texture): boolean => baseTextures.has(tex);

  return {
    hullPanelMap,
    hullRoughnessMap,
    hullAoMap,
    hullNormalMap,
    islandRockMap,
    rockNormalMap,
    waterNormalMap,
    energyBridgeMap,
    cloudBankMap,
    hazardStripeMap,
    glowSpriteMap,
    portalVortexMap,
    getRepeatedTexture,
    setMaxAnisotropy,
    isOwnedTexture,
    dispose: () => {
      baseTextures.forEach((tex) => tex.dispose());
      baseTextures.clear();
      repeatCache.clear();
    },
  };
}
