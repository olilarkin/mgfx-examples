// Op Art — optical patterns in the spirit of Bridget Riley and Victor Vasarely,
// computed entirely in SkSL runtime shaders (one full-screen fragment shader
// per movement — no canvas draw calls in the pattern itself).
//
// Five movements, switchable live:
//   1  PULSE         rings flowing outward from a point you steer
//   2  RAYS          a rotating sunburst over a counter-rotating core
//   3  INTERFERENCE  two line grids beating against each other (moiré)
//   4  CURTAIN       stripes rippling under a travelling wave
//   5  TUNNEL        a log-polar checkerboard zooming endlessly into itself
//
// Keys:   1-5 movements   C colour/mono   A auto-cycle   SPACE pause   H hud
// Mouse:  steers the centre of PULSE, RAYS, INTERFERENCE and TUNNEL; shifts
//         CURTAIN's phase; clicking the HUD's scene/palette labels works
//         without keyboard focus.

const TAU = Math.PI * 2;
const START_SCENE = 0;

// ---------------------------------------------------------------- shaders ---

const SRC_PULSE = `
uniform float2 iResolution;
uniform float iTime;
uniform float2 uCenter;
uniform float3 uInk;
uniform float3 uPaper;

vec4 main(vec2 fragCoord) {
    float r = length(fragCoord - uCenter);
    float spacing = clamp(min(iResolution.x, iResolution.y) / 34.0, 14.0, 30.0);
    // The flow wraps at two ring widths so the alternating colours stay
    // seamless: after two rings the pattern lands on itself.
    float flow = mod(iTime * spacing * 0.8, spacing * 2.0);
    float u = (r - flow) / spacing;
    float band = floor(u);
    float f = fract(u);
    // No derivative functions in this SkSL build, so the AA width is
    // analytic: |grad r| = 1 pixel per pixel, so u moves 1/spacing per pixel.
    float w = min(1.5 / spacing, 0.25);
    // Neighbouring bands both reach an even mix at their shared edge.
    float m = smoothstep(-0.5 * w, 0.5 * w, min(f, 1.0 - f));
    vec3 c0 = mix(uInk, uPaper, mod(band, 2.0));
    vec3 c1 = mix(uInk, uPaper, mod(band + 1.0, 2.0));
    vec3 col = mix(c1, c0, m);
    // A dark pupil keeps the eye anchored at the centre.
    float pupil = spacing * (0.45 + 0.12 * sin(iTime * 2.5));
    col = mix(col, uInk, 1.0 - smoothstep(pupil * 0.8, pupil, r));
    return vec4(col, 1.0);
}
`;

const SRC_RAYS = `
uniform float2 iResolution;
uniform float iTime;
uniform float2 uCenter;
uniform float3 uInk;
uniform float3 uPaper;

const float TAU = 6.2831853;

vec4 main(vec2 fragCoord) {
    vec2 p = fragCoord - uCenter;
    float rad = length(p);
    float ang = atan(p.y, p.x);
    float rot = iTime * 0.22;

    // Outer sunburst: 48 wedges, paper on even indices. Each wedge is a
    // touch narrower or wider than its slot, with a phase that travels
    // around the circle (3 full cycles over all 48 wedges, so the seam
    // at atan's discontinuity is seamless).
    float u = (ang + rot) / TAU * 48.0;
    float wi = floor(u);
    float wf = fract(u);
    float wid = 0.72 + 0.28 * sin(iTime * 1.1 + wi * 0.3926991);
    // Analytic AA: |grad ang| = 1/r, so u moves 48/(TAU*r) per pixel.
    float aa = min(1.5 * 48.0 / (TAU * max(rad, 4.0)), 0.5);
    float isPaper = 1.0 - mod(wi, 2.0);
    float inW = 1.0 - smoothstep(wid - aa, wid + aa, wf);
    vec3 col = mix(uInk, uPaper, isPaper * inW);

    // Counter-rotating core: paper disc with 24 ink wedges and a paper pupil.
    float rCore = 0.16 * min(iResolution.x, iResolution.y);
    float u2 = (ang - rot * 2.4) / TAU * 24.0;
    float ci = floor(u2);
    float cf = fract(u2);
    float w2 = min(1.5 * 24.0 / (TAU * max(rad, 4.0)), 0.5);
    float m2 = smoothstep(-0.5 * w2, 0.5 * w2, min(cf, 1.0 - cf));
    vec3 k0 = mix(uPaper, uInk, mod(ci, 2.0));
    vec3 k1 = mix(uPaper, uInk, mod(ci + 1.0, 2.0));
    vec3 colCore = mix(k1, k0, m2);
    float pup = rCore * 0.16;
    colCore = mix(colCore, uPaper, 1.0 - smoothstep(pup * 0.8, pup, rad));

    float coreM = 1.0 - smoothstep(rCore - 1.0, rCore + 1.0, rad);
    col = mix(col, colCore, coreM);
    return vec4(col, 1.0);
}
`;

const SRC_MOIRE = `
uniform float2 iResolution;
uniform float iTime;
uniform float2 uCenter;
uniform float3 uInk;
uniform float3 uPaper;
uniform float uGrid2Alpha;

vec4 main(vec2 fragCoord) {
    vec2 p = fragCoord - uCenter;
    float s = clamp(min(iResolution.x, iResolution.y) / 55.0, 10.0, 16.0);

    // Two grids, a hair apart in angle and spacing, drifting against each
    // other: their beat is the interference fringes.
    float a1 = iTime * 0.03;
    float wob = 0.05 + 0.035 * sin(iTime * 0.33);
    float drift = iTime * 14.0;

    float v1 = dot(p, float2(cos(a1), sin(a1))) / s + drift / s;
    float v2 = dot(p, float2(cos(a1 + wob), sin(a1 + wob))) / (s * 1.04)
             - drift / (s * 1.04);

    float duty = 0.45;
    // Analytic AA: |grad v| = 1/spacing per pixel.
    float aa = 1.5 / s;
    float d1 = abs(fract(v1) - 0.5);
    float d2 = abs(fract(v2) - 0.5);
    float m1 = smoothstep(0.5 - duty * 0.5 - aa, 0.5 - duty * 0.5 + aa, d1);
    float m2 = smoothstep(0.5 - duty * 0.5 - aa, 0.5 - duty * 0.5 + aa, d2);

    vec3 col = uInk;
    col = mix(col, uPaper, m1);
    col = mix(col, uPaper, m2 * uGrid2Alpha);
    return vec4(col, 1.0);
}
`;

const SRC_RILEY = `
uniform float2 iResolution;
uniform float iTime;
uniform float3 uInk;
uniform float3 uPaper;
uniform float uPhase;

const float TAU = 6.2831853;
const float PI = 3.14159265;

vec4 main(vec2 fragCoord) {
    float bands = 24.0;
    float bandH = iResolution.y / bands;
    float v = fragCoord.y / bandH;              // continuous band coordinate
    // The wavelength breathes; the mouse slides the whole wave sideways.
    float k = TAU / (iResolution.x / (2.4 + 1.1 * sin(iTime * 0.23)));
    float env = 0.15 + 0.85 * sin(PI * clamp(v / bands, 0.0, 1.0));
    float amp = env * (0.7 + 0.5 * sin(iTime * 0.6 + v * 0.21));
    float v2 = v + amp * sin(k * fragCoord.x + iTime * 1.3 + v * 0.62 + uPhase);
    float b = floor(v2);
    float f = fract(v2);
    // Analytic AA: v moves about 1/bandH per pixel (a little more on the
    // wave's steep flanks).
    float w = min(2.5 / bandH, 0.25);
    float m = smoothstep(-0.5 * w, 0.5 * w, min(f, 1.0 - f));
    vec3 c0 = mix(uInk, uPaper, mod(b, 2.0));
    vec3 c1 = mix(uInk, uPaper, mod(b + 1.0, 2.0));
    return vec4(mix(c1, c0, m), 1.0);
}
`;

const SRC_TUNNEL = `
uniform float2 iResolution;
uniform float iTime;
uniform float2 uCenter;
uniform float3 uInk;
uniform float3 uPaper;

const float TAU = 6.2831853;

vec4 main(vec2 fragCoord) {
    vec2 p = fragCoord - uCenter;
    float spin = iTime * 0.1;
    float cs = cos(spin), sn = sin(spin);
    vec2 pr = float2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
    float r = max(length(pr), 0.75);
    float ang = atan(pr.y, pr.x);

    // A checkerboard in log-polar coordinates. Ring radii grow geometrically,
    // so the board is self-similar under a zoom by q — sliding the ring
    // boundaries by two rings per loop makes the zoom seamless and endless.
    float q = 1.32;
    float lnq = log(q);
    float r0 = 3.0;
    float frac = mod(iTime * 0.4, 2.0);

    float u = log(r / r0) / lnq - frac;         // ring coordinate
    float v = (ang / TAU + 1.0) * 20.0;         // sector coordinate

    float parity = mod(floor(u) + floor(v), 2.0);
    vec3 col = mix(uInk, uPaper, parity);
    // Fade out the singularity sparkle at the exact centre.
    col = mix(uInk, col, smoothstep(0.5, 2.5, r));
    return vec4(col, 1.0);
}
`;

const SCENES = [
    { name: 'PULSE', src: SRC_PULSE, center: true },
    { name: 'RAYS', src: SRC_RAYS, center: true },
    { name: 'INTERFERENCE', src: SRC_MOIRE, center: true, grid2: true },
    { name: 'CURTAIN', src: SRC_RILEY, phase: true },
    { name: 'TUNNEL', src: SRC_TUNNEL, center: true },
];

// ------------------------------------------------------------------ state ---

let scene = START_SCENE;
let colorMode = 0;          // 0 = black & white, 1 = rotating duotone
let showHud = true;
let autoCycle = false;
let autoClock = 0;
let paused = false;
let time = 0;
let lastTs = null;
let mouseX = 0, mouseY = 0, mouseIn = false;
let shaders = [];
let compileError = null;

// ---------------------------------------------------------------- palette ---

function hslToRgb(h, s, l) {
    // h in degrees, s/l in 0..1 -> [r, g, b] in 0..1 (mirrors the C++ parser)
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = (((h % 360) + 360) % 360) / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (hp < 1) { r = c; g = x; }
    else if (hp < 2) { r = x; g = c; }
    else if (hp < 3) { g = c; b = x; }
    else if (hp < 4) { g = x; b = c; }
    else if (hp < 5) { r = x; b = c; }
    else { r = c; b = x; }
    return [r + m, g + m, b + m];
}

function palette() {
    if (colorMode === 0) return { ink: [0, 0, 0], paper: [1, 1, 1] };
    const h = (time * 9) % 360;
    return {
        ink: hslToRgb(h, 0.70, 0.10),
        paper: hslToRgb((h + 190) % 360, 0.85, 0.66),
    };
}

function center() {
    const w = canvas.width, h = canvas.height;
    return mouseIn ? { x: mouseX, y: mouseY } : { x: w * 0.5, y: h * 0.5 };
}

// --------------------------------------------------------------- compile ----

function compileShaders() {
    console.log('Compiling SkSL shaders...');
    shaders = SCENES.map((meta) => {
        try {
            const sh = new RuntimeShader(meta.src);
            if (!sh.isValid) {
                compileError = meta.name + ': shader reported invalid';
                console.error(compileError);
            }
            return sh;
        } catch (e) {
            compileError = meta.name + ': ' + e.message;
            console.error('Shader compile failed:', compileError);
            return null;
        }
    });
    const ok = shaders.filter(Boolean).length;
    console.log('Shaders compiled: ' + ok + '/' + SCENES.length);
}

// ----------------------------------------------------------------- render ---

function drawScene(t) {
    const w = canvas.width, h = canvas.height;
    const meta = SCENES[scene];
    const shader = shaders[scene];

    if (!shader || !shader.isValid) {
        ctx.fillStyle = '#101014';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ff6b6b';
        ctx.font = 'bold 15px monospace';
        ctx.fillText('Shader compile error (' + meta.name + ')', 20, 40);
        ctx.fillStyle = '#cccccc';
        ctx.font = '12px monospace';
        ctx.fillText(String(compileError || 'unknown').slice(0, 90), 20, 62);
        return;
    }

    const pal = palette();
    const c = center();
    shader.setUniform('iResolution', w, h);
    shader.setUniform('iTime', t);
    shader.setUniform('uInk', pal.ink[0], pal.ink[1], pal.ink[2]);
    shader.setUniform('uPaper', pal.paper[0], pal.paper[1], pal.paper[2]);
    if (meta.center) shader.setUniform('uCenter', c.x, c.y);
    if (meta.grid2) shader.setUniform('uGrid2Alpha', colorMode ? 0.5 : 1.0);
    if (meta.phase) shader.setUniform('uPhase', mouseIn ? (mouseX / w) * TAU : 0);
    shader.drawFullscreen();
}

// ------------------------------------------------------------------- hud ----

// Clickable HUD regions, recomputed by drawHud() every frame. Mouse events
// reach the script even when the window lacks keyboard focus, so the labels
// double as buttons for the key bindings.
let hudSceneRect = null;
let hudModeRect = null;

function inRect(r, x, y) {
    return r !== null && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function drawHud() {
    const w = canvas.width, h = canvas.height;
    const sceneName = SCENES[scene].name;
    const modeName = colorMode ? 'colour' : 'mono';
    const flags = (autoCycle ? '  auto' : '') + (paused ? '  paused' : '');
    const adv14 = 8.4;                 // monospace advance at 14px bold
    const title = 'OP ART  ·  ';
    const xTitle = 22;
    const xScene = xTitle + title.length * adv14;
    const xMode = xScene + (sceneName.length + 3) * adv14;

    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = '#000000';
    ctx.fillRect(10, h - 70, Math.min(480, w - 20), 60);
    ctx.globalAlpha = 1;

    ctx.font = 'bold 14px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, xTitle, h - 50);

    const hoverScene = inRect({ x: xScene - 4, y: h - 66, w: sceneName.length * adv14 + 8, h: 24 }, mouseX, mouseY);
    const hoverMode = inRect({ x: xMode - 4, y: h - 66, w: modeName.length * adv14 + 8, h: 24 }, mouseX, mouseY);

    ctx.fillStyle = hoverScene ? '#8ee6ff' : '#ffffff';
    ctx.fillText(sceneName, xScene, h - 50);
    if (hoverScene) ctx.fillRect(xScene, h - 46, sceneName.length * adv14, 2);

    ctx.fillStyle = '#888888';
    ctx.fillText('   ', xMode - 3 * adv14, h - 50);
    ctx.fillStyle = hoverMode ? '#8ee6ff' : '#cccccc';
    ctx.fillText(modeName, xMode, h - 50);
    if (hoverMode) ctx.fillRect(xMode, h - 46, modeName.length * adv14, 2);

    ctx.fillStyle = '#666666';
    ctx.fillText(flags, xMode + (modeName.length + 2) * adv14, h - 50);

    hudSceneRect = { x: xScene - 4, y: h - 66, w: sceneName.length * adv14 + 8, h: 24 };
    hudModeRect = { x: xMode - 4, y: h - 66, w: modeName.length * adv14 + 8, h: 24 };

    ctx.font = '11px monospace';
    ctx.fillStyle = '#aaaaaa';
    ctx.fillText('sksl · click the labels · 1-5 movements · C colour · A auto · SPACE pause · H hide', 22, h - 30);
    ctx.fillText('mouse steers the centre · cmd/ctrl+R reloads the script', 22, h - 14);
    ctx.restore();
}

// ------------------------------------------------------------------ frame ---

function frame(ts) {
    if (lastTs === null) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1;   // clamp after a stall so nothing jumps

    if (!paused) {
        time += dt;
        if (autoCycle) {
            autoClock += dt;
            if (autoClock > 9) {
                autoClock = 0;
                scene = (scene + 1) % SCENES.length;
            }
        }
    }

    drawScene(time);
    if (showHud) drawHud();
    else { hudSceneRect = null; hudModeRect = null; }

    requestAnimationFrame(frame);
}

// ----------------------------------------------------------------- events ---

canvas.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    mouseIn = true;
});

canvas.addEventListener('mousedown', (e) => {
    if (inRect(hudSceneRect, e.clientX, e.clientY)) {
        scene = (scene + 1) % SCENES.length;
        autoClock = 0;
    } else if (inRect(hudModeRect, e.clientX, e.clientY)) {
        colorMode ^= 1;
    }
});

canvas.addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase();
    if (k >= '1' && k <= '5') {
        scene = k.charCodeAt(0) - '1'.charCodeAt(0);
        autoClock = 0;
    } else if (k === 'c') {
        colorMode ^= 1;
    } else if (k === 'a') {
        autoCycle = !autoCycle;
        autoClock = 0;
    } else if (k === ' ') {
        paused = !paused;
    } else if (k === 'h') {
        showHud = !showHud;
    }
    // State log: shows exactly which key arrived (JSON quotes expose hidden
    // characters) and the state it produced.
    console.log('key:', JSON.stringify(e.key), '->', SCENES[scene].name,
                '| color', colorMode, '| auto', autoCycle, '| paused', paused);
});

// ------------------------------------------------------------------ start ---

console.log('Op Art demo (SkSL) — 1-5 switch movements, C colour, A auto-cycle, SPACE pause, H hud.');
compileShaders();
requestAnimationFrame(frame);