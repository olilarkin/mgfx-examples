// Lantern - a light inside a carved shell, in a hall made of distance functions
//
// There are no meshes and no image files. The rotunda, its coffered dome and the brass
// lantern are signed distance fields, and the same functions do the lighting:
//
//   1. gobo      the shell's carving is a distance on the unit sphere, so for a light at
//                its center it is also the shadow. It is baked by direction every frame;
//                one lookup gives a shadow edge as soft as the distance asks for
//   2. dust      65,536 motes drift through the hall and light up inside the beams
//   3. scene     sphere tracing, with soft shadows, ambient occlusion, reflections in
//                brass and water, and beams sampled at equal angles from the light
//   4. resolve   jittered low resolution frames accumulate into a full resolution one
//   5. lens      bloom and tone mapping
//
//   drag        orbit                 scroll    zoom
//   click       a drop in the water, or on the lantern: the next carving
//   1 - 5       gyroid, stars, spirals, sunflower, planetarium
//   A           automatic changes on / off      Space   stop / start the lantern
//   Tab         show / hide the sliders
//
// mgfx run examples/webgpu_js_demo/lantern.js

const DUST = 1 << 16;
const GOBO = 1024;              // carving, by direction
const WALLS = 1024;             // distance from the light to the hall, by direction
const BLOOM_LEVELS = 6;
const TAN_HALF_FOV = 0.62;
const DROPS = 6;
const WATER = -2.34, POOL = 5;
const CARVINGS = ["gyroid", "stars", "spirals", "sunflower", "planetarium"];
const GAIN = [0.9, 0.9, 1.1, 1.15, 2.4];    // pinholes let little light out
const CARVING_SECONDS = 14, MORPH_SECONDS = 3.5;

const params = {
    turn:     mgfx.param("turn",     { default: 1,    min: 0,    max: 4 }),
    softness: mgfx.param("softness", { default: 0.016, min: 0.003, max: 0.15 }),  // size of the light
    haze:     mgfx.param("haze",     { default: 1,    min: 0,    max: 3 }),
    moon:     mgfx.param("moon",     { default: 1,    min: 0,    max: 3 }),
    dust:     mgfx.param("dust",     { default: 1,    min: 0,    max: 3 }),
    exposure: mgfx.param("exposure", { default: 1,    min: 0.3,  max: 3 }),
    quality:  mgfx.param("quality",  { default: 0.5,  min: 0.25, max: 1 }),       // traced resolution
};
mgfx.params.visible = false;

// ---------------------------------------------------------------- Shaders

const common = /* wgsl */`
struct Uniforms {
    camera: vec4f,      // xyz, aspect
    right: vec4f,       // xyz, tan(fov / 2)
    up: vec4f,          // xyz, time
    forward: vec4f,     // xyz, frame
    oldCamera: vec4f,   // last frame's
    oldRight: vec4f,
    oldUp: vec4f,
    oldForward: vec4f,
    size: vec4f,        // traced, final
    jitter: vec4f,      // xy in traced pixels, -, 1 = no history
    look: vec4f,        // softness, haze, moon, exposure
    carving: vec4f,     // from, to, mix, gain
    motion: vec4f,      // dt, dust, -, -
    shell: array<vec4f, 3>,     // rotation, by rows
    rings: array<vec4f, 3>,     // axis, radius
    drops: array<vec4f, ${DROPS}>,  // x, z, age, strength
}
@group(0) @binding(0) var<uniform> u: Uniforms;
const PI = 3.14159265;
const TAU = 6.2831853;
const WATER = ${WATER};
const POOL = ${POOL}.0;
const MOON_DIR = vec3f(0.2852, 0.9507, 0.1217);
const OCULUS = 1.6;
const LAMP = vec3f(1.0, 0.50, 0.17);
const MOON = vec3f(0.30, 0.52, 1.0);

fn octEncode(d: vec3f) -> vec2f {
    let n = d / (abs(d.x) + abs(d.y) + abs(d.z));
    let s = select(vec2f(-1.0), vec2f(1.0), n.xz >= vec2f(0.0));
    let e = select(n.xz, (1.0 - abs(n.zx)) * s, n.y < 0.0);
    return e * 0.5 + 0.5;
}
fn octDecode(uv: vec2f) -> vec3f {
    let e = uv * 2.0 - 1.0;
    let y = 1.0 - abs(e.x) - abs(e.y);
    let s = select(vec2f(-1.0), vec2f(1.0), e >= vec2f(0.0));
    let xz = select(e, (1.0 - abs(e.yx)) * s, y < 0.0);
    return normalize(vec3f(xz.x, y, xz.y));
}
fn hash3(p: vec3f) -> f32 {
    var q = fract(p * 0.1031);
    q += dot(q, q.zyx + 31.32);
    return fract((q.x + q.y) * q.z);
}

struct Screen { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Screen {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Screen(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
`;

// The lantern's carving: signed distance on the unit sphere, positive in the holes
const carving = /* wgsl */`
fn gyroid(n: vec3f) -> f32 {
    let q = n * 8.0 + vec3f(0.0, u.up.w * 0.12, 0.0);
    return abs(dot(sin(q), cos(q.yzx))) / 11.0 - 0.062;
}
// Great circles, folded by the mirrors of an icosahedron
fn stars(n: vec3f) -> f32 {
    const mirror = vec3f(-0.5, -0.809017, 0.309017);
    var p = abs(n);
    for (var i = 0; i < 3; i++) {
        p -= 2.0 * min(0.0, dot(p, mirror)) * mirror;
        p = vec3f(abs(p.xy), p.z);
    }
    let a = 0.55 + 0.25 * sin(u.up.w * 0.17);
    let m = normalize(vec3f(cos(a), sin(a), -0.32));
    let w = normalize(vec3f(-sin(a), cos(a) , -0.12));
    return min(abs(dot(p, m)), abs(dot(p, w))) - 0.046;
}
fn spirals(n: vec3f) -> f32 {
    let c = max(1e-3, length(n.xz));
    let around = atan2(n.z, n.x) / TAU;
    let along = atanh(clamp(n.y, -0.9999, 0.9999)) / TAU;   // Mercator: angles are kept
    let v = vec2f(around * 13.0 + along * 9.0, around * 8.0 - along * 15.0);
    let d = abs(fract(v) - 0.5) * TAU / vec2f(length(vec2f(13.0, 9.0)), length(vec2f(8.0, 15.0)));
    return max(c, 0.05) * (min(d.x, d.y) - 0.075);
}
// Holes at the points of a spherical Fibonacci lattice (nearest point after Keinert et al.)
fn fibonacci(n: vec3f, count: f32, pinholes: bool) -> f32 {
    const PHI = 1.61803399;
    let phi = atan2(n.z, n.x);
    let k = max(2.0, floor(log(count * PI * 2.236068 * max(1e-5, 1.0 - n.y * n.y)) / log(PHI * PHI)));
    let fk = pow(PHI, k) / 2.236068;
    let f = vec2f(round(fk), round(fk * PHI));
    let ka = 2.0 * f / count;
    let kb = TAU * (fract((f + 1.0) * PHI) - (PHI - 1.0));
    let q = vec2f(phi, n.y - 1.0 + 1.0 / count);
    let c = floor(vec2f(ka.y * q.x + kb.y * q.y, -ka.x * q.x - kb.x * q.y) / (ka.y * kb.x - ka.x * kb.y));
    var best = -1.0;
    for (var s = 0u; s < 4u; s++) {
        let i = clamp(dot(f, c + vec2f(f32(s & 1u), f32(s >> 1u))), 0.0, count - 1.0);
        let a = TAU * fract(i * PHI);
        let y = 1.0 - (2.0 * i + 1.0) / count;
        let d = length(n - vec3f(cos(a) * sqrt(1.0 - y * y), y, sin(a) * sqrt(1.0 - y * y)));
        var r = 0.088 + 0.034 * sin(i * 0.115 - u.up.w * 1.1);
        if (pinholes) { let h = fract(sin(i * 12.9898) * 43758.547); r = 0.007 + 0.030 * h * h * h * h; }
        best = max(best, r - d);
    }
    return best;
}
fn carve(n: vec3f, id: i32) -> f32 {
    switch id {
        case 1: { return stars(n); }
        case 2: { return spirals(n); }
        case 3: { return fibonacci(n, 180.0, false); }
        case 4: { return fibonacci(n, 620.0, true); }
        default: { return gyroid(n); }
    }
}
fn toShell(p: vec3f) -> vec3f {
    return vec3f(dot(u.shell[0].xyz, p), dot(u.shell[1].xyz, p), dot(u.shell[2].xyz, p));
}
fn holes(direction: vec3f) -> f32 {
    let n = toShell(direction);
    let to = carve(n, i32(u.carving.y));
    if (u.carving.z >= 1.0) { return to; }
    return mix(carve(n, i32(u.carving.x)), to, u.carving.z);
}
`;

const hall = /* wgsl */`
fn box(p: vec3f, b: vec3f) -> f32 {
    let q = abs(p) - b;
    return length(max(q, vec3f(0.0))) + min(0.0, max(q.x, max(q.y, q.z)));
}
fn hall(p: vec3f) -> f32 {
    let r = length(p.xz);
    let y = p.y;
    let a = atan2(p.z, p.x);

    // Floor, pool and its rim
    var d = min(max(y + 2.2, POOL - r), y + 2.95);
    d = min(d, length(max(abs(vec2f(r - POOL - 0.14, y + 2.17)) - vec2f(0.12, 0.07), vec2f(0.0))) - 0.03);

    // One sector stands for all sixteen
    const SECTOR = TAU / 16.0;
    let a1 = a - SECTOR * round(a / SECTOR);
    let c = vec3f(r * cos(a1) - 7.5, y, r * sin(a1));
    let cr = length(c.xz);
    if (cr > 1.3 || y > 2.2) {
        d = min(d, max(cr - 0.75, y - 2.05));
    } else {
        let flutes = 0.026 * abs(cos(atan2(c.z, c.x) * 8.0));
        d = min(d, max((cr - 0.40 + 0.013 * (y + 2.2) + flutes) * 0.85, abs(y) - 2.0 - 0.2));
        d = min(d, box(c - vec3f(0.0, -2.1, 0.0), vec3f(0.54, 0.11, 0.54)) - 0.01);
        d = min(d, length(vec2f(cr - 0.40, y + 1.90)) - 0.09);
        d = min(d, length(vec2f(cr - 0.38, y + 1.74)) - 0.05);
        d = min(d, length(vec2f(cr - 0.34, y - 1.50)) - 0.035);
        d = min(d, max((cr - 0.36 - 0.55 * max(0.0, y - 1.58)) * 0.85, abs(y - 1.7) - 0.14));
        d = min(d, box(c - vec3f(0.0, 1.92, 0.0), vec3f(0.53, 0.08, 0.53)) - 0.01);
    }

    // Arches from column to column, and the cornice above them
    let between = SECTOR * 0.5 - abs(a1);
    let arch = length(vec2f(between * 7.5, y - 2.0)) - 1.06;
    let face = abs(r - 7.5) - 0.36;
    d = min(d, max(max(face, abs(y - 2.81) - 0.81), -arch));
    d = min(d, max(length(vec2f(arch - 0.10, face)) - 0.055, 2.0 - y));
    d = min(d, length(vec2f(r - 7.14, y - 3.38)) - 0.07);
    d = min(d, length(max(abs(vec2f(r - 7.1, y - 3.58)) - vec2f(0.2, 0.05), vec2f(0.0))) - 0.02);

    // Outer wall with niches
    let niche = length(vec2f(between * 10.4, y - clamp(y, -1.3, 1.2))) - 0.85;
    d = min(d, min(11.1 - r, max(10.4 - r, -niche)));

    // Dome: two steps of coffers cut into it, then the oculus
    let q = p - vec3f(0.0, 3.6, 0.0);
    let l = length(q);
    let inside = 7.2 - l;
    var dome = inside;
    if (inside < 1.0 && y > 3.4) {
        let latitude = asin(clamp(q.y / l, -1.0, 1.0));
        const ROW = 0.215;
        let row = clamp(floor((latitude - 0.1) / ROW), 0.0, 4.0);
        let v = latitude - 0.1 - (row + 0.5) * ROW;
        const COLUMN = TAU / 32.0;
        let w = a - COLUMN * round(a / COLUMN);
        let e = max((abs(w) - COLUMN * 0.5) * r, (abs(v) - ROW * 0.5) * l) + 0.11;
        dome = min(inside + 0.42, min(max(inside + 0.21, -e - 0.13), max(inside, -e)));
    }
    return min(d, max(max(dome, 3.6 - y), OCULUS - r));
}
`;

const goboCode = common + carving + /* wgsl */`
@group(0) @binding(1) var result: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let n = octDecode((vec2f(id.xy) + 0.5) / ${GOBO}.0);
    var ring = 1.0;
    for (var i = 0; i < 3; i++) { ring = min(ring, abs(dot(n, u.rings[i].xyz)) - 0.05 / u.rings[i].w); }
    textureStore(result, id.xy, vec4f(holes(n), ring, 0.0, 1.0));
}
`;

const wallsCode = common + hall + /* wgsl */`
@group(0) @binding(1) var result: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let n = octDecode((vec2f(id.xy) + 0.5) / ${WALLS}.0);
    var t = 1.8;
    for (var i = 0; i < 160; i++) {
        let d = hall(n * t);
        if (d < 0.001 * t || t > 20.0) { break; }
        t += d * 0.9;
    }
    textureStore(result, id.xy, vec4f(t, 0.0, 0.0, 1.0));
}
`;

// How much of the lamp is seen from a distance: expects gobo, walls and smp
const beams = /* wgsl */`
fn lampThrough(direction: vec3f, dist: f32) -> f32 {
    let g = textureSampleLevel(gobo, smp, octEncode(direction), 0.0);
    let w = 0.004 + u.look.x * max(0.0, 1.0 - 1.0 / max(dist, 1.0));
    var light = smoothstep(-w, w, g.x);
    if (dist > 1.7) { light *= smoothstep(-w, w, g.y); }
    return light * u.carving.w;
}
fn wallShadow(direction: vec3f, dist: f32) -> f32 {
    return step(dist, textureSampleLevel(walls, smp, octEncode(direction), 0.0).x + 0.06);
}
fn moonAt(p: vec3f) -> f32 {
    let q = p + MOON_DIR * ((10.6 - p.y) / MOON_DIR.y);
    return smoothstep(OCULUS + 0.1, OCULUS - 0.15, length(q.xz)) * step(p.y, 10.6);
}
`;

const dustStep = common + hall + /* wgsl */`
@group(0) @binding(1) var<storage, read_write> motes: array<vec4f>;
fn random(i: u32, k: u32) -> f32 {
    var s = (i * 4u + k) * 747796405u + 2891336453u;
    s = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return f32((s >> 22u) ^ s) / 4294967296.0;
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let i = id.x;
    var m = motes[i];
    let time = u.up.w;
    if (m.w == 0.0) {       // a fresh buffer is all zeros
        let r = 1.8 + 5.0 * sqrt(random(i, 0u));
        let a = TAU * random(i, 1u);
        m = vec4f(r * cos(a), -2.1 + 6.5 * random(i, 2u), r * sin(a), 0.3 + random(i, 3u));
    }
    let q = m.xyz * 0.9;
    var v = 0.10 * vec3f(sin(q.y + time * 0.13) + cos(q.z * 1.7), 0.6 * sin(q.z + q.x * 1.3 + time * 0.1),
                         sin(q.x * 1.4 - time * 0.11) + cos(q.y * 1.2));
    let r = length(m.xyz);
    v += cross(vec3f(0.0, 1.0, 0.0), m.xyz) * 0.12 / (1.0 + r);     // the lantern stirs the air
    var p = m.xyz + v * u.motion.x;

    // The field says how far away the walls are, and its gradient which way is out
    let d = hall(p);
    if (d < 0.12) {
        const e = vec2f(0.01, -0.01);
        let n = normalize(e.xyy * hall(p + e.xyy) + e.yyx * hall(p + e.yyx)
                        + e.yxy * hall(p + e.yxy) + e.xxx * hall(p + e.xxx));
        p += n * (0.12 - d);
    }
    p = select(p, p * (1.9 / max(length(p), 0.01)), length(p) < 1.9);
    p.y = clamp(p.y, WATER + 0.05, 9.0);
    motes[i] = vec4f(p, m.w);
}
`;

const dustDraw = common + /* wgsl */`
@group(0) @binding(1) var<storage, read> motes: array<vec4f>;
@group(0) @binding(2) var gobo: texture_2d<f32>;
@group(0) @binding(3) var walls: texture_2d<f32>;
@group(0) @binding(4) var smp: sampler;
@group(0) @binding(5) var scene: texture_2d<f32>;
` + beams + /* wgsl */`
struct Mote { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) color: vec3f, @location(2) dist: f32 }
@vertex fn vsDust(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> Mote {
    let m = motes[i];
    let corner = vec2f(f32(k & 1u), f32(k >> 1u)) * 2.0 - 1.0;
    let v = m.xyz - u.camera.xyz;
    let z = dot(v, u.forward.xyz);
    var out: Mote;
    out.pos = vec4f(2.0, 2.0, 0.0, 1.0);
    if (z < 0.25) { return out; }
    let r = length(m.xyz);
    let lit = lampThrough(m.xyz / r, r) * wallShadow(m.xyz / r, r) / (r * r + 1.0);
    let pixel = 2.0 / u.size.w;                 // in clip space
    let wanted = 0.0045 * m.w / (z * u.right.w);
    let size = max(wanted, pixel * 0.9);
    let fade = min(1.0, (wanted * wanted) / (size * size)) * smoothstep(0.25, 1.0, z);
    out.color = (LAMP * lit * 22.0 + MOON * moonAt(m.xyz) * u.look.z * 0.35) * fade * u.motion.y;
    if (max(out.color.r, out.color.b) < 0.002) { return out; }
    let c = vec2f(dot(v, u.right.xyz) / u.camera.w, dot(v, u.up.xyz)) / (z * u.right.w);
    out.pos = vec4f(c + corner * size * vec2f(1.0 / u.camera.w, 1.0), 0.0, 1.0);
    out.at = corner;
    out.dist = length(v);
    return out;
}
@fragment fn fs(in: Mote) -> @location(0) vec4f {
    let there = textureLoad(scene, vec2u(in.pos.xy / u.size.zw * u.size.xy), 0).w;
    if (there < in.dist) { discard; }
    return vec4f(in.color * exp(-3.0 * dot(in.at, in.at)), 0.0);
}
`;

const sceneCode = common + carving + hall + /* wgsl */`
@group(0) @binding(1) var gobo: texture_2d<f32>;
@group(0) @binding(2) var walls: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
` + beams + /* wgsl */`
const FAR = 40.0;
const BULB = 0.15;

fn noise(p: vec3f) -> f32 {
    let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
    let a = mix(vec4f(hash3(i), hash3(i + vec3f(0,1,0)), hash3(i + vec3f(0,0,1)), hash3(i + vec3f(0,1,1))),
                vec4f(hash3(i + vec3f(1,0,0)), hash3(i + vec3f(1,1,0)), hash3(i + vec3f(1,0,1)), hash3(i + vec3f(1,1,1))), w.x);
    let b = mix(a.xz, a.yw, w.y);
    return mix(b.x, b.y, w.z);
}

// Shell and rings, near the origin
fn lantern(p: vec3f) -> f32 {
    let l = length(p);
    var d = 10.0;
    for (var i = 0; i < 3; i++) {
        let y = dot(p, u.rings[i].xyz);
        let x = sqrt(max(0.0, l * l - y * y)) - u.rings[i].w;
        d = min(d, length(max(abs(vec2f(x, y)) - vec2f(0.010, 0.038), vec2f(0.0))) - 0.006);
    }
    let shell = abs(l - 1.0) - 0.022;
    if (shell > 0.15) { return min(d, shell); }
    let cut = holes(p / max(l, 1e-4)) * l;
    let q = vec2f(shell, cut) + 0.006;
    return min(d, length(max(q, vec2f(0.0))) + min(0.0, max(q.x, q.y)) - 0.006);
}
fn hallNormal(p: vec3f, e: f32) -> vec3f {
    let k = vec2f(e, -e);
    return normalize(k.xyy * hall(p + k.xyy) + k.yyx * hall(p + k.yyx) + k.yxy * hall(p + k.yxy) + k.xxx * hall(p + k.xxx));
}
fn lanternNormal(p: vec3f) -> vec3f {
    const k = vec2f(0.002, -0.002);
    return normalize(k.xyy * lantern(p + k.xyy) + k.yyx * lantern(p + k.yyx) + k.yxy * lantern(p + k.yxy) + k.xxx * lantern(p + k.xxx));
}

fn traceHall(ro: vec3f, rd: vec3f, steps: i32) -> f32 {
    var t = 0.02;
    for (var i = 0; i < steps; i++) {
        let p = ro + rd * t;
        let d = hall(p);
        if (d < 0.0006 * t + 0.0004) { return t; }
        t += d * 0.92;
        if (p.y > 11.0) { return FAR; }         // out through the oculus
    }
    return t;
}
fn traceLantern(ro: vec3f, rd: vec3f, end: f32, steps: i32) -> f32 {
    let b = dot(ro, rd);
    let h = b * b - dot(ro, ro) + 1.72 * 1.72;
    if (h < 0.0) { return FAR; }
    var t = max(0.01, -b - sqrt(h));
    let stop = min(end, -b + sqrt(h));
    for (var i = 0; i < steps && t < stop; i++) {
        let d = lantern(ro + rd * t);
        if (d < 0.0005 * t + 0.0003) { return t; }
        t += d * 0.8;
    }
    return FAR;
}
fn traceBulb(ro: vec3f, rd: vec3f) -> f32 {
    let b = dot(ro, rd);
    let h = b * b - dot(ro, ro) + BULB * BULB;
    return select(FAR, -b - sqrt(max(h, 0.0)), h > 0.0 && b < 0.0);
}

fn occlusion(p: vec3f, n: vec3f) -> f32 {
    var sum = 0.0; var weight = 1.0; var h = 0.05;
    for (var i = 0; i < 5; i++) {
        sum += (h - min(h, hall(p + n * h))) / h * weight;
        weight *= 0.75; h *= 1.9;
    }
    return clamp(1.0 - sum * 0.36, 0.0, 1.0);
}
// The closest miss on the way to the lamp, against how wide the lamp looks from there
fn lampShadow(p: vec3f, direction: vec3f, dist: f32) -> f32 {
    var t = 0.03; var light = 1.0;
    let end = dist - 1.8;
    for (var i = 0; i < 36 && t < end; i++) {
        let d = hall(p + direction * t);
        light = min(light, 0.5 + 0.5 * d / (0.0015 + u.look.x * 1.2 * t));
        if (light < 0.02) { return 0.0; }
        t += clamp(d, 0.02, 1.5);
    }
    return light * light * (3.0 - 2.0 * light);
}
fn ggx(n: vec3f, v: vec3f, l: vec3f, rough: f32) -> f32 {
    let h = normalize(v + l);
    let a = rough * rough; let nh = max(0.0, dot(n, h));
    let q = nh * nh * (a * a - 1.0) + 1.0;
    let k = a * 0.5; let nv = max(0.05, dot(n, v)); let nl = max(0.0, dot(n, l));
    return a * a / (PI * q * q) * 0.25 / ((nv * (1.0 - k) + k) * (nl * (1.0 - k) + k)) * nl;
}

struct Stone { color: vec3f, rough: f32, metal: f32 }
fn stone(p: vec3f, n: vec3f, fine: bool) -> Stone {
    let r = length(p.xz);
    var s = Stone(vec3f(0.62, 0.55, 0.47), 0.5, 0.0);
    let cloud = noise(p * 1.3);
    if (n.y > 0.8 && p.y < -2.19 && r > POOL) {      // floor: slabs of two marbles, brass between
        let ring = (r - 5.3) / 0.85;
        let count = 32.0;
        let around = atan2(p.z, p.x) / TAU * count + 0.5 * (floor(ring) % 2.0);
        let dark = (floor(ring) + floor(around)) % 2.0;
        s.color = mix(vec3f(0.60, 0.54, 0.46), vec3f(0.07, 0.10, 0.10), abs(dark));
        let edge = min(abs(fract(ring + 0.5) - 0.5) * 0.85, abs(fract(around + 0.5) - 0.5) * TAU * r / count);
        s.rough = 0.22;
        if (edge < 0.018) { s.color = vec3f(0.85, 0.55, 0.22); s.metal = 1.0; s.rough = 0.3; }
    } else if (p.y < -2.4) {                        // bottom of the pool: mosaic
        let tile = p.xz * 7.0;
        let id = hash3(vec3f(floor(tile), 3.0));
        let f = abs(fract(tile) - 0.5);
        s.color = mix(vec3f(0.03, 0.20, 0.24), vec3f(0.10, 0.42, 0.42), id) * smoothstep(0.5, 0.43, max(f.x, f.y));
        if (id > 0.93) { s.color = vec3f(0.8, 0.5, 0.15); }
    } else if (r > 9.0) {
        s.color = vec3f(0.34, 0.17, 0.12);
    }
    if (s.metal == 0.0) {
        s.color *= 0.78 + 0.4 * cloud;
        if (fine) {
            let bend = noise(p * 2.1 + 7.0) + 0.5 * noise(p * 5.3);
            let vein = abs(sin((p.x + p.y * 1.4 + p.z * 0.7) * 1.1 + bend * 5.0));
            s.color *= mix(vec3f(0.74, 0.70, 0.68), vec3f(1.0), smoothstep(0.0, 0.16, vein));
            s.color *= 0.92 + 0.16 * noise(p * 30.0);
        }
    }
    return s;
}

const POWER = 30.0;
fn lampFalloff(d: f32) -> f32 { return POWER / (d * d + 6.0); }

fn shadeHall(p: vec3f, n: vec3f, rd: vec3f, fine: bool) -> vec3f {
    let s = stone(p, n, fine);
    let dist = length(p);
    let l = -p / dist;
    var lamp = 0.0;
    let nl = dot(n, l);
    if (nl > 0.0) {
        lamp = lampThrough(-l, dist);
        if (lamp > 0.001) {
            if (fine) { lamp *= lampShadow(p + n * 0.01, l, dist); } else { lamp *= wallShadow(-l, dist); }
        }
    }
    var ao = 0.7;
    if (fine) { ao = occlusion(p, n); }
    let f0 = mix(vec3f(0.04), s.color, s.metal);
    let diffuse = s.color * (1.0 - s.metal);
    let light = LAMP * lamp * lampFalloff(dist);
    var c = light * (diffuse * max(nl, 0.0) + f0 * ggx(n, -rd, l, s.rough) * 2.0);
    let moon = MOON * moonAt(p) * u.look.z * 7.0;
    c += moon * diffuse * max(0.0, dot(n, MOON_DIR));
    // Light that has already bounced: warm from all around, blue from where the moon lands
    let pool = vec3f(-3.8, -2.4, -1.6) - p;
    c += (diffuse + f0 * 0.5) * ao * (LAMP * 0.017 * (1.2 + 0.5 * dot(n, l))
        + MOON * u.look.z * (0.05 + 0.9 * max(0.0, 0.3 + 0.7 * dot(n, normalize(pool))) / (4.0 + dot(pool, pool))));
    return c;
}

fn sky(rd: vec3f) -> vec3f {
    let q = rd * 90.0; let id = floor(q);
    let star = step(0.985, hash3(id + 50.0)) * smoothstep(0.4, 0.0, length(fract(q) - 0.5));
    return vec3f(0.015, 0.035, 0.10) * u.look.z + star * 1.5;
}
// Haze lit by the lamp, integrated in closed form as if the shell were evenly open
fn glow(ro: vec3f, rd: vec3f, t: f32) -> vec3f {
    let b = -dot(ro, rd);
    let h = max(0.35, length(ro + rd * b));
    return LAMP * 0.04 * u.look.y * (atan((t - b) / h) + atan(b / h)) / h;
}

fn shadeLantern(p: vec3f, n: vec3f, rd: vec3f, fine: bool) -> vec3f {
    let l = length(p);
    let brass = vec3f(0.95, 0.60, 0.26);
    let out = p / l;
    let ring = l > 1.12;
    var rough = 0.30;
    var engraved = 1.0;
    if (ring) {                                     // graduations
        for (var i = 0; i < 3; i++) {
            if (abs(l - u.rings[i].w) < 0.03) {
                let axis = u.rings[i].xyz;
                let x = normalize(cross(axis, vec3f(0.31, 0.2, 0.93)));
                let a = atan2(dot(p, cross(axis, x)), dot(p, x)) / TAU;
                let y = dot(p, axis);
                let long = step(0.5, abs(fract(a * 24.0 + 0.5) - 0.5) * -24.0 + 1.0);
                let tick = smoothstep(0.30, 0.18, abs(fract(a * 120.0) - 0.5));
                engraved = 1.0 - 0.8 * tick * step(y, mix(-0.012, 0.02, long)) * step(-0.034, y);
            }
        }
    }
    var c = vec3f(0.0);
    var lamp = 1.0;
    if (ring) { lamp = lampThrough(out, 1.4); }
    let nl = max(0.0, dot(n, -out));
    c += LAMP * lamp * 9.0 / (l * l) * brass * (0.25 * nl + ggx(n, -rd, -out, rough));
    let r = reflect(rd, n);
    let fresnel = brass + (1.0 - brass) * pow(1.0 - max(0.0, dot(n, -rd)), 5.0);
    var seen = LAMP * (0.12 + 0.08 * r.y) * (0.5 + noise(r * 3.0)) + MOON * 0.05;
    if (fine && dot(r, out) > 0.0) {
        let t = traceHall(p + n * 0.01, r, 40);
        let q = p + r * t;
        if (t < FAR) {
            seen = shadeHall(q, hallNormal(q, 0.01), r, false);
            if (q.y < WATER) { seen *= vec3f(0.45, 0.7, 0.75); }
        } else { seen = sky(r); }
    } else if (dot(r, out) < 0.0 && l < 1.1) {
        seen = LAMP * 0.9;                          // the inside of the shell sees itself, lit
    }
    c += seen * fresnel * 1.15;
    return c * engraved;
}

fn bulb(p: vec3f, rd: vec3f) -> vec3f {
    return vec3f(1.0, 0.72, 0.42) * 34.0 * (0.4 + 0.6 * max(0.0, dot(normalize(p), -rd)));
}

// What a ray sees, without the haze or the water
fn look(ro: vec3f, rd: vec3f, hit: f32, lanternHit: f32, bulbHit: f32, fine: bool) -> vec3f {
    if (bulbHit < min(hit, lanternHit)) { return bulb(ro + rd * bulbHit, rd); }
    if (lanternHit < hit) {
        let p = ro + rd * lanternHit;
        return shadeLantern(p, lanternNormal(p), rd, fine);
    }
    if (hit >= FAR) { return sky(rd); }
    let p = ro + rd * hit;
    return shadeHall(p, hallNormal(p, 0.0008 * hit + 0.0006), rd, fine);
}

fn waterNormal(p: vec2f, dist: f32) -> vec3f {
    let time = u.up.w;
    var g = vec2f(0.0);
    var k = vec2f(1.9, 1.1); var a = 0.012;
    for (var i = 0; i < 5; i++) {
        g += k * a * cos(dot(k, p) + time * sqrt(length(k)) * 1.3);
        k = vec2f(k.x * 0.5 - k.y * 1.25, k.x * 1.25 + k.y * 0.5);
        a *= 0.55;
    }
    for (var i = 0; i < ${DROPS}; i++) {
        let drop = u.drops[i];
        let v = p - drop.xy; let r = length(v) + 1e-4;
        let x = r - drop.z * 1.1;
        let envelope = drop.w * exp(-x * x * 5.0) * exp(-drop.z * 0.55) / (1.0 + r);
        g += v / r * cos(x * 17.0) * envelope * 0.9;
    }
    return normalize(vec3f(-g.x, 1.0 + dist * 0.01, -g.y));
}

// Crests are lenses: they gather the lamp's light on the bottom of the pool
fn caustic(bottom: vec3f) -> f32 {
    let p = bottom.xz * (WATER / bottom.y);     // where that light came through the surface
    const E = 0.03;
    let n = waterNormal(p, 0.0);
    let bend = waterNormal(p + vec2f(E, 0.0), 0.0).x - n.x + waterNormal(p + vec2f(0.0, E), 0.0).z - n.z;
    return clamp(exp(bend / E * 0.32), 0.25, 4.0);
}

fn haze(ro: vec3f, rd: vec3f, t: f32, dither: f32) -> vec3f {
    let b = -dot(ro, rd);
    let h = max(0.02, length(ro + rd * b));
    let start = atan(-b / h); let end = atan((t - b) / h);
    const N = 22;
    var sum = 0.0;
    for (var i = 0; i < N; i++) {
        let angle = mix(start, end, (f32(i) + dither) / f32(N));
        let x = h * tan(angle);
        let p = ro + rd * (b + x);
        let d = length(p); let n = p / d;
        if (d < 1.0) { sum += 0.12; continue; }     // inside, everything is lit
        let density = 0.75 + 0.5 * sin(p.x * 1.1 + u.up.w * 0.2) * sin(p.y * 1.7 - u.up.w * 0.13) * sin(p.z * 1.3);
        sum += lampThrough(n, d) * wallShadow(n, d) * density;
    }
    var c = LAMP * sum / f32(N) * (end - start) / max(h, 0.3) * 0.30;

    // The moon's shaft is a cylinder: the haze in it is just the length of the chord
    let o = ro - vec3f(0.0, 10.6, 0.0);
    let q = o - MOON_DIR * dot(o, MOON_DIR); let w = rd - MOON_DIR * dot(rd, MOON_DIR);
    let ww = max(1e-5, dot(w, w)); let qw = dot(q, w);
    let radius = OCULUS * 0.97;
    let disc = qw * qw - ww * (dot(q, q) - radius * radius);
    if (disc > 0.0) {
        let t0 = max(0.0, (-qw - sqrt(disc)) / ww);
        let t1 = min(t, (-qw + sqrt(disc)) / ww);
        c += MOON * u.look.z * 0.030 * max(0.0, t1 - t0);
    }
    return c * u.look.y;
}

@fragment fn fs(in: Screen) -> @location(0) vec4f {
    let pixel = in.pos.xy + u.jitter.xy;
    let ndc = vec2f(pixel.x / u.size.x * 2.0 - 1.0, 1.0 - pixel.y / u.size.y * 2.0);
    let ro = u.camera.xyz;
    let rd = normalize(u.forward.xyz + (u.right.xyz * ndc.x * u.camera.w + u.up.xyz * ndc.y) * u.right.w);
    let dither = fract(52.9829189 * fract(dot(floor(in.pos.xy), vec2f(0.06711056, 0.00583715))) + u.forward.w * 0.61803399);

    let hit = traceHall(ro, rd, 110);
    let lanternHit = traceLantern(ro, rd, hit, 90);
    let bulbHit = traceBulb(ro, rd);
    var t = min(hit, min(lanternHit, bulbHit));

    var c: vec3f;
    let toWater = (WATER - ro.y) / rd.y;
    let surface = ro + rd * toWater;
    if (rd.y < 0.0 && toWater < t && length(surface.xz) < POOL + 0.05) {
        t = toWater;
        let n = waterNormal(surface.xz, t);
        // Below: bend the ray down to the mosaic
        let down = refract(rd, n, 0.75);
        let bottom = surface + down * ((-2.95 - WATER) / min(down.y, -0.1));
        let depth = length(bottom - surface);
        var below = vec3f(0.01, 0.03, 0.035);
        if (length(bottom.xz) < POOL) {
            below = shadeHall(bottom, vec3f(0.0, 1.0, 0.0), down, false) * caustic(bottom) * exp(-depth * vec3f(1.1, 0.45, 0.4));
        }
        // Above: a mirror
        var r = reflect(rd, n);
        r.y = abs(r.y);
        let up = surface + vec3f(0.0, 0.01, 0.0);
        let h = traceHall(up, r, 64);
        let lh = traceLantern(up, r, h, 56);
        let bh = traceBulb(up, r);
        let above = look(up, r, h, lh, bh, false) + glow(up, r, min(h, min(lh, bh)));
        let fresnel = 0.03 + 0.97 * pow(1.0 - max(0.0, dot(n, -rd)), 4.0);
        c = mix(below, min(above, vec3f(20.0)), fresnel);
    } else {
        c = look(ro, rd, hit, lanternHit, bulbHit, true);
        let p = ro + rd * hit;
        if (hit == t && p.y < -2.19 && length(p.xz) > POOL + 0.3) {     // polished floor
            let r = reflect(rd, vec3f(0.0, 1.0, 0.0));
            let up = p + vec3f(0.0, 0.01, 0.0);
            let h = traceHall(up, r, 48);
            c += look(up, r, h, FAR, FAR, false) * (0.04 + 0.7 * pow(1.0 - abs(rd.y), 5.0));
        }
    }
    c += haze(ro, rd, t, dither);
    return vec4f(min(c, vec3f(60.0)), t);
}
`;

const resolveCode = common + /* wgsl */`
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var history: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;

// Work on compressed values, so that a few very bright samples do not flicker
fn squash(c: vec3f) -> vec3f { return c / (1.0 + max(c.r, max(c.g, c.b))); }
fn expand(c: vec3f) -> vec3f { return c / max(0.01, 1.0 - max(c.r, max(c.g, c.b))); }

fn sharp(uv: vec2f) -> vec3f {      // Catmull-Rom in five taps
    let p = uv * u.size.zw;
    let c = floor(p - 0.5) + 0.5; let f = p - c;
    let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    let w3 = f * f * (-0.5 + 0.5 * f);
    let w = w1 + w2;
    let t0 = (c - 1.0) / u.size.zw; let t = (c + w2 / w) / u.size.zw; let t3 = (c + 2.0) / u.size.zw;
    var sum = vec4f(textureSampleLevel(history, smp, t, 0.0).rgb, 1.0) * w.x * w.y;
    sum += vec4f(textureSampleLevel(history, smp, vec2f(t.x, t0.y), 0.0).rgb, 1.0) * w.x * w0.y;
    sum += vec4f(textureSampleLevel(history, smp, vec2f(t0.x, t.y), 0.0).rgb, 1.0) * w0.x * w.y;
    sum += vec4f(textureSampleLevel(history, smp, vec2f(t3.x, t.y), 0.0).rgb, 1.0) * w3.x * w.y;
    sum += vec4f(textureSampleLevel(history, smp, vec2f(t.x, t3.y), 0.0).rgb, 1.0) * w.x * w3.y;
    return max(vec3f(0.0), sum.rgb / sum.w);
}

@fragment fn fs(in: Screen) -> @location(0) vec4f {
    let at = in.uv * u.size.xy;                     // where this pixel is among the traced ones
    let base = vec2i(floor(at - u.jitter.xy));
    var sum = vec4f(0.0); var near = 0.0;
    var mean = vec3f(0.0); var square = vec3f(0.0);
    var dist = 1e9;
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
        let i = clamp(base + vec2i(x, y), vec2i(0), vec2i(u.size.xy) - 1);
        let s = textureLoad(scene, i, 0);
        let c = squash(s.rgb);
        let d = vec2f(base + vec2i(x, y)) + 0.5 + u.jitter.xy - at;
        let w = exp(-dot(d, d) * 2.8);
        sum += vec4f(c, 1.0) * w; near = max(near, w);
        mean += c; square += c * c;
        dist = min(dist, s.w);
    } }
    let now = sum.rgb / sum.w;
    mean /= 9.0;
    let deviation = sqrt(max(vec3f(0.0), square / 9.0 - mean * mean));

    let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
    let rd = normalize(u.forward.xyz + (u.right.xyz * ndc.x * u.camera.w + u.up.xyz * ndc.y) * u.right.w);
    let v = u.camera.xyz + rd * dist - u.oldCamera.xyz;
    let z = max(0.01, dot(v, u.oldForward.xyz));
    let old = vec2f(dot(v, u.oldRight.xyz) / u.camera.w, dot(v, u.oldUp.xyz)) / (z * u.right.w);
    let uv = vec2f(old.x, -old.y) * 0.5 + 0.5;
    if (u.jitter.w > 0.5 || any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return vec4f(expand(now), 1.0); }

    // Trust the history less the faster the picture moves
    let moving = clamp(length((uv - in.uv) * u.size.zw) / 16.0, 0.0, 1.0);
    let reach = deviation * mix(1.35, 0.6, moving);
    let was = clamp(squash(sharp(uv)), mean - reach, mean + reach);
    return vec4f(expand(mix(was, now, 0.03 + 0.11 * near + 0.12 * moving)), 1.0);
}
`;

const downCode = common + /* wgsl */`
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn fs(in: Screen) -> @location(0) vec4f {
    let px = 1.0 / vec2f(textureDimensions(source));
    var c = textureSampleLevel(source, smp, in.uv, 0.0).rgb * 4.0;
    for (var i = 0; i < 4; i++) {
        let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0);
        c += textureSampleLevel(source, smp, in.uv + o * px, 0.0).rgb;
    }
    return vec4f(c / 8.0, 1.0);
}
`;
const upCode = common + /* wgsl */`
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@fragment fn fs(in: Screen) -> @location(0) vec4f {
    let px = 1.0 / vec2f(textureDimensions(source));
    var c = vec3f(0.0);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
        c += textureSampleLevel(source, smp, in.uv + vec2f(f32(x), f32(y)) * px, 0.0).rgb * f32((2 - abs(x)) * (2 - abs(y)));
    } }
    return vec4f(c / 16.0 * 0.85, 1.0);
}
`;
const finalCode = common + /* wgsl */`
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var bloom: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
fn film(x: vec3f) -> vec3f { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
@fragment fn fs(in: Screen) -> @location(0) vec4f {
    var c = textureSampleLevel(image, smp, in.uv, 0.0).rgb;
    c = mix(c, textureSampleLevel(bloom, smp, in.uv, 0.0).rgb * 0.3, 0.13);
    let v = (in.uv - 0.5) * vec2f(1.0, 0.85);
    c *= u.look.w * (1.0 - 0.9 * dot(v, v));
    c = film(c * mat3x3f(0.90, 0.06, 0.02,  0.07, 0.88, 0.07,  0.03, 0.06, 0.91));  // bright light goes pale
    c = pow(c, vec3f(1.0 / 2.2));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.45);
    return vec4f(c + (hash3(vec3f(in.pos.xy, u.forward.w % 64.0)) - 0.5) / 255.0, 1.0);
}
`;

// ---------------------------------------------------------------- State and input

const camera = { yaw: 0.6, pitch: 0.02, distance: 5.4, wanted: 5.4, idle: 1 };
const pointer = { down: false, x: 0, y: 0, moved: 0 };
const carved = { from: 3, to: 3, mix: 1, age: 0, auto: true };
const drops = Array.from({ length: DROPS }, () => [0, 0, 99, 0]);
let basis = null, turning = 1, turn = 0, spinning = true, nextDrop = 1.5, dropIndex = 0;

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = v => { const l = Math.hypot(v[0], v[1], v[2]); return v.map(x => x / l); };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function setCarving(id) {
    if (id === carved.to || carved.mix < 1) return;
    carved.from = carved.to; carved.to = id;
    carved.mix = 0; carved.age = 0;
}
function drip(x, z, strength) {
    drops[dropIndex] = [x, z, 0, strength];
    dropIndex = (dropIndex + 1) % DROPS;
}
function click(x, y) {
    const { position, forward, right, up } = basis;
    const nx = (x / canvas.width * 2 - 1) * TAN_HALF_FOV * canvas.width / canvas.height;
    const ny = (1 - y / canvas.height * 2) * TAN_HALF_FOV;
    const ray = normalize(forward.map((f, i) => f + right[i] * nx + up[i] * ny));
    const b = dot(position, ray);
    if (b < 0 && dot(position, position) - b * b < 1.1) return setCarving((carved.to + 1) % CARVINGS.length);
    const t = (WATER - position[1]) / ray[1];
    const hit = position.map((p, i) => p + ray[i] * t);
    if (t > 0 && Math.hypot(hit[0], hit[2]) < POOL) drip(hit[0], hit[2], 1);
}

canvas.addEventListener("mousedown", e => {
    pointer.down = true; pointer.moved = 0;
    pointer.x = e.clientX; pointer.y = e.clientY;
});
canvas.addEventListener("mouseup", e => {
    if (pointer.down && pointer.moved < 5 && basis) click(e.clientX, e.clientY);
    pointer.down = false;
});
canvas.addEventListener("blur", () => { pointer.down = false; });
canvas.addEventListener("mousemove", e => {
    if (!pointer.down) return;
    const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    camera.yaw -= dx * 0.005;
    camera.pitch += dy * 0.005;
    camera.idle = 0;
    pointer.x = e.clientX; pointer.y = e.clientY;
});
canvas.addEventListener("wheel", e => {
    camera.wanted = clamp(camera.wanted * (1 - e.deltaY * 0.06), 2.1, 6.6);
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key >= "1" && key <= String(CARVINGS.length)) { carved.auto = false; setCarving(Number(key) - 1); }
    else if (key === "a") { carved.auto = !carved.auto; carved.age = 0; }
    else if (key === " ") spinning = !spinning;
    else if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
});

function update(dt, time) {
    camera.idle += ((pointer.down ? 0 : 1) - camera.idle) * Math.min(1, dt * 0.6);
    camera.yaw += dt * 0.07 * camera.idle;
    camera.pitch = clamp(camera.pitch, -0.32, 0.75);
    camera.distance += (camera.wanted - camera.distance) * Math.min(1, dt * 6);
    // Look up a little, to have the dome in the picture; stay above the water
    const cp = Math.cos(camera.pitch), d = camera.distance;
    const position = [Math.sin(camera.yaw) * cp * d, Math.max(-1.95, Math.sin(camera.pitch) * d - 0.5), Math.cos(camera.yaw) * cp * d];
    const target = [0, 0.09 * d - 0.1, 0];
    const forward = normalize(target.map((x, i) => x - position[i]));
    const right = normalize(cross(forward, [0, 1, 0]));
    basis = { position, forward, right, up: cross(right, forward) };

    turning += ((spinning ? 1 : 0) - turning) * Math.min(1, dt * 2);
    turn += dt * params.turn.value * turning;

    carved.age += dt;
    carved.mix = Math.min(1, carved.mix + dt / MORPH_SECONDS);
    if (carved.auto && carved.age > CARVING_SECONDS) setCarving((carved.to + 1) % CARVINGS.length);

    for (const drop of drops) drop[2] += dt;
    if (time > nextDrop) {
        const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 3.2;
        drip(Math.cos(a) * r, Math.sin(a) * r, 0.45);
        nextDrop = time + 1.5 + Math.random() * 3;
    }
}

// Rows of a rotation: about the vertical, then tipped over slowly
function shellRows() {
    const a = turn * 0.16, b = 0.35 * Math.sin(turn * 0.11);
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return [ca, 0, sa, 0, sb * sa, cb, -sb * ca, 0, -cb * sa, sb, cb * ca, 0];
}
function ringAxes() {
    return [[1.28, 0.31, 0.0, 0.5], [1.42, -0.23, 2.1, 0.9], [1.56, 0.17, 4.0, 1.3]].flatMap(([radius, rate, phase, tilt]) => {
        const a = turn * rate + phase, t = tilt + 0.3 * Math.sin(turn * rate * 0.7 + phase);
        return [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a), radius];
    });
}
function halton(i, base) {
    let f = 1, r = 0;
    for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); }
    return r;
}

// ---------------------------------------------------------------- Main

async function main() {
    if (!navigator.gpu) throw new Error("Lantern needs WebGPU: use `mgfx run`, not `mgfx render`");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const HDR = "rgba16float";
    const buffer = (size, usage) => device.createBuffer({ size, usage });
    const texture = (w, h, usage) => device.createTexture({ size: [w, h], format: HDR, usage: GPUTextureUsage.TEXTURE_BINDING | usage });
    const compute = code => device.createComputePipeline({
        layout: "auto", compute: { module: device.createShaderModule({ code }), entryPoint: "main" },
    });
    const render = (code, targetFormat, blend, vertex = "vs", topology = "triangle-list") => {
        const module = device.createShaderModule({ code });
        const target = blend ? { format: targetFormat, blend } : { format: targetFormat };
        return device.createRenderPipeline({
            layout: "auto",
            vertex: { module, entryPoint: vertex },
            fragment: { module, entryPoint: "fs", targets: [target] },
            primitive: { topology },
        });
    };
    // Resources by binding number; an automatic layout has only the bindings a shader uses
    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });

    const data = new Float32Array((13 + 3 + 3 + DROPS) * 4);
    const uniforms = { buffer: buffer(data.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST) };
    const motes = { buffer: buffer(DUST * 16, GPUBufferUsage.STORAGE) };
    const gobo = texture(GOBO, GOBO, GPUTextureUsage.STORAGE_BINDING).createView();
    const walls = texture(WALLS, WALLS, GPUTextureUsage.STORAGE_BINDING).createView();
    const smp = device.createSampler({
        magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge",
    });

    const add = { operation: "add", srcFactor: "one", dstFactor: "one" };
    const adding = { color: add, alpha: add };
    const goboPipeline = compute(goboCode), wallsPipeline = compute(wallsCode), dustPipeline = compute(dustStep);
    const scenePipeline = render(sceneCode, HDR), resolvePipeline = render(resolveCode, HDR);
    const motePipeline = render(dustDraw, format, adding, "vsDust", "triangle-strip");
    const downPipeline = render(downCode, HDR), upPipeline = render(upCode, HDR, adding);
    const copyPipeline = downPipeline, finalPipeline = render(finalCode, format);

    const goboGroup = group(goboPipeline, { 0: uniforms, 1: gobo });
    const wallsGroup = group(wallsPipeline, { 1: walls });
    const dustGroup = group(dustPipeline, { 0: uniforms, 1: motes });
    const sceneGroup = group(scenePipeline, { 0: uniforms, 1: gobo, 2: walls, 3: smp });

    // Everything that depends on the window's size
    let targets = null;
    function resize(width, height) {
        const w = Math.max(64, Math.round(width * params.quality.value));
        const h = Math.max(64, Math.round(height * params.quality.value));
        if (targets && targets.w === w && targets.h === h && targets.width === width && targets.height === height) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const RT = GPUTextureUsage.RENDER_ATTACHMENT;
        const scene = texture(w, h, RT), history = [texture(width, height, RT), texture(width, height, RT)];
        const bloom = [];
        for (let i = 1; i <= BLOOM_LEVELS; i++) bloom.push(texture(Math.max(1, width >> i), Math.max(1, height >> i), RT));
        const sceneView = scene.createView(), views = history.map(t => t.createView()), levels = bloom.map(t => t.createView());
        targets = {
            w, h, width, height, fresh: true, textures: [scene, ...history, ...bloom], sceneView, views, levels,
            resolve: views.map(v => group(resolvePipeline, { 0: uniforms, 1: sceneView, 2: v, 3: smp })),
            motes: group(motePipeline, { 0: uniforms, 1: motes, 2: gobo, 3: walls, 4: smp, 5: sceneView }),
            first: views.map(v => group(copyPipeline, { 1: v, 2: smp })),
            down: levels.map(v => group(downPipeline, { 1: v, 2: smp })),
            up: levels.map(v => group(upPipeline, { 1: v, 2: smp })),
            final: views.map(v => group(finalPipeline, { 0: uniforms, 1: v, 2: levels[0], 3: smp })),
        };
    }

    function dispatch(encoder, pipeline, bindings, x, y) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.dispatchWorkgroups(x, y, 1);
        pass.end();
    }
    function draw(encoder, view, pipeline, bindings, loadOp = "clear", vertices = 3, instances = 1) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{
            view, loadOp, storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.draw(vertices, instances);
        pass.end();
    }

    let last, time = 0, frameCount = 0, old = null, gain = GAIN[0];

    function frame(ms) {
        const dt = last === undefined ? 1 / 60 : clamp((ms - last) / 1000, 0, 0.05);
        last = ms;
        time += dt;
        update(dt, time);

        const surface = context.getCurrentTexture();
        const width = surface.width || canvas.width, height = surface.height || canvas.height;
        resize(width, height);
        const ease = carved.mix * carved.mix * (3 - 2 * carved.mix);
        gain = GAIN[carved.from] + (GAIN[carved.to] - GAIN[carved.from]) * ease;

        const { position, forward, right, up } = basis, p = params;
        const aspect = width / height;
        const view = [...position, aspect, ...right, TAN_HALF_FOV, ...up, time, ...forward, frameCount];
        const k = frameCount % 32 + 1;
        data.set([
            ...view, ...(old || view),
            targets.w, targets.h, width, height,
            halton(k, 2) - 0.5, halton(k, 3) - 0.5, 0, targets.fresh ? 1 : 0,
            p.softness.value, p.haze.value, p.moon.value, p.exposure.value,
            carved.from, carved.to, ease, gain,
            dt, p.dust.value, 0, 0,
            ...shellRows(), ...ringAxes(), ...drops.flat(),
        ]);
        old = view;
        targets.fresh = false;
        device.queue.writeBuffer(uniforms.buffer, 0, data);

        const encoder = device.createCommandEncoder();
        if (frameCount === 0) dispatch(encoder, wallsPipeline, wallsGroup, WALLS / 8, WALLS / 8);
        dispatch(encoder, goboPipeline, goboGroup, GOBO / 8, GOBO / 8);
        dispatch(encoder, dustPipeline, dustGroup, DUST / 64, 1);

        const now = frameCount % 2, { levels } = targets;
        draw(encoder, targets.sceneView, scenePipeline, sceneGroup);
        draw(encoder, targets.views[now], resolvePipeline, targets.resolve[1 - now]);
        draw(encoder, levels[0], copyPipeline, targets.first[now]);
        for (let i = 1; i < BLOOM_LEVELS; i++) draw(encoder, levels[i], downPipeline, targets.down[i - 1]);
        for (let i = BLOOM_LEVELS - 1; i > 0; i--) draw(encoder, levels[i - 1], upPipeline, targets.up[i], "load");
        draw(encoder, surface.createView(), finalPipeline, targets.final[now]);
        // The motes are too fine for the history to follow, so they go straight to the screen
        draw(encoder, surface.createView(), motePipeline, targets.motes, "load", 4, DUST);
        device.queue.submit([encoder.finish()]);

        frameCount++;
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Lantern";
main().catch(e => console.error(e.message));
