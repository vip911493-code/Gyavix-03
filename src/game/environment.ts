import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';
import { getWorldById, WorldTheme, WorldThemeId } from './worlds';

const _vec3 = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

export type WorldAtmosphere = 'standard' | 'dark-dimension' | 'legendary';

export interface WorldEnvironment {
  worldId: WorldThemeId;
  group: THREE.Group;
  update: (totalTime: number) => void;
  setAtmosphere: (mode: WorldAtmosphere) => void;
}

export type FloatingWorldEnvironment = WorldEnvironment;

interface AnimatedSlot {
  update: (t: number) => void;
}

interface LiquidPlaneOpts {
  width: number;
  depth: number;
  y: number;
  z: number;
  colorHex: number;
  emissiveHex: number;
  emissiveIntensity: number;
  roughness: number;
  metalness: number;
  opacity: number;
  waveAmp: number;
  scrollSpeed: number;
  repeatX: number;
  repeatY: number;
}

function addAnimatedLiquidPlane(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
  opts: LiquidPlaneOpts,
): THREE.Mesh {
  const segs = isSoftwareGl || opts.waveAmp <= 0.001 ? 1 : isMobilePerf ? 14 : 24;
  const geo = new THREE.PlaneGeometry(opts.width, opts.depth, segs, segs);
  const normalMap = textures.getRepeatedTexture(
    textures.waterNormalMap,
    opts.repeatX,
    opts.repeatY,
  );
  const timeUniform = { value: 0 };

  const mat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: opts.colorHex,
        emissive: opts.emissiveHex,
        emissiveIntensity: opts.emissiveIntensity,
        roughness: Math.min(0.45, opts.roughness + 0.12),
        metalness: opts.metalness,
        transparent: opts.opacity < 0.99,
        opacity: opts.opacity,
        depthWrite: opts.opacity >= 0.99,
      })
    : new THREE.MeshPhysicalMaterial({
        color: opts.colorHex,
        emissive: opts.emissiveHex,
        emissiveIntensity: opts.emissiveIntensity,
        normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: opts.roughness,
        metalness: opts.metalness,
        clearcoat: 0.95,
        clearcoatRoughness: 0.08,
        reflectivity: 0.9,
        transparent: opts.opacity < 0.99,
        opacity: opts.opacity,
        depthWrite: opts.opacity >= 0.99,
      });

  if (!isSoftwareGl && opts.waveAmp > 0.001) {
    mat.customProgramCacheKey = () => 'gravyx_liquid_surface_v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uLiquidTime = timeUniform;
      shader.uniforms.uWaveAmp = { value: opts.waveAmp };
      shader.vertexShader =
        `uniform float uLiquidTime;\nuniform float uWaveAmp;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float wA = sin(position.x * 0.16 + uLiquidTime * 1.35) * cos(position.y * 0.22 - uLiquidTime * 0.95);
           float wB = sin((position.x + position.y) * 0.31 - uLiquidTime * 1.8) * 0.45;
           transformed.z += (wA + wB) * uWaveAmp;`,
        );
    };
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(10, opts.y, opts.z);
  group.add(mesh);

  animators.push({
    update: (t) => {
      timeUniform.value = t;
      normalMap.offset.set(
        (t * opts.scrollSpeed * 0.04) % 1,
        (t * opts.scrollSpeed * 0.025) % 1,
      );
    },
  });

  return mesh;
}

function createTaperedRockGeometry(
  topRadius: number,
  height: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topRadius, topRadius * 0.14, height, 10, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const normY = (vy + height * 0.5) / height;
    if (normY < 0.92) {
      const ang = Math.atan2(vz, vx);
      const disp =
        1 +
        0.16 * Math.sin(ang * 3 + seed + normY * 4) +
        0.1 * Math.cos(ang * 5 - seed * 1.7 + vy * 0.7);
      pos.setX(i, vx * disp);
      pos.setZ(i, vz * disp);
    }
  }
  geo.computeVertexNormals();
  geo.setAttribute('uv2', geo.attributes.uv);
  return geo;
}

function createSkyDome(world: WorldTheme): {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
} {
  const skyGeo = new THREE.SphereGeometry(132, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: new THREE.Color(world.sky.zenithHex) },
      uMid: { value: new THREE.Color(world.sky.midHex) },
      uHorizon: { value: new THREE.Color(world.sky.horizonHex) },
      uAccentA: { value: new THREE.Color(world.sky.accentAHex) },
      uAccentB: { value: new THREE.Color(world.sky.accentBHex) },
      uSunDir: {
        value: new THREE.Vector3(
          world.sky.sunDir[0],
          world.sky.sunDir[1],
          world.sky.sunDir[2],
        ).normalize(),
      },
      uMode: { value: world.sky.shaderMode },
      uStarThreshold: { value: world.sky.starDensity },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uAccentA;
      uniform vec3 uAccentB;
      uniform vec3 uSunDir;
      uniform float uMode;
      uniform float uStarThreshold;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;
        vec3 lowerMist = uZenith * 0.78;

        vec3 col = mix(uHorizon, uMid, smoothstep(-0.04, 0.28, h));
        col = mix(col, uZenith, smoothstep(0.24, 0.78, h));
        if (h < 0.0) {
          col = mix(uHorizon, lowerMist, smoothstep(0.0, -0.38, h));
        }

        float sunAmt = max(0.0, dot(dir, normalize(uSunDir)));

        if (uMode < 0.5) {
          // Mode 0: Sun halo + subtle atmospheric nebula (Sky Islands & Space Station)
          col += uAccentA * pow(sunAmt, 7.0) * 0.55;
          col += uAccentB * pow(sunAmt, 2.5) * 0.24;
          float band = sin(dir.x * 4.5 + dir.y * 3.0 + uTime * 0.03) * cos(dir.z * 3.5 - dir.y * 2.5);
          col += uAccentB * max(0.0, band) * smoothstep(-0.1, 0.5, h) * 0.16;
        } else if (uMode < 1.5) {
          // Mode 1: Neon synth horizon + vertical cyber-beam curtains (Neon City & Cybernetic World)
          float horizonBand = exp(-abs(h - 0.02) * 8.0);
          col += mix(uAccentA, uAccentB, 0.5 + 0.5 * sin(dir.x * 3.5)) * horizonBand * 0.55;
          float beam = pow(max(0.0, sin(dir.x * 22.0 + uTime * 0.25)), 10.0) * smoothstep(-0.05, 0.4, h) * (1.0 - smoothstep(0.25, 0.65, h));
          col += uAccentB * beam * 0.28;
        } else if (uMode < 2.5) {
          // Mode 2: Ancient Temple desert twilight solar disc
          float disc = smoothstep(0.985, 0.992, sunAmt);
          col += uAccentA * pow(sunAmt, 5.0) * 0.65;
          col = mix(col, uAccentA * 1.4, disc * 0.85);
          float dustBand = exp(-abs(h + 0.02) * 6.0);
          col += uAccentB * dustBand * 0.15;
        } else if (uMode < 3.5) {
          // Mode 3: Frozen Planet shimmering Arctic Aurora ribbons
          float w1 = sin(dir.x * 5.0 + uTime * 0.35 + cos(dir.z * 3.5) * 1.5);
          float w2 = sin(dir.x * 8.5 - uTime * 0.24 + dir.z * 4.0);
          float auroraMask = smoothstep(0.05, 0.28, h) * (1.0 - smoothstep(0.35, 0.72, h));
          float ribbon = smoothstep(0.15, 0.95, 0.5 + 0.5 * w1) * smoothstep(0.1, 0.9, 0.5 + 0.5 * w2);
          col += mix(uAccentA, uAccentB, 0.4 + 0.4 * sin(dir.x * 4.0 + uTime * 0.2)) * auroraMask * ribbon * 0.72;
          col += uAccentB * pow(sunAmt, 6.0) * 0.25;
        } else if (uMode < 4.5) {
          // Mode 4: Volcanic caldera horizon fire + rising ember haze
          float calderaGlow = exp(-max(0.0, h + 0.18) * 4.8);
          float plume = 0.5 + 0.5 * sin(dir.x * 7.0 + uTime * 0.45) * cos(dir.z * 5.0 - uTime * 0.25);
          col += mix(uAccentA, uAccentB, plume) * calderaGlow * 0.72;
          float ashVeil = smoothstep(0.0, 0.5, h) * (0.5 + 0.5 * sin(dir.x * 9.0 + dir.y * 6.0 - uTime * 0.2));
          col += uAccentA * ashVeil * 0.12;
        } else if (uMode < 5.5) {
          // Mode 5: Fractured Void / Alien Dual-Aura rifts
          float riftWave = sin(dir.x * 6.0 + dir.y * 5.0 + uTime * 0.3) * sin(dir.z * 5.0 - dir.y * 4.0);
          col += uAccentA * max(0.0, riftWave) * smoothstep(-0.15, 0.55, h) * 0.38;
          col += uAccentB * max(0.0, -riftWave) * smoothstep(-0.1, 0.5, h) * 0.28;
          col += uAccentA * pow(sunAmt, 8.0) * 0.45;
        } else {
          // Mode 6: Legendary Cosmic Nebula swirl
          float neb1 = sin(dir.x * 4.2 + dir.y * 3.6 + uTime * 0.16) * cos(dir.z * 4.0 - uTime * 0.12);
          float neb2 = cos(dir.x * 6.5 - dir.y * 4.8 + uTime * 0.2) * sin(dir.z * 5.5 + dir.y * 2.0);
          col += uAccentA * max(0.0, neb1) * 0.42;
          col += uAccentB * max(0.0, neb2) * 0.36;
          col += mix(uAccentA, uAccentB, 0.5) * pow(sunAmt, 4.0) * 0.5;
        }

        // Crisp procedural stars in upper hemisphere
        vec3 starCell = floor(dir * 190.0);
        float s = hash(starCell);
        if (s > uStarThreshold && h > -0.05) {
          float twinkle = 0.65 + 0.35 * sin(uTime * 1.9 + s * 100.0);
          col += mix(vec3(0.85, 0.93, 1.0), uAccentB, 0.35) * twinkle * smoothstep(-0.05, 0.22, h) * 0.95;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(skyGeo, skyMat);
  return { mesh, mat: skyMat };
}

function buildSkyIslandsProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  const planetGroup = new THREE.Group();
  planetGroup.position.set(-24, 24, -76);
  const planetMesh = new THREE.Mesh(
    new THREE.SphereGeometry(7.2, 24, 18),
    new THREE.MeshStandardMaterial({
      color: 0x6366f1,
      emissive: 0x1e1b4b,
      emissiveIntensity: 0.45,
      roughness: 0.72,
      metalness: 0.15,
    }),
  );
  planetGroup.add(planetMesh);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const planetRing = new THREE.Mesh(new THREE.RingGeometry(9.4, 14.2, 48), ringMat);
  planetRing.rotation.x = Math.PI * 0.41;
  planetRing.rotation.y = 0.28;
  planetGroup.add(planetRing);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(1.75, 16, 12),
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.25,
      roughness: 0.8,
    }),
  );
  moon.position.set(12.5, -3.5, 4);
  planetGroup.add(moon);
  group.add(planetGroup);

  const orbitalArch = new THREE.Mesh(
    new THREE.TorusGeometry(46, 0.32, 10, 64, Math.PI * 1.15),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.2,
      roughness: 0.25,
      metalness: 0.7,
      transparent: true,
      opacity: 0.55,
    }),
  );
  orbitalArch.position.set(6, -12, -52);
  orbitalArch.rotation.z = -0.22;
  orbitalArch.rotation.x = 0.14;
  group.add(orbitalArch);

  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.islandRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0x94a3b8,
    roughness: 0.84,
    metalness: 0.16,
  });
  const deckMetalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.38,
    metalness: 0.78,
  });
  const neonBlueMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 2.1,
    roughness: 0.2,
    metalness: 0.3,
  });
  const waterfallMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const islandSpecs = [
    { x: -28, y: 1.5, z: -24, r: 5.4, h: 9.2, spires: 3, waterfall: true, halo: true, seed: 1.1 },
    { x: -10, y: 8.5, z: -34, r: 6.8, h: 11.5, spires: 4, waterfall: true, halo: false, seed: 2.4 },
    { x: 12, y: -3.2, z: -22, r: 4.6, h: 8.0, spires: 2, waterfall: true, halo: true, seed: 3.7 },
    { x: 29, y: 5.4, z: -29, r: 6.4, h: 11.2, spires: 4, waterfall: true, halo: true, seed: 4.9 },
    { x: 46, y: -0.8, z: -38, r: 7.4, h: 13.0, spires: 3, waterfall: true, halo: false, seed: 6.2 },
    { x: -42, y: 9.0, z: -42, r: 6.2, h: 11.0, spires: 2, waterfall: false, halo: true, seed: 7.5 },
    { x: 2, y: -9.5, z: -46, r: 8.0, h: 12.5, spires: 5, waterfall: false, halo: true, seed: 8.8 },
    { x: 22, y: 14.2, z: -50, r: 5.5, h: 9.0, spires: 3, waterfall: true, halo: false, seed: 9.4 },
  ];

  const heroIslands: {
    group: THREE.Group;
    baseY: number;
    bobAmp: number;
    bobSpeed: number;
    phase: number;
    waterfall?: THREE.Mesh;
    haloRing?: THREE.Mesh;
  }[] = [];

  for (let i = 0; i < islandSpecs.length; i++) {
    const spec = islandSpecs[i];
    const island = new THREE.Group();
    island.position.set(spec.x, spec.y, spec.z);

    const rock = new THREE.Mesh(
      createTaperedRockGeometry(spec.r, spec.h, spec.seed),
      rockMat,
    );
    rock.position.y = -spec.h * 0.5;
    island.add(rock);

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.r * 0.96, spec.r * 1.03, 0.75, 12),
      deckMetalMat,
    );
    cap.position.y = 0.35;
    island.add(cap);

    const rimRing = new THREE.Mesh(
      new THREE.TorusGeometry(spec.r * 1.04, 0.11, 8, 28),
      neonBlueMat,
    );
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.y = 0.12;
    island.add(rimRing);

    for (let s = 0; s < spec.spires; s++) {
      const ang = (s / spec.spires) * Math.PI * 2 + spec.seed;
      const dist = spec.r * (0.28 + (s % 2) * 0.24);
      const th = 2.4 + ((s * 1.3 + spec.seed) % 3.4);
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.52, th, 8),
        deckMetalMat,
      );
      tower.position.set(Math.cos(ang) * dist, 0.7 + th * 0.5, Math.sin(ang) * dist);
      island.add(tower);

      const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), neonBlueMat);
      beacon.position.set(tower.position.x, 0.7 + th + 0.35, tower.position.z);
      island.add(beacon);
    }

    let haloRing: THREE.Mesh | undefined;
    if (spec.halo) {
      haloRing = new THREE.Mesh(
        new THREE.TorusGeometry(spec.r * 0.7, 0.08, 8, 24),
        neonBlueMat,
      );
      haloRing.position.y = 4.2;
      haloRing.rotation.x = 0.35;
      island.add(haloRing);
    }

    let waterfall: THREE.Mesh | undefined;
    if (spec.waterfall) {
      const wfHeight = 14 + (i % 3) * 3;
      waterfall = new THREE.Mesh(new THREE.PlaneGeometry(0.95, wfHeight), waterfallMat);
      waterfall.position.set(spec.r * 0.72, -wfHeight * 0.5 + 0.2, spec.r * 0.45);
      island.add(waterfall);
    }

    group.add(island);
    heroIslands.push({
      group: island,
      baseY: spec.y,
      bobAmp: 0.35 + (i % 3) * 0.14,
      bobSpeed: 0.45 + (i % 4) * 0.08,
      phase: spec.seed,
      waterfall,
      haloRing,
    });
  }

  const shardCount = isSoftwareGl || isMobilePerf ? 28 : 40;
  const shardInst = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(0.85, 0),
    new THREE.MeshStandardMaterial({
      map: textures.islandRockMap,
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.18,
    }),
    shardCount,
  );
  const shardSlots = Array.from({ length: shardCount }, (_, i) => ({
    baseX: -48 + (i / shardCount) * 105 + Math.sin(i * 3.1) * 4,
    baseY: -8 + ((i * 7.3) % 24),
    baseZ: -15 - ((i * 5.7) % 34),
    rotX: (i * 0.7) % Math.PI,
    rotY: (i * 1.1) % Math.PI,
    scale: 0.65 + ((i * 0.43) % 1.45),
    phase: i * 0.62,
  }));
  for (let i = 0; i < shardCount; i++) {
    const tint = 0.6 + ((i * 0.19) % 0.32);
    _color.setRGB(tint * 0.8, tint * 0.88, tint);
    shardInst.setColorAt(i, _color);
  }
  if (shardInst.instanceColor) shardInst.instanceColor.needsUpdate = true;
  shardInst.frustumCulled = false;
  group.add(shardInst);

  const cloudCount = isSoftwareGl || isMobilePerf ? 22 : 34;
  const cloudInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(18, 11),
    new THREE.MeshBasicMaterial({
      map: textures.cloudBankMap,
      color: 0xa5b4fc,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    cloudCount,
  );
  const cloudSlots = Array.from({ length: cloudCount }, (_, i) => ({
    baseX: -54 + (i / cloudCount) * 118 + Math.cos(i * 2.4) * 5,
    baseY: -12.5 - ((i * 2.9) % 6.5),
    baseZ: -10 - ((i * 6.3) % 42),
    scaleX: 0.9 + ((i * 0.37) % 1.2),
    scaleY: 0.8 + ((i * 0.23) % 0.7),
    speed: 0.25 + ((i * 0.13) % 0.35),
    phase: i * 0.71,
  }));
  cloudInst.frustumCulled = false;
  group.add(cloudInst);

  // Shimmering sky-ocean basin beneath the cloud sea
  addAnimatedLiquidPlane(group, textures, isSoftwareGl, isMobilePerf, animators, {
    width: 190,
    depth: 120,
    y: -19.8,
    z: -44,
    colorHex: 0x0c4a6e,
    emissiveHex: 0x0369a1,
    emissiveIntensity: 0.38,
    roughness: 0.08,
    metalness: 0.25,
    opacity: 0.86,
    waveAmp: 0.24,
    scrollSpeed: 1.0,
    repeatX: 12,
    repeatY: 8,
  });

  animators.push({
    update: (t) => {
      orbitalArch.rotation.z = -0.22 + Math.sin(t * 0.12) * 0.04;
      for (let i = 0; i < heroIslands.length; i++) {
        const slot = heroIslands[i];
        slot.group.position.y =
          slot.baseY + Math.sin(t * slot.bobSpeed + slot.phase) * slot.bobAmp;
        if (slot.haloRing) {
          slot.haloRing.rotation.y = t * 0.55 + slot.phase;
          slot.haloRing.rotation.z = Math.sin(t * 0.5 + slot.phase) * 0.18;
        }
        if (slot.waterfall) {
          slot.waterfall.scale.x = 0.92 + Math.sin(t * 3.2 + slot.phase) * 0.08;
        }
      }
      for (let i = 0; i < shardSlots.length; i++) {
        const s = shardSlots[i];
        _vec3.set(s.baseX, s.baseY + Math.sin(t * 0.65 + s.phase) * 0.45, s.baseZ);
        _euler.set(s.rotX + t * 0.08, s.rotY + t * 0.12, 0);
        _quat.setFromEuler(_euler);
        _scale.set(s.scale, s.scale * 1.45, s.scale);
        _mat4.compose(_vec3, _quat, _scale);
        shardInst.setMatrixAt(i, _mat4);
      }
      shardInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < cloudSlots.length; i++) {
        const c = cloudSlots[i];
        _vec3.set(
          c.baseX + Math.sin(t * 0.08 * c.speed + c.phase) * 3.5,
          c.baseY + Math.cos(t * 0.25 + c.phase) * 0.25,
          c.baseZ,
        );
        _euler.set(-0.22, 0, 0);
        _quat.setFromEuler(_euler);
        _scale.set(c.scaleX, c.scaleY, 1);
        _mat4.compose(_vec3, _quat, _scale);
        cloudInst.setMatrixAt(i, _mat4);
      }
      cloudInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildNeonCityProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  const towerCount = isSoftwareGl || isMobilePerf ? 30 : 42;
  const towerMat = new THREE.MeshStandardMaterial({
    color: 0x11172e,
    normalMap: textures.hullNormalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    emissive: 0x0b1024,
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.86,
  });
  const towers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), towerMat, towerCount);

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const beacons = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.25, 1), beaconMat, towerCount);

  for (let i = 0; i < towerCount; i++) {
    const x = -56 + (i / (towerCount - 1)) * 124 + Math.sin(i * 4.3) * 1.8;
    const z = -22 - ((i * 7.1) % 38);
    const w = 2.2 + ((i * 1.37) % 3.2);
    const h = 14 + ((i * 9.7) % 28);
    const y = -22 + h * 0.5;

    _vec3.set(x, y, z);
    _quat.identity();
    _scale.set(w, h, w * 0.9);
    _mat4.compose(_vec3, _quat, _scale);
    towers.setMatrixAt(i, _mat4);

    _vec3.set(x, y + h * 0.5 + 0.16, z);
    _scale.set(w * 0.94, 0.45, w * 0.94);
    _mat4.compose(_vec3, _quat, _scale);
    beacons.setMatrixAt(i, _mat4);

    _color.setHex(i % 2 === 0 ? 0x22d3ee : 0xf43f5e);
    beacons.setColorAt(i, _color);
  }
  towers.instanceMatrix.needsUpdate = true;
  beacons.instanceMatrix.needsUpdate = true;
  if (beacons.instanceColor) beacons.instanceColor.needsUpdate = true;
  towers.frustumCulled = false;
  beacons.frustumCulled = false;
  group.add(towers, beacons);

  // Giant holographic cyber rings spanning skyline
  const holoMatCyan = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const holoMatPink = new THREE.MeshBasicMaterial({
    color: 0xf472b6,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const ringA = new THREE.Mesh(new THREE.TorusGeometry(15, 0.22, 8, 48), holoMatCyan);
  ringA.position.set(-14, 12, -48);
  ringA.rotation.x = 0.28;
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(11, 0.18, 8, 40), holoMatPink);
  ringB.position.set(22, 15, -54);
  ringB.rotation.y = -0.35;
  group.add(ringA, ringB);

  // Hover-traffic light streaks gliding horizontally in parallax lanes
  const trafficCount = isSoftwareGl || isMobilePerf ? 18 : 28;
  const trafficInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.6, 0.12, 0.14),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    trafficCount,
  );
  const lanes = Array.from({ length: trafficCount }, (_, i) => ({
    x0: -60 + (i / trafficCount) * 120,
    y: -6 + ((i * 3.7) % 24),
    z: -16 - ((i * 4.9) % 34),
    speed: (i % 2 === 0 ? 1 : -1) * (5.5 + ((i * 1.9) % 7.5)),
  }));
  for (let i = 0; i < trafficCount; i++) {
    _color.setHex(i % 2 === 0 ? 0x22d3ee : 0xff2e93);
    trafficInst.setColorAt(i, _color);
  }
  if (trafficInst.instanceColor) trafficInst.instanceColor.needsUpdate = true;
  trafficInst.frustumCulled = false;
  group.add(trafficInst);

  // Neon horizon highway floor reflection band + rain-slick dark mirror surface
  const floorGrid = new THREE.GridHelper(160, 32, 0xec4899, 0x1e293b);
  floorGrid.position.set(12, -16.5, -42);
  group.add(floorGrid);

  addAnimatedLiquidPlane(group, textures, isSoftwareGl, isMobilePerf, animators, {
    width: 175,
    depth: 105,
    y: -16.85,
    z: -42,
    colorHex: 0x070b1a,
    emissiveHex: 0x1e1b4b,
    emissiveIntensity: 0.28,
    roughness: 0.06,
    metalness: 0.72,
    opacity: 0.92,
    waveAmp: 0.06,
    scrollSpeed: 0.55,
    repeatX: 16,
    repeatY: 10,
  });

  animators.push({
    update: (t) => {
      ringA.rotation.z = t * 0.22;
      ringB.rotation.z = -t * 0.28;
      for (let i = 0; i < lanes.length; i++) {
        const l = lanes[i];
        const span = 128;
        let x = ((l.x0 + t * l.speed + 64) % span + span) % span - 54;
        _vec3.set(x, l.y, l.z);
        _quat.identity();
        _scale.set(1, 1, 1);
        _mat4.compose(_vec3, _quat, _scale);
        trafficInst.setMatrixAt(i, _mat4);
      }
      trafficInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildAncientTempleProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.islandRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    color: 0xc29b61,
    roughness: 0.82,
    metalness: 0.18,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xb45309,
    emissiveIntensity: 0.65,
    roughness: 0.28,
    metalness: 0.85,
  });
  const jadeMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x0d9488,
    emissiveIntensity: 1.6,
    roughness: 0.22,
    metalness: 0.4,
  });

  // Colossal distant desert pyramid sanctum
  const pyramid = new THREE.Mesh(new THREE.ConeGeometry(22, 26, 4), stoneMat);
  pyramid.position.set(10, -4, -68);
  pyramid.rotation.y = Math.PI / 4;
  group.add(pyramid);

  const pyramidCapstone = new THREE.Mesh(new THREE.ConeGeometry(4.2, 5.2, 4), goldMat);
  pyramidCapstone.position.set(10, 7.6, -68);
  pyramidCapstone.rotation.y = Math.PI / 4;
  group.add(pyramidCapstone);

  // Floating celestial sun-ring halo behind pyramid
  const sunRing = new THREE.Mesh(new THREE.TorusGeometry(16, 0.35, 10, 48), goldMat);
  sunRing.position.set(10, 9, -72);
  group.add(sunRing);

  // Hovering ancient obelisks with rotating jade glyph rings
  const obeliskSpecs = [
    { x: -24, y: 2, z: -22, h: 12, r: 1.5 },
    { x: -8, y: 8, z: -34, h: 15, r: 1.9 },
    { x: 18, y: -2, z: -24, h: 11, r: 1.4 },
    { x: 34, y: 6, z: -32, h: 16, r: 2.0 },
    { x: -38, y: 7, z: -40, h: 14, r: 1.8 },
    { x: 46, y: 1, z: -42, h: 13, r: 1.6 },
  ];

  const obelisks: { grp: THREE.Group; ring: THREE.Mesh; baseY: number; phase: number }[] = [];
  for (let i = 0; i < obeliskSpecs.length; i++) {
    const s = obeliskSpecs[i];
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y, s.z);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.55, s.r, s.h, 4), stoneMat);
    shaft.rotation.y = Math.PI / 4;
    grp.add(shaft);

    const tip = new THREE.Mesh(new THREE.ConeGeometry(s.r * 0.58, s.r * 1.4, 4), goldMat);
    tip.position.y = s.h * 0.5 + s.r * 0.7;
    tip.rotation.y = Math.PI / 4;
    grp.add(tip);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(s.r * 1.45, 0.11, 8, 24), jadeMat);
    ring.position.y = s.h * 0.25;
    ring.rotation.x = Math.PI * 0.35;
    grp.add(ring);

    group.add(grp);
    obelisks.push({ grp, ring, baseY: s.y, phase: i * 1.1 });
  }

  // Instanced carved sandstone slabs
  const slabCount = isSoftwareGl || isMobilePerf ? 20 : 30;
  const slabInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 2.2, 0.9), stoneMat, slabCount);
  const slabs = Array.from({ length: slabCount }, (_, i) => ({
    x: -46 + (i / slabCount) * 102,
    y: -9 + ((i * 5.3) % 24),
    z: -16 - ((i * 6.1) % 34),
    phase: i * 0.77,
    scale: 0.7 + ((i * 0.29) % 1.1),
  }));
  slabInst.frustumCulled = false;
  group.add(slabInst);

  // Gilded desert oasis lagoon reflecting solar temples
  addAnimatedLiquidPlane(group, textures, isSoftwareGl, isMobilePerf, animators, {
    width: 185,
    depth: 110,
    y: -17.6,
    z: -44,
    colorHex: 0x0f766e,
    emissiveHex: 0x115e59,
    emissiveIntensity: 0.42,
    roughness: 0.08,
    metalness: 0.35,
    opacity: 0.88,
    waveAmp: 0.18,
    scrollSpeed: 0.75,
    repeatX: 14,
    repeatY: 9,
  });

  animators.push({
    update: (t) => {
      sunRing.rotation.z = t * 0.14;
      for (const ob of obelisks) {
        ob.grp.position.y = ob.baseY + Math.sin(t * 0.7 + ob.phase) * 0.5;
        ob.ring.rotation.z = t * 0.9 + ob.phase;
        ob.ring.rotation.y = t * 0.5;
      }
      for (let i = 0; i < slabs.length; i++) {
        const s = slabs[i];
        _vec3.set(s.x, s.y + Math.sin(t * 0.55 + s.phase) * 0.45, s.z);
        _euler.set(0.18, s.phase + t * 0.1, 0);
        _quat.setFromEuler(_euler);
        _scale.setScalar(s.scale);
        _mat4.compose(_vec3, _quat, _scale);
        slabInst.setMatrixAt(i, _mat4);
      }
      slabInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildFrozenPlanetProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  // Distant frost planet with icy rings
  const icePlanet = new THREE.Group();
  icePlanet.position.set(28, 22, -74);
  icePlanet.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(6.8, 22, 16),
      new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x0c4a6e,
        emissiveIntensity: 0.4,
        roughness: 0.35,
        metalness: 0.2,
      }),
    ),
  );
  const iceRing = new THREE.Mesh(
    new THREE.RingGeometry(8.8, 13.5, 44),
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  iceRing.rotation.x = Math.PI * 0.38;
  iceRing.rotation.y = -0.24;
  icePlanet.add(iceRing);
  group.add(icePlanet);

  const glacierMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    emissive: 0x0369a1,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.2,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.88,
  });
  const snowRockMat = new THREE.MeshStandardMaterial({
    map: textures.islandRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    color: 0xdbeafe,
    roughness: 0.58,
    metalness: 0.16,
  });

  // Hero glacier islands with crystal spires
  const iceIslands = [
    { x: -24, y: 1, z: -24, r: 5.5, h: 9.5, seed: 1.2 },
    { x: -6, y: 9, z: -34, r: 6.4, h: 11.2, seed: 2.5 },
    { x: 16, y: -3, z: -22, r: 4.8, h: 8.6, seed: 3.9 },
    { x: 32, y: 5, z: -30, r: 6.8, h: 12.0, seed: 5.1 },
    { x: -40, y: 8, z: -42, r: 6.0, h: 10.5, seed: 6.4 },
    { x: 46, y: 0, z: -40, r: 7.0, h: 12.4, seed: 7.8 },
  ];

  const floatingIce: { grp: THREE.Group; baseY: number; phase: number }[] = [];
  for (let i = 0; i < iceIslands.length; i++) {
    const s = iceIslands[i];
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y, s.z);

    const rock = new THREE.Mesh(createTaperedRockGeometry(s.r, s.h, s.seed), snowRockMat);
    rock.position.y = -s.h * 0.5;
    grp.add(rock);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.98, s.r * 1.04, 0.7, 8), glacierMat);
    cap.position.y = 0.35;
    grp.add(cap);

    for (let c = 0; c < 3; c++) {
      const ang = (c / 3) * Math.PI * 2 + s.seed;
      const spireH = 3.2 + c * 1.3;
      const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), glacierMat);
      spire.scale.set(0.85, spireH * 0.55, 0.85);
      spire.position.set(Math.cos(ang) * s.r * 0.45, spireH * 0.45, Math.sin(ang) * s.r * 0.45);
      spire.rotation.z = (c - 1) * 0.16;
      grp.add(spire);
    }

    group.add(grp);
    floatingIce.push({ grp, baseY: s.y, phase: s.seed });
  }

  // Instanced background crystal spires
  const spireCount = isSoftwareGl || isMobilePerf ? 24 : 36;
  const spireInst = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), glacierMat, spireCount);
  const spireSlots = Array.from({ length: spireCount }, (_, i) => ({
    x: -50 + (i / spireCount) * 110,
    y: -11 + ((i * 6.3) % 24),
    z: -16 - ((i * 5.7) % 36),
    sx: 0.55 + ((i * 0.31) % 1.0),
    sy: 2.2 + ((i * 1.3) % 3.6),
    phase: i * 0.54,
  }));
  spireInst.frustumCulled = false;
  group.add(spireInst);

  // Soft icy mist clouds below
  const mistCount = isSoftwareGl || isMobilePerf ? 18 : 26;
  const mistInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(20, 12),
    new THREE.MeshBasicMaterial({
      map: textures.cloudBankMap,
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    mistCount,
  );
  for (let i = 0; i < mistCount; i++) {
    _vec3.set(-52 + (i / mistCount) * 116, -13.5 - ((i * 2.1) % 5), -12 - ((i * 4.4) % 38));
    _euler.set(-0.24, 0, 0);
    _quat.setFromEuler(_euler);
    _scale.set(1.1, 0.9, 1);
    _mat4.compose(_vec3, _quat, _scale);
    mistInst.setMatrixAt(i, _mat4);
  }
  mistInst.instanceMatrix.needsUpdate = true;
  mistInst.frustumCulled = false;
  group.add(mistInst);

  // Mirror glacial ice sheet & Arctic sea below mist
  addAnimatedLiquidPlane(group, textures, isSoftwareGl, isMobilePerf, animators, {
    width: 185,
    depth: 112,
    y: -17.9,
    z: -44,
    colorHex: 0x164e63,
    emissiveHex: 0x0284c7,
    emissiveIntensity: 0.32,
    roughness: 0.05,
    metalness: 0.52,
    opacity: 0.9,
    waveAmp: 0.11,
    scrollSpeed: 0.45,
    repeatX: 15,
    repeatY: 9,
  });

  animators.push({
    update: (t) => {
      for (const fi of floatingIce) {
        fi.grp.position.y = fi.baseY + Math.sin(t * 0.55 + fi.phase) * 0.4;
      }
      for (let i = 0; i < spireSlots.length; i++) {
        const s = spireSlots[i];
        _vec3.set(s.x, s.y + Math.sin(t * 0.6 + s.phase) * 0.35, s.z);
        _euler.set(0.1, t * 0.18 + s.phase, 0.08);
        _quat.setFromEuler(_euler);
        _scale.set(s.sx, s.sy, s.sx);
        _mat4.compose(_vec3, _quat, _scale);
        spireInst.setMatrixAt(i, _mat4);
      }
      spireInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildVolcanicLavaProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  const basaltMat = new THREE.MeshStandardMaterial({
    map: textures.islandRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: 0x3b2623,
    roughness: 0.85,
    metalness: 0.24,
  });
  const magmaMat = new THREE.MeshStandardMaterial({
    color: 0xff6a1a,
    emissive: 0xea580c,
    emissiveIntensity: 2.2,
    roughness: 0.25,
    metalness: 0.1,
  });

  // Animated glowing molten caldera ocean below
  addAnimatedLiquidPlane(group, textures, isSoftwareGl, isMobilePerf, animators, {
    width: 185,
    depth: 120,
    y: -17.5,
    z: -45,
    colorHex: 0x7c2d12,
    emissiveHex: 0xea580c,
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0.15,
    opacity: 0.92,
    waveAmp: 0.26,
    scrollSpeed: 0.95,
    repeatX: 10,
    repeatY: 7,
  });

  // Distant volcanic caldera cones
  const volcanoes = [
    { x: -32, y: -18, z: -48, r: 13, h: 24 },
    { x: 6, y: -18, z: -58, r: 17, h: 30 },
    { x: 40, y: -18, z: -46, r: 14, h: 25 },
  ];
  for (const v of volcanoes) {
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 0.26, v.r, v.h, 10), basaltMat);
    cone.position.set(v.x, v.y + v.h * 0.5, v.z);
    group.add(cone);

    const crater = new THREE.Mesh(new THREE.CircleGeometry(v.r * 0.24, 12), magmaMat);
    crater.rotation.x = -Math.PI / 2;
    crater.position.set(v.x, v.y + v.h + 0.08, v.z);
    group.add(crater);
  }

  // Floating volcanic basalt islands with glowing magma core rings
  const lavaIslands = [
    { x: -20, y: 4, z: -24, r: 4.8, h: 8.8, seed: 1.5 },
    { x: 14, y: 8, z: -30, r: 5.8, h: 10.2, seed: 3.1 },
    { x: 34, y: 2, z: -25, r: 4.5, h: 8.2, seed: 4.8 },
    { x: -36, y: 10, z: -38, r: 6.2, h: 11.0, seed: 6.2 },
  ];
  const floatRocks: { grp: THREE.Group; baseY: number; phase: number }[] = [];
  for (const s of lavaIslands) {
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y, s.z);
    const rock = new THREE.Mesh(createTaperedRockGeometry(s.r, s.h, s.seed), basaltMat);
    rock.position.y = -s.h * 0.5;
    grp.add(rock);

    const fissure = new THREE.Mesh(new THREE.TorusGeometry(s.r * 0.96, 0.14, 8, 22), magmaMat);
    fissure.rotation.x = Math.PI / 2;
    fissure.position.y = 0.08;
    grp.add(fissure);
    group.add(grp);
    floatRocks.push({ grp, baseY: s.y, phase: s.seed });
  }

  // Rising glowing cinder boulders
  const cinderCount = isSoftwareGl || isMobilePerf ? 24 : 36;
  const cinderInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.65, 0), magmaMat, cinderCount);
  const cinders = Array.from({ length: cinderCount }, (_, i) => ({
    x: -48 + (i / cinderCount) * 106,
    y0: -14 + ((i * 5.7) % 28),
    z: -15 - ((i * 4.3) % 34),
    speed: 0.8 + ((i * 0.27) % 1.4),
    scale: 0.45 + ((i * 0.21) % 0.95),
    phase: i * 0.68,
  }));
  cinderInst.frustumCulled = false;
  group.add(cinderInst);

  animators.push({
    update: (t) => {
      magmaMat.emissiveIntensity = 1.9 + Math.sin(t * 2.8) * 0.35;
      for (const fr of floatRocks) {
        fr.grp.position.y = fr.baseY + Math.sin(t * 0.65 + fr.phase) * 0.42;
      }
      for (let i = 0; i < cinders.length; i++) {
        const c = cinders[i];
        const y = -16 + (((c.y0 + 16 + t * c.speed) % 32) + 32) % 32;
        _vec3.set(c.x + Math.sin(t + c.phase) * 0.7, y, c.z);
        _euler.set(t * 0.6 + c.phase, t * 0.4, 0);
        _quat.setFromEuler(_euler);
        _scale.setScalar(c.scale);
        _mat4.compose(_vec3, _quat, _scale);
        cinderInst.setMatrixAt(i, _mat4);
      }
      cinderInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildSpaceStationProps(
  group: THREE.Group,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  // Huge sunlit planet curvature below horizon
  const planetArc = new THREE.Mesh(
    new THREE.SphereGeometry(58, 36, 20),
    new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      emissive: 0x0c2459,
      emissiveIntensity: 0.45,
      roughness: 0.65,
      metalness: 0.1,
    }),
  );
  planetArc.position.set(14, -74, -56);
  group.add(planetArc);

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.3,
    metalness: 0.88,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a8a,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.45,
    roughness: 0.18,
    metalness: 0.75,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });

  // Giant rotating Orbital Centrifuge Ring
  const stationGroup = new THREE.Group();
  stationGroup.position.set(8, 5, -46);
  stationGroup.rotation.x = 0.25;
  stationGroup.rotation.y = -0.18;

  const mainWheel = new THREE.Mesh(new THREE.TorusGeometry(22, 1.35, 10, 48), hullMat);
  stationGroup.add(mainWheel);

  const ringGlow = new THREE.Mesh(new THREE.TorusGeometry(20.6, 0.16, 8, 48), beaconMat);
  stationGroup.add(ringGlow);

  for (let s = 0; s < 4; s++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(43, 0.85, 0.85), hullMat);
    spoke.rotation.z = (s * Math.PI) / 4;
    stationGroup.add(spoke);
  }
  const coreHub = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 12, 16), hullMat);
  coreHub.rotation.x = Math.PI / 2;
  stationGroup.add(coreHub);
  group.add(stationGroup);

  // Distant solar wing arrays & modular relay pods
  const satCount = isSoftwareGl || isMobilePerf ? 8 : 12;
  const satGroup = new THREE.Group();
  for (let i = 0; i < satCount; i++) {
    const pod = new THREE.Group();
    pod.position.set(
      -42 + (i / (satCount - 1)) * 96,
      -8 + ((i * 7.3) % 24),
      -18 - ((i * 5.9) % 26),
    );
    pod.add(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.2, 10), hullMat));
    const wing = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 1.4), solarMat);
    pod.add(wing);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), beaconMat);
    nav.position.y = 1.2;
    pod.add(nav);
    pod.rotation.z = (i % 3 - 1) * 0.22;
    satGroup.add(pod);
  }
  group.add(satGroup);

  animators.push({
    update: (t) => {
      stationGroup.rotation.z = t * 0.08;
      satGroup.position.y = Math.sin(t * 0.35) * 0.35;
    },
  });
}

function buildDarkDimensionProps(
  group: THREE.Group,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  const voidMat = new THREE.MeshStandardMaterial({
    color: 0x160e2e,
    roughness: 0.45,
    metalness: 0.65,
  });
  const riftMat = new THREE.MeshStandardMaterial({
    color: 0xc084fc,
    emissive: 0x7c3aed,
    emissiveIntensity: 2.3,
    roughness: 0.2,
  });

  // Giant Void Singularity & Accretion Rings in deep background
  const singGroup = new THREE.Group();
  singGroup.position.set(12, 7, -58);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(7.2, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x03010a }),
  );
  singGroup.add(core);

  const accA = new THREE.Mesh(new THREE.TorusGeometry(12.5, 0.28, 10, 48), riftMat);
  accA.rotation.x = 0.55;
  const accB = new THREE.Mesh(
    new THREE.TorusGeometry(17, 0.18, 8, 48),
    new THREE.MeshBasicMaterial({
      color: 0x818cf8,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  accB.rotation.y = 0.45;
  singGroup.add(accA, accB);
  group.add(singGroup);

  // Fractured floating obsidian monoliths tilted at eerie angles
  const monoCount = isSoftwareGl || isMobilePerf ? 18 : 28;
  const monoInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 8.5, 1.4), voidMat, monoCount);
  const rimInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.68, 0.22, 1.48), riftMat, monoCount);
  const monos = Array.from({ length: monoCount }, (_, i) => ({
    x: -50 + (i / monoCount) * 112,
    y: -8 + ((i * 5.1) % 22),
    z: -16 - ((i * 4.7) % 36),
    rx: ((i * 0.43) % 0.6) - 0.3,
    rz: ((i * 0.67) % 0.8) - 0.4,
    scale: 0.6 + ((i * 0.33) % 1.2),
    phase: i * 0.85,
  }));
  monoInst.frustumCulled = false;
  rimInst.frustumCulled = false;
  group.add(monoInst, rimInst);

  animators.push({
    update: (t) => {
      accA.rotation.z = t * 0.45;
      accB.rotation.z = -t * 0.32;
      for (let i = 0; i < monos.length; i++) {
        const m = monos[i];
        const yy = m.y + Math.sin(t * 0.5 + m.phase) * 0.6;
        _vec3.set(m.x, yy, m.z);
        _euler.set(m.rx, m.phase + t * 0.08, m.rz);
        _quat.setFromEuler(_euler);
        _scale.setScalar(m.scale);
        _mat4.compose(_vec3, _quat, _scale);
        monoInst.setMatrixAt(i, _mat4);
        rimInst.setMatrixAt(i, _mat4);
      }
      monoInst.instanceMatrix.needsUpdate = true;
      rimInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildAlienPlanetProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  // Twin binary exoplanet suns/moons
  const sunA = new THREE.Mesh(
    new THREE.SphereGeometry(5.8, 20, 16),
    new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.4,
    }),
  );
  sunA.position.set(24, 22, -74);
  const sunB = new THREE.Mesh(
    new THREE.SphereGeometry(3.1, 16, 12),
    new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xdb2777,
      emissiveIntensity: 0.9,
      roughness: 0.4,
    }),
  );
  sunB.position.set(14, 18, -68);
  group.add(sunA, sunB);

  const chitinMat = new THREE.MeshStandardMaterial({
    map: textures.islandRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0x2d665c,
    roughness: 0.62,
    metalness: 0.2,
  });
  const bioCapMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x059669,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.2,
  });
  const coralMat = new THREE.MeshStandardMaterial({
    color: 0xf472b6,
    emissive: 0xdb2777,
    emissiveIntensity: 1.65,
    roughness: 0.25,
  });

  // Hero alien floating islands with giant bioluminescent mushroom flora
  const alienIslands = [
    { x: -24, y: 1, z: -22, r: 5.2, h: 9.0, seed: 1.3 },
    { x: -4, y: 8, z: -32, r: 6.4, h: 11.2, seed: 2.7 },
    { x: 18, y: -2, z: -24, r: 4.8, h: 8.4, seed: 4.1 },
    { x: 36, y: 6, z: -32, r: 6.2, h: 10.8, seed: 5.5 },
    { x: -40, y: 8, z: -40, r: 5.8, h: 10.0, seed: 6.9 },
  ];
  const floraSlots: { grp: THREE.Group; baseY: number; phase: number }[] = [];
  for (let i = 0; i < alienIslands.length; i++) {
    const s = alienIslands[i];
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y, s.z);

    const rock = new THREE.Mesh(createTaperedRockGeometry(s.r, s.h, s.seed), chitinMat);
    rock.position.y = -s.h * 0.5;
    grp.add(rock);

    // Giant bioluminescent flora mushroom canopy
    for (let m = 0; m < 2; m++) {
      const mx = (m - 0.5) * s.r * 0.7;
      const stemH = 2.6 + m * 1.4;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, stemH, 8), chitinMat);
      stem.position.set(mx, stemH * 0.5, 0);
      grp.add(stem);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(1.4 + m * 0.5, 0.9, 10),
        m % 2 === 0 ? bioCapMat : coralMat,
      );
      cap.position.set(mx, stemH + 0.35, 0);
      grp.add(cap);
    }
    group.add(grp);
    floraSlots.push({ grp, baseY: s.y, phase: s.seed });
  }

  // Rising glowing alien spore pods
  const sporeCount = isSoftwareGl || isMobilePerf ? 22 : 34;
  const sporeInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.45, 10, 8),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    sporeCount,
  );
  const spores = Array.from({ length: sporeCount }, (_, i) => ({
    x: -48 + (i / sporeCount) * 108,
    y: -10 + ((i * 4.9) % 24),
    z: -14 - ((i * 4.1) % 34),
    scale: 0.55 + ((i * 0.25) % 1.05),
    phase: i * 0.63,
  }));
  for (let i = 0; i < sporeCount; i++) {
    _color.setHex(i % 2 === 0 ? 0x34d399 : 0xf472b6);
    sporeInst.setColorAt(i, _color);
  }
  if (sporeInst.instanceColor) sporeInst.instanceColor.needsUpdate = true;
  sporeInst.frustumCulled = false;
  group.add(sporeInst);

  // Bioluminescent exoplanet hive pool below floating flora
  addAnimatedLiquidPlane(group, textures, isSoftwareGl, isMobilePerf, animators, {
    width: 185,
    depth: 110,
    y: -18.2,
    z: -44,
    colorHex: 0x064e3b,
    emissiveHex: 0x10b981,
    emissiveIntensity: 0.58,
    roughness: 0.1,
    metalness: 0.28,
    opacity: 0.86,
    waveAmp: 0.22,
    scrollSpeed: 0.8,
    repeatX: 12,
    repeatY: 8,
  });

  animators.push({
    update: (t) => {
      for (const fl of floraSlots) {
        fl.grp.position.y = fl.baseY + Math.sin(t * 0.6 + fl.phase) * 0.4;
      }
      for (let i = 0; i < spores.length; i++) {
        const sp = spores[i];
        _vec3.set(
          sp.x + Math.sin(t * 0.4 + sp.phase) * 0.8,
          sp.y + Math.sin(t * 0.75 + sp.phase) * 1.1,
          sp.z,
        );
        _quat.identity();
        const pulse = sp.scale * (0.85 + 0.2 * Math.sin(t * 2.2 + sp.phase));
        _scale.setScalar(pulse);
        _mat4.compose(_vec3, _quat, _scale);
        sporeInst.setMatrixAt(i, _mat4);
      }
      sporeInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildCyberneticWorldProps(
  group: THREE.Group,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  // Digital matrix floor grid
  const grid = new THREE.GridHelper(170, 34, 0x4ade80, 0x0d3328);
  grid.position.set(12, -16.5, -42);
  group.add(grid);

  const serverMat = new THREE.MeshStandardMaterial({
    color: 0x0d1f1c,
    roughness: 0.25,
    metalness: 0.9,
  });
  const circuitMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const pillarCount = isSoftwareGl || isMobilePerf ? 24 : 36;
  const pillarInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), serverMat, pillarCount);
  const stripInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.04, 0.22, 1.04), circuitMat, pillarCount);

  const pillars = Array.from({ length: pillarCount }, (_, i) => ({
    x: -54 + (i / (pillarCount - 1)) * 120,
    z: -20 - ((i * 6.7) % 36),
    w: 1.8 + ((i * 0.73) % 2.4),
    h: 16 + ((i * 7.9) % 28),
    phase: i * 0.55,
  }));

  for (let i = 0; i < pillarCount; i++) {
    const p = pillars[i];
    _vec3.set(p.x, -20 + p.h * 0.5, p.z);
    _quat.identity();
    _scale.set(p.w, p.h, p.w);
    _mat4.compose(_vec3, _quat, _scale);
    pillarInst.setMatrixAt(i, _mat4);

    _color.setHex(i % 2 === 0 ? 0x4ade80 : 0x22d3ee);
    stripInst.setColorAt(i, _color);
  }
  pillarInst.instanceMatrix.needsUpdate = true;
  if (stripInst.instanceColor) stripInst.instanceColor.needsUpdate = true;
  pillarInst.frustumCulled = false;
  stripInst.frustumCulled = false;
  group.add(pillarInst, stripInst);

  // Rotating Holographic Firewall Rings
  const fwMatA = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fwMatB = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fwA = new THREE.Mesh(new THREE.TorusGeometry(14, 0.22, 6, 6), fwMatA);
  fwA.position.set(10, 6, -46);
  const fwB = new THREE.Mesh(new THREE.TorusGeometry(19, 0.16, 6, 6), fwMatB);
  fwB.position.set(10, 6, -50);
  group.add(fwA, fwB);

  animators.push({
    update: (t) => {
      fwA.rotation.z = t * 0.35;
      fwB.rotation.z = -t * 0.22;
      for (let i = 0; i < pillars.length; i++) {
        const p = pillars[i];
        const scanY = -18 + (((t * 5.2 + p.phase * 4.0) % p.h));
        _vec3.set(p.x, scanY, p.z);
        _quat.identity();
        _scale.set(p.w, 1, p.w);
        _mat4.compose(_vec3, _quat, _scale);
        stripInst.setMatrixAt(i, _mat4);
      }
      stripInst.instanceMatrix.needsUpdate = true;
    },
  });
}

function buildCosmicLegendaryProps(
  group: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf: boolean,
  animators: AnimatedSlot[],
) {
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 1.3,
    roughness: 0.18,
    metalness: 0.92,
  });
  const cyanMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.6,
    roughness: 0.18,
    metalness: 0.5,
  });
  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.islandRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: 0x7a6c9e,
    roughness: 0.32,
    metalness: 0.48,
  });

  // Colossal Astral Star-Forge Astrolabe in deep sky
  const astrolabe = new THREE.Group();
  astrolabe.position.set(10, 8, -58);
  const starCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(4.2, 1),
    new THREE.MeshBasicMaterial({ color: 0xfef3c7 }),
  );
  astrolabe.add(starCore);

  const astroA = new THREE.Mesh(new THREE.TorusGeometry(13, 0.34, 10, 48), goldMat);
  const astroB = new THREE.Mesh(new THREE.TorusGeometry(18, 0.28, 10, 48), cyanMat);
  const astroC = new THREE.Mesh(new THREE.TorusGeometry(23, 0.24, 10, 48), goldMat);
  astroB.rotation.x = 0.5;
  astroC.rotation.y = 0.45;
  astrolabe.add(astroA, astroB, astroC);
  group.add(astrolabe);

  // Celestial sanctum islands with golden halos
  const sanctums = [
    { x: -24, y: 2, z: -24, r: 5.0, h: 9.0, seed: 1.4 },
    { x: 30, y: 5, z: -28, r: 5.8, h: 10.5, seed: 3.6 },
    { x: -38, y: 9, z: -40, r: 6.0, h: 11.0, seed: 5.2 },
    { x: 44, y: -1, z: -38, r: 6.4, h: 11.5, seed: 7.1 },
  ];
  const sanctumSlots: { grp: THREE.Group; halo: THREE.Mesh; baseY: number; phase: number }[] = [];
  for (const s of sanctums) {
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y, s.z);
    const rock = new THREE.Mesh(createTaperedRockGeometry(s.r, s.h, s.seed), marbleMat);
    rock.position.y = -s.h * 0.5;
    grp.add(rock);

    const crown = new THREE.Mesh(new THREE.TorusGeometry(s.r * 1.02, 0.14, 8, 28), goldMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.2;
    grp.add(crown);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(s.r * 0.72, 0.09, 8, 24), cyanMat);
    halo.position.y = 4.4;
    halo.rotation.x = 0.35;
    grp.add(halo);
    group.add(grp);
    sanctumSlots.push({ grp, halo, baseY: s.y, phase: s.seed });
  }

  // Shimmering Instanced Astral Star Shards
  const starCount = isSoftwareGl || isMobilePerf ? 28 : 44;
  const starInst = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.55, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    starCount,
  );
  const stars = Array.from({ length: starCount }, (_, i) => ({
    x: -50 + (i / starCount) * 112,
    y: -10 + ((i * 5.7) % 26),
    z: -14 - ((i * 4.5) % 36),
    scale: 0.5 + ((i * 0.27) % 1.15),
    phase: i * 0.72,
  }));
  for (let i = 0; i < starCount; i++) {
    _color.setHex(i % 3 === 0 ? 0x38bdf8 : 0xfbbf24);
    starInst.setColorAt(i, _color);
  }
  if (starInst.instanceColor) starInst.instanceColor.needsUpdate = true;
  starInst.frustumCulled = false;
  group.add(starInst);

  animators.push({
    update: (t) => {
      starCore.rotation.y = t * 0.5;
      astroA.rotation.z = t * 0.24;
      astroA.rotation.x = Math.sin(t * 0.2) * 0.35;
      astroB.rotation.z = -t * 0.32;
      astroC.rotation.y = t * 0.18;
      for (const sc of sanctumSlots) {
        sc.grp.position.y = sc.baseY + Math.sin(t * 0.55 + sc.phase) * 0.42;
        sc.halo.rotation.y = t * 0.65 + sc.phase;
      }
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        _vec3.set(st.x, st.y + Math.sin(t * 0.8 + st.phase) * 0.65, st.z);
        _euler.set(t * 0.7 + st.phase, t * 0.9, 0);
        _quat.setFromEuler(_euler);
        _scale.setScalar(st.scale);
        _mat4.compose(_vec3, _quat, _scale);
        starInst.setMatrixAt(i, _mat4);
      }
      starInst.instanceMatrix.needsUpdate = true;
    },
  });
}

export function createWorldEnvironment(
  world: WorldTheme,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  isMobilePerf = false,
): WorldEnvironment {
  const group = new THREE.Group();
  const animators: AnimatedSlot[] = [];

  const { mesh: skyDome, mat: skyMat } = createSkyDome(world);
  group.add(skyDome);

  switch (world.id) {
    case 'neon-city':
      buildNeonCityProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'ancient-temple':
      buildAncientTempleProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'frozen-planet':
      buildFrozenPlanetProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'volcanic-lava':
      buildVolcanicLavaProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'space-station':
      buildSpaceStationProps(group, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'dark-dimension':
      buildDarkDimensionProps(group, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'alien-planet':
      buildAlienPlanetProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'cybernetic-world':
      buildCyberneticWorldProps(group, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'cosmic-legendary':
      buildCosmicLegendaryProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
    case 'sky-islands':
    default:
      buildSkyIslandsProps(group, textures, isSoftwareGl, isMobilePerf, animators);
      break;
  }

  const update = (totalTime: number) => {
    skyMat.uniforms.uTime.value = totalTime;
    for (let i = 0; i < animators.length; i++) {
      animators[i].update(totalTime);
    }
  };

  const setAtmosphere = (mode: WorldAtmosphere) => {
    if (mode === 'dark-dimension') {
      (skyMat.uniforms.uZenith.value as THREE.Color).setHex(0x04030e);
      (skyMat.uniforms.uMid.value as THREE.Color).setHex(0x13092b);
      (skyMat.uniforms.uHorizon.value as THREE.Color).setHex(0x291047);
    } else if (mode === 'legendary') {
      (skyMat.uniforms.uZenith.value as THREE.Color).setHex(0x0a051f);
      (skyMat.uniforms.uMid.value as THREE.Color).setHex(0x2e143d);
      (skyMat.uniforms.uHorizon.value as THREE.Color).setHex(0x5c3824);
    } else {
      (skyMat.uniforms.uZenith.value as THREE.Color).setHex(world.sky.zenithHex);
      (skyMat.uniforms.uMid.value as THREE.Color).setHex(world.sky.midHex);
      (skyMat.uniforms.uHorizon.value as THREE.Color).setHex(world.sky.horizonHex);
    }
  };

  return {
    worldId: world.id,
    group,
    update,
    setAtmosphere,
  };
}

export function createFloatingIslandEnvironment(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): FloatingWorldEnvironment {
  return createWorldEnvironment(getWorldById('sky-islands'), textures, isSoftwareGl, false);
}
