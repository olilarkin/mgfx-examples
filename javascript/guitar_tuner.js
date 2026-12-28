// Strobe tuner for guitar
// mgfx run javascript/guitar_tuner.js
//
// Play a string. The nearest one is picked out, and the stripes drift with its
// tuning error: right when sharp, left when flat, still when it is in tune.
// The bar at the lower right is a VU meter for the input level.
//
// 1-6 or click a string to hold it, A to go back to automatic.
// T tuning, Up/Down reference pitch, I next input, - and = meter gain,
// D plays a silent demonstration that needs no microphone.
//
// The five bands are a real stroboscope. Each shows the phase of one harmonic of
// the incoming sound against a reference oscillator at the target pitch, so they
// resolve far smaller errors than the number does.

const demoOnStart = mgfx.param("demo", { default: 0, min: 0, max: 1 });
mgfx.params.visible = false;
window.title = "Strobe tuner";
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 1280;
    window.height = 800;
}

const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- Tunings

const NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const TUNINGS = [ // MIDI notes, string 6 to string 1
    ["Standard", [40, 45, 50, 55, 59, 64]],
    ["Drop D", [38, 45, 50, 55, 59, 64]],
    ["Half step down", [39, 44, 49, 54, 58, 63]],
    ["DADGAD", [38, 45, 50, 55, 57, 62]],
    ["Open G", [38, 43, 50, 55, 59, 62]],
    ["Open D", [38, 45, 50, 54, 57, 62]],
];
let tuning = 0, reference = 440;
// Strings are indexed from the top of the window: 0 is the thin first string.
const midiOf = i => TUNINGS[tuning][1][5 - i];
const hzOf = i => reference * 2 ** ((midiOf(i) - 69) / 12);
const noteOf = i => NAMES[midiOf(i) % 12];
const octaveOf = i => Math.floor(midiOf(i) / 12) - 1;
const centsBetween = (a, b) => 1200 * Math.log2(a / b);

// ---------------------------------------------------------------- Pitch
// Audio arrives in blocks of 1024 samples at 48 kHz. It is low-passed and
// decimated to 12 kHz, which leaves the first few harmonics of every string.

const RATE = 48000, BLOCK = 1024, DECIMATE = 4;
const LOW_RATE = RATE / DECIMATE, HOP = BLOCK / DECIMATE, HOP_TIME = BLOCK / RATE;

const TAPS = 32;
const lowpass = Float32Array.from({ length: TAPS }, (_, i) => {
    const x = i - (TAPS - 1) / 2, fc = 2 * 2400 / RATE;
    return fc * Math.sin(Math.PI * fc * x) / (Math.PI * fc * x) * (0.5 - 0.5 * Math.cos(TAU * (i + 0.5) / TAPS));
});
const wide = new Float32Array(BLOCK + TAPS);   // the previous block's tail, then this block
const recent = new Float32Array(1024);         // the last 85 ms at 12 kHz

function decimate(block) {
    wide.copyWithin(0, BLOCK);
    wide.set(block, TAPS);
    recent.copyWithin(0, HOP);
    let out = recent.length - HOP;
    for (let i = DECIMATE; i <= BLOCK; i += DECIMATE) {
        let sum = 0;
        for (let k = 0; k < TAPS; k++) sum += lowpass[k] * wide[i + k];
        recent[out++] = sum;
    }
}

// YIN: the shortest lag at which the signal repeats itself. This finds the right
// octave even when a small microphone loses most of the fundamental. The search
// skips every other lag. The period is then measured over as many cycles as fit.
const MIN_LAG = 24, MAX_LAG = 232;             // 500 Hz down to 52 Hz
const SPAN = recent.length - MAX_LAG - 1;
function mismatch(lag, stride) {
    let sum = 0;
    for (let i = 0; i < SPAN; i += stride) {
        const d = recent[i] - recent[i + lag];
        sum += d * d;
    }
    return sum;
}
function dip(around, reach) {                  // the minimum near a lag, between samples
    const from = Math.max(2, Math.round(around) - reach), costs = [];
    for (let i = 0; i <= 2 * reach; i++) costs.push(from + i < MAX_LAG ? mismatch(from + i, 1) : Infinity);
    let best = 1;
    for (let i = 1; i < costs.length - 1; i++) if (costs[i] < costs[best]) best = i;
    const a = costs[best - 1], b = costs[best], c = costs[best + 1], bend = a - 2 * b + c;
    return from + best + (bend > 0 && bend < Infinity ? clamp(0.5 * (a - c) / bend, -0.5, 0.5) : 0);
}
function detectPitch() {
    let total = 0, found = 0, lowest = 0.16;
    for (let lag = 2; lag < MAX_LAG; lag += 2) {
        const cost = mismatch(lag, 4);
        total += cost;
        const relative = total > 0 ? cost * lag / (2 * total) : 1;
        if (lag >= MIN_LAG && relative < lowest) { lowest = relative; found = lag; }
        else if (found) break;                 // past the bottom of the first dip
    }
    if (!found) return 0;
    let period = dip(found, 3);
    const cycles = Math.floor((MAX_LAG - 5) / period);
    if (cycles > 1) period = dip(period * cycles, 3) / cycles;
    return LOW_RATE / period;
}

// The strobe multiplies the sound by a reference oscillator at each harmonic of
// the target. What is left is that harmonic's level and its phase, which turns
// at exactly the tuning error.
const HARMONICS = 5;
const strobe = {
    hz: 0, sample: 0, filled: 0,
    waves: Array.from({ length: HARMONICS * 2 }, () => new Float32Array(recent.length)),
    now: new Float64Array(HARMONICS * 2), before: new Float64Array(HARMONICS * 2),
    level: new Float32Array(HARMONICS), phase: new Float32Array(HARMONICS),
};

function resetStrobe(hz) {
    strobe.hz = hz;
    strobe.filled = 0;
    const n = recent.length;
    for (let h = 0; h < HARMONICS; h++) {
        const step = TAU * hz * (h + 1) / LOW_RATE, c = strobe.waves[2 * h], s = strobe.waves[2 * h + 1];
        for (let i = 0; i < n; i++) {
            const w = (1 - Math.cos(TAU * (i + 0.5) / n)) / n;
            c[i] = w * Math.cos(step * i);
            s[i] = -w * Math.sin(step * i);
        }
    }
}

function runStrobe() {
    strobe.before.set(strobe.now);
    for (let h = 0; h < HARMONICS; h++) {
        const c = strobe.waves[2 * h], s = strobe.waves[2 * h + 1];
        let re = 0, im = 0;
        for (let i = 0; i < c.length; i++) {
            const x = recent[i];
            re += x * c[i];
            im += x * s[i];
        }
        // The tables start at phase zero. Carry on from where the oscillator is.
        const at = -TAU * ((strobe.hz * (h + 1) * strobe.sample / LOW_RATE) % 1);
        const co = Math.cos(at), si = Math.sin(at);
        strobe.now[2 * h] = re * co - im * si;
        strobe.now[2 * h + 1] = re * si + im * co;
        strobe.level[h] = Math.hypot(re, im);
        strobe.phase[h] = Math.atan2(strobe.now[2 * h + 1], strobe.now[2 * h]);
    }
    strobe.sample += HOP;
    strobe.filled++;
}

// How far the first two harmonics turned since the last block gives the error in
// Hz. Higher ones run sharp on a real string because steel is stiff.
function strobeError(roughError) {
    if (strobe.filled < 2) return null;
    let sum = 0, weight = 0;
    for (let h = 0; h < 2; h++) {
        const n = h + 1, expected = n * roughError;
        if (Math.abs(expected) > 16) continue;
        const [r1, i1, r0, i0] = [strobe.now[2*h], strobe.now[2*h+1], strobe.before[2*h], strobe.before[2*h+1]];
        const turn = Math.atan2(i1 * r0 - r1 * i0, r1 * r0 + i1 * i0) / (TAU * HOP_TIME);
        const hz = turn + Math.round((expected - turn) * HOP_TIME) / HOP_TIME;
        const w = strobe.level[h] ** 2;
        sum += w * hz / n;
        weight += w;
    }
    return weight > 0 ? sum / weight : null;
}

// ---------------------------------------------------------------- Listening

const IN_TUNE = 3;                             // cents
const state = {
    active: -1, held: -1, candidate: -1, votes: 0,
    hz: 0, cents: 0, heardAt: -10, heard: false, steady: 0, blocks: 0,
    tuned: [false, false, false, false, false, false],
};
const readings = [];
let clock = 0, lockedAt = -10;

function choose(i) {
    if (state.active === i) return;
    state.active = i;
    state.heard = false;
    state.steady = 0;
    readings.length = 0;
    resetStrobe(hzOf(i));
}

function nearestString(hz) {
    let best = -1, distance = 420;             // ignore anything further away than this
    for (let i = 0; i < 6; i++) {
        const d = Math.abs(centsBetween(hz, hzOf(i)));
        if (d < distance) { distance = d; best = i; }
    }
    return best;
}

let lastLevel = 0;
function hear(block) {
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += Math.abs(block[i]);
    let peak = 0;
    for (let i = 0; i < BLOCK; i += 2) peak = Math.max(peak, Math.abs(block[i]));
    vu.input = sum / BLOCK * 1.11;             // a VU meter reads the average, scaled for a sine
    vu.peak = Math.max(vu.peak, peak);
    decimate(block);
    if (state.active >= 0) runStrobe();
    if (++state.blocks % 2) return;

    let energy = 0;
    for (let i = 0; i < recent.length; i += 2) energy += recent[i] * recent[i];
    const level = Math.sqrt(energy * 2 / recent.length);
    lastLevel = level;
    const hz = level > 0.0007 ? detectPitch() : 0;
    if (!hz) { state.votes = 0; state.steady = 0; return; }

    // Two readings in a row have to agree before the tuner changes string.
    const heard = state.held >= 0 ? state.held : nearestString(hz);
    if (heard < 0) return;
    if (heard !== state.active) {
        state.votes = heard === state.candidate ? state.votes + 1 : 1;
        state.candidate = heard;
        if (state.votes < 2) return;
        choose(heard);
    }
    state.votes = 0;
    const target = hzOf(state.active);
    if (strobe.hz !== target) resetStrobe(target);
    const rough = hz - target, fine = strobeError(rough);
    const agreed = fine !== null && Math.abs(centsBetween(target + fine, hz)) < 12;
    readings.push(agreed ? target + fine : hz);
    if (readings.length > 5) readings.shift();
    const median = [...readings].sort((a, b) => a - b)[readings.length >> 1];

    const fresh = readings.length === 1 || clock - state.heardAt > 0.4;
    const jump = Math.abs(centsBetween(median, state.hz || median));
    state.hz = fresh ? median : state.hz + (median - state.hz) * clamp(0.3 + jump * 0.05);
    state.cents = centsBetween(state.hz, target);
    state.heardAt = clock;
    state.heard = true;
    const good = Math.abs(state.cents) <= IN_TUNE;
    state.steady = good ? state.steady + 2 * HOP_TIME : 0;
    if (state.steady > 0.4 && !state.tuned[state.active]) {
        state.tuned[state.active] = true;
        lockedAt = clock;
    }
    if (Math.abs(state.cents) > 2 * IN_TUNE) state.tuned[state.active] = false;
}

// ---------------------------------------------------------------- Input
// The audio worklet only gathers samples. Doing so there keeps every block
// contiguous, which the strobe's phase depends on.

const workletSource = `
class Listener extends AudioWorkletProcessor {
    constructor() {
        super();
        this.block = new Float32Array(${BLOCK});
        this.count = 0;
    }
    process(inputs) {
        const input = inputs[0];
        if (!input || !input.length) return true;
        for (let i = 0; i < input[0].length; i++) {
            let sum = 0;
            for (let c = 0; c < input.length; c++) sum += input[c][i];
            this.block[this.count++] = sum;
            if (this.count === ${BLOCK}) {
                this.port.postMessage({ pcm: this.block.slice().buffer });
                this.count = 0;
            }
        }
        return true;
    }
}
registerProcessor("listener", Listener);
`;

let input = null, devices = [], device = -1, status = "", demo = null;

function closeInput() {
    const old = input;
    input = null;
    old?.stream?.getTracks().forEach(track => track.stop());
    old?.context?.close().catch(() => {});
}

async function openInput() {
    closeInput();
    const mine = input = {};
    status = "Opening the input";
    try {
        if (!navigator.mediaDevices || typeof AudioContext === "undefined") throw Error("no audio input in this build");
        const id = devices[device]?.deviceId;
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: id === undefined ? true : { deviceId: { exact: id } },
        });
        if (input !== mine) { stream.getTracks().forEach(track => track.stop()); return; }
        mine.stream = stream;
        const audio = mine.context = new AudioContext();
        const url = URL.createObjectURL(new Blob([workletSource], { type: "application/javascript" }));
        await audio.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        if (input !== mine) return;
        const listener = new AudioWorkletNode(audio, "listener", { outputChannelCount: [1] });
        listener.port.onmessage = ({ data }) => {
            if (input === mine) hear(new Float32Array(data.pcm));
        };
        // The processor leaves its output silent. It is connected so that it runs.
        audio.createMediaStreamSource(stream).connect(listener).connect(audio.destination);
        await audio.resume();
        if (input !== mine) return;
        devices = await navigator.mediaDevices.enumerateDevices();
        status = devices[device]?.label || "Default input";
    } catch (error) {
        if (input !== mine) return;
        console.warn("Audio input unavailable: " + error);
        closeInput();
        status = "No audio input. Press D for a demonstration";
    }
}

// A silent player who tunes each string in turn, through the same analysis.
const DEMO_ERRORS = [31, -26, 18, -34, 22, -41];
function startDemo() {
    closeInput();
    status = "Demonstration";
    state.held = -1;
    state.tuned.fill(false);
    demo = { time: 0, sample: 0, phase: 0 };
}
function stopDemo() {
    demo = null;
    openInput();
}
const demoBlock = new Float32Array(BLOCK);
function runDemo(dt) {
    demo.time += dt;
    const LENGTH = 5.4;
    while (demo.sample / RATE < demo.time) {
        const t = demo.sample / RATE, turn = Math.floor(t / LENGTH), s = t - turn * LENGTH;
        const i = 5 - turn % 6;
        if (turn && turn % 6 === 0 && s < HOP_TIME) state.tuned.fill(false);
        const slack = 1 - clamp((s - 1.1) / 2.2);
        const hz = hzOf(i) * 2 ** (DEMO_ERRORS[i] * slack * slack * (3 - 2 * slack) / 1200);
        const attack = Math.min(1, s * 60), end = clamp((LENGTH - 0.12 - s) * 12);
        for (let k = 0; k < BLOCK; k++) {
            demo.phase += hz / RATE;
            let x = 0;
            for (let h = 1; h <= HARMONICS; h++) x += Math.sin(TAU * h * demo.phase) * demoLevel(h, s);
            demoBlock[k] = 0.16 * attack * end * x + 0.0004 * (Math.random() - 0.5);
        }
        demo.phase %= 1;
        demo.sample += BLOCK;
        hear(demoBlock);
    }
}
const demoLevel = (h, s) => [0, 0.8, 1, 0.55, 0.34, 0.22][h] * Math.exp(-s * (0.22 + 0.13 * h));

// ---------------------------------------------------------------- Display
// A sheet of 1280 by 800, scaled to fit the window. The strobe is a panel of
// LEDs, 8 units apart, that carries on to the edges of a wider window.

const W = 1280, H = 800, PITCH = 8;
const BAND = 10, FIRST_ROW = 13;               // rows of LEDs in a band, and above the first
const ROWS = HARMONICS * (BAND + 1) - 1;
const MIDDLE = { left: 60, right: 100 };       // columns kept clear for the note

// Five by seven characters, one number per row, the highest bit on the left.
const GLYPHS = {
    "A": [14, 17, 17, 31, 17, 17, 17], "B": [30, 17, 17, 30, 17, 17, 30], "C": [14, 17, 16, 16, 16, 17, 14],
    "D": [30, 17, 17, 17, 17, 17, 30], "E": [31, 16, 16, 30, 16, 16, 31], "F": [31, 16, 16, 30, 16, 16, 16],
    "G": [14, 17, 16, 23, 17, 17, 14], "♯": [10, 10, 31, 10, 31, 10, 10], "♭": [16, 16, 22, 25, 17, 18, 28],
    "0": [14, 17, 17, 17, 17, 17, 14], "1": [4, 12, 4, 4, 4, 4, 14], "2": [14, 17, 1, 6, 8, 16, 31],
    "3": [30, 1, 1, 14, 1, 1, 30], "4": [2, 6, 10, 18, 31, 2, 2], "5": [31, 16, 30, 1, 1, 17, 14],
    "6": [14, 16, 16, 30, 17, 17, 14], "7": [31, 1, 2, 4, 8, 8, 8], "8": [14, 17, 17, 14, 17, 17, 14],
    "9": [14, 17, 17, 15, 1, 1, 14], "+": [0, 4, 4, 31, 4, 4, 0], "−": [0, 0, 0, 31, 0, 0, 0],
    "-": [0, 0, 0, 14, 0, 0, 0], " ": [0, 0, 0, 0, 0, 0, 0],
};

const panel = new RuntimeShader(`
uniform float3 view;        // scale, left, top
uniform float4 turns;       // how far bands 1 to 4 have moved, in stripes
uniform float4 trails;      // the afterglow behind each stripe, signed by direction
uniform float4 light;
uniform float3 last;        // the same three for band 5
uniform float3 cool;        // colour of the lowest band
uniform float3 hot;         // colour of the highest band
uniform float4 letterA;     // the note, rows 1 to 4, then 5 to 7
uniform float3 letterB;
uniform float4 signA;       // its sharp or flat
uniform float3 signB;
uniform float3 note;        // column of the letter, column of the sign, brightness
uniform float lock;         // seconds since a string came into tune

float glyph(float2 at, float4 a, float3 b) {
    if (at.x < 0.0 || at.y < 0.0 || at.x >= 5.0 || at.y >= 7.0) return 0.0;
    float y = floor(at.y);
    float row = y < 3.5 ? (y < 1.5 ? (y < 0.5 ? a.x : a.y) : (y < 2.5 ? a.z : a.w))
                        : (y < 4.5 ? b.x : (y < 5.5 ? b.y : b.z));
    return mod(floor(row / exp2(4.0 - floor(at.x)) + 0.001), 2.0);
}

// Brightness of the strobe at a column. A stripe that moves leaves a trail, and
// fast ones run together, as they do on a phosphor or on the eye.
float stripes(float column, float n, float turn, float trail) {
    float u = fract(column * n / 160.0 - turn);
    float edge = n / 160.0;
    float core = clamp((0.25 - abs(u - 0.25)) / edge + 0.5, 0.0, 1.0);
    core = max(core, clamp((u - 1.0) / edge + 0.5, 0.0, 1.0));
    float behind = trail > 0.0 ? 1.0 - u : u - 0.5;
    float tail = u > 0.5 ? exp(-behind / (abs(trail) + 0.004)) : 0.0;
    return max(core, tail * 0.8) / (1.0 + 0.7 * abs(trail));
}

float3 cell(float2 c) {
    float row = c.y - ${FIRST_ROW}.0;
    float middle = step(${MIDDLE.left}.0, c.x) * step(c.x, ${MIDDLE.right - 1}.0);
    if (middle > 0.5) {
        float2 p = float2(c.x, row - 9.0);
        float on = glyph(float2((p.x - note.x) / 4.0, p.y / 4.0), letterA, letterB)
                 + glyph(float2((p.x - note.y) / 2.0, p.y / 2.0), signA, signB);
        return mix(cool, hot, 0.35 + 0.012 * p.y) * min(on, 1.0) * note.z * 1.25;
    }
    if (row < 0.0 || row >= ${ROWS}.0) return float3(0);
    float band = floor(row / ${BAND + 1}.0);
    if (row - band * ${BAND + 1}.0 > ${BAND - 1}.5) return float3(0);
    // The fundamental is at the bottom, with the widest stripes.
    float h = ${HARMONICS - 1}.0 - band;
    float turn = h < 1.5 ? (h < 0.5 ? turns.x : turns.y) : (h < 2.5 ? turns.z : (h < 3.5 ? turns.w : last.x));
    float trail = h < 1.5 ? (h < 0.5 ? trails.x : trails.y) : (h < 2.5 ? trails.z : (h < 3.5 ? trails.w : last.y));
    float level = h < 1.5 ? (h < 0.5 ? light.x : light.y) : (h < 2.5 ? light.z : (h < 3.5 ? light.w : last.z));
    float v = stripes(c.x + 0.5 - 80.0, 4.0 * (h + 1.0), turn, trail);
    float3 tint = mix(cool, hot, h / ${HARMONICS - 1}.0);
    // A wave runs out from the note when a string comes into tune.
    float away = abs(c.x - 79.5) - 20.0 - lock * 150.0;
    float wave = exp(-away * away * 0.012) * exp(-lock * 1.3);
    return tint * (v * level + wave * 0.9);
}

half4 main(float2 at) {
    float2 p = (at - view.yz) / view.x / ${PITCH}.0;
    float px = 0.75 / (view.x * ${PITCH}.0);
    float2 c = floor(p), f = p - c - 0.5;
    float row = c.y - ${FIRST_ROW}.0;
    float3 color = float3(0.0010, 0.0012, 0.0015);
    if (row > -2.0 && row < ${ROWS + 1}.0) {
        float d = length(max(abs(f) - 0.22, 0.0)) - 0.15;
        float led = 1.0 - smoothstep(-px, px, d);
        float inside = step(0.0, row) * step(row, ${ROWS - 1}.5);
        float3 here = cell(c);
        color += led * inside * float3(0.0048, 0.0054, 0.0064);
        color += here * led * (1.0 + 0.5 * exp(-dot(f, f) * 14.0));
        // Light spreading over the glass from the LEDs around this one.
        float3 spread = here;
        spread += cell(c + float2(1, 0)) * (0.5 + f.x) + cell(c - float2(1, 0)) * (0.5 - f.x);
        spread += cell(c + float2(0, 1)) * (0.5 + f.y) + cell(c - float2(0, 1)) * (0.5 - f.y);
        color += spread * 0.045;
    }
    // Bright LEDs burn towards white.
    float peak = max(color.r, max(color.g, color.b));
    color += max(peak - 0.80, 0.0) * 0.16;
    color = pow(clamp(color, 0.0, 1.0), float3(1.0 / 2.2));
    return half4(half3(color), 1);
}
`);

// Red out of tune, green in tune. Movement and the scale show the direction.
const OUT = [[1.00, 0.030, 0.012], [1.00, 0.30, 0.020]], IN = [[0.02, 0.80, 0.22], [0.16, 1.00, 0.72]];
const show = {                                 // eased copies of what the analysis reports
    cents: 0, bright: 0, green: 0,
    phase: new Float64Array(HARMONICS), light: new Float32Array(HARMONICS), trail: new Float32Array(HARMONICS),
};
const colour = k => OUT[k].map((v, i) => v + (IN[k][i] - v) * show.green);
const css = (c, a = 1) => `rgba(${c.map(v => Math.round(255 * clamp(v) ** (1 / 2.2))).join(",")},${a})`;
const TEXT = "#c9d1d6", FAINT = "#76818a", UNLIT = "#1a1f24", GREEN = css([0.05, 0.86, 0.32]), RED = "#ff3a20";

function animate(dt) {
    const ease = rate => 1 - Math.exp(-rate * dt);
    const hearing = state.heard && clock - state.heardAt < 0.25;
    const recently = state.heard && clock - state.heardAt < 2.5;
    const good = recently && Math.abs(state.cents) <= IN_TUNE;
    show.cents += (clamp(state.cents, -50, 50) - show.cents) * ease(14);
    show.bright += ((hearing ? 1 : recently ? 0.5 : 0) - show.bright) * ease(hearing ? 14 : 2.5);
    show.green += ((good ? 1 : 0) - show.green) * ease(12);

    let loudest = 1e-6;
    for (const v of strobe.level) loudest = Math.max(loudest, v);
    const error = hearing ? state.hz - hzOf(state.active) : 0;
    for (let h = 0; h < HARMONICS; h++) {
        // Move at the measured speed between blocks, and settle on the measured phase.
        const speed = (h + 1) * error;         // stripes per second
        show.phase[h] += TAU * speed * dt;
        if (hearing && Math.abs(speed) < 10) {
            const off = strobe.phase[h] - show.phase[h];
            show.phase[h] += (off - TAU * Math.round(off / TAU)) * ease(9);
        }
        show.trail[h] += (clamp(speed * 0.05, -3, 3) - show.trail[h]) * ease(10);
        const level = hearing ? 0.25 + 0.75 * Math.sqrt(strobe.level[h] / loudest) : 0.05 + 0.2 * show.bright;
        show.light[h] += (level - show.light[h]) * ease(hearing ? 14 : 3);
    }
    vu.step(dt);
}

function drawPanel(scale, left, top) {
    const { light, trail, phase } = show, four = [0, 1, 2, 3];
    const turn = h => phase[h] / TAU % 1;
    const [letter, sign = " "] = state.active < 0 ? "-" : noteOf(state.active);
    const a = GLYPHS[letter], b = GLYPHS[sign];
    panel.setUniform("view", scale, left, top);
    panel.setUniform("turns", ...four.map(turn));
    panel.setUniform("trails", trail[0], trail[1], trail[2], trail[3]);
    panel.setUniform("light", light[0], light[1], light[2], light[3]);
    panel.setUniform("last", turn(4), trail[4], light[4]);
    panel.setUniform("cool", ...colour(0));
    panel.setUniform("hot", ...colour(1));
    panel.setUniform("letterA", ...a.slice(0, 4));
    panel.setUniform("letterB", ...a.slice(4));
    panel.setUniform("signA", ...b.slice(0, 4));
    panel.setUniform("signB", ...b.slice(4));
    panel.setUniform("note", sign === " " ? 70 : 64, 87, 0.16 + 0.84 * show.bright);
    panel.setUniform("lock", Math.min(clock - lockedAt, 20));
    ctx.fillRectWithShader(panel, 0, 0, canvas.width, canvas.height);
}

// ---------------------------------------------------------------- VU meter

const vu = {
    input: 0, peak: 0, position: 0, velocity: 0, lamp: 0, hold: 0, held: 0,
    gain: 18,                                  // dB, so that 0 VU is -18 dBFS
    // A damped spring that covers 99% of a step in 300 ms and overshoots slightly.
    step(dt) {
        const goal = Math.min(1.12, this.input * 10 ** (this.gain / 20) * vuPosition(0));
        const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
        for (let i = 0; i < n; i++) {
            this.velocity += (182 * (goal - this.position) - 21.9 * this.velocity) * h;
            this.position += this.velocity * h;
        }
        if (this.position < 0) { this.position = 0; this.velocity = 0; }
        this.held += dt;
        if (this.position >= this.hold) { this.hold = this.position; this.held = 0; }
        else if (this.held > 1) this.hold = Math.max(this.position, this.hold - dt * 0.6);
        if (this.peak > 0.9) this.lamp = 1;
        this.peak = 0;
        this.lamp *= Math.exp(-dt * 3);
        if (!demo && !input?.stream) this.input = 0;
    },
};
const vuPosition = db => 10 ** ((db - 3) / 20);

// ---------------------------------------------------------------- Lettering

function text(string, x, y, size, color, align = "left") {
    ctx.font = `${size}px Menlo`;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = color;
    ctx.fillText(string, x, y);
}
// Characters from the same LED font as the note. size is the pitch of the dots.
function dots(string, x, y, size, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const char of string) {
        GLYPHS[char].forEach((bits, row) => {
            for (let k = 0; k < 5; k++) if (bits >> (4 - k) & 1) ctx.rect(x + k * size, y + row * size, size * 0.8, size * 0.8);
        });
        x += 6 * size;
    }
    ctx.fill();
}
const dotsWidth = (string, size) => (6 * [...string].length - 1.2) * size;
function bars(color, list) {                   // [x, y, width, height] rectangles in one colour
    if (!list.length) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y, w, h] of list) ctx.rect(x, y, w, h);
    ctx.fill();
}

const SCALE = { y: 576, step: 12 };
function drawScale() {
    const { y, step } = SCALE, at = c => W / 2 + c * step - 4;
    const unlit = [], zone = [], lit = [];
    const now = Math.round(show.cents);
    for (let c = -50; c <= 50; c++) {
        const tall = c % 10 === 0, bar = [at(c), y - (tall ? 5 : 0), 8, tall ? 24 : 14];
        const on = show.bright > 0.05 && (now >= 0 ? c >= 0 && c <= now : c <= 0 && c >= now);
        (on ? lit : Math.abs(c) <= IN_TUNE ? zone : unlit).push(bar);
    }
    bars(UNLIT, unlit);
    bars("#0f3a22", zone);
    ctx.globalAlpha = 0.3 + 0.7 * show.bright;
    bars(css(colour(1), 0.62), lit);
    if (show.bright > 0.05) bars(css(colour(1)), [[at(now), y - 9, 8, 32]]);
    ctx.globalAlpha = 1;
    for (const c of [-50, -25, 25, 50]) text(c > 0 ? `+${c}` : `−${-c}`, W / 2 + c * step, y + 40, 13, FAINT, "center");
    text("0", W / 2, y + 40, 13, FAINT, "center");
}

const KEY = { x: 40, y: 664, w: 62, h: 70, gap: 8 };
const keyX = i => KEY.x + (5 - i) * (KEY.w + KEY.gap); // low string on the left
function drawStrings() {
    const { y, w, h } = KEY;
    for (let i = 0; i < 6; i++) {
        const x = keyX(i), on = i === state.active && state.heard, name = noteOf(i);
        bars(on ? css(colour(1), 0.25 + 0.75 * show.bright) : "#13171b", [[x, y, w, h]]);
        dots(name, x + (w - dotsWidth(name, 4)) / 2, y + 15, 4, on && show.bright > 0.4 ? "#050607" : state.tuned[i] ? GREEN : TEXT);
        text(String(i + 1), x + w / 2, y + h - 9, 11, on && show.bright > 0.4 ? "#050607" : FAINT, "center");
        bars(state.tuned[i] ? GREEN : UNLIT, [[x, y + h + 5, w, 4]]);
        if (state.held === i) {
            ctx.strokeStyle = TEXT;
            ctx.lineWidth = 2;
            ctx.strokeRect(x - 3, y - 3, w + 6, h + 15);
        }
    }
}

const METER = { x: 840, y: 672, w: 400, h: 34, count: 50 };
function drawVU() {
    const { x, y, w, h, count } = METER, step = w / count;
    const zero = vuPosition(0), low = [], high = [], lowUnlit = [], highUnlit = [];
    const top = Math.min(count - 1, Math.floor(vu.hold * count));
    for (let i = 0; i < count; i++) {
        const on = (i + 0.5) / count < vu.position || (i === top && vu.hold > 0.03);
        const loud = (i + 0.5) / count > zero;
        (on ? loud ? high : low : loud ? highUnlit : lowUnlit).push([x + i * step, y, step - 2, h]);
    }
    bars(UNLIT, lowUnlit);
    bars("#30100b", highUnlit);
    bars("#e4ebee", low);
    bars(RED, high);
    for (const db of [-20, -10, -5, -3, 0, 3]) {
        const at = x + w * vuPosition(db);
        bars(db < 0 ? FAINT : RED, [[at - 1, y + h + 4, 1.5, 6]]);
        text(db > 0 ? `+${db}` : db < 0 ? `−${-db}` : "0", at, y + h + 24, 12, db < 0 ? FAINT : RED, db === 3 ? "right" : "center");
    }
    text("VU", x, y - 10, 13, TEXT);
    text("PEAK", x + w - 16, y - 10, 13, vu.lamp > 0.1 ? RED : FAINT, "right");
    bars(vu.lamp > 0.1 ? RED : "#30100b", [[x + w - 10, y - 20, 10, 10]]);
}

function drawReadout() {
    text(TUNINGS[tuning][0], 40, 52, 20, TEXT);
    text(`A = ${reference} Hz`, 40, 76, 14, FAINT);
    text(status, W - 40, 52, 14, FAINT, "right");
    text(state.held < 0 ? "Auto" : `Holding string ${state.held + 1}`, W - 40, 76, 14, state.held < 0 ? FAINT : TEXT, "right");

    const cx = W / 2, good = Math.abs(state.cents) <= IN_TUNE;
    let advice = state.held < 0 ? "Play a string" : `Play string ${state.held + 1}`;
    if (state.heard) {
        const cents = Math.round(state.cents), number = cents > 0 ? `+${cents}` : cents < 0 ? `−${-cents}` : "0";
        advice = good ? "In tune" : state.cents < 0 ? "Flat, tighten" : "Sharp, loosen";
        ctx.globalAlpha = 0.4 + 0.6 * show.bright;
        dots(number, cx - dotsWidth(number, 8) / 2, 664, 8, css(colour(1)));
        text(`${state.hz.toFixed(2)} / ${hzOf(state.active).toFixed(2)} Hz`, cx, 752, 14, FAINT, "center");
        ctx.globalAlpha = 1;
        text("cents", cx, 736, 12, FAINT, "center");
    }
    text(advice, W / 2, 516, 18, state.heard ? css(colour(1), 0.4 + 0.6 * show.bright) : TEXT, "center");
    text("1–6 hold   A auto   T tuning   ↑↓ reference   I input   −= gain   D demo", W / 2, 785, 12, FAINT, "center");
}

// ---------------------------------------------------------------- Controls

function layout() {
    const scale = Math.min(canvas.width / W, canvas.height / H);
    return { scale, left: (canvas.width - W * scale) / 2, top: (canvas.height - H * scale) / 2 };
}
function stringAt(e) {
    const { scale, left, top } = layout();
    const x = (e.clientX - left) / scale, y = (e.clientY - top) / scale;
    for (let i = 0; i < 6; i++) if (x >= keyX(i) && x <= keyX(i) + KEY.w && y >= KEY.y && y <= KEY.y + KEY.h + 9) return i;
    return -1;
}
function hold(i) {
    state.held = state.held === i ? -1 : i;
    if (state.held >= 0) choose(i);
}
function retune() {
    state.tuned.fill(false);
    state.steady = 0;
    readings.length = 0;
    if (state.active >= 0) {
        resetStrobe(hzOf(state.active));
        if (state.heard) state.cents = centsBetween(state.hz, hzOf(state.active));
    }
}
canvas.addEventListener("mousedown", e => {
    const i = e.button === 0 ? stringAt(e) : -1;
    if (i >= 0) hold(i);
});
canvas.addEventListener("mousemove", e => setCursor(stringAt(e) >= 0 ? "pointer" : "default"));
canvas.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "arrowup" || key === "arrowdown") {
        reference = clamp(reference + (key === "arrowup" ? 1 : -1), 415, 466);
        retune();
    }
    if (key === "-") vu.gain = clamp(vu.gain - 2, 0, 48);
    if (key === "=" || key === "+") vu.gain = clamp(vu.gain + 2, 0, 48);
    if (e.repeat) return;
    if (/^[1-6]$/.test(key)) hold(Number(key) - 1);
    if (key === "a") state.held = -1;
    if (key === "t") { tuning = (tuning + 1) % TUNINGS.length; retune(); }
    if (key === "d") demo ? stopDemo() : startDemo();
    if (key === "i" && devices.length && !demo) { device = (device + 1) % devices.length; openInput(); }
    if (key === "escape") window.close();
});

let last;
function draw(ms) {
    const dt = last === undefined ? 0 : clamp((ms - last) / 1000, 0, 0.1);
    last = ms;
    clock += dt;
    if (demo) runDemo(dt);
    animate(dt);

    const { scale, left, top } = layout();
    drawPanel(scale, left, top);
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    drawScale();
    drawStrings();
    drawVU();
    drawReadout();
    ctx.restore();
    requestAnimationFrame(draw);
}

if (demoOnStart.value > 0) startDemo();
else openInput();
requestAnimationFrame(draw);
