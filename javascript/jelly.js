// Jelly | WebGPU + Web Audio synthesizer
// mgfx run javascript/jelly.js --watch
// Drag a dial up/right or scroll to turn it. Shift for fine control, double-click to reset.
// Play with the mouse or A W S E D F T G Y H U J K O L P ; '  |  Z/X shift octave.
// Stretch the case sideways to bend pitch, up/down to brighten/darken the sound.
// Left/right change patch. Space toggles Hold. Esc clears notes and echoes.

window.title = "Jelly";
window.width = 1200;
window.height = 760;

const labels = ["Bounce", "Attack", "Release", "Tone", "Wobble", "Echo"];
const patches = [
    ["Bubblegum", .62, .16, .56, .56, .38, .43],
    ["Peach Pop", .84, .03, .17, .77, .17, .22],
    ["Sea Foam", .17, .67, .81, .43, .49, .72],
    ["Grape Jam", .46, .25, .54, .24, .87, .17],
    ["Lemonade", .35, .08, .43, .82, .54, .65],
    ["Sugar Rush", .97, .09, .27, .95, .68, .34],
    ["Melon Dew", .23, .48, .67, .56, .17, .37],
    ["Night Swim", .08, .82, .92, .21, .56, .86],
];
const attackTime = x => .003 * 2**(8*x);
const releaseTime = x => .05 * 2**(6*x);
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const knobX = i => 195 + 162 * i;
const buttons = [[413, 148], [773, 148], [864, 146], [978, 146], [1056, 146]];
const whites = [0,2,4,5,7,9,11,12,14,16,17,19,21,23,24];
const blacks = [1,3,-1,6,8,10,-1,13,15,-1,18,20,22,-1];
const keyMap = "awsedftgyhujkolp;'";
let patch = 0, octave = 0, hold = false, time = 0, phase = 0;
const dials = patches[0].slice(1).map(value => ({
    value, turn: {x: value, v: 0}, rim: {x: value, v: 0}, hot: 0,
}));
const held = new Set(), pitchBySource = new Map(), sustained = new Set();
const motion = Array.from({length: 36}, () => ({x: 0, v: 0}));
let hover = null, drag = null, lastClick = null, fine = false, readout = -1, until = 0;
// The base sticks to the table. The mass above it can lean, compress,
// and stretch at the point where the user grabs the gel.
const squash = {x: 0, v: 0}, lean = {x: 0, v: 0};
const pullX = {x: 0, v: 0}, pullY = {x: 0, v: 0};
let grip = [600, 360];
function spring(m, target, stiffness, damping, dt) {
    const n = Math.ceil(dt * 150);
    for (let j = 0; j < n; ++j) {
        m.v += ((target - m.x) * stiffness - damping * m.v) * dt/n;
        m.x += m.v * dt/n;
    }
}
function nudge(x, strength) {
    squash.v = clamp(squash.v + 215*strength, -300, 360);
    lean.v = clamp(lean.v + (x-600)*.48*strength, -340, 340);
}
function settle(dt) {
    const grabbing = drag?.type === "case";
    spring(squash, grabbing ? 10 : 0, 248, 8.8, dt);
    spring(lean, grabbing ? drag.dx*.30 : 0, 156, 7.4, dt);
    spring(pullX, grabbing ? drag.dx : 0, grabbing ? 590 : 305, grabbing ? 27 : 10, dt);
    spring(pullY, grabbing ? drag.dy + 9 : 0, grabbing ? 590 : 305, grabbing ? 27 : 10, dt);
    // Follow the actual gel, including the spring-back after letting go.
    const bend = Math.round(pullX.x*10)/270, pressure = -Math.round(pullY.x*10)/580;
    if (bend !== lastBend || pressure !== lastPressure) {
        synth?.port.postMessage({stretch: [bend, pressure]});
        lastBend = bend;
        lastPressure = pressure;
    }
}

// Gradually stiffen long stretches so the case stays in the window.
function limitStretch(d) {
    const excess = Math.max(0, Math.abs(d)-25);
    return d - Math.sign(d)*excess*excess/(21+excess);
}
// Same inverse deformation as restPosition() in WGSL, used for hit testing.
function rest(x, y) {
    const h = clamp((698-y)/644);
    const spread = squash.x*h*(2.5-2*h)*(x-600)/535;
    const weight = Math.exp(-(((x-grip[0])/192)**2 + ((y-grip[1])/165)**2));
    return [x - limitStretch(spread + lean.x*h*h + pullX.x*weight),
            y - limitStretch(squash.x*h + pullY.x*weight)];
}
function surfacePoint(x, y) {
    let a = x, b = y;
    for (let i = 0; i < 4; i++) {
        const [u,v] = rest(a,b);
        a += x-u;
        b += y-v;
    }
    return [a,b];
}
const names = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
function activeNotes() {
    return new Set([...sustained, ...pitchBySource.values()]);
}
function noteText() {
    const notes = [...activeNotes()].sort((a,b) => a-b);
    const chord = notes.slice(0, 4).map(n => names[n%12] + (4 + octave + Math.floor(n/12)));
    return chord.join("  ") + (notes.length > 4 ? " +" : "");
}

function hit(x, y) {
    for (let i = 0; i < buttons.length; ++i) {
        const [cx, cy] = buttons[i];
        if (Math.hypot(x - cx, y - cy) < 33) return {type: "button", i};
    }
    for (let i = 0; i < dials.length; ++i)
        if (Math.hypot(x - knobX(i), y - 282) < 68) return {type: "dial", i};
    if (y >= 393 && y < 629 && x >= 117 && x < 1083) {
        const u = (x - 117) / 64.4;
        const black = blacks[Math.round(u) - 1];
        if (y < 534 && Math.abs(u - Math.round(u)) < .327 && black >= 0)
            return {type: "key", i: black};
        return {type: "key", i: whites[Math.floor(u)]};
    }
    return null;
}

function play(source, note) {
    const old = pitchBySource.get(source);
    if (old === note) return;
    if (old !== undefined && hold) sustained.add(old);
    pitchBySource.delete(source);
    if (note !== undefined) pitchBySource.set(source, note);
    sendKeys(note);
    if (note === undefined) return;
    motion[note].v = 18;
    const white = whites.indexOf(note);
    nudge(117 + 64.4 * (white >= 0 ? white + .5 : blacks.indexOf(note) + 1), .63);
}

function press(i) {
    motion[i + 31].v = 23;
    nudge(buttons[i][0], 1);
    if (i < 2) {
        patch = (patch + (i ? 1 : -1) + patches.length) % patches.length;
        for (let k = 0; k < dials.length; ++k) {
            dials[k].value = patches[patch][1+k];
            motion[25+k].v = 10;
        }
        lastClick = null;
        until = 0;
        sendPatch();
    } else if (i < 4) {
        octave = clamp(octave + (i === 3 ? 1 : -1), -3, 3);
        sendKeys();
    } else {
        hold = !hold;
        sustained.clear();
        sendKeys();
    }
}

function adjust(i, value, direct = false) {
    const dial = dials[i];
    dial.value = clamp(value);
    if (direct) {
        dial.turn.x = dial.value;
        dial.turn.v = 0;
    }
    readout = i;
    until = time + 1.1;
    sendPatch();
}

function animateDial(i, pressed, over, dt) {
    const dial = dials[i], cap = motion[25+i];
    dial.hot += (Number(over || pressed) - dial.hot) * (1-Math.exp(-dt*19));
    spring(cap, pressed ? .76 : -.19*dial.hot, pressed ? 660 : 395, pressed ? 21 : 12, dt);

    // Drags set the pointer directly. Ease wheel steps, resets and patch
    // changes, then let the softer rim trail and rebound independently.
    spring(dial.turn, dial.value, 1156, 68, dt);
    spring(dial.rim, dial.turn.x, 310, 13, dt);
    const twist = Math.tanh(7*(dial.turn.x - dial.rim.x));
    return [cap.x, dial.hot, dial.turn.x, twist];
}

function setHover(target) {
    if (drag && drag.type !== "dial" && target?.type === "dial") target = null;
    if (hover?.type !== target?.type)
        setCursor(target?.type === "dial" ? "ns-resize" : "default");
    hover = target;
}

function point(e) {
    const s = Math.min(canvas.width / 1200, canvas.height / 760);
    return [(e.clientX - canvas.width / 2) / s + 600, (e.clientY - canvas.height / 2) / s + 380];
}
canvas.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const [x, y] = point(e);
    setHover(hit(...rest(x, y)));
    const previous = lastClick;
    lastClick = null;
    if (!hover) {
        const [a,b] = rest(x,y);
        if (Math.hypot(Math.max(0, Math.abs(a-600)-450), Math.max(0, Math.abs(b-376)-236)) < 86) {
            grip = [x, y];
            drag = {type: "case", x, y, dx: 0, dy: 0};
            pullX.x = pullX.v = pullY.x = 0;
            pullY.v = 155;
            nudge(x, 1.4);
        }
        return;
    }
    const {type, i} = hover;
    drag = {...hover, x, y};
    if (type === "button") press(i);
    if (type === "key") play("mouse", i);
    if (type === "dial") {
        drag.at = performance.now();
        drag.reset = previous?.i === i && drag.at - previous.at < 350 &&
            Math.hypot(x-previous.x, y-previous.y) < 6;
        motion[25+i].v = 12;
        nudge(x, .42);
        adjust(i, drag.reset ? patches[patch][1+i] : dials[i].value);
    }
});
canvas.addEventListener("mousemove", e => {
    const [x, y] = point(e);
    if (drag?.type === "dial") {
        // Keep the grabbed dial hot even when the pointer crosses other controls.
        if (!drag.moved && Math.hypot(x-drag.x, y-drag.y) < 2) return;
        drag.moved = true;
        const distance = drag.y - y + (x - drag.x) * .45;
        adjust(drag.i, dials[drag.i].value + distance / (fine ? 800 : 160), true);
        drag.x = x;
        drag.y = y;
        return;
    }
    if (drag?.type === "case") {
        drag.dx = 54 * Math.tanh((x-drag.x)/72);
        drag.dy = 34 * Math.tanh((y-drag.y)/47);
        return;
    }
    setHover(hit(...rest(x, y)));
    if (drag?.type === "key") play("mouse", hover?.type === "key" ? hover.i : undefined);
});
canvas.addEventListener("mouseup", e => {
    if (e.button !== 0) return;
    if (drag?.type === "dial") {
        if (!drag.moved && !drag.reset) lastClick = drag;
        until = time + 1.1;
    }
    play("mouse");
    drag = null;
    setHover(hit(...rest(...point(e))));
});
canvas.addEventListener("wheel", e => {
    if (drag || !e.deltaY) return;
    setHover(hit(...rest(...point(e))));
    if (hover?.type !== "dial") return;
    lastClick = null;
    const i = hover.i;
    // MGFX reports fractional wheel steps, positive upwards.
    const step = clamp(e.deltaY, -3, 3);
    adjust(i, dials[i].value + step * (fine ? .004 : .02));
    motion[25+i].v = Math.min(9, motion[25+i].v + 4*Math.abs(step));
});
canvas.addEventListener("keydown", e => {
    const k = e.key.toLowerCase();
    fine = e.shiftKey || k === "shift";
    if (e.ctrlKey || e.metaKey || held.has(k)) return;
    held.add(k);
    const action = ["arrowleft","arrowright","z","x"," "].indexOf(k);
    if (action >= 0) press(action);
    if (k.length === 1 && keyMap.includes(k)) play(k, keyMap.indexOf(k));
    if (k === "escape") {
        silence();
        hold = false;
    }
});
canvas.addEventListener("keyup", e => {
    const k = e.key.toLowerCase();
    fine = e.shiftKey;
    held.delete(k);
    play(k);
});
canvas.addEventListener("blur", () => {
    drag = lastClick = null;
    fine = false;
    setHover(null);
    held.clear();
    silence();
});

function silence() {
    pitchBySource.clear();
    sustained.clear();
    synth?.port.postMessage({clear: true});
}

// One voice per key. The audio thread owns the springs and envelopes, so a
// slow animation frame can't change the timing of a pluck or its release.
const workletSource = `
const tau = 2*Math.PI;
class Jelly extends AudioWorkletProcessor {
    constructor() {
        super();
        this.voices = Array.from({length: 25}, (_, i) => ({
            hz: 440 * 2**((i-9)/12), pan: .17*Math.sin(i*2.4), gate: false,
            age: 1, env: 0, phase: 0, skin: 0, step: 0, skinStep: 0, depth: 0, sheen: 0,
        }));
        this.left = new Float32Array(Math.round(.181*sampleRate));
        this.right = new Float32Array(Math.round(.263*sampleRate));
        this.l = this.r = this.dampL = this.dampR = this.echo = 0;
        this.bend = this.pressure = 0;
        this.port.onmessage = ({data}) => {
            if (data.patch) this.patch = data.patch;
            if (data.stretch) [this.bend, this.pressure] = data.stretch;
            if (data.keys) {
                for (let i = 0; i < this.voices.length; i++) {
                    const v = this.voices[i];
                    const down = data.keys.includes(i);
                    if (down && (!v.gate || data.strike === i)) {
                        v.age = v.lfo = 0;
                        v.attacking = true;
                    }
                    if (down) v.octave = data.octave;
                    v.gate = down;
                }
            }
            if (data.clear) {
                this.clearing = true;
                for (const v of this.voices) { v.gate = false; v.age = 1; }
            }
        };
    }

    voice(v, left, right) {
        const n = left.length, dt = n/sampleRate;
        const {bounce, attack, release, tone, wobble} = this.patch;
        const t = v.age;
        v.age += dt;
        let level = v.env;
        if (this.clearing && !v.gate) level = 0;
        else if (!v.gate && t >= .008) level *= Math.exp(-6*dt/release);
        else if (v.attacking) {
            level = Math.min(1, level + dt/attack);
            if (level === 1) v.attacking = false;
        } else {
            const sustain = .32 + .32*attack/(attack+.06);
            level += (sustain-level)*(1-Math.exp(-dt*9));
        }
        // The body scoops up from below the note, then settles in tune.
        const spring = Math.exp(-t*(21-9*bounce))*Math.cos(tau*(7-2*bounce)*t);
        const wave = Math.sin(v.lfo);
        v.lfo = (v.lfo + tau*(3+2.7*wobble+v.pan)*dt) % tau;
        const bend = this.bend - bounce*(6+6*bounce)*spring + .38*wobble*wobble*wave;
        const hz = v.hz * 2**(v.octave + bend/12);
        const speed = tau*hz/sampleRate;
        const pop = Math.exp(-t*14);
        const color = Math.max(0, Math.min(1, tone + this.pressure + .24*wobble*wave));
        // A quicker, higher chirp from the skin settles just above the octave.
        const sweep = 3 + 3*color;
        const ratio = 2.003 + bounce*(sweep*pop - (sweep+.8)*Math.exp(-t*85));
        const skinSpeed = Math.min(tau*.44, speed*ratio);
        // Fade upper partials out as the fundamental approaches Nyquist.
        const band = Math.max(0, Math.min(1, (sampleRate*.22/hz-1)*.62));
        const depth = color*(.2 + 1.36*color + .7*pop)*band;
        const sheen = (.16*color + pop*(.13 + .36*bounce + .2*color))*
            Math.max(0, Math.min(1, (sampleRate*.44/(hz*ratio)-1)*2));

        // Ramp all oscillator controls through the block, including retriggers.
        let {phase, skin, step, skinStep, env, depth: index, sheen: bright} = v;
        if (!env) { step = speed; skinStep = skinSpeed; }
        const ds = (speed-step)/n, de = (level-env)/n, di = (depth-index)/n;
        const dr = (skinSpeed-skinStep)/n, db = (sheen-bright)/n;
        const pan = v.pan;
        for (let i = 0; i < n; ++i) {
            step += ds; env += de; index += di; skinStep += dr; bright += db;
            phase += step; skin += skinStep;
            if (phase >= tau) phase -= tau;
            if (skin >= tau) skin -= tau;
            const sine = Math.sin(phase);
            const body = .32*sine + .68*Math.sin(phase + index*sine);
            const rim = bright*Math.sin(skin);
            left[i] += env*(body*(1-pan) + rim*(1+pan));
            right[i] += env*(body*(1+pan) + rim*(1-pan));
        }
        v.phase = phase; v.skin = skin; v.step = speed; v.env = level;
        v.skinStep = skinSpeed; v.depth = depth; v.sheen = sheen;
    }

    process(inputs, outputs) {
        if (!this.patch) return true;
        const left = outputs[0][0], right = outputs[0][1];
        for (const v of this.voices) {
            // Keep a short pluck even if a fast glissando crosses a key in one block.
            if (v.gate || v.env > .00001 || v.age < .008) this.voice(v, left, right);
        }
        // A pair of unequal, cross-fed delays. Each repeat gets softer and darker.
        let {l, r, dampL, dampR, echo} = this;
        const wet = this.clearing ? 0 : this.patch.echo;
        const slope = (wet-echo)/left.length;
        for (let i = 0; i < left.length; ++i) {
            echo += slope;
            dampL += .34*(this.left[l]-dampL);
            dampR += .34*(this.right[r]-dampR);
            this.left[l] = left[i] + .63*echo*dampR;
            this.right[r] = right[i] + .63*echo*dampL;
            if (++l === this.left.length) l = 0;
            if (++r === this.right.length) r = 0;
            left[i] = .89*Math.tanh(.26*(left[i] + .53*echo*dampL));
            right[i] = .89*Math.tanh(.26*(right[i] + .53*echo*dampR));
        }
        // Fade the last block first, then flush the feedback path completely.
        if (this.clearing) {
            this.left.fill(0); this.right.fill(0);
            dampL = dampR = 0;
            this.clearing = false;
        }
        this.l = l; this.r = r; this.dampL = dampL; this.dampR = dampR;
        this.echo = wet;
        return true;
    }
}
registerProcessor("jelly", Jelly);
`;

let synth = null, analyser = null, lastBend = 0, lastPressure = 0;
const samples = new Float32Array(1024);
function sendKeys(strike) {
    synth?.port.postMessage({keys: [...activeNotes()], octave, strike});
}
function sendPatch() {
    if (!synth) return;
    const [bounce, attack, release, tone, wobble, echo] = dials.map(d => d.value);
    synth.port.postMessage({patch: {
        bounce, attack: attackTime(attack), release: releaseTime(release), tone, wobble, echo,
    }});
}
async function startAudio() {
    const audio = new AudioContext();
    const url = URL.createObjectURL(new Blob([workletSource], {type: "application/javascript"}));
    try {
        await audio.audioWorklet.addModule(url);
        const node = new AudioWorkletNode(audio, "jelly", {numberOfInputs: 0, outputChannelCount: [2]});
        const scope = audio.createAnalyser();
        scope.fftSize = samples.length;
        node.connect(scope);
        scope.connect(audio.destination);
        await audio.resume();
        synth = node;
        analyser = scope;
        sendPatch();
        sendKeys();
        synth.port.postMessage({stretch: [lastBend, lastPressure]});
    } catch (error) {
        synth = analyser = null;
        await audio.close();
        throw error;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// Trigger at a rising zero crossing and show about two periods of the top note.
function readScope(trace, note) {
    analyser.getFloatTimeDomainData(samples);
    const hz = 440 * 2**(octave + (note-9)/12);
    const stride = Math.min(12, analyser.context.sampleRate/(32*hz));
    let start = Math.floor(samples.length-2-74*stride);
    while (start > 0 && !(samples[start] <= 0 && samples[start+1] > 0)) start--;
    for (let i = 0; i <= 74; i++) {
        const x = start+i*stride, j = Math.floor(x);
        const y = samples[j]+(x-j)*(samples[j+1]-samples[j]);
        trace[i] = -29*Math.tanh(7*y);
    }
}

const shader = /* wgsl */ `
struct State {
    frame: vec4f, // width, height, time, logical pixel size
    grip: vec4f, // contact point and stretch
    body: vec4f, // compression and lean
    mode: vec4f,  // phase, activity, hold, scope mix
    parts: array<vec4f, 36>, // travel, hover, dial angle (0..1), dial twist
    scope: array<vec4f, 19>,
}
@group(0) @binding(0) var<uniform> u: State;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i & 1u) * 4.-1., f32(i & 2u) * 2.-1., 0., 1.);
}

const white = vec3f(1.);
const ink = vec3f(.32,.048,.22);
const light = vec2f(-.54,-.842);
fn sat(x: f32) -> f32 { return clamp(x,0.,1.); }
fn sq(x: f32) -> f32 { return x*x; }
fn glow(x: f32, radius: f32) -> f32 { return exp(-sq(x/radius)); }
fn inside(d: f32) -> f32 { return 1.-smoothstep(-.65*u.frame.w,.65*u.frame.w,d); }
fn box(p: vec2f, b: vec2f, r: f32) -> f32 {
    let q = abs(p)-b+r;
    return length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-r;
}
fn line(p: vec2f, a: vec2f, b: vec2f) -> f32 {
    let v=b-a;
    return length(p-a-v*sat(dot(p-a,v)/dot(v,v)));
}
fn hash(p: vec2f) -> f32 {
    var p3 = fract(p.xyx * vec3f(.1031,.103,.0973));
    p3 += dot(p3, p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
}
fn table(p: vec2f) -> vec3f {
    let grid = smoothstep(vec2f(-.05),vec2f(.05),cos((p-vec2f(29.,5.))*.05712));
    let a = sat(.20+p.y*.00067+p.x*.00025);
    var c = mix(vec3f(1.,.959,.814),vec3f(.98,.769,.837),a);
    c = mix(c,white,.225*(grid.x+grid.y));
    return c;
}

// Bubbles at two depths. A dark inner rim on the lit side and a tiny
// inverted highlight at the bottom give each air pocket a hollow appearance.
fn bubbles(col: vec3f, p: vec2f, spacing: f32, size: f32, seed: f32) -> vec3f {
    let uv = p/spacing + seed;
    let id = floor(uv);
    let r = hash(id+seed);
    let center = .21+.58*vec2f(hash(id+3.1),hash(id-1.6));
    let v = (fract(uv)-center)*spacing;
    let rad = .6+size*r*r*r;
    let d = length(v)-rad;
    let lit = dot(v,light)/rad;
    var c = col*(1.-vec3f(.23,.52,.33)*glow(d,.21*rad+.34)*sat(.55+lit));
    c += white*(.14*inside(d)+.5*glow(d+.26*rad,.25*rad+.38)*sat(-lit));
    c += white*.83*inside(length(v-vec2f(-.32,-.48)*rad)-.26*rad);
    return mix(col,c,smoothstep(.16,.41,r));
}

fn shell(p: vec2f) -> f32 {
    return box(p-vec2f(600.,363.), vec2f(536.,309.),86.);
}
fn restPosition(p: vec2f) -> vec2f {
    // Compression displaces material sideways, most strongly at the waist.
    let h = sat((698.-p.y)/644.);
    let spread = u.body.x*h*(2.5-2.*h)*(p.x-600.)/535.;
    let offset = (p-u.grip.xy)/vec2f(192.,165.);
    let grab = u.grip.zw*exp(-dot(offset,offset));
    let d = grab + vec2f(spread+u.body.y*h*h, u.body.x*h);
    let excess = max(abs(d)-25.,vec2f(0.));
    return p - (d-sign(d)*excess*excess/(21.+excess));
}
fn body(p: vec2f, world: vec2f) -> vec3f {
    let d = shell(p);
    let base = shell(p-vec2f(0.,27.));
    let outside = min(d,base);
    let sh = shell(p-vec2f(14.,42.));
    var c = table(world);
    c *= 1.-vec3f(.08,.27,.15)*glow(max(sh,0.),37.);
    c *= 1.-vec3f(.16,.43,.27)*glow(max(base-3.,0.),10.);
    c += vec3f(.17,.067,.028)*glow(base-8.,6.)*(.65+.35*sin(p.x*.1));
    if (outside > 2.) { return c; }

    let n = normalize(vec2f(shell(p+vec2f(.4,0.))-shell(p-vec2f(.4,0.)),
                           shell(p+vec2f(0.,.4))-shell(p-vec2f(0.,.4)))+vec2f(.0001));
    let sun = dot(n,light);
    let h = -d;
    let bend = .55*sin(.021*p.x+.024*p.y)+.22*sin(.059*p.x-.037*p.y);
    let edge = h+bend*1.35;
    let depth = smoothstep(-24.,.0,h);
    let uv = p + n*(29.*glow(h,15.)-12.*glow(h-25.,12.)) + vec2f(5.,3.)*bend;
    let mat = table(uv + (world-p)*.67);
    var jelly = mat*mix(vec3f(1.05,.81,.97),vec3f(1.06,.39,.66),.48+.18*sin(uv.y*.015)+.07*bend);
    jelly += (mat-.92)*.55;
    jelly *= 1.-vec3f(.075,.78,.39)*(.65*glow(edge-10.,15.)+.27*glow(edge-35.,5.));
    jelly += vec3f(.26,.26,.18)*glow(edge-28.,7.);
    jelly += vec3f(.045,.018,.02)*sin(uv.x*.032+sin(uv.y*.04));
    jelly = bubbles(jelly, p,52.,6.,8.21);
    jelly = bubbles(jelly, p,28.,1.9,1.98);
    // Thick coloured sidewall and the doubled image of the rolled perimeter.
    var side = mix(vec3f(.63,.026,.22),vec3f(1.,.19,.47),.3+.68*depth);
    side += vec3f(.42,.14,.12)*glow(base+8.+bend,4.);
    side += vec3f(.32,.27,.16)*glow(base+3.,1.4);
    side += vec3f(.3,.15,.13)*glow(base+15.,7.)*(1.+.38*bend);
    side += vec3f(.27,.19,.09)*glow(base+15.+2.*bend,1.8)*(.38+.24*bend);
    side *= 1.-vec3f(.10,.24,.14)*glow(base+20.+bend,2.1);
    side = bubbles(side,p,32.,3.,5.5);
    jelly = mix(side,jelly,smoothstep(-3.,4.,h));
    jelly *= 1.-vec3f(.20,.64,.41)*glow(outside,1.4);
    jelly += white*(.26*glow(edge-21.,1.6)+.19*glow(edge-7.,5.))*(.62+.38*bend);
    let reflection = .65+.24*sin(.025*p.x+.018*p.y)+.11*sin(p.y*.058-p.x*.06);
    jelly += vec3f(.96,.91,1.)*glow(edge-12.,4.8)*sat(.36+sun)*reflection;
    jelly += white*glow(edge-11.,2.2)*sat(.12+sun)*1.35*reflection;
    jelly += white*glow(h-3.,1.1)*(.18+.6*sat(sun));
    jelly += vec3f(.5,.3,.28)*glow(edge-10.,2.4)*sat(-sun)*reflection;
    return mix(c,jelly,inside(outside));
}

// A softbox catches the curved upper left shoulder of each dome.
fn dome(c: vec3f, q: vec2f, pigment: vec3f, radius: f32, depth: f32, hot: f32, turn: vec2f) -> vec3f {
    let v = q/radius;
    let r = length(v);
    let z = sqrt(max(0.,1.-r*r));
    let sun = dot(v,light);
    let tangent = dot(v,vec2f(-light.y,light.x));
    let d = length(q)-radius;
    let side = length(q-vec2f(0.,depth))-radius;
    let shade = max(0.,length(q-vec2f(4.,depth+5.))-radius);
    let dye = pigment*pigment;
    var col = c*(1.-vec3f(.29,.55,.37)*glow(shade,9.)*sat((radius+15.-abs(q.x))*.18));
    col = mix(col, dye*.48, .67*inside(side));
    col += pigment*.67*glow(side+4.,3.)*inside(side);
    col += white*.25*glow(side+2.,1.2);
    let uv = q*1.18+v*12.*glow(r-.68,.18);
    let focus = sin(uv.x*.13+uv.y*.035)*.044+sin(uv.y*.085)*.052;
    var a = mix(dye*.78,pigment*1.08,.56+.42*sun+focus);
    a = mix(a,c,.13);
    a = mix(a,white,.10*z+.12*hot);
    a += .10*glow(sun+.13,.34)*glow(tangent,.42);
    if (radius > 32.) {
        // Bubbles turn with the gel. The outer layer lags the centre,
        // while the softbox reflection stays aligned with the light.
        let angle = turn.x - .6*turn.y*r*r;
        let gel = cos(angle)*uv + sin(angle)*vec2f(uv.y,-uv.x);
        a = mix(a,bubbles(a,gel,30.,3.7,1.3+pigment.g),.74);
        a = mix(a,bubbles(a,gel,17.,1.4,1.2+pigment.r),.59);
    }
    a *= 1.-.55*glow(r-.89,.11);
    a += pigment*.30*glow(r-.81,.11);
    a += vec3f(1.,.88,.8)*.105*glow(sun+.54,.31);
    a += mix(pigment,white,.48)*glow(r-.7,.15)*sat(-1.5*sun)*.49;
    a += white*.42*glow(r-.78,.034)*sat(-sun*1.2);
    a += white*.65*glow(r-.949,.029)*(.63+.45*sun);
    a += white*.11*glow(r-.6,.27)*sat(2.*sun);
    let k = tangent+.14;
    let arc = r-.75+.16*k*k;
    a += white*glow(arc,.095)*smoothstep(.15,.55,sun)*glow(k,.45)*.78;
    a += white*.97*smoothstep(.15,.55,sun)*inside((length(vec2f(k*.20,arc))-.081)*radius);
    a += white*.96*inside((length(v-vec2f(-.792,-.16))-.064)*radius);
    a += white*.88*inside((length(v-vec2f(.71,.34))-.048)*radius);
    a += white*.27*glow(r-.92,.04)*glow(tangent-.6,.3);
    return mix(col,a,inside(d));
}

const pigments = array<vec3f,6>(vec3f(1.,.116,.28), vec3f(1.,.44,.037),
    vec3f(1.,.795,.04),vec3f(.035,.87,.55),vec3f(.055,.65,1.),vec3f(.644,.27,1.));
fn dial(c: vec3f, p: vec2f, i: i32) -> vec3f {
    let state = u.parts[25+i];
    let a = (state.z-.5)*4.8;
    let r = length(p);
    let angle = atan2(p.x,-p.y+.00001);
    let tick = clamp(round(angle/.3),-8.,8.)*.3;
    let dir = vec2f(sin(tick),-cos(tick));
    let on = smoothstep(-.07,0.,a-tick);
    let rot = vec2f(sin(a),-cos(a));
    // A bead on the fixed scale shows the angle even as the cap twists.
    let arc = inside(abs(r-63.)-.95)*inside(63.*max(-2.4-angle,angle-a));
    var col = mix(c,ink,.70*state.y*arc);
    col = mix(col,ink,inside(length(p-63.*dir)-mix(1.7,2.25,on))*(.48+.52*on));
    let bead = length(p-63.*rot);
    col = mix(col,ink,state.y*inside(bead-5.1));
    col = mix(col,white,state.y*inside(bead-3.3));
    col *= 1.-vec3f(.13,.5,.28)*glow(r-49.,5.);
    col += vec3f(.4,.36,.33)*glow(r-54.,2.1)*sat(p.y/43.);
    // The upper shoulder leans into a turn. Pin the bottom to its socket.
    let squeeze = clamp(state.x,-.52,1.35);
    let center = vec2f(2.*state.w,8.*squeeze-5.);
    let v = p-center;
    let shear = .26*state.w*v.y*(1.-smoothstep(0.,45.,v.y));
    let scale = vec2f(1.+squeeze*(.05+.087*glow(p.y,32.)),1.-squeeze*.16);
    let q = (v+vec2f(shear,0.))/scale;
    col = dome(col,q,pigments[i],46.5,10.-6.*squeeze,state.y,vec2f(a,state.w));
    // Shorten the pointer with the gel, but aim it at the bead in panel space.
    let aim = 63.*rot-center;
    let axis = aim/length((aim+vec2f(.26*state.w*aim.y,0.))/scale);
    let marker = line(v,axis*11.,axis*27.);
    col = mix(min(col,white),ink,.45*glow(marker-4.,1.25));
    col = mix(col,ink,.45*inside(line(v-vec2f(0.,2.),axis*11.,axis*27.)-4.1));
    col = mix(col,vec3f(1.,1.,.98),inside(marker-3.85));
    return col;
}

fn keycap(c: vec3f, p: vec2f, black: bool, i: i32) -> vec3f {
    let s = u.parts[i];
    let depth = select(13.,15.,black);
    let width = select(30.7,20.7,black);
    let height = select(108.,61.,black);
    let radius = select(16.,13.,black);
    let press = smoothstep(-height,height,p.y);
    let belly = glow(p.y-height*.54,height*.46);
    let dent = glow(p.x,width*.76)*glow(p.y-height,height*.6);
    let q = vec2f(p.x/(1.+s.x*.038*belly),p.y-s.x*press*(6.+5.*dent));
    let b = vec2f(width,height);
    let d = box(q,b,radius);
    let side = box(p-vec2f(0.,depth),b,radius);
    var col = c;
    let dy = q.y/height;
    let dx = q.x/width;
    if (black) {
        let shadow = box(p-vec2f(4.,depth+6.),b,radius);
        col *= 1.-vec3f(.37,.53,.27)*glow(max(shadow,0.),7.)*sat((32.-abs(p.x))*.13);
    }
    let bottom = select(vec3f(.95,.53,.73),vec3f(.24,.033,.41),black);
    col = mix(col,bottom*(.8+.21*glow(side+4.,4.)),inside(side));
    col += vec3f(.38,.31,.23)*glow(side+3.,1.4);
    var gel = mix(vec3f(1.,.93,.84),vec3f(.99,.88,.96),.54+.43*dy);
    gel += vec3f(0.,.04,.10)*glow(dx,.67);
    gel -= vec3f(.02,.19,.12)*glow(d+3.,5.);
    gel -= vec3f(.08,.18,.07)*glow(dy+1.,.22);
    if (black) {
        gel = mix(vec3f(.18,.034,.35),vec3f(.50,.21,.76),.44+.36*dy-.22*dx);
        gel += vec3f(.078,.034,.18)*glow(dx+.45,.65);
        gel -= vec3f(.13,.12,.19)*glow(d+3.,4.);
        gel += vec3f(.41,.19,.46)*glow(dy-.82,.13);
    }
    let shine = .65+.29*sin(.039*q.y+f32(i)*9.14)+.13*sin(q.y*.103+f32(i));
    if (black) {
        gel += vec3f(.15,.08,.20)*glow(dx-.57,.22)*glow(dy,.8);
        gel += vec3f(.19,.11,.21)*glow(dx+.53,.23)*glow(dy+.5,.4);
        gel = mix(gel,bubbles(gel,q,24.,1.9,1.87+f32(i)),.59);
    } else {
        gel -= vec3f(.02,.089,.028)*glow(dx-.49,.46)*(.72+.28*shine);
        gel -= vec3f(.007,.062,.034)*glow(dy-.87,.19);
        gel += vec3f(.0,.062,.035)*glow(dy-.82,.07)*glow(dx,.5);
        gel -= vec3f(.011,.096,.06)*glow(d+5.,2.8);
        gel += vec3f(.012,.065,.09)*glow(d+10.,6.5)*shine;
        gel = mix(gel,bubbles(gel,q,39.,3.,1.87+f32(i)),.52);
    }
    gel *= 1.-vec3f(.09,.31,.16)*sat(s.x)*glow(dy-.54,.28)*glow(dx,.62);
    gel += white*.13*s.y;
    gel = mix(gel,vec3f(1.,.37,.64),.64*sat(s.x));
    gel += vec3f(.26,.26,.23)*glow(d+7.,3.)*sat(-dx+.41);
    gel += white*.67*glow(d+5.,1.45)*sat(-dx-dy+.18)*shine;
    gel += white*.41*glow(d+2.,.84);
    gel += white*.42*glow(d+6.,1.65)*smoothstep(.65,1.,dy);
    gel += white*glow(q.x+width-9.,2.)*glow(q.y+height-13.,4.);
    gel += white*.57*glow(q.x-width+8.,2.2)*glow(q.y-height+12.,3.2);
    return mix(col,gel,inside(d));
}

const whites = array<i32,15>(${whites.join(',')});
const blacks = array<i32,14>(${blacks.join(',')});
fn keyboard(c: vec3f, p: vec2f) -> vec3f {
    let rim = box(p-vec2f(600.,512.),vec2f(490.,123.),26.);
    var col = c*(1.-vec3f(.15,.68,.33)*glow(rim,5.));
    col += vec3f(.51,.43,.34)*glow(rim-5.,2.4)*sat((p.y-476.)*.05);
    col = mix(col,vec3f(.44,.07,.27)+vec3f(.3,.08,.19)*smoothstep(398.,634.,p.y),inside(rim));
    let x = (p.x-117.)/64.4;
    let w = clamp(i32(floor(x)),0,14);
    col = keycap(col,p-vec2f(117.+(f32(w)+.5)*64.4,505.),false,whites[w]);
    let b = clamp(i32(round(x))-1,0,13);
    if (blacks[b] >= 0) {
        col = keycap(col,p-vec2f(117.+(f32(b)+1.)*64.4,456.),true,blacks[b]);
    }
    return col;
}

// Hand-lettered logo. The open arcs are circular strokes with rounded caps.
fn lettering(pos: vec2f) -> f32 {
    let p = vec2f(pos.x+.146*pos.y,pos.y+.046*pos.x);
    var d = line(p,vec2f(18.,12.),vec2f(52.,12.))-10.;
    d = min(d, line(p,vec2f(40.,12.),vec2f(40.,46.))-11.7);
    let j = p-vec2f(21.,46.);
    d = min(d,length(vec2f(abs(j.x)-19.,j.y))-11.);
    if (j.y>=0.) { d= min(d,abs(length(j)-19.)-11.); }
    let e = p-vec2f(81.,47.);
    let a = atan2(e.y,e.x+.0001);
    let arc = clamp(select(a,a+6.283185,a<.32),.86,6.20);
    d = min(d,length(e-18.*vec2f(cos(arc),sin(arc)))-8.4);
    d = min(d,line(e,vec2f(-14.,3.),vec2f(19.,-2.))-4.6);
    d = min(d,line(p,vec2f(120.,9.),vec2f(120.,63.))-10.);
    d = min(d,line(p,vec2f(145.,9.),vec2f(145.,63.))-10.);
    d = min(d,line(p,vec2f(169.,32.),vec2f(187.,67.))-10.6);
    d = min(d,line(p,vec2f(207.,32.),vec2f(180.,84.))-10.6);
    let y = p-vec2f(168.,78.);
    let tail = clamp(atan2(y.y,y.x+.001),.46,2.);
    d = min(d,length(y-13.*vec2f(cos(tail),sin(tail)))-9.8);
    return d;
}
fn sparkle(p: vec2f, r: f32) -> f32 {
    return length(min(abs(p)-r,vec2f(0.)))-r;
}
fn logo(c: vec3f, p: vec2f) -> vec3f {
    let d = lettering(p);
    let back = lettering(p-vec2f(1.,5.));
    var col = c*(1.-vec3f(.09,.42,.25)*glow(back-3.,6.));
    col = mix(col,vec3f(.84,.032,.31),inside(min(d,back)-3.4));
    col = mix(col,vec3f(1.,.52,.68),inside(back-.4));
    col = mix(col,mix(vec3f(1.,.86,.80),vec3f(1.,1.,.946),smoothstep(-.4,4.,-d)),inside(d));
    let star = max(sparkle(p-vec2f(84.,1.),16.),sparkle(p-vec2f(216.,-4.),11.));
    return mix(col,white,inside(.65-star));
}
fn trace(x: f32) -> vec2f {
    let w = x*7.9+u.mode.x;
    let wave = sin(w)+u.parts[25].z*.56*sin(2.*w+.4)+u.parts[29].z*.19*sin(4.*w);
    let preview = wave*(15.+7.*u.mode.y)*(.53+.68*u.parts[28].z);
    let i = i32(round(37.+37.*x));
    let y = mix(preview,u.scope[i/4][i%4],u.mode.w)*(1.-sq(x));
    return vec2f(117.+37.*x,clamp(y,-31.,31.));
}
fn screen(c: vec3f, p: vec2f) -> vec3f {
    let d = box(p,vec2f(216.,46.),32.);
    var col = c*(1.-vec3f(.28,.62,.44)*glow(d,7.));
    col += white*.53*glow(d-6.,2.)*sat(p.y/25.);
    col = mix(col,vec3f(.35,.028,.23),inside(d-2.));
    col = mix(col,vec3f(.74,.23,.47),inside(d+.7));
    var panel = vec3f(.174,.045,.211)+vec3f(.11,.04,.104)*glow(p.y+14.,37.);
    panel += vec3f(.045,.018,.046)*glow(p.x,140.);
    panel *= 1.-.53*glow(d+4.,6.);
    panel += white*.042*inside(abs(p.x+p.y*.85+120.)-40.);
    panel += white*.024*inside(abs(p.x+p.y*.85+61.)-7.);
    panel += vec3f(.39,.21,.33)*glow(d+7.,1.1)*sat(-p.y/18.);
    let dots = fract(p*.25+.5)-.5;
    panel += white*.052*inside(length(dots)*4.-.67);

    let right = p.x>0.;
    let arrow = u.parts[select(31,32,right)];
    let q = vec2f(abs(p.x)-180.,p.y-3.*arrow.x);
    let chevron = line(vec2f(q.x,abs(q.y)),vec2f(5.,0.),vec2f(-5.,11.));
    panel += vec3f(.9,.49,.68)*glow(chevron,8.)*(.2+.63*arrow.y);
    panel = mix(panel,vec3f(1.,.8,.85),inside(chevron-2.65));

    // The preview trace responds to the patch and to the player's gestures.
    if (abs(p.x-117.) < 46.) {
        var dist = 100.;
        // Distance to short segments keeps the trace round even on steep slopes.
        let start = floor(p.x-117.)-7.;
        var prev = trace(clamp(start/37.,-1.,1.));
        for (var k = 1; k <= 15; k++) {
            let x = start+f32(k);
            if (x > -37. && x <= 37.) {
                let next = trace(x/37.);
                dist = min(dist,line(p,prev,next));
                prev = next;
            }
        }
        panel += vec3f(.15,.96,.9)*(inside(dist-1.6)+.39*glow(dist,5.));
    }
    return mix(col,panel,inside(d+3.));
}

fn heart(p: vec2f) -> f32 {
    let q = vec2f(abs(p.x),p.y);
    if (q.y < q.x-12.) { return length(q-vec2f(6.,-6.))-8.48; }
    return (q.x+q.y-12.)*.7071;
}
fn button(c: vec3f,p: vec2f,i: i32) -> vec3f {
    let s = u.parts[31+i];
    let q = (p+vec2f(0.,2.-5.*s.x))/vec2f(1.+s.x*.13,1.-s.x*.16);
    let lit = i==4 && u.mode.z>.5;
    let pigment = select(vec3f(1.,.894,.835),vec3f(1.,.08,.24),lit);
    var col = dome(c,q,pigment,26.,max(1.,6.-s.x*4.),s.y,vec2f(0.));
    var d = line(q,vec2f(-9.,0.),vec2f(9.,0.))-2.8;
    var sign = ink;
    if (i==3) { d=min(d,line(q,vec2f(0.,-9.),vec2f(0.,9.))-2.8); }
    if (i==4) {
        d = heart((q-vec2f(0.,2.))*1.12);
        sign = select(vec3f(.92,.053,.27),white,lit);
    }
    return mix(col,sign,inside(d));
}

@fragment fn fs(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let world = (pixel.xy-u.frame.xy*.5)*u.frame.w+vec2f(600.,380.);
    let p = restPosition(world);
    var c = body(p,world);
    if (p.y > 368. && p.y < 660. && p.x>86. && p.x<1114.) { c = keyboard(c,p); }
    if (p.y < 368. && p.y>206.) {
        let i = clamp(i32(round((p.x-195.)/162.)),0,5);
        c = dial(c,p-vec2f(195.+162.*f32(i),282.),i);
    }
    if (p.y < 220. && p.y>72.) {
        if (p.x<360. && p.x>100.) { c=logo(c,p-vec2f(132.,111.)); }
        if (p.x>=360. && p.x<827.) { c=screen(c,p-vec2f(593.,148.)); }
        if (p.x>=827.) {
            let i = select(select(2,3,p.x>921.),4,p.x>1017.);
            let x = select(select(864.,978.,i==3),1056.,i==4);
            c=button(c,p-vec2f(x,146.),i);
        }
    }
    c += (hash(pixel.xy)-.5)*.014;
    return vec4f(c,1.);
}
`;

function dialText(i) {
    const value = dials[i].value;
    if (i === 1 || i === 2) {
        const seconds = i === 1 ? attackTime(value) : releaseTime(value);
        return seconds < 1 ? (1000*seconds).toFixed(fine ? 1 : 0) + " ms" : seconds.toFixed(fine ? 3 : 2) + " s";
    }
    return (100*value).toFixed(fine ? 1 : 0) + "%";
}

function lettering() {
    const g = overlayCtx;
    const scale = Math.min(overlay.width / 1200, overlay.height / 760);
    g.save();
    g.translate(overlay.width / 2, overlay.height / 2);
    g.scale(scale, scale);
    g.translate(-600, -380);
    function label(str, x, y, size, color = "#661236", align = "center") {
        g.textAlign = align;
        g.font = size + "px Arial Rounded MT Bold";
        g.fillStyle = color;
        // Follow the slope of the deformed face so the ink stays attached.
        const [a,b] = surfacePoint(x,y);
        const [r,t] = surfacePoint(x+10,y);
        const [l,h] = surfacePoint(x-10,y);
        const [,top] = surfacePoint(x,y-size);
        g.save();
        g.translate(a,b);
        g.rotate(Math.atan2(t-h,r-l));
        g.scale((r-l)/20,(b-top)/size);
        g.fillText(str, 0, 0);
        g.restore();
    }
    const editing = until > time || drag?.type === "dial";
    const title = editing ? labels[readout] : patches[patch][0];
    const value = editing ? dialText(readout) : "0" + (patch + 1);
    for (let i = 0; i < labels.length; ++i) {
        label(editing && readout === i ? value : labels[i], knobX(i), 364, 20);
    }
    label("OCT", 921, 137, 13);
    label(octave > 0 ? "+" + octave : String(octave), 921, 163, 25);
    label("Hold", 1056, 197, 15);
    const chord = noteText();
    label(editing ? value : chord || "PATCH   " + value, 502, 137, 13, "#ff9bcf", "left");
    label(title, 501, 169, 25, "#fff5de", "left");

    // Little pixel jellyfish in the patch display.
    const sprite = [
        "   #####   ",
        "  #######  ",
        " ##o###### ",
        " #o####### ",
        "###########",
        "##  ###  ##",
        "##  ###  ##",
        "###########",
        " ######### ",
        " #  # #  # ",
        "#  #   #  #",
    ];
    const bob = Math.sin(time*2.7)*2 - (chord ? 3 : 0);
    const blink = time % 4.7 > 4.53;
    const [cx,cy] = surfacePoint(466,148);
    g.translate(cx-466,cy-148);
    sprite.forEach((row, y) => {
        for (let x = 0; x < row.length; ++x) {
            if (row[x] === " " && !(blink && y === 5)) continue;
            if (chord && y === 7 && x >= 4 && x <= 6) continue;
            g.fillStyle = row[x] === "o" ? "#ffeedf" : y < 9 ? "#ff91ce" : "#fc65b6";
            g.fillRect(444+x*4+(y>8 ? Math.sin(time*5+y)*2 : 0), 126+y*4+bob, 4.1, 4.1);
        }
    });
    g.restore();
}

async function start() {
    if (!navigator.gpu) throw new Error("Jelly needs WebGPU. Use mgfx run javascript/jelly.js");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device, format});
    const module = device.createShaderModule({code: shader});
    const pipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: {module, entryPoint: "vs"},
        fragment: {module, entryPoint: "fs", targets: [{format}]},
    });
    const data = new Float32Array((4+motion.length+19)*4);
    const trace = data.subarray((4+motion.length)*4);
    const buffer = device.createBuffer({size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
    const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{binding: 0, resource: {buffer}}],
    });
    setOverlayRender(lettering);
    let last, activity = 0, high = 0;
    function frame(ms) {
        const dt = last === undefined ? 1/60 : clamp((ms-last)/1000, 0, .05);
        last = ms;
        time += dt;
        settle(dt);
        const notes = activeNotes();
        const down = notes.size > 0;
        const envelope = down ? attackTime(dials[1].value)/2 : releaseTime(dials[2].value)/5 + .2*dials[5].value;
        activity += (Number(down)-activity)*(1-Math.exp(-dt/(.025+envelope)));
        if (down) high = Math.max(...notes);
        const live = analyser && activity > .005;
        if (live) readScope(trace, high);
        phase += dt * (2 + 11 * activity * 2**(octave*.5+high/24));
        const surface = context.getCurrentTexture();
        const w = surface.width, h = surface.height;
        data.set([w,h,time,Math.max(1200/w,760/h),...grip,pullX.x,pullY.x,
            squash.x,lean.x,0,0,
            phase,activity,Number(hold),live ? activity : 0]);
        for (let i = 0; i < motion.length; i++) {
            const type = i < 25 ? "key" : i < 31 ? "dial" : "button";
            const index = i < 25 ? i : i < 31 ? i-25 : i-31;
            const on = type === "key" ? notes.has(i) : drag?.type === type && drag.i === index;
            const over = hover?.type === type && hover.i === index;
            if (type === "dial") {
                data.set(animateDial(index, on, over, dt), 16+4*i);
                continue;
            }
            const m = motion[i];
            spring(m, Number(on), on ? 555 : 362, on ? 16 : 9.5, dt);
            data.set([m.x,Number(over),0,Number(on)],16+4*i);
        }
        device.queue.writeBuffer(buffer,0,data);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({colorAttachments: [{
            view: surface.createView(), loadOp: "clear", clearValue: {r:0,g:0,b:0,a:1}, storeOp: "store",
        }]});
        pass.setPipeline(pipeline);
        pass.setBindGroup(0,group);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
startAudio().catch(e => console.warn("Jelly audio unavailable: " + e.message));
await start();
