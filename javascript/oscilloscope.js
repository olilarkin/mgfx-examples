// MGFX OS-72 · dual-trace oscilloscope
// mgfx run javascript/oscilloscope.js --watch
// Drag a dial vertically, click its scale or use the wheel or arrow keys.
// Click the glass or press Space to hold a capture. 1–4 select a view,
// P particles/lines, G grid, T trigger, R reset.
// The internal generator is silent. Only the MIC key opens an audio device.

const W = 1672, H = 941, TAU = Math.PI * 2;
window.title = 'MGFX OS-72   /   Dual Trace Oscilloscope';
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 1280;
    window.height = 720;
}
const panel = new Image();
panel.onerror = e => console.error(e.message);
panel.src = '../images/oscilloscope.jpg';
let enamel;

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ink = '#202729', blue = '#105674', rust = '#b3441b', ivory = '#fff9e5';
const controls = [];
function register(widget, name, x, y, w, h) {
    widget.name = name;
    widget.tag = controls.length + 1;
    controls.push({ widget, x, y, w, h });
    return widget;
}

const dials = [];
// Only the index rotates. The photograph supplies the stationary metal face.
// Include the printed scale in the native knob's bounds.
function dialIndex(r, radius, color) {
    const t = Math.max(3, r * .064);
    return SVGImage.fromString(`<svg xmlns="http://www.w3.org/2000/svg" width="${2*radius}" height="${2*radius}">
        <g transform="translate(${radius} ${radius})">
            <rect x="${-t*.68}" y="${-r*.71}" width="${t*1.36}" height="${r*.46}" rx="1" fill="#fffff5" fill-opacity="${147/255}"/>
            <rect x="${-t*.55}" y="${-r*.72}" width="${t*1.1}" height="${r*.46}" rx="1" fill="${color}"/>
            <rect x="${-t*.52}" y="${-r*.98}" width="${t*1.04}" height="${r*.205}" rx="1" fill="${ivory}"/>
        </g>
    </svg>`);
}

// Stepped dials use an index into the printed scale. MGFX always uses 0–1.
function setDial(d, value) {
    d.value = clamp(d.values ? Math.round(value) : value, 0, d.max);
    const normalized = d.value / d.max;
    if (d.widget.value === normalized) return;
    // JS writes also fire the native callback. Keep resets, source changes
    // and snapping to a tick from re-entering the input handler.
    const handler = d.widget.onValueChange;
    d.widget.onValueChange = null;
    d.widget.value = normalized;
    d.widget.onValueChange = handler;
}
function dial(x, y, r, label, initial, values, marks, color = ink) {
    const radius = r + (marks ? 39 : 14);
    const svg = dialIndex(r, radius, color === rust ? rust : ink);
    const widget = mgfx.root.createSVGKnob({ svg, paramIndex: dials.length,
        startAngle: -135, rotationRange: 270 });
    register(widget, label, x, y, 2 * radius, 2 * radius);
    // Retain the SVG for the lifetime of its native control.
    const d = { x, y, r, radius, label, initial, values, marks, color, svg, widget,
                max: values ? values.length - 1 : 1 };
    setDial(d, initial);
    widget.onValueChange = () => {
        const v = widget.value * d.max;
        if (press?.dial === d) press.tick = null;
        // Small wheel and arrow increments must advance one full detent.
        const delta = v - d.value;
        change(d, values && !press && Math.abs(delta) < .5 ? d.value + Math.sign(delta) : v);
    };
    dials.push(d);
    return d;
}
const intensity = dial(1125, 164, 35, 'INTENSITY', .76);
const focus = dial(1229, 164, 35, 'FOCUS', .8);
const persistence = dial(1333, 164, 35, 'PERSIST', .61);
const maxJitter = .02;
const jitter = dial(1437, 164, 35, 'JITTER', .002 / maxJitter);
const volts = dial(1204, 374, 87, 'VOLTS / DIV', 4,
    [.01, .02, .05, .1, .2, .5, 1, 2, 5], ['.01', '.02', '.05', '.1', '.2', '.5', '1', '2', '5'], blue);
const sweep = dial(1486, 374, 87, 'ms / DIV', 4,
    [.02, .05, .1, .2, .5, 1, 1.5, 2, 3], ['.02', '.05', '.1', '.2', '.5', '1', '1.5', '2', '3'], rust);
const frequency = dial(1158, 586, 43, 'FREQ  Hz', 3,
    [100, 200, 300, 400, 500, 600, 800, 1000, 2000], ['100', '200', '300', '400', '500', '600', '800', '1k', '2k']);
const ratio = dial(1345, 586, 43, 'CH 2 RATIO', 3,
    [.5, 2/3, 1, 1.5, 2, 3, 4], ['½', '⅔', '1', '1½', '2', '3', '4']);
const trigger = dial(1532, 586, 43, 'TRIG LEVEL', .5);
const read = d => d.values ? d.values[d.value] : d.value;
const angle = fraction => (fraction - .5) * TAU * .75;

const views = ['CH 1', 'CH 2', 'DUAL', 'X–Y'];
const [CH1, CH2, DUAL, XY] = [0, 1, 2, 3];
const sources = ['SINE', 'TRI', 'SQUARE', 'FM', 'MIC'];
let view = XY, source = 0, power = true, hold = false, grid = true, sync = true;
let time = 0, lastFrame = 0, notice = '', noticeUntil = 0;
const history = [];
let particles = true, gpuDots = null;

// Acquisition ---------------------------------------------------------------
// Both the generator and Web Audio feed the same trigger and trace renderer.
// 2048 samples leave room to search for a crossing even at 3 ms/div.
const rate = 48000, count = 2048, minSamples = 256;
const micSamples = new Float32Array(count);
let ch1, ch2;
let mic = null;

function disconnect() {
    if (!mic) return;
    const input = mic;
    mic = null; // A pending getUserMedia can resolve during the widget callback.
    input.stream?.getTracks().forEach(track => track.stop());
    input.context?.close().catch(() => {});
    view = input.previousView;
    setDial(volts, input.previousScale);
}

async function connectMic() {
    // Start on the microphone alone at 20 mV/div. CH 2 remains available
    // as a sine reference. Restore the generator setup when leaving MIC.
    const input = { previousView: view, previousScale: volts.value };
    mic = input;
    view = CH1;
    setDial(volts, 1);
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (mic !== input) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        input.stream = stream;
        const ac = input.context = new AudioContext();
        const analyser = ac.createAnalyser();
        analyser.fftSize = count;
        const mute = ac.createGain();
        mute.gain.value = 0;
        ac.createMediaStreamSource(stream).connect(analyser).connect(mute).connect(ac.destination);
        await ac.resume();
        if (mic === input) input.analyser = analyser;
    } catch (error) {
        if (mic !== input) return;
        console.warn('Microphone unavailable: ' + error);
        selectSource(0);
        notice = 'MIC UNAVAILABLE';
        noticeUntil = lastFrame + 2000;
    }
}

function selectSource(index) {
    if (!power || index === source) return;
    disconnect();
    source = index;
    hold = false;
    history.length = 0;
    notice = '';
    if (sources[index] === 'MIC') connectMic();
}

function wave(phase, mod) {
    switch (source) {
        case 1: return 2 / Math.PI * Math.asin(Math.sin(phase));
        case 2: return Math.sin(phase) >= 0 ? 1 : -1;
        case 3: return Math.sin(phase + mod * Math.sin(phase * 2));
        default: return Math.sin(phase);
    }
}

function micSample(index) {
    const j = Math.floor(index), k = Math.min(j + 1, count - 1);
    return micSamples[j] + (micSamples[k] - micSamples[j]) * (index - j);
}

function acquire() {
    const hz = read(frequency), multiple = read(ratio);
    const step = TAU * hz / rate;
    // The ratios repeat together every six cycles of CH 1. When triggered,
    // use the same cycle of that group so e.g. 3:2 never flips polarity.
    const phase = sync && Math.abs(triggerLevel()) < .62 ? 0 : (time * hz % 6) * TAU;
    // A slowly drifting relative phase makes the two channels beat against
    // each other and exposes the frequency ratio in X–Y mode.
    const offset = 1.52 + time * .64;
    const depth = 1.45 + .95 * Math.sin(time * 1.3);
    // Capture the oscillator settings so a sweep change on HOLD can sample
    // the same signal at finer time steps. Only MIC needs interpolation.
    if (mic) {
        if (mic.analyser) mic.analyser.getFloatTimeDomainData(micSamples);
        else micSamples.fill(0);
        ch1 = micSample;
    } else {
        ch1 = i => .62 * wave(phase + i * step, depth);
    }
    ch2 = i => .62 * wave((phase + i * step) * multiple + offset, depth);
}

function triggerLevel() {
    return (trigger.value - .5) * (view === DUAL ? 4 : 8) * read(volts);
}
function triggerStart(sample, span) {
    const latest = count - 1 - Math.ceil(span);
    if (!sync) return latest;
    const level = triggerLevel();
    let b = sample(latest);
    for (let i = latest; i > 0; --i) {
        const a = sample(i - 1);
        if (a <= level && b > level) return i - 1 + (level - a) / (b - a);
        b = a;
    }
    return latest; // Auto sweep if the selected level is outside the signal.
}

// CRT -----------------------------------------------------------------------
const cx = 538, cy = 432, div = 78;
const halfW = 450, halfH = 348, maxLife = .75;
let lastTrace = null, shutdown = null;
const glass = new Path2D();
glass.roundRect(cx - halfW, cy - halfH, halfW * 2, halfH * 2, 98);

// Apply the same slight barrel distortion to the trace and graticule.
// Coordinates are in divisions, with positive Y up.
function point(path, x, y, move) {
    const px = cx + div * x * (1 - .00125 * y * y);
    const py = cy - div * y * (1 - .0009 * x * x);
    if (move) path.moveTo(px, py);
    else path.lineTo(px, py);
}
const rules = new Path2D(), axes = new Path2D();
for (let i = -5; i <= 5; ++i) {
    const path = i === 0 ? axes : rules;
    for (let j = -40; j <= 40; ++j) {
        point(path, i, j / 10, j === -40);
    }
    if (Math.abs(i) > 4) continue;
    for (let j = -50; j <= 50; ++j) {
        point(path, j / 10, i, j === -50);
    }
}
for (let i = -25; i <= 25; ++i) {
    const h = i % 5 === 0 ? .11 : .061;
    point(axes, i / 5, -h, true);
    point(axes, i / 5, h);
    if (Math.abs(i) <= 20) {
        point(axes, -h, i / 5, true);
        point(axes, h, i / 5);
    }
}

function trace() {
    const path = new Path2D();
    const span = 10 * read(sweep) * rate / 1000;
    const start = triggerStart(view === CH2 ? ch2 : ch1, span);
    // Keep the trigger and timebase in 48 kHz units. On short sweeps,
    // evaluate the waveform at least 256 times plus the right endpoint.
    const n = Math.max(minSamples, Math.ceil(span));
    const gain = 1 / read(volts);
    function plot(sample, base) {
        for (let i = 0; i <= n; ++i) {
            const index = start + span * (i / n);
            const y = sample(index) * gain;
            const x = view === XY ? ch1(index) * gain : 10 * i / n - 5;
            point(path, clamp(x, -7, 7), clamp(base + y, -6, 6), i === 0);
        }
    }
    if (view === CH1 || view === DUAL) plot(ch1, view === DUAL ? 2 : 0);
    if (view !== CH1) plot(ch2, view === DUAL ? -2 : 0);
    return path;
}

function line(path, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
}
function halo(x, y, r, color) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function screenLight(showGrid) {
    halo(cx, cy, 545, 'rgba(9,72,57,.84)');
    if (showGrid) {
        line(rules, 'rgba(76,219,176,.29)', 1.35);
        line(axes, 'rgba(106,241,193,.46)', 1.7);
    }
}

function drawTube() {
    ctx.save();
    ctx.clip(glass);
    ctx.globalCompositeOperation = 'lighter';
    screenLight(grid);
    if (sync && view !== XY) {
        const y = cy - div * (triggerLevel() / read(volts) + (view === DUAL ? 2 : 0)) * .9775;
        ctx.fillStyle = '#6fe6ac';
        ctx.beginPath();
        ctx.moveTo(140, y);
        ctx.lineTo(128, y - 6);
        ctx.lineTo(128, y + 6);
        ctx.fill();
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const path = lastTrace = trace();
    const light = read(intensity);
    const life = read(persistence) ** 2 * maxLife;
    while (history.length && history[0].time <= time - life) history.shift();
    if (particles) drawParticles(path, life, light);
    else drawLines(path, life, light);
    ctx.globalAlpha = 1;
    if (notice && (press || lastFrame < noticeUntil)) {
        ctx.fillStyle = '#88edb3';
        ctx.textAlign = 'center';
        ctx.font = '18px Menlo';
        ctx.fillText(notice, cx, 767);
    }
    ctx.restore();
}

function drawLines(path, life, light) {
    const width = 1.25 + 5 * (1 - read(focus));
    for (const old of history) {
        if (!old.path || old.time === time) continue;
        ctx.globalAlpha = .16 * light * (1 - (time - old.time) / life) ** 2;
        line(old.path, '#29ff80', width + 1.5);
    }
    if (!hold && life > 0 && (!history.length || time - history[history.length - 1].time >= .016)) {
        history.push({ time, path });
    }
    drawBeam(path, width, light);
}

function drawBeam(path, width, light) {
    ctx.globalAlpha = light;
    // In additive mode the dark strokes contribute almost no light of
    // their own. Their alpha drives the two radii of phosphor bloom.
    ctx.shadowColor = '#07ff70';
    ctx.shadowBlur = 36;
    line(path, '#000904', width + 9);
    ctx.shadowBlur = 9;
    line(path, '#062512', width + 4);
    ctx.shadowBlur = 0;
    line(path, '#48ff97', width + 1);
    line(path, '#daffdc', width * .65);
}

// Deflection dies before the phosphor goes dark. Use the last projected
// sweep so the tube can finish fading after capture (including MIC) stops.
function drawShutdown(ms) {
    const { start, path, showGrid, light } = shutdown;
    const t = (ms - start) / 1000;
    if (t >= 1.4) {
        shutdown = null;
        return;
    }
    function ramp(from, to) {
        const u = clamp((t - from) / (to - from));
        return u * u * (3 - 2 * u);
    }
    ctx.save();
    ctx.clip(glass);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = ctx.lineCap = 'round';
    if (t < .5) {
        ctx.globalAlpha = Math.exp(-11 * t);
        screenLight(showGrid);
        ctx.globalAlpha = .45 * light * Math.exp(-10 * t);
        line(path, '#59ff9a', 3);

        // Compress the actual vertices, leaving the beam thickness intact.
        const sx = 1 - ramp(.19, .49), sy = 1 - ramp(0, .23);
        const beam = new Path2D(path);
        beam.transform(sx, 0, 0, sy, cx * (1 - sx), cy * (1 - sy));
        drawBeam(beam, 1.8, light * (1 - ramp(.42, .5)));
    }
    const spot = ramp(.33, .48) * Math.exp(-4.6 * Math.max(0, t - .48));
    if (spot > 0) {
        ctx.globalAlpha = light * spot;
        halo(cx, cy, 100, '#0b9748');
        halo(cx, cy, 19 + 19 * spot, '#46ff93');
        halo(cx, cy, 6 + 6 * spot, '#ddffdb');
        disk(cx, cy, 1 + 2.5 * spot, ivory);
    }
    ctx.restore();
}

// Particles ----------------------------------------------------------------
// Port of Oscilloscope::generateParticles. Work from the same projected
// vertices as the line trace so the trigger, curvature and gain all agree.
const particleCount = 4096, velocityEffect = .5;
const arc = new Float32Array(count);
const glowStride = 4, trailStride = 8, trailInterval = 1 / 30;
const maxTrails = Math.ceil(maxLife / trailInterval);
// Each instance is (x, y, brightness, radius), in panel coordinates.
const dots = new Float32Array(4 * particleCount * (1 + 1 / glowStride + maxTrails / trailStride));

function generateParticles(path) {
    const points = path.getPoints();
    const channels = view === DUAL ? 2 : 1;
    // Each plot in trace() has the same number of samples. Start a fresh
    // arc for each one to avoid drawing a bridge between the channels.
    const n = points.length / channels, budget = particleCount / channels;
    const size = 4 * (1 + focus.initial - read(focus));
    const spread = read(jitter) * maxJitter;
    let seed = Math.floor(time * 1000), out = 0;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed & 0xffffff) * (2 / 0xffffff) - 1;
    }
    for (let ch = 0; ch < channels; ++ch) {
        const start = ch * n;
        for (let i = 1; i < n; ++i) {
            const a = points[start + i - 1], b = points[start + i];
            const dx = (b.x - a.x) / halfW, dy = (b.y - a.y) / halfH;
            arc[i] = arc[i - 1] + Math.sqrt(dx * dx + dy * dy);
        }
        if (n < 2 || arc[n - 1] < .001) continue;
        const step = arc[n - 1] / budget;
        let i = 1;
        for (let p = 0; p < budget; ++p) {
            const distance = p * step;
            while (i < n - 1 && arc[i] < distance) ++i;
            const length = arc[i] - arc[i - 1];
            const t = length > .0001 ? (distance - arc[i - 1]) / length : 0;
            const a = points[start + i - 1], b = points[start + i];
            const light = .4 + .6 / (1 + length * velocityEffect * 100);
            dots[out++] = a.x + t * (b.x - a.x) + random() * spread * halfW;
            dots[out++] = a.y + t * (b.y - a.y) + random() * spread * halfH;
            dots[out++] = light;
            dots[out++] = size * (.8 + .4 * light);
        }
    }
    return out / 4;
}

// Keep a sparse sample of earlier exposures. This bounds the cost at long
// persistence and lets HOLD and offline renders reuse exactly the same dots.
function drawParticles(path, life, light) {
    const current = generateParticles(path);
    let end = current * 4;
    // A broader, dimmer Gaussian at every fourth dot adds local bloom
    // without having to blur the entire tube or its graticule.
    for (let i = 0; i < current * 4; i += glowStride * 4) {
        dots[end++] = dots[i];
        dots[end++] = dots[i + 1];
        dots[end++] = dots[i + 2] * .42;
        dots[end++] = dots[i + 3] * 9;
    }
    for (const old of history) {
        if (!old.trail || old.time === time) continue;
        const fade = .7 * (1 - (time - old.time) / life);
        const trail = old.trail;
        for (let j = 0; j < trail.length; j += 4) {
            dots[end++] = trail[j];
            dots[end++] = trail[j + 1];
            dots[end++] = trail[j + 2] * fade;
            dots[end++] = trail[j + 3] * 1.25;
        }
    }
    if (!hold && life > 0 && (!history.length || time - history[history.length - 1].time >= trailInterval)) {
        const trail = new Float32Array(4 * current / trailStride);
        for (let i = 0; i < trail.length; i += 4) {
            const j = i * trailStride;
            trail[i] = dots[j];
            trail[i + 1] = dots[j + 1];
            trail[i + 2] = dots[j + 2];
            trail[i + 3] = dots[j + 3];
        }
        history.push({ time, trail });
    }
    if (!end) return;
    // Source-alpha blending squares brightness. Keep the intensity knob
    // linear in light output, as it is in line mode.
    const exposure = Math.sqrt(light);
    for (let i = 2; i < end; i += 4) dots[i] *= exposure;
    if (gpuDots) gpuDots(end / 4);
    else rasterDots(end / 4);
}

// The native scope draws an instanced pair of triangles per particle.
// Render into just the CRT so the glass, grid and controls stay on Canvas2D.
function particleRenderer(device) {
    const scale = window.devicePixelRatio > 1 ? 2 : 1;
    const target = createOffscreen3DTexture(2 * halfW * scale, 2 * halfH * scale, { depth: false });
    if (!target) return null;
    const buffer = device.createBuffer({ size: dots.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const module = device.createShaderModule({ code: `
        struct Beam {
            @builtin(position) position: vec4f,
            @location(0) uv: vec2f,
            @location(1) intensity: f32,
        }
        @vertex fn vs(@location(0) dotData: vec4f, @builtin(vertex_index) i: u32) -> Beam {
            let quad = array<vec2f, 6>(vec2f(-1,-1), vec2f(1,-1), vec2f(1,1),
                                       vec2f(-1,-1), vec2f(1,1), vec2f(-1,1));
            let uv = quad[i];
            let center = (dotData.xy - vec2f(${cx},${cy})) / vec2f(${halfW},-${halfH});
            return Beam(vec4f(center + uv * dotData.w * .002, 0., 1.), uv, dotData.z);
        }
        @fragment fn fs(in: Beam) -> @location(0) vec4f {
            let brightness = exp(-2. * dot(in.uv, in.uv)) * in.intensity;
            return vec4f(vec3f(.32, 1., .54) * brightness, brightness);
        }
    ` });
    const pipeline = device.createRenderPipeline({
        vertex: { module, entryPoint: 'vs', buffers: [{
            arrayStride: 16, stepMode: 'instance',
            attributes: [{ shaderLocation: 0, format: 'float32x4', offset: 0 }]
        }] },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'bgra8unorm', blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one' },
            alpha: { srcFactor: 'one', dstFactor: 'one' }
        } }] },
        primitive: { topology: 'triangle-list' }
    });
    return total => {
        device.queue.writeBuffer(buffer, 0, dots, 0, total * 4);
        const encoder = device.createCommandEncoder();
        const pass = target.beginRenderPass(encoder, { clearColor: [0, 0, 0, 0] });
        pass.setPipeline(pipeline);
        pass.setVertexBuffer(0, buffer);
        pass.draw(6, total);
        pass.end();
        device.queue.submit([encoder.finish()]);
        ctx.drawImage(target, cx - halfW, cy - halfH, halfW * 2, halfH * 2);
    };
}

// The raster backend has no WebGPU. Match the squared Gaussian produced
// by the shader's source-alpha additive blend with a reusable radial stamp.
let stamp;
function rasterDots(total) {
    if (!stamp) {
        stamp = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        for (let i = 0; i <= 16; ++i) {
            const r = i / 16;
            stamp.addColorStop(r, 'rgba(82,255,138,' + Math.exp(-4 * r * r) + ')');
        }
    }
    ctx.fillStyle = stamp;
    for (let i = 0; i < total * 4; i += 4) {
        const r = dots[i + 3], brightness = dots[i + 2] ** 2;
        ctx.save();
        ctx.translate(dots[i], dots[i + 1]);
        ctx.scale(.002 * halfW * r, .002 * halfH * r);
        ctx.globalAlpha = brightness;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
    }
}

// Front panel ---------------------------------------------------------------
// Use the chassis photograph's own dimensions for drawing and hit testing.
function box(x, y, w, h, color, radius = 0) {
    ctx.fillStyle = color;
    if (!radius) return ctx.fillRect(x, y, w, h);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
}
function disk(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
}
function gradient(y, h, ...colors) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
}

// Cache the typeset legends. Only the moving pointers change with the dials.
const labels = new Map();
function label(str, x, y, size = 16, color = ink, spacing = .45, italic = false) {
    const key = [str, size, color, spacing, italic].join('/');
    if (!labels.has(key)) {
        const b = new ParagraphBuilder({ maxLines: 1 });
        b.pushStyle({ fontFamily: 'Helvetica Neue', fontSize: size, bold: true, italic,
                      color, letterSpacing: spacing });
        b.addText(str);
        const p = b.build();
        p.layout(480);
        b.dispose();
        labels.set(key, p);
    }
    const p = labels.get(key);
    p.paint(x - p.longestLine / 2, y - p.height / 2);
}

function nameplate() {
    box(1081, 45, 54, 41, blue, 3);
    ctx.beginPath();
    ctx.moveTo(1085, 66);
    ctx.lineTo(1094, 66);
    ctx.lineTo(1102, 52);
    ctx.lineTo(1113, 79);
    ctx.lineTo(1121, 66);
    ctx.lineTo(1131, 66);
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = ivory;
    ctx.stroke();
    label('MGFX', 1205, 65, 44, blue, -1.4, true);
    label('OS-72', 1327, 68, 31, ink, -.7);
    label('DUAL TRACE', 1495, 54, 17, ink, 3.3);
    label('OSCILLOSCOPE', 1495, 76, 21, ink, .85);
    box(1080, 98, 528, 3, blue);
    box(1080, 103, 528, 1.5, blue);
}

// Bind the panel pattern only once per frame. MGFX uploads the whole image
// for each drawImage crop, even when the destination is a small dial.
function chassis() {
    if (!panel.complete) return;
    enamel ??= ctx.createPattern(panel, 'no-repeat');
    ctx.fillStyle = enamel;
    ctx.fillRect(0, 0, W, H);
    for (const d of dials) {
        if (d === sweep) continue; // The time base knob is in the photograph.
        const { x, y, r } = d;
        ctx.save();
        halo(x + .28 * r, y + .43 * r, r * 1.53, 'rgba(31,21,10,.86)');
        halo(x + .09 * r, y + .21 * r, r * 1.23, 'rgba(15,8,3,.95)');
        disk(x, y + r * .06, r, 'rgba(21,17,13,.6)');
        ctx.restore();
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(r / 85, r / 89.5);
        ctx.translate(-1486, -374.5);
        ctx.beginPath();
        ctx.ellipse(1486, 374.5, 85, 89.5, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
    }
}

function dialScale(d) {
    const { x, y, r, color } = d;
    const big = r > 60, small = r < 40;
    const ticks = d.values ? d.max : 20;
    const inner = r + (big ? 7 : 4);
    for (let i = 0; i <= ticks; ++i) {
        const a = angle(i / ticks);
        const major = d.values || i % 5 === 0;
        const length = big ? 12 : major ? 8 : 4;
        const weight = big ? 3.4 : major ? 2.3 : 1.3;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        box(-weight / 2, -inner - length, weight, length, color);
        ctx.restore();
        if (d.marks?.[i]) {
            const dist = inner + length + (big ? 14 : 13);
            const pad = d.marks[i].length > 2 ? 7 : 1;
            label(d.marks[i], x + Math.sin(a) * (dist + pad), y - Math.cos(a) * dist,
                  big ? 18 : 15, color, -.2);
        }
    }
    if (big) {
        box(x - 73, y + 98, 146, 29, color, 3);
        label(d.label, x, y + 112, 18, ivory, .9);
    } else {
        if (d === trigger) {
            label('−', x - 53, y + 45, 22);
            label('0', x, y - 67, 15);
            label('+', x + 53, y + 45, 21);
        }
        label(d.label, x, y + (small ? 54 : 68), small ? 15 : 16);
    }
}

function lamp(x, y, on) {
    disk(x, y + 1, 12, '#fff5da');
    disk(x, y, 12, '#292829');
    disk(x, y, 10, '#655e52');
    disk(x, y, 8.5, on ? '#e4360d' : '#591b0f');
    if (on) {
        halo(x, y, 29, 'rgba(255,82,11,.74)');
        disk(x, y, 6, '#ff8227');
        disk(x, y, 4, '#ffce63');
    }
    disk(x - 3, y - 3, 2.2, on ? ivory : '#aa6853');
}

// MGFX handles capture, release inside the button, keyboard focus and Enter.
// The case artwork below supplies the moulded caps and their latched positions.
const clearStyle = { bgColor: 0, fgColor: 0, frameColor: 0, roundness: .2 };
let spaceHeld = false;
function button(name, x, y, w, h, activate) {
    const widget = register(mgfx.root.createButton(), name, x, y, w, h);
    widget.style = clearStyle;
    widget.onValueChange = () => {
        if (!spaceHeld) activate(); // Space is reserved for HOLD.
    };
}
const keys = [];
function key(x, y, w, text, active, activate) {
    button(text, x, y, w + 8, 50, activate);
    keys.push({ x, y, w, text, active });
}
key(1581, 164, 60, 'POWER', () => power, togglePower);
views.forEach((str, i) => key(250 + i * 92, 875, 81, str, () => view === i, () => selectView(i)));
key(742, 875, 83, 'GRID', () => grid, () => grid = !grid);
key(840, 875, 83, 'TRIG', () => sync, () => sync = !sync);
key(942, 875, 83, 'HOLD', () => hold, toggleHold);
sources.forEach((str, i) => key(1112 + i * 116, 716, 94, str, () => source === i, () => selectSource(i)));

function drawKey(k) {
    const { x, y, w, text } = k;
    const down = k.active();
    const hot = text === 'HOLD' || text === 'MIC' || text === 'POWER';
    const left = x - w / 2, top = y - (down ? 17 : 22);
    box(left - 4, y - 20, w + 8, 45, 'rgba(255,253,230,.68)', 6);
    box(left - 4, y - 22, w + 8, 45, '#484234', 5);
    box(left - 3, y - 21, w + 6, 43, '#171917', 4);
    if (!down) {
        box(left + 5, y + 1, w + 2, 27, 'rgba(22,15,7,.17)', 5);
        box(left + 1, top + 6, w, 36, '#766e5e', 4);
    }
    const face = !down ? ['#fffcf0', '#e9e2d1', '#c7bfac'] :
                 hot ? ['#ff9641', '#ee5720', '#bc3810'] : ['#387796', '#215570', '#163d50'];
    box(left, top, w, 35, gradient(top, 35, ...face), 4);
    box(left + 3, top + 1, w - 6, 1.4, 'rgba(255,255,245,.6)');
    box(left + 2, top + 33, w - 4, 1.2, 'rgba(7,8,8,.32)');
    label(text === 'POWER' ? (power ? 'I' : 'O') : text, x, top + 17,
          text === 'SQUARE' ? 15 : 17, down ? ivory : ink, .4);
}

// The lever toggles, while the two engraved labels select a mode directly.
const mode = register(mgfx.root.createSwitch({ numStates: 2, paramIndex: dials.length }),
                      'Trace mode', 1192.5, 879, 75, 30);
mode.style = clearStyle;
mode.value = +particles;
button('LINES', 1113, 881, 76, 48, () => setParticles(false));
button('PARTICLES', 1293, 881, 118, 48, () => setParticles(true));

function traceSwitch() {
    label('LINES', 1112, 881, 16, particles ? ink : blue);
    label('PARTICLES', 1296, 881, 16, particles ? blue : ink);
    box(1151, 863, 83, 38, '#fcf5de', 6);
    box(1151, 861, 83, 38, '#554d41', 6);
    box(1153, 863, 79, 34, gradient(863, 34, '#0a0c0b', '#37362e'), 5);
}

// VectorSwitch always draws a circular thumb. Skin it after the widget pass.
// The overlay takes solid colors, so build the orange bevel in thin bands.
const leverColors = Array.from({ length: 29 }, (_, i) => {
    const stops = [[255, 171, 87], [238, 98, 38], [205, 73, 20]];
    const a = i < 14 ? 0 : 1, t = (i + .5) / 14.5 - a;
    return 'rgb(' + stops[a].map((c, j) => Math.round(c + t * (stops[a + 1][j] - c))).join(',') + ')';
});
setOverlayRender(() => {
    const ui = overlayCtx;
    const { left, top, scale } = panelLayout;
    ui.save();
    ui.translate(left, top);
    ui.scale(scale, scale);
    ui.translate(particles ? 1193 : 1155, 864);
    ui.fillStyle = '#743117';
    ui.beginPath();
    ui.roundRect(0, 0, 37, 32, 4);
    ui.fill();
    for (let i = 0; i < leverColors.length; ++i) {
        const corner = Math.max(0, Math.abs(i - 14) - 10.5);
        const inset = 4 - Math.sqrt(16 - corner * corner);
        ui.fillStyle = leverColors[i];
        ui.fillRect(inset, i, 37 - 2 * inset, Math.min(3, 29 - i));
    }
    for (let x = 11; x < 30; x += 7) {
        ui.fillStyle = '#a43810';
        ui.fillRect(x, 6, 2, 17);
        ui.fillStyle = '#ffbf75';
        ui.fillRect(x - 1.5, 5, 1.5, 17);
    }
    ui.restore();
});

function drawControls() {
    traceSwitch();
    nameplate();
    box(1491, 120, 1.5, 105, ink);
    lamp(1525, 164, power);
    label('POWER', 1560, 218, 15);
    box(1077, 237, 536, 1.5, ink);
    box(1344, 255, 1.5, 228, ink);
    box(1077, 506, 536, 1.5, ink);
    dials.forEach(dialScale);
    label('DISPLAY', 145, 875, 18, ink, 1);
    label('SWEEP', 632, 875, 18, ink, 1);
    box(1078, 680, 185, 1.5, ink);
    label('SIGNAL SOURCE', 1345, 680, 15, ink, 1);
    box(1427, 680, 185, 1.5, ink);
    keys.forEach(drawKey);
    box(1078, 751, 253, 1.5, ink);
    label('CH 1  ·  X', 1419, 755, 17, blue);
    label('CH 2  ·  Y', 1554, 755, 17, rust);
}

// Interaction ---------------------------------------------------------------
function setParticles(enabled) {
    mode.value = +enabled;
    if (particles === enabled) return;
    particles = enabled;
    // Keep the frozen afterglow for a round trip between renderers on HOLD.
    if (!hold) history.length = 0;
}
function toggleHold() {
    if (power) hold = !hold;
}
function selectView(index) {
    if (view === index) return;
    // Leave room for two traces when switching from the default solo gain.
    if (index === DUAL && volts.value === 4) setDial(volts, 5);
    else if (view === DUAL && volts.value === 5) setDial(volts, 4);
    view = index;
    history.length = 0;
}
function togglePower() {
    shutdown = power ? { start: lastFrame, path: lastTrace || trace(), showGrid: grid,
                         light: read(intensity) } : null;
    if (mic) selectSource(0);
    power = !power;
    notice = '';
    hold = false;
    history.length = 0;
}
function reset() {
    shutdown = null;
    power = true;
    selectSource(0);
    view = XY;
    hold = false;
    grid = sync = true;
    setParticles(true);
    time = 0;
    notice = '';
    history.length = 0;
    for (const d of dials) setDial(d, d.initial);
}

let panelLayout;
function layout() {
    const { width, height } = canvas;
    if (panelLayout?.width === width && panelLayout.height === height) return panelLayout;
    const scale = Math.min(width / W, height / H);
    const left = (width - W * scale) / 2, top = (height - H * scale) / 2;
    mgfx.root.bounds = { x: 0, y: 0, width, height };
    for (const { widget, x, y, w, h } of controls) {
        widget.bounds = { x: left + (x - w / 2) * scale, y: top + (y - h / 2) * scale,
                          width: w * scale, height: h * scale };
    }
    panelLayout = { width, height, scale, left, top };
    return panelLayout;
}
function locate(e) {
    const { scale, left, top } = layout();
    const x = (e.clientX - left) / scale, y = (e.clientY - top) / scale;
    const dial = dials.find(d => Math.abs(x - d.x) <= d.radius && Math.abs(y - d.y) <= d.radius);
    return { x, y, dial, screen: glass.contains(x, y) };
}
function change(d, v) {
    setDial(d, v);
    if (d === volts || d === sweep || d === trigger || (d === jitter && history[0]?.trail)) history.length = 0;
    if (d === volts) notice = read(d) + ' V/div';
    else if (d === sweep) notice = read(d) + ' ms/div';
    else if (d === frequency) notice = read(d) + ' Hz';
    else if (d === ratio) notice = 'CH 2  ' + Math.round(read(frequency) * read(ratio)) + ' Hz';
    else if (d === trigger) notice = 'TRIG  ' + Math.round(triggerLevel() * 1000) + ' mV';
    else if (d === jitter) notice = 'JITTER  ' + (read(d) * maxJitter).toFixed(4);
    else notice = d.label + '  ' + Math.round(read(d) * 100) + '%';
    noticeUntil = lastFrame + 950;
}
let press = null;
canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const { x, y, dial: d, screen } = locate(e);
    if (screen) toggleHold();
    else if (d) {
        // MGFX owns the drag. Apply a scale click on release only if the
        // native knob hasn't already changed during this press.
        const distance = Math.hypot(x - d.x, y - d.y);
        const a = Math.atan2(x - d.x, d.y - y);
        const onScale = distance > d.r && distance <= d.radius && Math.abs(a) < Math.PI * .82;
        press = { dial: d, tick: onScale ? (.5 + a / (TAU * .75)) * d.max : null };
    }
});
canvas.addEventListener('mousemove', e => {
    const hit = locate(e);
    if (press) return;
    const overControl = controls.some(c => Math.abs(hit.x - c.x) < c.w / 2 && Math.abs(hit.y - c.y) < c.h / 2);
    setCursor(hit.dial ? 'ns-resize' : overControl || hit.screen ? 'pointer' : 'default');
});
canvas.addEventListener('mouseup', () => {
    if (press && press.tick !== null) change(press.dial, press.tick);
    press = null;
});
canvas.addEventListener('blur', () => { press = null; spaceHeld = false; });
canvas.addEventListener('keyup', e => {
    if (e.key === ' ') spaceHeld = false;
});
canvas.addEventListener('keydown', e => {
    // MGFX dispatches keys to the focused widget first. Reserve Space for
    // HOLD even when the switch has focus and has just cycled its value.
    if (e.key === ' ') {
        mode.value = +particles;
        if (!spaceHeld) toggleHold();
        spaceHeld = true;
        return;
    }
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'p') setParticles(!particles);
    if (k === 'g') grid = !grid;
    if (k === 't') sync = !sync;
    if (k === 'r') reset();
    if (/^[1-4]$/.test(k)) selectView(Number(k) - 1);
});

function draw(ms) {
    if (mode.value !== +particles) setParticles(mode.value >= .5);
    const dt = Math.min((ms - lastFrame) / 1000, .1);
    lastFrame = ms;
    if (power && !hold) {
        time += dt;
        acquire();
    }
    const { scale, left, top } = layout();
    box(0, 0, canvas.width, canvas.height, '#12181b');
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    chassis();
    if (power) drawTube();
    else if (shutdown) drawShutdown(ms);
    drawControls();
    ctx.restore();
    requestAnimationFrame(draw);
}

async function start() {
    layout();
    acquire(); // HOLD can be pressed before the first animation frame.
    try {
        if (navigator.gpu && typeof createOffscreen3DTexture === 'function') {
            const adapter = await navigator.gpu.requestAdapter();
            if (adapter) gpuDots = particleRenderer(await adapter.requestDevice());
        }
    } catch (error) {
        console.warn('Using Canvas2D particles: ' + error);
    }
    requestAnimationFrame(draw);
}
start();
