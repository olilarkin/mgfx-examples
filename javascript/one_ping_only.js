// One Ping Only · analog radar
// mgfx run javascript/one_ping_only.js --watch
// Drag the knobs vertically or scroll over them. Click the glass to add a
// reflector, drag to measure bearing and range. Space holds the picture.
// S sonar/bleeps, Z close-up, M mute, C clear added reflectors, Tab parameters, R reset.

window.title = "One Ping Only";
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 1280;
    window.height = 720;
}

const panel = new Image();
panel.onerror = e => console.error(e.message);
panel.src = "../images/one_ping_only.jpg";

// Work in panel pixels, relative to the centre of the glass.
const CX = 828, CY = 469, R = 278;
const TAU = 2 * Math.PI, DEG = TAU / 360;
const clamp = (x, low = 0, high = 1) => Math.max(low, Math.min(high, x));
const gain = mgfx.param("gain", { default: 0.62, min: 0, max: 1 });
const rpm = mgfx.param("rpm", { default: 16, min: 10, max: 36 });
const persistence = mgfx.param("persistence", { default: 1, min: 0.25, max: 2.5 });
const volume = mgfx.param("volume", { default: 0.65, min: 0, max: 1 });
const ambience = mgfx.param("ambience", { default: 1, min: 0, max: 1.5 });
const pingLevel = mgfx.param("pingLevel", { default: 1, min: 0, max: 1.25 });
const pingPitch = mgfx.param("pingPitch", { default: 0, min: -12, max: 12 });
const pingSpread = mgfx.param("pingSpread", { default: 2, min: 0, max: 5 });
const pingGlide = mgfx.param("pingGlide", { default: 0, min: -5, max: 5 });
const pingEcho = mgfx.param("pingEcho", { default: 1, min: 0, max: 1.5 });
const pingDecay = mgfx.param("pingDecay", { default: 5.8, min: 0.25, max: 5.8 });
mgfx.params.visible = false;
const scales = [1.5, 3, 6, 12];
let scaleIndex = 0, paused = false, muted = false;

// Keep the hull loop running so switching back fades in smoothly.
let sonar = true;
let audio, master, hullGain, pings, masterLevel, hullLevel;
const glides = new Set();

async function openAudio() {
    if (typeof AudioContext === "undefined") return;
    audio = new AudioContext();
    try {
        await audio.resume();
    } catch {
        return; // The raster renderer has no output device.
    }
    master = audio.createGain();
    master.gain.value = 0;
    master.connect(audio.destination);
    const load = async path => audio.decodeAudioData(await (await fetch(path)).arrayBuffer());
    const [pulse, hull, low, high] = await Promise.all([
        load("../sounds/one_ping_only_sonar.wav"), load("../sounds/one_ping_only_hull.wav"),
        load("../sounds/one_ping_only_low.wav"), load("../sounds/one_ping_only_high.wav")
    ]);
    pings = { pulse, low, high };
    const motor = audio.createBufferSource();
    motor.buffer = hull;
    motor.loop = true;
    hullGain = audio.createGain();
    hullGain.gain.value = 0;
    motor.connect(hullGain).connect(master);
    motor.start();
}

function updateMix() {
    if (!pings) return;
    // MGFX 0.0.4's native buffer sources read playbackRate directly.
    // Follow the audio clock so a glide lasts 850 ms at any frame rate.
    for (const glide of glides) {
        const t = clamp((audio.currentTime - glide.start) / 0.85);
        glide.source.playbackRate.value = glide.rate * 2 ** (glide.semitones * t / 12);
        if (t === 1) glides.delete(glide);
    }
    const level = muted ? 0 : volume.value;
    const bed = sonar ? ambience.value : 0;
    if (level !== masterLevel) {
        master.gain.setTargetAtTime(level, audio.currentTime, 0.008);
        masterLevel = level;
    }
    if (bed !== hullLevel) {
        hullGain.gain.setTargetAtTime(bed, audio.currentTime, 0.12);
        hullLevel = bed;
    }
}

function playPing({ range, strength }) {
    // Don't queue a backlog while a web context waits for a gesture.
    if (!pings || muted || audio.currentTime <= 0) return;
    // Each contact owns its voice so earlier echoes ring out independently.
    const source = audio.createBufferSource();
    const level = audio.createGain();
    const now = audio.currentTime;
    if (sonar) {
        source.buffer = pings.pulse;
        // Centre the pitch spread on the middle range ring.
        const pitch = pingPitch.value + (0.5 - range) * pingSpread.value;
        const rate = 2 ** (pitch / 12);
        source.playbackRate.value = rate;
        if (pingGlide.value !== 0)
            glides.add({ source, rate, start: now, semitones: pingGlide.value });

        // Keep the leading strike distinct from the recorded stereo tail.
        const peak = strength * pingLevel.value;
        const tail = peak * pingEcho.value;
        const decay = pingDecay.value;
        level.gain.setValueAtTime(peak, now)
            .setValueAtTime(peak, now + 0.08)
            .linearRampToValueAtTime(tail, now + 0.18)
            .setValueAtTime(tail, now + Math.max(0.18, decay * 0.6))
            .linearRampToValueAtTime(0, now + decay);
    } else {
        source.buffer = range < 0.6 ? pings.high : pings.low;
        level.gain.value = strength;
    }
    source.connect(level).connect(master);
    source.onended = () => { source.disconnect(); level.disconnect(); };
    source.start(now);
}

// Pulse radar. Nautical miles, seconds and clockwise bearings from north.
// Sample the antenna independently of the display refresh. The spot drawn
// for a detection integrates the narrow fan of pulses around boresight.
const PRF = 1200, C = 299792458 / 1852, pulseWidth = 0.08e-6;
const startAngle = 336 * DEG;
let time, pulses, angle, turns, targets, echoes;

function target(bearing, miles, course = 0, knots = 0, size = 1, limit = 0) {
    const a = bearing * DEG, h = course * DEG;
    return {
        x: miles * Math.sin(a), y: -miles * Math.cos(a),
        dx: knots * Math.sin(h) / (3600 * PRF), dy: -knots * Math.cos(h) / (3600 * PRF),
        size, limit, side: null
    };
}

function receive(ship, at, fullScale) {
    const range = Math.hypot(ship.x, ship.y);
    if (range > fullScale || range < 0.025) return;

    // Quantise round-trip delay to one pulse width, then use the CRT's
    // radial time base. Suppress near-range gain before log compression.
    const delay = Math.round((2 * range / C) / pulseWidth) * pulseWidth;
    const radius = delay / (2 * fullScale / C);
    const power = ship.size / Math.max(0.68, range) ** 4;
    const signal = Math.log1p(power * 10 ** (4 * gain.value - 1.4));
    const strength = clamp((signal - 0.12) / 3.1);
    if (strength <= 0) return;

    const hit = { at, range: radius, bearing: angle, strength,
                  depth: R * pulseWidth * C / (2 * fullScale) };
    echoes.push(hit);
    // Sound every newly painted return, excluding the phosphor pre-roll.
    if (at > 0) playPing(hit);
}

function advance(dt) {
    const step = TAU * rpm.value / (60 * PRF);
    const fullScale = scales[scaleIndex];
    time += dt;
    const end = Math.floor(time * PRF);
    while (pulses < end) {
        ++pulses;
        angle += step;
        if (angle >= TAU) {
            angle -= TAU;
            ++turns;
        }
        const east = Math.sin(angle), north = Math.cos(angle);
        for (const ship of targets) {
            ship.x += ship.dx;
            ship.y += ship.dy;
            // Recycle passing traffic at the other end of the same chord.
            if (ship.limit && ship.x ** 2 + ship.y ** 2 > ship.limit ** 2) {
                const back = 2 * (ship.x * ship.dx + ship.y * ship.dy) / (ship.dx ** 2 + ship.dy ** 2);
                ship.x -= back * ship.dx;
                ship.y -= back * ship.dy;
                ship.side = null;
            }
            // Signed cross-track distance changes sign twice per turn.
            // The dot product rejects the crossing behind the antenna.
            const side = -ship.x * north - ship.y * east;
            if (ship.side !== null && ship.side < 0 && side >= 0 && ship.x * east - ship.y * north > 0)
                receive(ship, pulses / PRF, fullScale);
            ship.side = side;
        }
    }
    while (echoes.length && time - echoes[0].at > 9 * persistence.value) echoes.shift();
}

function resetScan() {
    targets = [
        target(49, 0.71, 241, 38, 0.85, 1.46),
        target(245, 1.16, 83, 32, 2.7, 1.46),
        target(134, 2.24, 355, 20, 46, 2.95),
        target(311, 4.52, 52, 21, 380, 5.96),
        target(77, 9.5, 164, 24, 7500, 11.9)
    ];
    // Pre-roll the phosphor so that the scope is live on the first frame.
    const warmupPulses = Math.round(3 * 60 * PRF / rpm.value);
    for (const ship of targets) {
        ship.x -= ship.dx * warmupPulses;
        ship.y -= ship.dy * warmupPulses;
    }
    echoes = [];
    time = -warmupPulses / PRF;
    pulses = -warmupPulses;
    angle = startAngle;
    turns = -3;
    advance(-time);
}

// The tube is emissive. Add light to the actual dark glass, preserving its
// reflections. Each point has an age given by the last visit of the antenna.
const tube = new RuntimeShader(`
uniform float2 dir;
uniform float radius, omega, life, gain, revolution;
float hash(float2 p) {
    float3 q = fract(p.xyx * float3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
half4 main(float2 p) {
    float r = length(p);
    float d = r / radius;
    float along = dot(p, dir);
    float side = dot(p, float2(dir.y, -dir.x));
    float lag = atan(side, along + 0.0001);
    if (lag < 0.0) lag += 6.2831853;
    float age = lag / (omega * life);
    float edge = 1.0 - smoothstep(radius-2.6, radius+1.5, r);
    float grain = hash(floor(1.8*p));
    float a = atan(p.y, p.x + 0.0001);
    float spoke = hash(float2(floor(a*550.0), 7));
    float last = floor(revolution - lag / 6.2831853);
    float cell = hash(float2(floor(a*161.0), floor(r*.64) + last*357.0));
    float snow = pow(cell, 22.0) * (.35 + grain);
    float sea = exp(-d*6.0);
    float noise = (snow * (.09 + .78*sea) + .012*grain) * gain*gain*gain*4.2;
    float base = (.009 + .012*grain + .021*(1.0-d)) * (1.0-smoothstep(.85,1.18,d));

    // Fast primary light, slower green afterglow and a faint persistent
    // floor of receiver noise. The pencil line narrows at the pivot.
    float beam = length(float2(side, min(along,0.0)));
    float w = 1.03 + 1.72*d;
    float core = exp(-beam*beam / (w*w));
    float bloom = .48*exp(-beam/5.2) + .16*exp(-beam/22.0);
    float trace = (.92*exp(-5.1*age) + .064*exp(-1.65*age))
                * (.95 + .055*grain + .045*spoke) * (.75 + .25*d);
    float light = base + edge * (trace + bloom + noise*(.12+.88*exp(-1.5*age)));
    float spill = exp(-abs(r-radius)/28.0) * (.15*trace + .24*bloom);
    float3 rgb = float3(.105, 1.0, .39)*(light+spill)
               + float3(.96, 1.0, .82)*core*edge;
    return half4(min(rgb, float3(1.0)), 1.0);
}`);

// A strong return saturates the centre of the spot, then loses its white
// core first. Tangential spread is set by beamwidth, radial by pulse length.
const spot = new RuntimeShader(`
uniform float2 width;
uniform float energy, flash;
half4 main(float2 p) {
    float r = length(p);
    float2 q = p / width;
    float z = dot(q,q);
    float body = exp(-.5*z);
    float halo = .78*exp(-r/10.0) + .22*exp(-r/24.0);
    float3 rgb = float3(.1,1.0,.34)*energy*(1.52*body + halo)
               + float3(.85,1.0,.76)*body*(energy*.67 + flash);
    return half4(min(rgb, float3(1.0))*(1.0-smoothstep(56.0,72.0,r)), 1.0);
}`);

function paintEcho(hit) {
    const age = (time - hit.at) / persistence.value;
    const energy = hit.strength * (1.08 * Math.exp(-age / 2.15) + 0.44 * Math.exp(-age / 0.32));
    const flash = hit.strength * Math.exp(-age / 0.35);
    const r = hit.range * R;
    const focus = 2.9 + 1.38 * energy;
    spot.setUniform("width", Math.hypot(focus, r * DEG * 1.12), Math.hypot(focus, hit.depth / 2));
    spot.setUniform("energy", energy);
    spot.setUniform("flash", flash);
    ctx.save();
    ctx.rotate(hit.bearing);
    ctx.translate(0, -r);
    ctx.fillRectWithShader(spot, -72, -72, 144, 144);
    ctx.restore();
}

// Etched graticule. The outer divisions are one degree, clockwise from 000.
const rings = new Path2D(), ticks = new Path2D();
for (let i = 1; i <= 6; ++i) rings.addCircle(0, 0, i * R / 6);
for (let i = 0; i < 360; ++i) {
    const x = Math.sin(i * DEG), y = -Math.cos(i * DEG);
    const end = R + (i % 10 === 0 ? 10 : i % 5 === 0 ? 7 : 3.5);
    ticks.moveTo(x * R, y * R);
    ticks.lineTo(x * end, y * end);
    if (i % 45 === 0) {
        rings.moveTo(0, 0);
        rings.lineTo(x * R, y * R);
    }
    if (i % 90 === 0) {
        for (let j = 1; j < 24; ++j) {
            const r = j * R / 24, len = j % 2 === 0 ? 4 : 2;
            rings.moveTo(x * r - y * len, y * r + x * len);
            rings.lineTo(x * r + y * len, y * r - x * len);
        }
    }
}

function stroke(path, color, width) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke(path);
}

function graticule() {
    stroke(rings, "#010e04", 3.1);
    stroke(rings, "#0c2d16", 1.05);
    stroke(ticks, "#105321", 1.45);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "16px Helvetica";
    ctx.fillStyle = "#25823b";
    ctx.beginPath();
    ctx.moveTo(0, -R);
    ctx.lineTo(-6, -R + 14);
    ctx.lineTo(6, -R + 14);
    ctx.fill();
    ctx.save();
    for (let i = 0; i < 360; i += 10) {
        ctx.fillText(String(i), 0, -R - 20);
        ctx.rotate(10 * DEG);
    }
    ctx.restore();
}

function drawScope() {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    tube.setUniform("dir", Math.sin(angle), -Math.cos(angle));
    tube.setUniform("radius", R);
    tube.setUniform("omega", rpm.value * TAU / 60);
    tube.setUniform("life", persistence.value);
    tube.setUniform("gain", gain.value);
    tube.setUniform("revolution", turns + angle / TAU);
    ctx.fillRectWithShader(tube, -340, -340, 680, 680);
    graticule();
    for (const hit of echoes) paintEcho(hit);
    ctx.restore();
}

// The knob bodies and highlights belong to the photograph. Only the index
// line moves. The same panel coordinates serve drawing and hit testing.
const knobs = [
    { x: 488 - CX, y: 805 - CY, face: -7, label: "G A I N", divisions: 10, arc: 212 },
    { x: 1175 - CX, y: 805 - CY, face: 10, label: "R A N G E   NM", divisions: 3, arc: 110 }
];
const dialValue = d => d === knobs[0] ? gain.value : scaleIndex / d.divisions;
const dialAngle = (d, value) => (value - 0.5) * d.arc * DEG;
let drag, message = "", until = 0, last;
let zoom = 0, closeUp = false;

function drawDial(d) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "13px Helvetica";
    ctx.fillStyle = "rgba(239,218,178,0.74)";
    ctx.fillText(d.label, 0, -90);
    for (let i = 0; i <= d.divisions; ++i) {
        const a = dialAngle(d, i / d.divisions);
        ctx.save();
        ctx.rotate(a);
        ctx.fillRect(-1, -63, 2, i % 2 && d === knobs[0] ? 4 : 7);
        ctx.restore();
        if (d === knobs[1]) ctx.fillText(String(scales[i]), 73 * Math.sin(a), -73 * Math.cos(a));
    }
    ctx.translate(d.face, 5);
    ctx.rotate(dialAngle(d, dialValue(d)));
    ctx.fillStyle = "#19140e";
    ctx.fillRect(-3, -34, 6, 19);
    ctx.fillStyle = d === knobs[0] ? "#999482" : "#d6be94";
    ctx.fillRect(-1.7, -34, 3.4, 18);
    ctx.restore();
}

function notice(text) {
    message = text;
    until = (last || 0) + 1300;
}

function adjust(d, value) {
    if (d === knobs[0]) {
        gain.value = clamp(value);
        notice("GAIN  " + Math.round(gain.value * 100) + "%");
    } else {
        const index = Math.round(clamp(value) * d.divisions);
        if (index !== scaleIndex) {
            scaleIndex = index;
            echoes = []; // The same deflection now means a different range.
        }
        notice(scales[index] + " NM   /   " + scales[index] / 6 + " PER RING");
    }
}

function layout() {
    const { width, height } = canvas;
    const k = Math.min(width / 910, height / 941) * (1 + 0.35 * zoom);
    return { k, x: width / 2 - (836 - CX) * k, y: height / 2 - (470.5 - CY) * k };
}

function locate(e) {
    const view = layout();
    const x = (e.clientX - view.x) / view.k, y = (e.clientY - view.y) / view.k;
    const dial = knobs.find(d => Math.hypot(x - d.x, y - d.y) < 80);
    return { x, y, dial, r: Math.hypot(x, y) };
}

function plot(point) {
    const a = Math.atan2(point.x, -point.y);
    const miles = Math.min(point.r / R, 1) * scales[scaleIndex];
    const bearing = (a / DEG + 360) % 360;
    const label = String(Math.round(bearing) % 360).padStart(3, "0") + "°   " + miles.toFixed(2) + " NM";
    return { a, miles, bearing, label };
}

function readout(ms) {
    let text = ms < until ? message : paused ? "HOLD" : "";
    if (drag && !drag.dial) {
        const { a, label } = plot(drag.point);
        text = label;
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(R, drag.point.r), 0, TAU);
        ctx.moveTo(0, 0);
        ctx.lineTo(R * Math.sin(a), -R * Math.cos(a));
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#75f694";
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    if (text) {
        ctx.font = "17px Menlo";
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        ctx.fillStyle = "#9dffae";
        ctx.fillText(text, 0, R * 0.74);
    }
}

canvas.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const p = locate(e);
    if (p.dial || p.r <= R)
        drag = { ...p, point: p, moved: false, initial: p.dial && dialValue(p.dial) };
});
canvas.addEventListener("mousemove", e => {
    const p = locate(e);
    if (drag) {
        drag.point = p;
        if (Math.hypot(p.x - drag.x, p.y - drag.y) > 4) drag.moved = true;
        if (drag.dial) adjust(drag.dial, drag.initial + (drag.y - p.y) / 145);
    } else {
        setCursor(p.dial ? "ns-resize" : p.r <= R ? "crosshair" : "default");
    }
});
canvas.addEventListener("mouseup", e => {
    if (!drag || e.button !== 0) return;
    const p = locate(e);
    if (!drag.moved && drag.dial) {
        const d = drag.dial;
        const dx = p.x - d.x, dy = p.y - d.y;
        if (Math.hypot(dx, dy) > 51)
            adjust(d, 0.5 + Math.atan2(dx, -dy) / (d.arc * DEG));
    } else if (!drag.moved && p.r <= R) {
        const { miles, bearing, label } = plot(p);
        if (miles >= 0.025 && targets.length < 17) {
            targets.push(target(bearing, miles, 0, 0, Math.max(1, miles ** 4 * 2)));
            notice(label);
        } else {
            notice(miles < 0.025 ? "BLIND ZONE" : "C TO CLEAR");
        }
    }
    drag = null;
});
canvas.addEventListener("blur", () => { drag = null; });
canvas.addEventListener("wheel", e => {
    const { dial } = locate(e);
    if (dial) adjust(dial, dialValue(dial) - Math.sign(e.deltaY) / (dial === knobs[0] ? 32 : 3));
});

canvas.addEventListener("keydown", e => {
    const key = e.key.toLowerCase();
    if (key === "arrowup" || key === "arrowdown")
        adjust(knobs[0], gain.value + (key === "arrowup" ? 0.05 : -0.05));
    if (e.repeat) return;
    if (key >= "1" && key <= "4" && key.length === 1) adjust(knobs[1], (Number(key) - 1) / 3);
    if (key === " ") paused = !paused;
    if (key === "z") closeUp = !closeUp;
    if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
    if (key === "s") {
        sonar = !sonar;
        notice(sonar ? "SUBMARINE SONAR" : "RADAR BLEEPS");
    }
    if (key === "m") {
        muted = !muted;
        notice(muted ? "AUDIO OFF" : "AUDIO ON");
    }
    if (key === "c") {
        targets = targets.filter(t => t.limit);
        notice("REFLECTORS CLEARED");
    }
    if (key === "r") {
        mgfx.params.reset();
        scaleIndex = 0;
        sonar = true;
        paused = muted = closeUp = false;
        drag = null;
        until = 0;
        resetScan();
    }
});

function draw(ms) {
    const dt = Math.min(0.25, (ms - (last ?? ms)) / 1000);
    last = ms;
    if (!paused) advance(dt);
    updateMix();
    if (!drag) zoom += (Number(closeUp) - zoom) * (1 - Math.exp(-dt * (closeUp ? 0.3 : 2)));
    const { k, x, y } = layout();
    ctx.fillStyle = "#030403";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    if (panel.complete && panel.width) ctx.drawImage(panel, -CX, -CY);
    drawScope();
    readout(ms);
    for (const dial of knobs) drawDial(dial);
    ctx.restore();
    requestAnimationFrame(draw);
}

resetScan();
openAudio().catch(e => console.warn(e.message));
requestAnimationFrame(draw);
