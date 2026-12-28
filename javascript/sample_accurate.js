// Sample Accurate: a 78 second piece for sound and picture, made of individually scheduled clicks.
//
//   mgfx run javascript/sample_accurate.js --width 1100 --height 780
//
// Nothing here is an oscillator. Each note is a row of separate sounds, one AudioBufferSourceNode
// per click, placed a whole number of samples apart: 432 samples is a 111 Hz note. That only
// works if every click starts on its exact sample. Rounded to the engine's 128 sample blocks,
// the notes turn into a rough buzz. The piece does that to itself for two bars, and Q does it
// at any time.
//
// Space: play from the start / stop, 1-6: jump to a part, Q: round starts to 128 samples,
// P: sliders (volume, visualDelay), Escape: quit.

const volume = mgfx.param("volume", { default: 0.8, min: 0, max: 1 });
// Time from the audio clock to the loudspeaker, in ms. Adjust it if the picture leads or lags.
const visualDelay = mgfx.param("visualDelay", { default: 30, min: 0, max: 250 });
mgfx.params.visible = false;

const SR = 48000, BLOCK = 128;
const BEAT = 24000, BAR = BEAT * 4, SIXTEENTH = BEAT / 4;      // 120 BPM, in samples
const ROOT = 864;                                              // samples per cycle: 55.6 Hz
const LOOKAHEAD = 0.35;      // seconds

// ---------------------------------------------------------------- sounds
let seed = 7;
const random = () => {          // the same noise every time
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
};
const make = (length, fn) => Float32Array.from({ length }, (_, i) => fn(i) * Math.min(1, (length - i) / 16));
const ring = (hz, decay) => (i) => Math.sin(2 * Math.PI * hz * (i + 0.5) / SR) * Math.exp(-i / decay);
const noise = (decay) => (i) => (random() * 2 - 1) * Math.exp(-i / decay);

const SOUNDS = {
    wood: make(260, ring(1100, 48)),
    reed: make(300, ring(620, 70)),
    glass: make(220, ring(2900, 40)),
    hat: make(1500, noise(260)),
    burst: make(900, noise(330)),
    hiss: make(12000, noise(4200)),
    kick: make(14000, (i) => {
        const t = i / SR;
        return Math.sin(2 * Math.PI * (47 * t + 4.2 * (1 - Math.exp(-34 * t)))) * Math.exp(-8 * t);
    }),
};
// The pan is part of each buffer, so a voice is a single gain node
const VOICES = {
    lead: { gain: 1.1, pan: 0, color: [255, 196, 92] },
    bass: { gain: 0.85, pan: 0, color: [255, 92, 92] },
    left: { gain: 0.42, pan: -0.8, color: [92, 224, 255] },
    right: { gain: 0.42, pan: 0.8, color: [196, 128, 255] },
    comb: { gain: 0.62, pan: 0, color: [120, 255, 170] },
    mirror: { gain: 0.5, pan: 0, color: [255, 255, 255] },
    drums: { gain: 0.8, pan: 0, color: [150, 160, 190] },
};

// ---------------------------------------------------------------- score
// An event is one sound on one sample. x, w: where it is drawn across the picture (0..1).
// fold: the samples that the width stands for. info: what the readout says.
const score = [];
function play(frame, voice, sound, level, x = 0, w = 0, fold = 0, info = "", sign = 1) {
    level = Math.round(level * 16);                            // few distinct buffers
    if (level > 0) score.push({ frame: Math.round(frame), voice, sound, level, sign, x, w, fold, info, rounded: false, at: -1 });
}
const hz = (period) => `${period} samples apart   ${(SR / period).toFixed(1)} Hz`;

// A note: clicks exactly `period` samples apart. One picture width is one cycle of ROOT, so
// a note shows as many columns as it is times faster than the root.
function note(start, length, period, voice, sound, level, decay = Infinity) {
    for (let t = 0; t < length; t += period) {
        const fade = Math.min(1, (length - t) / 900) * Math.exp(-t / decay);
        play(start + t, voice, sound, level * fade, 0.08 + (t % ROOT) / ROOT * 0.96, 0, ROOT, hz(period));
    }
}
// Clicks that speed up (or slow down) smoothly between two rates
function glide(start, length, from, to, level) {
    const k = Math.log(to / from) / length;
    for (let n = 0; ; n++) {
        const t = Math.log(1 + n * k * SR / from) / k;
        if (!(t < length - 1)) break;
        const rate = from * Math.exp(k * t);
        play(start + t, "lead", "wood", level, (t % BEAT) / BEAT, 0, BEAT, `${rate.toFixed(rate < 20 ? 1 : 0)} clicks a second`);
    }
}
// Copies of one noise burst, `gap` samples apart. The gap is the pitch.
function comb(start, length, gap, level) {
    const copies = Math.min(14, Math.floor(length / gap));
    for (let n = 0; n < copies; n++) {
        play(start + n * gap, "comb", "burst", level * (1 - n / copies), n * gap / (ROOT * 6), 60 / (ROOT * 6), ROOT * 6, hz(gap));
    }
}
function drums(bar, full) {
    for (let beat = 0; beat < 4; beat++) {
        const at = bar + beat * BEAT;
        play(at, "drums", "kick", 1);
        play(at + BEAT / 2, "drums", "hat", 0.35);
        if (full) play(at + BEAT * 3 / 4, "drums", "hat", 0.18);
        if (beat % 2) for (let n = 0, t = 0; n < 5; t += 700 - n * 130, n++) play(at + t, "drums", "hat", 0.25 + n * 0.08);
    }
}
// Whole-number periods in exact ratios: A minor, F, C, G
const CHORDS = [
    { bass: 864, notes: [432, 360, 288, 216] },
    { bass: 1080, notes: [540, 432, 360, 270] },
    { bass: 720, notes: [360, 288, 240, 180] },
    { bass: 960, notes: [480, 384, 320, 240] },
];
const PATTERN = [0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 3, 1, 2, 3, 1, 0];
function groove(bar, chord, wide) {
    for (let s = 0; s < 16; s++) {
        const at = bar + s * SIXTEENTH, period = chord.notes[PATTERN[s]];
        note(at, 5200, period, "left", "glass", 0.95, 5000);
        // The same note 24 samples later on the other side: half a millisecond moves it in space
        if (wide) note(at + 24, 5200, period / 2, "right", "glass", s % 2 ? 0.35 : 0.6, 2600);
        if (s % 4 !== 0) note(at, 5400, chord.bass, "bass", "reed", 1, 9000);
    }
}

const PARTS = [];
function part(bar, title, text) { PARTS.push({ bar, title, text }); }

part(0, "Rhythm becomes pitch", "One click, repeated faster and faster. Past about 20 a second it turns into a note.");
glide(0, BAR * 6, 2, SR / 432, 0.9);
note(BAR * 6, BAR * 2, 432, "lead", "wood", 0.9);
note(BAR * 6 + BEAT * 2, BAR * 1.5, 288, "left", "wood", 0.7);
note(BAR * 7, BAR, 360, "right", "wood", 0.7);
note(BAR * 7 + BEAT * 2, BAR / 2, 216, "lead", "glass", 0.8);

part(8, "Notes made of clicks", "Each dot is one click. Straight columns: every click is on its sample.");
for (let b = 0; b < 8; b++) {
    groove(BAR * (8 + b), CHORDS[b % 4], false);
    drums(BAR * (8 + b), b >= 2);
}

part(16, "The gap is the tune", "Copies of one noise burst. Only the number of samples between them changes.");
[1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160, 192, 240, 288].forEach((gap, n) => {
    comb(BAR * 16 + n * BEAT / 2, 5200, gap, gap < 8 ? 0.35 : 0.7);
});
for (let s = 0; s < 64; s++) {
    const chord = CHORDS[Math.floor(s / 16)];
    comb(BAR * 18 + s * SIXTEENTH, 5200, chord.notes[PATTERN[s % 16]] / 2, s % 4 ? 0.6 : 0.85);
    if (s % 4 === 0) play(BAR * 18 + s * SIXTEENTH, "drums", "kick", s % 8 ? 0.6 : 0.9);
}

part(22, "Sound plus its mirror image", "The same noise twice, the second upside down. With 0 samples between them, nothing is left.");
const mirrors = [];
[48, 32, 24, 16, 12, 8, 6, 4, 3, 2, 1, 0, 1, 0, 0, null].forEach((gap, n) => {
    const at = BAR * 22 + n * BEAT;
    const info = gap === null ? "no mirror" : `mirror ${gap} ${gap === 1 ? "sample" : "samples"} late`;
    play(at, "mirror", "hiss", 1, 0, 0, 0, info);
    if (gap !== null) play(at + gap, "mirror", "hiss", 1, 0, 0, 0, info, -1);
    mirrors.push({ frame: at, gap });
});

part(26, "Together", "Left and right play the same notes, 24 samples apart.");
for (let b = 0; b < 8; b++) {
    groove(BAR * (26 + b), CHORDS[b % 4], true);
    drums(BAR * (26 + b), true);
    if (b >= 4) {
        for (let s = 0; s < 16; s += 2) {
            comb(BAR * (26 + b) + s * SIXTEENTH, 5200, CHORDS[b % 4].notes[3 - PATTERN[s]] / 4, 0.45);
        }
    }
}

part(34, "Pitch becomes rhythm", "The note slows down until it is clicks again.");
glide(BAR * 34, BAR * 4, SR / 432, 2, 0.9);
play(BAR * 38, "lead", "wood", 1, 0, 0, BEAT, "1 click");
play(BAR * 38, "drums", "kick", 1);

const END = BAR * 39;
const ROUNDED_FROM = BAR * 12, ROUNDED_TO = BAR * 14;          // the two bars that get it wrong
score.sort((a, b) => a.frame - b.frame);

// ---------------------------------------------------------------- transport
let roundAll = false;
let ac = null, master = null, analyser = null, buffers = null;
let playing = false, next = 0, first = 0;  // next: to schedule, first: oldest that is still drawn
let startFrame = 0;                        // where the score's frame 0 is on the audio clock
let clockOffset = 0, clockSamples = 0;     // audio clock minus frame time, in seconds
let silentStart = -1;                      // start on the frame clock, when there is no audio
let position = 0, late = 0;

const playedFrame = (e) => {
    e.rounded = roundAll || (e.frame >= ROUNDED_FROM && e.frame < ROUNDED_TO);
    return e.rounded ? Math.floor(e.frame / BLOCK) * BLOCK : e.frame;
};

function closeAudio() {
    if (ac) ac.close().catch(() => {});    // also frees the thousands of finished sources
    ac = null;
}
function openAudio() {
    if (typeof AudioContext === "undefined") return;
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = volume.value;
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    analyser = ac.createAnalyser();
    master.connect(limiter).connect(analyser).connect(ac.destination);
    for (const voice of Object.values(VOICES)) {
        voice.input = ac.createGain();
        voice.input.gain.value = voice.gain;
        voice.input.connect(master);
    }
    buffers = new Map();
    ac.resume().catch(() => {});           // no audio device in `mgfx render`
}
function bufferFor(e) {
    const key = `${e.voice} ${e.sound} ${e.level * e.sign}`;
    if (!buffers.has(key)) {
        const data = SOUNDS[e.sound], buffer = ac.createBuffer(2, data.length, SR);
        const angle = (VOICES[e.voice].pan + 1) * Math.PI / 4, scale = e.level / 16 * e.sign;
        [Math.cos(angle), Math.sin(angle)].forEach((side, channel) => {
            const out = buffer.getChannelData(channel);
            for (let i = 0; i < data.length; i++) out[i] = data[i] * scale * side;
        });
        buffers.set(key, buffer);
    }
    return buffers.get(key);
}

function start(bar = 0) {
    closeAudio();
    openAudio();
    playing = true;
    clockSamples = 0;
    silentStart = -1;
    startFrame = null;
    position = bar * BAR;
    next = score.findIndex((e) => e.frame >= position);
    first = next;
    late = 0;
}
function stop() {
    playing = false;
    closeAudio();
}

function advance(ms) {
    if (!playing) return;
    if (!ac || ac.state !== "running") {       // silent: the picture alone, on the frame clock
        if (silentStart < 0) silentStart = ms - position / SR * 1000;
        position = (ms - silentStart) / 1000 * SR;
        while (next < score.length && score[next].frame <= position) {
            score[next].at = playedFrame(score[next]);
            next++;
        }
    } else {
        // currentTime moves in blocks. Average its distance from the frame clock.
        const now = ac.currentTime, offset = now - ms / 1000;
        if (Math.abs(offset - clockOffset) > 0.05) clockSamples = 0;
        clockSamples++;
        clockOffset += (offset - clockOffset) * Math.max(0.01, 1 / clockSamples);
        if (startFrame === null) {
            if (clockSamples < 10) return;     // the first frames are slow
            // On a block boundary, so that rounding the score's frames rounds the real ones
            startFrame = Math.ceil((now + 0.4) * SR / BLOCK) * BLOCK - Math.floor(position / BLOCK) * BLOCK;
        }
        position = (ms / 1000 + clockOffset - visualDelay.value / 1000) * SR - startFrame;
        const horizon = (now + LOOKAHEAD) * SR - startFrame, earliest = (now + 0.005) * SR - startFrame;
        while (next < score.length && score[next].frame < horizon) {
            const e = score[next++];
            e.at = playedFrame(e);
            if (e.at < earliest) {             // after a stall, leave it out rather than play it late
                late++;
                continue;
            }
            const source = ac.createBufferSource();
            source.buffer = bufferFor(e);
            source.connect(VOICES[e.voice].input);
            source.onended = () => source.disconnect();
            source.start((startFrame + e.at) / SR);
        }
    }
    if (position > END) stop();
}

canvas.addEventListener("keydown", (e) => {
    if (e.key === " ") playing ? stop() : start();
    else if (e.key >= "1" && e.key <= String(PARTS.length)) start(PARTS[Number(e.key) - 1].bar);
    else if (e.key === "q" || e.key === "Q") roundAll = !roundAll;
    else if (e.key === "p" || e.key === "P") mgfx.params.visible = !mgfx.params.visible;
    else if (e.key === "Escape") window.close();
});

// ---------------------------------------------------------------- picture
// Time runs upwards from the bright line, where each event is drawn as it is heard.
const VISIBLE = 2.2 * SR;
const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
const WARN = [255, 70, 60];

function glow(x, y, radius, color, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.4, rgba(color, alpha * 0.3));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

// The noise, its mirror image and their sum, close enough to see single samples
function drawMirror(left, top, width, height) {
    const hit = mirrors.filter((m) => m.frame <= position).pop();
    if (!hit || position - hit.frame > BEAT) return;
    const data = SOUNDS.hiss, shown = 96, bar = width / shown;
    const fade = Math.exp(-(position - hit.frame) / 9000);
    const rows = [
        ["noise", VOICES.left.color, (i) => data[i]],
        ["mirror image", VOICES.right.color, (i) => hit.gap === null || i < hit.shift ? 0 : -data[i - hit.shift]],
        ["what you hear", VOICES.lead.color, (i) => rows[0][2](i) + rows[1][2](i)],
    ];
    const gap = hit.gap === null ? 0 : hit.gap;
    const rounded = roundAll ? Math.floor((hit.frame + gap) / BLOCK) * BLOCK - Math.floor(hit.frame / BLOCK) * BLOCK : gap;
    hit.shift = rounded;
    rows.forEach(([label, color, value], n) => {
        const middle = top + height * (n + 0.5) / 3, scale = height / 3 * 0.24;
        ctx.fillStyle = rgba(color, 0.35);
        ctx.fillRect(left, middle - 0.5, width, 1);
        ctx.fillStyle = rgba(color, 0.2 + 0.8 * fade);
        for (let i = 0; i < shown; i++) {
            const v = value(i) * scale;
            if (v !== 0) ctx.fillRect(left + i * bar, middle - Math.max(0, v), Math.max(1, bar - 2), Math.abs(v));
        }
        ctx.font = "13px sans-serif";
        ctx.fillStyle = rgba(color, 0.9);
        ctx.fillText(label, left, middle - height / 3 * 0.36);
    });
}

const wave = new Float32Array(2048);
function drawOutput(left, middle, width, height) {
    if (analyser && ac) analyser.getFloatTimeDomainData(wave);
    else wave.fill(0);
    const step = 4, bar = width / (wave.length / step);
    ctx.fillStyle = "rgba(150, 165, 200, 0.75)";
    for (let i = 0; i < wave.length; i += step) {
        let low = 0, high = 0;
        for (let j = i; j < i + step; j++) {
            low = Math.min(low, wave[j]);
            high = Math.max(high, wave[j]);
        }
        const y = middle - Math.min(1, high) * height;
        ctx.fillRect(left + i / step * bar, y, Math.max(1, bar - 0.5), Math.max(1, Math.min(2, high - low) * height));
    }
}

function draw(ms) {
    advance(ms);
    if (ac) master.gain.value = volume.value;
    const { width, height } = canvas;
    const left = width * 0.07, span = width * 0.86, line = height * 0.79, top = height * 0.17;
    const current = PARTS.filter((p) => p.bar * BAR <= position).pop() || PARTS[0];
    const inMirror = position >= BAR * 22 && position < BAR * 26;
    const wrong = playing && (roundAll || (position >= ROUNDED_FROM && position < ROUNDED_TO));

    while (first < next && score[first].frame < position - VISIBLE) first++;
    let kick = 0, info = "";
    for (let i = first; i < next && score[i].at <= position; i++) {
        const e = score[i];
        if (e.sound === "kick") kick = Math.max(kick, Math.exp(-(position - e.at) / 5000) * e.level / 16);
        if (e.info && position - e.at < BEAT) info = e.info;
    }

    ctx.fillStyle = "#07080d";
    ctx.fillRect(0, 0, width, height);
    if (kick > 0.02) glow(width / 2, line, width * 0.62, wrong ? WARN : [70, 90, 190], kick * (wrong ? 0.2 : 0.35));

    ctx.globalCompositeOperation = "lighter";
    if (inMirror) {
        drawMirror(left, top, span, line - top - 20);
    } else {
        const size = Math.max(4, width / 190);
        for (let i = first; i < next; i++) {
            const e = score[i], age = position - e.at;
            if (age < 0 || !e.fold) continue;
            const color = e.rounded ? WARN : VOICES[e.voice].color;
            const x = left + (e.x + (e.at - e.frame) / e.fold) * span;
            const y = line - age / VISIBLE * (line - top);
            const hot = Math.exp(-age / 2600), level = e.level / 16;
            const w = (e.w ? e.w * span : size) * (1 + hot * 0.8), h = size * (1 + hot * 0.8);
            ctx.fillStyle = rgba(color, Math.min(1, (0.55 + 0.6 * hot) * Math.sqrt(level) * (1 - age / VISIBLE)));
            ctx.fillRect(x, y - h / 2, w, h);
            if (hot > 0.25) glow(x + w / 2, y, size * (4 + hot * 9), color, hot * level * 0.5);
        }
        ctx.fillStyle = wrong ? rgba(WARN, 0.8) : `rgba(225, 232, 255, ${0.35 + kick * 0.6})`;
        ctx.fillRect(left, line - 0.5 - kick, span, 1 + kick * 2);
    }
    ctx.globalCompositeOperation = "source-over";
    drawOutput(left, height * 0.885, span, height * 0.05);

    // Text
    ctx.font = `${Math.round(height * 0.034)}px sans-serif`;
    ctx.fillStyle = "#f2f4fb";
    ctx.fillText(wrong ? "Rounded to 128 samples" : current.title, left, height * 0.075);
    ctx.font = "15px sans-serif";
    ctx.fillStyle = wrong ? rgba(WARN, 1) : "#98a1b8";
    ctx.fillText(wrong ? "The same notes, with every click moved to the start of its block." : current.text, left, height * 0.075 + 26);
    ctx.fillStyle = "#e6e9f0";
    if (playing && info) ctx.fillText(info, left + span * 0.74, height * 0.075);
    ctx.font = "13px sans-serif";
    ctx.fillStyle = "#6d7690";
    ctx.fillText(`space ${playing ? "stop" : "play"}    1-6 parts    Q ${roundAll ? "exact" : "round to 128"}    P sliders`, left, height * 0.97);
    ctx.fillStyle = "#1d2130";
    ctx.fillRect(left, height - 4, span, 2);
    ctx.fillStyle = "#8390b8";
    ctx.fillRect(left, height - 4, span * Math.min(1, Math.max(0, position / END)), 2);
    requestAnimationFrame(draw);
}
start();
requestAnimationFrame(draw);
