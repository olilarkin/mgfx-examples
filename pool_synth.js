// Pool Synth - wave terrain synthesis on a ray-traced swimming pool
//
// The water is the terrain. Every note owns a closed orbit on the surface, and
// the heights met on one lap of that orbit are one cycle of its waveform:
//
//   1. GPU: a wave equation moves the water (from wgpu_demo's Water Pool).
//   2. GPU: a compute pass walks each orbit over the water and records the
//      height at 512 points.
//   3. The heights are read back and sent to an AudioWorklet, which laps each
//      orbit at the note's pitch and crossfades to the new heights as they come.
//
// So ripples are timbre: still water is silent, and a splash rings out.
// Low notes have large orbits, high notes small ones.
//
//   A W S E D F ...   play (piano layout), Z / X change octave
//   drag on water     make waves          drag elsewhere   orbit the camera
//   scroll            zoom                Space            autoplay on / off
//   C                 calm the water      Tab              show / hide the sliders
//
// mgfx run examples/webgpu_js_demo/pool_synth.js

const VOICES = 8;
const POINTS = 512;         // heights per lap
const SIM = 256;            // water grid
const CAUSTIC = 512;        // caustic texture
const GRID = 256;           // quads per side of the refracted mesh
const MAX_DROPS = 8;        // per frame
const STEPS_PER_SECOND = 120;
const TAN_HALF_FOV = 0.4142;
const DEPTH = 1, RIM = 0.12, CAUSTIC_SCALE = 0.55;
const TABLE_SCALE = 1e5;    // heights travel to the audio thread as integers

const params = {
    volume:  mgfx.param("volume",  { default: 0.7,  min: 0,    max: 1 }),
    size:    mgfx.param("size",    { default: 0.42, min: 0.1,  max: 0.8 }),    // orbit radius at middle C
    curl:    mgfx.param("curl",    { default: 0.16, min: 0,    max: 0.6 }),    // circle -> looping flower
    petals:  mgfx.param("petals",  { default: 3,    min: 1,    max: 9 }),
    spin:    mgfx.param("spin",    { default: 0.15, min: -2,   max: 2 }),      // orbit rotation, rad/s
    width:   mgfx.param("width",   { default: 0.2,  min: 0,    max: 1 }),      // left/right read heads apart
    tone:    mgfx.param("tone",    { default: 0.75, min: 0,    max: 1 }),      // low-pass filter
    space:   mgfx.param("space",   { default: 0.35, min: 0,    max: 1 }),      // reverb
    attack:  mgfx.param("attack",  { default: 0.02, min: 0.003, max: 1 }),
    release: mgfx.param("release", { default: 0.5,  min: 0.03, max: 3 }),
    rain:    mgfx.param("rain",    { default: 1.5,  min: 0,    max: 20 }),     // drops per second
    ring:    mgfx.param("ring",    { default: 0.996, min: 0.98, max: 0.9995 }), // how long waves last
};

// ---------------------------------------------------------------- Audio thread

const workletSource = `
const VOICES = ${VOICES}, POINTS = ${POINTS};
const FADE = 1 / 768;                       // samples to cross to a new table, ~1 video frame

class PoolVoices extends AudioWorkletProcessor {
    constructor() {
        super();
        const silent = new Array(POINTS + 1).fill(0);
        this.voices = Array.from({ length: VOICES }, () => ({
            phase: 0, step: 0, env: 0, gate: 0, from: silent, to: silent, fade: 1, next: null,
        }));
        this.set = { volume: 0, width: 0, space: 0, attack: 0.02, release: 0.5 };
        this.volume = 0;
        this.lines = [0, 1, 2, 3].map(() => new Float32Array(4096));
        this.damp = [0, 0, 0, 0];
        this.write = 0;
        this.port.onmessage = ({ data }) => {
            if (data.set) this.set = data.set;
            if (data.on) {
                const v = this.voices[data.on[0]];
                v.step = data.on[1] / sampleRate;
                v.gate = data.on[2];
            }
            if (data.off !== undefined) this.voices[data.off].gate = 0;
            if (data.tables) for (const [slot, table] of data.tables) this.voices[slot].next = table;
        };
    }

    process(inputs, outputs) {
        const [left, right] = outputs[0];
        const n = left.length;
        const { attack, release, width, space } = this.set;
        for (const v of this.voices) {
            if (v.gate > 0 || v.env > 1e-5) this.scan(v, left, right, n, width * 0.5,
                1 - Math.exp(-n / sampleRate / (v.gate > v.env ? attack : release)));
        }
        this.reverb(left, right, n, space * 0.5);
        const target = this.set.volume, slope = (target - this.volume) / n;
        for (let i = 0; i < n; i++) {
            const gain = this.volume += slope;
            left[i] = 0.85 * Math.tanh(left[i] * gain);
            right[i] = 0.85 * Math.tanh(right[i] * gain);
        }
        return true;
    }

    // Two read heads run along one orbit, a little apart: left ear and right ear.
    scan(v, left, right, n, spread, ease) {
        let { phase, from, to, fade, env } = v;
        const step = v.step, slope = (v.gate - env) * ease / n;
        for (let i = 0; i < n; i++) {
            if (fade >= 1 && v.next) { from = to; to = v.next; v.next = null; fade = 0; }
            env += slope;
            let x = phase * POINTS, a = x | 0, f = x - a;
            let p = from[a] + (from[a + 1] - from[a]) * f;
            let q = to[a] + (to[a + 1] - to[a]) * f;
            left[i] += (p + (q - p) * fade) * env;
            x = phase + spread;
            if (x >= 1) x -= 1;
            x *= POINTS; a = x | 0; f = x - a;
            p = from[a] + (from[a + 1] - from[a]) * f;
            q = to[a] + (to[a + 1] - to[a]) * f;
            right[i] += (p + (q - p) * fade) * env;
            if (fade < 1) { fade += FADE; if (fade > 1) fade = 1; }
            phase += step;
            if (phase >= 1) phase -= 1;
        }
        v.phase = phase; v.from = from; v.to = to; v.fade = fade; v.env = env;
    }

    reverb(left, right, n, wet) {
        const [l0, l1, l2, l3] = this.lines;
        let [d0, d1, d2, d3] = this.damp, w = this.write;
        for (let i = 0; i < n; i++) {
            d0 += (l0[(w - 1687) & 4095] - d0) * 0.45;
            d1 += (l1[(w - 2053) & 4095] - d1) * 0.45;
            d2 += (l2[(w - 2503) & 4095] - d2) * 0.45;
            d3 += (l3[(w - 3001) & 4095] - d3) * 0.45;
            const half = (d0 + d1 + d2 + d3) * 0.5;
            l0[w] = left[i] + (d0 - half) * 0.88;
            l1[w] = right[i] + (d1 - half) * 0.88;
            l2[w] = right[i] + (d2 - half) * 0.88;
            l3[w] = left[i] + (d3 - half) * 0.88;
            left[i] += (d0 + d2) * wet;
            right[i] += (d1 + d3) * wet;
            w = (w + 1) & 4095;
        }
        this.damp = [d0, d1, d2, d3];
        this.write = w;
    }
}
registerProcessor("pool-voices", PoolVoices);
`;

let audio = null, node = null, filter = null;
async function startAudio() {
    audio = new AudioContext();
    const url = URL.createObjectURL(new Blob([workletSource], { type: "application/javascript" }));
    await audio.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const synth = new AudioWorkletNode(audio, "pool-voices", { numberOfInputs: 0, outputChannelCount: [2] });
    filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.7;
    synth.connect(filter);
    filter.connect(audio.destination);
    await audio.resume();
    node = synth;
}

let sentSettings = "";
function sendSettings() {
    if (!node) return;
    const set = {};
    for (const key of ["volume", "width", "space", "attack", "release"]) set[key] = params[key].value;
    const text = JSON.stringify([set, params.tone.value]);
    if (text === sentSettings) return;
    sentSettings = text;
    node.port.postMessage({ set });
    filter.frequency.value = 300 * 2 ** (params.tone.value * 6);
}

// ---------------------------------------------------------------- Notes

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const KEYS = "awsedftgyhujkolp;";
const slots = Array.from({ length: VOICES }, (_, i) => ({
    note: 60, held: false, level: 0, started: -1, spin: i, x: 0, z: 0, r: 0.2, feed: 0, sign: 1, gain: 0, lap: 0,
}));
const drops = [];
let clock = 0;      // seconds of animation

function addDrop(u, v, radius, strength) {
    if (drops.length < 64) drops.push([u, v, radius, strength]);
}

function randomDrop() {
    const size = Math.random();
    addDrop(0.06 + Math.random() * 0.88, 0.06 + Math.random() * 0.88, 0.03 + 0.04 * size,
            (Math.random() < 0.5 ? -1 : 1) * (0.003 + 0.005 * size));
}

// Pitch classes go once around the pool, so the notes of a chord spread out.
function placeOrbit(s) {
    s.r = Math.min(0.85, Math.max(0.07, params.size.value * 2 ** ((60 - s.note) / 30)));
    const angle = (s.note % 12) / 12 * Math.PI * 2, away = (0.94 - s.r) * 0.75;
    s.x = Math.cos(angle) * away;
    s.z = Math.sin(angle) * away;
}

// The same curve as orbit() in the shaders
function orbitPoint(s, t) {
    const n = Math.round(params.petals.value), c = params.curl.value;
    const x = Math.cos(t) * (1 - c) + Math.cos(n * t) * c, y = Math.sin(t) * (1 - c) - Math.sin(n * t) * c;
    const cs = Math.cos(s.spin), sn = Math.sin(s.spin);
    return [s.x + (x * cs - y * sn) * s.r, s.z + (x * sn + y * cs) * s.r];
}

function splash(s, strength) {
    const [x, z] = orbitPoint(s, Math.random() * Math.PI * 2);
    addDrop(x * 0.5 + 0.5, z * 0.5 + 0.5, 0.03 + 0.05 * s.r, strength * s.sign);
    s.sign = -s.sign;       // alternate, so the water level stays put
}

function noteOn(note, velocity = 0.8) {
    // A silent voice if there is one, otherwise a released one, otherwise the oldest
    const cost = s => (s.held ? 1e6 : 0) + (s.level > 0.01 ? 1e3 : 0) + s.started;
    const s = slots.reduce((best, x) => cost(x) < cost(best) ? x : best);
    s.note = note;
    s.held = true;
    s.started = clock;
    s.feed = 0;
    placeOrbit(s);
    splash(s, 0.012 * velocity);
    node?.port.postMessage({ on: [slots.indexOf(s), 440 * 2 ** ((note - 69) / 12), velocity * 0.3 / TABLE_SCALE] });
    return s;
}

function noteOff(s, started) {
    if (!s.held || s.started !== started) return;   // the voice has been given to another note
    s.held = false;
    node?.port.postMessage({ off: slots.indexOf(s) });
}

const autoplay = { on: true, next: 0.4, step: 0, playing: [] };
function runAutoplay() {
    for (const p of autoplay.playing) if (clock >= p.end || !autoplay.on) noteOff(p.slot, p.started);
    autoplay.playing = autoplay.playing.filter(p => p.slot.held && p.slot.started === p.started);
    if (!autoplay.on || clock < autoplay.next) return;
    const play = (note, seconds, velocity) => {
        const slot = noteOn(note, velocity);
        autoplay.playing.push({ slot, started: slot.started, end: clock + seconds });
    };
    const bar = Math.floor(autoplay.step / 16) % 4, beat = autoplay.step % 16;
    const root = [45, 41, 48, 43][bar];             // Am F C G
    if (beat === 0) play(root, 4.2, 0.9);
    if (beat === 2) play(root + 7, 3.6, 0.6);
    if (beat % 2 === 0 ? Math.random() < 0.8 : Math.random() < 0.3) {
        const scale = [57, 60, 62, 64, 67, 69, 72, 76];
        play(scale[Math.floor(Math.random() * scale.length)], 0.25 + Math.random() * 0.8, 0.4 + Math.random() * 0.4);
    }
    autoplay.step++;
    autoplay.next = Math.max(autoplay.next + 0.3, clock);
}

function updateNotes(dt) {
    const fall = Math.exp(-dt / params.release.value), rise = Math.exp(-dt / params.attack.value);
    for (const s of slots) {
        s.level = s.held ? 1 - (1 - s.level) * rise : s.level * fall;
        s.spin += params.spin.value * dt;
        s.lap = (s.lap + dt * 440 * 2 ** ((s.note - 69) / 12) / 400) % 1;   // the read head, slowed 400x
        placeOrbit(s);
        if (s.held && (s.feed += dt) > 0.25) {      // a held note keeps the water moving
            s.feed = 0;
            splash(s, 0.004);
        }
    }
}

// Heights along each orbit -> one cycle of audio, without its offset. Dividing
// by the ripple size (plus a floor) evens out big and small waves, but lets
// still water fade to nothing.
function sendTables(heights) {
    const tables = [];
    slots.forEach((s, slot) => {
        if (!s.held && s.level < 1e-4) return;
        const start = slot * POINTS;
        let mean = 0, power = 0;
        for (let i = 0; i < POINTS; i++) mean += heights[start + i];
        mean /= POINTS;
        for (let i = 0; i < POINTS; i++) power += (heights[start + i] - mean) ** 2;
        s.gain = 1 / (Math.sqrt(power / POINTS) + 0.0008);
        const table = new Array(POINTS + 1), scale = s.gain * TABLE_SCALE;
        for (let i = 0; i < POINTS; i++) table[i] = Math.round((heights[start + i] - mean) * scale);
        table[POINTS] = table[0];                   // guard point for interpolation
        tables.push([slot, table]);
    });
    if (tables.length) node?.port.postMessage({ tables });
}

// ---------------------------------------------------------------- Camera

const camera = { yaw: 0.6, pitch: 0.72, distance: 3.3 };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = a => { const l = Math.hypot(...a); return a.map(x => x / l); };

function updateCamera() {
    const { yaw, pitch, distance } = camera, target = [0, -0.25, 0];
    const back = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
    camera.pos = back.map((x, i) => target[i] + x * distance);
    camera.forward = back.map(x => -x);
    camera.right = normalize(cross(camera.forward, [0, 1, 0]));
    camera.up = cross(camera.right, camera.forward);
}

// Where the mouse ray meets the resting water, as uv, or null outside the pool
function pickWater(mx, my) {
    updateCamera();
    const { width, height } = canvas;
    const nx = (mx / width * 2 - 1) * (width / height) * TAN_HALF_FOV, ny = (1 - my / height * 2) * TAN_HALF_FOV;
    const ray = camera.forward.map((f, i) => f + camera.right[i] * nx + camera.up[i] * ny);
    if (ray[1] > -1e-4) return null;
    const t = -camera.pos[1] / ray[1], x = camera.pos[0] + ray[0] * t, z = camera.pos[2] + ray[2] * t;
    return Math.abs(x) < 1 && Math.abs(z) < 1 ? [x * 0.5 + 0.5, z * 0.5 + 0.5] : null;
}

// ---------------------------------------------------------------- Input

let drag = null, lastX = 0, lastY = 0, octave = 0, calm = 0;
const playing = new Map();      // key -> { slot, started }

function releaseKeys() {
    for (const p of playing.values()) noteOff(p.slot, p.started);
    playing.clear();
}

canvas.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const uv = pickWater(e.clientX, e.clientY);
    drag = uv ? "water" : "camera";
    if (uv) addDrop(...uv, 0.045, 0.009);
    lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener("mouseup", () => { drag = null; });
canvas.addEventListener("mousemove", e => {
    if (drag === "water") {
        const uv = pickWater(e.clientX, e.clientY);
        if (uv) addDrop(...uv, 0.035, 0.0045);
    } else if (drag === "camera") {
        camera.yaw -= (e.clientX - lastX) * 0.006;
        camera.pitch = Math.min(1.45, Math.max(0.12, camera.pitch + (e.clientY - lastY) * 0.006));
    }
    lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener("wheel", e => {
    camera.distance = Math.min(12, Math.max(1.8, camera.distance * (1 - e.deltaY * 0.1)));
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase(), index = key.length === 1 ? KEYS.indexOf(key) : -1;
    if (index >= 0) {
        autoplay.on = false;
        if (playing.has(key)) return;
        const slot = noteOn(60 + octave * 12 + index);
        playing.set(key, { slot, started: slot.started });
    } else if (key === "z") octave = Math.max(-3, octave - 1);
    else if (key === "x") octave = Math.min(2, octave + 1);
    else if (key === "c") calm = 0.5;
    else if (key === " ") { autoplay.on = !autoplay.on; autoplay.next = clock; }
    else if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
});
canvas.addEventListener("keyup", e => {
    const p = playing.get(e.key.toLowerCase());
    if (!p) return;
    noteOff(p.slot, p.started);
    playing.delete(e.key.toLowerCase());
});
canvas.addEventListener("blur", () => { drag = null; releaseKeys(); });

// ---------------------------------------------------------------- Shaders

const fullscreenVS = `
struct VSOut {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
}
@vertex
fn vs(@builtin(vertex_index) i: u32) -> VSOut {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    var o: VSOut;
    o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
    o.uv = vec2f(p.x, 1.0 - p.y);
    return o;
}
`;

const simCode = fullscreenVS + `
struct Sim {
    head: vec4f,                        // damping, drop count, slope scale, keep
    drops: array<vec4f, ${MAX_DROPS}>,  // uv, radius, strength
}
@group(0) @binding(0) var<uniform> S: Sim;
@group(0) @binding(1) var waterTex: texture_2d<f32>;

fn height(p: vec2i) -> f32 {
    let hi = vec2i(textureDimensions(waterTex)) - 1;
    return textureLoad(waterTex, clamp(p, vec2i(0), hi), 0).r;   // clamping reflects waves off the walls
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
    let p = vec2i(in.pos.xy);
    let c = textureLoad(waterTex, p, 0);
    let l = height(p - vec2i(1, 0));
    let r = height(p + vec2i(1, 0));
    let t = height(p - vec2i(0, 1));
    let b = height(p + vec2i(0, 1));
    var h = c.r;
    var v = c.g;

    // Drops: smooth cosine bumps
    for (var i = 0; i < i32(S.head.y); i++) {
        let d = S.drops[i];
        let f = max(0.0, 1.0 - length(in.uv - d.xy) / d.z);
        h += (0.5 - 0.5 * cos(f * 3.14159265)) * d.w;
    }

    // Wave equation: accelerate towards the neighbourhood average
    v += ((l + r + t + b) * 0.25 - h) * 2.0;
    v *= S.head.x;
    h = (h + v) * S.head.w;     // slowly bleed off any net volume the drops added
    return vec4f(h, v, (r - l) * S.head.z, (b - t) * S.head.z);
}
`;

// Orbits: how the compute pass, the ribbons and the scopes see a voice
const orbitDecl = `
const VOICES = ${VOICES}u;
const POINTS = ${POINTS}u;
const TAU = 6.28318530718;
struct Voice {
    place: vec4f,       // centre x, centre z, radius, spin
    shape: vec4f,       // curl, petals, level, gain
    look: vec4f,        // hue, read head position
}
`;

const traceCode = orbitDecl + `
@group(0) @binding(0) var<uniform> voices: array<Voice, VOICES>;
@group(0) @binding(1) var waterTex: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> points: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> heights: array<f32>;

// Cubic B-spline over 16 texels: a smooth terrain has no grid-shaped buzz
fn weights(f: f32) -> vec4f {
    let g = 1.0 - f;
    return vec4f(g * g * g, 4.0 - 3.0 * f * f * (2.0 - f), 4.0 - 3.0 * g * g * (2.0 - g), f * f * f) / 6.0;
}
fn height(uv: vec2f) -> f32 {
    let size = vec2i(textureDimensions(waterTex));
    let p = uv * vec2f(size) - 0.5;
    let cell = vec2i(floor(p));
    let wx = weights(fract(p.x));
    let wy = weights(fract(p.y));
    var sum = 0.0;
    for (var j = 0; j < 4; j++) {
        for (var i = 0; i < 4; i++) {
            let q = clamp(cell + vec2i(i - 1, j - 1), vec2i(0), size - 1);
            sum += textureLoad(waterTex, q, 0).r * wx[i] * wy[j];
        }
    }
    return sum;
}

fn orbit(v: Voice, t: f32) -> vec2f {
    let n = v.shape.y;
    let p = vec2f(cos(t), sin(t)) * (1.0 - v.shape.x) + vec2f(cos(n * t), -sin(n * t)) * v.shape.x;
    let c = cos(v.place.w);
    let s = sin(v.place.w);
    return v.place.xy + vec2f(p.x * c - p.y * s, p.x * s + p.y * c) * v.place.z;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let xz = orbit(voices[id.y], TAU * f32(id.x) / f32(POINTS));
    let h = height(xz * 0.5 + 0.5);
    let i = id.y * POINTS + id.x;
    points[i] = vec4f(xz.x, h, xz.y, 0.0);
    heights[i] = h;
}
`;

const sceneStruct = `
struct Scene {
    camPos: vec4f,
    camRight: vec4f,
    camUp: vec4f,
    camForward: vec4f,
    sun: vec4f,
    sunInWater: vec4f,
    params: vec4f,     // aspect, tan(fov/2), pool depth, rim height
    params2: vec4f,    // caustic scale, pixel ratio, viewport height, pixel angle
}
@group(0) @binding(0) var<uniform> U: Scene;
`;
const sceneDecl = sceneStruct + `
@group(0) @binding(1) var waterTex: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
`;

const causticCode = sceneDecl + `
const GRID: u32 = ${GRID}u;

struct CausticOut {
    @builtin(position) pos: vec4f,
    @location(0) flatPos: vec2f,   // where the light would land under still water
    @location(1) bentPos: vec2f,   // where it lands under the actual surface
}

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> CausticOut {
    var corners = array<vec2f, 6>(
        vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0),
        vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
    let quad = vi / 6u;
    let uv = (vec2f(f32(quad % GRID), f32(quad / GRID)) + corners[vi % 6u]) / f32(GRID);
    let water = textureSampleLevel(waterTex, linearSampler, uv, 0.0);
    let normal = normalize(vec3f(-water.b, 1.0, -water.a));
    let xz = uv * 2.0 - 1.0;
    let depth = U.params.z;
    let flatDir = U.sunInWater.xyz;
    let bentDir = refract(-U.sun.xyz, normal, 0.75);

    var o: CausticOut;
    o.flatPos = xz + flatDir.xz * (depth / -flatDir.y);
    o.bentPos = xz + bentDir.xz * ((depth + water.r) / -bentDir.y);
    o.pos = vec4f(o.bentPos.x * U.params2.x, -o.bentPos.y * U.params2.x, 0.0, 1.0);
    return o;
}

@fragment
fn fs(in: CausticOut) -> @location(0) vec4f {
    // Ratio of the areas a patch of light covers before/after refraction
    let fx = dpdx(in.flatPos);
    let fy = dpdy(in.flatPos);
    let bx = dpdx(in.bentPos);
    let by = dpdy(in.bentPos);
    let flatArea = abs(fx.x * fy.y - fx.y * fy.x);
    let bentArea = abs(bx.x * by.y - bx.y * by.x);
    return vec4f(min(flatArea / max(bentArea, 1e-9), 5.0), 0.0, 0.0, 1.0);
}
`;

const sceneCode = fullscreenVS + sceneDecl + `
@group(0) @binding(3) var causticTex: texture_2d<f32>;

const SUN_COLOR = vec3f(1.0, 0.95, 0.84);
const SKY_AMBIENT = vec3f(0.36, 0.45, 0.58);

struct Hit {
    t: f32,
    n: vec3f,
}

// Distance to where a ray starting inside an axis-aligned box leaves it,
// and the inward-facing normal of that wall.
fn boxExit(ro: vec3f, rd: vec3f, lo: vec3f, hi: vec3f) -> Hit {
    let d = select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
    let tt = (select(lo, hi, d > vec3f(0.0)) - ro) / d;
    var hit: Hit;
    if (tt.x < tt.y && tt.x < tt.z) {
        hit.t = tt.x;
        hit.n = vec3f(-sign(d.x), 0.0, 0.0);
    } else if (tt.y < tt.z) {
        hit.t = tt.y;
        hit.n = vec3f(0.0, -sign(d.y), 0.0);
    } else {
        hit.t = tt.z;
        hit.n = vec3f(0.0, 0.0, -sign(d.z));
    }
    return hit;
}

fn sky(rd: vec3f) -> vec3f {
    let up = max(rd.y, 0.0);
    var c = mix(vec3f(0.66, 0.80, 0.95), vec3f(0.10, 0.31, 0.72), pow(up, 0.5));
    let s = max(dot(rd, U.sun.xyz), 0.0);
    c += SUN_COLOR * (pow(s, 48.0) * 0.3 + pow(s, 2500.0) * 60.0);
    return c;
}

fn hash(p: vec2f) -> f32 {
    return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}

// Square tiles with grout lines. footprint is the pixel size in tile units;
// it widens the line edge and fades the pattern out before it can alias.
fn tiles(q: vec2f, footprint: f32, tileA: vec3f, tileB: vec3f, grout: vec3f) -> vec3f {
    let f = abs(fract(q) - 0.5);
    let edge = max(f.x, f.y);
    let w = clamp(footprint, 0.002, 0.5);
    var groutMix = smoothstep(0.48 - w, 0.48 + w, edge);
    let base = mix(tileA, tileB, hash(floor(q)));
    let fade = clamp(footprint * 2.5, 0.0, 1.0);
    groutMix = mix(groutMix, 0.08, fade);
    return mix(mix(base, (tileA + tileB) * 0.5, fade), grout, groutMix);
}

fn poolAlbedo(p: vec3f, n: vec3f, footprint: f32) -> vec3f {
    var q = p.xz;
    if (abs(n.x) > 0.5) { q = p.zy; } else if (abs(n.z) > 0.5) { q = p.xy; }
    return tiles(q * 5.0 + 0.5, footprint * 5.0,
                 vec3f(0.74, 0.89, 0.95), vec3f(0.83, 0.94, 0.97), vec3f(0.42, 0.55, 0.62));
}

// Sunlight reaching an underwater point, focused by the ripples above it
fn caustic(p: vec3f) -> f32 {
    let dir = U.sunInWater.xyz;
    let onFloor = p.xz + dir.xz * ((p.y + U.params.z) / -dir.y);
    let uv = onFloor * U.params2.x * 0.5 + 0.5;
    // Four bilinear taps on a rotated grid soften the facets of the refracted mesh
    let t = 1.0 / vec2f(textureDimensions(causticTex));
    return 0.25 * (textureSampleLevel(causticTex, linearSampler, uv + vec2f(0.4, 1.2) * t, 0.0).r +
                   textureSampleLevel(causticTex, linearSampler, uv + vec2f(-1.2, 0.4) * t, 0.0).r +
                   textureSampleLevel(causticTex, linearSampler, uv + vec2f(-0.4, -1.2) * t, 0.0).r +
                   textureSampleLevel(causticTex, linearSampler, uv + vec2f(1.2, -0.4) * t, 0.0).r);
}

// Colour seen along a ray travelling below the surface
fn underwater(ro: vec3f, rd: vec3f, footprint: f32) -> vec3f {
    let hit = boxExit(ro, rd, vec3f(-1.0, -U.params.z, -1.0), vec3f(1.0, 100.0, 1.0));
    let p = ro + rd * hit.t;
    let albedo = poolAlbedo(p, hit.n, footprint * (1.0 + hit.t) / max(abs(dot(rd, hit.n)), 0.15));
    let c = caustic(p);
    let focus = c * smoothstep(0.0, 0.25, c);
    let direct = max(dot(hit.n, -U.sunInWater.xyz), 0.0) * focus;
    var color = albedo * (SKY_AMBIENT * 0.45 + SUN_COLOR * direct * 1.25);

    // Water absorbs red first: tint by the distance light travelled down and back
    let path = hit.t - p.y * 0.8;
    let absorb = exp(-vec3f(0.46, 0.09, 0.05) * path);
    return color * absorb + vec3f(0.01, 0.10, 0.13) * (1.0 - exp(-0.3 * path));
}

// Lit pool wall above the water line
fn wallAbove(p: vec3f, n: vec3f, footprint: f32) -> vec3f {
    let albedo = poolAlbedo(p, n, footprint);
    return albedo * (SKY_AMBIENT * 0.6 + SUN_COLOR * max(dot(n, U.sun.xyz), 0.0) * 1.3);
}

// Colour seen by a ray leaving the water surface upwards (reflections)
fn aboveWater(ro: vec3f, rd: vec3f, footprint: f32) -> vec3f {
    let hit = boxExit(ro, rd, vec3f(-1.0, -1.0, -1.0), vec3f(1.0, U.params.w, 1.0));
    if (hit.n.y < -0.5) { return sky(rd); }
    return wallAbove(ro + rd * hit.t, hit.n, footprint);
}

fn deck(p: vec3f, dist: f32, footprint: f32) -> vec3f {
    let edge = max(abs(p.x), abs(p.z)) - 1.0;
    var albedo: vec3f;
    if (edge < 0.16) {
        // Coping stones around the pool
        let along = select(p.x, p.z, abs(p.x) > abs(p.z));
        albedo = tiles(vec2f(along * 2.5, 0.25), footprint * 2.5,
                       vec3f(0.74, 0.71, 0.66), vec3f(0.80, 0.77, 0.72), vec3f(0.50, 0.48, 0.44));
        albedo *= smoothstep(0.0, 0.012, edge) * 0.25 + 0.75;
    } else {
        albedo = tiles(p.xz * 1.25, footprint * 1.25,
                       vec3f(0.40, 0.32, 0.25), vec3f(0.47, 0.38, 0.30), vec3f(0.22, 0.18, 0.15));
        albedo *= smoothstep(0.16, 0.2, edge) * 0.2 + 0.8;
    }
    let lit = albedo * (SKY_AMBIENT * 0.5 + SUN_COLOR * U.sun.y * 0.95);
    return mix(lit, vec3f(0.66, 0.80, 0.95), 1.0 - exp(-dist * 0.018));
}

fn tonemap(c: vec3f) -> vec3f {
    let x = c * 0.85;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
    let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
    let ro = U.camPos.xyz;
    let rd = normalize(U.camForward.xyz + U.camRight.xyz * (ndc.x * U.params.x * U.params.y) +
                       U.camUp.xyz * (ndc.y * U.params.y));
    let rim = U.params.w;
    let pixel = U.params2.w;

    var color: vec3f;
    if (rd.y > -1e-4) {
        color = sky(rd);
    } else {
        // Where the ray crosses the plane of the pool's rim
        let tRim = (rim - ro.y) / rd.y;
        let pRim = ro + rd * tRim;
        if (max(abs(pRim.x), abs(pRim.z)) >= 1.0) {
            color = deck(pRim, tRim, tRim * pixel / -rd.y);
        } else {
            let tWater = -ro.y / rd.y;
            var pw = ro + rd * tWater;
            if (max(abs(pw.x), abs(pw.z)) >= 1.0) {
                // Inner wall between the rim and the water line
                let hit = boxExit(pRim, rd, vec3f(-1.0, -1.0, -1.0), vec3f(1.0, rim + 1.0, 1.0));
                color = wallAbove(pRim + rd * hit.t, hit.n, (tRim + hit.t) * pixel);
            } else {
                // Water surface: refine the hit against the height field
                var tHit = tWater;
                for (var i = 0; i < 2; i++) {
                    let h = textureSampleLevel(waterTex, linearSampler, pw.xz * 0.5 + 0.5, 0.0).r;
                    tHit = (h - ro.y) / rd.y;
                    pw = ro + rd * tHit;
                }
                pw = vec3f(clamp(pw.x, -0.999, 0.999), pw.y, clamp(pw.z, -0.999, 0.999));
                let water = textureSampleLevel(waterTex, linearSampler, pw.xz * 0.5 + 0.5, 0.0);
                let n = normalize(vec3f(-water.b, 1.0, -water.a));
                let footprint = tHit * pixel;

                var reflected = reflect(rd, n);
                reflected.y = abs(reflected.y) + 1e-3;
                let above = aboveWater(pw, normalize(reflected), footprint);
                let below = underwater(pw, refract(rd, n, 0.75), footprint);
                let fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
                color = mix(below, above, fresnel);
            }
        }
    }
    return vec4f(pow(tonemap(color), vec3f(1.0 / 2.2)), 1.0);
}
`;

// Instances 0..7 are the orbits, floating on the water with their height
// exaggerated. Instances 8..15 are the same laps unrolled into scopes.
const ribbonCode = orbitDecl + sceneStruct + `
@group(0) @binding(1) var<uniform> voices: array<Voice, VOICES>;
@group(0) @binding(2) var<storage, read> points: array<vec4f>;
const LIFT = 3.5;

struct RibbonOut {
    @builtin(position) pos: vec4f,
    @location(0) side: f32,
    @location(1) lap: f32,
    @location(2) seen: f32,
    @location(3) @interpolate(flat) voice: u32,
}

fn project(voice: u32, i: u32, scope: bool) -> vec4f {
    let v = voices[voice];
    let p = points[voice * POINTS + i % POINTS];
    if (scope) {
        let x = (f32(voice) + 0.12 + 0.76 * f32(i) / f32(POINTS)) / f32(VOICES);
        let y = clamp((p.y - v.look.z) * v.shape.w * 0.022, -0.06, 0.06) * v.shape.z;
        return vec4f(x * 2.0 - 1.0, -0.86 + y, 0.0, 1.0);
    }
    let d = vec3f(p.x, 0.012 + p.y * LIFT, p.z) - U.camPos.xyz;
    let w = dot(d, U.camForward.xyz);
    return vec4f(dot(d, U.camRight.xyz) / (U.params.x * U.params.y), dot(d, U.camUp.xyz) / U.params.y, 0.0, w);
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> RibbonOut {
    var corners = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1));
    let corner = corners[vi % 6u];
    let i = vi / 6u + corner.x;
    let voice = ii % VOICES;
    let scope = ii >= VOICES;
    let aspect = vec2f(U.params.x, 1.0);

    let here = project(voice, i, scope);
    var before = project(voice, i + POINTS - 1u, scope);
    var after = project(voice, i + 1u, scope);
    if (scope && i == 0u) { before = here; }
    if (scope && i == POINTS) { after = here; }
    let along = (after.xy / after.w - before.xy / before.w) * aspect;
    let dir = along / max(length(along), 1e-6);
    let side = f32(corner.y) * 2.0 - 1.0;
    let halfWidth = select(7.0, 5.0, scope) * U.params2.y / U.params2.z * 2.0;    // logical pixels

    var o: RibbonOut;
    o.pos = vec4f(here.xy + vec2f(-dir.y, dir.x) / aspect * side * halfWidth * here.w, 0.0, here.w);
    o.side = side;
    o.lap = f32(i) / f32(POINTS);
    o.voice = voice;
    o.seen = 1.0;
    if (!scope) {
        // Hidden where the pool's near edge is in the way
        let p = points[voice * POINTS + i % POINTS].xyz;
        let t = (U.params.w - p.y) / (U.camPos.y - p.y);
        let atRim = mix(p, U.camPos.xyz, t);
        o.seen = smoothstep(1.0, 0.985, max(abs(atRim.x), abs(atRim.z)));
    }
    return o;
}

@fragment
fn fs(in: RibbonOut) -> @location(0) vec4f {
    let v = voices[in.voice];
    let wheel = 0.5 + 0.5 * cos(TAU * (v.look.x + vec3f(0.0, 0.67, 0.33)));
    let hue = mix(vec3f(1.0, 0.3, 0.12), wheel, 0.75);
    let away = abs(fract(in.lap - v.look.y + 0.5) - 0.5);
    let head = exp(-away * away * 1500.0);
    let core = smoothstep(0.42, 0.2, abs(in.side));
    let halo = exp(-in.side * in.side * 5.0) - 0.0067;
    let color = mix(hue, vec3f(1.0), 0.15 + 0.85 * head) * core + hue * 0.25 * halo;
    let alpha = max(core, halo * 0.55);
    return vec4f(color, alpha) * v.shape.z * in.seen;
}
`;

// ---------------------------------------------------------------- Main

async function main() {
    if (!navigator.gpu) throw new Error("Pool Synth needs WebGPU: use `mgfx run`, not `mgfx render`");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const buffer = (size, usage) => device.createBuffer({ size, usage });
    const uniform = size => buffer(size, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const texture = (size, textureFormat) => device.createTexture({
        size: [size, size], format: textureFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }).createView();
    const pipeline = (code, targetFormat, blend) => {
        const module = device.createShaderModule({ code });
        return device.createRenderPipeline({
            layout: "auto",
            vertex: { module, entryPoint: "vs" },
            fragment: { module, entryPoint: "fs", targets: [blend ? { format: targetFormat, blend } : { format: targetFormat }] },
            primitive: { topology: "triangle-list" },
        });
    };
    const group = (forPipeline, ...resources) => device.createBindGroup({
        layout: forPipeline.getBindGroupLayout(0),
        entries: resources.map((resource, binding) => ({ binding, resource })),
    });
    const over = (src, dst) => {
        const part = { operation: "add", srcFactor: src, dstFactor: dst };
        return { color: part, alpha: part };
    };

    const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    const simData = new Float32Array(4 + MAX_DROPS * 4), sceneData = new Float32Array(32);
    const voiceData = new Float32Array(VOICES * 12);
    const simBuffers = [uniform(simData.byteLength), uniform(simData.byteLength)];      // with drops, without
    const sceneBuffer = uniform(sceneData.byteLength), voiceBuffer = uniform(voiceData.byteLength);
    const pointBuffer = buffer(VOICES * POINTS * 16, GPUBufferUsage.STORAGE);
    const heightBytes = VOICES * POINTS * 4;
    const heightBuffer = buffer(heightBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const readback = [0, 1, 2].map(() => buffer(heightBytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST));

    const water = [texture(SIM, "rgba16float"), texture(SIM, "rgba16float")];
    const caustics = texture(CAUSTIC, "r16float");

    const simPipeline = pipeline(simCode, "rgba16float");
    const causticPipeline = pipeline(causticCode, "r16float", over("one", "one"));
    const scenePipeline = pipeline(sceneCode, format);
    const ribbonPipeline = pipeline(ribbonCode, format, over("one", "one-minus-src-alpha"));
    const tracePipeline = device.createComputePipeline({
        layout: "auto", compute: { module: device.createShaderModule({ code: traceCode }), entryPoint: "main" },
    });

    const simGroups = simBuffers.map(b => water.map(w => group(simPipeline, { buffer: b }, w)));
    const causticGroups = water.map(w => group(causticPipeline, { buffer: sceneBuffer }, w, sampler));
    const sceneGroups = water.map(w => group(scenePipeline, { buffer: sceneBuffer }, w, sampler, caustics));
    const traceGroups = water.map(w => group(tracePipeline,
        { buffer: voiceBuffer }, w, { buffer: pointBuffer }, { buffer: heightBuffer }));
    const ribbonGroup = group(ribbonPipeline, { buffer: sceneBuffer }, { buffer: voiceBuffer }, { buffer: pointBuffer });

    const sunAzimuth = 0.66, sunElevation = 0.95;
    const sun = [Math.cos(sunElevation) * Math.sin(sunAzimuth), Math.sin(sunElevation),
                 Math.cos(sunElevation) * Math.cos(sunAzimuth)];
    const eta = 0.75, k = Math.sqrt(1 - eta * eta * (1 - sun[1] * sun[1]));
    const sunInWater = [-sun[0] * eta, -k, -sun[2] * eta];     // refracted by still water

    let current = 0, stepsDue = 0, rainDue = 0, frameCount = 0, lastPost = 0, last;
    const means = new Float32Array(VOICES);

    function draw(view, clear, usePipeline, useGroup, vertices, encoder) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{
            view, loadOp: clear ? "clear" : "load", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 },
        }] });
        pass.setPipeline(usePipeline);
        pass.setBindGroup(0, useGroup);
        pass.draw(vertices);
        return pass;
    }

    async function readHeights(from, now) {
        await from.mapAsync(GPUMapMode.READ);
        const heights = new Float32Array(from.getMappedRange());
        from.unmap();
        for (let v = 0; v < VOICES; v++) {
            let sum = 0;
            for (let i = 0; i < POINTS; i += 4) sum += heights[v * POINTS + i];
            means[v] = sum * 4 / POINTS;
        }
        if (now - lastPost < 14) return;            // displays faster than 60 Hz
        lastPost = now;
        sendTables(heights);
    }

    function simulate(encoder, dt) {
        stepsDue += dt * STEPS_PER_SECOND;
        const steps = Math.min(4, Math.floor(stepsDue));
        stepsDue -= Math.floor(stepsDue);
        if (!steps) return;
        calm = Math.max(0, calm - dt);
        simData.fill(0);
        simData[0] = calm > 0 ? 0.9 : params.ring.value;
        simData[2] = SIM * 0.25;                    // central difference -> world slope
        simData[3] = calm > 0 ? 0.93 : 0.9995;
        device.queue.writeBuffer(simBuffers[1], 0, simData);
        const now = drops.splice(0, MAX_DROPS);
        simData[1] = now.length;
        now.forEach((d, i) => simData.set(d, 4 + i * 4));
        device.queue.writeBuffer(simBuffers[0], 0, simData);
        for (let i = 0; i < steps; i++) {
            draw(water[1 - current], true, simPipeline, simGroups[i ? 1 : 0][current], 3, encoder).end();
            current = 1 - current;
        }
    }

    function frame(ms) {
        const dt = last === undefined ? 1 / 60 : Math.min(0.1, Math.max(0, (ms - last) / 1000));
        last = ms;
        clock += dt;
        for (rainDue += dt * params.rain.value; rainDue >= 1; rainDue--) randomDrop();
        runAutoplay();
        updateNotes(dt);
        sendSettings();

        // Last frame's heights are ready by now, so this does not stall
        const previous = readback[(frameCount + 2) % 3], target = readback[frameCount % 3];
        if (frameCount > 0 && previous.mapState === "unmapped")
            readHeights(previous, ms).catch(e => console.error("Height readback failed: " + e.message));

        const surface = context.getCurrentTexture(), aspect = canvas.width / canvas.height;
        const pixels = surface.height || canvas.height;
        updateCamera();
        sceneData.set([...camera.pos, 0, ...camera.right, 0, ...camera.up, 0, ...camera.forward, 0, ...sun, 0,
            ...sunInWater, 0, aspect, TAN_HALF_FOV, DEPTH, RIM,
            CAUSTIC_SCALE, pixels / canvas.height, pixels, 2 * TAN_HALF_FOV / pixels]);
        device.queue.writeBuffer(sceneBuffer, 0, sceneData);
        slots.forEach((s, i) => voiceData.set([s.x, s.z, s.r, s.spin,
            params.curl.value, Math.round(params.petals.value), s.level, s.gain,
            (s.note % 12) / 12, s.lap, means[i], 0], i * 12));
        device.queue.writeBuffer(voiceBuffer, 0, voiceData);

        const encoder = device.createCommandEncoder();
        simulate(encoder, dt);

        const trace = encoder.beginComputePass();
        trace.setPipeline(tracePipeline);
        trace.setBindGroup(0, traceGroups[current]);
        trace.dispatchWorkgroups(POINTS / 64, VOICES);
        trace.end();
        if (target.mapState === "unmapped") encoder.copyBufferToBuffer(heightBuffer, 0, target, 0, heightBytes);

        draw(caustics, true, causticPipeline, causticGroups[current], GRID * GRID * 6, encoder).end();
        const pass = draw(surface.createView(), true, scenePipeline, sceneGroups[current], 3, encoder);
        pass.setPipeline(ribbonPipeline);
        pass.setBindGroup(0, ribbonGroup);
        pass.draw(POINTS * 6, VOICES * 2);
        pass.end();
        device.queue.submit([encoder.finish()]);
        frameCount++;
        requestAnimationFrame(frame);
    }

    for (let i = 0; i < 6; i++) randomDrop();       // start with a few ripples already travelling
    requestAnimationFrame(frame);
}

setOverlayRender(() => {
    const { width, height } = overlay;
    overlayCtx.textBaseline = "alphabetic";
    overlayCtx.textAlign = "center";
    overlayCtx.font = "12px sans-serif";
    slots.forEach((s, i) => {
        if (s.level < 0.02) return;
        overlayCtx.fillStyle = `rgba(255,255,255,${s.level.toFixed(3)})`;
        overlayCtx.fillText(NAMES[s.note % 12] + (Math.floor(s.note / 12) - 1), (i + 0.5) / VOICES * width, height - 12);
    });
    overlayCtx.textAlign = "right";
    overlayCtx.fillStyle = "rgba(255,255,255,0.8)";
    overlayCtx.fillText(`A-; play   Z/X octave ${octave + 4}   drag water   Space autoplay ${autoplay.on ? "on" : "off"}   C calm   Tab sliders`,
                        width - 14, 22);
});

window.title = "Pool Synth";
startAudio().catch(e => console.warn("No sound: " + e.message));
main().catch(e => console.error(e.message));
