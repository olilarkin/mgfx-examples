// Turnstone - a playable synthesizer you can pick up and turn
//
// The instrument is real geometry under studio softboxes: fluted plastic knobs with
// spun aluminium caps, a powder-coated panel, oiled walnut. Every frame, on the GPU:
//
//   1. display   the scope, curves and values, drawn as line segments
//   2. shadow    depth from the key light, for soft shadows
//   3. scene     physically based shading, 4x MSAA, HDR
//   4. lens      bloom and tone mapping
//
// The print on the panel is drawn once at startup by the same line renderer, from a
// small stroke font. Sound comes from an AudioWorklet: four voices, each with two
// oscillators, a sub, noise and a four-pole filter, then drive, echo and reverb.
//
//   drag a knob      turn it (up or right is more, Shift for fine control)
//   scroll on it     turn it a little         double-click   back to its default
//   click keys       play                     A W S E D ...  play (Z / X: octave)
//   click pads       switch steps on and off  Space          start / stop the sequence
//   drag elsewhere   orbit                    scroll         zoom        R   reset view
//
// While the sequence runs, the keys transpose it.
//
// mgfx run examples/webgpu_js_demo/turnstone.js

const TAN_HALF_FOV = 0.24;
const VOICES = 4;
const SHADOW = 3072;
const PITCH = 0.16;                         // slope of the panel
const HINGE = [0, 1.55, 1.6];               // its front edge, in the world
const PANEL_W = 32, PANEL_D = 11.6;         // on the panel: x -16..16, z -11.6..0, y up from the surface
const ART = [4096, 1485], DISPLAY = [1152, 392];
const DISPLAY_AT = { x: 4.5, z: -8.34, w: 9, d: 3.06 };
const TURN = 2.44;                          // knobs travel this far either way, radians
const FIRST_NOTE = 48, KEY_COUNT = 25;

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- Controls

const seconds = v => 0.002 * 2 ** (v * 11);
const cutoffHz = v => 40 * 2 ** (v * 8.8);
const lfoHz = v => 0.1 * 2 ** (v * 8);
const bpm = v => 60 + 120 * v;
const percent = v => Math.round(v * 100) + "%";
const showTime = v => seconds(v) < 1 ? Math.round(seconds(v) * 1000) + " MS" : seconds(v).toFixed(2) + " S";
const showHz = hz => hz < 10 ? hz.toFixed(2) + " HZ" : hz < 1000 ? Math.round(hz) + " HZ" : (hz / 1000).toFixed(1) + " KHZ";
const showShape = v => v < 0.05 ? "TRIANGLE" : Math.abs(v - 0.5) < 0.05 ? "SAW" : v > 0.95 ? "SQUARE" : percent(v);

const knobs = [
    // name      x      z     size  default  text                                 display
    ["SHAPE",   -14.1, -8.9,  0.86, 0.5,   showShape,                             "wave"],
    ["OCTAVE",  -11.3, -8.9,  0.86, 0.5,   v => { const o = Math.round(v * 4) - 2; return (o > 0 ? "+" : "") + o; }, "wave", 5],
    ["DETUNE",   -8.5, -8.9,  0.86, 0.3,   v => (v * v * 50).toFixed(1) + " CT",  "wave"],
    ["SUB",     -14.1, -5.1,  0.86, 0.45,  percent,                               "wave"],
    ["NOISE",   -11.3, -5.1,  0.86, 0.04,  percent,                               "wave"],
    ["GLIDE",    -8.5, -5.1,  0.86, 0.12,  v => Math.round(v * v * 600) + " MS",  "wave"],
    ["CUTOFF",   -3.8, -8.85, 1.35, 0.42,  v => showHz(cutoffHz(v)),              "filter"],
    ["RESO",     -5.2, -5.1,  0.86, 0.5,   percent,                               "filter"],
    ["AMOUNT",   -2.4, -5.1,  0.86, 0.48,  percent,                               "filter"],
    ["ATTACK",    0.9, -5.1,  0.86, 0.08,  showTime,                              "envelope"],
    ["DECAY",     3.3, -5.1,  0.86, 0.62,  showTime,                              "envelope"],
    ["SUSTAIN",   5.7, -5.1,  0.86, 0.3,   percent,                               "envelope"],
    ["RELEASE",   8.1, -5.1,  0.86, 0.66,  showTime,                              "envelope"],
    ["RATE",     11.4, -8.9,  0.86, 0.15,  v => showHz(lfoHz(v)),                 "wave"],
    ["DEPTH",    14.1, -8.9,  0.86, 0.3,   percent,                               "wave"],
    ["ECHO",     11.4, -5.3,  0.86, 0.35,  percent,                               "wave"],
    ["SPACE",    14.1, -5.3,  0.86, 0.35,  percent,                               "wave"],
    ["DRIVE",    11.4, -1.95, 0.72, 0.25,  percent,                               "wave"],
    ["VOLUME",   14.1, -1.95, 0.72, 0.6,   percent,                               "wave"],
    ["TEMPO",   -14.1, -1.95, 0.72, 0.42,  v => Math.round(bpm(v)) + " BPM",      "wave"],
].map(([name, x, z, r, initial, text, view, steps]) => ({
    name, x, z, r, initial, text, view, steps, raw: initial, shown: 0, speed: 0,
    param: mgfx.param(name.toLowerCase(), { default: initial, min: 0, max: 1 }),
}));
mgfx.params.visible = false;                // the knobs are the interface
const knob = Object.fromEntries(knobs.map(k => [k.name.toLowerCase(), k]));

function setKnob(k, raw) {
    k.raw = clamp(raw);
    k.param.value = k.steps ? Math.round(k.raw * (k.steps - 1)) / (k.steps - 1) : k.raw;
    touch(k);
}

const pads = Array.from({ length: 16 }, (_, i) => ({ x: -10.2 + i * 1.26 + Math.floor(i / 4) * 0.12, z: -1.95, glow: 0, flash: 0 }));
const runButton = { x: -12, z: -1.95, glow: 0, flash: 0 };
const SCREWS = 4;
const PAD = 0.48;                           // half size

const sequence = {
    on: true, step: -1, root: FIRST_NOTE,
    notes: [0, 0, 12, 0, 3, 7, 10, 0, 0, 12, 0, 7, 5, 3, 10, 12],
    steps: [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1],
};

// Keys, in the world
const BLACK = new Set([1, 3, 6, 8, 10]);
const KEY_BACK = 1.75, WHITE_L = 6.3, BLACK_L = 3.9, WHITE_W = PANEL_W / 15;
const keys = [];
for (let i = 0, white = 0; i < KEY_COUNT; i++) {
    const black = BLACK.has(i % 12);
    keys.push({ note: FIRST_NOTE + i, black, x: -16 + (black ? white : white + 0.5) * WHITE_W, down: 0, press: 0, lit: 0 });
    if (!black) white++;
}

// ---------------------------------------------------------------- Audio thread

const workletSource = `
const VOICES = ${VOICES};
class Turnstone extends AudioWorkletProcessor {
    constructor() {
        super();
        this.voices = Array.from({ length: VOICES }, () => ({
            note: -1, hz: 110, target: 110, gate: 0, age: 0, stage: 0, env: 0, a: 0, b: 0.5, c: 0,
            s1: 0, s2: 0, s3: 0, s4: 0, g: 0.1,
        }));
        this.set = null;
        this.seq = { on: false, notes: [], steps: [], root: 48 };
        this.step = -1; this.wait = 0; this.gateLeft = 0; this.playing = null;
        this.clock = 0; this.lfo = 0; this.volume = 0; this.seed = 1; this.lastHz = 110;
        this.echoL = new Float32Array(65536); this.echoR = new Float32Array(65536);
        this.echoAt = 0; this.echoTime = 12000; this.toneL = 0; this.toneR = 0;
        this.lines = [0, 1, 2, 3].map(() => new Float32Array(4096));
        this.damp = [0, 0, 0, 0]; this.at = 0;
        this.port.onmessage = ({ data }) => {
            if (data.set) this.set = data.set;
            if (data.seq) {
                if (data.seq.on && !this.seq.on) { this.step = -1; this.wait = 0; }
                if (!data.seq.on) this.stopStep();
                this.seq = data.seq;
            }
            if (data.on !== undefined) this.noteOn(data.on);
            if (data.off !== undefined) this.noteOff(data.off);
        };
    }
    noteOn(note) {
        const cost = v => (v.note === note ? -1e12 : 0) + (v.gate ? 1e9 : 0) + (v.env > 0.001 ? 1e6 * v.env : 0) + v.age * 1e-3;
        const v = this.voices.reduce((best, x) => cost(x) < cost(best) ? x : best);
        v.note = note; v.gate = 1; v.stage = 0; v.age = ++this.clock;
        v.target = 440 * 2 ** ((note - 69) / 12);
        v.hz = this.lastHz; this.lastHz = v.target;
        return v;
    }
    noteOff(note) { for (const v of this.voices) if (v.note === note && v.gate) v.gate = 0; }
    stopStep() { if (this.playing !== null) { this.noteOff(this.playing); this.playing = null; } }
    sequence(n) {
        const q = this.seq;
        if (!q.on) return;
        this.gateLeft -= n; this.wait -= n;
        if (this.gateLeft <= 0) this.stopStep();
        if (this.wait > 0) return;
        const length = sampleRate * 15 / this.set.bpm;
        this.wait += length;
        if (this.wait < 0) this.wait = length;
        this.step = (this.step + 1) % 16;
        let note = -1;
        if (q.steps[this.step]) {
            this.stopStep();
            note = this.playing = q.root + q.notes[this.step];
            this.noteOn(note);
            this.gateLeft = length * 0.6;
        }
        this.port.postMessage({ step: this.step, note, seconds: length / sampleRate });
    }
    process(inputs, outputs) {
        const [left, right] = outputs[0], n = left.length, s = this.set;
        if (!s) return true;
        this.sequence(n);
        this.lfo = (this.lfo + s.lfo * n / sampleRate) % 1;
        const wobble = Math.sin(this.lfo * 6.2831853) * s.depth * 2.5;
        for (let i = 0; i < VOICES; i++) {
            const v = this.voices[i];
            if (v.gate || v.env > 1e-4) this.voice(v, left, right, n, s, wobble, i % 2 ? 0.62 : 0.38);
        }
        this.effects(left, right, n, s);
        return true;
    }
    voice(v, left, right, n, s, wobble, pan) {
        // Once per block: envelope, pitch and filter, with ramps in between
        const T = n / sampleRate;
        let env = v.env;
        if (!v.gate) env *= Math.exp(-T * 4 / s.release);
        else if (v.stage === 0) { env += T / s.attack; if (env >= 1) { env = 1; v.stage = 1; } }
        else env += (s.sustain - env) * (1 - Math.exp(-T * 4 / s.decay));
        const envStep = (env - v.env) / n;
        v.hz *= (v.target / v.hz) ** (s.glide > 0.001 ? 1 - Math.exp(-T * 4 / s.glide) : 1);
        const octave = Math.log2(s.cutoff) + env * s.amount * 6 + wobble + (v.note - 60) / 36;
        const hz = Math.min(sampleRate * 0.42, Math.max(25, 2 ** octave));
        const gNew = Math.tan(3.14159265 * hz / sampleRate), gStep = (gNew - v.g) / n;
        const base = v.hz * s.pitch / sampleRate;
        const da = base * s.spread, db = base / s.spread, dc = base * 0.5;
        const tri = s.shape < 0.5 ? 1 - s.shape * 2 : 0, sq = s.shape > 0.5 ? s.shape * 2 - 1 : 0, saw = 1 - tri;
        const sub = s.sub * 0.9, noise = s.noise * 0.7, k1 = 1.6, k2 = 1.9 - s.reso * 1.82;
        const gl = (1 - pan) * 0.42, gr = pan * 0.42, ia = 1 / da, ib = 1 / db;
        let { a, b, c, s1, s2, s3, s4, g } = v, seed = this.seed, x, t, y, e = v.env;
        for (let i = 0; i < n; i++) {
            a += da; if (a >= 1) a -= 1;
            b += db; if (b >= 1) b -= 1;
            c += dc; if (c >= 1) c -= 1;
            // Saws with their jumps rounded off (PolyBLEP); two make a square
            x = 2 * a - 1;
            if (a < da) { t = a * ia - 1; x += t * t; } else if (a > 1 - da) { t = (a - 1) * ia + 1; x -= t * t; }
            y = 2 * b - 1;
            if (b < db) { t = b * ib - 1; y += t * t; } else if (b > 1 - db) { t = (b - 1) * ib + 1; y -= t * t; }
            x = (x + y) * saw;
            if (sq > 0) {
                let p = a + 0.5; if (p >= 1) p -= 1;
                y = 2 * p - 1;
                if (p < da) { t = p * ia - 1; y += t * t; } else if (p > 1 - da) { t = (p - 1) * ia + 1; y -= t * t; }
                x -= y * sq;
                p = b + 0.5; if (p >= 1) p -= 1;
                y = 2 * p - 1;
                if (p < db) { t = p * ib - 1; y += t * t; } else if (p > 1 - db) { t = (p - 1) * ib + 1; y -= t * t; }
                x -= y * sq;
            }
            if (tri > 0) x += tri * (2 - 4 * Math.abs(a - 0.5) + 2 - 4 * Math.abs(b - 0.5) - 2) * 1.2;
            if (sub > 0) { t = (c < 0.5 ? c : 1 - c) * 4 - 1; x += sub * t * (3 - t * t); }
            if (noise > 0) { seed = (seed * 16807) % 2147483647; x += (seed / 1073741823.5 - 1) * noise; }
            // Two state-variable filters in a row; the second one resonates
            g += gStep;
            t = 1 / (1 + g * (g + k1));
            y = (x - s2 - (g + k1) * s1) * t;
            x = g * y; y = x + s1; s1 = y + x; x = g * y; y = x + s2; s2 = y + x;
            t = 1 / (1 + g * (g + k2));
            x = (y - s4 - (g + k2) * s3) * t;
            t = g * x; x = t + s3; s3 = x + t; t = g * x; y = t + s4; s4 = y + t;
            e += envStep;
            x = y * e;
            left[i] += x * gl;
            right[i] += x * gr;
        }
        v.a = a; v.b = b; v.c = c; v.s1 = s1; v.s2 = s2; v.s3 = s3; v.s4 = s4; v.g = gNew; v.env = env;
        this.seed = seed;
    }
    effects(left, right, n, s) {
        const { echoL, echoR } = this, [l0, l1, l2, l3] = this.lines;
        let [d0, d1, d2, d3] = this.damp, { toneL, toneR, at, echoAt, volume } = this;
        const drive = 1 + s.drive * s.drive * 14, level = 1 / Math.sqrt(drive);
        const wet = s.echo * 0.6, feed = s.echo * 0.72, space = s.space * 0.32;
        const volumeStep = (s.volume * s.volume * 1.5 - volume) / n;
        const wanted = Math.min(65000, sampleRate * 45 / s.bpm), timeStep = (wanted - this.echoTime) * 0.02 / n;
        let time = this.echoTime;
        for (let i = 0; i < n; i++) {
            let l = left[i] * drive, r = right[i] * drive;
            l = l / (1 + Math.abs(l)) * level * 1.6; r = r / (1 + Math.abs(r)) * level * 1.6;
            // Echo, a dotted eighth, crossing sides
            time += timeStep;
            const p = echoAt - time + 65536, w = p | 0, f = p - w;
            const el = echoL[w & 65535] * (1 - f) + echoL[(w + 1) & 65535] * f;
            const er = echoR[w & 65535] * (1 - f) + echoR[(w + 1) & 65535] * f;
            toneL += (el - toneL) * 0.35; toneR += (er - toneR) * 0.35;
            echoL[echoAt] = l + toneR * feed; echoR[echoAt] = r * 0.4 + toneL * feed;
            echoAt = (echoAt + 1) & 65535;
            l += toneL * wet; r += toneR * wet;
            // Reverb, a feedback delay network
            d0 += (l0[(at - 1687) & 4095] - d0) * 0.45; d1 += (l1[(at - 2053) & 4095] - d1) * 0.45;
            d2 += (l2[(at - 2503) & 4095] - d2) * 0.45; d3 += (l3[(at - 3001) & 4095] - d3) * 0.45;
            const half = (d0 + d1 + d2 + d3) * 0.5;
            l0[at] = l + (d0 - half) * 0.88; l1[at] = r + (d1 - half) * 0.88;
            l2[at] = r + (d2 - half) * 0.88; l3[at] = l + (d3 - half) * 0.88;
            at = (at + 1) & 4095;
            volume += volumeStep;
            l = (l + (d0 + d2) * space) * volume; r = (r + (d1 + d3) * space) * volume;
            left[i] = l / (1 + Math.abs(l) * 0.6); right[i] = r / (1 + Math.abs(r) * 0.6);
        }
        this.damp = [d0, d1, d2, d3]; this.toneL = toneL; this.toneR = toneR;
        this.at = at; this.echoAt = echoAt; this.volume = volume; this.echoTime = time;
    }
}
registerProcessor("turnstone", Turnstone);
`;

let node = null, analyser = null;
async function startAudio() {
    const audio = new AudioContext();
    const url = URL.createObjectURL(new Blob([workletSource], { type: "application/javascript" }));
    await audio.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const synth = new AudioWorkletNode(audio, "turnstone", { numberOfInputs: 0, outputChannelCount: [2] });
    analyser = audio.createAnalyser();
    analyser.fftSize = 2048;
    synth.connect(analyser);
    synth.connect(audio.destination);
    synth.port.onmessage = ({ data }) => onStep(data.step, data.note, data.seconds);
    await audio.resume();
    node = synth;
    sendSequence();
}

function settings() {
    const v = name => knob[name].param.value;
    return {
        shape: v("shape"), pitch: 2 ** (Math.round(v("octave") * 4) - 2), spread: 2 ** (v("detune") ** 2 * 50 / 2400),
        sub: v("sub"), noise: v("noise") ** 2, glide: v("glide") ** 2 * 0.6,
        cutoff: cutoffHz(v("cutoff")), reso: v("reso"), amount: v("amount"),
        attack: seconds(v("attack")), decay: seconds(v("decay")), sustain: v("sustain"), release: seconds(v("release")),
        lfo: lfoHz(v("rate")), depth: v("depth"), echo: v("echo"), space: v("space"),
        drive: v("drive"), volume: v("volume"), bpm: bpm(v("tempo")),
    };
}
let sentSettings = "";
function sendSettings() {
    if (!node) return;
    const set = settings(), text = JSON.stringify(set);
    if (text !== sentSettings) node.port.postMessage({ set });
    sentSettings = text;
}
function sendSequence() {
    const { on, notes, steps, root } = sequence;
    node?.port.postMessage({ seq: { on, notes, steps, root } });
}

function onStep(step, note, length) {
    if (!sequence.on) return;
    sequence.step = step;
    pads[step].flash = 1;
    const key = keys[note - FIRST_NOTE];
    if (key) key.lit = length * 0.6;
}

// Without an audio device the lights still run
let silentClock = 0;
function runSilently(dt) {
    if (node || !sequence.on) return;
    const length = 15 / bpm(knob.tempo.param.value);
    if ((silentClock += dt) < length) return;
    silentClock %= length;
    const step = (sequence.step + 1) % 16;
    onStep(step, sequence.steps[step] ? sequence.root + sequence.notes[step] : -1, length);
}

function pressKey(key) {
    if (key.down++) return;
    if (sequence.on) { sequence.root = key.note; sendSequence(); }
    else { key.sounding = true; node?.port.postMessage({ on: key.note }); }
}
function releaseKey(key) {
    if (!key.down || --key.down) return;
    if (key.sounding) node?.port.postMessage({ off: key.note });
    key.sounding = false;
}
function toggleRun() {
    sequence.on = !sequence.on;
    sequence.step = -1;
    silentClock = 1;
    for (const key of keys) key.lit = 0;
    sendSequence();
}

// ---------------------------------------------------------------- Lines and letters

// Strokes on a 4 x 6 grid. "r" rounds a corner
const GLYPHS = {
    A: "0,6 2,0 4,6|.7,4 3.3,4", B: "0,3 0,0 3.6,0r 3.6,2.9r 0,2.9|0,2.9 4,2.9r 4,6r 0,6 0,2.9",
    C: "4,1.5 4,0r 0,0r 0,6r 4,6r 4,4.5", D: "0,0 4,0r 4,6r 0,6 0,0", E: "4,0 0,0 0,6 4,6|0,3 3.3,3",
    F: "4,0 0,0 0,6|0,3 3.3,3", G: "4,1.5 4,0r 0,0r 0,6r 4,6r 4,3.2 2.4,3.2", H: "0,0 0,6|4,0 4,6|0,3 4,3",
    I: "0,0 0,6", J: "3.6,0 3.6,6r 0,6r 0,4.5", K: "0,0 0,6|4,0 0,3.8|1.5,2.5 4,6", L: "0,0 0,6 3.6,6",
    M: "0,6 0,0 2.3,3.6 4.6,0 4.6,6", N: "0,6 0,0 4,6 4,0", O: "2,0 4,0r 4,6r 0,6r 0,0r 2,0",
    P: "0,6 0,0 4,0r 4,3.3r 0,3.3", Q: "2,0 4,0r 4,6r 0,6r 0,0r 2,0|2.6,4.4 4.2,6.2",
    R: "0,6 0,0 4,0r 4,3.3r 0,3.3|2.2,3.3 4,6", S: "4,1.4 4,0r 0,0r 0,3r 4,3r 4,6r 0,6r 0,4.6",
    T: "0,0 4,0|2,0 2,6", U: "0,0 0,6r 4,6r 4,0", V: "0,0 2,6 4,0", W: "0,0 1.3,6 2.6,1.4 3.9,6 5.2,0",
    X: "0,0 4,6|4,0 0,6", Y: "0,0 2,3.2 4,0|2,3.2 2,6", Z: "0,0 4,0 0,6 4,6",
    0: "2,0 4,0r 4,6r 0,6r 0,0r 2,0", 1: "0,1.3 1.4,0 1.4,6", 2: "0,1.5 0,0r 4,0r 4,2.6r 0,6 4,6",
    3: "0,1.2 0,0r 4,0r 4,2.9r 1.4,2.9|1.4,2.9 4,2.9r 4,6r 0,6r 0,4.8", 4: "3,6 3,0 0,4.3 4,4.3",
    5: "3.8,0 0,0 0,2.6 4,2.6r 4,6r 0,6r 0,4.8", 6: "3.6,0 0,0r 0,6r 4,6r 4,2.7r 0,2.7", 7: "0,0 4,0 1.4,6",
    8: "2,0 3.8,0r 3.8,2.9r .2,2.9r .2,0r 2,0|2,2.9 4,2.9r 4,6r 0,6r 0,2.9r 2,2.9", 9: ".4,6 4,6r 4,0r 0,0r 0,3.3r 4,3.3",
    "%": "0,6 4,0|.6,.6 .6,1|3.4,5 3.4,5.4", ".": "0,5.9 0,6", "-": "0,3 2.6,3", "+": "0,3 3,3|1.5,1.5 1.5,4.5", "/": "0,6 3,0",
    // Only what the logo needs
    m: "0,2.2 0,6|0,4 0,2.2r 2.5,2.2r 2.5,6|2.5,4 2.5,2.2r 5,2.2r 5,6", g: "1.8,2.2 3.6,2.2r 3.6,5.9r 0,5.9r 0,2.2r 1.8,2.2|3.6,2.2 3.6,7.8r .4,7.8",
    f: ".9,6 .9,.2r 2.5,.2|0,2.2 2.3,2.2", x: "0,2.2 3,6|3,2.2 0,6",
};

// Corners become curves. Each point also gets the direction of travel, for lathed normals
function roundCorners(points) {
    const out = [], n = points.length;
    points.forEach((p, i) => {
        const before = points[i - 1], after = points[i + 1];
        const toward = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; };
        const from = before && toward(before, p), to = after && toward(p, after);
        if (!p[2] || !from || !to) {
            if (from) out.push([p[0], p[1], from[0], from[1]]);
            if (to) out.push([p[0], p[1], to[0], to[1]]);
            return;
        }
        // A corner next to another one gets half of the side between them
        const r = Math.min(p[2], from[2] * (before[2] && i > 1 ? 0.5 : 1), to[2] * (after[2] && i < n - 2 ? 0.5 : 1));
        for (let j = 0; j <= 5; j++) {
            const t = j / 5, a = (1 - t) * (1 - t) * r, b = t * t * r, dx = mix(from[0], to[0], t), dy = mix(from[1], to[1], t), l = Math.hypot(dx, dy) || 1;
            out.push([p[0] - from[0] * a + to[0] * b, p[1] - from[1] * a + to[1] * b, dx / l, dy / l]);
        }
    });
    return out;
}
const font = Object.fromEntries(Object.entries(GLYPHS).map(([name, source]) => {
    const strokes = source.split("|").map(stroke => roundCorners(stroke.split(" ").map(p => {
        const round = p.endsWith("r"), [x, y] = p.replace("r", "").split(",").map(Number);
        return [x, y, round ? 1.7 : 0];
    })));
    return [name, { strokes, width: Math.max(...strokes.flat().map(p => p[0])) }];
}));

// A list of thick lines with round ends: x0, y0, x1, y1, radius, r, g, b
class Lines {
    constructor() { this.data = []; }
    line(x0, y0, x1, y1, width, [r, g, b]) { this.data.push(x0, y0, x1, y1, width / 2, r, g, b); }
    path(points, width, color) {
        for (let i = 1; i < points.length; i++) this.line(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], width, color);
    }
    // y is the baseline, align 0 left, 0.5 centre, 1 right
    text(string, x, y, height, color, { align = 0, weight = 0.13, track = 1.9 } = {}) {
        const s = height / 6, wide = c => c === " " ? 2 : font[c]?.width ?? 0;
        let length = -track;
        for (const c of string) length += wide(c) + track;
        x -= length * s * align;
        for (const c of string) {
            for (const stroke of font[c]?.strokes ?? [])
                this.path(stroke.map(p => [x + p[0] * s, y - height + p[1] * s]), height * weight, color);
            x += (wide(c) + track) * s;
        }
    }
}

const INK = [0.05, 0.055, 0.06], RED = [0.72, 0.075, 0.015];

// The MGFX logo, x and y at the left end of the baseline: the wave of wasm/favicon.svg, then the name
function logo(art, x, y, height) {
    const curves = [[3.5, 17.3, 7.5, 17.3, 7.8, 10.5, 11.3, 10.5], [11.3, 10.5, 14.8, 10.5, 15.4, 21.5, 18.9, 21.5],
                    [18.9, 21.5, 22.4, 21.5, 22.5, 16.2, 28.5, 16.7]];
    const scale = height * 0.062, wave = [];
    for (const c of curves) for (let i = wave.length ? 1 : 0; i <= 16; i++) {
        const t = i / 16, u = 1 - t, at = k => u * u * u * c[k] + 3 * u * u * t * c[k + 2] + 3 * u * t * t * c[k + 4] + t * t * t * c[k + 6];
        wave.push([x + (at(0) - 3.5) * scale, y - height * 0.33 + (at(1) - 16) * scale]);
    }
    for (const [shift, color] of [[-2.1, [0.86, 0.008, 0.008]], [2.1, [0.012, 0.024, 0.80]], [0, [0.03, 0.80, 0.08]]])
        art.path(wave.map(([px, py]) => [px, py + shift * scale]), 2.7 * scale, color);
    art.text("mgfx", x + 27.5 * scale + height * 0.3, y, height, INK, { weight: 0.155, track: 1.75 });
}

function panelArt() {
    const art = new Lines();
    const label = (text, x, z, options) => art.text(text, x, z, 0.3, INK, { align: 0.5, ...options });
    for (const k of knobs) {
        const marks = k.steps ?? 11;
        for (let i = 0; i < marks; i++) {
            const a = mix(-TURN, TURN, i / (marks - 1)), s = Math.sin(a), c = -Math.cos(a);
            const end = i === 0 || i === marks - 1 || k.steps || i === (marks - 1) / 2;
            const r0 = k.r + 0.13, r1 = r0 + (end ? 0.2 : 0.12);
            art.line(k.x + s * r0, k.z + c * r0, k.x + s * r1, k.z + c * r1, end ? 0.055 : 0.035, INK);
        }
        label(k.name, k.x, k.z + k.r + 0.66);
    }
    const heading = (text, x0, x1, align = 0) => {
        art.text(text, mix(x0, x1, align), -10.82, 0.25, RED, { weight: 0.15, track: 2.6, align });
        art.line(x0, -11.24, x1, -11.24, 0.035, INK);
    };
    heading("OSCILLATORS", -15.2, -7.4);
    heading("FILTER", -6.4, -1.2);
    heading("TURNSTONE", 0, 9, 1);
    logo(art, 0.05, -10.3, 0.78);
    heading("MOTION", 10.4, 15.2);
    for (const x of [-6.9, -0.6, 9.7]) art.line(x, -11.24, x, -3.45, 0.025, INK);
    art.line(-15.2, -3.1, 9.7, -3.1, 0.025, INK);
    label("RUN", runButton.x, -0.63);
    pads.forEach((p, i) => { if (i % 4 === 0) label(String(i + 1), p.x, -0.63); });
    return art.data;
}

// ---------------------------------------------------------------- Display

const PALE = [0.86, 0.93, 0.88], DIM = [0.13, 0.16, 0.155], HOT = [1, 0.36, 0.08];
let touched = null, touchedAt = -10, clock = 0;
function touch(k) { touched = k; touchedAt = clock; }

const waveform = new Float32Array(2048);
function displayArt() {
    const d = new Lines(), [w, h] = DISPLAY, v = name => knob[name].param.value;
    const showing = touched && clock - touchedAt < 2.2 ? touched : null;
    const x0 = 56, x1 = w - 56, top = 142, bottom = h - 44, middle = (top + bottom) / 2;
    if (showing) {
        d.text(showing.name, x0, 100, 40, PALE);
        d.text(showing.text(showing.param.value), x1, 100, 40, HOT, { align: 1 });
    } else {
        d.text(sequence.on ? "SEQUENCE" : "KEYS", x0, 100, 40, PALE);
        if (sequence.on) for (let i = 0; i < 16; i++) {
            const x = x1 - (15 - i) * 28, now = i === sequence.step;
            d.line(x, now ? 66 : 80, x, 94, 10, now ? HOT : sequence.steps[i] ? PALE : DIM);
        }
    }
    const view = showing?.view ?? "wave";
    for (let i = 0; i <= 8; i++) d.line(mix(x0, x1, i / 8), bottom, mix(x0, x1, i / 8), bottom - 8, 3, DIM);
    if (view === "filter") {
        // Response of the two filter stages from 20 Hz to 20 kHz
        const f0 = cutoffHz(v("cutoff")), k2 = 1.9 - v("reso") * 1.82, points = [];
        for (let i = 0; i <= 140; i++) {
            const u = (20 * 1000 ** (i / 140)) / f0, a = 1 - u * u;
            const db = -10 * Math.log10((a * a + 2.56 * u * u) * (a * a + k2 * k2 * u * u));
            points.push([mix(x0, x1, i / 140), clamp(mix(bottom, top, (db + 42) / 66), top - 14, bottom)]);
        }
        for (const p of points.filter((_, i) => i % 5 === 0)) if (p[1] < bottom - 8) d.line(p[0], bottom, p[0], p[1] + 14, 3, DIM);
        d.path(points, 7, PALE);
    } else if (view === "envelope") {
        const x = [x0];
        for (const name of ["attack", "decay", "hold", "release"]) x.push(x.at(-1) + (x1 - x0) * (name === "hold" ? 0.16 : 0.02 + 0.26 * v(name)));
        const y = level => mix(bottom, top, level), sustain = v("sustain"), points = [[x[0], y(0)], [x[1], y(1)]];
        for (let i = 1; i <= 24; i++) points.push([mix(x[1], x[2], i / 24), y(sustain + (1 - sustain) * Math.exp(-i / 6))]);
        points.push([x[3], y(sustain)]);
        for (let i = 1; i <= 24; i++) points.push([mix(x[3], x[4], i / 24), y(sustain * Math.exp(-i / 6))]);
        for (const i of [1, 2, 3]) d.line(x[i], bottom, x[i], top, 3, DIM);
        d.path(points, 7, PALE);
    } else {
        // Start where the wave rises through zero, so that it stands still
        analyser?.getFloatTimeDomainData(waveform);
        let start = 0, peak = 0.12;
        while (start < 1000 && !(waveform[start] <= 0 && waveform[start + 1] > 0)) start++;
        if (start === 1000) start = 0;
        for (let i = 0; i < 1000; i++) peak = Math.max(peak, Math.abs(waveform[start + i]));
        const points = [];
        for (let i = 0; i <= 200; i++) points.push([mix(x0, x1, i / 200), middle - waveform[start + i * 5] / peak * (bottom - top) * 0.46]);
        d.line(x0, middle, x1, middle, 3, DIM);
        d.path(points, 6, PALE);
    }
    return d.data;
}

// ---------------------------------------------------------------- Geometry

// Vertices are position, normal and part. For boxes the position is the corner the vertex
// belongs to (-1 or 1 on each axis) and the shader adds size and rounding.
function boxMesh() {
    const vertices = [], indices = [], K = 4, line = [];
    for (const side of [-1, 1]) for (let i = 0; i <= K; i++) line.push([side, Math.tan((side < 0 ? i / K - 1 : i / K) * Math.PI / 4)]);
    for (let axis = 0; axis < 3; axis++) for (const face of [-1, 1]) {
        const base = vertices.length / 7, n = line.length;
        for (const [su, u] of line) for (const [sv, v] of line) {
            const corner = [0, 0, 0], normal = [0, 0, 0], l = Math.hypot(1, u, v);
            corner[axis] = face; corner[(axis + 1) % 3] = su; corner[(axis + 2) % 3] = sv;
            normal[axis] = face / l; normal[(axis + 1) % 3] = u / l; normal[(axis + 2) % 3] = v / l;
            vertices.push(...corner, ...normal, -1);
        }
        for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
            const a = base + i * n + j;
            indices.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
        }
    }
    return { vertices, indices };
}

// A profile turned around the y axis. Points: radius, height, corner rounding, part
function lathe(profile, flutes, depth, segments) {
    const vertices = [], indices = [];
    let rings = 0;
    for (const [part, points] of profile) {
        const curve = roundCorners(points), first = rings;
        for (const [r, y, dr, dy] of curve) {
            // Flutes fade out towards both ends of the grip
            const grip = part === 1 ? depth * clamp((y - 0.24) / 0.08) * clamp((0.93 - y) / 0.1) : 0;
            for (let i = 0; i <= segments; i++) {
                const a = i / segments * Math.PI * 2, wave = 0.5 + 0.5 * Math.cos(a * flutes);
                const f = 1 - grip * wave * wave, slope = grip * wave * Math.sin(a * flutes) * flutes / f;
                const nx = dy, ny = -dr, c = Math.cos(a), s = Math.sin(a), l = Math.hypot(nx, ny, nx * slope) || 1;
                vertices.push(r * f * c, y, r * f * s, nx * (c + slope * s) / l, ny / l, nx * (s - slope * c) / l, part);
            }
            if (rings++ > first) for (let i = 0; i < segments; i++) {
                const b = (rings - 1) * (segments + 1) + i, a = b - segments - 1;
                indices.push(a, a + 1, b, a + 1, b + 1, b);
            }
        }
    }
    return { vertices, indices };
}
// Parts: 0 skirt, 1 grip, 2 metal cap
const knobMesh = lathe([
    [0, [[1, 0, 0], [1, 0.13, 0.05], [0.8, 0.2, 0.05], [0.77, 0.2, 0]]],
    [1, [...[0, 0.05, 0.08, 0.12, 0.16, 0.45, 0.7, 0.74, 0.78, 0.82, 0.86].map(h => [0.78 - 0.07 * h, 0.18 + 0.82 * h, 0]), [0.71, 1, 0.07], [0.62, 1, 0]]],
    [2, [[0.625, 0.99, 0], [0.605, 1.025, 0.02], [0.57, 1.025, 0.02], [0, 1.0, 0]]],
], 20, 0.075, 240);
const screwMesh = lathe([[3, [[1, 0, 0], [1, 0.75, 0.3], [0.7, 1, 0.3], [0, 1, 0]]]], 1, 0, 48);

// ---------------------------------------------------------------- Instances

const M = { PAINT: 0, PANEL: 1, KNOB: 2, WOOD: 3, DISPLAY: 4, PAD: 5, TABLE: 6, SCREW: 7, KEY: 8 };
const pc = Math.cos(PITCH), ps = Math.sin(PITCH);
const toWorld = (x, y, z) => [HINGE[0] + x, HINGE[1] + y * pc - z * ps, HINGE[2] + y * ps + z * pc];
const toPanel = ([x, y, z], o = HINGE) => [x - o[0], (y - o[1]) * pc + (z - o[2]) * ps, -(y - o[1]) * ps + (z - o[2]) * pc];

const instances = [];
function add({ at, half, radius = 0, pitch = 0, turn = 0, material, value = 0, color = [1, 1, 1], rough = 0.5 }) {
    instances.push([...at, pitch, ...half, radius, turn, material, value, 0, ...color, rough]);
}
const onPanel = (x, y, z, rest) => add({ at: toWorld(x, y, z), pitch: PITCH, ...rest });
function buildInstances() {
    instances.length = 0;
    // Lathed: the knobs come first, the shader looks them up by index for contact shadows
    for (const k of knobs) onPanel(k.x, 0, k.z, {
        half: [k.r, k.r > 1 ? 1.35 : 1.05, k.r], turn: k.shown, material: M.KNOB, value: k === hovered ? 1 : 0,
        color: k.r > 1 ? [0.93, 0.17, 0.045] : [0.90, 0.89, 0.87], rough: 0.4,
    });
    for (const x of [-15.6, 15.6]) for (const z of [-11.25, -0.35]) onPanel(x, 0, z, {
        half: [0.2, 0.07, 0.2], turn: x + z, material: M.SCREW, color: [0.55, 0.55, 0.54], rough: 0.25,
    });
    // Boxes, pads first
    for (const p of [...pads, runButton]) onPanel(p.x, 0.13 - p.flash * 0.05, p.z, {
        half: [PAD, 0.15, PAD], radius: 0.12, material: M.PAD, value: p.glow,
        color: p === runButton ? [0.62, 0.09, 0.03] : [0.36, 0.35, 0.33], rough: 0.5,
    });
    onPanel(0, -0.25, -PANEL_D / 2, { half: [PANEL_W / 2, 0.25, PANEL_D / 2], radius: 0.07, material: M.PANEL, color: [0.50, 0.485, 0.445], rough: 0.46 });
    onPanel(DISPLAY_AT.x, 0.02, DISPLAY_AT.z, { half: [DISPLAY_AT.w / 2, 0.07, DISPLAY_AT.d / 2], radius: 0.06, material: M.DISPLAY, rough: 0.04 });
    const dark = { material: M.PAINT, color: [0.03, 0.03, 0.032], rough: 0.55 };
    add({ at: [0, 0.6, -1], half: [16, 0.5, 9.3], radius: 0.1, ...dark });
    add({ at: [0, 0.9, 0.9], half: [16, 0.45, 0.5], radius: 0.05, ...dark });
    add({ at: [0, 1.4, -9.5], half: [16, 1.2, 0.3], radius: 0.1, ...dark });
    for (const x of [-16.62, 16.62]) add({ at: [x, 1.75, -1], half: [0.58, 1.75, 9.75], radius: 0.16, material: M.WOOD, rough: 0.36 });
    add({ at: [0, -0.5, 0], half: [400, 0.5, 400], radius: 0.01, material: M.TABLE, color: [0.235, 0.30, 0.285], rough: 0.6 });
    for (const x of [-14, 14]) for (const z of [-8.5, 6.5]) add({ at: [x, 0.06, z], half: [0.7, 0.08, 0.7], radius: 0.07, ...dark });
    for (const k of keys) {
        // Hinged at the back
        const length = k.black ? BLACK_L : WHITE_L, tilt = k.press * (k.black ? 0.05 : 0.045), y = k.black ? 1.62 : 1.38;
        add({
            at: [k.x, y - Math.sin(tilt) * length / 2, KEY_BACK + Math.cos(tilt) * length / 2], pitch: tilt,
            half: [k.black ? 0.58 : WHITE_W / 2 - 0.035, k.black ? 0.62 : 0.34, length / 2], radius: k.black ? 0.13 : 0.07,
            material: M.KEY, value: k.black ? 1 : 0, color: k.black ? [0.022, 0.022, 0.024] : [0.74, 0.725, 0.68], rough: k.black ? 0.34 : 0.2,
        });
    }
    return instances;
}

// ---------------------------------------------------------------- Camera and picking

const HOME = { yaw: -0.3, pitch: 0.92, distance: 1, target: [0, 1.2, -0.2] };
const camera = { ...HOME, target: [...HOME.target] };     // eased towards goal
const goal = { ...HOME, target: [...HOME.target] };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
const basis = {};

function updateCamera(dt) {
    const ease = 1 - Math.exp(-dt * 14);
    for (const key of ["yaw", "pitch", "distance"]) camera[key] += (goal[key] - camera[key]) * ease;
    camera.target = camera.target.map((x, i) => x + (goal.target[i] - x) * ease);
    const { yaw, pitch, target } = camera;
    const back = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
    // At distance 1 the whole instrument fits, whatever the shape of the window
    const distance = camera.distance * Math.max(22 / (TAN_HALF_FOV * canvas.width / canvas.height), 51);
    basis.position = back.map((x, i) => target[i] + x * distance);
    basis.forward = back.map(x => -x);
    basis.right = normalize(cross(basis.forward, [0, 1, 0]));
    basis.up = cross(basis.right, basis.forward);
}

// Column-major, depth 0..1
function viewMatrix({ position: p, right: r, up: u, forward: f }, project) {
    const rows = project([...r, -dot(r, p)], [...u, -dot(u, p)], [...f, -dot(f, p)]);
    return [0, 1, 2, 3].flatMap(column => rows.map(row => row[column]));
}
const perspective = (aspect, near, far) => (x, y, z) => [
    x.map(v => v / (TAN_HALF_FOV * aspect)), y.map(v => v / TAN_HALF_FOV),
    z.map((v, i) => (v * far - (i === 3 ? near * far : 0)) / (far - near)), z,
];
const orthographic = (size, depth) => (x, y, z) => [x.map(v => v / size), y.map(v => v / size), z.map(v => v / depth), [0, 0, 0, 1]];

function rayAt(mx, my) {
    const nx = (mx / canvas.width * 2 - 1) * canvas.width / canvas.height * TAN_HALF_FOV, ny = (1 - my / canvas.height * 2) * TAN_HALF_FOV;
    return { from: basis.position, to: normalize(basis.forward.map((f, i) => f + basis.right[i] * nx + basis.up[i] * ny)) };
}

// What is under the pointer: a knob, pad or key, nearest first
function pick(mx, my) {
    if (!basis.position) return null;
    const { from, to } = rayAt(mx, my), o = toPanel(from), d = toPanel(to, [0, 0, 0]);
    if (d[1] < -1e-4) {
        for (let level = 6; level >= 0; level--) {                  // slices, from the cap down to the skirt
            for (const k of knobs) {
                const h = level / 6 * (k.r > 1 ? 1.35 : 1.05), t = (h - o[1]) / d[1];
                if (Math.hypot(o[0] + d[0] * t - k.x, o[2] + d[2] * t - k.z) < k.r * (level < 2 ? 1.04 : 0.8)) return { knob: k };
            }
        }
        const t = (0.2 - o[1]) / d[1], x = o[0] + d[0] * t, z = o[2] + d[2] * t;
        for (const p of [...pads, runButton]) if (Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) < PAD + 0.05) return { pad: p };
    }
    if (to[1] < -1e-4) for (const black of [true, false]) {
        const t = ((black ? 2.2 : 1.7) - from[1]) / to[1], x = from[0] + to[0] * t, z = from[2] + to[2] * t;
        for (const k of keys) {
            if (k.black === black && Math.abs(x - k.x) < (black ? 0.6 : WHITE_W / 2) && z > KEY_BACK && z < KEY_BACK + (black ? BLACK_L : WHITE_L) + 0.1) return { key: k };
        }
    }
    return null;
}

// ---------------------------------------------------------------- Input

let drag = null, hovered = null, shift = false, lastX = 0, lastY = 0, lastClick = { knob: null, time: -1 }, octave = 0;
const typed = new Map();
const TYPING = "awsedftgyhujkolp;";

canvas.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const hit = pick(e.clientX, e.clientY);
    lastX = e.clientX; lastY = e.clientY;
    drag = hit ?? { orbit: true };
    if (hit?.knob) {
        const again = lastClick.knob === hit.knob && clock - lastClick.time < 0.35;
        lastClick = { knob: hit.knob, time: clock };
        hit.knob.raw = hit.knob.param.value;
        if (again) setKnob(hit.knob, hit.knob.initial);
        else touch(hit.knob);
    } else if (hit?.key) pressKey(hit.key);
    else if (hit?.pad === runButton) { toggleRun(); runButton.flash = 1; }
    else if (hit?.pad) {
        const i = pads.indexOf(hit.pad);
        sequence.steps[i] = 1 - sequence.steps[i];
        hit.pad.flash = 1;
        sendSequence();
    }
});
canvas.addEventListener("mousemove", e => {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    if (drag?.knob) setKnob(drag.knob, drag.knob.raw + (dx - dy) / (shift ? 1600 : 260));
    else if (drag?.orbit) {
        goal.yaw = clamp(goal.yaw - dx * 0.005, -1.25, 1.25);
        goal.pitch = clamp(goal.pitch + dy * 0.005, 0.2, 1.5);
    } else if (drag?.key) {                                         // slide from key to key
        const next = pick(e.clientX, e.clientY)?.key;
        if (next && next !== drag.key) { releaseKey(drag.key); pressKey(next); drag.key = next; }
    } else if (!drag) {
        const hit = pick(e.clientX, e.clientY);
        hovered = hit?.knob ?? null;
        setCursor(hit?.knob ? "ns-resize" : hit ? "pointer" : "default");
    }
});
function letGo() {
    if (drag?.key) releaseKey(drag.key);
    drag = null;
}
canvas.addEventListener("mouseup", letGo);
canvas.addEventListener("wheel", e => {
    const k = pick(e.clientX, e.clientY)?.knob;
    if (k) {
        if (!drag) setKnob(k, (Math.abs(k.raw - k.param.value) > 0.2 ? k.param.value : k.raw) + e.deltaY * (shift ? 0.004 : 0.02));
        return;
    }
    // Zoom towards the pointer
    const before = goal.distance, { from, to } = rayAt(e.clientX, e.clientY);
    goal.distance = clamp(before * (1 - clamp(e.deltaY, -4, 4) * 0.06), 0.16, 1.5);
    if (to[1] > -0.05) return;
    const t = (HINGE[1] - from[1]) / to[1], near = 1 - goal.distance / before;
    const wanted = near > 0 ? [from[0] + to[0] * t, HOME.target[1], from[2] + to[2] * t] : HOME.target;
    goal.target = goal.target.map((x, i) => clamp(mix(x, wanted[i], Math.abs(near)), HOME.target[i] - 15, HOME.target[i] + 15));
});
canvas.addEventListener("keydown", e => {
    if (e.key === "Shift") shift = true;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const name = e.key.toLowerCase(), index = name.length === 1 ? TYPING.indexOf(name) : -1;
    if (index >= 0) {
        const key = keys[index + 12 * octave];
        if (key && !typed.has(name)) { typed.set(name, key); pressKey(key); }
    } else if (name === "z") octave = 0;
    else if (name === "x") octave = 1;
    else if (name === " ") toggleRun();
    else if (name === "r") Object.assign(goal, HOME, { target: [...HOME.target] });
});
canvas.addEventListener("keyup", e => {
    if (e.key === "Shift") shift = false;
    const name = e.key.toLowerCase(), key = typed.get(name);
    if (key) releaseKey(key);
    typed.delete(name);
});
canvas.addEventListener("blur", () => {
    letGo();
    shift = false;
    typed.forEach(releaseKey);
    typed.clear();
});

function animate(dt) {
    clock += dt;
    runSilently(dt);
    for (const k of knobs) {
        // A touch of inertia: a stiff spring, critically damped
        const wanted = mix(-TURN, TURN, k.param.value), w = 38, n = 4, h = dt / n;
        for (let i = 0; i < n; i++) { k.speed += ((wanted - k.shown) * w * w - 2 * w * k.speed) * h; k.shown += k.speed * h; }
    }
    pads.forEach((p, i) => {
        const now = sequence.on && i === sequence.step;
        p.glow += ((now ? 1.5 : sequence.steps[i] ? 0.32 : 0) - p.glow) * (1 - Math.exp(-dt * (now ? 60 : 12)));
    });
    runButton.glow += ((sequence.on ? 0.8 : 0) - runButton.glow) * (1 - Math.exp(-dt * 15));
    for (const p of [...pads, runButton]) p.flash *= Math.exp(-dt * 12);
    for (const k of keys) {
        k.lit = Math.max(0, k.lit - dt);
        k.press += ((k.down || k.lit > 0 ? 1 : 0) - k.press) * (1 - Math.exp(-dt * 40));
    }
}

// ---------------------------------------------------------------- Shaders

const KEY_LIGHT = normalize([-0.5, 0.78, -0.42]);       // from the back left, so shadows fall towards us

const linesCode = /* wgsl */`
struct Out { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) ends: vec4f, @location(2) @interpolate(flat) look: vec4f }
@group(0) @binding(0) var<storage, read> lines: array<array<vec4f, 2>>;
@group(0) @binding(1) var<uniform> view: vec4f;     // origin, pixels per unit, -; then divided by size
@group(0) @binding(2) var<uniform> size: vec4f;
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Out {
    let l = lines[n];
    let a = (l[0].xy - view.xy) * view.z;
    let b = (l[0].zw - view.xy) * view.z;
    let r = l[1].x * view.z;
    let along = b - a;
    let d = select(vec2f(1.0, 0.0), along / max(length(along), 1e-6), length(along) > 1e-6);
    let c = vec2f(f32(i & 1u), f32(i >> 1u));
    let p = mix(a - d * (r + 1.0), b + d * (r + 1.0), c.x) + vec2f(-d.y, d.x) * (c.y * 2.0 - 1.0) * (r + 1.0);
    var o: Out;
    o.pos = vec4f(p / size.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
    o.p = p; o.ends = vec4f(a, b); o.look = vec4f(l[1].yzw, r);
    return o;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
    let ab = in.ends.zw - in.ends.xy;
    let t = clamp(dot(in.p - in.ends.xy, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    let alpha = clamp(in.look.w + 0.5 - length(in.p - in.ends.xy - ab * t), 0.0, 1.0);
    return vec4f(in.look.rgb, 1.0) * alpha;
}`;

const sceneCode = /* wgsl */`
struct Uniforms {
    viewProjection: mat4x4f,
    lightProjection: mat4x4f,
    camera: vec4f,          // xyz, time
    light: vec4f,
}
struct Instance {
    at: vec3f, pitch: f32,
    half: vec3f, radius: f32,
    turn: f32, material: f32, value: f32, pad: f32,
    color: vec3f, rough: f32,
}
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> instances: array<Instance>;
@group(0) @binding(2) var shadowMap: texture_depth_2d;
@group(0) @binding(3) var artTex: texture_2d<f32>;
@group(0) @binding(4) var displayTex: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;

const KNOBS = ${knobs.length}u;
const FIRST_PAD = ${knobs.length + SCREWS}u;
const PADS = ${pads.length + 1}u;
const PANEL = vec2f(${PANEL_W}.0, ${PANEL_D});
const BACKDROP = vec3f(0.27, 0.335, 0.32);
const KEY_COLOR = vec3f(1.0, 0.94, 0.85) * 1.75;
const GLOW = vec3f(1.0, 0.17, 0.015);

struct Out {
    @builtin(position) pos: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,          // knobs: before scaling
    @location(3) localNormal: vec3f,
    @location(4) @interpolate(flat) id: u32,
    @location(5) @interpolate(flat) part: f32,
}

fn rotate(p: vec3f, turn: f32, pitch: f32) -> vec3f {
    let a = vec3f(p.x * cos(turn) - p.z * sin(turn), p.y, p.x * sin(turn) + p.z * cos(turn));
    return vec3f(a.x, a.y * cos(pitch) - a.z * sin(pitch), a.y * sin(pitch) + a.z * cos(pitch));
}

fn place(id: u32, position: vec3f, normal: vec3f, part: f32) -> Out {
    let m = instances[id];
    var o: Out;
    var p = position * m.half;
    var n = normal;
    o.local = position;
    if (part < 0.0) {
        p = position * (m.half - m.radius) + normal * m.radius;
        o.local = p;
    } else { n = normalize(normal / m.half); }
    if (i32(m.material) == ${M.WOOD}) {
        // The cheeks are lower at the front
        let s = 0.76 - 0.024 * p.z;
        let h = p.y + m.half.y;
        p.y = h * s - m.half.y;
        n = normalize(vec3f(n.x, n.y / s, n.z + n.y * h * 0.024 / s));
    }
    o.localNormal = n;
    o.normal = rotate(n, m.turn, m.pitch);
    o.world = m.at + rotate(p, m.turn, m.pitch);
    o.pos = u.viewProjection * vec4f(o.world, 1.0);
    o.id = id;
    o.part = part;
    return o;
}
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) part: f32, @builtin(instance_index) id: u32) -> Out {
    return place(id, p, n, part);
}
@vertex fn shadowVS(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) part: f32, @builtin(instance_index) id: u32) -> @builtin(position) vec4f {
    return u.lightProjection * vec4f(place(id, p, n, part).world, 1.0);
}

fn hash(p: vec2f) -> f32 {
    var q = fract(vec3f(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let w = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), w.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + 1.0), w.x), w.y);
}

// ---- Light

// A rectangular softbox seen in direction d. Rough surfaces see it blurred
fn softbox(d: vec3f, to: vec3f, half: vec2f, rough: f32) -> f32 {
    let along = dot(d, to);
    if (along < 0.02) { return 0.0; }
    let x = normalize(cross(vec3f(0.0, 0.0, 1.0), to));
    let p = abs(vec2f(dot(d, x), dot(d, cross(to, x))) / along);
    let w = 0.03 + rough * 1.1;
    let e = smoothstep(half + w, half - w, p);
    return e.x * e.y * smoothstep(0.02, 0.2, along);
}

// The studio. below is what lies under the surface's horizon
fn studio(d: vec3f, rough: f32, below: vec3f, key: f32) -> vec3f {
    let sky = mix(vec3f(0.42, 0.47, 0.48), vec3f(0.17, 0.19, 0.21), smoothstep(-0.1, 0.9, d.y));
    var c = mix(below, sky, smoothstep(-0.05 - rough * 0.5, 0.05 + rough * 0.5, d.y));
    c += vec3f(1.0, 0.95, 0.88) * 3.4 * softbox(d, u.light.xyz, vec2f(0.62, 0.36), rough) * key;
    c += vec3f(0.82, 0.92, 1.0) * 2.4 * softbox(d, normalize(vec3f(0.95, 0.5, 0.05)), vec2f(0.16, 0.9), rough);
    c += vec3f(1.0, 0.97, 0.92) * 0.8 * softbox(d, normalize(vec3f(-0.25, 0.65, 0.9)), vec2f(0.7, 0.2), rough);
    return c;
}

// Percentage-closer soft shadows: sharp at contact, softer with distance
fn shadow(world: vec3f, n: vec3f, pixel: vec2f) -> f32 {
    let p = u.lightProjection * vec4f(world + n * 0.035, 1.0);
    let uv = p.xy * vec2f(0.5, -0.5) + 0.5;
    if (any(uv < vec2f(0.01)) || any(uv > vec2f(0.99))) { return 1.0; }
    let spin = fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715)))) * 6.2831853;
    var depth = 0.0;
    var blockers = 0.0;
    for (var i = 0; i < 10; i++) {
        let r = sqrt((f32(i) + 0.5) / 10.0) * 0.022;
        let a = f32(i) * 2.399963 + spin;
        let d = textureLoad(shadowMap, vec2i((uv + vec2f(cos(a), sin(a)) * r) * ${SHADOW}.0), 0);
        if (d < p.z - 0.0004) { depth += d; blockers += 1.0; }
    }
    // Most pixels are plainly in the light or plainly in the shade
    if (blockers < 0.5) { return 1.0; }
    if (blockers > 9.5) { return 0.0; }
    let gap = (p.z - depth / blockers) * 60.0;                // world units
    let radius = clamp(gap * 0.16, 0.022, 0.9) / 44.0;
    var lit = 0.0;
    for (var i = 0; i < 18; i++) {
        let r = sqrt((f32(i) + 0.5) / 18.0) * radius;
        let a = f32(i) * 2.399963 + spin;
        let q = (uv + vec2f(cos(a), sin(a)) * r) * ${SHADOW}.0;
        lit += select(0.0, 1.0, textureLoad(shadowMap, vec2i(q), 0) >= p.z - 0.0002 - r * 0.02);
    }
    return lit / 18.0;
}

struct Surface { n: vec3f, albedo: vec3f, rough: f32, metal: f32, ao: f32, below: vec3f, emit: vec3f, brushed: vec3f }

// Split-sum specular, fitted (Karis)
fn specularScale(f0: vec3f, rough: f32, nv: f32) -> vec3f {
    let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
    let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    return f0 * (-1.04 * a + r.z) + (1.04 * a + r.w);
}

fn shade(s: Surface, v: vec3f, lit: f32) -> vec3f {
    let nv = clamp(dot(s.n, v), 0.02, 1.0);
    let f0 = mix(vec3f(0.04), s.albedo, s.metal);
    let key = mix(0.25, 1.0, lit);
    var seen = vec3f(0.0);
    if (dot(s.brushed, s.brushed) > 0.1) {
        // Fine grooves: normals fan out across them, which draws the light into a streak
        var total = 0.0;
        for (var i = -5; i <= 5; i++) {
            let k = f32(i) / 5.0;
            let w = exp(-k * k * 2.5);
            seen += studio(reflect(-v, normalize(s.n + s.brushed * k * 0.42)), s.rough, s.below, key) * w;
            total += w;
        }
        seen /= total;
    } else { seen = studio(reflect(-v, s.n), s.rough, s.below, key); }
    let around = mix(s.below, vec3f(0.29, 0.31, 0.325), 0.5 + 0.5 * s.n.y);
    let direct = KEY_COLOR * max(dot(s.n, u.light.xyz), 0.0) * lit;
    let hidden = clamp(s.ao + (nv + s.ao) * (nv + s.ao) - 1.0 + 0.35, 0.0, 1.0);
    return s.albedo * (1.0 - s.metal) * (around * s.ao + direct * mix(s.ao, 1.0, 0.6))
         + seen * specularScale(f0, s.rough, nv) * min(hidden, 0.25 + s.ao) + s.emit;
}

// ---- Materials

fn walnut(p: vec3f) -> vec4f {
    let q = vec2f(p.y * 1.3 + p.x * 0.8, p.z * 0.16);
    let bend = noise(q * vec2f(0.9, 1.1)) * 2.6 + noise(q * vec2f(2.6, 2.0)) * 0.6;
    let rings = 0.5 + 0.5 * sin((q.x * 2.2 + bend) * 6.2831853);
    let fibre = noise(vec2f((p.y + p.x) * 42.0, p.z * 1.6)) * 0.6 + noise(vec2f((p.y - p.x) * 90.0, p.z * 4.0)) * 0.4;
    let pores = smoothstep(0.70, 0.86, noise(vec2f((p.y + p.x) * 34.0, p.z * 2.4)));
    var c = mix(vec3f(0.115, 0.048, 0.022), vec3f(0.27, 0.128, 0.06), 0.25 + 0.55 * rings * rings + 0.2 * noise(q * 1.7));
    c *= 0.72 + 0.5 * fibre;
    return vec4f(c * (1.0 - 0.5 * pores), 0.34 + 0.2 * fibre);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
    let m = instances[in.id];
    let v = normalize(u.camera.xyz - in.world);
    let l = in.local;
    let dx = dpdx(l);
    let dy = dpdy(l);
    let texel = abs(dx) + abs(dy);
    let turn = fwidth(in.normal);
    var s: Surface;
    s.n = normalize(in.normal);
    s.albedo = m.color;
    s.rough = m.rough;
    s.ao = 1.0;
    let panelColor = vec3f(0.36, 0.35, 0.32);
    s.below = panelColor;

    switch i32(m.material) {
        case ${M.PANEL}: {
            s.below = vec3f(0.12, 0.13, 0.13);
            let p = vec2f(l.x, l.z - PANEL.y * 0.5);        // on the panel
            let art = textureSampleGrad(artTex, smp, vec2f(p.x / PANEL.x + 0.5, p.y / PANEL.y + 1.0),
                                        dx.xz / PANEL, dy.xz / PANEL);
            if (in.localNormal.y > 0.9) {
                // Powder coat: a fine orange peel, gone before it can alias
                let fade = clamp(1.0 - length(texel.xz) * 22.0, 0.0, 1.0);
                let g = vec2f(noise(p * 21.0) - 0.5, noise(p * 21.0 + 57.0) - 0.5) * 0.10 * fade;
                s.n = normalize(s.n + vec3f(g.x, 0.0, g.y));
                s.albedo = s.albedo * (1.0 - art.a) + art.rgb;
                s.rough = mix(s.rough, 0.34, art.a);
                var glow = 0.0;
                for (var i = 0u; i < KNOBS; i++) {
                    let k = instances[i];
                    let c = toPanel(k.at);
                    let d = length(p - c) / k.half.x;
                    if (d < 4.0) { s.ao *= 1.0 - 0.62 * exp(-max(d - 1.0, 0.0) * 2.6); }
                }
                for (var i = FIRST_PAD; i < FIRST_PAD + PADS; i++) {
                    let k = instances[i];
                    let q = abs(p - toPanel(k.at)) - k.half.xz + 0.12;
                    let d = length(max(q, vec2f(0.0))) - 0.12;
                    if (d < 2.5) {
                        s.ao *= 1.0 - 0.5 * exp(-max(d, 0.0) * 7.0);
                        glow += k.value * exp(-max(d, 0.0) * 4.2) * 0.55;
                    }
                }
                let e = abs(p - vec2f(${DISPLAY_AT.x}, ${DISPLAY_AT.z})) - vec2f(${DISPLAY_AT.w / 2}, ${DISPLAY_AT.d / 2});
                s.ao *= 1.0 - 0.4 * exp(-max(length(max(e, vec2f(0.0))), 0.0) * 9.0);
                s.emit = GLOW * glow * s.albedo;
            }
        }
        case ${M.KNOB}: {
            let r = length(l.xz);
            let aa = texel.x + 1e-4;
            // The pointer runs from the cap's rim down to the skirt
            let pointer = (1.0 - smoothstep(0.045 - aa * 0.5, 0.045 + aa, abs(l.x))) * select(0.0, 1.0, l.z < -0.02);
            let height = l.y * m.half.y;
            s.ao = mix(0.32, 1.0, smoothstep(0.0, 0.95, height));
            if (in.part > 1.5) {
                s.metal = 1.0;
                s.rough = 0.13;
                s.ao = 1.0;
                let ring = noise(vec2f(r * 260.0, 3.0)) * clamp(1.0 - max(texel.x, texel.z) * 110.0, 0.0, 1.0);
                s.albedo *= 0.93 + 0.1 * ring;
                if (r > 0.03 && r < 0.575) { s.brushed = rotate(vec3f(l.x, 0.0, l.z) / r, m.turn, m.pitch); }
                let mark = pointer * smoothstep(0.26 - aa, 0.26 + aa, r);
                s.albedo = mix(s.albedo, vec3f(0.02), mark);
                s.metal = 1.0 - mark;
                s.rough = mix(s.rough, 0.5, mark);
            } else {
                s.albedo = mix(vec3f(0.028, 0.029, 0.031), vec3f(0.85, 0.84, 0.80), pointer);
                s.rough = select(0.3, 0.42, in.part > 0.5);
            }
            s.emit = s.albedo * m.value * 0.12;
        }
        case ${M.WOOD}: {
            let w = walnut(l + vec3f(m.at.x * 3.1, 0.0, 0.0));
            s.albedo = w.rgb;
            s.rough = w.a;
            s.below = BACKDROP * 0.5;
            s.ao = mix(0.45, 1.0, smoothstep(0.0, 1.6, in.world.y));
        }
        case ${M.DISPLAY}: {
            s.albedo = vec3f(0.008);
            let uv = l.xz / vec2f(${DISPLAY_AT.w}, ${DISPLAY_AT.d}) + 0.5;
            let image = textureSampleLevel(displayTex, smp, uv, 0.0).rgb;
            if (in.localNormal.y > 0.9) { s.emit = image * image * 1.9 + vec3f(0.004, 0.006, 0.006); }
        }
        case ${M.PAD}: {
            // Lit from inside, brightest in the middle
            let c = length(l.xz) / ${PAD};
            s.albedo *= mix(vec3f(1.0), vec3f(0.9, 0.16, 0.04), min(m.value * 2.2, 1.0));
            s.emit = GLOW * m.value * (1.9 * exp(-c * c * 1.6) + 0.35);
            s.ao = mix(0.5, 1.0, smoothstep(-0.1, 0.14, l.y));
        }
        case ${M.SCREW}: {
            s.metal = 1.0;
            let q = abs(l.xz) * m.half.x;
            let hex = max(q.x * 0.866 + q.y * 0.5, q.y);
            let socket = 1.0 - smoothstep(0.085, 0.095, hex);
            s.albedo *= 1.0 - 0.93 * socket;
        }
        case ${M.KEY}: {
            s.below = vec3f(0.2);
            // Shade from the panel's edge at the back, and down between the keys
            s.ao = mix(0.3, 1.0, smoothstep(${KEY_BACK}, ${KEY_BACK + 1.1}, in.world.z)) * mix(0.25, 1.0, smoothstep(-m.half.y, m.half.y, l.y));
            if (m.value < 0.5 && in.localNormal.y > 0.9) { s.ao *= mix(0.72, 1.0, smoothstep(5.4, 6.2, in.world.z)); }
        }
        case ${M.TABLE}: {
            s.below = BACKDROP;
            let q = max(abs(in.world.xz - vec2f(0.0, -1.0)) - vec2f(17.2, 9.75), vec2f(0.0));
            s.ao = 1.0 - 0.72 * exp(-length(q) * 0.55);
        }
        default: { s.below = vec3f(0.12); s.ao = 0.7; }
    }

    // Edges of bevels turn faster than the pixels: widen the highlight there
    s.rough = clamp(sqrt(s.rough * s.rough + min(dot(turn, turn) * 0.25, 0.12)), 0.03, 1.0);

    let geometric = normalize(in.normal);
    var lit = 0.0;
    let reach = abs(in.world.xz - vec2f(0.0, -1.0));        // nothing casts a shadow further out
    if (max(reach.x - 23.0, reach.y - 16.0) > 0.0) { lit = 1.0; }
    else if (dot(geometric, u.light.xyz) > 0.0) { lit = shadow(in.world, geometric, in.pos.xy); }
    var color = shade(s, v, lit);
    if (i32(m.material) == ${M.TABLE}) {
        // The table curves up into the backdrop
        color = mix(color, BACKDROP * 1.25, smoothstep(16.0, 62.0, length(in.world.xz * vec2f(0.8, 1.0))));
    }
    // Compressed, so that MSAA can smooth the edges of highlights. The lens expands it again
    return vec4f(color / (1.0 + max(color.r, max(color.g, color.b))), 1.0);
}

fn toPanel(world: vec3f) -> vec2f {
    let d = world - vec3f(${HINGE.join(", ")});
    return vec2f(d.x, -d.y * ${ps} + d.z * ${pc});
}
`;

const screenCode = /* wgsl */`
struct Out { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Out(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var bloom: texture_2d<f32>;

@fragment fn copy(in: Out) -> @location(0) vec4f { return textureSampleLevel(source, smp, in.uv, 0.0); }

fn expand(c: vec3f) -> vec3f { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.05); }

// Thirteen taps down, nine taps back up
fn shrink(in: Out) -> vec4f {
    let t = 1.0 / vec2f(textureDimensions(source));
    var c = textureSampleLevel(source, smp, in.uv, 0.0) * 0.125;
    for (var i = 0; i < 4; i++) {
        let d = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0);
        c += textureSampleLevel(source, smp, in.uv + d * t, 0.0) * 0.125;
        c += textureSampleLevel(source, smp, in.uv + d * t * 2.0, 0.0) * 0.03125;
        c += textureSampleLevel(source, smp, in.uv + select(vec2f(d.x, 0.0), vec2f(0.0, d.x), i > 1) * t * 2.0, 0.0) * 0.0625;
    }
    return c;
}
@fragment fn first(in: Out) -> @location(0) vec4f { return vec4f(expand(shrink(in).rgb), 1.0); }
@fragment fn down(in: Out) -> @location(0) vec4f { return shrink(in); }
@fragment fn up(in: Out) -> @location(0) vec4f {
    let t = 1.0 / vec2f(textureDimensions(source));
    var c = vec4f(0.0);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
        c += textureSampleLevel(source, smp, in.uv + vec2f(f32(x), f32(y)) * t, 0.0) * f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
    } }
    return vec4f(c.rgb, 0.6);
}

// Khronos PBR Neutral: keeps the colours of the materials
fn tonemap(color: vec3f) -> vec3f {
    let x = min(color.r, min(color.g, color.b));
    let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
    let c = color - offset;
    let peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) { return c; }
    let d = 0.24;
    let p = 1.0 - d * d / (peak + d - 0.76);
    return mix(c * p / peak, vec3f(p), 1.0 - 1.0 / (0.15 * (peak - p) + 1.0));
}
@fragment fn lens(in: Out) -> @location(0) vec4f {
    var c = mix(expand(textureSampleLevel(source, smp, in.uv, 0.0).rgb), textureSampleLevel(bloom, smp, in.uv, 0.0).rgb, 0.055);
    let q = in.uv - 0.5;
    c *= 1.0 - dot(q, q) * 0.55;
    c = pow(clamp(tonemap(c * 1.02), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
    let grain = fract(52.9829189 * fract(dot(in.pos.xy, vec2f(0.06711056, 0.00583715)))) - 0.5;
    return vec4f(c + grain / 255.0, 1.0);
}`;

// ---------------------------------------------------------------- Main

async function main() {
    if (!navigator.gpu) throw new Error("Turnstone needs WebGPU: use `mgfx run`, not `mgfx render`");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const HDR = "rgba16float", DEPTH = "depth24plus", SAMPLES = 4, BLOOMS = 6;
    const USE = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const texture = (size, textureFormat, options) => device.createTexture({ size, format: textureFormat, usage: USE, ...options });
    const fill = (data, usage) => {
        const buffer = device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(buffer, 0, data);
        return buffer;
    };
    // Resources by binding number; an automatic layout has only the bindings a shader uses
    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });
    const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    const sharp = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", maxAnisotropy: 8 });

    // Pipelines
    const blend = (srcFactor, dstFactor) => { const part = { operation: "add", srcFactor, dstFactor }; return { color: part, alpha: part }; };
    const screenModule = device.createShaderModule({ code: screenCode });
    const screenPipeline = (entryPoint, target, blending) => device.createRenderPipeline({
        layout: "auto",
        vertex: { module: screenModule, entryPoint: "vs" },
        fragment: { module: screenModule, entryPoint, targets: [blending ? { format: target, blend: blending } : { format: target }] },
        primitive: { topology: "triangle-list" },
    });
    const copyPipeline = screenPipeline("copy", "rgba8unorm"), firstPipeline = screenPipeline("first", HDR), downPipeline = screenPipeline("down", HDR);
    const upPipeline = screenPipeline("up", HDR, blend("src-alpha", "one-minus-src-alpha")), lensPipeline = screenPipeline("lens", format);
    const linesModule = device.createShaderModule({ code: linesCode });
    const linesPipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: { module: linesModule, entryPoint: "vs" },
        fragment: { module: linesModule, entryPoint: "fs", targets: [{ format: "rgba8unorm", blend: blend("one", "one-minus-src-alpha") }] },
        primitive: { topology: "triangle-strip" },
    });
    const sceneModule = device.createShaderModule({ code: sceneCode });
    const vertexBuffers = [{ arrayStride: 28, attributes: [
        { format: "float32x3", offset: 0, shaderLocation: 0 },
        { format: "float32x3", offset: 12, shaderLocation: 1 },
        { format: "float32", offset: 24, shaderLocation: 2 },
    ] }];
    const scenePipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: { module: sceneModule, entryPoint: "vs", buffers: vertexBuffers },
        fragment: { module: sceneModule, entryPoint: "fs", targets: [{ format: HDR }] },
        primitive: { topology: "triangle-list" },
        depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: "less" },
        multisample: { count: SAMPLES },
    });
    const shadowPipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: { module: sceneModule, entryPoint: "shadowVS", buffers: vertexBuffers },
        primitive: { topology: "triangle-list" },
        depthStencil: { format: "depth32float", depthWriteEnabled: true, depthCompare: "less" },
    });

    function fullscreen(encoder, view, pipeline, bindings, loadOp = "clear") {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp, storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.draw(3);
        pass.end();
    }
    // Something that draws lines into a texture
    function plotter(view, origin, scale, size, capacity) {
        const lines = device.createBuffer({ size: capacity * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        const uniform = values => ({ buffer: fill(new Float32Array(values), GPUBufferUsage.UNIFORM) });
        const bindings = group(linesPipeline, { 0: { buffer: lines }, 1: uniform([...origin, scale, 0]), 2: uniform([...size, 0, 0]) });
        return (encoder, data) => {
            const count = Math.min(capacity, data.length / 8);
            if (count) device.queue.writeBuffer(lines, 0, new Float32Array(data.slice(0, count * 8)));
            const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
            pass.setPipeline(linesPipeline);
            pass.setBindGroup(0, bindings);
            pass.draw(4, count);
            pass.end();
        };
    }

    // The panel's print, with mipmaps
    const mips = Math.floor(Math.log2(ART[0])) + 1;
    const art = texture(ART, "rgba8unorm", { mipLevelCount: mips });
    const level = i => art.createView({ baseMipLevel: i, mipLevelCount: 1 });
    {
        const encoder = device.createCommandEncoder(), data = panelArt();
        plotter(level(0), [-PANEL_W / 2, -PANEL_D], ART[0] / PANEL_W, ART, data.length / 8)(encoder, data);
        for (let i = 1; i < mips; i++) fullscreen(encoder, level(i), copyPipeline, group(copyPipeline, { 0: level(i - 1), 1: linear }));
        device.queue.submit([encoder.finish()]);
    }
    const display = texture(DISPLAY, "rgba8unorm").createView();
    const plotDisplay = plotter(display, [0, 0], 1, DISPLAY, 2048);

    const mesh = ({ vertices, indices }) => ({
        vertices: fill(new Float32Array(vertices), GPUBufferUsage.VERTEX),
        indices: fill(new Uint32Array(indices), GPUBufferUsage.INDEX), count: indices.length,
    });
    const total = buildInstances().length, instanceData = new Float32Array(total * 16);
    const boxes = knobs.length + SCREWS;
    const meshes = [
        { ...mesh(knobMesh), first: 0, instances: knobs.length },
        { ...mesh(screwMesh), first: knobs.length, instances: SCREWS },
        { ...mesh(boxMesh()), first: boxes, instances: total - boxes },
    ];
    const instanceBuffer = { buffer: fill(instanceData, GPUBufferUsage.STORAGE) };
    const uniformData = new Float32Array(40), uniforms = { buffer: fill(uniformData, GPUBufferUsage.UNIFORM) };
    const shadowMap = texture([SHADOW, SHADOW], "depth32float").createView();
    const shadowBindings = group(shadowPipeline, { 0: uniforms, 1: instanceBuffer });
    const sceneBindings = group(scenePipeline, { 0: uniforms, 1: instanceBuffer, 2: shadowMap, 3: art.createView(), 4: display, 5: sharp });

    const lightRight = normalize(cross(KEY_LIGHT.map(x => -x), [0, 1, 0]));
    const lightView = viewMatrix({
        position: KEY_LIGHT.map((x, i) => x * 30 + [0, 0, -0.5][i]), forward: KEY_LIGHT.map(x => -x),
        right: lightRight, up: cross(lightRight, KEY_LIGHT.map(x => -x)),
    }, orthographic(22, 60));

    let targets = null;
    function resize(width, height) {
        if (targets?.width === width && targets.height === height) return;
        targets?.textures.forEach(t => t.destroy());
        const only = { sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT };
        const color = texture([width, height], HDR, only), depth = texture([width, height], DEPTH, only), resolved = texture([width, height], HDR);
        const blooms = Array.from({ length: BLOOMS }, (_, i) => texture([Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))], HDR));
        const views = [resolved, ...blooms].map(t => t.createView());
        targets = {
            width, height, textures: [color, depth, resolved, ...blooms], color: color.createView(), depth: depth.createView(), views,
            down: views.slice(0, -1).map((v, i) => group(i ? downPipeline : firstPipeline, { 0: v, 1: linear })),
            up: views.map(v => group(upPipeline, { 0: v, 1: linear })),
            lens: group(lensPipeline, { 0: views[0], 1: linear, 2: views[1] }),
        };
    }

    function drawMeshes(pass, pipeline, bindings) {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        for (const m of meshes) {
            pass.setVertexBuffer(0, m.vertices);
            pass.setIndexBuffer(m.indices, "uint32");
            pass.drawIndexed(m.count, m.instances, 0, 0, m.first);
        }
    }

    for (const k of knobs) k.shown = mix(-TURN, TURN, k.param.value);
    let last;
    function frame(ms) {
        const dt = last === undefined ? 1 / 60 : clamp((ms - last) / 1000, 0, 0.05);
        last = ms;
        animate(dt);
        sendSettings();
        updateCamera(dt);

        const surface = context.getCurrentTexture();
        resize(surface.width || canvas.width, surface.height || canvas.height);
        uniformData.set([...viewMatrix(basis, perspective(canvas.width / canvas.height, 2, 600)), ...lightView, ...basis.position, clock, ...KEY_LIGHT, 0]);
        device.queue.writeBuffer(uniforms.buffer, 0, uniformData);
        buildInstances().forEach((values, i) => instanceData.set(values, i * 16));
        device.queue.writeBuffer(instanceBuffer.buffer, 0, instanceData);

        const encoder = device.createCommandEncoder();
        plotDisplay(encoder, displayArt());

        const shadowPass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: {
            view: shadowMap, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store",
        } });
        drawMeshes(shadowPass, shadowPipeline, shadowBindings);
        shadowPass.end();

        const pass = encoder.beginRenderPass({
            colorAttachments: [{
                view: targets.color, resolveTarget: targets.views[0], loadOp: "clear", storeOp: "discard",
                clearValue: { r: 0.3375, g: 0.41875, b: 0.4, a: 1 },
            }],
            depthStencilAttachment: { view: targets.depth, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "discard" },
        });
        drawMeshes(pass, scenePipeline, sceneBindings);
        pass.end();

        for (let i = 0; i < BLOOMS; i++) fullscreen(encoder, targets.views[i + 1], i ? downPipeline : firstPipeline, targets.down[i]);
        for (let i = BLOOMS; i > 1; i--) fullscreen(encoder, targets.views[i - 1], upPipeline, targets.up[i], "load");
        fullscreen(encoder, surface.createView(), lensPipeline, targets.lens);
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

setOverlayRender(() => {
    overlayCtx.font = "12px sans-serif";
    overlayCtx.textAlign = "center";
    overlayCtx.textBaseline = "alphabetic";
    overlayCtx.fillStyle = "rgba(255,255,255,0.62)";
    overlayCtx.fillText("Drag knobs to turn, Shift for fine, double-click to reset    A-; play    Z/X octave    Space sequence    Drag table to orbit, scroll to zoom, R to reset",
                        overlay.width / 2, overlay.height - 16);
});

window.title = "Turnstone";
window.width = 1440;
window.height = 900;
startAudio().catch(e => console.warn("No sound: " + e.message));
main().catch(e => console.error(e.message));
