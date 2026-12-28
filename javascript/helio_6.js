// HELIO-6  |  MGFX native widgets + Canvas 2D
// mgfx run javascript/helio_6.js --watch
//
// Press I to inspect the native widgets. Click the patch number to browse
// or click the name to edit it.
// Play A W S E D F T G Y H U J K O L P ; or drag across the keys. Z/X shift
// octave. Select 1–8, edit, then WRITE and a destination to store in RAM.
// Turn on the arpeggiator and hold a chord to hear the sixteen gate/velocity
// steps. Escape releases notes. Nothing plays until you play a note.
//
// The widget tree is built once. Canvas paints the panel and custom caps,
// MGFX draws the native widgets on top, handles focus, capture and input,
// and calls onValueChange. Only the keyboard and XY surface need 2-D input.
// The optional audio worklet is at the end of the file.

const W = 1440, H = 832, TAU = 2 * Math.PI;
window.title = 'Helio-6   /   Polyphonic Synthesizer';
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 1296;
    window.height = 749;
}

const ink = '#f1ecdc', dim = '#b9c2c4', dark = '#181b1d';
const blue = '#80c4e7', flame = '#ff743d', gold = '#ffc354', red = '#f25339';
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(x, hi));
const percent = v => Math.round(100 * v) + '%';
const sign = n => (n > 0 ? '+' : '') + n;
const cutoffHz = v => 32 * 450 ** v;
const hz = v => v < 1000 ? Math.round(v) + ' Hz' : (v / 1000).toFixed(2) + ' kHz';
const seconds = t => t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s';
const bpm = v => Math.round(50 + 150 * v);
const rect = (x, y, w, h) => ({ x, y, w, h });
const inside = (b, x, y) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

// Patch values are normalized, except for groups of mutually exclusive buttons.
const init = {
    rate: .39, depth: 0, lfo: 0, target: 0,
    waveA: 1, rangeA: .5, tuneA: .5, waveB: 2, rangeB: .5, tuneB: .56,
    mixA: .8, mixB: 0, noise: 0,
    cutoff: .86, res: .12, env: 0, track: .5, mode: 0,
    attack: 0, decay: .26, sustain: .9, release: .16, gate: 0,
    speed: .36, amount: .56, chorus: 0,
};
const bank = [
    ['Solar Brass', { waveB: 1, tuneB: .66, mixA: .92, mixB: .88, noise: .03, cutoff: .38, res: .36,
        env: .78, track: .7, attack: .14, decay: .44, sustain: .64, release: .36, rate: .78, depth: .06,
        chorus: 1, speed: .4, amount: .54 }],
    ['Blue Velvet', { waveA: 3, waveB: 1, rangeB: 0, tuneB: .6, mixA: .82, mixB: .72, noise: .02,
        cutoff: .34, res: .32, env: .46, track: .58, target: 1, rate: .22, depth: .22,
        attack: .48, decay: .66, sustain: .82, release: .66, chorus: 2, speed: .34, amount: .68 }],
    ['Rubber Bass', { rangeA: 0, waveB: 2, rangeB: 0, tuneB: .55, mixA: .95, mixB: .8,
        cutoff: .22, res: .68, env: .86, track: .48, attack: 0, decay: .33, sustain: .32, release: .15 }],
    ['Glass Keys', { waveA: 0, waveB: 3, rangeB: 1, tuneB: .54, mixA: .86, mixB: .56, noise: .035,
        cutoff: .42, res: .54, env: .74, track: .9, attack: 0, decay: .5, sustain: .18, release: .52,
        rate: .76, depth: .035, chorus: 1, speed: .48, amount: .55 }],
    ['Night Drive', { waveB: 1, tuneB: .71, mixA: .94, mixB: .9, noise: .02, cutoff: .29, res: .56,
        env: .84, track: .62, attack: 0, decay: .36, sustain: .28, release: .34,
        target: 1, rate: .26, depth: .16, chorus: 2, speed: .44, amount: .64 }],
    ['Pulse Lead', { waveA: 3, waveB: 2, rangeB: 0, tuneB: .58, mixA: .92, mixB: .62,
        cutoff: .44, res: .5, env: .62, track: .88, attack: .015, decay: .36, sustain: .42, release: .22,
        gate: 1, rate: .79, depth: .11, chorus: 1, speed: .46, amount: .44 }],
    ['Silk Strings', { waveB: 3, tuneB: .62, mixA: .82, mixB: .72, noise: .015, cutoff: .62, res: .22,
        env: .28, track: .78, attack: .42, decay: .56, sustain: .86, release: .56,
        rate: .76, depth: .075, chorus: 2, speed: .52, amount: .76 }],
    ['Sea Spray', { waveA: 0, waveB: 3, rangeB: 1, tuneB: .62, mixA: .74, mixB: .42, noise: .42,
        mode: .5, cutoff: .44, res: .62, env: .48, track: .72, target: 1, rate: .22, depth: .34,
        attack: .38, decay: .62, sustain: .76, release: .64, chorus: 2, speed: .32, amount: .74 }],
].map(([name, patch]) => ({ name, ...init, ...patch }));

// Performance settings survive program changes.
const p = { ...bank[0], volume: .64, bend: .5, mod: 0, arp: 0, hold: 0,
    tempo: .41, order: 0, division: .5 };
const steps = [.93,.46,.62,.42, .82,.55,.71,.38, 1,.49,.68,.53, .88,.58,.76,.42];
const gates = steps.map((_, i) => ![3, 6, 11, 13].includes(i));
let now = 0, slot = 0, edited = false, writing = false, octave = 0, view = 0;
let legend = '', reading = '', until = 0, changed = true, recalling = false;
function flash(title, value) {
    legend = title;
    reading = String(value);
    until = now + 1.35;
}

function loadPatch(patch) {
    recalling = true;
    Object.assign(p, patch);
    // Setting .value also invokes onValueChange. Suppress the edit indicator
    // and the single-parameter readout during a bulk program change.
    for (const id in init) {
        if (controls[id]) controls[id].value = p[id];
    }
    recalling = false;
    changed = true;
    until = 0;
}
function selectPatch(i) {
    if (writing) {
        const saved = { name: p.name };
        for (const id in init) saved[id] = p[id];
        bank[i] = saved;
        flash('STORED', p.name);
    } else loadPatch(bank[i]);
    slot = i;
    writing = edited = false;
}
function browsePatches(_, button) {
    const menu = new PopupMenu();
    menu.addTitle(writing ? 'Store in slot' : 'Program select');
    bank.forEach((patch, i) => menu.addItem('0' + (i + 1) + '    ' + patch.name, i, { checked: i === slot }));
    const b = button.bounds;
    const choice = menu.showAnchored({ x: b.left, y: b.top, width: b.width, height: b.height });
    if (choice.tag >= 0) selectPatch(choice.tag);
}

// ---------------------------------------------------------------- Widget wiring
const root = mgfx.root, widgets = [], controls = {}, faces = [];
let scale = 1, left = 0, top = 0, width = 0, height = 0;
function register(widget, id, box, kind) {
    widget.name = id;
    widget.tag = widgets.length + 1;
    widgets.push({ widget, box, kind });
    return widget;
}
function layout() {
    width = canvas.width;
    height = canvas.height;
    scale = Math.min(width / W, height / H);
    left = (width - W * scale) / 2;
    top = (height - H * scale) / 2;
    root.bounds = { x: 0, y: 0, width, height };
    for (const item of widgets) {
        const { widget, box: b, kind } = item;
        // SliderBase insets each end by a fixed ten logical pixels. Define
        // sliders by their *travel*, so printed scales match at any DPI/zoom.
        const inset = kind === 'Slider' ? 10 : 0;
        item.bounds = rect(left + b.x * scale, top + b.y * scale - inset,
                           b.w * scale, b.h * scale + inset * 2);
        widget.bounds = item.bounds;
    }
}

function update(id, value, title, format) {
    p[id] = value;
    changed = true;
    if (recalling) return;
    if (id in init) edited = true;
    flash(title, format(value));
    if (id === 'arp' || id === 'hold') syncNotes();
}
function bind(widget, kind, id, box, title, format = percent) {
    register(widget, id, box, kind);
    controls[id] = widget;
    widget.value = p[id];
    widget.onValueChange = v => update(id, v, title, format);
    return widget;
}

// A transparent face keeps MGFX's button hover, focus ring, hit testing and
// keyboard activation. The lit insert and moulded keycap live on the panel.
const clearStyle = { bgColor: 0, frameColor: 0, fgColor: 0, roundness: .08 };
function button(id, box, action, paint) {
    const widget = register(root.createButton(box), id, box, 'Button');
    widget.style = { ...clearStyle, fgColor: 0x90ffdfa2 };
    widget.onValueChange = action;
    faces.push(() => paint(box, widget === pressed));
    return widget;
}
function choices(id, title, box, labels, icons = false) {
    const stride = (box.w + 5) / labels.length;
    labels.forEach((label, i) => {
        const b = rect(box.x + i * stride, box.y, stride - 5, box.h);
        button(id + '-' + i, b, () => update(id, i, title, () => label),
            (r, down) => keycap(r, down, icons ? i : label, '#454b50', p[id] === i));
    });
}
function toggle(id, title, x, y, w, states, color = 0xffcc5226) {
    const box = rect(x - w / 2, y - 10, w, 20);
    const sw = root.createSwitch({ ...box, numStates: states.length });
    sw.style = { bgColor: 0xff121518, frameColor: 0xff090c0d, fgColor: color };
    bind(sw, 'Switch', id, box, title, v => states[Math.round(v * (states.length - 1))]);
    faces.push(() => {
        boxFill(x - w / 2 - 2, y - 11, w + 4, 24, '#545a5b', 12);
        boxFill(x - w / 2 - 2, y - 12, w + 4, 24, '#0d0e10', 12);
    });
}

// Keep the SVG alive alongside its controls. The index and knurling rotate
// together. The metal skirt, light and engraved scale remain stationary.
const rotor = typeof SVGImage === 'undefined' ? null : SVGImage.fromString(`
<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <circle cx="50" cy="50" r="46" stroke="#090b0d" stroke-width="7" fill="none" stroke-dasharray="3 3.02"/>
  <path d="M46 2H54V34Q50 36 46 34Z" fill="#fff9e4"/>
</svg>`);
function dial(id, title, x, y, size, format, vector = false) {
    const r = size / 2, box = rect(x - r, y - r, size, size);
    const opts = { ...box, paramIndex: widgets.length };
    const svg = !vector && rotor && root.createSVGKnob({ ...opts, svg: rotor,
        rotationRange: 270, startAngle: -135 });
    const knob = svg || root.createKnob(opts);
    if (!svg) knob.style = { ...clearStyle, fgColor: 0xdff69050, frameColor: 0x38111516 };
    bind(knob, svg ? 'SVGKnob' : 'Knob', id, box, title, format);
    faces.push(() => knobFace(x, y, r, p[id], !!svg, knob === pressed || knob === hovered));
}
function fader(id, title, x, y1, y2, color, format) {
    const box = rect(x - 18, y1, 36, y2 - y1);
    const slider = root.createSlider(box);
    slider.style = clearStyle;
    bind(slider, 'Slider', id, box, title, format);
    faces.push(() => drawFader(x, y1, y2, p[id], color, slider === pressed || slider === hovered));
}
function wheel(id, title, x) {
    const box = rect(x - 24, 664, 48, 106);
    const slider = root.createSlider(box);
    slider.style = clearStyle;
    bind(slider, 'Slider', id, box, title, id === 'bend' ? v => sign(Math.round((v - .5) * 400)) + ' ct' : percent);
    faces.push(() => drawWheel(x, p[id], title));
}

// ---------------------------------------------------------------- Front panel
const waves = ['Triangle', 'Sawtooth', 'Square', 'Pulse'];
const ranges = ['16\'', '8\'', '4\''];
const pad = rect(1204, 445, 176, 116);
const monitor = rect(912, 445, 256, 90);
let scope, spectrum, history, meters;
function buildPanel() {
    button('patch-menu', rect(425, 38, 72, 55), browsePatches, () => {});
    button('patch-name', nameBox, editName, () => {});
    for (let i = 0; i < 8; i++) {
        button('patch-' + (i + 1), rect(668 + i * 46, 56, 40, 40), () => selectPatch(i),
            (b, down) => keycap(b, down, String(i + 1), [ink, gold, flame, red][i >> 1], i === slot));
    }
    button('write', rect(1050, 32, 62, 28), () => {
        writing = !writing;
        until = 0;
    }, (b, down) => keycap(b, down, 'WRITE', writing ? red : '#555b60'));
    button('init', rect(1050, 69, 62, 28), () => {
        writing = false;
        loadPatch({ ...init, name: 'Init Tone' });
        edited = true;
    }, (b, down) => keycap(b, down, 'INIT'));
    meters = [58, 74].map((y, i) => {
        const b = rect(1163, y, 126, 10);
        const meter = register(root.createLEDMeter({ ...b, numSegments: 18 }), 'output-' + i, b, 'LEDMeter');
        meter.direction = 1;
        meter.setRange(-54, 0);
        meter.setThresholds(-18, -6);
        return meter;
    });
    dial('volume', 'Master volume', 1348, 60, 56);

    // Low-frequency oscillator
    dial('rate', 'LFO rate', 95, 216, 49, v => (0.1 * 150 ** v).toFixed(2) + ' Hz');
    dial('depth', 'LFO depth', 177, 216, 49);
    choices('lfo', 'LFO shape', rect(66, 283, 140, 38), waves.slice(0, 3), true);
    toggle('target', 'LFO destination', 136, 362, 48, ['Pitch', 'Filter'], 0xff377ba4);

    // Two oscillators share the same panel layout.
    for (const [id, y] of [['A', 219], ['B', 336]]) {
        choices('wave' + id, 'VCO ' + id, rect(257, y - 19, 138, 38), waves, true);
        toggle('range' + id, 'VCO ' + id + ' range', 436, y, 59, ranges, 0xff377ba4);
        dial('tune' + id, 'VCO ' + id + ' tuning', 496, y, 42,
            id === 'A' ? v => sign(Math.round(v * 24 - 12)) + ' st' : v => sign(Math.round(v * 100 - 50)) + ' ct');
    }

    fader('mixA', 'VCO A level', 573, 198, 362, ink);
    fader('mixB', 'VCO B level', 629, 198, 362, ink);
    fader('noise', 'Noise level', 685, 198, 362, ink);
    dial('cutoff', 'Cutoff', 788, 231, 76, v => hz(cutoffHz(v)));
    dial('res', 'Resonance', 910, 231, 76);
    dial('env', 'Filter envelope', 769, 337, 45, percent, true);
    dial('track', 'Key tracking', 928, 337, 45, percent, true);
    toggle('mode', 'Filter mode', 849, 337, 65, ['Low pass', 'Band pass', 'High pass']);

    fader('attack', 'Attack', 1024, 197, 313, flame, v => seconds(.004 + 3 * v * v));
    fader('decay', 'Decay', 1076, 197, 313, flame, v => seconds(.025 + 2 * v * v));
    fader('sustain', 'Sustain', 1128, 197, 313, flame);
    fader('release', 'Release', 1180, 197, 313, flame, v => seconds(.012 + 4 * v * v));
    dial('speed', 'Chorus rate', 1268, 216, 49, v => (.1 + 3 * v * v).toFixed(2) + ' Hz');
    dial('amount', 'Chorus depth', 1347, 216, 49);
    choices('chorus', 'Chorus', rect(1238, 283, 139, 38), ['OFF', 'I', 'II']);
    toggle('gate', 'Amplifier', 1307, 362, 48, ['Envelope', 'Gate']);

    // Performance controls. Sixteen sliders in one shared velocity graph,
    // each paired with a gate button beneath it.
    toggle('arp', 'Arpeggiator', 85, 479, 46, ['Off', 'On']);
    toggle('hold', 'Hold notes', 155, 479, 46, ['Off', 'On']);
    dial('tempo', 'Tempo', 255, 480, 52, v => bpm(v) + ' BPM', true);
    choices('order', 'Arp order', rect(58, 540, 151, 34), ['UP', 'DN', 'U/D']);
    toggle('division', 'Step length', 255, 558, 64, ['1/4', '1/8', '1/16']);
    for (let i = 0; i < 16; i++) {
        const x = 328 + i * 35;
        const b = rect(x, 452, 31, 54);
        const velocity = register(root.createSlider(b), 'velocity-' + (i + 1), b, 'Slider');
        velocity.style = clearStyle;
        velocity.value = steps[i];
        velocity.onValueChange = v => {
            steps[i] = v;
            flash('Velocity ' + (i + 1), Math.round(127 * v));
        };
        button('gate-' + (i + 1), rect(x, 536, 31, 38), () => {
            gates[i] = !gates[i];
            flash('Step ' + (i + 1), gates[i] ? 'On' : 'Off');
        }, (r, down) => keycap(r, down, String(i + 1), [red, flame, gold, ink][i >> 2], gates[i]));
    }
    scope = register(root.createScope({ ...monitor, bufferSize: 512 }), 'scope', monitor, 'Scope');
    scope.lineColor = 0xff7dfbd6;
    scope.showGrid = true;
    spectrum = register(root.createSpectrum({ ...monitor, numBins: 48 }), 'spectrum', monitor, 'Spectrum');
    spectrum.frequencyScale = 0;
    spectrum.displayStyle = 0;
    spectrum.setRangeDB(-78, -6);
    spectrum.setGradient(0xff278174, 0xff9bffcd);
    history = register(root.createDisplay({ ...monitor, historySize: 192 }), 'history', monitor, 'Display');
    history.setRange(-54, 0);
    history.filled = true;
    const views = [scope, spectrum, history];
    views.forEach((widget, i) => {
        widget.style = { bgColor: 0, frameColor: 0x77457769, fgColor: 0xff74dfc7, roundness: 0 };
        widget.hidden = i !== view;
        button(widget.name + '-view', rect(912 + 87 * i, 547, 82, 27), () => {
            view = i;
            views.forEach((w, j) => { w.hidden = j !== view; });
        }, (r, down) => keycap(r, down, ['SCOPE', 'SPECTRUM', 'LEVEL'][i], i === view ? '#477c75' : '#41464b'));
    });
    for (const direction of [-1, 1]) {
        button('octave-' + direction, rect(123 + 52 * direction - 18, 613, 36, 26),
            () => transpose(direction), (r, down) => keycap(r, down, direction < 0 ? '−' : '+'));
    }
    wheel('bend', 'PITCH', 82);
    wheel('mod', 'MOD', 164);
}

// ---------------------------------------------------------------- Screen printing
function boxFill(x, y, w, h, color, r = 0) {
    ctx.fillStyle = color;
    if (!r) return ctx.fillRect(x, y, w, h);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
}
function circle(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
}
function line(x, y, u, v, color, w = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
}
function gradient(y, h, ...stops) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
}
function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    circle(x, y, r, g);
}
function text(str, x, y, size = 12, color = ink, family = 'Helvetica Neue', align = 'center') {
    ctx.font = size + 'px ' + family;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(String(str), x, y);
}
// Cache the fixed bold legends. Variable values use fillText instead.
const labels = new Map();
function print(str, x, y, size = 12, color = ink, tracking = .55) {
    const id = str + '/' + size + '/' + color + '/' + tracking;
    if (!labels.has(id)) {
        const builder = new ParagraphBuilder({ maxLines: 1 });
        builder.pushStyle({ fontFamily: 'Helvetica Neue', bold: true, fontSize: size,
                            color, letterSpacing: tracking });
        builder.addText(str);
        const label = builder.build();
        label.layout(400);
        labels.set(id, label);
        builder.dispose();
    }
    const label = labels.get(id);
    label.paint(x - label.longestLine / 2, y - label.height / 2);
}
function lamp(x, y, on, r = 4) {
    circle(x, y + 1, r + 1.5, 'rgba(255,255,255,.15)');
    circle(x, y, r + 1.4, '#100e0c');
    circle(x, y, r, on ? '#fc3216' : '#461e19');
    if (on) {
        glow(x, y, 4 * r, 'rgba(255,50,0,.63)');
        circle(x, y, r * .7, '#ff8a57');
    }
    circle(x - r * .24, y - r * .38, r * .28, on ? '#ffebbe' : '#824135');
}
function recess(x, y, w, h) {
    boxFill(x - 3, y - 2, w + 6, h + 6, '#555a5c', 5);
    boxFill(x - 3, y - 4, w + 6, h + 7, '#101214', 5);
    boxFill(x - 1, y - 1, w + 2, h + 2, '#06080a', 3);
}
function waveGlyph(x, y, i, color) {
    const paths = [[-10,4, -5,-4, 5,4, 10,-4], [-10,4, -1,-4, -1,4, 9,-4, 9,4],
                   [-10,4, -10,-4, 0,-4, 0,4, 10,4, 10,-4], [-10,4, -10,-4, -5,-4, -5,4, 5,4, 5,-4, 10,-4]];
    const points = paths[i];
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x + points[0], y + points[1]);
    for (let j = 2; j < points.length; j += 2) ctx.lineTo(x + points[j], y + points[j + 1]);
    ctx.stroke();
}
function keycap(b, down, label, color = '#484d51', lit) {
    const { x, y, w, h } = b;
    const bright = [ink, red, flame, gold].includes(color);
    const mark = bright ? '#211f1c' : ink;
    const dy = y + (down ? 3 : 0), faceH = h - 4;
    boxFill(x - 2, y - 2, w + 4, h + 5, '#101214', 4);
    boxFill(x - 1, y + 2, w + 3, h + 3, 'rgba(0,0,0,.48)', 3);
    boxFill(x, dy, w, h, color, 3);
    boxFill(x, dy, w, h, 'rgba(0,0,0,.44)', 3);
    boxFill(x, dy, w, faceH, color, 3);
    boxFill(x, dy, w, faceH, gradient(dy, faceH, 'rgba(255,255,255,.13)',
        'rgba(20,12,0,.03)', 'rgba(0,0,0,.09)'), 3);
    boxFill(x + 2, dy + .7, w - 4, 1, 'rgba(255,255,255,.27)');
    boxFill(x + 2, dy + faceH - 1.3, w - 4, .8, 'rgba(255,255,255,.14)');
    const cx = x + w / 2, cy = dy + faceH / 2 + (lit === undefined ? 0 : 4);
    if (lit !== undefined) lamp(cx, dy + 7, lit, 2.9);
    if (typeof label === 'number') waveGlyph(cx, cy + 1, label, mark);
    else print(label, cx, cy, bright && label !== 'WRITE' ? 15 : 11, mark, .35);
}

function knobFace(x, y, r, v, svg, hot) {
    const large = r > 32;
    const count = large ? 40 : 20;
    for (let i = 0; i <= count; i++) {
        const a = TAU * (.375 + .75 * i / count), c = Math.cos(a), s = Math.sin(a);
        const major = !(i % (large ? 4 : 5)), r1 = r + 3, r2 = r1 + (major ? 7 : 3);
        line(x + r1 * c, y + r1 * s, x + r2 * c, y + r2 * s, major ? ink : '#adb5b5', major ? 1.7 : 1);
    }
    if (large) {
        for (const i of [0, 2, 8, 10]) {
            const a = TAU * (.375 + .075 * i);
            text(i, x + (r + 15) * Math.cos(a), y + (r + 15) * Math.sin(a), 11, dim);
        }
    }
    glow(x + 2, y + r * .22, r * 1.38, 'rgba(0,0,0,.84)');
    circle(x, y + 3, r + 1.3, 'rgba(0,0,0,.58)');
    circle(x, y, r + 1, hot ? flame : '#101112');
    circle(x, y, r, gradient(y - r, r * 2, '#797f82', '#303338', '#101113'));
    circle(x, y, r * .83, '#101214');
    circle(x - .25, y - 1, r * .795, gradient(y - r, r * 2, '#8b8e8c', '#373a3d', '#141618'));
    circle(x, y, r * .72, gradient(y - r, 2 * r, '#53575a', '#323539', '#222427'));
    if (svg) {
        const a = TAU * (.375 + .75 * v);
        circle(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4), 2, flame);
    }
}
function drawFader(x, y1, y2, value, stripe, hot) {
    const y = y2 - value * (y2 - y1);
    for (let i = 0; i <= 10; i++) {
        const ty = y2 - i * (y2 - y1) / 10;
        const major = i % 5 === 0;
        const len = major ? 16 : 12;
        line(x - len, ty, x + len, ty, major ? '#e5dfd1' : '#858e92', major ? 1.8 : 1);
    }
    boxFill(x - 4.5, y1 - 7, 9, y2 - y1 + 16, '#585c5d', 4);
    boxFill(x - 4.5, y1 - 8, 9, y2 - y1 + 16, '#090b0c', 4);
    boxFill(x - 1, y1 - 6, 2, y2 - y1 + 12, '#181a1d');
    boxFill(x - 16, y - 11, 34, 31, 'rgba(0,0,0,.46)', 3);
    boxFill(x - 16, y - 14, 32, 29, hot ? flame : '#090a0c', 3);
    boxFill(x - 15, y - 13, 30, 26, gradient(y - 13, 26,
        '#888d8c', '#24272a', '#383c3d', '#454848', '#181a1c'), 2);
    for (const j of [-10, -7, 6, 9]) {
        boxFill(x - 13, y + j, 26, 1, '#121314');
        boxFill(x - 13, y + j + 1, 26, .7, '#797e80');
    }
    boxFill(x - 14, y - 2, 28, 4, stripe);
}
function drawWheel(x, v, name) {
    recess(x - 21, 657, 42, 121);
    boxFill(x - 16, 659, 32, 116, gradient(659, 116, '#07080a', '#505459',
        '#313538', '#272b2e', '#07080a'), 5);
    const center = 770 - 106 * v;
    for (let y = center % 6 + 660; y < 774; y += 6) {
        boxFill(x - 15, y, 30, 3, '#121315', 1);
        boxFill(x - 14, y, 28, .85, '#696d6f');
    }
    boxFill(x - 16, center - 4, 32, 8, '#0f1012', 2);
    boxFill(x - 15, center - 2, 30, 4, flame, 1);
    print(name, x, 798, 11);
}

// An original slatted sun emblem and extended geometric wordmark.
function badge() {
    ctx.save();
    ctx.beginPath();
    ctx.arc(94, 63, 34, 0, TAU);
    ctx.clip();
    boxFill(59, 29, 70, 22, gold);
    for (let i = 0; i < 6; i++) boxFill(59, 53 + i * 8, 70, 6, [gold,'#ff9a41',flame,flame,red,red][i]);
    ctx.restore();
    ctx.save();
    ctx.setTransform(scale, 0, -scale * .14, scale, left + 146 * scale, top + 33 * scale);
    const shapes = [
        'M0 0H10V15H31V0H41V40H31V23H10V40H0Z',
        'M47 0H84V8H57V16H81V24H57V32H84V40H47Z',
        'M90 0H100V31H124V40H90Z M129 0H139V40H129Z',
        'M160 0H173Q188 0 188 15V25Q188 40 173 40H160Q145 40 145 25V15Q145 0 160 0Z M162 9Q155 9 155 16V24Q155 31 162 31H171Q178 31 178 24V16Q178 9 171 9Z',
        'M193 17H211V25H193Z M254 11H244Q244 7 238 7H232Q226 7 226 15Q229 13 233 13H243Q255 13 255 25V28Q255 40 242 40H229Q216 40 216 26V16Q216 0 231 0H242Q254 0 254 11Z M226 26Q226 32 232 32H239Q245 32 245 26Q245 21 239 21H232Q226 21 226 26Z'
    ];
    shapes.forEach((d, i) => {
        ctx.fillStyle = i === 4 ? flame : ink;
        ctx.fill(new Path2D(d));
    });
    ctx.restore();
    print('POLYPHONIC SYNTHESIZER', 270, 91, 12, ink, 3.35);
}
function digit(x, y, n) {
    const mask = [63,6,91,79,102,109,125,7,127,111][n];
    const segments = [[3,0,15,4], [18,3,4,16], [18,22,4,16], [3,37,15,4],
                      [0,22,4,16], [0,3,4,16], [3,18.5,15,4]];
    segments.forEach(([dx, dy, w, h], i) => {
        const on = mask & (1 << i);
        if (on) boxFill(x + dx - 1, y + dy - 1, w + 2, h + 2, 'rgba(255,43,0,.18)', 2);
        boxFill(x + dx, y + dy, w, h, on ? '#ff5433' : '#361714', 1);
    });
}
function readout() {
    recess(420, 32, 226, 65);
    boxFill(420, 32, 226, 65, gradient(32, 65, '#100e0c', '#211510', '#100d0b'), 3);
    glow(460, 63, 45, 'rgba(202,41,7,.21)');
    digit(434, 44, 0);
    digit(462, 44, slot + 1);
    circle(491, 82, 2.6, edited ? red : '#49201b');
    line(488, 48, 491, 51, '#bc6749', 1.4);
    line(491, 51, 494, 48, '#bc6749', 1.4);
    line(500, 41, 500, 88, '#68402a');
    if (nameInput.focused) {
        text('EDIT NAME', 512, 50, 11, '#e89658', 'Menlo', 'left');
        nameInput.paint(511, 63);
        return;
    }
    const title = writing ? 'WRITE PATCH' : now < until ? legend.toUpperCase() : 'PATCH MEMORY';
    const name = writing ? 'Select 1-8' : now < until ? reading : p.name;
    text(title, 512, 50, 11, '#e89658', 'Menlo', 'left');
    text(name, 512, 74, Math.min(18, 212 / name.length), '#ffb562', 'Menlo', 'left');
    boxFill(423, 34, 220, 1, 'rgba(255,255,255,.09)');
}

// ---------------------------------------------------------------- Chassis
function endCheek(x, side) {
    const g = ctx.createLinearGradient(x, 0, x + 30, 0);
    for (const [t, color] of [[0, '#24160f'], [.1, '#6c3b24'], [.17, '#bb7951'],
                 [.26, '#885034'], [.75, '#673822'], [.93, '#412317'], [1, '#160f0a']]) {
        g.addColorStop(t, color);
    }
    boxFill(x, 1, 30, H - 2, g, 5);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x + 1, 2, 28, H - 4, 5);
    ctx.clip();
    for (let i = 0; i < 39; i++) {
        const u = x + i * .85 - 2, a = Math.sin(i * 2 + side);
        ctx.beginPath();
        ctx.moveTo(u, 0);
        ctx.bezierCurveTo(u + a * 5, 202, u - 6, 413, u + 1, 549);
        ctx.bezierCurveTo(u + 6, 640, u + a * 9, 782, u, H);
        ctx.strokeStyle = i % 4 ? 'rgba(45,14,4,.24)' : 'rgba(247,170,109,.16)';
        ctx.lineWidth = 1.2 + a;
        ctx.stroke();
    }
    boxFill(x, 2, 30, 4, 'rgba(255,220,170,.28)');
    boxFill(x, H - 16, 30, 16, gradient(H - 16, 16, 'rgba(0,0,0,0)', 'rgba(0,0,0,.75)'));
    ctx.restore();
}
function chassis() {
    boxFill(0, 0, W, H, '#101114');
    boxFill(30, 3, W - 60, 593, gradient(3, 593, '#373c40', '#292d30', '#262a2d', '#202326'));
    boxFill(30, 3, W - 60, 2, '#606468');
    boxFill(31, 7, W - 62, 4, '#212426');
    boxFill(31, 11, W - 62, 1, '#464a4d');
    boxFill(30, 592, W - 60, 231, gradient(592, 231, '#303438', '#25292c', '#191c1f'));
    boxFill(30, 588, W - 60, 4, '#0b0d0e');
    boxFill(30, 592, W - 60, 1, '#686b6b');
    endCheek(0, 0);
    endCheek(W - 30, 1);
    for (const x of [42, W - 42]) {
        for (const y of [24, 397, 578]) {
            circle(x, y + 1, 5.6, '#53575a');
            circle(x, y, 5.6, '#0b0d0e');
            circle(x, y, 4.6, gradient(y - 5, 10, '#787f80', '#36393c', '#191a1c'));
            line(x - 2.8, y + 1.3, x + 2.8, y - 1.3, '#0e0e0d', 1.8);
            line(x + 1.3, y + 2.8, x - 1.3, y - 2.8, '#0e0e0d', 1.8);
        }
    }
}
function ruled(x1, x2, y, name, space, color = ink) {
    const x = (x1 + x2) / 2;
    line(x1, y, x - space / 2, y, '#879095');
    line(x + space / 2, y, x2, y, '#879095');
    print(name, x, y, 12, color, 1.6);
}
function panel() {
    chassis();
    badge();
    readout();
    ruled(667, 1031, 35, 'PROGRAM SELECT', 162);
    ruled(1145, 1293, 35, 'OUTPUT', 82);
    print('L', 1149, 63, 11);
    print('R', 1149, 79, 11);
    recess(1160, 54, 132, 34);
    for (let i = 0; i < 4; i++) text(['−54','−36','−18','0'][i], 1166 + i * 40, 100, 10, dim);
    print('VOLUME', 1348, 105, 11);
    const sections = [
        [48, 224, 'LFO', blue], [232, 528, 'OSCILLATORS', blue],
        [536, 714, 'MIXER', ink], [722, 975, 'FILTER', flame],
        [983, 1215, 'ENVELOPE', flame], [1223, 1392, 'VCA  /  CHORUS', ink]
    ];
    for (const [a, b, title, color] of sections) {
        boxFill(a, 122, b - a, 25, color, 2);
        print(title, (a + b) / 2, 134.5, 14, dark, 1.75);
        if (a > 48) line(a - 4, 154, a - 4, 384, '#697074');
    }
    lamp(207, 134, Math.sin(TAU * now * .1 * 150 ** p.rate) > 0, 3.5);
    print('RATE', 95, 168);
    print('DEPTH', 177, 168);
    ruled(65, 207, 265, 'WAVE', 64, dim);
    print('PITCH', 86, 362, 11);
    print('VCF', 183, 362, 11);
    for (const [i, y] of [[0, 219], [1, 336]]) {
        print(i ? 'B' : 'A', 244, y, 15, blue);
        print('WAVEFORM', 326, y - 49);
        print('RANGE', 436, y - 49);
        print(i ? 'FINE' : 'TUNE', 496, y - 49);
        ranges.forEach((label, j) => print(label, 415 + j * 21, y - 23, 10, dim));
        text(i ? '±50 ct' : '±12 st', 496, y + 35, 10, dim);
    }
    line(246, 267, 515, 267, '#60676a');
    for (const [x, name] of [[573, 'A'], [629, 'B'], [685, 'NOISE'], [788, 'CUTOFF'],
            [910, 'RESONANCE'], [1024, 'A'], [1076, 'D'], [1128, 'S'], [1180, 'R'],
            [1268, 'RATE'], [1347, 'DEPTH']]) print(name, x, 168);
    for (const n of [0, 5, 10]) {
        text(n, 546, 362 - n * 16.4, 10, dim);
        text(n, 996, 313 - n * 11.6, 10, dim);
    }
    print('ENV', 769, 294);
    print('MODE', 849, 294);
    print('KEY TRK', 928, 294);
    ['LP','BP','HP'].forEach((label, j) => print(label, 825 + j * 24, 315, 10, dim));
    envelope();
    ruled(1238, 1377, 265, 'CHORUS', 81, dim);
    print('ENV', 1258, 362, 11);
    print('GATE', 1358, 362, 11);
    line(54, 397, 1386, 397, '#888f8f');
    for (const x of [308, 900, 1188]) line(x, 411, x, 574, '#63696b');
    ruled(54, 294, 420, 'ARPEGGIATOR', 131);
    ruled(328, 884, 420, 'STEP VELOCITY', 150);
    ruled(912, 1168, 420, 'MONITOR', 92);
    ruled(1204, 1380, 420, 'X-Y FILTER', 114);
    print('ARP', 85, 451);
    print('HOLD', 155, 451);
    print('MODE', 134, 521, 11, dim);
    print('TEMPO', 255, 437, 11, dim);
    text(bpm(p.tempo) + ' BPM', 255, 518, 12, gold, 'Menlo');
    ['4','8','16'].forEach((label, j) => print(label, 231 + j * 24, 537, 10, dim));
    rhythm();
    surface(monitor, '#102423', '#24443c', 12, 6);
    xyFilter();
    text('OCTAVE', 123, 609, 10, dim);
    text(sign(octave), 123, 630, 16, gold, 'Menlo');
    keyboard();
}

function surface(b, bg, grid, cols, rows) {
    const { x, y, w, h } = b;
    recess(x, y, w, h);
    boxFill(x, y, w, h, bg, 2);
    for (let i = 1; i < cols; i++) line(x + i * w / cols, y, x + i * w / cols, y + h, grid, .8);
    for (let i = 1; i < rows; i++) line(x, y + i * h / rows, x + w, y + i * h / rows, grid, .8);
}
function envelope() {
    const peak = 1011 + p.attack * 46;
    const valley = peak + 9 + p.decay * 46;
    const tail = 1189 - 14 - p.release * 49;
    const y = 374 - p.sustain * 29;
    const pts = [[1004,374], [peak,345], [valley,y], [tail,y], [1192,374]];
    boxFill(996, 338, 204, 43, '#1a2023', 3);
    for (let i = 1; i < pts.length; i++) {
        const [x1,y1] = pts[i - 1], [x2,y2] = pts[i];
        line(x1, y1, x2, y2, flame, 1.75);
        if (i < 4) circle(x2, y2, 2.5, ink);
    }
}
function rhythm() {
    surface(rect(328, 445, 556, 68), '#101416', '#363e41', 16, 4);
    for (let i = 0; i < 16; i++) {
        const x = 328 + 35 * i, h = Math.max(2, steps[i] * 54);
        const color = [red, flame, gold, ink][i >> 2];
        boxFill(x + 5, 506 - h, 21, h, gates[i] ? color : '#44494a', 1);
        for (let dy = 5; dy < h; dy += 5) boxFill(x + 5, 506 - dy, 21, 1, 'rgba(0,0,0,.28)');
        boxFill(x + 5, 522, 21, 3, i === playhead ? '#ffe4ab' : '#0c0e0f', 1);
        if (i === playhead) glow(x + 15, 523, 18, 'rgba(255,119,24,.6)');
    }
}
function xyFilter() {
    surface(pad, '#171c20', '#393f40', 10, 6);
    const x = pad.x + p.cutoff * pad.w, y = pad.y + (1 - p.res) * pad.h;
    line(pad.x, y, pad.x + pad.w, y, '#b46945', 1);
    line(x, pad.y, x, pad.y + pad.h, '#b46945', 1);
    glow(x, y, 24, 'rgba(255,111,26,.54)');
    circle(x, y, 8, flame);
    circle(x, y, 6, '#49281f');
    circle(x, y, 3.5, gold);
    print('X   CUTOFF', 1241, 577, 10, dim);
    print('Y   RES', 1353, 577, 10, dim);
}

// ---------------------------------------------------------------- Keybed
const blacks = [], whites = [];
const blackNotes = [1, 3, 6, 8, 10];
const keyboardX = 215, keyWidth = 41;
for (let i = 0; i < 49; i++) {
    const note = i + 36, x = keyboardX + whites.length * keyWidth;
    if (blackNotes.includes(i % 12)) {
        const offset = [-3, 3, -4, 0, 4][blackNotes.indexOf(i % 12)];
        blacks.push({ note, ...rect(x - 12 + offset, 603, 24, 128) });
    } else whites.push({ note, ...rect(x, 603, keyWidth, 204) });
}
function keyAt(x, y) {
    return blacks.find(k => inside(k, x, y)) || whites.find(k => inside(k, x, y));
}
function keyboard() {
    boxFill(202, 602, 1206, 217, '#08090b', 3);
    boxFill(208, 604, 1196, 5, '#8c3027');
    const ivory = gradient(609, 191, '#a9a799', '#e2ded1', '#ece9dc', '#faf6e7', '#f7f2e4');
    const ebony = gradient(610, 111, '#111214', '#303336', '#25282b', '#191b1d');
    const active = gradient(609, 190, '#89877c', '#d4cebc', '#f8ba78');
    function down(note) { return sounding.has(note) || held.has(note); }
    for (const { note, x, w } of whites) {
        const hit = down(note), h = hit ? 195 : 190;
        boxFill(x, 610, w - 1, 201, '#66645e', 4);
        boxFill(x, 609, w - 1, 199, gradient(795, 13, '#87867c', '#ccc5b7', '#a49e90'), 4);
        boxFill(x, 609, w - 2, h, hit ? active : ivory, 3);
        boxFill(x + 1, 608 + h, w - 4, 1, 'rgba(255,255,255,.75)');
        if (note === hoveredNote || hit) boxFill(x + 3, 600 + h, w - 8, 4, hit ? flame : '#ccb99b', 1);
        if (note % 12 === 0) text('C' + (note / 12 - 1 + octave), x + 19, 779, 10, '#878477');
    }
    for (const { note, x, w } of blacks) {
        const hit = down(note);
        boxFill(x - 2, 609, w + 8, 128, 'rgba(30,24,17,.22)', 5);
        boxFill(x, 609, w + 3, 125, 'rgba(30,24,17,.36)', 4);
        boxFill(x, 609, w, 122, '#060709', 4);
        boxFill(x + 1, 609, w - 2, 119, '#161719', 3);
        boxFill(x + 2, 609, w - 4, hit ? 115 : 108, hit ? '#70412b' : ebony, 2);
        boxFill(x + 2, 610, 1, 103, '#505255');
        boxFill(x + 3, hit ? 722 : 716, w - 6, 1.5, hit || note === hoveredNote ? flame : '#494b4c');
    }
    boxFill(213, 608, 1190, 19, gradient(608, 19, 'rgba(0,0,0,.52)', 'rgba(0,0,0,0)'));
}

// ---------------------------------------------------------------- Performance
const mapping = 'awsedftgyhujkolp;';
const fingers = new Map();  // keyboard keys + mouse can share a note
const held = new Set(), sounding = new Set();
let playhead = -1, nextStep = 0, gateEnd = 0, arpIndex = 0, velocity = 1;
let pressed = null, hovered = null, hoveredNote = -1, drag = '';

function transpose(direction) {
    octave = clamp(octave + direction, -2, 2);
    sendNotes();
    flash('Keyboard', sign(octave) + ' oct');
}
function play(notes, level = 1) {
    sounding.clear();
    for (const note of notes.slice(-6)) sounding.add(note);
    velocity = level;
    sendNotes();
}
function syncNotes() {
    if (!p.hold) {
        held.clear();
        for (const note of fingers.values()) held.add(note);
    }
    if (p.arp && held.size) {
        if (playhead < 0) {
            nextStep = now;
            arpIndex = 0;
            advance();
        }
    } else {
        playhead = -1;
        play([...held]);
    }
}
function advance() {
    if (!p.arp || !held.size) return;
    if (now >= nextStep) {
        const length = 60 / bpm(p.tempo) / (2 ** (2 * p.division));
        nextStep = Math.max(now, nextStep + length);
        gateEnd = nextStep - .27 * length;
        playhead = (playhead + 1) % 16;
        const chord = [...held].sort((a, b) => a - b);
        if (p.order === 1) chord.reverse();
        if (p.order === 2) chord.push(...chord.slice(1, -1).reverse());
        const note = chord[arpIndex++ % chord.length];
        play(gates[playhead] && steps[playhead] ? [note] : [], steps[playhead]);
    } else if (sounding.size && now >= gateEnd) play([]);
}
function finger(source, note) {
    if (fingers.get(source) === note) return;
    if (note === undefined) fingers.delete(source);
    else {
        if (p.hold && !fingers.size) held.clear();
        fingers.set(source, note);
        held.add(note);
        if (!audioStarted) startAudio().catch(e => console.warn('Helio-6: ' + e.message));
    }
    syncNotes();
}
function releaseAll() {
    fingers.clear();
    held.clear();
    controls.hold.value = 0;
    controls.bend.value = .5;
    syncNotes();
    pressed = null;
    writing = false;
    drag = '';
}

// XY writes through the very same native parameters as the two filter knobs.
function movePad(x, y) {
    controls.cutoff.value = clamp((x - pad.x) / pad.w);
    controls.res.value = clamp(1 - (y - pad.y) / pad.h);
    flash('Cutoff / Res', hz(cutoffHz(p.cutoff)) + ' ' + percent(p.res));
}
const nameBox = rect(505, 38, 137, 55);
const nameInput = new TextInput({ width: 131, fontSize: 15, fontFamily: 'Menlo' });
function editName() {
    if (nameInput.focused) return;
    writing = false;
    nameInput.text = p.name;
    nameInput.focused = true;
    nameInput.selectAll();
}
function finishName(commit) {
    const name = Array.from(nameInput.text.replace(/[\r\n]/g, ' ').trim()).slice(0, 12).join('');
    if (commit && name && name !== p.name) {
        p.name = name;
        edited = true;
    }
    nameInput.focused = false;
    until = 0;
}
function point(e) {
    const x = (e.clientX - left) / scale, y = (e.clientY - top) / scale;
    hovered = widgets.find(item => inside(item.bounds, e.clientX, e.clientY) && !item.widget.hidden)?.widget;
    hoveredNote = keyAt(x, y)?.note;
    return { x, y };
}
canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const { x, y } = point(e);
    if (nameInput.focused && !inside(nameBox, x, y)) finishName(true);
    pressed = hovered;
    if (inside(pad, x, y)) {
        drag = 'pad';
        movePad(x, y);
    } else if (hoveredNote !== undefined) {
        drag = 'keys';
        finger('mouse', hoveredNote);
    }
});
canvas.addEventListener('mousemove', e => {
    const { x, y } = point(e);
    if (drag === 'pad') movePad(x, y);
    if (drag === 'keys') finger('mouse', hoveredNote);
});
canvas.addEventListener('mouseup', () => {
    if (pressed === controls.bend) controls.bend.value = .5;
    if (drag === 'keys') finger('mouse');
    drag = '';
    pressed = null;
});
canvas.addEventListener('textinput', e => {
    if (nameInput.focused && (nameInput.hasSelection() || nameInput.text.length < 12)) {
        nameInput.onTextInput(e.data);
    }
});
canvas.addEventListener('keydown', e => {
    if (nameInput.focused) {
        if (e.key === 'Escape' || e.key === 'Tab') finishName(e.key === 'Tab');
        else nameInput.onKeyDown(e.key, e.shiftKey, e.ctrlKey, e.altKey, e.metaKey);
        return;
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const i = key.length === 1 ? mapping.indexOf(key) : -1;
    if (key === 'i') inspecting = !inspecting;
    else if (i >= 0) finger(key, 60 + i);
    else if (key === 'z' || key === 'x') transpose(key === 'z' ? -1 : 1);
    else if (/^[1-8]$/.test(key)) selectPatch(Number(key) - 1);
    else if (key === 'escape') releaseAll();
});
canvas.addEventListener('keyup', e => {
    if (nameInput.focused && e.key === 'Enter') finishName(true);
    const key = e.key.toLowerCase();
    if (fingers.has(key)) finger(key);
});
canvas.addEventListener('blur', () => {
    if (nameInput.focused) finishName(false);
    releaseAll();
});

// The optional inspector draws after the native controls. Its rectangles are
// in window coordinates, so it also shows the extra grab area on a slider.
let inspecting = false;
setOverlayRender(() => {
    if (!inspecting) return;
    const ui = overlayCtx;
    const current = pressed || hovered;
    let detail = 'Point at a control to see its MGFX factory, tag and value';
    ui.save();
    for (const { widget, bounds: b, kind } of widgets) {
        if (widget.hidden) continue;
        const active = current === widget;
        ui.lineWidth = active ? 2 : 1;
        ui.strokeStyle = active ? gold : 'rgba(109,247,227,.56)';
        ui.strokeRect(b.x, b.y, b.w, b.h);
        if (active) {
            const control = mgfx.getWidgetByTag(widget.tag);
            detail = 'root.create' + kind + '()    #' + control.tag + '  ' + control.name;
            if (['Knob','SVGKnob','Slider','Switch'].includes(kind)) {
                detail += '    value ' + control.value.toFixed(3);
            }
        }
    }
    if (drag === 'pad') detail = 'Canvas XY    cutoff ' + p.cutoff.toFixed(3) + '    res ' + p.res.toFixed(3);
    if (hoveredNote !== undefined && !current) detail = 'Canvas keyboard    MIDI note ' + (hoveredNote + 12 * octave);
    ui.translate(left, top);
    ui.scale(scale, scale);
    ui.fillStyle = 'rgba(14,19,22,.96)';
    ui.fillRect(295, 745, 1028, 42);
    ui.font = '16px Menlo';
    ui.textAlign = 'left';
    ui.textBaseline = 'middle';
    ui.fillStyle = '#7dfbd6';
    ui.fillText(widgets.length + ' WIDGETS', 317, 766);
    ui.fillStyle = ink;
    ui.fillText(detail, 460, 766);
    ui.fillStyle = gold;
    ui.fillText('[I] CLOSE', 1210, 766);
    ui.restore();
});

// ---------------------------------------------------------------- Monitor
// Before the first note (and in a silent raster render), show a free-running
// preview of the oscillator mix. Only actual output drives the two peak meters.
const trace = new Float32Array(512), bins = new Float32Array(48);
const samples = new Float32Array(2048), fft = new Float32Array(1024);
const peaks = [-60, -60];
let audioStarted = false, synth, analyser;
function preview() {
    function wave(phase, type) {
        const t = phase - Math.floor(phase);
        if (!type) return 1 - 4 * Math.abs(t - .5);
        if (type === 1) return 2 * t - 1;
        const width = type === 2 ? .5 : .25;
        return 2 * ((t < width ? 1 : 0) - width);
    }
    const a = 2 ** (p.rangeA * 2 - 1 + Math.round(p.tuneA * 24 - 12) / 12);
    const b = 2 ** (p.rangeB * 2 - 1 + (p.tuneB - .5) / 12);
    let low = 0;
    for (let i = 0; i < trace.length; i++) {
        const phase = i / trace.length * 3.2 + now * .16;
        const sum = p.mixA * wave(a * phase, p.waveA) + p.mixB * wave(b * phase + .18, p.waveB)
            + p.noise * Math.sin(1.32 * i * i + now * 21);
        low += (.05 + .9 * p.cutoff ** 2) * (sum - low);
        trace[i] = low * .62;
    }
}
function updateMonitor(dt) {
    const peak = Math.max(...peaks);
    const live = analyser && peak > -54;
    if (view === 0) {
        if (live) {
            analyser.getFloatTimeDomainData(samples);
            let start = 1;
            while (start < 1024 && !(samples[start - 1] < 0 && samples[start] >= 0)) start++;
            const gain = Math.min(20, .84 * 10 ** (-peak / 20));
            for (let i = 0; i < trace.length; i++) trace[i] = clamp(samples[start + i] * gain, -1, 1);
        } else preview();
        scope.pushSamples(trace);
    } else if (view === 1) {
        bins.fill(-90);
        if (analyser) {
            analyser.getFloatFrequencyData(fft);
            for (let i = 1; i < fft.length; i++) {
                const bin = Math.floor(48 * Math.log(i) / Math.log(fft.length));
                bins[bin] = Math.max(bins[bin], fft[i]);
            }
        }
        spectrum.setData(bins);
    }
    history.pushValue(peak);
    for (let i = 0; i < 2; i++) {
        meters[i].setValue(peaks[i]);
        peaks[i] = Math.max(-60, peaks[i] - dt * 30);
    }
}

function frame(ms) {
    const dt = clamp(ms / 1000 - now, 0, .1);
    now = ms / 1000;
    if (width !== canvas.width || height !== canvas.height) layout();
    advance();
    if (changed && synth) {
        synth.port.postMessage({ patch: p });
        changed = false;
    }
    updateMonitor(dt);
    boxFill(0, 0, width, height, '#111315');
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    panel();
    for (const face of faces) face();
    ctx.restore();
    requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- Audio
// No device is opened on launch. The sketch also works with mgfx render,
// where there is no audio device and all widget interaction remains available.
function sendNotes() {
    synth?.port.postMessage({ notes: [...sounding].map(note => note + 12 * octave), velocity });
}
async function startAudio() {
    audioStarted = true;
    if (typeof AudioContext === 'undefined') return;
    const audio = new AudioContext();
    try {
        await audio.resume();
    } catch (e) {
        await audio.close();
        return;
    }
    const url = URL.createObjectURL(new Blob([processor], { type: 'application/javascript' }));
    try {
        await audio.audioWorklet.addModule(url);
    } finally {
        URL.revokeObjectURL(url);
    }
    synth = new AudioWorkletNode(audio, 'helio', { numberOfInputs: 0, outputChannelCount: [2] });
    analyser = audio.createAnalyser();
    analyser.fftSize = samples.length;
    synth.connect(analyser).connect(audio.destination);
    synth.port.onmessage = ({ data }) => {
        for (let i = 0; i < 2; i++) peaks[i] = Math.max(peaks[i], 20 * Math.log10(data[i] + 1e-6));
    };
    synth.port.postMessage({ patch: p });
    sendNotes();
}

// Six-voice virtual analog synthesizer. Control smoothing, analog RC envelopes,
// LFO and filter coefficients update every 16 samples (3 kHz at 48 kHz) with
// per-sample VCA ramps. Features bandlimited oscillators with organic PWM and
// per-voice thermal drift, OTA mixer overdrive, a 24 dB/oct 2-stage nonlinear
// ZDF ladder LP (plus nonlinear 12 dB/oct ZDF SVF BP/HP), stereo voice card
// placement, Juno-style dual/quad BBD stereo chorus, and warm output limiting.
const processor = `
class Helio extends AudioWorkletProcessor {
    constructor() {
        super();
        const pans = [-0.26, 0.24, -0.13, 0.15, -0.32, 0.30];
        const cutTol = [-0.008, 0.007, -0.004, 0.009, -0.006, 0.005];
        const envTol = [0.97, 1.03, 0.985, 1.02, 0.96, 1.035];
        this.voices = Array.from({length: 6}, (_, i) => ({
            note: -1, down: false, attack: false, age: 0,
            a: (i * 0.173) % 1, b: (0.29 + i * 0.191) % 1,
            pwm: (i * 0.167) % 1, pwmRate: 0.36 + i * 0.047,
            driftA: 0, driftB: 0,
            s1: 0, s2: 0, s3: 0, s4: 0, ic1: 0, ic2: 0,
            env: 0, gateEnv: 0, gain: 0, velocity: 1,
            panBase: pans[i], cutTol: cutTol[i], envTol: envTol[i],
            pink1: 0, pink2: 0, rng: ((i + 1) * 0x9e3779b1) | 1,
        }));
        // Pre-allocated sub-block control tables (zero GC allocations in process)
        this.cMixA = new Float32Array(16);
        this.cMixB = new Float32Array(16);
        this.cNoise = new Float32Array(16);
        this.cBaseFc = new Float32Array(16);
        this.cRes = new Float32Array(16);
        this.cEnvAmt = new Float32Array(16);
        this.cVol = new Float32Array(16);
        this.cPitchBend = new Float32Array(16);
        this.cVcfLfo = new Float32Array(16);
        this.cPwmLfo = new Float32Array(16);

        // Sample-rate-independent filter constants
        this.pinkA1 = 1 - Math.exp(-2 * Math.PI * 2950 / sampleRate);
        this.pinkA2 = 1 - Math.exp(-2 * Math.PI * 640 / sampleRate);
        this.bbdInA = 1 - Math.exp(-2 * Math.PI * 8700 / sampleRate);
        this.bbdOutA = 1 - Math.exp(-2 * Math.PI * 9700 / sampleRate);
        this.dcPole = Math.exp(-2 * Math.PI * 18 / sampleRate);
        this.bassA = 1 - Math.exp(-2 * Math.PI * 140 / sampleRate);

        this.voiceOrder = 0;
        this.voiceClock = 0;
        this.dL = new Float32Array(2048);
        this.dR = new Float32Array(2048);
        this.write = 0;
        this.cph1 = 0;
        this.cph2 = 0.25;
        this.bbdInL = 0; this.bbdInR = 0;
        this.bbdOutL = 0; this.bbdOutR = 0;
        this.bassL = 0; this.bassR = 0;
        this.dcXL = 0; this.dcYL = 0;
        this.dcXR = 0; this.dcYR = 0;
        this.lfo = 0;
        this.lfoSmooth = 0;
        this.s = null;
        this.prevMode = -1;
        this.p = null;
        this.blocks = 0; this.left = 0; this.right = 0;

        this.port.onmessage = ({data}) => {
            if (data.patch) {
                this.p = data.patch;
                if (!this.s) {
                    const p = this.p;
                    this.s = {
                        cutoff: p.cutoff, res: p.res, env: p.env,
                        mixA: p.mixA, mixB: p.mixB, noise: p.noise,
                        volume: p.volume, bend: p.bend, mod: p.mod,
                        depth: p.depth, speed: p.speed, amount: p.amount,
                        chorusWet1: p.chorus === 1 ? 1 : 0,
                        chorusWet2: p.chorus === 2 ? 1 : 0,
                    };
                }
            }
            if (!data.notes) return;
            for (const v of this.voices) {
                if (!data.notes.includes(v.note) && v.down) v.down = false;
            }
            for (const note of data.notes) {
                if (this.voices.some(v => v.note === note && v.down)) continue;
                let v = this.voices.find(vc => !vc.down && vc.note === note);
                if (!v) {
                    for (let k = 0; k < 6; k++) {
                        const idx = (this.voiceOrder + k) % 6;
                        const cand = this.voices[idx];
                        if (!cand.down && cand.env < 1e-4 && cand.gateEnv < 1e-4) {
                            v = cand;
                            this.voiceOrder = (idx + 1) % 6;
                            break;
                        }
                    }
                }
                if (!v) {
                    const free = this.voices.filter(vc => !vc.down);
                    if (free.length) v = free.reduce((a, b) => a.env < b.env ? a : b);
                }
                if (!v) v = this.voices.reduce((a, b) => a.age < b.age ? a : b);
                v.note = note;
                v.down = true;
                v.attack = true;
                v.age = ++this.voiceClock;
                v.velocity = data.velocity;
            }
        };
    }

    process(inputs, outputs) {
        const p = this.p, s = this.s;
        if (!p || !s) return true;
        const [l, r] = outputs[0], n = l.length;

        if (this.prevMode !== p.mode) {
            for (let vi = 0; vi < 6; vi++) {
                const v = this.voices[vi];
                if (p.mode === 0) { v.ic1 = 0; v.ic2 = 0; }
                else { v.s1 = 0; v.s2 = 0; v.s3 = 0; v.s4 = 0; }
            }
            this.prevMode = p.mode;
        }

        // Slow analog thermal pitch drift per voice (~±2 cents)
        const invSr = 1 / sampleRate;
        const blkDt = n * invSr;
        const driftRateA = 1 - Math.exp(-blkDt / 1.2);
        const driftRateB = 1 - Math.exp(-blkDt / 1.4);
        for (let vi = 0; vi < 6; vi++) {
            const v = this.voices[vi];
            let rng = v.rng | 0;
            rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
            const n1 = rng * 4.656612873e-10;
            rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
            const n2 = rng * 4.656612873e-10;
            v.rng = rng;
            v.driftA += (n1 * 0.026 - v.driftA) * driftRateA;
            v.driftB += (n2 * 0.030 - v.driftB) * driftRateB;
        }

        const waveA = p.waveA, waveB = p.waveB, mode = p.mode, gateMode = p.gate;
        const tuneA = Math.round(24 * p.tuneA - 12);
        const tuneB = p.tuneB - 0.5;
        const octA = 2 * p.rangeA - 1, octB = 2 * p.rangeB - 1;
        const lfoHz = 0.1 * (150 ** p.rate);
        const lfoShape = p.lfo, lfoTarget = p.target;
        const track = p.track;
        const atkTime = 0.004 + 3 * p.attack * p.attack;
        const decTime = 0.025 + 2 * p.decay * p.decay;
        const relTime = 0.012 + 4 * p.release * p.release;
        const sus = p.sustain;
        const piOverSr = Math.PI * invSr;
        const maxFc = 0.44 * sampleRate;
        const pinkA1 = this.pinkA1, pinkA2 = this.pinkA2;

        const SUB = 16;
        const subDt = SUB * invSr;
        const smCoef = 1 - Math.exp(-subDt / 0.006);
        const lfoSlew = 1 - Math.exp(-subDt / 0.004);
        const gateAtk = 1 - Math.exp(-subDt / 0.003);
        const gateRel = Math.exp(-subDt / 0.022);
        const nSub = Math.min(16, (n + SUB - 1) >> 4);

        const {cMixA, cMixB, cNoise, cBaseFc, cRes, cEnvAmt, cVol, cPitchBend, cVcfLfo, cPwmLfo} = this;

        for (let b = 0; b < nSub; b++) {
            s.cutoff += (p.cutoff - s.cutoff) * smCoef;
            s.res += (p.res - s.res) * smCoef;
            s.env += (p.env - s.env) * smCoef;
            s.mixA += (p.mixA - s.mixA) * smCoef;
            s.mixB += (p.mixB - s.mixB) * smCoef;
            s.noise += (p.noise - s.noise) * smCoef;
            s.volume += (p.volume - s.volume) * smCoef;
            s.bend += (p.bend - s.bend) * smCoef;
            s.mod += (p.mod - s.mod) * smCoef;
            s.depth += (p.depth - s.depth) * smCoef;

            this.lfo = (this.lfo + subDt * lfoHz) % 1;
            const lt = this.lfo;
            let rawLfo;
            if (lfoShape === 0) rawLfo = 1 - 4 * Math.abs(lt - 0.5);
            else if (lfoShape === 1) rawLfo = 2 * lt - 1;
            else rawLfo = lt < 0.5 ? 1 : -1;
            this.lfoSmooth += (rawLfo - this.lfoSmooth) * lfoSlew;

            const lfoAmt = Math.min(1, s.depth + s.mod);
            const pitchDepth = lfoAmt * (0.65 + 0.55 * lfoAmt);
            const bendSt = (s.bend - 0.5) * 4 + (lfoTarget ? 0 : this.lfoSmooth * pitchDepth);

            cMixA[b] = s.mixA;
            cMixB[b] = s.mixB;
            cNoise[b] = s.noise;
            cBaseFc[b] = 32 * (450 ** s.cutoff);
            cRes[b] = s.res;
            cEnvAmt[b] = s.env;
            const vol = s.volume;
            cVol[b] = vol * (0.45 + 0.55 * vol) * 0.46;
            cPitchBend[b] = bendSt;
            cVcfLfo[b] = lfoTarget ? this.lfoSmooth * lfoAmt * 3.2 : 0;
            cPwmLfo[b] = this.lfoSmooth * lfoAmt * 0.14;
        }

        for (let vi = 0; vi < 6; vi++) {
            const v = this.voices[vi];
            if (!v.down && v.gain < 1e-5 && v.env < 1e-4 && v.gateEnv < 1e-4) {
                if (v.gain !== 0 || v.s1 !== 0 || v.ic1 !== 0) {
                    v.gain = v.env = v.gateEnv = 0;
                    v.s1 = v.s2 = v.s3 = v.s4 = v.ic1 = v.ic2 = 0;
                }
                continue;
            }

            const atkCoef = 1 - Math.exp(-1.71 * subDt / (atkTime * v.envTol));
            const decCoef = 1 - Math.exp(-4.6 * subDt / (decTime * v.envTol));
            const relMult = Math.exp(-5.0 * subDt / (relTime * v.envTol));

            // Stereo voice placement with automatic low-end mono centering
            const panScale = Math.max(0.18, Math.min(1, (v.note - 36) / 24));
            const pan = v.panBase * panScale;
            const panAngle = (pan + 1) * 0.7853981634;
            const panL = Math.cos(panAngle) * 1.41421356;
            const panR = Math.sin(panAngle) * 1.41421356;

            const vel = v.velocity;
            const velAmp = 0.24 + 0.76 * (vel ** 1.25);
            const velCutOct = (vel - 1.0) * 1.8;
            const keyTrackOct = track * (v.note - 60) / 12 + v.cutTol;

            let a = v.a, b = v.b, pwm = v.pwm;
            let s1 = v.s1, s2 = v.s2, s3 = v.s3, s4 = v.s4;
            let ic1 = v.ic1, ic2 = v.ic2;
            let env = v.env, gateEnv = v.gateEnv, gain = v.gain;
            let pink1 = v.pink1, pink2 = v.pink2, rng = v.rng | 0;

            for (let sb = 0, bi = 0; sb < n; sb += SUB, bi++) {
                const end = sb + SUB < n ? sb + SUB : n;
                const count = end - sb;

                if (!v.down) {
                    env *= relMult;
                    if (env < 1e-5) env = 0;
                    gateEnv *= gateRel;
                    if (gateEnv < 1e-5) gateEnv = 0;
                } else {
                    if (v.attack) {
                        env += (1.22 - env) * atkCoef;
                        if (env >= 1) { env = 1; v.attack = false; }
                    } else {
                        env += (sus - env) * decCoef;
                    }
                    gateEnv += (1 - gateEnv) * gateAtk;
                }

                const bendSt = cPitchBend[bi];
                const basePitch = 440 * invSr * (2 ** ((v.note - 69 + bendSt) / 12));
                const da = Math.min(0.42, basePitch * (2 ** (octA + (tuneA + v.driftA) / 12)));
                const db = Math.min(0.42, basePitch * (2 ** (octB + (tuneB + v.driftB) / 12)));
                const invDa = 1 / da, invDb = 1 / db;

                pwm = (pwm + subDt * v.pwmRate) % 1;
                const pwmTri = 1 - 4 * Math.abs(pwm - 0.5);
                let pw = 0.25 + 0.10 * pwmTri + cPwmLfo[bi];
                if (pw < 0.08) pw = 0.08;
                else if (pw > 0.49) pw = 0.49;
                const pwDc = 1 - 2 * pw;

                const oct = cEnvAmt[bi] * env * 5.2 + keyTrackOct + velCutOct + cVcfLfo[bi];
                let fc = cBaseFc[bi] * (2 ** oct);
                if (fc < 22) fc = 22;
                else if (fc > maxFc) fc = maxFc;
                const f = Math.tan(piOverSr * fc);
                const res = cRes[bi];

                const mA = cMixA[bi], mB = cMixB[bi], mN = cNoise[bi];
                const hasA = mA > 0.0005, hasB = mB > 0.0005, hasN = mN > 0.0005;
                const targetGain = (gateMode ? gateEnv : env) * velAmp * cVol[bi];
                const deltaGain = (targetGain - gain) / count;

                if (mode === 0) {
                    // 24 dB/oct Nonlinear ZDF-TPT 4-Pole Analog Ladder Filter
                    const g = f / (1 + f);
                    const h = 1 - g;
                    const g2 = g * g, g3 = g2 * g, g4 = g2 * g2;
                    const k = res * (5.0 - 0.78 * res);
                    const comp = 1 + 0.58 * k;
                    const invDen = 1 / (1 + k * g4);

                    for (let i = sb; i < end; i++) {
                        let sum = 0;
                        if (hasA) {
                            let oA;
                            if (waveA === 1) {
                                oA = 2 * a - 1;
                                if (a < da) { const t = a * invDa; oA -= 2 * t - t * t - 1; }
                                else if (a > 1 - da) { const t = (a - 1) * invDa; oA -= (t + 1) * (t + 1); }
                                oA -= 0.08 * (oA * oA - 0.33333333);
                            } else if (waveA === 0) {
                                oA = 1 - 4 * Math.abs(a - 0.5);
                                oA = oA * (1.12 - 0.14 * oA * oA);
                            } else {
                                const wA = waveA === 2 ? 0.5 : pw;
                                oA = a < wA ? 1 : -1;
                                if (a < da) { const t = a * invDa; oA += 2 * t - t * t - 1; }
                                else if (a > 1 - da) { const t = (a - 1) * invDa; oA += (t + 1) * (t + 1); }
                                let u = a - wA; if (u < 0) u += 1;
                                if (u < da) { const t = u * invDa; oA -= 2 * t - t * t - 1; }
                                else if (u > 1 - da) { const t = (u - 1) * invDa; oA -= (t + 1) * (t + 1); }
                                if (waveA === 3) oA += pwDc;
                            }
                            sum += oA * mA;
                        }
                        a += da; if (a >= 1) a -= 1;

                        if (hasB) {
                            let oB;
                            if (waveB === 1) {
                                oB = 2 * b - 1;
                                if (b < db) { const t = b * invDb; oB -= 2 * t - t * t - 1; }
                                else if (b > 1 - db) { const t = (b - 1) * invDb; oB -= (t + 1) * (t + 1); }
                                oB -= 0.08 * (oB * oB - 0.33333333);
                            } else if (waveB === 0) {
                                oB = 1 - 4 * Math.abs(b - 0.5);
                                oB = oB * (1.12 - 0.14 * oB * oB);
                            } else {
                                const wB = waveB === 2 ? 0.5 : pw;
                                oB = b < wB ? 1 : -1;
                                if (b < db) { const t = b * invDb; oB += 2 * t - t * t - 1; }
                                else if (b > 1 - db) { const t = (b - 1) * invDb; oB += (t + 1) * (t + 1); }
                                let u = b - wB; if (u < 0) u += 1;
                                if (u < db) { const t = u * invDb; oB -= 2 * t - t * t - 1; }
                                else if (u > 1 - db) { const t = (u - 1) * invDb; oB -= (t + 1) * (t + 1); }
                                if (waveB === 3) oB += pwDc;
                            }
                            sum += oB * mB;
                        }
                        b += db; if (b >= 1) b -= 1;

                        if (hasN) {
                            rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
                            const wn = rng * 4.656612873e-10;
                            pink1 += pinkA1 * (wn - pink1);
                            pink2 += pinkA2 * (pink1 - pink2);
                            sum += (pink1 * 0.72 + pink2 * 0.85) * mN;
                        }

                        // Warm OTA pre-filter soft overdrive
                        const x = sum * 1.18;
                        const x2 = x * x;
                        const pre = x > 3 ? 1 : x < -3 ? -1 : x * (27 + x2) / (27 + 9 * x2);

                        // 2-stage nonlinear 4-pole ZDF ladder (input diff pair + stage 2 OTA)
                        const S = h * (g3 * s1 + g2 * s2 + g * s3 + s4);
                        const uRaw = (pre * comp - k * S) * invDen;
                        const us = uRaw * 0.50;
                        const u2 = us * us;
                        const u0 = (us > 3 ? 1 : us < -3 ? -1 : us * (27 + u2) / (27 + 9 * u2)) * 2.0;

                        const v1 = (u0 - s1) * g; const y1 = v1 + s1; s1 = y1 + v1;
                        const v2 = (y1 - s2) * g; const y2Raw = v2 + s2; s2 = y2Raw + v2;
                        const y2s = y2Raw * 0.55;
                        const y22 = y2s * y2s;
                        const y2 = (y2s > 3 ? 1 : y2s < -3 ? -1 : y2s * (27 + y22) / (27 + 9 * y22)) * 1.8181818;
                        const v3 = (y2 - s3) * g; const y3 = v3 + s3; s3 = y3 + v3;
                        const v4 = (y3 - s4) * g; const y4 = v4 + s4; s4 = y4 + v4;

                        gain += deltaGain;
                        const out = y4 * gain;
                        l[i] += out * panL;
                        r[i] += out * panR;
                    }
                } else {
                    // 12 dB/oct Nonlinear ZDF-TPT State-Variable Filter (BP / HP)
                    const R = 2.0 * (1 - 0.96 * (res ** 0.82));
                    const a1 = 1 / (1 + f * (f + R));
                    const a2 = f * a1;
                    const a3 = f * a2;
                    const isBP = mode === 0.5;
                    const bpGain = 0.68 + 0.45 * R;

                    for (let i = sb; i < end; i++) {
                        let sum = 0;
                        if (hasA) {
                            let oA;
                            if (waveA === 1) {
                                oA = 2 * a - 1;
                                if (a < da) { const t = a * invDa; oA -= 2 * t - t * t - 1; }
                                else if (a > 1 - da) { const t = (a - 1) * invDa; oA -= (t + 1) * (t + 1); }
                                oA -= 0.08 * (oA * oA - 0.33333333);
                            } else if (waveA === 0) {
                                oA = 1 - 4 * Math.abs(a - 0.5);
                                oA = oA * (1.12 - 0.14 * oA * oA);
                            } else {
                                const wA = waveA === 2 ? 0.5 : pw;
                                oA = a < wA ? 1 : -1;
                                if (a < da) { const t = a * invDa; oA += 2 * t - t * t - 1; }
                                else if (a > 1 - da) { const t = (a - 1) * invDa; oA += (t + 1) * (t + 1); }
                                let u = a - wA; if (u < 0) u += 1;
                                if (u < da) { const t = u * invDa; oA -= 2 * t - t * t - 1; }
                                else if (u > 1 - da) { const t = (u - 1) * invDa; oA -= (t + 1) * (t + 1); }
                                if (waveA === 3) oA += pwDc;
                            }
                            sum += oA * mA;
                        }
                        a += da; if (a >= 1) a -= 1;

                        if (hasB) {
                            let oB;
                            if (waveB === 1) {
                                oB = 2 * b - 1;
                                if (b < db) { const t = b * invDb; oB -= 2 * t - t * t - 1; }
                                else if (b > 1 - db) { const t = (b - 1) * invDb; oB -= (t + 1) * (t + 1); }
                                oB -= 0.08 * (oB * oB - 0.33333333);
                            } else if (waveB === 0) {
                                oB = 1 - 4 * Math.abs(b - 0.5);
                                oB = oB * (1.12 - 0.14 * oB * oB);
                            } else {
                                const wB = waveB === 2 ? 0.5 : pw;
                                oB = b < wB ? 1 : -1;
                                if (b < db) { const t = b * invDb; oB += 2 * t - t * t - 1; }
                                else if (b > 1 - db) { const t = (b - 1) * invDb; oB += (t + 1) * (t + 1); }
                                let u = b - wB; if (u < 0) u += 1;
                                if (u < db) { const t = u * invDb; oB -= 2 * t - t * t - 1; }
                                else if (u > 1 - db) { const t = (u - 1) * invDb; oB -= (t + 1) * (t + 1); }
                                if (waveB === 3) oB += pwDc;
                            }
                            sum += oB * mB;
                        }
                        b += db; if (b >= 1) b -= 1;

                        if (hasN) {
                            rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5;
                            const wn = rng * 4.656612873e-10;
                            pink1 += pinkA1 * (wn - pink1);
                            pink2 += pinkA2 * (pink1 - pink2);
                            sum += (pink1 * 0.72 + pink2 * 0.85) * mN;
                        }

                        const x = sum * 1.18;
                        const x2 = x * x;
                        const pre = x > 3 ? 1 : x < -3 ? -1 : x * (27 + x2) / (27 + 9 * x2);

                        const v3 = pre - ic2;
                        const v1 = a1 * ic1 + a2 * v3;
                        const v2 = ic2 + a2 * ic1 + a3 * v3;
                        const bs = v1 * 0.65;
                        const b2 = bs * bs;
                        const v1s = (bs > 3 ? 1 : bs < -3 ? -1 : bs * (27 + b2) / (27 + 9 * b2)) * 1.5384615;
                        ic1 = 2 * v1s - ic1;
                        ic2 = 2 * v2 - ic2;
                        const filtOut = isBP ? v1s * bpGain : (pre - R * v1s - v2);

                        gain += deltaGain;
                        const out = filtOut * gain;
                        l[i] += out * panL;
                        r[i] += out * panR;
                    }
                }
            }
            v.a = a; v.b = b; v.pwm = pwm;
            v.s1 = s1; v.s2 = s2; v.s3 = s3; v.s4 = s4;
            v.ic1 = ic1; v.ic2 = ic2;
            v.env = env; v.gateEnv = gateEnv; v.gain = gain;
            v.pink1 = pink1; v.pink2 = pink2; v.rng = rng;
        }

        // Juno-style stereo BBD chorus (OFF / I dual-BBD / II quad ensemble) + output stage
        const blkSm = 1 - Math.exp(-blkDt / 0.012);
        s.speed += (p.speed - s.speed) * blkSm;
        s.amount += (p.amount - s.amount) * blkSm;
        s.chorusWet1 += ((p.chorus === 1 ? 1 : 0) - s.chorusWet1) * blkSm;
        s.chorusWet2 += ((p.chorus === 2 ? 1 : 0) - s.chorusWet2) * blkSm;

        const baseHz = 0.1 + 3 * s.speed * s.speed;
        const inc1 = baseHz * invSr;
        const inc2 = baseHz * 1.618034 * invSr;
        const depth1 = (0.48 + 1.95 * s.amount) * (sampleRate * 0.001);
        const depth2 = (0.38 + 1.55 * s.amount) * (sampleRate * 0.001);
        const c1 = s.chorusWet1, c2 = s.chorusWet2;
        const chorusActive = (c1 + c2) > 0.001;
        const dL = this.dL, dR = this.dR;
        const bbdInA = this.bbdInA, bbdOutA = this.bbdOutA;
        const dcPole = this.dcPole, bassA = this.bassA;
        let w = this.write, cph1 = this.cph1, cph2 = this.cph2;
        let bbdInL = this.bbdInL, bbdInR = this.bbdInR;
        let bbdOutL = this.bbdOutL, bbdOutR = this.bbdOutR;
        let bassL = this.bassL, bassR = this.bassR;
        let dcXL = this.dcXL, dcYL = this.dcYL, dcXR = this.dcXR, dcYR = this.dcYR;
        const base1 = 0.0031 * sampleRate;
        const base2 = 0.0049 * sampleRate;

        for (let i = 0; i < n; i++) {
            const inL = l[i], inR = r[i];
            bbdInL += bbdInA * (inL + bbdOutR * 0.09 * c2 - bbdInL);
            bbdInR += bbdInA * (inR - bbdOutL * 0.09 * c2 - bbdInR);
            dL[w] = bbdInL;
            dR[w] = bbdInR;

            let oL = inL, oR = inR;
            if (chorusActive) {
                cph1 += inc1; if (cph1 >= 1) cph1 -= 1;
                const t1Raw = 1 - 4 * Math.abs(cph1 - 0.5);
                const tri1 = t1Raw - 0.08 * t1Raw * t1Raw * t1Raw;

                const p1L = w + 2048 - base1 + tri1 * depth1;
                const p1R = w + 2048 - base1 - tri1 * depth1;
                const i1L = p1L | 0, i1R = p1R | 0;
                const tap1L = dL[i1L & 2047] + (p1L - i1L) * (dL[(i1L + 1) & 2047] - dL[i1L & 2047]);
                const tap1R = dR[i1R & 2047] + (p1R - i1R) * (dR[(i1R + 1) & 2047] - dR[i1R & 2047]);

                let wetL = tap1L * 0.85 + tap1R * 0.15;
                let wetR = tap1R * 0.85 + tap1L * 0.15;

                if (c2 > 0.001) {
                    cph2 += inc2; if (cph2 >= 1) cph2 -= 1;
                    const t2Raw = 1 - 4 * Math.abs(cph2 - 0.5);
                    const tri2 = t2Raw - 0.08 * t2Raw * t2Raw * t2Raw;

                    const p2L = w + 2048 - base2 + tri2 * depth2;
                    const p2R = w + 2048 - base2 - tri2 * depth2;
                    const i2L = p2L | 0, i2R = p2R | 0;
                    const tap2L = dR[i2L & 2047] + (p2L - i2L) * (dR[(i2L + 1) & 2047] - dR[i2L & 2047]);
                    const tap2R = dL[i2R & 2047] + (p2R - i2R) * (dL[(i2R + 1) & 2047] - dL[i2R & 2047]);

                    const m2 = c2 / (c1 + c2);
                    wetL = wetL * (1 - 0.42 * m2) + tap2L * (0.60 * m2);
                    wetR = wetR * (1 - 0.42 * m2) + tap2R * (0.60 * m2);
                }

                bbdOutL += bbdOutA * (wetL - bbdOutL);
                bbdOutR += bbdOutA * (wetR - bbdOutR);

                const wetAmt = c1 * 0.48 + c2 * 0.60;
                const dryAmt = 1 - 0.18 * (c1 + c2);
                oL = inL * dryAmt + bbdOutL * wetAmt;
                oR = inR * dryAmt - bbdOutR * wetAmt;
            } else {
                bbdOutL = 0; bbdOutR = 0;
            }

            let yL = oL - dcXL + dcPole * dcYL; dcXL = oL; dcYL = yL;
            let yR = oR - dcXR + dcPole * dcYR; dcXR = oR; dcYR = yR;

            bassL += bassA * (yL - bassL); yL += 0.20 * bassL;
            bassR += bassA * (yR - bassR); yR += 0.20 * bassR;

            const l2 = yL * yL, r2 = yR * yR;
            l[i] = yL > 3 ? 1 : yL < -3 ? -1 : yL * (27 + l2) / (27 + 9 * l2);
            r[i] = yR > 3 ? 1 : yR < -3 ? -1 : yR * (27 + r2) / (27 + 9 * r2);

            this.left = Math.max(this.left, Math.abs(l[i]));
            this.right = Math.max(this.right, Math.abs(r[i]));
            w = (w + 1) & 2047;
        }
        this.write = w; this.cph1 = cph1; this.cph2 = cph2;
        this.bbdInL = bbdInL; this.bbdInR = bbdInR;
        this.bbdOutL = bbdOutL; this.bbdOutR = bbdOutR;
        this.bassL = bassL; this.bassR = bassR;
        this.dcXL = dcXL; this.dcYL = dcYL; this.dcXR = dcXR; this.dcYR = dcYR;

        if (++this.blocks === 8) {
            this.port.postMessage([this.left, this.right]);
            this.blocks = this.left = this.right = 0;
        }
        return true;
    }
}
registerProcessor('helio', Helio);
`;

buildPanel();
layout();
requestAnimationFrame(frame);
