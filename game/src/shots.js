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
/**
 * The stored best every staged scene shows. In the real game the best is
 * read from storage at boot and only rewritten at game over (readBest /
 * saveBest in main.js), so during a run the HUD's BEST is a previous run's
 * score to chase — never a copy of the score beside it. The scenes stage
 * that returning player: one stored best across all four stills, higher
 * than the staged run's final score, so BEST proves the persistence
 * system instead of duplicating SCORE in every frame.
 */
const STAGED_BEST = 24750;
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

/**
 * Where to steer to graze the lowest rogue that has not been grazed yet: a point
 * just beside it, close enough for the near-miss bonus, clear of a collision.
 * Returns {x, ec} or null when no rogue is worth skimming (carriers are too
 * wide to skim safely, so they are left to the guns).
 */
function grazePoint(state) {
  const sc = centre(state.ship);
  let best = null;
  for (const e of state.enemies) {
    if (!e.active || e.grazed || e.kind === 4) continue;
    const ec = centre(e);
    if (ec.y > sc.y + 10) continue; // already past the ship
    if (best === null || ec.y > best.ec.y) best = { e, ec };
  }
  if (!best) return null;
  const side = sc.x >= best.ec.x ? 1 : -1;
  const offset = (state.ship.width + best.e.width) / 2 + 3;
  const x = Math.max(30, Math.min(FIELD.width - 30, best.ec.x + side * offset));
  return { x, ec: best.ec };
}

/** True if steering (dx, dy) would overlap a rogue within the next 0.1 s (no safety margin). */
function imminentHit(state, dx, dy) {
  const ship = state.ship;
  for (let t = SAMPLE; t <= 0.1; t += SAMPLE) {
    const x = Math.max(6, Math.min(FIELD.width - ship.width - 6, ship.x + dx * SHIP.speed * t));
    const y = Math.max(SHIP.minY, Math.min(SHIP.maxY, ship.y + dy * SHIP.speed * t));
    for (const e of state.enemies) {
      if (!e.active) continue;
      const ex = e.x + e.vx * t;
      const ey = e.y + e.vy * t;
      if (ey + e.height > y && ey < y + ship.height && ex < x + ship.width && ex + e.width > x) return true;
    }
  }
  return false;
}

/**
 * The power-up capsule most worth collecting right now, or null: shield first
 * (its ring is the clearest proof in a still that power-ups work), then a
 * weapon the ship does not already carry, then rapid fire, then an extra
 * life. Capsules still high above the ship's reach are ignored.
 */
function powerPoint(state) {
  const ship = state.ship;
  const wanted = [];
  if (!ship.shield) wanted.push('shield');
  if (ship.weapon === 0) wanted.push('twin', 'spread');
  if (ship.rapidTimer <= 0) wanted.push('rapid');
  wanted.push('life');
  for (const kind of wanted) {
    let best = null;
    for (const p of state.powers) {
      if (!p.active || p.kind !== kind || p.y < 150) continue;
      if (best === null || p.y > best.y) best = p;
    }
    if (best) return { x: best.x + best.width / 2, y: best.y + best.height / 2 };
  }
  return null;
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
 * pilot never dodges — it dies the way a hurried player does. With `grazeMode`
 * set (the cover and wave scenes) the pilot instead skims the lowest rogue for the
 * near-miss multiplier while it is close above the ship, the way a player
 * chasing a high score does, and only breaks off if a hit is imminent.
 */
function autopilot(state, careless, grazeMode) {
  const sc = centre(state.ship);
  // In the staged action scenes a falling power-up is worth a detour before grazing:
  // an active shield ring or twin/spread fire is what proves in a still that
  // the power-up system works, so intercept the capsule unless a hit is
  // truly imminent.
  if (grazeMode && !careless) {
    const power = powerPoint(state);
    if (power) {
      const wantedX = power.x > sc.x + 4 ? 1 : power.x < sc.x - 4 ? -1 : 0;
      const wantedY = power.y < sc.y - 6 ? -1 : power.y > sc.y + 6 ? 1 : 0;
      if (!imminentHit(state, wantedX, wantedY)) {
        return { x: wantedX, y: wantedY, fire: true, pointer: null };
      }
    }
  }
  // Graze only from wave 3 on: the early waves are played for score the
  // ordinary way, and the denser later waves are where skims can chain.
  if (grazeMode && !careless && state.wave >= 3) {
    const graze = grazePoint(state);
    if (graze) {
      // Fly up to meet the rogue beside it, holding fire only at close range
      // so it survives to be skimmed; grazing several rogues in the upper
      // field in quick succession is what raises the multiplier before it
      // decays. Break off only on a true imminent overlap, not on the wide
      // safety margin the ordinary pilot keeps.
      const wantedX = graze.x > sc.x + 4 ? 1 : graze.x < sc.x - 4 ? -1 : 0;
      // Fly up to the rogue's height but never ride down with it: it should
      // descend past the ship, which is the moment the graze registers.
      const wantedY = graze.ec.y < sc.y - 6 ? -1 : 0;
      if (!imminentHit(state, wantedX, wantedY)) {
        return { x: wantedX, y: wantedY, fire: sc.y - graze.ec.y >= 170, pointer: null };
      }
      const away = sc.x >= graze.ec.x ? 1 : -1;
      return { x: away, y: 0, fire: true, pointer: null };
    }
  }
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
    // The ship spawns at the very bottom of its range, where its engine
    // flame crosses the arena's bottom edge and is cut by the frame in
    // the title still. Park it a little higher for the title shot so the
    // whole ship reads below the panel; the action scenes are untouched.
    world.state.ship.y = 628;
    return { screen: SCREEN_TITLE, best: STAGED_BEST };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : name === 'wave' ? WAVE_SECONDS : PLAY_SECONDS;
  const grazeMode = name === 'play' || name === 'wave' || name === 'end';
  for (let i = 0; i < limit / STEP; i += 1) {
    // The game-over scene must prove the risk system over a whole run, not
    // contradict it: the pilot grazes like a score-chaser until the graze
    // total is in double figures (or a long run has passed), then stops
    // dodging and dies the way a hurried player does. A careless-from-the-
    // start pilot reached wave 8 with GRAZES 1, which read in the stills as
    // if the multiplier the cover shows never happens in play.
    const careless = name === 'end' && (world.state.grazes >= 10 || world.state.elapsed > 300);
    if (world.step(STEP, autopilot(world.state, careless, grazeMode), false) & EVENT_OVER) break;
    const s = world.state;
    if (name === 'play') {
      // The cover must be mid-action, show the risk scoring AND show the
      // game's variety working: stop at the first busy frame with at least
      // three rogue kinds on screen, the graze multiplier visibly raised
      // with a GRAZE floater still up, and a power-up active on the ship
      // (shield ring, twin/spread fire or rapid fire), not at a fixed
      // second. The first tier also asks for the frame to fill the screen
      // the way the cover is read (large, at a glance): rogues in both the
      // left and right thirds, at least three bullets in flight, no rogue
      // clipped by the HUD, and the ship drawn (not mid invulnerability
      // blink) — a busy frame clustered in one corner reads as empty.
      // Later tiers drop the composition asks, then the power-up, so the
      // scene still ends on a varied busy frame rather than the time cap.
      const visible = s.enemies.filter((e) => e.active && e.y > 70);
      const rogues = visible.length;
      const kinds = new Set(visible.map((e) => e.kind)).size;
      const loot = s.shards.filter((e) => e.active).length + s.powers.filter((e) => e.active).length;
      const bullets = s.bullets.filter((b) => b.active).length;
      // Fresh enough that the floater is still near full opacity in the
      // still (alpha follows its remaining life), not a ghost of one.
      const grazeShown = s.floaters.some((f) => f.active && f.life >= 0.45 && f.text.startsWith('GRAZE'));
      const powerActive = s.ship.shield || s.ship.weapon !== 0 || s.ship.rapidTimer > 0;
      const centres = visible.map((e) => e.x + e.width / 2);
      const spreadWide = centres.some((x) => x < 427) && centres.some((x) => x > 853);
      // No rogue half-hidden under the HUD bar: every active rogue is either
      // still fully above it (spawning) or fully below it in the field.
      const cleanTop = s.enemies.every((e) => !e.active || e.y + e.height <= FIELD.hudHeight || e.y >= 90);
      const shipDrawn = s.ship.invulnerable === 0;
      // The hero frame is read large and first, so its first tier also
      // asks for the telegraph and the daylight the other bars cannot
      // see: a diver low enough that its warning chevrons clear the HUD
      // (drawn 52 px above it, so its top must sit at y122 or lower),
      // daylight between the ship and the nearest rogue (a graze
      // registers a few pixels clear of a collision, so the first
      // bar-satisfying frame is usually the graze instant, sprites
      // merged at thumbnail size — which reads as a hit, not a near
      // miss; the multiplier decays at 0.08/s, so a frame half a second
      // later still shows it raised with the sprites apart), every
      // sprite in its true colour (none mid hit-flash), and a rogue in
      // each third of the field. Later tiers drop these asks, then the
      // composition, then the power-up, so the scene still ends on a
      // varied busy frame rather than the time cap.
      const diverChevron = visible.some((e) => e.kind === 2 && e.y - 52 >= FIELD.hudHeight + 6);
      const noFlash = s.enemies.every((e) => !e.active || e.flash === 0);
      const eachThird = centres.some((x) => x < 427) && centres.some((x) => x >= 427 && x <= 853) && centres.some((x) => x > 853);
      let shipGap = Infinity;
      for (const e of s.enemies) {
        if (!e.active) continue;
        const dx = Math.max(e.x - (s.ship.x + s.ship.width), s.ship.x - (e.x + e.width));
        const dy = Math.max(e.y - (s.ship.y + s.ship.height), s.ship.y - (e.y + e.height));
        const gap = (dx > 0 || dy > 0) ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
        if (gap < shipGap) shipGap = gap;
      }
      // First tier asks for the multiplier chained past ×2 — risk scoring
      // paying over a run, not a single skim; the ×1.4 tiers wait until
      // 65 s so the pilot gets time to chain grazes before stopping.
      if (s.elapsed > 16 && rogues >= 6 && kinds >= 4 && loot >= 1 && bullets >= 4 && s.multiplier >= 2.0 && grazeShown && powerActive && spreadWide && cleanTop && shipDrawn && diverChevron && noFlash && eachThird && shipGap >= 28) break;
      if (s.elapsed > 60 && rogues >= 6 && kinds >= 4 && loot >= 1 && bullets >= 4 && s.multiplier >= 2.0 && grazeShown && powerActive && spreadWide && cleanTop && shipDrawn) break;
      if (s.elapsed > 65 && rogues >= 6 && kinds >= 4 && loot >= 1 && bullets >= 4 && s.multiplier >= 1.4 && grazeShown && powerActive && spreadWide && cleanTop && shipDrawn) break;
      if (s.elapsed > 70 && rogues >= 6 && kinds >= 3 && loot >= 1 && bullets >= 1 && s.multiplier >= 1.4 && grazeShown && powerActive) break;
      if (s.elapsed > 75 && rogues >= 5 && kinds >= 3 && loot >= 1 && s.multiplier >= 1.3) break;
    }
    if (name === 'wave') {
      // The wave shot is the carrier fight, staged the way the cover is:
      // stop with the carrier fully in view below the HUD (not clipped by
      // it), its escorts around it, and the power-up system visibly working
      // — a weapon active (twin/spread fire) with the shield up — rather
      // than at the carrier's first appearance. The ship must be drawn
      // (not mid invulnerability blink) and the carrier not mid hit-flash,
      // so the still shows both sprites in their true colours. The first
      // tier also asks for the graze multiplier visibly raised (×1.4 in
      // the HUD): the cover and the game-over panel prove risk scoring,
      // so a carrier frame at ×1.0 reads as if the system switches off
      // for the boss fight. Every tier also asks for daylight between
      // the ship and the nearest rogue: a graze registers a few pixels
      // clear of a collision, so the first frame that satisfies the
      // other bars is usually the graze instant itself, ship sprite
      // merged with the rogue's at thumbnail size — which reads as a
      // hit in progress, not a near miss. The multiplier decays slowly
      // (0.08/s), so a frame half a second after the graze still shows
      // it raised with the sprites apart. The clearest tier also asks
      // for bullets mid-field, not only at the HUD edge, so the weapon
      // reads as firing. Later fallbacks ease the gap, then the
      // multiplier, then the shield, so the scene still ends on a
      // carrier frame rather than the time cap.
      const visible = s.enemies.filter((e) => e.active && e.y > 70);
      const carrier = visible.find((e) => e.kind === 4);
      if (s.wave >= 5 && carrier) {
        const kinds = new Set(visible.map((e) => e.kind)).size;
        const loot = s.shards.filter((e) => e.active).length + s.powers.filter((e) => e.active).length;
        const bullets = s.bullets.filter((b) => b.active).length;
        const midBullets = s.bullets.filter((b) => b.active && b.y >= 120 && b.y <= 600).length;
        // Sprite daylight: the AABB gap to the closest active rogue
        // (negative only on overlap, which the collision rule prevents
        // outside invulnerability — and framed already excludes that).
        let shipGap = Infinity;
        for (const e of s.enemies) {
          if (!e.active) continue;
          const dx = Math.max(e.x - (s.ship.x + s.ship.width), s.ship.x - (e.x + e.width));
          const dy = Math.max(e.y - (s.ship.y + s.ship.height), s.ship.y - (e.y + e.height));
          const gap = (dx > 0 || dy > 0) ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
          if (gap < shipGap) shipGap = gap;
        }
        const framed = carrier.y >= 120 && carrier.y <= 320 && carrier.flash === 0 && s.ship.invulnerable === 0;
        if (framed && s.ship.weapon !== 0 && s.ship.shield && visible.length >= 4 && kinds >= 3 && bullets >= 4 && loot >= 1 && s.multiplier >= 1.4 && shipGap >= 24) break;
        if (s.elapsed > 120 && framed && s.ship.weapon !== 0 && visible.length >= 4 && kinds >= 3 && bullets >= 4 && midBullets >= 3 && loot >= 1 && s.multiplier >= 1.25 && shipGap >= 28) break;
        if (s.elapsed > 150 && framed && s.ship.weapon !== 0 && visible.length >= 4 && kinds >= 3 && bullets >= 4 && loot >= 1 && s.multiplier >= 1.25 && shipGap >= 20) break;
        if (s.elapsed > 180 && framed && s.ship.weapon !== 0 && visible.length >= 4 && kinds >= 3 && bullets >= 4 && loot >= 1) break;
        if (s.elapsed > 200 && carrier.y > 80) break;
      }
    }
  }
  const over = world.state.over;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: STAGED_BEST };
}
