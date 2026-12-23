/** Central tuning values for the diorama. Units are metres unless noted. */
export const CFG = {
  base: { half: 120, depth: 30 },
  engine: {
    /** uniform scale of the whole engine (radii and heights) relative to the original build */
    scale: 1.16,
    apronRadius: 62,
    baseRadius: 52,
    drumR: 27,
    collarY: 40,
    crownBase: 46,
    crownTop: 66,
    coreY: 58.5,
    top: 68,
  },
  camera: {
    fov: 33,
    azimuth: Math.PI / 4, // default: south-east
    elevation: 0.63, // ~36 degrees, low enough to read the cutaway sides while keeping the isometric feel
    radius: 445,
    target: [0, 0, 0] as [number, number, number],
    minRadius: 14,
    maxRadius: 720,
    minElevation: 0.1,
    maxElevation: 1.45,
  },
  colors: {
    backgroundTop: '#d5e0e9',
    backgroundMid: '#c6d5e1',
    backgroundBottom: '#b7c9d8',
    fog: '#c2d1de',
    snow: '#eef3f7',
    snowShade: '#c9d8e5',
    ice: '#aed8e8',
    steel: '#6f7982',
    steelDark: '#3b434a',
    steelLight: '#98a2aa',
    concrete: '#a3abb0',
    concreteDark: '#727c83',
    yellow: '#e6b32e',
    orange: '#d2672c',
    energy: '#7fd4ff',
    core: '#d6f2ff',
    warm: '#ffb46b',
  },
  timing: {
    windPeriod: 27,
    windDuration: 5.6,
    /** Full engine startup cycle: idle, then preheat, burn, decay. */
    enginePeriod: 36,
    engineWarm: 2.4,
    engineBurn: 7.5,
    engineDecay: 3.0,
  },
  budget: {
    snowCount: 4200,
    windCount: 680,
    steamCount: 300,
    sparkCount: 300,
    workers: 22,
  },
} as const;
