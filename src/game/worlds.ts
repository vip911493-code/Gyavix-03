export type WorldThemeId =
  | 'sky-islands'
  | 'neon-city'
  | 'ancient-temple'
  | 'frozen-planet'
  | 'volcanic-lava'
  | 'space-station'
  | 'dark-dimension'
  | 'alien-planet'
  | 'cybernetic-world'
  | 'cosmic-legendary';

export type WorldPortalStyle =
  | 'sky-gate'
  | 'neon-arch'
  | 'temple-sun'
  | 'crystal-prism'
  | 'volcanic-forge'
  | 'orbital-airlock'
  | 'void-rift'
  | 'alien-bio'
  | 'cyber-hex'
  | 'cosmic-crown';

export type WorldParticleMode =
  | 'float'
  | 'rise'
  | 'fall'
  | 'orbit'
  | 'void'
  | 'matrix';

export interface WorldTheme {
  id: WorldThemeId;
  number: number;
  levelRange: [number, number];
  name: string;
  subtitle: string;
  accentHexCss: string;
  uiTextClass: string;
  uiDotClass: string;
  accentHex: number;
  secondaryHex: number;
  sky: {
    zenithHex: number;
    midHex: number;
    horizonHex: number;
    accentAHex: number;
    accentBHex: number;
    sunDir: [number, number, number];
    shaderMode: number;
    starDensity: number;
  };
  fog: {
    bgHex: number;
    fogHex: number;
    fogDensity: number;
  };
  lights: {
    hemiSkyHex: number;
    hemiGroundHex: number;
    hemiIntensity: number;
    keyHex: number;
    keyIntensity: number;
    rimHex: number;
    rimIntensity: number;
    exposure: number;
  };
  platform: {
    coreHex: number;
    safePadHex: number;
    fallingHex: number;
    invisibleHex: number;
    bridgeHex: number;
    bridgeEmissiveHex: number;
    timedHex: number;
    timedEmissiveHex: number;
    bracketHex: number;
    accentDefaultHex: number;
    rockTintHex: number;
    roughness: number;
    metalness: number;
    clearcoat: number;
    clearcoatRoughness: number;
  };
  hazard: {
    baseHex: number;
    plasmaHex: number;
    plasmaEmissiveHex: number;
    sheathHex: number;
    coilHex: number;
    arcHex: number;
    stripeTintHex: number;
  };
  portal: {
    style: WorldPortalStyle;
    frameHex: number;
    ringAHex: number;
    ringAEmissiveHex: number;
    ringBHex: number;
    ringBEmissiveHex: number;
    vortexTintHex: number;
    haloHex: number;
    frameMetalness: number;
    frameRoughness: number;
  };
  particles: {
    mode: WorldParticleMode;
    colorHex: number;
    opacity: number;
    scale: [number, number, number];
    speed: number;
  };
}

export const WORLDS: WorldTheme[] = [
  {
    id: 'sky-islands',
    number: 1,
    levelRange: [1, 10],
    name: 'Floating Sky Islands',
    subtitle: 'Sunlit orbital archipelago & anti-gravity spires',
    accentHexCss: '#38bdf8',
    uiTextClass: 'text-sky-400 drop-shadow-[0_0_18px_rgba(56,189,248,0.55)]',
    uiDotClass: 'bg-sky-400',
    accentHex: 0x38bdf8,
    secondaryHex: 0x10b981,
    sky: {
      zenithHex: 0x070c21,
      midHex: 0x162557,
      horizonHex: 0x245c94,
      accentAHex: 0xf59059,
      accentBHex: 0x59c7ff,
      sunDir: [0.55, 0.14, -0.82],
      shaderMode: 0,
      starDensity: 0.9935,
    },
    fog: {
      bgHex: 0x13203d,
      fogHex: 0x162447,
      fogDensity: 0.0102,
    },
    lights: {
      hemiSkyHex: 0xa5d8ff,
      hemiGroundHex: 0x162447,
      hemiIntensity: 0.96,
      keyHex: 0xffe6cc,
      keyIntensity: 2.05,
      rimHex: 0x38bdf8,
      rimIntensity: 0.95,
      exposure: 1.15,
    },
    platform: {
      coreHex: 0x233046,
      safePadHex: 0x26384d,
      fallingHex: 0x3b2f26,
      invisibleHex: 0x1e1b4b,
      bridgeHex: 0x38bdf8,
      bridgeEmissiveHex: 0x0284c7,
      timedHex: 0xc4b5fd,
      timedEmissiveHex: 0x7c3aed,
      bracketHex: 0x475569,
      accentDefaultHex: 0x06b6d4,
      rockTintHex: 0x94a3b8,
      roughness: 0.5,
      metalness: 0.68,
      clearcoat: 0.15,
      clearcoatRoughness: 0.4,
    },
    hazard: {
      baseHex: 0x1e222e,
      plasmaHex: 0xf43f5e,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xfb7185,
      coilHex: 0x38bdf8,
      arcHex: 0xfacc15,
      stripeTintHex: 0xffffff,
    },
    portal: {
      style: 'sky-gate',
      frameHex: 0x334155,
      ringAHex: 0x10b981,
      ringAEmissiveHex: 0x059669,
      ringBHex: 0x22d3ee,
      ringBEmissiveHex: 0x06b6d4,
      vortexTintHex: 0xffffff,
      haloHex: 0x10b981,
      frameMetalness: 0.88,
      frameRoughness: 0.25,
    },
    particles: {
      mode: 'float',
      colorHex: 0x38bdf8,
      opacity: 0.38,
      scale: [1, 1, 1],
      speed: 1.0,
    },
  },
  {
    id: 'neon-city',
    number: 2,
    levelRange: [11, 20],
    name: 'Futuristic Neon City',
    subtitle: 'Cyber-metropolis skyline & hyper-transit skyways',
    accentHexCss: '#f472b6',
    uiTextClass: 'text-pink-400 drop-shadow-[0_0_18px_rgba(244,114,182,0.55)]',
    uiDotClass: 'bg-pink-400',
    accentHex: 0xec4899,
    secondaryHex: 0x22d3ee,
    sky: {
      zenithHex: 0x07041a,
      midHex: 0x1a0b3b,
      horizonHex: 0x451254,
      accentAHex: 0xff2e93,
      accentBHex: 0x22d3ee,
      sunDir: [-0.35, 0.08, -0.92],
      shaderMode: 1,
      starDensity: 0.996,
    },
    fog: {
      bgHex: 0x0c0721,
      fogHex: 0x180b36,
      fogDensity: 0.0108,
    },
    lights: {
      hemiSkyHex: 0x67e8f9,
      hemiGroundHex: 0x2e1042,
      hemiIntensity: 0.9,
      keyHex: 0xd8f3ff,
      keyIntensity: 1.95,
      rimHex: 0xf43f5e,
      rimIntensity: 1.35,
      exposure: 1.18,
    },
    platform: {
      coreHex: 0x11182c,
      safePadHex: 0x162444,
      fallingHex: 0x3b1d36,
      invisibleHex: 0x23144a,
      bridgeHex: 0x22d3ee,
      bridgeEmissiveHex: 0x0891b2,
      timedHex: 0xf472b6,
      timedEmissiveHex: 0xdb2777,
      bracketHex: 0x29324d,
      accentDefaultHex: 0xe879f9,
      rockTintHex: 0x475569,
      roughness: 0.24,
      metalness: 0.85,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
    },
    hazard: {
      baseHex: 0x14172b,
      plasmaHex: 0xff2a6d,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xff7eb6,
      coilHex: 0x22d3ee,
      arcHex: 0xf0abfc,
      stripeTintHex: 0xfce7f3,
    },
    portal: {
      style: 'neon-arch',
      frameHex: 0x181c36,
      ringAHex: 0x22d3ee,
      ringAEmissiveHex: 0x06b6d4,
      ringBHex: 0xf472b6,
      ringBEmissiveHex: 0xdb2777,
      vortexTintHex: 0x67e8f9,
      haloHex: 0x22d3ee,
      frameMetalness: 0.92,
      frameRoughness: 0.16,
    },
    particles: {
      mode: 'rise',
      colorHex: 0xf472b6,
      opacity: 0.44,
      scale: [0.85, 2.2, 0.85],
      speed: 1.35,
    },
  },
  {
    id: 'ancient-temple',
    number: 3,
    levelRange: [21, 30],
    name: 'Ancient Gravity Temple',
    subtitle: 'Gilded sandstone monoliths & solar rune sanctuaries',
    accentHexCss: '#fbbf24',
    uiTextClass: 'text-amber-400 drop-shadow-[0_0_18px_rgba(251,191,36,0.55)]',
    uiDotClass: 'bg-amber-400',
    accentHex: 0xf59e0b,
    secondaryHex: 0x14b8a6,
    sky: {
      zenithHex: 0x140d1e,
      midHex: 0x3b2322,
      horizonHex: 0x854d27,
      accentAHex: 0xfbbf24,
      accentBHex: 0x2dd4bf,
      sunDir: [0.15, 0.18, -0.97],
      shaderMode: 2,
      starDensity: 0.995,
    },
    fog: {
      bgHex: 0x1b1218,
      fogHex: 0x2c1c18,
      fogDensity: 0.0098,
    },
    lights: {
      hemiSkyHex: 0xfde68a,
      hemiGroundHex: 0x2b1b12,
      hemiIntensity: 1.0,
      keyHex: 0xffd79a,
      keyIntensity: 2.15,
      rimHex: 0x14b8a6,
      rimIntensity: 0.95,
      exposure: 1.12,
    },
    platform: {
      coreHex: 0x5c4732,
      safePadHex: 0x3b5249,
      fallingHex: 0x733a24,
      invisibleHex: 0x2e2a45,
      bridgeHex: 0x2dd4bf,
      bridgeEmissiveHex: 0x0d9488,
      timedHex: 0xfbbf24,
      timedEmissiveHex: 0xb45309,
      bracketHex: 0x926e3a,
      accentDefaultHex: 0xf59e0b,
      rockTintHex: 0xb58d5e,
      roughness: 0.78,
      metalness: 0.24,
      clearcoat: 0.06,
      clearcoatRoughness: 0.65,
    },
    hazard: {
      baseHex: 0x36281c,
      plasmaHex: 0xf97316,
      plasmaEmissiveHex: 0xdc2626,
      sheathHex: 0xfdba74,
      coilHex: 0x2dd4bf,
      arcHex: 0xfde047,
      stripeTintHex: 0xfef3c7,
    },
    portal: {
      style: 'temple-sun',
      frameHex: 0x785932,
      ringAHex: 0x14b8a6,
      ringAEmissiveHex: 0x0d9488,
      ringBHex: 0xfbbf24,
      ringBEmissiveHex: 0xd97706,
      vortexTintHex: 0x99f6e4,
      haloHex: 0x2dd4bf,
      frameMetalness: 0.55,
      frameRoughness: 0.48,
    },
    particles: {
      mode: 'float',
      colorHex: 0xfcd34d,
      opacity: 0.42,
      scale: [1.15, 1.15, 1.15],
      speed: 0.85,
    },
  },
  {
    id: 'frozen-planet',
    number: 4,
    levelRange: [31, 40],
    name: 'Frozen Crystal Planet',
    subtitle: 'Glacial crystal canyons beneath shimmering auroras',
    accentHexCss: '#7dd3fc',
    uiTextClass: 'text-sky-300 drop-shadow-[0_0_18px_rgba(125,211,252,0.55)]',
    uiDotClass: 'bg-sky-300',
    accentHex: 0x7dd3fc,
    secondaryHex: 0x34d399,
    sky: {
      zenithHex: 0x05142b,
      midHex: 0x0d2d4e,
      horizonHex: 0x1c5c78,
      accentAHex: 0x34d399,
      accentBHex: 0xbae6fd,
      sunDir: [-0.45, 0.25, -0.85],
      shaderMode: 3,
      starDensity: 0.992,
    },
    fog: {
      bgHex: 0x091c34,
      fogHex: 0x102d47,
      fogDensity: 0.0095,
    },
    lights: {
      hemiSkyHex: 0xe0f2fe,
      hemiGroundHex: 0x0f2744,
      hemiIntensity: 1.08,
      keyHex: 0xf0f9ff,
      keyIntensity: 2.1,
      rimHex: 0x34d399,
      rimIntensity: 1.05,
      exposure: 1.16,
    },
    platform: {
      coreHex: 0x355f80,
      safePadHex: 0x2d6870,
      fallingHex: 0x43536b,
      invisibleHex: 0x274066,
      bridgeHex: 0x7dd3fc,
      bridgeEmissiveHex: 0x0284c7,
      timedHex: 0xa5f3fc,
      timedEmissiveHex: 0x0891b2,
      bracketHex: 0x7eaac7,
      accentDefaultHex: 0x38bdf8,
      rockTintHex: 0xbae6fd,
      roughness: 0.16,
      metalness: 0.35,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
    },
    hazard: {
      baseHex: 0x1e334a,
      plasmaHex: 0xfb7185,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xfda4af,
      coilHex: 0x67e8f9,
      arcHex: 0xe0f2fe,
      stripeTintHex: 0xe0f2fe,
    },
    portal: {
      style: 'crystal-prism',
      frameHex: 0x5f92b8,
      ringAHex: 0x34d399,
      ringAEmissiveHex: 0x059669,
      ringBHex: 0xbae6fd,
      ringBEmissiveHex: 0x38bdf8,
      vortexTintHex: 0xa5f3fc,
      haloHex: 0x34d399,
      frameMetalness: 0.45,
      frameRoughness: 0.14,
    },
    particles: {
      mode: 'fall',
      colorHex: 0xe0f2fe,
      opacity: 0.56,
      scale: [1.1, 1.1, 1.1],
      speed: 1.5,
    },
  },
  {
    id: 'volcanic-lava',
    number: 5,
    levelRange: [41, 50],
    name: 'Volcanic Lava World',
    subtitle: 'Obsidian calderas & superheated magma surges',
    accentHexCss: '#fb923c',
    uiTextClass: 'text-orange-400 drop-shadow-[0_0_18px_rgba(251,146,60,0.55)]',
    uiDotClass: 'bg-orange-400',
    accentHex: 0xf97316,
    secondaryHex: 0xfacc15,
    sky: {
      zenithHex: 0x140507,
      midHex: 0x330d0d,
      horizonHex: 0x7c1d12,
      accentAHex: 0xff6a1a,
      accentBHex: 0xfbbf24,
      sunDir: [0.25, -0.05, -0.95],
      shaderMode: 4,
      starDensity: 0.997,
    },
    fog: {
      bgHex: 0x180708,
      fogHex: 0x2b0d0b,
      fogDensity: 0.0112,
    },
    lights: {
      hemiSkyHex: 0xfdba74,
      hemiGroundHex: 0x450a0a,
      hemiIntensity: 0.95,
      keyHex: 0xffedd5,
      keyIntensity: 2.0,
      rimHex: 0xff5a1f,
      rimIntensity: 1.4,
      exposure: 1.14,
    },
    platform: {
      coreHex: 0x261d1c,
      safePadHex: 0x29322a,
      fallingHex: 0x451a12,
      invisibleHex: 0x2a1426,
      bridgeHex: 0xf97316,
      bridgeEmissiveHex: 0xc2410c,
      timedHex: 0xfacc15,
      timedEmissiveHex: 0xb45309,
      bracketHex: 0x4a3531,
      accentDefaultHex: 0xfb923c,
      rockTintHex: 0x573b36,
      roughness: 0.72,
      metalness: 0.36,
      clearcoat: 0.08,
      clearcoatRoughness: 0.5,
    },
    hazard: {
      baseHex: 0x1c1212,
      plasmaHex: 0xff4d1f,
      plasmaEmissiveHex: 0xea580c,
      sheathHex: 0xfdba74,
      coilHex: 0xf59e0b,
      arcHex: 0xfef08a,
      stripeTintHex: 0xffedd5,
    },
    portal: {
      style: 'volcanic-forge',
      frameHex: 0x291d1b,
      ringAHex: 0xf59e0b,
      ringAEmissiveHex: 0xd97706,
      ringBHex: 0xf97316,
      ringBEmissiveHex: 0xea580c,
      vortexTintHex: 0xfde68a,
      haloHex: 0xf59e0b,
      frameMetalness: 0.78,
      frameRoughness: 0.42,
    },
    particles: {
      mode: 'rise',
      colorHex: 0xfb923c,
      opacity: 0.55,
      scale: [0.95, 1.8, 0.95],
      speed: 1.75,
    },
  },
  {
    id: 'space-station',
    number: 6,
    levelRange: [51, 60],
    name: 'Space Station',
    subtitle: 'High-orbit titanium superstructure & solar arrays',
    accentHexCss: '#93c5fd',
    uiTextClass: 'text-blue-300 drop-shadow-[0_0_18px_rgba(147,197,253,0.55)]',
    uiDotClass: 'bg-blue-300',
    accentHex: 0x60a5fa,
    secondaryHex: 0x22d3ee,
    sky: {
      zenithHex: 0x02050d,
      midHex: 0x061024,
      horizonHex: 0x102a52,
      accentAHex: 0x93c5fd,
      accentBHex: 0x22d3ee,
      sunDir: [0.68, 0.32, -0.66],
      shaderMode: 0,
      starDensity: 0.989,
    },
    fog: {
      bgHex: 0x050914,
      fogHex: 0x0a1428,
      fogDensity: 0.0085,
    },
    lights: {
      hemiSkyHex: 0xdbeafe,
      hemiGroundHex: 0x0f172a,
      hemiIntensity: 0.92,
      keyHex: 0xffffff,
      keyIntensity: 2.25,
      rimHex: 0x38bdf8,
      rimIntensity: 1.15,
      exposure: 1.18,
    },
    platform: {
      coreHex: 0x334155,
      safePadHex: 0x1e404e,
      fallingHex: 0x473828,
      invisibleHex: 0x1f2b4d,
      bridgeHex: 0x60a5fa,
      bridgeEmissiveHex: 0x2563eb,
      timedHex: 0x38bdf8,
      timedEmissiveHex: 0x0284c7,
      bracketHex: 0x64748b,
      accentDefaultHex: 0x38bdf8,
      rockTintHex: 0x64748b,
      roughness: 0.32,
      metalness: 0.88,
      clearcoat: 0.45,
      clearcoatRoughness: 0.2,
    },
    hazard: {
      baseHex: 0x1e293b,
      plasmaHex: 0xf43f5e,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xfda4af,
      coilHex: 0x38bdf8,
      arcHex: 0xfacc15,
      stripeTintHex: 0xffffff,
    },
    portal: {
      style: 'orbital-airlock',
      frameHex: 0x475569,
      ringAHex: 0x10b981,
      ringAEmissiveHex: 0x059669,
      ringBHex: 0x60a5fa,
      ringBEmissiveHex: 0x2563eb,
      vortexTintHex: 0x93c5fd,
      haloHex: 0x10b981,
      frameMetalness: 0.92,
      frameRoughness: 0.22,
    },
    particles: {
      mode: 'orbit',
      colorHex: 0xbae6fd,
      opacity: 0.42,
      scale: [0.8, 0.8, 0.8],
      speed: 0.75,
    },
  },
  {
    id: 'dark-dimension',
    number: 7,
    levelRange: [61, 70],
    name: 'Dark Dimension',
    subtitle: 'Fractured void monoliths & ultraviolet gravity rifts',
    accentHexCss: '#a78bfa',
    uiTextClass: 'text-violet-400 drop-shadow-[0_0_18px_rgba(167,139,250,0.55)]',
    uiDotClass: 'bg-violet-400',
    accentHex: 0xa78bfa,
    secondaryHex: 0xe879f9,
    sky: {
      zenithHex: 0x04030e,
      midHex: 0x13092b,
      horizonHex: 0x291047,
      accentAHex: 0xa855f7,
      accentBHex: 0x6366f1,
      sunDir: [-0.25, 0.3, -0.92],
      shaderMode: 5,
      starDensity: 0.994,
    },
    fog: {
      bgHex: 0x080417,
      fogHex: 0x100726,
      fogDensity: 0.0124,
    },
    lights: {
      hemiSkyHex: 0xc4b5fd,
      hemiGroundHex: 0x0f0524,
      hemiIntensity: 0.88,
      keyHex: 0xe9d5ff,
      keyIntensity: 1.85,
      rimHex: 0xa855f7,
      rimIntensity: 1.45,
      exposure: 1.15,
    },
    platform: {
      coreHex: 0x16112e,
      safePadHex: 0x1d1a42,
      fallingHex: 0x2e1738,
      invisibleHex: 0x24174d,
      bridgeHex: 0xa78bfa,
      bridgeEmissiveHex: 0x6d28d9,
      timedHex: 0xe879f9,
      timedEmissiveHex: 0xa21caf,
      bracketHex: 0x372c61,
      accentDefaultHex: 0xa855f7,
      rockTintHex: 0x4c3a75,
      roughness: 0.38,
      metalness: 0.72,
      clearcoat: 0.52,
      clearcoatRoughness: 0.22,
    },
    hazard: {
      baseHex: 0x171029,
      plasmaHex: 0xf43f5e,
      plasmaEmissiveHex: 0xbe123c,
      sheathHex: 0xe879f9,
      coilHex: 0xa78bfa,
      arcHex: 0xf0abfc,
      stripeTintHex: 0xf5d0fe,
    },
    portal: {
      style: 'void-rift',
      frameHex: 0x231a42,
      ringAHex: 0xc084fc,
      ringAEmissiveHex: 0x7c3aed,
      ringBHex: 0x818cf8,
      ringBEmissiveHex: 0x4f46e5,
      vortexTintHex: 0xd8b4fe,
      haloHex: 0xc084fc,
      frameMetalness: 0.82,
      frameRoughness: 0.28,
    },
    particles: {
      mode: 'void',
      colorHex: 0xc084fc,
      opacity: 0.48,
      scale: [1.05, 1.05, 1.05],
      speed: 1.25,
    },
  },
  {
    id: 'alien-planet',
    number: 8,
    levelRange: [71, 80],
    name: 'Alien Planet',
    subtitle: 'Bioluminescent xenobiology & twin exo-suns',
    accentHexCss: '#34d399',
    uiTextClass: 'text-emerald-400 drop-shadow-[0_0_18px_rgba(52,211,153,0.55)]',
    uiDotClass: 'bg-emerald-400',
    accentHex: 0x10b981,
    secondaryHex: 0xf472b6,
    sky: {
      zenithHex: 0x041819,
      midHex: 0x0c3435,
      horizonHex: 0x175c50,
      accentAHex: 0x2dd4bf,
      accentBHex: 0xf472b6,
      sunDir: [0.42, 0.26, -0.87],
      shaderMode: 5,
      starDensity: 0.993,
    },
    fog: {
      bgHex: 0x071a1c,
      fogHex: 0x0e2f30,
      fogDensity: 0.0108,
    },
    lights: {
      hemiSkyHex: 0x99f6e4,
      hemiGroundHex: 0x1f0e29,
      hemiIntensity: 1.0,
      keyHex: 0xd1fae5,
      keyIntensity: 2.0,
      rimHex: 0xf472b6,
      rimIntensity: 1.3,
      exposure: 1.15,
    },
    platform: {
      coreHex: 0x173836,
      safePadHex: 0x1b473a,
      fallingHex: 0x3b2a3e,
      invisibleHex: 0x1b3347,
      bridgeHex: 0x34d399,
      bridgeEmissiveHex: 0x059669,
      timedHex: 0xf472b6,
      timedEmissiveHex: 0xdb2777,
      bracketHex: 0x2d5952,
      accentDefaultHex: 0x10b981,
      rockTintHex: 0x4f7f73,
      roughness: 0.44,
      metalness: 0.32,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    },
    hazard: {
      baseHex: 0x1c282a,
      plasmaHex: 0xfb7185,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xf9a8d4,
      coilHex: 0x2dd4bf,
      arcHex: 0x6ee7b7,
      stripeTintHex: 0xd1fae5,
    },
    portal: {
      style: 'alien-bio',
      frameHex: 0x1f4541,
      ringAHex: 0x34d399,
      ringAEmissiveHex: 0x059669,
      ringBHex: 0xf472b6,
      ringBEmissiveHex: 0xdb2777,
      vortexTintHex: 0x6ee7b7,
      haloHex: 0x34d399,
      frameMetalness: 0.42,
      frameRoughness: 0.35,
    },
    particles: {
      mode: 'float',
      colorHex: 0x6ee7b7,
      opacity: 0.5,
      scale: [1.25, 1.25, 1.25],
      speed: 1.1,
    },
  },
  {
    id: 'cybernetic-world',
    number: 9,
    levelRange: [81, 90],
    name: 'Cybernetic World',
    subtitle: 'Quantum server monoliths & digital firewall grids',
    accentHexCss: '#4ade80',
    uiTextClass: 'text-green-400 drop-shadow-[0_0_18px_rgba(74,222,128,0.55)]',
    uiDotClass: 'bg-green-400',
    accentHex: 0x22c55e,
    secondaryHex: 0x22d3ee,
    sky: {
      zenithHex: 0x020c08,
      midHex: 0x05201a,
      horizonHex: 0x0a3d33,
      accentAHex: 0x22c55e,
      accentBHex: 0x06b6d4,
      sunDir: [0.0, 0.14, -0.98],
      shaderMode: 1,
      starDensity: 0.995,
    },
    fog: {
      bgHex: 0x04100d,
      fogHex: 0x071f1a,
      fogDensity: 0.0105,
    },
    lights: {
      hemiSkyHex: 0x86efac,
      hemiGroundHex: 0x071a16,
      hemiIntensity: 0.95,
      keyHex: 0xecfdf5,
      keyIntensity: 2.05,
      rimHex: 0x22c55e,
      rimIntensity: 1.35,
      exposure: 1.16,
    },
    platform: {
      coreHex: 0x122124,
      safePadHex: 0x15332b,
      fallingHex: 0x2b2919,
      invisibleHex: 0x122638,
      bridgeHex: 0x22d3ee,
      bridgeEmissiveHex: 0x0891b2,
      timedHex: 0x4ade80,
      timedEmissiveHex: 0x16a34a,
      bracketHex: 0x2a4245,
      accentDefaultHex: 0x4ade80,
      rockTintHex: 0x3b5954,
      roughness: 0.22,
      metalness: 0.9,
      clearcoat: 0.55,
      clearcoatRoughness: 0.15,
    },
    hazard: {
      baseHex: 0x121c1e,
      plasmaHex: 0xf43f5e,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xfda4af,
      coilHex: 0x4ade80,
      arcHex: 0xfacc15,
      stripeTintHex: 0xecfdf5,
    },
    portal: {
      style: 'cyber-hex',
      frameHex: 0x1a2e33,
      ringAHex: 0x4ade80,
      ringAEmissiveHex: 0x16a34a,
      ringBHex: 0x22d3ee,
      ringBEmissiveHex: 0x0891b2,
      vortexTintHex: 0x86efac,
      haloHex: 0x4ade80,
      frameMetalness: 0.92,
      frameRoughness: 0.18,
    },
    particles: {
      mode: 'matrix',
      colorHex: 0x4ade80,
      opacity: 0.48,
      scale: [0.6, 2.8, 0.6],
      speed: 2.0,
    },
  },
  {
    id: 'cosmic-legendary',
    number: 10,
    levelRange: [91, 100],
    name: 'Legendary Cosmic Dimension',
    subtitle: 'Astral star-forge sanctum & celestial infinity crown',
    accentHexCss: '#fbbf24',
    uiTextClass: 'text-amber-300 drop-shadow-[0_0_20px_rgba(251,191,36,0.6)]',
    uiDotClass: 'bg-amber-300',
    accentHex: 0xfbbf24,
    secondaryHex: 0x38bdf8,
    sky: {
      zenithHex: 0x0a051f,
      midHex: 0x2e143d,
      horizonHex: 0x5c3824,
      accentAHex: 0xfbbf24,
      accentBHex: 0x38bdf8,
      sunDir: [0.22, 0.24, -0.94],
      shaderMode: 6,
      starDensity: 0.988,
    },
    fog: {
      bgHex: 0x140a24,
      fogHex: 0x241233,
      fogDensity: 0.0088,
    },
    lights: {
      hemiSkyHex: 0xfef3c7,
      hemiGroundHex: 0x1e0e33,
      hemiIntensity: 1.06,
      keyHex: 0xfff7ed,
      keyIntensity: 2.25,
      rimHex: 0xfbbf24,
      rimIntensity: 1.35,
      exposure: 1.2,
    },
    platform: {
      coreHex: 0x252042,
      safePadHex: 0x26334d,
      fallingHex: 0x452b20,
      invisibleHex: 0x2e1f54,
      bridgeHex: 0x38bdf8,
      bridgeEmissiveHex: 0x0284c7,
      timedHex: 0xfbbf24,
      timedEmissiveHex: 0xd97706,
      bracketHex: 0x9c7b38,
      accentDefaultHex: 0xfbbf24,
      rockTintHex: 0x7a6c9e,
      roughness: 0.2,
      metalness: 0.84,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    },
    hazard: {
      baseHex: 0x1e1836,
      plasmaHex: 0xf43f5e,
      plasmaEmissiveHex: 0xe11d48,
      sheathHex: 0xfda4af,
      coilHex: 0xfbbf24,
      arcHex: 0x67e8f9,
      stripeTintHex: 0xfef3c7,
    },
    portal: {
      style: 'cosmic-crown',
      frameHex: 0x8f6b29,
      ringAHex: 0xfbbf24,
      ringAEmissiveHex: 0xd97706,
      ringBHex: 0x38bdf8,
      ringBEmissiveHex: 0x0284c7,
      vortexTintHex: 0xfef08a,
      haloHex: 0xfbbf24,
      frameMetalness: 0.94,
      frameRoughness: 0.14,
    },
    particles: {
      mode: 'orbit',
      colorHex: 0xfde68a,
      opacity: 0.52,
      scale: [1.15, 1.15, 1.15],
      speed: 1.15,
    },
  },
];

export function getWorldById(id: WorldThemeId): WorldTheme {
  return WORLDS.find((w) => w.id === id) ?? WORLDS[0];
}

export function getWorldForLevel(levelNumber: number, levelId?: string): WorldTheme {
  if (levelId && levelId.startsWith('coop-')) {
    const worldIdx = Math.max(0, Math.min(WORLDS.length - 1, Math.floor((levelNumber - 1) / 2)));
    return WORLDS[worldIdx];
  }

  if (levelId && levelId.startsWith('boss-arena-')) {
    const parsed = Number.parseInt(levelId.replace('boss-arena-', ''), 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= WORLDS.length) {
      return WORLDS[parsed - 1];
    }
  }

  if (levelNumber > 100) {
    const bossIdx = Math.max(0, Math.min(WORLDS.length - 1, levelNumber - 101));
    return WORLDS[bossIdx];
  }

  const worldIdx = Math.max(0, Math.min(WORLDS.length - 1, Math.floor((levelNumber - 1) / 10)));
  return WORLDS[worldIdx];
}
