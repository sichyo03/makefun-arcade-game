// Comet Shepherd — every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720, hudHeight: 64 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

export const SHIP = {
  width: 46,
  height: 38,
  speed: 520,
  minY: 400,
  maxY: 664,
  invulnerable: 2.0,
  fireInterval: 0.16,
  rapidInterval: 0.085,
  bulletSpeed: 760,
  bulletWidth: 5,
  bulletHeight: 16,
};

export const LIVES = 3;

/** The five rogue kinds the shepherd must break up, weakest first. */
export const KIND_DRIFT = 0; // slow rock, straight down
export const KIND_WEAVER = 1; // shard that snakes side to side
export const KIND_DIVER = 2; // fast comet that angles at the ship
export const KIND_SPLITTER = 3; // big boulder that breaks into two drifters
export const KIND_CARRIER = 4; // slow barge, many hits, drops a power-up

export const ENEMY = {
  [KIND_DRIFT]: { hp: 1, width: 42, height: 38, speed: 105, points: 50, shards: 1 },
  [KIND_WEAVER]: { hp: 1, width: 34, height: 34, speed: 130, points: 80, shards: 1 },
  [KIND_DIVER]: { hp: 1, width: 30, height: 44, speed: 330, points: 120, shards: 2 },
  [KIND_SPLITTER]: { hp: 3, width: 74, height: 66, speed: 72, points: 150, shards: 2 },
  [KIND_CARRIER]: { hp: 14, width: 150, height: 84, speed: 46, points: 500, shards: 6 },
};

/** Wave n fields this many rogues; the mix unlocks a new kind every wave up to the carrier. */
export const WAVE = {
  baseCount: 6,
  perWave: 2,
  spawnInterval: 0.85,
  bannerSeconds: 1.6,
  speedGrowth: 0.045, // +4.5% enemy speed per wave
  clearBonus: 100,
};

export const SHARD = { size: 16, speed: 150, points: 25, magnetRadius: 90 };

/** Power-up capsules: T twin shot, S spread, R rapid fire, O shield, + extra life. */
export const POWER = {
  size: 30,
  speed: 140,
  duration: 12,
  dropChance: 0.09, // from ordinary rogues; carriers always drop one
};

export const GRAZE = { radius: 30, points: 5, multiplierStep: 0.25, multiplierMax: 8, decayPerSecond: 0.08 };

export const POOL = { enemies: 48, bullets: 96, shards: 64, powers: 12, particles: 160 };

export const PALETTE = {
  backdrop: '#05070f',
  sky: '#0a0f24',
  nebulaA: '#16235c',
  nebulaB: '#2b1055',
  star: '#cfe4ff',
  ship: '#37e0c8',
  shipDark: '#0e7a6d',
  engine: '#ffb347',
  bullet: '#ffe66d',
  drift: '#b08968',
  weaver: '#ff4fd8',
  diver: '#ff7b39',
  splitter: '#9b8cf2',
  carrier: '#ff5468',
  shard: '#7df9ff',
  power: '#5cff8f',
  shield: '#6db3ff',
  panel: '#101735',
  panelEdge: '#2e4a8f',
  text: '#f2f6ff',
  muted: '#93a7d4',
  danger: '#ff5468',
  gold: '#ffd166',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'comet-shepherd.best';
