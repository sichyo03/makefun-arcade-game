// Comet Shepherd's rules and state, with no drawing and no browser in it: the ship,
// five kinds of rogue, bullets, star-shards, power-ups, waves, score, lives and the
// graze multiplier. step() advances one fixed step and returns what happened as bit
// flags, so the caller can react (sound, announcements) without the world knowing
// about screens. Nothing here allocates after createWorld returns: every entity
// lives in a pool made once at boot.
import {
  ENEMY, FIELD, GRAZE, KIND_CARRIER, KIND_DIVER, KIND_DRIFT, KIND_SPLITTER,
  KIND_WEAVER, LIVES, POOL, POWER, SHARD, SHIP, WAVE,
} from './config.js';
import { intRange, range } from './random.js';

export const EVENT_SHOOT = 1;
export const EVENT_KILL = 2;
export const EVENT_SHARD = 4;
export const EVENT_POWER = 8;
export const EVENT_GRAZE = 16;
export const EVENT_HIT = 32;
export const EVENT_WAVE = 64;
export const EVENT_OVER = 128;

export const WEAPON_SINGLE = 0;
export const WEAPON_TWIN = 1;
export const WEAPON_SPREAD = 2;

const POWER_KINDS = ['twin', 'spread', 'rapid', 'shield'];

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function centre(e) {
  return { x: e.x + e.width / 2, y: e.y + e.height / 2 };
}

export function createWorld(random) {
  const ship = {
    x: 0, y: 0, width: SHIP.width, height: SHIP.height,
    invulnerable: 0, shield: false, fireTimer: 0,
    weapon: WEAPON_SINGLE, weaponTimer: 0, rapidTimer: 0,
  };
  const enemies = [];
  for (let i = 0; i < POOL.enemies; i += 1) {
    enemies.push({ active: false, kind: KIND_DRIFT, x: 0, y: 0, width: 0, height: 0, vx: 0, vy: 0, hp: 1, age: 0, grazed: false, flash: 0 });
  }
  const bullets = [];
  for (let i = 0; i < POOL.bullets; i += 1) {
    bullets.push({ active: false, x: 0, y: 0, width: SHIP.bulletWidth, height: SHIP.bulletHeight, vx: 0, vy: 0 });
  }
  const shards = [];
  for (let i = 0; i < POOL.shards; i += 1) {
    shards.push({ active: false, x: 0, y: 0, width: SHARD.size, height: SHARD.size, vx: 0, vy: 0, spin: 0 });
  }
  const powers = [];
  for (let i = 0; i < POOL.powers; i += 1) {
    powers.push({ active: false, kind: 'twin', x: 0, y: 0, width: POWER.size, height: POWER.size, vy: 0 });
  }
  const particles = [];
  for (let i = 0; i < POOL.particles; i += 1) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 3, tone: 0 });
  }
  const floaters = []; // floating score text ("+120", "GRAZE +5")
  for (let i = 0; i < 16; i += 1) floaters.push({ active: false, x: 0, y: 0, life: 0, text: '' });

  const state = {
    ship, enemies, bullets, shards, powers, particles, floaters,
    score: 0, lives: LIVES, wave: 0, elapsed: 0,
    kills: 0, grazes: 0, multiplier: 1,
    waveLeft: 0, spawnTimer: 0, bannerTimer: 0, bannerText: '',
    hitFlash: 0, // 1 at the moment of a hit, fading to 0 — the death-cause flash
    downBy: -1, // kind of rogue that took the last life, named on the game-over panel
    over: false,
  };

  function reset() {
    ship.x = (FIELD.width - ship.width) / 2;
    ship.y = SHIP.maxY;
    ship.invulnerable = 0;
    ship.shield = false;
    ship.fireTimer = 0;
    ship.weapon = WEAPON_SINGLE;
    ship.weaponTimer = 0;
    ship.rapidTimer = 0;
    for (const pool of [enemies, bullets, shards, powers, particles, floaters]) {
      for (const e of pool) e.active = false;
    }
    state.score = 0;
    state.lives = LIVES;
    state.wave = 0;
    state.elapsed = 0;
    state.kills = 0;
    state.grazes = 0;
    state.multiplier = 1;
    state.hitFlash = 0;
    state.downBy = -1;
    state.over = false;
    startWave(1);
  }

  function free(pool) {
    for (const e of pool) if (!e.active) return e;
    return null;
  }

  function addFloater(x, y, text) {
    const f = free(floaters);
    if (!f) return;
    f.active = true;
    f.x = x;
    f.y = y;
    f.life = 0.9;
    f.text = text;
  }

  function burst(x, y, count, tone) {
    for (let i = 0; i < count; i += 1) {
      const p = free(particles);
      if (!p) return;
      const angle = random() * Math.PI * 2;
      const speed = range(random, 40, 260);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.maxLife = p.life = range(random, 0.3, 0.8);
      p.size = range(random, 2, 5);
      p.tone = tone;
    }
  }

  function addScore(base, x, y) {
    const gained = Math.round(base * state.multiplier);
    state.score += gained;
    if (x !== undefined) addFloater(x, y, `+${gained}`);
    return gained;
  }

  /** Which rogue kind spawns next: the mix unlocks a kind per wave, carriers every fifth. */
  function nextKind() {
    const w = state.wave;
    if (w % 5 === 0 && state.waveLeft === waveCount(w)) return KIND_CARRIER; // first spawn of a carrier wave
    const roll = random();
    if (w >= 4 && roll < 0.14) return KIND_SPLITTER;
    if (w >= 3 && roll < 0.34) return KIND_DIVER;
    if (w >= 2 && roll < 0.58) return KIND_WEAVER;
    return KIND_DRIFT;
  }

  function waveCount(w) {
    return WAVE.baseCount + WAVE.perWave * (w - 1);
  }

  function startWave(w) {
    state.wave = w;
    state.waveLeft = waveCount(w);
    state.spawnTimer = 0.4;
    state.bannerTimer = WAVE.bannerSeconds;
    state.bannerText = `WAVE ${w}`;
  }

  function spawnEnemy(kind, x, y) {
    const e = free(enemies);
    if (!e) return null;
    const spec = ENEMY[kind];
    const speedScale = 1 + WAVE.speedGrowth * (state.wave - 1);
    e.active = true;
    e.kind = kind;
    e.width = spec.width;
    e.height = spec.height;
    e.x = x === undefined ? range(random, 30, FIELD.width - 30 - spec.width) : x;
    e.y = y === undefined ? -spec.height - 6 : y;
    e.hp = spec.hp;
    e.age = 0;
    e.grazed = false;
    e.flash = 0;
    e.vy = spec.speed * speedScale * range(random, 0.9, 1.12);
    if (kind === KIND_DIVER) {
      // Angles at where the ship is now: readable, dodgeable, deadly if ignored.
      const c = centre(ship);
      e.vx = Math.max(-170, Math.min(170, (c.x - (e.x + e.width / 2)) * 0.55));
    } else if (kind === KIND_WEAVER) {
      e.vx = range(random, 60, 110) * (random() < 0.5 ? -1 : 1);
    } else {
      e.vx = range(random, -14, 14);
    }
    return e;
  }

  // A carrier never travels alone: two drifter escorts flank it at its own
  // speed, so the wave-5 fight reads as a formation to break apart — shoot
  // the guards, graze between them, or commit to the barge — not a lone
  // wide target. The escorts are bonus guards: they do not count against
  // the wave's spawn total, but the wave does not clear until they fall.
  function spawnCarrierEscort(carrier) {
    const driftWidth = ENEMY[KIND_DRIFT].width;
    const gap = 24;
    const leftX = Math.max(2, carrier.x - gap - driftWidth);
    const rightX = Math.min(FIELD.width - driftWidth - 2, carrier.x + carrier.width + gap);
    for (const x of [leftX, rightX]) {
      const escort = spawnEnemy(KIND_DRIFT, x, carrier.y + 12);
      if (escort) {
        escort.vx = carrier.vx;
        escort.vy = carrier.vy;
      }
    }
  }

  function spawnShard(x, y) {
    const s = free(shards);
    if (!s) return;
    s.active = true;
    s.x = x - SHARD.size / 2;
    s.y = y - SHARD.size / 2;
    s.vx = range(random, -50, 50);
    s.vy = SHARD.speed * range(random, 0.85, 1.15);
    s.spin = random() * Math.PI;
  }

  function spawnPower(x, y, forcedKind) {
    const p = free(powers);
    if (!p) return;
    p.active = true;
    p.kind = forcedKind || POWER_KINDS[intRange(random, 0, POWER_KINDS.length - 1)];
    p.x = x - POWER.size / 2;
    p.y = y - POWER.size / 2;
    p.vy = POWER.speed;
  }

  function fire() {
    const c = centre(ship);
    const top = ship.y - SHIP.bulletHeight;
    const shots = ship.weapon === WEAPON_TWIN
      ? [{ dx: -11, vx: 0 }, { dx: 11, vx: 0 }]
      : ship.weapon === WEAPON_SPREAD
        ? [{ dx: 0, vx: 0 }, { dx: -13, vx: -150 }, { dx: 13, vx: 150 }]
        : [{ dx: 0, vx: 0 }];
    for (const shot of shots) {
      const b = free(bullets);
      if (!b) return;
      b.active = true;
      b.x = c.x + shot.dx - SHIP.bulletWidth / 2;
      b.y = top;
      b.vx = shot.vx;
      b.vy = -SHIP.bulletSpeed;
    }
  }

  function killEnemy(e, events) {
    e.active = false;
    state.kills += 1;
    const c = centre(e);
    addScore(ENEMY[e.kind].points, c.x, c.y);
    burst(c.x, c.y, e.kind === KIND_CARRIER ? 26 : 10, e.kind);
    for (let i = 0; i < ENEMY[e.kind].shards; i += 1) spawnShard(c.x + range(random, -16, 16), c.y + range(random, -10, 10));
    if (e.kind === KIND_SPLITTER) {
      spawnEnemy(KIND_DRIFT, e.x + 4, e.y + 8);
      spawnEnemy(KIND_DRIFT, e.x + e.width - ENEMY[KIND_DRIFT].width - 4, e.y + 8);
    }
    if (e.kind === KIND_CARRIER) {
      spawnPower(c.x, c.y, random() < 0.35 ? 'life' : undefined);
    } else if (random() < POWER.dropChance) {
      spawnPower(c.x, c.y);
    }
    return events | EVENT_KILL;
  }

  function hitShip(events, kind) {
    // Every hit flashes the screen edges red (drawHitVignette), so the
    // cause of a lost life — and of the final death — is never a mystery.
    // A hull hit also remembers which rogue landed it (downBy), so the
    // game-over panel can name the killer instead of leaving the player
    // to guess which sprite got through.
    state.hitFlash = 1;
    if (ship.shield) {
      ship.shield = false;
      ship.invulnerable = SHIP.invulnerable;
      burst(centre(ship).x, centre(ship).y, 14, 5);
      addFloater(centre(ship).x, ship.y - 14, 'SHIELD DOWN');
      return events | EVENT_HIT;
    }
    state.downBy = kind;
    state.lives -= 1;
    state.multiplier = 1;
    ship.weapon = WEAPON_SINGLE;
    ship.weaponTimer = 0;
    ship.rapidTimer = 0;
    ship.invulnerable = SHIP.invulnerable;
    burst(centre(ship).x, centre(ship).y, 20, 6);
    addFloater(centre(ship).x, ship.y - 40, 'HIT!'); // above the GRAZE line, so both read
    if (state.lives <= 0) {
      state.over = true;
      return events | EVENT_HIT | EVENT_OVER;
    }
    return events | EVENT_HIT;
  }

  /**
   * One fixed step. `control` is {x, y, fire, pointer:{active,x,y}}: key steering,
   * a fire flag, and an optional pointer target the ship chases. With `harmless`
   * set (the title screen's backdrop) rogues drift but nothing can be hit or scored.
   */
  function step(dt, control, harmless) {
    let events = 0;
    state.elapsed += dt;
    if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt);
    if (state.hitFlash > 0) state.hitFlash = Math.max(0, state.hitFlash - dt * 1.4);

    // --- the ship ---
    if (!harmless && !state.over) {
      if (control.pointer && control.pointer.active) {
        const c = centre(ship);
        const dx = control.pointer.x - c.x;
        const dy = control.pointer.y - c.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 4) {
          const move = Math.min(dist, SHIP.speed * dt);
          ship.x += (dx / dist) * move;
          ship.y += (dy / dist) * move;
        }
      } else {
        ship.x += control.x * SHIP.speed * dt;
        ship.y += control.y * SHIP.speed * dt;
      }
      ship.x = Math.max(6, Math.min(FIELD.width - ship.width - 6, ship.x));
      ship.y = Math.max(SHIP.minY, Math.min(SHIP.maxY, ship.y));
      if (ship.invulnerable > 0) ship.invulnerable = Math.max(0, ship.invulnerable - dt);
      if (ship.weaponTimer > 0) {
        ship.weaponTimer -= dt;
        if (ship.weaponTimer <= 0) ship.weapon = WEAPON_SINGLE;
      }
      if (ship.rapidTimer > 0) ship.rapidTimer = Math.max(0, ship.rapidTimer - dt);
      ship.fireTimer -= dt;
      if (control.fire && ship.fireTimer <= 0) {
        fire();
        ship.fireTimer = ship.rapidTimer > 0 ? SHIP.rapidInterval : SHIP.fireInterval;
        events |= EVENT_SHOOT;
      }
    }

    // --- spawning ---
    if (state.waveLeft > 0) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        const kind = nextKind();
        const spawned = spawnEnemy(kind);
        state.waveLeft -= 1;
        if (kind === KIND_CARRIER && spawned) spawnCarrierEscort(spawned);
        state.spawnTimer += WAVE.spawnInterval * range(random, 0.7, 1.25);
      }
    } else if (!harmless && !state.over && !enemies.some((e) => e.active)) {
      state.score += WAVE.clearBonus * state.wave;
      startWave(state.wave + 1);
      events |= EVENT_WAVE;
    }

    // --- bullets ---
    for (const b of bullets) {
      if (!b.active) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y + b.height < FIELD.hudHeight - 8 || b.x < -20 || b.x > FIELD.width + 20) b.active = false;
    }

    // --- enemies ---
    const shipC = centre(ship);
    for (const e of enemies) {
      if (!e.active) continue;
      e.age += dt;
      if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
      if (e.kind === KIND_WEAVER) e.x += Math.sin(e.age * 2.6) * 90 * dt + e.vx * 0.25 * dt;
      else e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.x = Math.max(2, Math.min(FIELD.width - e.width - 2, e.x));
      if (e.y > FIELD.height + 30) {
        e.active = false;
        continue;
      }
      if (harmless || state.over) continue;

      // bullet hits
      for (const b of bullets) {
        if (!b.active || !overlaps(b, e)) continue;
        b.active = false;
        e.hp -= 1;
        e.flash = 0.08;
        if (e.hp <= 0) {
          events = killEnemy(e, events);
          break;
        }
      }
      if (!e.active) continue;

      // graze: a near miss that pays for risk
      const ec = centre(e);
      const dist = Math.hypot(ec.x - shipC.x, ec.y - shipC.y);
      if (!e.grazed && dist < GRAZE.radius + Math.max(e.width, e.height) / 2 && !overlaps(e, ship)) {
        e.grazed = true;
        state.grazes += 1;
        state.score += GRAZE.points;
        state.multiplier = Math.min(GRAZE.multiplierMax, state.multiplier + GRAZE.multiplierStep);
        addFloater(shipC.x, ship.y - 12, 'GRAZE +5');
        events |= EVENT_GRAZE;
      }

      // ship collision
      if (ship.invulnerable === 0 && overlaps(e, ship)) {
        e.active = false;
        burst(ec.x, ec.y, 10, e.kind);
        events = hitShip(events, e.kind);
        if (state.over) break;
      }
    }
    if (state.multiplier > 1) {
      state.multiplier = Math.max(1, state.multiplier - GRAZE.decayPerSecond * dt);
    }

    // --- shards ---
    for (const s of shards) {
      if (!s.active) continue;
      s.spin += dt * 3;
      if (!harmless && !state.over) {
        const sc = centre(s);
        const dist = Math.hypot(sc.x - shipC.x, sc.y - shipC.y);
        if (dist < SHARD.magnetRadius) {
          s.vx += (shipC.x - sc.x) * 6 * dt;
          s.vy += (shipC.y - sc.y) * 6 * dt;
        }
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy = Math.min(s.vy + 30 * dt, SHARD.speed * 1.6);
      if (s.y > FIELD.height + 20) {
        s.active = false;
        continue;
      }
      if (!harmless && !state.over && overlaps(s, ship)) {
        s.active = false;
        addScore(SHARD.points);
        events |= EVENT_SHARD;
      }
    }

    // --- power-ups ---
    for (const p of powers) {
      if (!p.active) continue;
      p.y += p.vy * dt;
      if (p.y > FIELD.height + 20) {
        p.active = false;
        continue;
      }
      if (!harmless && !state.over && overlaps(p, ship)) {
        p.active = false;
        const label = { twin: 'TWIN SHOT', spread: 'SPREAD SHOT', rapid: 'RAPID FIRE', shield: 'SHIELD UP', life: 'EXTRA LIFE' }[p.kind];
        if (p.kind === 'twin') { ship.weapon = WEAPON_TWIN; ship.weaponTimer = POWER.duration; }
        else if (p.kind === 'spread') { ship.weapon = WEAPON_SPREAD; ship.weaponTimer = POWER.duration; }
        else if (p.kind === 'rapid') ship.rapidTimer = POWER.duration;
        else if (p.kind === 'shield') ship.shield = true;
        else if (p.kind === 'life') state.lives = Math.min(6, state.lives + 1);
        addFloater(shipC.x, ship.y - 16, label);
        events |= EVENT_POWER;
      }
    }

    // --- particles and floaters ---
    for (const p of particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      p.vy *= 0.98;
    }
    for (const f of floaters) {
      if (!f.active) continue;
      f.life -= dt;
      f.y -= 42 * dt;
      if (f.life <= 0) f.active = false;
    }

    return events;
  }

  reset();
  return { state, reset, step };
}
