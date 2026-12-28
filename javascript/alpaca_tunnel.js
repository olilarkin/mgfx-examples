// ALPACALYPSE - a high-velocity psychedelic ungulate tunnel experience
//
// Hurtle down an endless colour-cycling polygon tunnel. You fire automatically:
// swing around the rim to shred whatever comes at you, thread the gaps in the
// walls, hit the golden gates for a speed boost and keep the multiplier alive.
//
// Controls:
//   Left/Right or A/D   swing around the tunnel
//   Space or B          spit bomb (clears the tunnel)
//   Enter               start / restart
//   P                   pause
//   F1                  toggle post-processing
//
// Run with: mgfx run javascript/alpaca_tunnel.js

// ---------------------------------------------------------------------------
// Post-processing: glow + colour fringing
// ---------------------------------------------------------------------------
postprocess.addEffect('bloom', { threshold: 0.45, intensity: 0.9, blurPasses: 3 });
postprocess.addEffect('chromatic', { amount: 0.003, angle: 0.0 });
postprocess.addEffect('vignette', { intensity: 0.35, radius: 0.85, softness: 0.5 });

// ---------------------------------------------------------------------------
// Sounds (optional - game is silent if they are missing)
// ---------------------------------------------------------------------------
const snd = {
    shoot: Audio.load('../sounds/laser.wav'),
    boom: Audio.load('../sounds/explosion.wav'),
    collect: Audio.load('../sounds/collect.wav'),
    gate: Audio.load('../sounds/score.wav'),
    zone: Audio.load('../sounds/hyperspace.wav'),
    hit: Audio.load('../sounds/death.wav'),
    over: Audio.load('../sounds/player_death.wav'),
    bomb: Audio.load('../sounds/level_complete.wav'),
    blip: Audio.load('../sounds/blip.wav')
};
function play(s, vol) { if (state !== 'attract') s.play(vol); }

// ---------------------------------------------------------------------------
// Constants and helpers
// ---------------------------------------------------------------------------
const TAU = Math.PI * 2;
const ZP = 1;          // depth of the player's plane
const ZFAR = 26;       // depth where things appear
const RIDE = 0.84;     // radius fraction that objects ride at

const ZONES = [
    { name: 'MILD PASTURE',       n: 16, hue: 180, curve: 0.25, pat: 4 },
    { name: 'WOOLLY HYPERSPACE',  n: 8,  hue: 285, curve: 0.45, pat: 2 },
    { name: 'CUD OF DESTINY',     n: 12, hue: 35,  curve: 0.60, pat: 3 },
    { name: 'THE SPIT ZONE',      n: 6,  hue: 110, curve: 0.50, pat: 2 },
    { name: 'FLEECE OF THE GODS', n: 20, hue: 325, curve: 0.80, pat: 5 },
    { name: 'UNGULATE OVERDRIVE', n: 10, hue: 210, curve: 1.00, pat: 2 },
    { name: 'TOTAL ALPACALYPSE',  n: 16, hue: 0,   curve: 1.20, pat: 3 }
];
const ZONE_LENGTH = 170;

const CHEERS = ['LOVELY!', 'EXCELLENT GRAZING', 'HUMMMMM', 'WOOLLY GOOD', 'FLUFFTASTIC',
                'SPIT ON!', 'MAXIMUM FLEECE', 'OH YES', 'PROPER HAIRY', 'GLORIOUS CUD'];

function rnd(a, b) { return a + Math.random() * (b - a); }
function rndi(n) { return Math.floor(Math.random() * n); }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function norm(a) { a %= TAU; return a < 0 ? a + TAU : a; }
function adiff(a, b) { let d = norm(a - b); return d > Math.PI ? d - TAU : d; }

// The canvas colour parser has no hsl(), so convert by hand
function hsl(h, s, l, a) {
    h = (((h % 360) + 360) % 360) / 60;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(h % 2 - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 1) { r = c; g = x; }
    else if (h < 2) { r = x; g = c; }
    else if (h < 3) { g = c; b = x; }
    else if (h < 4) { g = x; b = c; }
    else if (h < 5) { r = x; b = c; }
    else { r = c; b = x; }
    return 'rgba(' + Math.round((r + m) * 255) + ',' + Math.round((g + m) * 255) + ',' +
           Math.round((b + m) * 255) + ',' + (a === undefined ? 1 : a.toFixed(3)) + ')';
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let state = 'attract';        // 'attract' | 'playing' | 'gameover'
let paused = false;
let T = 0;                    // seconds of animation time
let stateTime = 0;
let lastNow = Date.now();

let W = 800, H = 600, CX = 400, CY = 300, R0 = 250;

let score = 0, hiScore = 0, mult = 1, chain = 0;
let shields = 3, bombs = 2;
let zoneCount = 0, dist = 0, zoneDist = 0, waveDist = 0;
let speed = 7, boost = 0, wideFire = 0;
let pa = 0, pv = 0, roll = 0;          // player angle, angular velocity, camera roll
let fireTimer = 0, invuln = 0;
let hitFlash = 0, flash = 0, shake = 0;
let ringCounter = 0;

let rings = [];      // nearest first: { z, n, idx, zone }
let ents = [];       // enemies, walls, gates, pickups
let shots = [];
let parts = [];
let waves = [];      // shockwaves
let popups = [];
let stars = [];

const keys = {};

function zoneDef() { return ZONES[zoneCount % ZONES.length]; }

function resetGame(newState) {
    state = newState;
    stateTime = 0;
    paused = false;
    score = 0; mult = 1; chain = 0;
    shields = 3; bombs = 2;
    zoneCount = 0; dist = 0; zoneDist = 0; waveDist = 6;
    speed = 7; boost = 0; wideFire = 0;
    pv = 0; fireTimer = 0; invuln = 2;
    hitFlash = 0; flash = 0; shake = 0;
    ents = []; shots = []; parts = []; waves = []; popups = [];
    rings = [];
    for (let z = 0.5; z < ZFAR; z += 1) rings.push({ z: z, n: zoneDef().n, idx: ++ringCounter, zone: 0 });
    if (state === 'playing') popup('ZONE 1: ' + zoneDef().name, zoneDef().hue);
}

function initStars() {
    stars = [];
    for (let i = 0; i < 70; i++) stars.push({ a: rnd(0, TAU), z: rnd(1, ZFAR), r: rnd(1.4, 5), h: rnd(0, 360) });
}

// ---------------------------------------------------------------------------
// Projection: polar tunnel coordinates -> screen
// ---------------------------------------------------------------------------
let _cx = 0, _cy = 0;
function centre(z) {
    const c = zoneDef().curve * R0;
    const bend = clamp(1 - ZP / z, -1, 1);
    _cx = CX + Math.sin(T * 0.63 + z * 0.16) * c * bend;
    _cy = CY + Math.cos(T * 0.47 + z * 0.12) * c * 0.7 * bend;
}
let _px = 0, _py = 0;
function project(a, z, rf) {
    centre(z);
    const r = R0 * rf / z;
    const sa = a - roll + Math.PI / 2;
    _px = _cx + Math.cos(sa) * r;
    _py = _cy + Math.sin(sa) * r;
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
function popup(text, hue) {
    popups.push({ text: text, life: 1.6, max: 1.6, hue: hue === undefined ? rnd(0, 360) : hue });
    if (popups.length > 4) popups.shift();
}

function burst(x, y, count, hue, power) {
    for (let i = 0; i < count && parts.length < 500; i++) {
        const a = rnd(0, TAU), v = rnd(0.2, 1) * power;
        parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
                     life: rnd(0.3, 0.9), hue: hue + rnd(-40, 40), size: rnd(2, 5) });
    }
}

function shock(x, y, hue, vr) {
    waves.push({ x: x, y: y, r: 4, vr: vr, life: 0.5, hue: hue });
}

function addScore(pts) {
    if (state === 'gameover') return;
    score += pts * mult;
    if (score > hiScore && state === 'playing') hiScore = score;
}

function addChain() {
    chain++;
    if (chain % 8 === 0 && mult < 32) {
        mult++;
        popup(CHEERS[rndi(CHEERS.length)] + '  x' + mult);
    }
}

// ---------------------------------------------------------------------------
// Spawning
// ---------------------------------------------------------------------------
function laneAngle(lane, n) { return (lane + 0.5) * TAU / n; }

function spawnEnemy(kind, a, z, extra) {
    const n = zoneDef().n;
    const e = { type: 'enemy', kind: kind, a: a, z: z, pz: z, vz: 2, va: 0, hp: 1,
                size: 1, hw: Math.min(0.5 * TAU / n, 0.3) * 0.95, hue: 0, pts: 100, spin: rnd(0, TAU) };
    if (kind === 'drone') { e.hue = 320; }
    else if (kind === 'spinner') { e.hue = 55; e.va = extra; e.vz = 3; e.pts = 150; }
    else if (kind === 'tank') { e.hue = 15; e.hp = 4; e.size = 1.7; e.vz = 0.5; e.hw *= 1.4; e.pts = 500; }
    else if (kind === 'seeker') { e.hue = 140; e.vz = 5; e.pts = 250; }
    ents.push(e);
}

function spawnWave() {
    const zd = zoneDef();
    const n = zd.n;
    const d = Math.min(zoneCount, 10);
    const roll100 = rndi(100);
    const lane = rndi(n);

    if (roll100 < 22) {
        // a row of drones
        const k = 2 + rndi(3 + Math.min(d, 3));
        for (let i = 0; i < k; i++) spawnEnemy('drone', laneAngle(lane + i * (rndi(2) + 1), n), ZFAR + i * 0.8);
    } else if (roll100 < 42) {
        // a spiral of spinners
        const dir = rndi(2) ? 1 : -1;
        const k = 5 + Math.min(d, 5);
        for (let i = 0; i < k; i++) spawnEnemy('spinner', laneAngle(lane, n) + i * dir * 0.45, ZFAR + i * 1.1, dir * rnd(0.5, 0.9));
    } else if (roll100 < 62) {
        // a wall with a gap (or a comb of alternating panels)
        const blocked = [];
        if (n % 4 === 0 && rndi(3) === 0) {
            const ph = rndi(4);
            for (let i = 0; i < n; i++) blocked.push(((i + ph) % 4) < 2);
        } else {
            const gap = Math.max(1, Math.round(n * (0.32 - 0.03 * Math.min(d, 5))));
            for (let i = 0; i < n; i++) blocked.push(true);
            for (let i = 0; i < gap; i++) blocked[(lane + i) % n] = false;
        }
        ents.push({ type: 'wall', z: ZFAR, pz: ZFAR, vz: 0, n: n, blocked: blocked, hue: zd.hue + 180 });
    } else if (roll100 < 74) {
        ents.push({ type: 'gate', z: ZFAR, pz: ZFAR, vz: 0, a: laneAngle(lane, n), hw: Math.max(TAU / n, 0.3) });
    } else if (roll100 < 84) {
        spawnEnemy('tank', laneAngle(lane, n), ZFAR);
        if (d > 2) spawnEnemy('tank', laneAngle(lane + (n >> 1), n), ZFAR);
    } else if (roll100 < 94 && d >= 1) {
        const k = 2 + Math.min(d, 4);
        for (let i = 0; i < k; i++) spawnEnemy('seeker', rnd(0, TAU), ZFAR + i * 1.5);
    } else {
        const kinds = ['S', 'B', 'W', 'W'];
        ents.push({ type: 'pickup', kind: kinds[rndi(kinds.length)], z: ZFAR, pz: ZFAR, vz: 0, a: laneAngle(lane, n), hw: 0.3 });
        spawnEnemy('drone', laneAngle(lane + (n >> 1), n), ZFAR);
    }
}

// ---------------------------------------------------------------------------
// Player events
// ---------------------------------------------------------------------------
function hurtPlayer() {
    if (invuln > 0) return;
    hitFlash = 1; shake = 1; invuln = 1.6;
    mult = Math.max(1, mult >> 1); chain = 0; boost = 0;
    project(pa, ZP, RIDE);
    burst(_px, _py, 60, 0, 700);
    shock(_px, _py, 0, 900);
    if (state !== 'playing') return;      // the attract-mode pilot is immortal
    shields--;
    if (shields < 0) {
        shields = 0;
        state = 'gameover';
        stateTime = 0;
        snd.over.play(0.8);
        popup('BAAAAAD LUCK', 0);
    } else {
        snd.hit.play(0.7);
        popup('OUCH! MIND THE FLEECE', 0);
    }
}

function fireBomb() {
    if (bombs <= 0 || state !== 'playing' || paused) return;
    bombs--;
    flash = 1; shake = 0.7;
    snd.bomb.play(0.7);
    popup('SPIT BOMB!', 60);
    for (let i = ents.length - 1; i >= 0; i--) {
        const e = ents[i];
        if (e.type === 'enemy' || (e.type === 'wall' && e.z < 14)) {
            if (e.type === 'enemy') {
                project(e.a, e.z, RIDE);
                burst(_px, _py, 14, e.hue, 300);
                addScore(e.pts);
                addChain();
            }
            ents.splice(i, 1);
        }
    }
    for (let i = 0; i < 4; i++) waves.push({ x: CX, y: CY, r: 10, vr: 600 + i * 350, life: 0.8, hue: i * 90 });
}

function killEnemy(e) {
    project(e.a, e.z, RIDE);
    burst(_px, _py, 16 + e.size * 10, e.hue, 260 / Math.sqrt(e.z));
    shock(_px, _py, e.hue, 500 / e.z);
    addScore(e.pts);
    addChain();
    play(snd.boom, 0.35);
}

// The attract-mode pilot: dodge walls, grab goodies, otherwise hunt
function autopilot() {
    let target = null, bestZ = 1e9;
    for (const e of ents) {
        if (e.z < ZP || e.z > 16) continue;
        if (e.type === 'wall' && e.z < 11) {
            // steer for the nearest open lane
            const lw = TAU / e.n;
            let best = 0, bd = 1e9;
            for (let i = 0; i < e.n; i++) {
                if (e.blocked[i]) continue;
                const d = Math.abs(adiff((i + 0.5) * lw, pa));
                if (d < bd) { bd = d; best = (i + 0.5) * lw; }
            }
            return adiff(best, pa);
        }
        if (e.type !== 'wall' && e.z < bestZ) { bestZ = e.z; target = e; }
    }
    if (!target) return Math.sin(T * 0.8) * 0.5;
    let d = adiff(target.a, pa);
    if (target.type === 'enemy' && target.z < 2.2 && Math.abs(d) < target.hw + 0.25) d = d > 0 ? -1 : 1;
    return d;
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------
function update(dt) {
    const zd = zoneDef();
    const alive = state !== 'gameover';

    // --- steering ---
    let steer = 0;
    if (state === 'playing') {
        if (keys['ArrowLeft'] || keys['a']) steer -= 1;
        if (keys['ArrowRight'] || keys['d']) steer += 1;
    } else if (state === 'attract') {
        steer = clamp(autopilot() * 4, -1, 1);
    }
    pv += (steer * 3.6 - pv) * Math.min(1, dt * 12);
    pa = norm(pa + pv * dt);
    roll += adiff(pa, roll) * Math.min(1, dt * 5);

    // --- speed ---
    const baseSpeed = Math.min(7 + zoneCount * 1.7, 22);
    const target = alive ? baseSpeed + boost * 7 : 2;
    speed += (target - speed) * Math.min(1, dt * 2.5);
    boost = Math.max(0, boost - dt * 0.4);
    wideFire = Math.max(0, wideFire - dt);
    invuln = Math.max(0, invuln - dt);
    hitFlash = Math.max(0, hitFlash - dt * 2);
    flash = Math.max(0, flash - dt * 1.8);
    shake = Math.max(0, shake - dt * 2.2);

    const dz = speed * dt;
    dist += dz;

    // --- zones ---
    if (alive) {
        zoneDist += dz;
        if (zoneDist >= ZONE_LENGTH) {
            zoneDist = 0;
            zoneCount++;
            const nz = zoneDef();
            popup('ZONE ' + (zoneCount + 1) + ': ' + nz.name, nz.hue);
            play(snd.zone, 0.7);
            flash = Math.max(flash, 0.5);
            addScore(1000);
        }
        waveDist -= dz;
        if (waveDist <= 0) {
            spawnWave();
            waveDist = Math.max(2.2, 5.5 - zoneCount * 0.45) * rnd(0.8, 1.2);
        }
    }

    // --- tunnel rings ---
    for (const r of rings) r.z -= dz;
    while (rings.length && rings[0].z < 0.28) rings.shift();
    while (!rings.length || rings[rings.length - 1].z < ZFAR) {
        const z = rings.length ? rings[rings.length - 1].z + 1 : ZFAR;
        rings.push({ z: z, n: zoneDef().n, idx: ++ringCounter, zone: zoneCount });
    }

    // --- stars ---
    for (const s of stars) {
        s.z -= dz * 1.3;
        if (s.z < 0.3) { s.z = ZFAR; s.a = rnd(0, TAU); }
    }

    // --- firing ---
    fireTimer -= dt;
    if (alive && fireTimer <= 0) {
        fireTimer = wideFire > 0 ? 0.075 : 0.11;
        shots.push({ a: pa, z: ZP, pz: ZP, va: 0 });
        if (wideFire > 0) {
            shots.push({ a: pa, z: ZP, pz: ZP, va: 0.35 });
            shots.push({ a: pa, z: ZP, pz: ZP, va: -0.35 });
        }
        play(snd.shoot, 0.08);
    }

    // --- shots ---
    for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        s.pz = s.z;
        s.z += 42 * dt;
        s.a += s.va * dt;
        let dead = s.z > ZFAR;
        for (let j = 0; j < ents.length && !dead; j++) {
            const e = ents[j];
            if (e.type === 'enemy') {
                if (s.z >= e.z - 0.5 && s.pz <= e.z + 0.5 && Math.abs(adiff(s.a, e.a)) < e.hw + 0.04) {
                    dead = true;
                    e.hp--;
                    if (e.hp <= 0) { killEnemy(e); ents.splice(j, 1); }
                    else { project(e.a, e.z, RIDE); burst(_px, _py, 4, 50, 150 / e.z); e.hit = 1; }
                }
            } else if (e.type === 'wall') {
                if (s.z >= e.z && s.pz <= e.z + 0.3 && e.blocked[Math.floor(norm(s.a) / (TAU / e.n)) % e.n]) {
                    dead = true;
                    project(s.a, e.z, RIDE);
                    burst(_px, _py, 2, e.hue, 80 / e.z);
                }
            }
        }
        if (dead) shots.splice(i, 1);
    }

    // --- entities ---
    for (let i = ents.length - 1; i >= 0; i--) {
        const e = ents[i];
        e.pz = e.z;
        e.z -= (speed + e.vz) * dt;
        if (e.type === 'enemy') {
            e.spin += dt * 4;
            if (e.hit) e.hit = Math.max(0, e.hit - dt * 6);
            if (e.kind === 'spinner') e.a = norm(e.a + e.va * dt);
            else if (e.kind === 'seeker' && e.z < 14) e.a = norm(e.a + clamp(adiff(pa, e.a), -1, 1) * 1.1 * dt);
        }
        const crossing = e.pz >= ZP - 0.15 && e.z < ZP + 0.15;
        if (crossing && alive && !e.done) {
            if (e.type === 'enemy') {
                if (Math.abs(adiff(pa, e.a)) < e.hw + 0.1) {
                    e.done = true;
                    killEnemy(e);
                    hurtPlayer();
                    ents.splice(i, 1);
                    continue;
                }
            } else if (e.type === 'wall' && e.z < ZP) {
                e.done = true;
                if (e.blocked[Math.floor(pa / (TAU / e.n)) % e.n]) {
                    if (invuln <= 0) hurtPlayer();
                } else {
                    addScore(200);
                    addChain();
                }
            } else if (e.type === 'gate' && e.z < ZP) {
                e.done = true;
                if (Math.abs(adiff(pa, e.a)) < e.hw) {
                    boost = 1; flash = Math.max(flash, 0.35);
                    addScore(500);
                    chain += 3; addChain();
                    popup('HYPER-GALLOP!', 50);
                    play(snd.gate, 0.6);
                    for (let k = 0; k < 3; k++) waves.push({ x: CX, y: CY, r: 20, vr: 700 + k * 300, life: 0.6, hue: 50 });
                }
            } else if (e.type === 'pickup') {
                if (Math.abs(adiff(pa, e.a)) < e.hw + 0.12) {
                    e.done = true;
                    if (e.kind === 'S') { shields = Math.min(5, shields + 1); popup('EXTRA FLEECE', 200); }
                    else if (e.kind === 'B') { bombs = Math.min(5, bombs + 1); popup('SPIT RELOADED', 60); }
                    else { wideFire = 10; popup('TRIPLE SPIT!', 120); }
                    addScore(250);
                    play(snd.collect, 0.7);
                    project(e.a, ZP, RIDE);
                    burst(_px, _py, 30, 180, 400);
                    ents.splice(i, 1);
                    continue;
                }
            }
        }
        if (e.z < 0.35) ents.splice(i, 1);
    }

    // --- particles, shockwaves, popups ---
    for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
        // drift outwards from the vanishing point so debris rushes past
        p.vx += (p.x - CX) * dt * 2.5;
        p.vy += (p.y - CY) * dt * 2.5;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
    }
    for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i];
        w.life -= dt;
        w.r += w.vr * dt;
        if (w.life <= 0) waves.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i--) {
        popups[i].life -= dt;
        if (popups[i].life <= 0) popups.splice(i, 1);
    }

    // --- state timers ---
    stateTime += dt;
    if (state === 'gameover' && stateTime > 9) resetGame('attract');
    if (state === 'attract' && stateTime > 75) resetGame('attract');   // keep the demo loop fresh
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
let ringPts = [];    // per ring: flat [x0, y0, x1, y1, ...] of screen vertices

// PERFORMANCE NOTE: everything here is drawn with 2-point line segments, thick
// lines, rects and text no larger than MAX_TEXT_PX. Skia Graphite renders those
// analytically; any general path (polygon fill, multi-segment stroke, arc, very
// large glyph) switches the whole frame to a full-screen MSAA pass, which
// roughly halves the frame rate on a full-screen Retina window.
const MAX_TEXT_PX = 120;

function seg(x0, y0, x1, y1) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
}

// Fill the quad (a, b, c, d) - where a-b is one edge and d-c the opposite one -
// with `slices` skewed unit rects (parallelograms). Uses ctx.fillStyle.
function band(ax, ay, bx, by, cx, cy, dx, dy, slices) {
    for (let j = 0; j < slices; j++) {
        const t0 = j / slices, t1 = (j + 1) / slices, tm = (t0 + t1) / 2;
        // left edge runs a -> d, right edge runs b -> c
        const lx = ax + (dx - ax) * t0, ly = ay + (dy - ay) * t0;
        const ux = (bx + (cx - bx) * tm) - (ax + (dx - ax) * tm);
        const uy = (by + (cy - by) * tm) - (ay + (dy - ay) * tm);
        // centre the slice's width on the true quad at its mid depth
        const ox = (ax + (dx - ax) * tm) - (lx + (dx - ax) * (tm - t0));
        const oy = (ay + (dy - ay) * tm) - (ly + (dy - ay) * (tm - t0));
        ctx.save();
        ctx.transform(ux, uy, (dx - ax) * (t1 - t0), (dy - ay) * (t1 - t0), lx + ox, ly + oy);
        ctx.fillRect(0, 0, 1, 1);
        ctx.restore();
    }
}

// Outline of a regular polygon (or a star when `inner` is given), as segments
function polyLines(x, y, r, sides, rot, inner) {
    const count = inner ? sides * 2 : sides;
    let lx = x + Math.cos(rot) * r, ly = y + Math.sin(rot) * r;
    for (let i = 1; i <= count; i++) {
        const a = rot + i * TAU / count;
        const rr = (inner && (i & 1)) ? r * inner : r;
        const vx = x + Math.cos(a) * rr, vy = y + Math.sin(a) * rr;
        seg(lx, ly, vx, vy);
        lx = vx; ly = vy;
    }
}

function drawStars() {
    ctx.lineWidth = 1.5;
    for (const s of stars) {
        const f = clamp((ZFAR - s.z) / 8, 0, 1);
        project(s.a, s.z, s.r);
        const x0 = _px, y0 = _py;
        project(s.a, s.z + 0.25 + speed * 0.03, s.r);
        ctx.strokeStyle = hsl(s.h + T * 40, 0.8, 0.7, 0.7 * f);
        seg(x0, y0, _px, _py);
    }
}

function drawTunnel(beat) {
    // project every ring once
    for (let k = 0; k < rings.length; k++) {
        const r = rings[k];
        let pts = ringPts[k];
        if (!pts) pts = ringPts[k] = [];
        centre(r.z);
        const rad = R0 / r.z;
        const step = TAU / r.n;
        for (let i = 0; i < r.n; i++) {
            const sa = i * step - roll + Math.PI / 2;
            pts[i * 2] = _cx + Math.cos(sa) * rad;
            pts[i * 2 + 1] = _cy + Math.sin(sa) * rad;
        }
    }

    // far to near
    for (let k = rings.length - 1; k >= 0; k--) {
        const r = rings[k];
        const zd = ZONES[r.zone % ZONES.length];
        const pts = ringPts[k];
        const fade = clamp((ZFAR - r.z) / 7, 0, 1) * clamp((r.z - 0.28) / 0.5, 0, 1);
        if (fade <= 0) continue;
        const hue = zd.hue + r.idx * 23 + T * 90;
        const pulse = (r.idx % 4 === 0) ? beat : 0;
        const n = r.n;

        // flashing floor panels + lane lines towards the next ring out
        const far = rings[k + 1];
        if (far && far.n === n) {
            const fp = ringPts[k + 1];
            const slices = r.z < 1.5 ? 12 : (r.z < 3 ? 7 : (r.z < 8 ? 3 : 1));
            for (let i = 0; i < n; i++) {
                if ((i + r.idx) % zd.pat !== 0) continue;
                const j = (i + 1) % n;
                ctx.fillStyle = hsl(hue + i * (360 / n), 1, 0.5, (0.2 + 0.3 * beat) * fade);
                band(pts[i * 2], pts[i * 2 + 1], pts[j * 2], pts[j * 2 + 1],
                     fp[j * 2], fp[j * 2 + 1], fp[i * 2], fp[i * 2 + 1], slices);
            }
            ctx.lineCap = 'round';
            ctx.strokeStyle = hsl(hue + 40, 1, 0.6, 0.6 * fade);
            ctx.lineWidth = clamp(1.6 / r.z, 0.6, 3);
            for (let i = 0; i < n; i++) seg(pts[i * 2], pts[i * 2 + 1], fp[i * 2], fp[i * 2 + 1]);
        }

        // the ring itself
        ctx.lineCap = 'round';
        ctx.strokeStyle = hsl(hue, 1, 0.55 + 0.3 * pulse, (0.75 + 0.25 * pulse) * fade);
        ctx.lineWidth = clamp(2.6 / r.z, 0.8, 5) * (1 + pulse);
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            seg(pts[i * 2], pts[i * 2 + 1], pts[j * 2], pts[j * 2 + 1]);
        }
    }
}

function drawEntity(e) {
    const fade = clamp((ZFAR - e.z) / 5, 0, 1) * clamp((e.z - 0.35) / 0.4, 0, 1);
    if (fade <= 0) return;

    if (e.type === 'wall') {
        const lw = TAU / e.n;
        const fill = hsl(e.hue + T * 200, 1, 0.5, 0.42 * fade);
        const edge = hsl(e.hue + T * 200, 1, 0.85, fade);
        const ew = clamp(3 / e.z, 1, 5);
        for (let i = 0; i < e.n; i++) {
            if (!e.blocked[i]) continue;
            project(i * lw, e.z, 1);          const ax = _px, ay = _py;
            project((i + 1) * lw, e.z, 1);    const bx = _px, by = _py;
            project((i + 1) * lw, e.z, 0.5);  const cx = _px, cy = _py;
            project(i * lw, e.z, 0.5);        const dx = _px, dy = _py;
            ctx.fillStyle = fill;
            band(ax, ay, bx, by, cx, cy, dx, dy, 6);
            ctx.lineCap = 'round';
            ctx.strokeStyle = edge;
            ctx.lineWidth = ew;
            seg(ax, ay, bx, by); seg(bx, by, cx, cy); seg(cx, cy, dx, dy); seg(dx, dy, ax, ay);
        }
        return;
    }

    ctx.lineCap = 'round';

    if (e.type === 'gate') {
        const hue = 45 + Math.sin(T * 20) * 15;
        ctx.strokeStyle = hsl(hue, 1, 0.75, fade);
        ctx.lineWidth = clamp(5 / e.z, 1.5, 8);
        project(e.a - e.hw, e.z, 1);    const ax = _px, ay = _py;
        project(e.a - e.hw, e.z, 0.55); const bx = _px, by = _py;
        project(e.a, e.z, 0.42);        const cx = _px, cy = _py;
        project(e.a + e.hw, e.z, 0.55); const dx = _px, dy = _py;
        project(e.a + e.hw, e.z, 1);    const ex = _px, ey = _py;
        seg(ax, ay, bx, by); seg(bx, by, cx, cy); seg(cx, cy, dx, dy); seg(dx, dy, ex, ey);
        // shimmering curtain between the posts
        ctx.strokeStyle = hsl(hue, 1, 0.6, 0.3 * fade);
        ctx.lineWidth = clamp(2 / e.z, 1, 3);
        for (let i = 1; i < 6; i++) {
            const t = i / 6;
            seg(ax + (ex - ax) * t, ay + (ey - ay) * t,
                (t < 0.5 ? bx + (cx - bx) * t * 2 : cx + (dx - cx) * (t - 0.5) * 2),
                (t < 0.5 ? by + (cy - by) * t * 2 : cy + (dy - cy) * (t - 0.5) * 2));
        }
        return;
    }

    project(e.a, e.z, RIDE);
    const x = _px, y = _py;
    const u = R0 * 0.085 / e.z;

    if (e.type === 'pickup') {
        const hue = e.kind === 'S' ? 200 : (e.kind === 'B' ? 60 : 120);
        const r = u * (1.1 + 0.25 * Math.sin(T * 12));
        ctx.strokeStyle = hsl(hue, 1, 0.7, fade);
        ctx.lineWidth = clamp(3 / e.z, 1, 4);
        polyLines(x, y, r, 4, T * 3, 0.55);
        polyLines(x, y, r * 1.5, 12, -T * 2, 0);
        if (u > 9) {
            ctx.fillStyle = hsl(hue, 1, 0.9, fade);
            ctx.font = 'bold ' + Math.min(MAX_TEXT_PX, Math.round(u * 1.1)) + 'px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(e.kind, x, y);
        }
        return;
    }

    // enemies: glowing wireframes
    const r = u * e.size;
    const hue = e.hue + Math.sin(T * 9 + e.spin) * 20;
    ctx.strokeStyle = hsl(hue, 1, e.hit ? 0.95 : 0.6, fade);
    ctx.lineWidth = clamp(4 / e.z, 1.2, 6);
    if (e.kind === 'drone') {
        polyLines(x, y, r, 4, e.spin * 0.5, 0);
        polyLines(x, y, r * 0.45, 4, -e.spin, 0);
    } else if (e.kind === 'spinner') {
        polyLines(x, y, r * 1.1, 5, e.spin * 2, 0.4);
    } else if (e.kind === 'tank') {
        polyLines(x, y, r, 6, e.spin * 0.3, 0);
        polyLines(x, y, r * 0.6, 6, -e.spin * 0.6, 0);
        polyLines(x, y, r * 0.25, 3, e.spin, 0);
    } else {
        polyLines(x, y, r * 1.1, 3, e.spin * 3, 0);
        polyLines(x, y, r * 0.4, 3, -e.spin * 3, 0);
    }
}

function drawShots() {
    ctx.lineCap = 'round';
    for (const s of shots) {
        project(s.a, s.z, RIDE);
        const x0 = _px, y0 = _py;
        project(s.a, s.z + 0.7, RIDE);
        ctx.strokeStyle = hsl(60 + s.z * 12 + T * 300, 1, 0.75, 1);
        ctx.lineWidth = clamp(5 / s.z, 1.2, 5);
        seg(x0, y0, _px, _py);
    }
}

function drawPlayer() {
    if (state === 'gameover') return;
    if (invuln > 0 && Math.floor(T * 20) % 2 === 0) return;
    project(pa, ZP, RIDE);
    const u = R0 * 0.075;
    const hue = T * 240;
    ctx.save();
    ctx.translate(_px, _py);
    ctx.rotate(pa - roll - pv * 0.12);
    ctx.lineCap = 'round';
    // woolly body, nose pointing down the tunnel
    ctx.strokeStyle = hsl(hue, 1, 0.55, 0.45);
    ctx.lineWidth = u * 0.5;
    seg(0, -0.7 * u, 0, 0.3 * u);
    ctx.strokeStyle = hsl(hue, 1, 0.8, 1);
    ctx.lineWidth = 3;
    seg(0, -1.25 * u, 0.95 * u, 0.65 * u);
    seg(0.95 * u, 0.65 * u, 0.35 * u, 0.3 * u);
    seg(0.35 * u, 0.3 * u, 0, 0.75 * u);
    seg(0, 0.75 * u, -0.35 * u, 0.3 * u);
    seg(-0.35 * u, 0.3 * u, -0.95 * u, 0.65 * u);
    seg(-0.95 * u, 0.65 * u, 0, -1.25 * u);
    // ears
    ctx.strokeStyle = hsl(hue + 120, 1, 0.8, 1);
    seg(0.28 * u, -0.6 * u, 0.7 * u, -1.5 * u);
    seg(-0.28 * u, -0.6 * u, -0.7 * u, -1.5 * u);
    // engine glow (a zero-length round-capped line is a dot)
    ctx.strokeStyle = hsl(hue + 200, 1, 0.75, 0.9);
    ctx.lineWidth = u * (0.32 + 0.2 * boost + 0.1 * Math.sin(T * 40));
    seg(0, 0.2 * u, 0, 0.21 * u);
    ctx.restore();
}

function drawParticles() {
    for (const p of parts) {
        ctx.fillStyle = hsl(p.hue, 1, 0.65, clamp(p.life * 2.5, 0, 1));
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    for (const w of waves) {
        ctx.strokeStyle = hsl(w.hue + T * 200, 1, 0.7, clamp(w.life * 2, 0, 1));
        polyLines(w.x, w.y, w.r, 20, T * 3 + w.hue, 0);
    }
}

function rainbowText(text, x, y, px, alpha, hue0) {
    px = Math.min(px, MAX_TEXT_PX);
    ctx.font = 'bold ' + Math.round(px) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hsl(hue0 + 180, 1, 0.5, alpha * 0.6);
    ctx.fillText(text, x + px * 0.05, y + px * 0.05);
    ctx.fillStyle = hsl(hue0, 1, 0.7, alpha);
    ctx.fillText(text, x, y);
}

function drawPopups() {
    for (let i = 0; i < popups.length; i++) {
        const p = popups[i];
        const k = 1 - p.life / p.max;                   // 0 -> 1
        const px = H * (0.035 + 0.075 * Math.pow(k, 0.6));
        rainbowText(p.text, CX, CY - H * 0.16 - k * H * 0.12 + i * 6, px, clamp(p.life * 1.6, 0, 1), p.hue + T * 300);
    }
}

function drawTitle() {
    const px = Math.min(W / 9, H / 5, MAX_TEXT_PX);
    const title = 'ALPACALYPSE';
    ctx.font = 'bold ' + Math.round(px) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // each letter bounces and cycles on its own
    const cw = px * 0.74;
    const x0 = CX - cw * (title.length - 1) / 2;
    for (let i = 0; i < title.length; i++) {
        const y = H * 0.3 + Math.sin(T * 5 + i * 0.6) * px * 0.18;
        ctx.fillStyle = hsl(T * 200 + i * 30 + 180, 1, 0.45, 0.7);
        ctx.fillText(title[i], x0 + i * cw + px * 0.06, y + px * 0.06);
        ctx.fillStyle = hsl(T * 200 + i * 30, 1, 0.68, 1);
        ctx.fillText(title[i], x0 + i * cw, y);
    }
    rainbowText('A HIGH-VELOCITY UNGULATE TUNNEL EXPERIENCE', CX, H * 0.3 + px * 0.95, px * 0.2, 1, T * 90);
    if (Math.floor(T * 2.5) % 2 === 0) rainbowText('PRESS ENTER TO GALLOP', CX, H * 0.7, px * 0.34, 1, T * 400);
}

function drawGameOver() {
    const px = Math.min(W / 9, H / 5, MAX_TEXT_PX / 1.05);
    rainbowText('ALPACA DOWN', CX, H * 0.36, px * (1 + 0.05 * Math.sin(T * 8)), 1, T * 300);
    rainbowText('SCORE ' + score, CX, H * 0.36 + px * 0.9, px * 0.4, 1, 50);
    if (stateTime > 1 && Math.floor(T * 2.5) % 2 === 0) rainbowText('PRESS ENTER TO GALLOP AGAIN', CX, H * 0.7, px * 0.3, 1, T * 400);
}

function draw() {
    const now = Date.now();
    let dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
    lastNow = now;

    W = canvas.width; H = canvas.height;
    CX = W / 2; CY = H / 2;
    R0 = Math.min(W, H) * 0.43;

    if (!paused) {
        T += dt;
        update(dt);
    }

    // 150 bpm throb that everything dances to
    const beat = Math.pow(1 - ((T * 2.5) % 1), 3);
    R0 *= 1 + 0.025 * beat + 0.12 * boost;

    // background: black, tinted by the zone, with hit/bomb flashes
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = hsl(zoneDef().hue + T * 30, 1, 0.03 + 0.03 * beat, 0.45);
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > 0) ctx.translate(rnd(-1, 1) * shake * 18, rnd(-1, 1) * shake * 18);
    ctx.globalCompositeOperation = 'lighter';

    drawStars();
    drawTunnel(beat);

    // entities far to near
    ents.sort(function (a, b) { return b.z - a.z; });
    for (const e of ents) drawEntity(e);

    drawShots();
    drawParticles();
    drawPlayer();
    if (state === 'attract') {
        drawTitle();
    } else {
        drawPopups();
        if (state === 'gameover') drawGameOver();
    }
    ctx.restore();

    if (hitFlash > 0) { ctx.fillStyle = 'rgba(255,30,30,' + (hitFlash * 0.5).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
    if (flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.7).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }

    // fringing kicks with speed and pain
    postprocess.setEffectParam('chromatic', 'amount', 0.002 + 0.004 * beat + 0.012 * boost + 0.03 * hitFlash);
    postprocess.setEffectParam('chromatic', 'angle', T * 2);

    requestAnimationFrame(draw);
}

// ---------------------------------------------------------------------------
// HUD (overlay canvas: drawn after post-processing so it stays crisp)
// ---------------------------------------------------------------------------
setOverlayRender(function () {
    const w = overlay.width, h = overlay.height;
    const o = overlayCtx;
    const fs = Math.max(12, Math.round(h / 34));
    o.textBaseline = 'alphabetic';
    o.font = 'bold ' + fs + 'px monospace';
    const y1 = 10 + fs, y2 = y1 + fs * 1.2, y3 = y2 + fs * 1.2;

    o.textAlign = 'center';
    o.fillStyle = '#ff6ad5';
    o.fillText('HI ' + hiScore, w / 2, y1);

    if (state !== 'attract') {
        o.textAlign = 'left';
        o.fillStyle = '#ffffff';
        o.fillText('SCORE ' + score, 16, y1);
        o.fillStyle = hsl(T * 200, 1, 0.7, 1);
        o.fillText('x' + mult, 16, y2);
        // chain progress towards the next multiplier
        o.fillStyle = 'rgba(255,255,255,0.25)';
        o.fillRect(16 + fs * 2.4, y2 - fs * 0.6, fs * 4, fs * 0.5);
        o.fillStyle = hsl(T * 200, 1, 0.6, 1);
        o.fillRect(16 + fs * 2.4, y2 - fs * 0.6, fs * 4 * ((chain % 8) / 8), fs * 0.5);

        o.textAlign = 'right';
        o.fillStyle = '#7df9ff';
        o.fillText('FLEECE ' + '#'.repeat(shields) + '.'.repeat(Math.max(0, 3 - shields)), w - 16, y1);
        o.fillStyle = '#ffe66d';
        o.fillText('SPIT ' + '*'.repeat(bombs), w - 16, y2);
        if (wideFire > 0) {
            o.fillStyle = '#9dff8a';
            o.fillText('TRIPLE ' + Math.ceil(wideFire), w - 16, y3);
        }

        o.textAlign = 'left';
        o.fillStyle = 'rgba(255,255,255,0.75)';
        o.fillText('ZONE ' + (zoneCount + 1) + '  ' + zoneDef().name, 16, h - 12);
        // zone progress bar
        o.fillStyle = 'rgba(255,255,255,0.2)';
        o.fillRect(0, h - 4, w, 4);
        o.fillStyle = hsl(zoneDef().hue, 1, 0.6, 1);
        o.fillRect(0, h - 4, w * zoneDist / ZONE_LENGTH, 4);
    } else {
        o.textAlign = 'center';
        o.font = Math.round(fs * 0.8) + 'px monospace';
        o.fillStyle = 'rgba(255,255,255,0.8)';
        o.fillText('LEFT/RIGHT swing   SPACE spit bomb   P pause   F1 effects', w / 2, h - 14);
    }

    if (paused) {
        o.fillStyle = 'rgba(0,0,0,0.5)';
        o.fillRect(0, 0, w, h);
        o.textAlign = 'center';
        o.textBaseline = 'middle';
        o.font = 'bold ' + fs * 2 + 'px monospace';
        o.fillStyle = '#ffffff';
        o.fillText('CHEWING THE CUD (PAUSED)', w / 2, h / 2);
    }
});

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
canvas.addEventListener('keydown', function (e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const wasDown = keys[k];
    keys[k] = true;
    if (wasDown) return;                 // ignore key repeat

    if (k === 'Enter') {
        if (state === 'attract' || (state === 'gameover' && stateTime > 1)) {
            resetGame('playing');
            snd.blip.play(0.8);
        }
    } else if (k === ' ' || k === 'b') {
        fireBomb();
    } else if (k === 'p') {
        if (state === 'playing') paused = !paused;
    } else if (k === 'F1') {
        postprocess.enabled = !postprocess.enabled;
    }
});
canvas.addEventListener('keyup', function (e) {
    keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = false;
});

// ---------------------------------------------------------------------------
// Go
// ---------------------------------------------------------------------------
initStars();
resetGame('attract');
requestAnimationFrame(draw);

console.log('ALPACALYPSE loaded. Left/Right to swing, Space for a spit bomb, Enter to start.');
