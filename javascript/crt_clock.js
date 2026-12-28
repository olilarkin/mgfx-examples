// CRT Clock  •  mgfx run javascript/crt_clock.js --watch
// Click the red switch or press Space for power. Click the tube or press C
// for phosphor colour. H 12/24-hour, V 1976/live, Tab adjustments.

window.title = "CRT Clock";
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 1200;
    window.height = 800;
}

const cabinet = new Image();
cabinet.onerror = e => console.error(e.message);
cabinet.src = "../images/crt_clock.jpg";
const brightness = mgfx.param("brightness", { default: 1, min: 0.25, max: 1.5 });
const bloom = mgfx.param("bloom", { default: 1, min: 0, max: 2 });
const scanlines = mgfx.param("scanlines", { default: 0.6, min: 0, max: 1 });
mgfx.params.visible = false;

const phosphors = [
    [0.31, 1.00, 0.58],
    [1.00, 0.56, 0.13],
    [0.48, 0.80, 1.00]
];
let colour = 0, twelveHour = false, powered = true, power = 1, panelOpen = false;

// mgfx render starts its virtual clock at the Unix epoch. Give offline
// captures the time on the original terminal. The live clock follows local
// time directly, including changes while the machine is asleep.
const offline = Date.now() === 0;
const reference = new Date(1976, 11, 27, 10, 26, 45).getTime();
let replayStart = offline ? 0 : null;
const months = "JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER".split(" ");
const pad = value => String(value).padStart(2, "0");
function reading(now) {
    const date = new Date(replayStart === null ? now : reference + (now - replayStart));
    const h = date.getHours();
    return {
        digits: pad(twelveHour ? h % 12 || 12 : h) + pad(date.getMinutes()) + pad(date.getSeconds()),
        title: "SYSTEM CLOCK" + (twelveHour ? (h < 12 ? "   AM" : "   PM") : ""),
        calendar: months[date.getMonth()] + " " + date.getDate() + ", " + date.getFullYear()
    };
}

// Cabinet pixels in the plane of the tube, with the deflection centre at
// the origin. Both the raster lines and the digits bow towards the edges.
const phosphor = `
uniform float3 tint;
uniform float gain, lines, halo, time;

float2 raster(float2 p) {
    float2 r = p / float2(524, 383);
    return p * (1.0 + 0.043*r.yx*r.yx + 0.012*r*r);
}

float beam(float y) {
    float band = fract(y/800.0 - time*0.125) - 0.5;
    float sweep = 0.98 + 0.048 * exp(-band*band*68.0);
    return gain * sweep * (1.0 + 0.112 * lines * cos(1.57079633 * y));
}

// Separate the hot centre of a trace from the saturated light scattered
// through the glass. Use a wider penumbra than the little gaps at joints.
float2 trace(float d) {
    float x = max(d, 0.0);
    float core = 1.0 - smoothstep(-3.5, 3.5, d);
    float glow = 0.13*exp(-x*0.18) + 0.073*exp(-x*x/1050.0) + 0.027*exp(-x*x/3500.0);
    return float2(core, glow);
}

float3 light(float2 intensity, float y) {
    float3 hot = mix(tint, float3(1), 0.34);
    return beam(y) * (hot * (0.84 * intensity.x) + tint * halo * intensity.y);
}
`;

const glass = new RuntimeShader(phosphor + `
uniform float flash, pulse;

float grain(float2 p) {
    float3 q = fract(p.xyx * float3(0.1031,0.1030,0.0973));
    q += dot(q,q.yzx + 33.33);
    return fract((q.x + q.y)*q.z);
}

half4 main(float2 p) {
    float2 a = p / float2(525,383);
    float2 v = abs(a)*(1.0 + float2(0.072,0.106)*a.yx*a.yx);
    float edge = max(v.x,v.y);
    float mask = (1.0 - smoothstep(0.80,0.99,edge)) * (1.0-0.34*dot(a,a));
    float2 q = raster(p);
    float fixedNoise = grain(floor(p*1.12)) - 0.5;
    float snow = grain(floor(p) + floor(time*24.0)) - 0.5;
    float fog = 0.134 + 0.012*cos(q.y*1.57079633)*lines + fixedNoise*0.049 + snow*0.023;
    float3 rgb = mix(tint, float3(1,0.95,0.73),0.56) * mask * gain * fog;

    // Two pairs of slightly rounded square separators.
    float2 box = abs(abs(q)-float2(154,42))-float2(7.5,9.5);
    float d = length(max(box,0.0)) + min(max(box.x,box.y),0.0) - 3.5;
    rgb += light(trace(d)*pulse,q.y);
    rgb += flash * mask * (tint + 0.5) * (0.26 + exp(-q.y*q.y/9500.0));
    return half4(rgb, 1);
}`);

// Half planes cut the mitres on each end. Each segment has its own
// phosphor level, so a rollover can leave a fading outline of the old digit.
const numeral = new RuntimeShader(phosphor + `
uniform float centre;
uniform float3 bars;
uniform float4 stems;

float2 endBar(float x, float y) {
    return trace(max(max(abs(y)-11.0,x-44.0), (x+y-36.0)*0.7071));
}
float2 side(float x, float y) {
    return trace(max(max(abs(x)-11.0,y-92.0),
                     max(abs(x)+3.0-y, y-x-86.0)*0.7071));
}

half4 main(float2 p) {
    float2 q = raster(p);
    float x = (q.x - centre)*1.026;
    float y = q.y*1.038;
    float2 sum = bars.x * endBar(abs(x), y+87.0)
               + bars.y * trace(max(abs(y)-11.0, (abs(x)+abs(y)-38.0)*0.7071))
               + bars.z * endBar(abs(x), 87.0-y)
               + stems.x * side(-x-41.0,-y) + stems.y * side(x-41.0,-y)
               + stems.z * side(-x-41.0, y) + stems.w * side(x-41.0, y);
    return half4(light(sum,q.y),1);
}`);

// Top, waist, base, then left and right of the upper and lower rows.
const segments = [
    "1011111", "0000101", "1110110", "1110101", "0101101",
    "1111001", "1111011", "1000101", "1111111", "1111101"
];
const centres = [-371, -246, -62, 62, 246, 371];
const levels = centres.map(() => Array(7).fill(0));
function drawTime(digits, dt) {
    const decay = Math.exp(-dt/0.073);
    for (let i = 0; i < 6; i++) {
        const pattern = segments[digits[i]];
        const s = levels[i];
        for (let j = 0; j < 7; j++) {
            s[j] = pattern[j] === "1" ? 1 : Math.max(0.061, s[j] * decay);
        }
        numeral.setUniform("centre", centres[i]);
        numeral.setUniform("bars", s[0], s[1], s[2]);
        numeral.setUniform("stems", s[3], s[4], s[5], s[6]);
        ctx.fillRectWithShader(numeral, centres[i]-158, -204, 316, 408);
    }
}

// A single-stroke terminal alphabet on a 6 by 10 grid. Using paths keeps
// the beam width and spacing identical on hosts with different fonts.
const glyphs = {
    A: "M0 10 L3 0 6 10 M1 7 L5 7",
    B: "M0 0 L3 0 Q6 0 6 2.5 Q6 5 3 5 L0 5 0 0 M0 5 L3 5 Q6 5 6 7.5 Q6 10 3 10 L0 10 0 5",
    C: "M6 2 Q5.5 0 3 0 Q0 0 0 4 L0 6 Q0 10 3 10 Q5.5 10 6 8",
    D: "M0 0 L2 0 Q6 0 6 4 L6 6 Q6 10 2 10 L0 10 Z",
    E: "M6 0 L0 0 0 10 6 10 M0 5 L5 5",
    F: "M6 0 L0 0 0 10 M0 5 L5 5",
    G: "M6 2 Q5.5 0 3 0 Q0 0 0 4 L0 6 Q0 10 3 10 Q5 10 6 9 L6 5 3 5",
    H: "M0 0 L0 10 M6 0 L6 10 M0 5 L6 5",
    I: "M0 0 L6 0 M3 0 L3 10 M0 10 L6 10",
    J: "M1 0 L6 0 6 7 Q6 10 3 10 Q0 10 0 7",
    K: "M0 0 L0 10 M0 6 L6 0 M2 4 L6 10",
    L: "M0 0 L0 10 6 10",
    M: "M0 10 L0 0 3 6 6 0 6 10",
    N: "M0 10 L0 0 6 10 6 0",
    O: "M3 0 Q0 0 0 4 L0 6 Q0 10 3 10 Q6 10 6 6 L6 4 Q6 0 3 0 Z",
    P: "M0 10 L0 0 3 0 Q6 0 6 2.5 Q6 5 3 5 L0 5",
    R: "M0 10 L0 0 3 0 Q6 0 6 2.5 Q6 5 3 5 L0 5 M3 5 L6 10",
    S: "M6 2 Q5.5 0 3 0 Q0 0 0 2.5 Q0 4.5 3 5 Q6 5.5 6 7.5 Q6 10 3 10 Q0.5 10 0 8",
    T: "M0 0 L6 0 M3 0 L3 10",
    U: "M0 0 L0 7 Q0 10 3 10 Q6 10 6 7 L6 0",
    V: "M0 0 L3 10 6 0",
    Y: "M0 0 L3 5 6 0 M3 5 L3 10",
    0: "M3 0 Q0 0 0 4 L0 6 Q0 10 3 10 Q6 10 6 6 L6 4 Q6 0 3 0 Z M0.3 7.8 L5.7 2.2",
    1: "M0.5 2 L3 0 3 10 M0 10 L6 10",
    2: "M0 2 Q0.5 0 3 0 Q6 0 6 2.5 Q6 4 4 6 L0 10 6 10",
    3: "M0 0 L6 0 2.5 4.5 Q6 4.5 6 7 Q6 10 3 10 Q0.5 10 0 8",
    4: "M5 10 L5 0 0 7 6 7",
    5: "M6 0 L0.5 0 0 5 Q1.5 4 3 4 Q6 4 6 7 Q6 10 3 10 Q0.5 10 0 8",
    6: "M5 0 Q0 2 0 7 Q0 10 3 10 Q6 10 6 7 Q6 4 3 4 Q1 4 0 6",
    7: "M0 0 L6 0 2 10",
    8: "M3 5 Q0 5 0 2.5 Q0 0 3 0 Q6 0 6 2.5 Q6 5 3 5 Q0 5 0 7.5 Q0 10 3 10 Q6 10 6 7.5 Q6 5 3 5 Z",
    9: "M1 10 Q6 8 6 3 Q6 0 3 0 Q0 0 0 3 Q0 6 3 6 Q5 6 6 4",
    ",": "M3 8.5 L3 10 1.5 12"
};

function lettering(text, y) {
    let path = "";
    for (let i = 0; i < text.length; i++) {
        const glyph = glyphs[text[i]];
        if (!glyph) continue;
        // Map the pen coordinates back through the tube's deflection curve.
        path += glyph.replace(/([\d.]+) ([\d.]+)/g, (_, u, v) => {
            const x0 = -413 + i*26 + u*3.04, y0 = y + v*3.2;
            const a = (x0/524)**2, b = (y0/383)**2;
            return (x0/(1+0.043*b+0.012*a)) + " " + (y0/(1+0.043*a+0.012*b));
        });
    }
    return path;
}

let caption, captionKey;
function drawCaption(clock, tint, gain) {
    const key = clock.title + clock.calendar;
    if (key !== captionKey) {
        caption = new Path2D(lettering(clock.title, 192) + lettering(clock.calendar, 246));
        captionKey = key;
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const ink = white => tint.map(c => Math.round(255 * (c + white*(1-c)))).join(",");
    function stroke(width, energy, white, blur) {
        ctx.shadowBlur = blur;
        ctx.strokeStyle = `rgba(${ink(white)},${Math.min(1, energy*gain)})`;
        ctx.lineWidth = width;
        ctx.stroke(caption);
    }
    ctx.shadowColor = `rgba(${ink(0)},${0.48*bloom.value})`;
    stroke(7, 0.15, 0, 25);
    stroke(5, 0.24, 0.12, 12);
    stroke(3.6, 0.68, 0.26, 5);
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
function smooth(lo, hi, x) {
    const t = clamp((x-lo)/(hi-lo), 0, 1);
    return t*t*(3-2*t);
}

// Crop the cabinet first. Leave enough room for the readout in narrow or
// very wide windows. Use the same mapping for pointer events.
const W = 1536, H = 1024, cx = 735, cy = 490;
function view() {
    const w = canvas.width, h = canvas.height;
    const k = Math.min(Math.max(w/W, h/H), w/1160, h/706);
    const focus = cx - 35*smooth(1.14,1.3,w/h);
    const x = w >= W*k ? (w-W*k)/2 : clamp(w/2-focus*k, w-W*k, 0);
    const y = h >= H*k ? (h-H*k)/2 : clamp(h/2-cy*k, h-H*k, 0);
    return {x, y, k};
}

function locate(e) {
    if (panelOpen) return "";
    const {x, y, k} = view();
    const u = (e.clientX-x)/k, v = (e.clientY-y)/k;
    if (Math.abs(u-1431)<38 && Math.abs(v-419)<50) return "switch";
    const dx = u-cx, dy = v-cy;
    if (((dx-0.092*dy)/520)**8 + ((dy+0.109*dx)/377)**8 < 1) return "glass";
    return "";
}

function nextColour() { colour = (colour + 1) % phosphors.length; }
function toggleReplay() { replayStart = replayStart === null ? Date.now() : null; }
canvas.addEventListener("mousemove", e => setCursor(locate(e) ? "pointer" : "default"));
canvas.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    const target = locate(e);
    if (target === "switch") powered = !powered;
    if (target === "glass") nextColour();
});
canvas.addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    switch (e.key.toLowerCase()) {
        case " ": powered = !powered; break;
        case "c": nextColour(); break;
        case "h": twelveHour = !twelveHour; break;
        case "v": toggleReplay(); break;
        case "tab": panelOpen = !panelOpen; break;
        case "escape": panelOpen = false; break;
        default: return;
    }
    e.preventDefault();
});

setImGuiRender(() => {
    if (!panelOpen) return;
    imgui.setNextWindowPos(14, 24, imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(canvas.width-28, 310), 0, imgui.Cond.Appearing);
    const flags = imgui.WindowFlags;
    if (imgui.begin("CRT Clock", flags.NoSavedSettings | flags.NoNav | flags.NoCollapse)) {
        colour = imgui.combo("Phosphor", colour, ["Green", "Amber", "Blue"]);
        for (const [label, p] of [["Brightness", brightness], ["Bloom", bloom], ["Scanlines", scanlines]]) {
            p.value = imgui.sliderFloat(label, p.value, p.min, p.max);
        }
        imgui.separator();
        twelveHour = imgui.checkbox("12-hour clock", twelveHour);
        const replay = replayStart !== null;
        if (imgui.checkbox("1976 replay", replay) !== replay) toggleReplay();
        if (imgui.button(powered ? "Power off" : "Power on")) powered = !powered;
        imgui.sameLine();
        if (imgui.button("Reset")) {
            mgfx.params.reset();
            powered = true;
            colour = 0;
            twelveHour = false;
            replayStart = offline ? 0 : null;
        }
        imgui.sameLine();
        if (imgui.button("Close [Tab]")) panelOpen = false;
    }
    imgui.end();
});

function drawSwitch() {
    ctx.save();
    ctx.translate(1434, 417);
    ctx.rotate(-0.105);
    if (powered) {
        ctx.globalCompositeOperation = "screen";
        const light = ctx.createRadialGradient(0, 0, 1, 0, 0, 73);
        light.addColorStop(0, "rgba(255,101,24,0.65)");
        light.addColorStop(0.34, "rgba(255,42,5,0.26)");
        light.addColorStop(1, "rgba(255,35,0,0)");
        ctx.fillStyle = light;
        ctx.fillRect(-74, -74, 148, 148);
    } else {
        ctx.fillStyle = "rgba(32,9,2,0.42)";
        ctx.beginPath();
        ctx.roundRect(-25, -33, 50, 67, 4);
        ctx.fill();
    }
    ctx.restore();
}

function drawTube(now, dt, ms, scale) {
    const clock = reading(now);
    const tint = phosphors[colour];
    // As high voltage falls, the raster collapses to a line, then a dot.
    const width = 0.008 + 0.992*smooth(0.12, 0.46, power);
    const height = 0.009 + 0.991*smooth(0.42, 1, power);
    const flash = smooth(0, 0.27, power) * (1-smooth(0.42, 0.69, power));
    const gain = brightness.value * smooth(0.21, 0.90, power);
    const lines = scanlines.value * smooth(1.6, 3.8, 4*scale*height*devicePixelRatio);
    ctx.transform(1, -0.109, 0.092, 1, cx, cy);
    ctx.globalCompositeOperation = "screen";
    if (flash > 0) {
        // The beam contracts, but the halation in the faceplate stays soft.
        ctx.save();
        ctx.scale(1 + 11*width, 1);
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 46);
        const rgb = tint.map(c => Math.round(c*255)).join(",");
        glow.addColorStop(0, `rgba(${rgb},${0.60*flash})`);
        glow.addColorStop(0.36, `rgba(${rgb},${0.17*flash})`);
        glow.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = glow;
        ctx.fillRect(-46, -46, 92, 92);
        ctx.restore();
    }
    ctx.scale(width, height);
    for (const shader of [glass, numeral]) {
        shader.setUniform("tint", ...tint);
        shader.setUniform("gain", gain);
        shader.setUniform("halo", bloom.value);
        shader.setUniform("lines", lines);
        shader.setUniform("time", (ms % 64000)/1000);
    }
    glass.setUniform("flash", flash);
    glass.setUniform("pulse", 0.90 + 0.10*Math.cos(now%1000*Math.PI/500));
    ctx.fillRectWithShader(glass, -530, -390, 1060, 780);
    drawTime(clock.digits, dt);
    drawCaption(clock, tint, gain);
}

let last;
function draw(ms) {
    const dt = last === undefined ? 0 : Math.max(0, (ms-last)/1000);
    last = ms;
    power = clamp(power + dt*(powered ? 1.08 : -1.88), 0, 1);
    const {x, y, k} = view();
    ctx.fillStyle = "#090806";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    if (cabinet.complete && cabinet.width) ctx.drawImage(cabinet, 0, 0, W, H);
    drawSwitch();
    if (power > 0) drawTube(Date.now(), dt, ms, k);
    ctx.restore();
    requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
