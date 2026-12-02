// The screenshot scenes behind ?shot=start|play|wave|end. Each one plays the real
// rules forward from a fresh world for a fixed number of steps, steered by an
// autopilot that looks ahead: it projects each rogue's path, sidesteps whatever
// would land on the ship, leads its target when firing, and detours for
// star-shards and power-ups only when the way is clear. The frame is what a
// short game really looks like, and the same seed always gives the same frame.
import { FIELD, SHIP, STEP } from './config.js';
import { EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 4;
const PLAY_SECONDS = 90; // cap; the scene stops earlier at the first busy frame
const WAVE_SECONDS = 240; // long enough to reach the wave-5 carrier
const END_LIMIT_SECONDS = 600;
/** How far ahead, in seconds, the pilot projects rogue paths before choosing a move. */
const HORIZON = 0.9;
const SAMPLE = 1 / 30;
const DIRECTIONS = [0, -1, 1];
/** Extra room, each side, kept between the ship and a rogue's projected path. */
const MARGIN = 8;

function centre(e) {
  return { x: e.x + e.width / 2, y: e.y + e.height / 2 };
}

/** Seconds until steering in `direction` (-1, 0, 1) puts the ship under a rogue; Infinity if never. */
function timeToHit(state, direction) {
  const ship = state.ship;
  for (let t = SAMPLE; t <= HORIZON; t += SAMPLE) {
    const x = Math.max(6, Math.min(FIELD.width - ship.width - 6, ship.x + direction * SHIP.speed * t));
    for (const e of state.enemies) {
      if (!e.active) continue;
      const ex = e.x + e.vx * t;
      const ey = e.y + e.vy * t;
      if (ey + e.height > ship.y && ey < ship.y + ship.height && ex < x + ship.width + MARGIN && ex + e.width > x - MARGIN) return t;
    }
  }
  return Infinity;
}

/** The lowest rogue (the most urgent target), with its centre led by bullet travel time. */
function aimPoint(state) {
  const sc = centre(state.ship);
  let best = null;
  for (const e of state.enemies) {
    if (!e.active) continue;
    const ec = centre(e);
    if (ec.y > sc.y) continue;
    if (best === null || ec.y > best.ec.y) best = { e, ec };
  }
  if (!best) return null;
  const travel = Math.max(0, (sc.y - best.ec.y) / SHIP.bulletSpeed);
  return best.ec.x + best.e.vx * travel;
}

/** The lowest collectible worth steering for (power-ups first, then shards), or null. */
function prizePoint(state) {
  let best = null;
  for (const p of state.powers) {
    if (!p.active) continue;
    if (best === null || p.y > best.y) best = { x: p.x + p.width / 2, y: p.y };
  }
  if (best) return best.x;
  for (const s of state.shards) {
    if (!s.active) continue;
    if (best === null || s.y > best.y) best = { x: s.x + s.width / 2, y: s.y };
  }
  return best ? best.x : null;
}

/**
 * Steer like a competent player: among the directions that stay safe for the
 * whole horizon, take the one toward the aim point (or a prize when no rogue
 * is low); if none is safe, take the one hit last. With `careless` set the
 * pilot never dodges — it dies the way a hurried player does.
 */
function autopilot(state, careless) {
  const sc = centre(state.ship);
  const aim = aimPoint(state);
  const prize = prizePoint(state);
  const targetX = aim !== null ? aim : (prize !== null ? prize : FIELD.width / 2);
  const wanted = targetX > sc.x + 6 ? 1 : targetX < sc.x - 6 ? -1 : 0;
  let direction = wanted;
  if (!careless) {
    let bestTime = timeToHit(state, wanted);
    if (bestTime !== Infinity) {
      for (const d of DIRECTIONS) {
        const t = timeToHit(state, d);
        if (t > bestTime) {
          bestTime = t;
          direction = d;
        }
      }
    }
  }
  return { x: direction, y: 0, fire: true, pointer: null };
}

/**
 * Set `world` to the named scene (start, play, wave or end; any other name is
 * start) and return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'wave' && name !== 'end') {
    for (let i = 0; i < START_SECONDS / STEP; i += 1) world.step(STEP, { x: 0, y: 0, fire: false, pointer: null }, true);
    return { screen: SCREEN_TITLE, best: 0 };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : name === 'wave' ? WAVE_SECONDS : PLAY_SECONDS;
  const careless = name === 'end';
  for (let i = 0; i < limit / STEP; i += 1) {
    if (world.step(STEP, autopilot(world.state, careless), false) & EVENT_OVER) break;
    const s = world.state;
    if (name === 'play') {
      // The cover must be mid-action: stop at the first busy frame (several rogues
      // on screen, shards or a power-up falling), not at a fixed second.
      const rogues = s.enemies.filter((e) => e.active && e.y > 70).length;
      const loot = s.shards.filter((e) => e.active).length + s.powers.filter((e) => e.active).length;
      if (s.elapsed > 16 && rogues >= 4 && loot >= 2) break;
    }
    if (name === 'wave') {
      // Stop once the carrier has descended into full view below the HUD.
      const carrier = s.enemies.find((e) => e.active && e.kind === 4);
      if (s.wave >= 5 && carrier && carrier.y > 80) break;
    }
  }
  const over = world.state.over;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score };
}
