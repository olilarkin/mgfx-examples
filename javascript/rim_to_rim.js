// Rim to Rim • a percussion duet in six movements (98.4 s)
// mgfx run javascript/rim_to_rim.js --width 1280 --height 800
//
// Space pauses, 1–6 cue a movement, R restarts, M mutes, P adjusts volume and picture delay.
// When a local performance includes a movie, V hides or shows the footage.
// With a matched synth stem, drag the fader or use Left/Right. F toggles the fader.
// The two drumheads and the entire stereo mix share one score, down to the sample.
// Inspired by the play between mridangam, voice and sticks in BC Manjunath and
// Prathap Ramachandra's PolyMrithm. The default score and sounds are original.

// A local entry can install a measured take before loading this module.
// With a recording BAR sets the animation cycle. Each hit keeps its recorded time.
const take = globalThis.rimToRimTake;
const RATE = 48000, BAR = take ? Math.round(18 * RATE / 7) : 115200;
const LENGTH = take ? take.length : BAR * 41, TAU = Math.PI * 2;
const clamp = x => Math.max(0, Math.min(1, x));
const mix = (x, y, t) => x + (y - x) * t;
function smooth(t) { t = clamp(t); return t * t * (3 - 2 * t); }
const cues = take ? take.cues : [0, 6, 14, 20, 26, 34].map(bar => bar * BAR);

// Each string fills its own span of music. A capital is an accent, a dot is a rest.
// The two sides can divide the same span in entirely different ways.
// B = open bass, G = bending bass, D = open treble, N = rim, T/K = stopped fingers,
// X/Y = sticks, C = clap. A/I/U/M are voiced syllables.
const syllables = { a: "TA", i: "KI", u: "TOM", m: "DIN" };
const lanes = [[], []];
function phrase(side, bar, pattern, span = 1, level = 1) {
    const line = lanes[side], beats = pattern.replace(/ /g, "");
    for (let i = 0; i < beats.length; i++) {
        if (beats[i] === ".") continue;
        const key = beats[i].toLowerCase(), accent = beats[i] !== key;
        const frame = Math.round((bar + span * i / beats.length) * BAR);
        const gain = level * (accent ? 1 : 0.52 + 0.17 * Math.sin(2.4 * i + bar * 9) ** 2);
        line.push({ frame, key, gain, accent, side });
    }
}
function duet(bar, left, right, span = 1, level = 1) {
    phrase(0, bar, left, span, level);
    phrase(1, bar, right, span, level);
}

function compose() {
    // I. A call. The last three notes keep crossing the space between the players.
    duet(0, "B... ..kt D..n k.t.", ".... .... .... ....");
    duet(1, ".... .... .... ....", "D... ..tk G..t k.N.");
    duet(2, "G..k tnD. .... ..tk", ".... .... D.kn t.B.");
    duet(3, ".... Dtkn B... tkN.", "B..t .... ..kn ...k");
    duet(4, "D.t k.t G.. Dtk", "B... tt.. N..k .nt.");
    duet(5, "Btkt ...D .ntk D...", "D... tnk. G..k N...");

    // II. Three against four, twice as many strokes, then twice as many again.
    duet(6, "Bkt", "DnkN");
    duet(7, "BkD", "BntK");
    duet(8, "BtkG.n", "D.NtB.kN");
    duet(9, "B.tDkn", "GkNtD.Nk");
    duet(10, "B.t K.n Gtt D.k", "D..k N.tk B..t Kn.N");
    duet(11, "Dkn B.t N.k G..", "B.nt D.N. t.tk D.kN");
    duet(12, "G.k Dnt B.k Dnt", "D.tk B.tk D.Nk B.Nk");
    duet(13, "Btk Ntk Dtk G..", "Dttk Nttk Gttk N...");

    // III. Change the point of attack from hand to tongue. One keeps time for the other.
    duet(14, "A.ia A.i. U..i A.M.", "C... c... C... c...");
    duet(15, "C... c... C... c...", "U..i A.ia M.i. A.u.");
    duet(16, "AiA MiA U.. A.i", "C.c. C..c");
    duet(17, "C... c.C. C... c.C.", "AiMiU AiAiM");
    duet(18, "AiM AiM A.i U..", "U..i A..i M.iA .iA.");
    duet(19, "A.i. M.i. AiAi U...", "U.iA .iMi AiAi U...");

    // IV. Two sticks tap the shells. Gradually let the pitched skins back in.
    duet(20, "X.yXy", "Y.y.X.y.");
    duet(21, "XyX.y Xyx.Y", "Y..x X.y. Y..x X.y.");
    duet(22, "X.yXy X.xyY", "B.xx Y..x D.yx X..y");
    duet(23, "B.yxy G.xyY", "Xy.y Xy.Y B..x Xyx.");
    duet(24, "X.yxY D.yxy X.xyY B.yxY", "Y.xy B..x Y.xy D..x");
    duet(25, "B.xyX G.xyX D.xyX Y....", "D.xy X..y B.xy X...");

    // V. Seven and five. Exchange the subdivisions without exchanging the pulse.
    duet(26, "G..D.tk", "D.nB.");
    duet(27, "B.tD.kN", "DkNGt");
    duet(28, "B.kt D.nk G.t Dkn", "D.tNk B.tNk");
    duet(29, "D.tk G.tt Bkn D.k", "B.nDk G.tkN");
    duet(30, "B.tkN G.tkN", "D.tk B.nk D.t Gkt");
    duet(31, "G.knD B.ntD", "B.nk D.kt Nkt B.n");
    duet(32, "G.iA A.iA Btk Dkt", "D.iMA B.iMA");
    duet(33, "B.tk D.nt Ktk G..", "D.tkN BtkD.");

    // VI. Shorter answers, then one 20-step figure three times, punctuated by
    // two 2-step silences. 20 + 2 + 20 + 2 + 20 = 64. Land together on bar 40.
    duet(34, "B..k Dtkn .... ....", ".... .... D..t Gktn");
    duet(35, "Dtk ... Gtk ...", "... Ntk ... Btk");
    for (let n = 0; n < 3; n++) {
        const statement = "B.kt N.kD tkn. Gtkn Dtkn";
        const answer = ["D... ..kN ..t. B..t K.kn", "G.tn D..N t.t. Btkn Ntkn", "B.kt N.kD tkn. Gtkn Dtkn"][n];
        duet(36 + 22 * n / 16, statement, answer, 20 / 16, 0.8 + n * 0.1);
    }
    duet(40, "G", "D", 1, 1.12);
}

if (take) {
    for (const [frame, side, key, gain] of take.events) {
        lanes[side].push({ frame, side, key, gain, accent: gain >= 0.85 });
    }
} else compose();

for (const lane of lanes) {
    lane.forEach((e, index) => {
        // Open strokes land near the black patch, bright ones near the edge.
        const radius = { b: 13, g: 23, d: 48, t: 79, k: 99, n: 122, x: 113, y: 88, c: 16 }[e.key] || 0;
        const a = (1 - 2 * e.side) * (index * 2.4 + 0.4 * Math.sin(index)) - 1.5;
        e.x = radius * Math.cos(a);
        e.y = radius * Math.sin(a);
        e.variant = e.accent ? 0 : 1 + index % 2;
    });
}

// --------------------------------------------------------------- Instrument
// The transient, resonances and small variations between fingers are baked once
// per articulation. No oscillators, timers or sample triggering in the draw loop.
function voice(key, root, variant, noise) {
    // Excite three parallel vowel resonances with a glottal pulse train. A short
    // unvoiced burst in front makes the K and T audible even in the fastest runs.
    const [f1, f2, f3, pitch, length] = {
        a: [780, 1250, 2650, 1.05, 0.127], i: [330, 2180, 3050, 1.19, 0.103],
        u: [490, 855, 2450, 0.89, 0.213], m: [410, 1810, 2700, 1, 0.155],
    }[key];
    const modes = [f1, f2, f3].map((hz, n) => {
        const w = TAU * hz / RATE, r = Math.exp(-Math.PI * [100, 145, 220][n] / RATE);
        return { a: 2 * r * Math.cos(w), b: -r * r, g: Math.sin(w) * [1, 0.58, 0.31][n], x: 0, y: 0 };
    });
    const samples = new Float32Array(Math.round(RATE * length));
    let phase = 0, last = 0, air = 0;
    for (let i = 0; i < samples.length; i++) {
        const t = i / RATE, u = t / length;
        phase += root * pitch * (1.06 + 0.092 * Math.sin(u * 5) - 0.18 * u - variant * 0.045) / RATE;
        phase -= Math.floor(phase);
        const rand = noise();
        air += (rand - air) * (key === "i" ? 0.42 : 0.26);
        const hiss = Math.exp(-t * (key === "i" ? 92 : 123));
        const glottis = phase < 0.34 ? Math.sin(phase * TAU / 0.34) : 0;
        const excitation = (glottis - last) * smooth((t - 0.008) / 0.015) + 0.34 * air * (hiss + 0.034);
        last = glottis;
        let value = 0;
        for (let n = 0; n < modes.length; n++) {
            const mode = modes[n];
            const p = mode.a * mode.x + mode.b * mode.y + mode.g * excitation;
            mode.y = mode.x;
            mode.x = p;
            value += p;
        }
        samples[i] = (value + (rand - air) * hiss * 3.0) * smooth((1 - u) * 2.5);
    }
    return samples;
}

function strike(e) {
    const { key, side, variant } = e;
    let seed = key.charCodeAt(0) + 308 * side + variant * 27;
    const noise = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2147483648 - 1);
    if (syllables[key]) return voice(key, side ? 156 : 122, variant, noise);

    // Fundamental, amplitude decay in seconds, and modes [ratio, weight, relative lifetime].
    const root = side ? 220 : 146.83;
    const [hz, decay, modes, slap] = {
        b: [root / 2, 0.142, [[1,1,1], [1.99,0.61,0.47], [3.13,0.43,0.22], [4.69,0.27,0.1]], 0.79],
        g: [root / 2, 0.19, [[1,1,1], [2.01,0.52,0.75], [3.06,0.34,0.28], [5.22,0.25,0.1]], 0.71],
        d: [root, 0.15, [[1,0.69,0.9], [2,1,1], [2.027,0.31,0.79], [3.01,0.59,0.53], [3.98,0.38,0.28], [6.8,0.36,0.11]], 0.94],
        n: [root * 2, 0.071, [[1,1,1], [1.51,0.48,0.67], [2.59,0.76,0.24], [4.34,0.41,0.17]], 0.75],
        t: [root * 1.4, 0.025, [[1,1,1], [2.26,0.73,0.65], [4.71,0.41,0.28]], 1.2],
        k: [root * 2.4, 0.017, [[1,0.93,1], [2.45,0.7,0.9], [3.34,0.45,0.5]], 1.5],
        x: [root * 3.2, 0.037, [[1,0.9,1], [2.79,1,0.65], [5.17,0.45,0.39]], 0.42],
        y: [root * 4.5, 0.022, [[1,0.65,1], [2.51,1,0.76], [4.11,0.55,0.31]], 0.52],
        c: [root * 3, 0.031, [[1,0.18,1], [1.5,0.12,0.7]], 1],
    }[key];
    const samples = new Float32Array(Math.round(RATE * decay * 5));
    const pitch = hz * (1 + [0, -0.015, 0.018][variant]), stick = key === "x" || key === "y";
    let air = 0, low = 0;
    for (let i = 0; i < samples.length; i++) {
        const t = i / RATE;
        let phase = t + (stick ? 0 : 0.0017 * (1 - Math.exp(-t * 190)));
        // Pressure on the bass head bends the pitch after contact.
        if (key === "g") phase += 0.27 * (t + 0.085 * (Math.exp(-t / 0.085) - 1));
        air += (noise() - air) * 0.49;
        low += (air - low) * 0.075;
        let tap = Math.exp(-t * (stick ? 490 : 132));
        if (key === "c") tap += 0.78 * Math.exp(-Math.abs(t - 0.009) * 220)
            + 0.67 * Math.exp(-Math.abs(t - 0.017) * 150) + 0.47 * Math.exp(-t * 33);
        samples[i] = slap * tap * (air - low);
        for (let n = 0; n < modes.length; n++) {
            const m = modes[n];
            samples[i] += m[1] * Math.sin(TAU * pitch * phase * m[0]) * Math.exp(-t / (decay * m[2]));
        }
    }
    return samples;
}

// Use the strongest part of each vocal attack to choose a synthetic vowel.
// The visual score keeps its "v" markers and the original band contours.
function synthKey(e) {
    if (e.key !== "v") return e.key;
    const offset = 12 * (Math.floor(e.frame * 50 / RATE) + 2);
    const bands = take.bands.slice(offset, offset + 12);
    let peak = 0;
    for (let i = 1; i < bands.length; i++) if (bands[i] > bands[peak]) peak = i;
    return "mmuuuaaaiiii"[peak];
}

function makeMix(left, right, percussionOnly = false) {
    const bank = new Map();
    const levels = { b: 0.94, g: 0.97, d: 0.75, n: 0.56, t: 0.58, k: 0.43, x: 0.59, y: 0.45, c: 0.44 };
    for (const lane of lanes) for (const e of lane) {
        // A continuous vocoder part can replace all one-shot syllables in the
        // offline mix. Keep the original lane indices and drum variations.
        if (percussionOnly && (e.key === "v" || syllables[e.key])) continue;
        const key = synthKey(e);
        const id = e.side + key + e.variant;
        if (!bank.has(id)) {
            const data = strike({ ...e, key });
            let peak = 0;
            for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
            for (let i = 0; i < data.length; i++) {
                data[i] *= Math.min(1, i / 12, (data.length - i) / 180) / peak;
            }
            bank.set(id, data);
        }
        const data = bank.get(id);
        const pan = (e.side ? 1 : -1) * ("bg".includes(e.key) ? 0.2 : 0.52) + e.x / 940;
        const gain = e.gain * (levels[e.key] || 0.79);
        const l = gain * Math.cos((pan + 1) * TAU / 8), r = gain * Math.sin((pan + 1) * TAU / 8);
        for (let i = 0, j = e.frame; i < data.length && j < LENGTH; i++, j++) {
            left[j] += l * data[i];
            right[j] += r * data[i];
        }
    }
    // A small stereo room. Two different lengths of cross-fed, damped reflections.
    let a = 0, b = 0;
    for (let i = 0; i < LENGTH; i++) {
        if (i >= 1151) a += 0.48 * (right[i - 1151] - a);
        if (i >= 877) b += 0.52 * (left[i - 877] - b);
        if (i >= 2099) a += 0.32 * left[i - 2099];
        if (i >= 1877) b += 0.37 * right[i - 1877];
        left[i] = Math.tanh(1.32 * left[i] + 0.23 * a);
        right[i] = Math.tanh(1.32 * right[i] + 0.23 * b);
    }
}

// --------------------------------------------------------------- Picture
// Each drum lives in its own local coordinates. The skin is 326 units across.
// A signed travelling wave displaces both the print and its highlights.
const skinSource = `
uniform float3 ink;
uniform float4 hit0, hit1, hit2; // local x, y, seconds since contact, strength
uniform float4 shape;            // symmetry, phase, voice, shell

float grain(float2 p) {
    float3 q = fract(p.xyx * float3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z) - .5;
}
float wave(float2 p, float4 h) {
    float d = length(p - h.xy) - h.z * 485.;
    return h.w * sin(.29*d) * exp(-.00054*d*d - 5.*h.z);
}
float band(float x, float w) { return 1. - smoothstep(w, w + 1., abs(x)); }

half4 main(float2 p) {
    float grit = grain(floor(p*1.6)) + .48*grain(floor(p*.38));
    float w = wave(p,hit0) + wave(p,hit1) + wave(p,hit2);
    float d = length(p);
    float a = atan(p.y, p.x+.0001);
    float r = d + 8.*w * (1.-smoothstep(122.,162.,d));
    float phase = shape.y;
    float bloom = hit0.w*exp(-hit0.z*7.) + .25*hit1.w*exp(-hit1.z*7.);
    float lobe = cos(a*shape.x + phase + .022*r);
    float syahi = 66. + shape.z*18. + 3.*bloom + .65*sin(7.*a) + .75*grit;
    float radius = r - syahi;
    float3 gold = float3(1.,.76,.35);
    float3 paper = float3(.995,.87,.65) - .00065*(p.y+.52*p.x)
        - float3(.06,.11,.135)*sin(.089*r + .25*lobe)
        - .21*exp(-.04*(163.-d)) + .078*grit;
    float3 charcoal = float3(.039,.035,.061) + .034*grit
        + .043*pow(.5+.5*cos(.59*r+.25*lobe),3.) + .021*ink;
    float3 color = mix(charcoal,paper,smoothstep(-1.,1.,radius));
    float patina = .5 + .5*sin(5.*a + sin(.12*r))*cos(.21*r);
    color = mix(color, float3(.13,.055,.038), .74*band(radius-4.,.64));
    color = mix(color, charcoal, .74*band(radius-8.,.16));
    color = mix(color, gold, .75*band(radius+6.,.25));
    color = mix(color, charcoal, .92*(band(d-156.,.7)+band(d-152.,.22)));
    // The petals are nested contour lines between the black patch and the binding.
    float u = (radius - 12.) / (137. - syahi);
    float curve = u + (.26 + .17*bloom) * sin(3.14159*u) * lobe;
    float line = pow(.5+.5*cos(curve*37.699), 6.);
    float inside = smoothstep(.02,.1,u) * (1.-smoothstep(.91,1.,u));
    color = mix(color, ink*.62, inside * (.09+.52*line)*(.75+.22*patina));
    color = mix(color, ink*.63, band(r-143.,1.8)*(.65+.23*cos(64.*a)));
    // For sticks turn the instrument over to its fluted wooden shell.
    float wood = .54 + .15*sin(a*32.+.6*sin(.056*r+4.*a)) + .105*grit
        + .06*sin(a*119.+.8*sin(6.*a+.09*r)) + .08*sin(a*2.);
    float3 shell = mix(float3(.53,.15,.051),ink,.4)*wood;
    shell += gold*(.37*band(r-138.,.4)+.68*band(r-147.,1.)+.49*band(r-132.,.14));
    color = mix(color,shell,shape.w);
    // Grazing light catches each crest and shades the trough behind it.
    color *= 1.-.26*smoothstep(145.,164.,d);
    color += w * (.67*gold+.39*ink) + .21*bloom*ink*exp(-abs(radius)*.034);
    return half4(clamp(color,0.,1.),1.);
}`;

const pigments = [
    { rgb: [255, 70, 34], dark: "#681320", bright: "#ff5331", light: "#ffb243" },
    { rgb: [20, 211, 190], dark: "#003441", bright: "#0ddac4", light: "#96fff1" },
];
const rgba = (c, alpha) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(alpha)})`;
const gold = [255, 197, 97], ivory = [255, 241, 186];
function line(color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
}
function circle(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
}
function ring(r, color, width, x = 0, y = 0) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    line(color, width);
}
function shading(gradient, colors) {
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    return gradient;
}
function glow(x, y, radius, rgb, opacity) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, rgba(rgb, opacity));
    g.addColorStop(0.43, rgba(rgb, opacity * 0.34));
    g.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}
const brass = ["#643511", "#ffde86", "#a05b1f", "#fff1ad", "#ac5c22", "#5f2a10", "#dc9d4e"];
let skin, disc, braid, studs, dust;
function cutPatterns() {
    skin = new RuntimeShader(skinSource);
    disc = new Path2D();
    disc.addCircle(0, 0, 163);
    braid = new Path2D();
    studs = new Path2D();
    for (let i = 0; i < 128; i++) {
        const a = TAU * i / 128, b = a + 0.048;
        braid.moveTo(168 * Math.cos(a), 168 * Math.sin(a));
        braid.quadraticCurveTo(177 * Math.cos(a), 177 * Math.sin(a), 179 * Math.cos(b), 179 * Math.sin(b));
        studs.addCircle(188 * Math.cos(a), 188 * Math.sin(a), i % 4 ? 1 : 2);
    }
    dust = [new Path2D(), new Path2D(), new Path2D()];
    for (let i = 1; i <= 2400; i++) {
        const x = Math.sin(i * 836.23) * 12892, y = Math.cos(i * 6.17) * 1527;
        dust[i % 3].addCircle(1600 * (x - Math.floor(x) - 0.5), 1350 * (y - Math.floor(y) - 0.5),
            0.36 + 0.84 * Math.sin(i * 11.13) ** 12);
    }
}

// Search by absolute sample, so a seek, a dropped frame or a different frame
// rate cannot change the choreography.
function readLane(side, sample, part) {
    const events = lanes[side];
    let lo = 0, hi = events.length;
    while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (events[m].frame <= sample) lo = m + 1;
        else hi = m;
    }
    const hit = events[lo - 1];
    const age = hit ? (sample - hit.frame) / RATE : 10;
    const power = hit ? hit.gain * Math.exp(-age * ("bg".includes(hit.key) ? 5 : 10)) : 0;
    const swap = sample >= 30 * BAR && sample < 32 * BAR;
    const counts = take ? [[7,9],[8,6],[4,8],[6,5],[8,10],[7,7]]
                        : [[8,8],[6,8],[5,5],[10,8],swap ? [5,7] : [7,5],[8,8]];
    const count = counts[part][side];
    const sticks = take ? part === 4 && side === 1 : part === 3;
    const voice = take ? part === 5 || (part === 3 && side === 1) : part === 2;
    return { side, sample, events, index: lo - 1, hit, age, power, count,
        paint: pigments[side], sign: side ? 1 : -1, bar: Math.max(0, sample / BAR), voice, sticks };
}

// On the rim each pin is an actual onset in this cycle, including the rests
// between groups. The two runners travel in opposite directions.
function rim(s) {
    const paint = s.paint;
    const metal = shading(ctx.createLinearGradient(-115, -160, 122, 159), brass);
    circle(0, 0, 201, "#0c0608");
    ring(197, metal, 4);
    ring(184, shading(ctx.createLinearGradient(0, -185, 0, 185),
        [paint.bright, paint.dark, "#160b16", paint.dark, paint.bright]), 20);
    ring(183, "#170f13", 1.5);
    ring(192, metal, 1.6);
    ctx.fillStyle = metal;
    ctx.fill(studs);
    ring(173, "#401f10", 12);
    ctx.lineWidth = 4.3;
    ctx.strokeStyle = metal;
    ctx.stroke(braid);
    ring(166, metal, 4);
    for (let i = 0; i < 16; i++) {
        ctx.save();
        ctx.rotate(i * TAU / 16);
        ctx.fillStyle = "#2c1511";
        ctx.beginPath();
        ctx.roundRect(-9, -203, 18, 35, 5);
        ctx.fill();
        ctx.fillStyle = shading(ctx.createLinearGradient(-8, 0, 8, 0), brass);
        ctx.beginPath();
        ctx.roundRect(-8, -202, 16, 33, 5);
        ctx.fill();
        circle(0, -189, 5.7, "#341a11");
        circle(0, -189, 3.9, paint.bright);
        circle(-1.3, -190.4, 1.5, "#fffac5");
        ctx.restore();
    }
}

function pins(s) {
    const cycle = Math.floor(s.bar) * BAR;
    ring(215, rgba(gold, 0.52), 0.9);
    const angle = f => -TAU * (0.25 + s.sign * (f / BAR - Math.floor(s.bar)));
    let i = Math.max(0, s.index);
    while (i > 0 && s.events[i - 1].frame >= cycle) i--;
    for (; i < s.events.length && s.events[i].frame < cycle + BAR; i++) {
        const e = s.events[i];
        if (e.frame < cycle) continue;
        const a = angle(e.frame), x = Math.cos(a) * 215, y = Math.sin(a) * 215;
        const active = e.frame <= s.sample;
        const r = e.accent ? 5.2 : 3.1;
        circle(x, y, r + 1.7, "#140a12");
        circle(x, y, r, active ? s.paint.bright : "#846038");
        circle(x - 0.4, y - 0.6, r * 0.52, active ? "#ffef9e" : "#2c1720");
    }
    const a = angle(s.sample), x = 215 * Math.cos(a), y = 215 * Math.sin(a);
    ctx.beginPath();
    ctx.arc(0, 0, 215, a + s.sign * 0.25, a, s.sign > 0);
    line("#ffdf8c", 2.2);
    glow(x, y, 23 + s.power * 18, gold, 0.84);
    circle(x, y, 4.8 + s.power * 2.3, "#fff7d2");
}

function membrane(s) {
    const { rgb } = s.paint;
    skin.setUniform("ink", rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    skin.setUniform("shape", s.count, s.sign * s.bar * 1.65, +s.voice, +s.sticks);
    for (let n = 0; n < 3; n++) {
        const e = s.events[s.index - n];
        const age = e ? (s.sample - e.frame) / RATE : 1;
        if (age > 0.85) skin.setUniform("hit" + n, 0, 0, 1, 0);
        else skin.setUniform("hit" + n, e.x, e.y, age, e.gain);
    }
    ctx.fillWithShader(skin, disc);
}

// A fan of fine threads opens furthest in the direction of each impact.
function fan(s) {
    const { bar, count, sign, paint, power, hit } = s;
    glow(0, 0, 382, paint.rgb, 0.28 + 0.22 * power);
    const angle = hit ? Math.atan2(hit.y, hit.x) : 0;
    const step = TAU / count;
    const spin = sign * (bar * 0.29 + 0.15 * Math.sin(bar * 2.1));
    const sway = 0.22 * Math.sin(bar * 3 + sign);
    for (let thread = 0; thread < 20; thread++) {
        const u = thread / 19;
        ctx.beginPath();
        for (let j = 0; j < count; j++) {
            const theta = j * step + spin;
            const pulse = power * (0.56 + 0.44 * Math.cos(theta - angle));
            const height = 282 + 42 * u + 23 * Math.sin(j * step * 3 + 4 * bar) + 96 * pulse;
            const a = theta - step * (0.56 - 0.22 * u);
            const b = theta + step * (0.56 - 0.22 * u);
            const c = theta + (u - 0.5) * step * 0.73 + sway;
            const d = step * (0.27 + u * 0.36);
            ctx.moveTo(185 * Math.cos(a), 185 * Math.sin(a));
            ctx.bezierCurveTo(height * Math.cos(a), height * Math.sin(a),
                height * Math.cos(c + d), height * Math.sin(c + d), 192 * Math.cos(b), 192 * Math.sin(b));
            ctx.moveTo(185 * Math.cos(b), 185 * Math.sin(b));
            ctx.bezierCurveTo(height * Math.cos(b), height * Math.sin(b),
                height * Math.cos(c - d), height * Math.sin(c - d), 192 * Math.cos(a), 192 * Math.sin(a));
        }
        line(thread % 9 === 0 ? rgba(gold, 0.58) : rgba(paint.rgb, 0.27 + 0.25 * power), thread % 9 ? 0.78 : 1);
    }
}

// Lace the players together. Coincident attacks tighten both sets of strings.
function threads(left, right, together) {
    const bar = left.bar;
    for (const s of [left, right]) {
        const bend = s.sign * (60 + 44 * Math.sin(bar * 2.1) + 80 * s.power);
        const h = 310 - 120 * together;
        for (let j = 0; j < 27; j++) {
            const u = j / 26, a = bend + Math.sin(bar * 2.4 + u * 3.1) * 61;
            const b = h * (0.44 + 0.78 * u);
            ctx.beginPath();
            ctx.moveTo(-840, a * 1.6);
            ctx.bezierCurveTo(-530, -a * 4, -235, b * s.sign, 0, a * (1 - 2 * u));
            ctx.bezierCurveTo(235, -b * s.sign, 530, a * 4, 840, -a * 1.6);
            line(j % 9 === 0 ? rgba(ivory, 0.48) : rgba(s.paint.rgb, 0.24 + 0.18 * u), 0.9);
        }
    }
    if (together > 0.01) {
        const k = clamp(together);
        glow(0, 0, 175, gold, k * 0.85);
        ring(12 + 132 * (1 - k), rgba(gold, k), 1.9);
        ring(10 + 100 * (1 - k), rgba(ivory, k), 1);
        ctx.save();
        ctx.scale(0.38, 1);
        glow(0, 0, 176 * k, ivory, 0.82 * k);
        for (let i = 0; i < 8; i++) {
            ctx.rotate(TAU / 8);
            ctx.beginPath();
            ctx.moveTo(-9 * k, 0);
            ctx.lineTo(0, (i % 2 ? 46 : 97) * k);
            ctx.lineTo(9 * k, 0);
            ctx.fillStyle = rgba(ivory, Math.sqrt(k));
            ctx.fill();
        }
        ctx.restore();
    }
}

function sparks(s) {
    // Retain more than one burst during flurries. Everything has an analytic
    // position and lifetime, including the little ballistic arcs of the flecks.
    for (let n = s.index; n >= 0; n--) {
        const e = s.events[n], age = (s.sample - e.frame) / RATE;
        if (age > 0.55) break;
        const u = age / 0.55, k = (1 - u) ** 2 * e.gain;
        ctx.save();
        ctx.translate(e.x, e.y);
        if (age < 0.28) {
            const radius = 6 + Math.sqrt(age) * 169 * e.gain;
            ring(radius, rgba([59, 19, 13], k * 0.5), k * 5);
            ring(radius, rgba(ivory, k), k * 2.6);
            if (age < 0.115) glow(0, 0, radius * 1.42, ivory, (1 - age / 0.115) * 0.9);
        }
        ctx.beginPath();
        for (let j = 0; j < (e.accent ? 32 : 15); j++) {
            const a = j * 2.4 + n * 1.312;
            const velocity = (160 + 490 * Math.sin(j * 351 + n) ** 2) * e.gain;
            const d = 6 + velocity * age * (1 - 0.32 * u);
            const x = d * Math.cos(a), y = d * Math.sin(a) + 190 * age ** 2;
            ctx.moveTo(x, y);
            ctx.lineTo(x + (3 + 8 * k) * Math.cos(a), y + (3 + 8 * k) * Math.sin(a));
        }
        line(rgba(s.paint.rgb, k * 0.93), 1 + 3.3 * k);
        line(rgba(ivory, k), 0.42 + 1.4 * k);
        ctx.restore();
    }
}

// A bead follows the actual gaps in its part. The out-and-back height curve
// is ballistic with zero height at both samples, even when the rhythm changes.
function beadAt(s, sample) {
    let index = s.index;
    while (index >= 0 && sample < s.events[index].frame) index--;
    const a = s.events[index], b = s.events[index + 1];
    if (!a) return { x: b.x, y: b.y, h: 0, opacity: 0 };
    const gap = b ? (b.frame - a.frame) / RATE : Infinity;
    const t = (sample - a.frame) / RATE;
    if (gap > 0.77) {
        const distance = Math.min(t, gap - t), e = t < gap / 2 ? a : b;
        return { x: e.x, y: e.y, h: clamp(distance * 3.2) * 84, opacity: clamp(1 - distance * 3.4) };
    }
    const u = clamp(t / gap);
    const h = (25 + Math.min(85, gap * 164)) * 4 * u * (1 - u);
    return { x: mix(a.x, b.x, smooth(u)), y: mix(a.y, b.y, smooth(u)), h, opacity: 1 };
}
function stick(s, tip) {
    ctx.save();
    const { paint, sign } = s;
    const end = Math.atan2(-300 - tip.y, 420 * sign - tip.x);
    ctx.translate(tip.x, tip.y - tip.h * 0.5);
    ctx.rotate(end - sign * tip.h * 0.0025);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(480, -17);
    ctx.lineTo(480, 17);
    ctx.lineTo(0, 7);
    ctx.closePath();
    ctx.fillStyle = shading(ctx.createLinearGradient(0, -11, 0, 11),
        ["#733112", "#ffdc93", "#fff0cd", "#cd8644", "#64321b"]);
    ctx.fill();
    circle(0, 0, 8, paint.bright);
    for (const band of [10, 17, 41, 114, 121, 144, 151]) {
        const h = 7 + band / 48;
        ctx.fillStyle = shading(ctx.createLinearGradient(0, -h, 0, h), [paint.dark, paint.bright, paint.dark]);
        ctx.fillRect(band, -h, band === 17 || band === 121 ? 20 : 3, 2 * h);
    }
    ctx.restore();
}

function striker(s) {
    const { hit, paint } = s;
    if (!hit || syllables[hit.key] || hit.key === "c" || hit.key === "v") return;
    const p = beadAt(s, s.sample);
    if (p.opacity <= 0) return;
    ctx.save();
    ctx.globalAlpha = p.opacity;
    glow(p.x + p.h * 0.16, p.y + 4, 24 + p.h * 0.32, [13, 5, 12], 0.91 - p.h * 0.006);
    if (s.sticks) {
        stick(s, p);
    } else {
        const x = p.x, y = p.y - p.h, r = 12.2 + p.h * 0.094;
        // Draw a short tapered ribbon through past positions in score time.
        const tail = [];
        for (let j = 0; j <= 13; j++) {
            const q = beadAt(s, s.sample - j * 0.009 * RATE);
            if (q.opacity < 0.12) break;
            tail.push(q);
        }
        for (let j = tail.length - 1; j > 0; j--) {
            const a = tail[j], b = tail[j-1], k = 1 - j / 14;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y - a.h);
            ctx.lineTo(b.x, b.y - b.h);
            line(rgba(paint.rgb, 0.81 * k), 16 * k);
            line(rgba(ivory, 0.87 * k), 4 * k);
        }
        glow(x, y, r * 2.4, paint.rgb, 0.39);
        const glass = shading(ctx.createRadialGradient(x-r*0.34, y-r*0.42, 0, x, y, r),
            ["#fffad1", paint.light, paint.bright, paint.dark, "#200f15"]);
        circle(x, y, r, glass);
        ring(r, "#ffe4a3", 1.45, x, y);
        circle(x - r * 0.34, y - r * 0.48, r * 0.15, "#fffdef");
    }
    ctx.restore();
}

// Interpolate twelve bands from the isolated vocal when available. Older
// scores carry a 50 Hz analysis of the whole mix.
function voicePrint(s) {
    const vocal = take.vocalBands;
    const bands = vocal ? vocal.data : take.bands;
    const position = vocal ? (s.sample - vocal.start) / vocal.hop : Math.max(0, s.sample * 50 / RATE);
    if (position < 0 || position * 12 >= bands.length) return;
    const offset = 12 * Math.floor(position);
    const levels = [];
    for (let i = 0; i < 12; i++) {
        const a = parseInt(bands[offset + i], 16) || 0;
        const b = parseInt(bands[offset + i + 12], 16) || 0;
        levels.push(mix(a, b, position % 1) / 15);
    }
    const strength = vocal ? Math.max(...levels) : s.power;
    if (vocal && strength < 0.07) return;
    ctx.save();
    if (vocal) ctx.globalAlpha = smooth(strength * 1.7);
    ctx.rotate(s.sign * (s.bar * 0.69 + 0.18 * s.power));
    for (let j = 0; j < 7; j++) {
        ctx.beginPath();
        for (let k = 0; k < 48; k++) {
            const i = k % 24;
            const a = k * TAU / 48;
            const value = levels[i < 12 ? i : 23 - i];
            const r = 8 + 4.7 * j + value * (12 + 3 * j) + 7 * strength;
            if (k === 0) ctx.moveTo(r, 0);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        line(rgba(j === 6 ? gold : s.paint.rgb, 0.44 + strength * 0.5), j === 6 ? 1.5 : 1);
    }
    ctx.restore();
}
function chant(s) {
    if (take && !take.vocalBands && s.voice && s.hit?.key === "v") voicePrint(s);
    if (!s.hit || s.age > 0.45) return;
    const text = syllables[s.hit.key], clap = s.hit.key === "c";
    if (!text && !clap) return;
    ctx.save();
    ctx.globalAlpha = clamp((0.45 - s.age) * 4);
    const scale = 1 + 0.16 * s.power;
    ctx.scale(scale, scale);
    if (text) {
        circle(0, 0, 55, "#120f1c");
        ctx.textAlign = "center";
        ctx.font = (text.length === 3 ? "39" : "52") + "px Georgia";
        ctx.fillStyle = "#ffedb4";
        ctx.fillText(text, 0, text.length === 3 ? 14 : 18);
    } else {
        // A clap opens out into two crescents.
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.scale(side, 1);
            ctx.translate(4 + 32 * (1 - s.power), 0);
            ctx.beginPath();
            ctx.arc(0, 0, 29, -1.5, 1.5);
            ctx.quadraticCurveTo(15, 0, 2, -29);
            ctx.fillStyle = s.paint.light;
            ctx.fill();
            ctx.restore();
        }
    }
    ctx.restore();
}

// Let the next strikes fall down five strings in turn. Each light reaches
// its pendant at the same sample that the corresponding drumhead moves.
function pendants(s) {
    ctx.save();
    ctx.translate(565 * s.sign, -450);
    glow(0, 160, 290, s.paint.rgb, 0.065 + 0.07 * s.power);
    for (let j = 0; j < 5; j++) {
        const x = (j - 2) * 47;
        const y = [147, 229, 318, 229, 147][j];
        const i = s.index - (s.index + 5 - j) % 5;
        const age = i < 0 ? 10 : (s.sample - s.events[i].frame) / RATE;
        const k = i < 0 ? 0 : s.events[i].gain * Math.exp(-age * 7);
        ctx.beginPath();
        ctx.moveTo(x, -240);
        ctx.lineTo(x, y);
        line(rgba(gold, 0.36 + k * 0.45), 0.9);
        for (let n = i + 5; n < s.events.length; n += 5) {
            const until = (s.events[n].frame - s.sample) / RATE;
            if (until > 1.25) break;
            const p = y - until * 320;
            glow(x, p, 25, s.paint.rgb, 0.52);
            circle(x, p, 2 + 2 * s.events[n].gain, s.paint.light);
        }
        glow(x, y, 47 + 70 * k, s.paint.rgb, 0.23 + 0.58 * k);
        ctx.beginPath();
        ctx.moveTo(x, y - 24);
        ctx.quadraticCurveTo(x, y - 6, x + 10, y);
        ctx.quadraticCurveTo(x, y + 6, x, y + 24);
        ctx.quadraticCurveTo(x, y + 6, x - 10, y);
        ctx.quadraticCurveTo(x, y - 6, x, y - 24);
        line(rgba(gold, 0.58 + k), 1);
        circle(x, y - 30, 2, rgba(gold, 0.68));
        circle(x, y + 30, 2, rgba(gold, 0.68));
        circle(x, y, 3.2 + 3 * k, s.paint.light);
        ring(8 + 28 * (1 - clamp(k)), rgba(ivory, k), 1.2, x, y);
    }
    ctx.restore();
}

// Keep the entire 16:9 image clear of the animated rims. In an offline pass
// the same opening receives the source frames at (320, 32) on a 1440x900 stage.
function filmScreen(frame) {
    ctx.save();
    ctx.translate(0, -193);
    ctx.fillStyle = "#0b0812";
    ctx.fillRect(-411, -236, 822, 472);
    ctx.strokeStyle = shading(ctx.createLinearGradient(-416, -235, 416, 235), brass);
    for (const d of [3, 9]) {
        ctx.lineWidth = d === 3 ? 2 : 1;
        ctx.strokeRect(-400 - d, -225 - d, 800 + 2*d, 450 + 2*d);
    }
    for (const x of [-406, 406]) for (const y of [-231, 231]) {
        circle(x, y, 5, "#412618");
        ring(5, rgba(gold, 0.85), 1, x, y);
        circle(x, y, 2.6, "#ffe4a3");
    }
    if (frame) ctx.drawImage(frame, -400, -225, 800, 450);
    ctx.restore();
}

// Close-ups, a two-shot, and a cut back to the soloists before the cadence.
// The camera and the pitch of each instrument stay on the same side of the stage.
function paintStage(sample, waiting = false, film = false, frame = null) {
    const { width, height } = canvas;
    const bar = sample / BAR;
    let part = 0;
    while (part + 1 < cues.length && sample >= cues[part+1]) part++;
    const players = [0, 1].map(side => readLane(side, waiting ? sample - 1 : sample, part));
    const [left, right] = players;
    const both = left.hit && right.hit && left.hit.frame === right.hit.frame;
    const together = both ? Math.min(left.power, right.power) : 0;
    const seconds = sample / RATE;
    const focus = film ? -1 : take ? (sample < lanes[1][0].frame ? 0 : -1)
        : bar < 2 ? Math.floor(bar) : bar >= 34 && bar < 35 ? Math.floor((bar - 34) * 2) : -1;
    const scale = film ? Math.min(width / 1440, height / 900)
        : focus >= 0 ? Math.min(width / 583, height / 549) : Math.min(width / 1030, height / 604);
    ctx.fillStyle = "#0b0812";
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.lineJoin = ctx.lineCap = "round";
    for (let i = 0; i < dust.length; i++) {
        ctx.save();
        ctx.rotate(0.014 * bar * (1 - i));
        ctx.fillStyle = rgba(i === 1 ? ivory : gold, 0.24 + 0.12 * Math.sin(bar * 3 + 2 * i));
        ctx.fill(dust[i]);
        ctx.restore();
    }
    ctx.save();
    if (film) {
        players.forEach(pendants);
        ctx.translate(0, 173);
        ctx.scale(1, 0.74);
    }
    threads(left, right, together);
    ctx.restore();
    for (const s of players) {
        if (focus >= 0 && s.side !== focus) continue;
        const solo = focus >= 0;
        const tilt = [0.03, 0.11, 0, 0.055, 0.155, 0][part] * Math.sin(bar * Math.PI / 3);
        const lead = take ? 0 : bar >= 14 && bar < 18 ? (Math.floor(bar) % 2 === s.side ? 1 : -1) : 0;
        const x = film ? 494 * s.sign : solo ? 0 : (241 - 31 * lead) * s.sign;
        const y = film ? 224 : solo ? 0 : 235 * tilt * s.sign;
        const zoom = take ? 1.16 - 0.12 * smooth(seconds / 7.3) : 1.08 + 0.09 * (bar % 1);
        const size = (film ? 0.91 : solo ? zoom : 1 + lead * 0.15) + s.power * 0.029;
        s.x = x;
        s.y = y;
        s.size = size;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(size, size);
        fan(s);
        ctx.restore();
    }
    for (const s of players) {
        if (!s.size) continue;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.scale(s.size, s.size);
        rim(s);
        membrane(s);
        // A voice can sound at the same time as the stick or drum.
        if (take?.vocalBands && (s.side === 1 || s.hit?.key === "v")) voicePrint(s);
        pins(s);
        sparks(s);
        striker(s);
        chant(s);
        ctx.restore();
    }
    if (film) {
        filmScreen(frame);
        if (take.synth && !globalThis.rimToRimCapture) ctx.translate(0, -16);
        ctx.textAlign = "center";
        // The opening shots already carry the title.
        const title = smooth((seconds - 19) / 1.3);
        ctx.fillStyle = rgba(ivory, title);
        ctx.font = "48px Georgia";
        ctx.fillText(take.title, 0, 350);
        ctx.fillStyle = rgba(gold, 0.9);
        ctx.font = (25 - 6 * title) + "px Georgia";
        ctx.fillText("BC Manjunath   ·   Prathap Ramachandra", 0, 360 + 32 * title);
    }
    ctx.restore();
    if (take && !film && seconds < 2.42) {
        const fade = smooth((2.42 - seconds) / 0.57);
        const size = Math.min(width / 960, height / 600);
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(size, size);
        ctx.fillStyle = rgba([11, 8, 18], 0.83 * fade);
        ctx.fillRect(-width / size, -height / size, 2 * width / size, 2 * height / size);
        ctx.textAlign = "center";
        ctx.fillStyle = rgba(ivory, fade);
        ctx.font = "57px Georgia";
        ctx.fillText(take.title, 0, 3);
        ctx.fillStyle = rgba(gold, fade);
        ctx.font = "17px Georgia";
        ctx.fillText("BC Manjunath   ·   Prathap Ramachandra", 0, 47);
        ctx.restore();
    }
    const fade = take ? (seconds - 196.32) / 1.1 : (bar - 40.28) / 0.71;
    if (fade > 0) {
        ctx.fillStyle = rgba([11, 8, 18], smooth(fade));
        ctx.fillRect(0, 0, width, height);
    }
}

// --------------------------------------------------------------- Crossfader
// Balance the measured 0.8 LU loudness difference and reserve headroom for
// coincident peaks. Both tracks always run, including at the two hard stops.
function blendGains(x) {
    const angle = clamp(x) * Math.PI / 2;
    return [0.711 * Math.sin(angle), x >= 1 ? 0 : 0.78 * Math.cos(angle)];
}

function faderLayout() {
    const scale = Math.min(canvas.width / 1440, canvas.height / 900);
    return { x: canvas.width / 2, y: canvas.height - 32 * scale, scale };
}

function drawFader(value, dragging, muted) {
    const { x, y, scale } = faderLayout();
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.roundRect(-230, -22, 460, 44, 22);
    ctx.fillStyle = "rgba(11,8,18,0.91)";
    ctx.fill();
    line(rgba(gold, dragging ? 0.88 : 0.42), 1.1);
    ctx.textAlign = "center";
    ctx.font = "bold 15px Georgia";
    if (muted) ctx.globalAlpha = 0.55;
    for (const side of [-1, 1]) {
        const paint = pigments[side < 0 ? 0 : 1];
        const amount = side < 0 ? 1 - value : value;
        ctx.fillStyle = amount > 0 ? paint.light : "#c1ac96";
        ctx.fillText(side < 0 ? "SYNTH" : "VIDEO", side * 177, 5);
    }
    ctx.fillStyle = shading(ctx.createLinearGradient(-126, 0, 126, 0),
        ["#f67043", "#f9da92", "#44d9c6"]);
    ctx.fillRect(-126, -1.5, 252, 3);
    for (let i = -5; i <= 5; i++) {
        const h = i === 0 ? 9 : i % 5 === 0 ? 7 : 4;
        ctx.fillRect(i * 25.2 - 0.75, -h, 1.5, h * 2);
    }
    const thumb = 252 * value - 126;
    glow(thumb, 0, dragging ? 38 : 24, gold, 0.5);
    ctx.translate(thumb, 0);
    ctx.beginPath();
    ctx.roundRect(-9, -15, 18, 30, 5);
    ctx.fillStyle = shading(ctx.createLinearGradient(-9, 0, 9, 0), brass);
    ctx.fill();
    line("#ffedb4", 1.2);
    ctx.fillStyle = "#4c2411";
    ctx.fillRect(-1.5, -11, 3, 22);
    ctx.restore();
}

function makeFader(initialMix) {
    const param = mgfx.param("crossfade", { default: initialMix, min: 0, max: 1 });
    let visible = true, dragging = false;
    function drag(e) {
        if (!dragging) return;
        const { x, scale } = faderLayout();
        const next = clamp(0.5 + (e.clientX - x) / (252 * scale));
        param.value = Math.abs(next - 0.5) < 0.015 ? 0.5 : next;
    }
    canvas.addEventListener("mousedown", e => {
        if (!visible || e.button !== 0) return;
        const { x, y, scale } = faderLayout();
        if (Math.abs(e.clientX - x) > 230 * scale || Math.abs(e.clientY - y) > 22 * scale) return;
        dragging = true;
        drag(e);
    });
    canvas.addEventListener("mousemove", drag);
    canvas.addEventListener("mouseup", e => { drag(e); dragging = false; });
    canvas.addEventListener("keydown", e => {
        const key = e.key.toLowerCase();
        if (key === "f" && !e.repeat) {
            visible = !visible;
            dragging = false;
        }
        if (key === "arrowleft" || key === "arrowright") {
            visible = true;
            const step = key === "arrowright" ? 1 : -1;
            param.value = clamp((Math.round(param.value * 20) + step) / 20);
        }
    });
    return {
        get value() { return param.value; },
        draw(muted) { if (visible) drawFader(param.value, dragging, muted); }
    };
}

// --------------------------------------------------------------- Transport
async function loadStem(audio, path) {
    const file = await fetch(path);
    const buffer = await audio.decodeAudioData(await file.arrayBuffer());
    if (buffer.length !== LENGTH || buffer.sampleRate !== RATE || buffer.numberOfChannels !== 2)
        throw Error(path + " and the timing map do not match.");
    return buffer;
}

function cueSource(audio, buffer, frame) {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    if (frame) {
        // Native loops repeat from the source offset. Rotate both tracks by
        // exactly the same sample count so they wrap to the start together.
        source.buffer = audio.createBuffer(2, LENGTH, RATE);
        for (let i = 0; i < 2; i++) {
            const input = buffer.getChannelData(i), out = source.buffer.getChannelData(i);
            out.set(input.subarray(frame));
            out.set(input.subarray(0, frame), LENGTH - frame);
        }
    }
    source.loop = true;
    return source;
}

function run() {
    window.title = take ? take.title + " • Rim to Rim" : "Rim to Rim";
    const capture = globalThis.rimToRimCapture;
    let movie, showFilm = capture === "film";
    if (take?.video && !capture && typeof VideoPlayer !== "undefined") {
        movie = new VideoPlayer();
        if (movie.open(take.video, false)) {
            // Play the matching WAV through the mixer. Never double the sound
            // with the player's own audio track.
            movie.setVolume(0);
            showFilm = true;
        } else {
            console.warn(movie.error);
            movie = null;
        }
    }
    const audition = globalThis.rimToRimAudition;
    const fader = take?.synth && !capture ? makeFader(audition?.mix ?? 1) : null;
    const volume = mgfx.param("volume", { default: 0.8, min: 0, max: 1 });
    const delay = mgfx.param("visualDelay", { default: 28, min: 0, max: 250 });
    mgfx.params.visible = false;
    cutPatterns();

    let ac, buses, buffers, paused = false, muted = false;
    let origin = 0, cue = 0, position = 0, lastMs = 0;
    let pendingSeek = false, retryAt = 0, driftSince;
    let lastMix, lastLevel;
    function updateMix(initial = false) {
        const balance = fader?.value, level = muted ? 0 : volume.value;
        if (!initial && lastMix === balance && lastLevel === level) return;
        lastMix = balance;
        lastLevel = level;
        const gains = fader ? blendGains(balance) : [1];
        const now = ac.currentTime;
        buses.forEach((bus, i) => {
            const value = level * gains[i];
            if (initial) bus.gain.value = value;
            else bus.gain.setTargetAtTime(value, now, 0.006);
        });
    }
    function start(frame) {
        cue = position = frame;
        paused = false;
        if (movie) {
            movie.pause();
            pendingSeek = true;
        }
        if (typeof AudioContext === "undefined" || capture) return;
        if (ac) ac.close().catch(() => {});
        buses = null;
        const audio = ac = new AudioContext();
        audio.resume().then(async () => {
            if (audio !== ac) return;
            if (!buffers) {
                if (take) {
                    const paths = fader ? [take.audio, take.synth] : [take.audio];
                    const decoded = await Promise.all(paths.map(path => loadStem(audio, path)));
                    if (audio !== ac) return;
                    buffers = decoded;
                } else {
                    const recording = audio.createBuffer(2, LENGTH, RATE);
                    makeMix(recording.getChannelData(0), recording.getChannelData(1));
                    buffers = [recording];
                }
            }
            const sources = buffers.map(buffer => cueSource(audio, buffer, cue));
            buses = sources.map(source => {
                const gain = audio.createGain();
                source.connect(gain).connect(audio.destination);
                return gain;
            });
            updateMix(true);
            origin = audio.currentTime + (movie ? 0.22 : 0.12);
            for (const source of sources) source.start(origin);
        }, () => {
            // No audio device during raster rendering. Use virtual time below.
            if (ac === audio) ac = null;
        });
    }

    // The audio graph owns time. Let the silent decoder run freely between
    // cues, correcting drift only after the previous seek has had time to land.
    function updateFilm(ms, sample, waiting) {
        movie.update();
        if (movie.error) {
            console.warn(movie.error);
            movie.close();
            movie = null;
            showFilm = false;
            return;
        }
        if (!movie.duration) return;
        const time = sample / RATE;
        const drift = Math.abs(movie.position - time);
        // A single audio device update can span several display refreshes.
        // Ignore a brief discrepancy, but always handle a cue or wrap immediately.
        if (drift <= 0.04) driftSince = undefined;
        else if (driftSince === undefined) driftSince = ms;
        if (pendingSeek || drift > 1 || (ms >= retryAt && driftSince !== undefined && ms - driftSince > 80)) {
            // Allow half a film frame for decoding a running seek. During a cue
            // the audio pre-roll gives the player time to fetch the exact frame.
            const lead = paused || waiting ? 0 : 0.020;
            pendingSeek = !movie.seek(Math.min(time + lead, movie.duration));
            driftSince = undefined;
            retryAt = ms + 500;
        }
        if (paused || waiting) {
            if (!movie.paused) movie.pause();
        } else if (movie.paused && !movie.ended) movie.play();
    }

    function draw(ms) {
        const waiting = ac && (!buses || ac.currentTime < origin + delay.value / 1000);
        if (buses) updateMix();
        if (!paused) {
            if (ac && buses) {
                const elapsed = Math.max(0, ac.currentTime - origin - delay.value / 1000);
                position = cue + Math.round(elapsed * RATE);
            } else if (!ac) {
                position += (ms - lastMs) * RATE / 1000;
            }
        }
        lastMs = ms;
        const sample = Math.round(position) % LENGTH;
        if (movie) updateFilm(ms, sample, waiting);
        paintStage(sample, waiting, showFilm, movie?.frame.complete ? movie.frame : null);
        if (fader) fader.draw(muted);
        requestAnimationFrame(draw);
    }

    canvas.addEventListener("keydown", e => {
        if (e.repeat) return;
        const key = e.key.toLowerCase();
        if (key === " ") {
            paused = !paused;
            if (ac) (paused ? ac.suspend() : ac.resume()).catch(() => {});
        } else if (key === "r") start(0);
        else if (/^[1-6]$/.test(key)) start(cues[Number(key) - 1]);
        else if (key === "m") muted = !muted;
        else if (key === "v" && movie) showFilm = !showFilm;
        else if (key === "p") mgfx.params.visible = !mgfx.params.visible;
        else if (key === "escape") window.close();
    });
    start(cues[(audition?.section ?? 1) - 1] ?? 0);
    requestAnimationFrame(draw);
}

if (typeof mgfx !== "undefined") {
    run();
} else if (typeof process !== "undefined" && process.argv.includes("--pcm")) {
    // For muxing with silent mgfx renders. Stereo 48 kHz, interleaved float32.
    const l = new Float32Array(LENGTH), r = new Float32Array(LENGTH);
    makeMix(l, r, process.argv.includes("--percussion"));
    const pcm = new Float32Array(2 * LENGTH);
    for (let i = 0; i < LENGTH; i++) {
        pcm[i * 2] = l[i];
        pcm[i * 2 + 1] = r[i];
    }
    process.stdout.write(new Uint8Array(pcm.buffer));
}
