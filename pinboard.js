// Pinboard - a kinetic sculpture in daylight
//
// 25,600 porcelain pins on springs rise and fall to make waves, a city, hidden
// spheres and a clock that tells the real time. Balls roll over whatever they do.
// Every frame, on the GPU:
//
//   1. pins      a spring per pin chases the height its program asks for
//   2. balls     rigid spheres collide with the pins and with each other
//   3. scene     instanced pins with 4x MSAA. Shadows and the chrome balls'
//                reflections are rays walked through the grid, cell by cell
//   4. lens      tilt-shift blur and tone mapping
//
//   move      press the pins down     click    send out a shock wave
//   drag      orbit                   scroll   zoom
//   1 - 5     swell, ripples, clock, city, spheres
//   A         automatic changes on / off
//   B         drop the balls again    Tab      show / hide the sliders
//
// mgfx run examples/webgpu_js_demo/pinboard.js

const G = 160;                  // pins per side, one unit apart
const BALLS = 28;
const SHOCKS = 4;
const STEPS_PER_SECOND = 60;
const TAN_HALF_FOV = 0.2;       // a long lens, for the look of a model
const SPHERE_U = 48, SPHERE_V = 24;
const PROGRAMS = ["swell", "ripples", "clock", "city", "spheres"];
const PROGRAM_SECONDS = 13;

const params = {
    height:    mgfx.param("height",    { default: 1,   min: 0.2, max: 1.6 }),
    tempo:     mgfx.param("tempo",     { default: 1,   min: 0,   max: 3 }),
    stiffness: mgfx.param("stiffness", { default: 90,  min: 15,  max: 250 }),
    damping:   mgfx.param("damping",   { default: 9,   min: 2,   max: 25 }),
    sun:       mgfx.param("sun",       { default: 0.56, min: 0.25, max: 1.3 }),     // elevation
    softness:  mgfx.param("softness",  { default: 0.05, min: 0,  max: 0.15 }),      // of shadows
    tilt:      mgfx.param("tilt",      { default: 1,   min: 0,   max: 3 }),         // lens blur
};
mgfx.params.visible = false;

// ---------------------------------------------------------------- Shaders

const common = /* wgsl */`
struct Uniforms {
    camera: vec4f,      // xyz, aspect
    right: vec4f,       // xyz, tan(fov / 2)
    up: vec4f,          // xyz, program time
    forward: vec4f,     // xyz, tilt-shift
    sun: vec4f,         // xyz, softness
    program: vec4f,     // from, to, seconds since the change, height
    spring: vec4f,      // stiffness, damping, dt, reset the balls
    pointer: vec4f,     // x, z, strength, -
    shocks: array<vec4f, ${SHOCKS}>,    // x, z, age, -
}
struct Ball { pos: vec3f, radius: f32, vel: vec3f, chrome: f32 }
@group(0) @binding(0) var<uniform> u: Uniforms;
const G = ${G};
const HALF = ${G / 2}.0;
const BALLS = ${BALLS};
const BASE = -8.0;
const ALL_BALLS = ${2 ** BALLS - 1}u;
struct Pin { height: f32, velocity: f32, tint: f32, balls: u32 }     // balls: a bit for each one close by

fn hash(p: vec2f) -> f32 {
    var q = fract(vec3f(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
`;

const pinCode = common + /* wgsl */`
@group(0) @binding(1) var<storage, read_write> pins: array<Pin>;
@group(0) @binding(2) var<storage, read> balls: array<Ball>;
@group(0) @binding(3) var<storage, read> digits: array<f32>;
@group(0) @binding(4) var heights: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var<storage, read_write> highest: atomic<u32>;

// The share of the sky seen from a pin's top, past the pins further away
fn openness(cell: vec2i, y: f32) -> f32 {
    const around = array<vec2i, 8>(vec2i(1, 0), vec2i(1, 1), vec2i(0, 1), vec2i(-1, 1),
                                   vec2i(-1, 0), vec2i(-1, -1), vec2i(0, -1), vec2i(1, -1));
    var hidden = 0.0;
    for (var i = 0; i < 8; i++) {
        var slope = 0.0;
        for (var j = 1; j < 4; j++) {
            let step = around[i] * (1 << u32(j));
            let q = cell + step;
            if (any(q < vec2i(0)) || any(q >= vec2i(G))) { continue; }
            slope = max(slope, (pins[q.y * G + q.x].height - y) / length(vec2f(step)));
        }
        hidden += slope / sqrt(1.0 + slope * slope);
    }
    return 1.0 - hidden / 8.0 * 0.85;
}

// The balls that can shade a pin or be seen by it. The rest are skipped per pixel
fn ballsClose(p: vec2f, height: f32) -> u32 {
    var mask = 0u;
    for (var i = 0; i < BALLS; i++) {
        let b = balls[i];
        let toward = u.sun.xz / u.sun.y;
        let a = b.pos.xz - toward * max(b.pos.y - height, 0.0);     // where the shadow meets the top
        let e = b.pos.xz - toward * max(b.pos.y - BASE, 0.0);       // and the foot
        let k = clamp(dot(p - a, e - a) / max(dot(e - a, e - a), 1e-4), 0.0, 1.0);
        let reach = (b.radius + abs(b.pos.y - BASE) * u.sun.w * 2.0) / u.sun.y + 3.0;
        let near = length(vec3f(p.x, min(height, b.pos.y), p.y) - b.pos) < b.radius * 5.0;
        if (near || length(p - mix(a, e, k)) < reach) { mask |= 1u << u32(i); }
    }
    return mask;
}

// Height and tint
fn program(id: i32, p: vec2f, cell: vec2i, t: f32) -> vec2f {
    switch id {
        case 1: {
            let a = length(p - vec2f(34.0 * cos(t * 0.31), 30.0 * sin(t * 0.4)));
            let b = length(p + vec2f(38.0 * cos(t * 0.27), 26.0 * sin(t * 0.35)));
            let w = sin(a * 0.3 - t * 3.0) / (1.0 + a * 0.018) + sin(b * 0.3 - t * 3.0) / (1.0 + b * 0.018);
            return vec2f(6.0 + 4.0 * w, smoothstep(1.1, 1.35, w));
        }
        case 2: {
            let on = digits[cell.y * G + cell.x];
            let breath = sin(p.x * 0.09 + t * 1.2) * sin(p.y * 0.11 - t) * 0.9;
            return vec2f(2.0 + breath + on * 8.5, on);
        }
        case 3: {
            // Blocks split into smaller lots, rebuilt one at a time
            let road = min(abs(fract(p.x / 32.0) - 0.5), abs(fract(p.y / 32.0) - 0.5)) * 32.0;
            var size = 16.0;
            var lot = floor(p / size);
            for (var i = 0; i < 2; i++) {
                if (hash(lot + f32(i) * 17.0) > 0.35) { size *= 0.5; lot = floor(p / size) + size * 31.0; }
            }
            let clock = t * 0.14 + hash(lot + 5.0);
            let year = floor(clock);
            let r = hash(lot + year * 7.0);
            let inset = min(fract(p / size), 1.0 - fract(p / size)) * size;
            let step = select(0.0, 1.0, min(inset.x, inset.y) > 1.5 && r > 0.45);
            let center = 1.0 - 0.6 * smoothstep(20.0, 95.0, length(p));
            let h = (2.0 + 15.0 * r * r + step * 2.5) * center;
            return select(vec2f(h, select(0.0, 1.0, hash(lot + year * 3.0 + 9.0) > 0.87)), vec2f(0.4, 0.0), road < 1.5);
        }
        case 4: {
            var h = 1.0; var tint = 0.0;
            for (var i = 0; i < 5; i++) {
                let f = f32(i);
                let c = vec2f(sin(t * (0.35 + f * 0.05) + f * 2.4), cos(t * (0.29 + f * 0.06) + f * 1.7)) * 54.0;
                let r = 15.0 + 4.0 * sin(f * 5.0);
                let q = r * r - dot(p - c, p - c);
                if (q > 0.0) {
                    let y = sqrt(q) * 0.85;
                    if (y > h) { h = y; tint = select(0.0, 1.0, i == 2); }
                }
            }
            return vec2f(h, tint);
        }
        default: {
            let w = sin(p.x * 0.07 + t * 0.9) + sin(p.y * 0.09 - t * 0.7 + sin(p.x * 0.04) * 1.5)
                  + 0.6 * sin((p.x + p.y) * 0.1 + t * 1.3);
            return vec2f(7.0 + 3.0 * w, 0.0);
        }
    }
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let cell = vec2i(id.xy);
    let index = id.y * u32(G) + id.x;
    let p = vec2f(id.xy) + 0.5 - HALF;
    var pin = pins[index];

    // A new program spreads from the middle, behind a crest
    let front = u.program.z * 62.0 - length(p);
    let which = select(u.program.x, u.program.y, front > 0.0);
    let wanted = program(i32(which), p, cell, u.up.w);
    var goal = wanted.x * u.program.w + 5.0 * exp(-front * front * 0.02);

    for (var i = 0; i < ${SHOCKS}; i++) {
        let s = u.shocks[i];
        let d = length(p - s.xy) - s.z * 55.0;
        goal += 9.0 * exp(-d * d * 0.03) * exp(-s.z * 1.5);
    }
    let q = p - u.pointer.xy;
    goal -= u.pointer.z * 9.0 * exp(-dot(q, q) * 0.008);
    for (var i = 0; i < BALLS; i++) {           // balls have weight
        let b = balls[i];
        let d = length(p - b.pos.xz) / b.radius;
        if (d < 1.0 && b.pos.y - b.radius < pin.height + 1.0) { goal -= 1.2 * (1.0 - d * d); }
    }
    goal = clamp(goal, 0.0, 24.0);

    let k = u.spring.x * (0.8 + 0.4 * hash(p + 100.0));
    let dt = u.spring.z;
    pin.velocity += (k * (goal - pin.height) - u.spring.y * pin.velocity) * dt;
    pin.velocity = clamp(pin.velocity, -90.0, 90.0);
    pin.height = clamp(pin.height + pin.velocity * dt, 0.0, 25.0);
    pin.tint += (wanted.y - pin.tint) * min(1.0, dt * 9.0);
    pin.balls = ballsClose(p, pin.height);
    pins[index] = pin;
    atomicMax(&highest, u32(pin.height * 256.0) + 1u);
    textureStore(heights, id.xy, vec4f(pin.height, pin.tint, pin.velocity, openness(cell, pin.height)));
}
`;

const ballCode = common + /* wgsl */`
@group(0) @binding(1) var<storage, read_write> balls: array<Ball>;
@group(0) @binding(2) var heights: texture_2d<f32>;

fn drop(i: i32, salt: f32) -> Ball {
    let f = f32(i);
    let a = hash(vec2f(f, salt)) * 6.2832;
    let r = sqrt(hash(vec2f(salt, f + 3.0))) * 62.0;
    let size = hash(vec2f(f * 3.1, 8.0));
    return Ball(vec3f(cos(a) * r, 45.0 + f * 3.0, sin(a) * r), 2.4 + 3.4 * size * size, vec3f(0.0),
                select(0.0, 1.0, i % 3 == 0));
}

// One invocation, so that the collisions can be solved in order
@compute @workgroup_size(1)
fn main() {
    if (u.spring.w > 0.0) {
        for (var i = 0; i < BALLS; i++) { balls[i] = drop(i, u.spring.w); }
        return;
    }
    let dt = u.spring.z / 3.0;
    for (var pass_ = 0; pass_ < 3; pass_++) {
        for (var i = 0; i < BALLS; i++) {
            var b = balls[i];
            b.vel.y -= 70.0 * dt;
            b.vel *= 1.0 - 0.12 * dt;
            b.pos += b.vel * dt;
            if (b.pos.y < -60.0) { b = drop(i, u.up.w + 1.0); }

            // The nearest point of each pin below
            let lo = max(vec2i(floor(b.pos.xz - b.radius + HALF)), vec2i(0));
            let hi = min(vec2i(floor(b.pos.xz + b.radius + HALF)), vec2i(G - 1));
            for (var z = lo.y; z <= hi.y; z++) { for (var x = lo.x; x <= hi.x; x++) {
                let pin = textureLoad(heights, vec2i(x, z), 0);
                let corner = vec2f(f32(x), f32(z)) - HALF;
                let near = vec3f(clamp(b.pos.x, corner.x, corner.x + 1.0), min(b.pos.y, pin.x),
                                 clamp(b.pos.z, corner.y, corner.y + 1.0));
                let d = b.pos - near;
                let l = length(d);
                if (l >= b.radius) { continue; }
                var n = vec3f(0, 1, 0);
                var depth = pin.x - b.pos.y + b.radius;
                if (l > 1e-3) { n = d / l; depth = b.radius - l; }
                b.pos += n * min(depth, 1.0) * 0.6;
                let approach = dot(b.vel - vec3f(0.0, clamp(pin.z, -20.0, 30.0), 0.0), n);
                if (approach < 0.0) { b.vel -= n * approach * select(1.0, 1.35, approach < -8.0); }
            } }
            for (var j = 0; j < BALLS; j++) {
                if (j == i) { continue; }
                var o = balls[j];
                let d = b.pos - o.pos;
                let l = length(d);
                let depth = b.radius + o.radius - l;
                if (depth <= 0.0 || l < 1e-3) { continue; }
                let n = d / l;
                let mb = pow(b.radius, 3.0); let mo = pow(o.radius, 3.0);
                let share = mo / (mb + mo);
                b.pos += n * depth * share;
                o.pos -= n * depth * (1.0 - share);
                let approach = dot(b.vel - o.vel, n);
                if (approach < 0.0) {
                    b.vel -= n * approach * 1.7 * share;
                    o.vel += n * approach * 1.7 * (1.0 - share);
                }
                balls[j] = o;
            }
            let speed = length(b.vel);
            if (speed > 90.0) { b.vel *= 90.0 / speed; }
            balls[i] = b;
        }
    }
}
`;

const sceneCode = common + /* wgsl */`
@group(0) @binding(1) var heights: texture_2d<f32>;
@group(0) @binding(2) var<storage, read> balls: array<Ball>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var<storage, read> pins: array<Pin>;
@group(0) @binding(5) var<storage, read> highest: u32;

const PAPER = vec3f(0.80, 0.775, 0.735);
const PORCELAIN = vec3f(0.80, 0.785, 0.76);
const COBALT = vec3f(0.015, 0.085, 0.52);
const VERMILION = vec3f(0.80, 0.055, 0.015);
const SUNLIGHT = vec3f(1.0, 0.90, 0.76) * 1.12;
const SKYLIGHT = vec3f(0.42, 0.51, 0.65) * 0.86;

fn project(p: vec3f) -> vec4f {
    let q = p - u.camera.xyz;
    let w = dot(q, u.forward.xyz);
    return vec4f(dot(q, u.right.xyz) / (u.right.w * u.camera.w), dot(q, u.up.xyz) / u.right.w,
                 (w - 20.0) * (2000.0 / 1980.0), w);
}

fn pinAt(cell: vec2i) -> vec2f {
    if (any(cell < vec2i(0)) || any(cell >= vec2i(G))) { return vec2f(-100.0, 0.0); }
    return textureLoad(heights, cell, 0).xy;
}

struct Hit { t: f32, normal: vec3f, tint: f32 }

// Walks the grid from cell to cell; t < 0 is a miss
fn trace(from_: vec3f, rd: vec3f, steps: i32) -> Hit {
    // Skip to the edge of the grid
    let top = f32(highest) / 256.0;
    var skipped = 0.0;
    if (any(abs(from_.xz) > vec2f(HALF))) {
        let a = (vec2f(-HALF) - from_.xz) / rd.xz;
        let b = (vec2f(HALF) - from_.xz) / rd.xz;
        let enter = max(min(a.x, b.x), min(a.y, b.y));
        let leave = min(max(a.x, b.x), max(a.y, b.y));
        if (enter < 0.0 || enter > leave || (rd.y > 0.0 && from_.y + rd.y * enter > top)) {
            return Hit(-1.0, vec3f(0, 1, 0), 0.0);
        }
        skipped = enter + 1e-3;
    }
    let ro = from_ + rd * skipped;
    let start = ro.xz + HALF;
    var cell = vec2i(floor(start));
    let away = vec2i(select(vec2f(-1.0), vec2f(1.0), rd.xz > vec2f(0.0)));
    let inv = 1.0 / max(abs(rd.xz), vec2f(1e-5));
    var next = select(fract(start), 1.0 - fract(start), rd.xz > vec2f(0.0)) * inv;
    var t = 0.0;
    var normal = vec3f(0, 1, 0);
    for (var i = 0; i < steps; i++) {
        let pin = pinAt(cell);
        let leave = min(next.x, next.y);
        if (pin.x > ro.y + rd.y * t) { return Hit(skipped + t, normal, pin.y); }
        let y = ro.y + rd.y * leave;
        if (pin.x > y) { return Hit(skipped + (pin.x - ro.y) / rd.y, vec3f(0, 1, 0), pin.y); }
        if (pin.x < -50.0 && i > 0) { break; }                      // left the grid
        if ((rd.y > 0.0 && y > top) || y < BASE) { break; }
        t = leave;
        if (next.x < next.y) {
            next.x += inv.x; cell.x += away.x; normal = vec3f(-f32(away.x), 0, 0);
        } else {
            next.y += inv.y; cell.y += away.y; normal = vec3f(0, 0, -f32(away.y));
        }
    }
    return Hit(-1.0, normal, 0.0);
}

fn sunlight(p: vec3f, pixel: vec2f) -> f32 {
    let side = normalize(cross(u.sun.xyz, vec3f(0, 1, 0)));
    let top = cross(side, u.sun.xyz);
    let turn = 6.2832 * fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
    var lit = 0.0;
    // Two rays from opposite sides of the sun; more only where they disagree, in a penumbra
    for (var i = 0; i < 6; i++) {
        let a = turn + f32(i) * 3.14159 + f32(i / 2) * 1.0472;
        let o = (side * cos(a) + top * sin(a)) * (0.9 - 0.25 * f32(i / 2)) * u.sun.w;
        if (trace(p, normalize(u.sun.xyz + o), 70).t < 0.0) { lit += 1.0; }
        if (i == 1 && lit != 1.0) { return lit * 0.5; }
    }
    return lit / 6.0;
}

struct Near { shadow: f32, open: f32, bounce: vec3f }
fn ballsNear(p: vec3f, n: vec3f, mask: u32) -> Near {
    var r = Near(1.0, 1.0, vec3f(0.0));
    for (var left = mask; left != 0u; left &= left - 1u) {
        let b = balls[countTrailingZeros(left)];
        let d = b.pos - p;
        let along = dot(d, u.sun.xyz);
        if (along > 0.0) {
            let blur = 0.08 + along * u.sun.w;
            r.shadow *= smoothstep(b.radius - blur, b.radius + blur, length(d - u.sun.xyz * along));
        }
        let l = max(length(d), b.radius);
        let cover = max(dot(n, d) / l + 0.15, 0.0) * b.radius * b.radius / (l * l);
        r.open *= 1.0 - min(cover, 1.0) * 0.85;
        r.bounce += mix(VERMILION, vec3f(0.35), b.chrome) * min(cover, 1.0) * 0.3;
    }
    return r;
}

// How much a wall that rises by "rise" at a distance hides of the sky
fn wall(rise: f32, distance_: f32) -> f32 {
    if (rise <= 0.0) { return 0.0; }
    return 0.5 * (1.0 - distance_ / sqrt(distance_ * distance_ + rise * rise));
}

// ---- Pins

struct PinVarying {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) @interpolate(flat) normal: vec3f,
    @location(2) face: vec2f,
    @location(3) @interpolate(flat) cell: vec2i,
}

@vertex fn pinVS(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> PinVarying {
    const corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
    let c = corners[v % 6u];
    let cell = vec2i(i32(i) % G, i32(i) / G);
    let h = textureLoad(heights, cell, 0).x;
    let middle = vec2f(cell) + 0.5 - HALF;
    var out: PinVarying;
    let half = 0.47;
    if (v < 6u) {
        out.world = vec3f(middle.x + c.x * half, h, middle.y + c.y * half);
        out.normal = vec3f(0, 1, 0);
    } else {
        // Only the two sides that face the camera
        let toCamera = select(vec2f(-1.0), vec2f(1.0), u.camera.xz > middle);
        let y = mix(BASE, h, c.y * 0.5 + 0.5);
        if (v < 12u) {
            out.normal = vec3f(toCamera.x, 0, 0);
            out.world = vec3f(middle.x + toCamera.x * half, y, middle.y + c.x * half);
        } else {
            out.normal = vec3f(0, 0, toCamera.y);
            out.world = vec3f(middle.x + c.x * half, y, middle.y + toCamera.y * half);
        }
    }
    out.face = c;
    out.cell = cell;
    out.position = project(out.world);
    return out;
}

@fragment fn pinFS(in: PinVarying) -> @location(0) vec4f {
    let p = in.world;
    let pin = pinAt(in.cell);
    var n = in.normal;
    var open = 1.0;
    let wide = textureSampleLevel(heights, smp, (p.xz + HALF) / f32(G), 0.0).w;
    let local = in.face * 0.47;
    if (n.y > 0.5) {
        // Exact corners against the four neighbors
        open -= wall(pinAt(in.cell + vec2i(1, 0)).x - p.y, 0.5 - local.x) * 0.8;
        open -= wall(pinAt(in.cell - vec2i(1, 0)).x - p.y, 0.5 + local.x) * 0.8;
        open -= wall(pinAt(in.cell + vec2i(0, 1)).x - p.y, 0.5 - local.y) * 0.8;
        open -= wall(pinAt(in.cell - vec2i(0, 1)).x - p.y, 0.5 + local.y) * 0.8;
        open = max(open, 0.12) * mix(1.0, wide, 0.8);
        // A small bevel
        let edge = smoothstep(vec2f(0.80), vec2f(1.0), abs(in.face)) * sign(in.face);
        n = normalize(vec3f(edge.x * 0.45, 1.0, edge.y * 0.45));
    } else {
        let beside = pinAt(in.cell + vec2i(n.xz)).x;
        let foot = select(beside, BASE, beside < BASE);
        let above = max(p.y - foot, 0.0);
        open = (0.30 + 0.38 * above / (above + 2.0)) * mix(1.0, wide, 0.6);
        n = normalize(n + vec3f(0, 0.7, 0) * smoothstep(0.16, 0.0, pin.x - p.y));
    }
    let near = ballsNear(p, n, pins[in.cell.y * G + in.cell.x].balls);
    let facing = max(dot(n, u.sun.xyz), 0.0);
    var lit = 0.0;
    if (facing > 0.0 && near.shadow > 0.0) {
        lit = facing * near.shadow * sunlight(p + in.normal * 0.045, in.position.xy);
    }
    let albedo = mix(PORCELAIN * (0.94 + 0.08 * hash(vec2f(in.cell))), COBALT, pin.y);
    // Light that bounces between white pins fills their shadows with warmth
    let fill = vec3f(0.15, 0.125, 0.10) * open;
    var color = albedo * (SUNLIGHT * lit + SKYLIGHT * open * near.open + fill + near.bounce);
    let view = normalize(u.camera.xyz - p);
    let gloss = pow(max(dot(n, normalize(view + u.sun.xyz)), 0.0), 60.0);
    color += SUNLIGHT * gloss * lit * 0.22;
    return vec4f(color, 1.0);
}

// ---- Balls

struct BallVarying {
    @builtin(position) position: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) @interpolate(flat) id: u32,
}

@vertex fn ballVS(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> BallVarying {
    const corners = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1));
    let quad = v / 6u;
    let q = vec2f(vec2u(quad % ${SPHERE_U}u, quad / ${SPHERE_U}u) + corners[v % 6u]);
    let a = q.x / ${SPHERE_U}.0 * 6.2831853;
    let b = q.y / ${SPHERE_V}.0 * 3.1415927;
    let n = vec3f(sin(b) * cos(a), cos(b), sin(b) * sin(a));
    let ball = balls[i];
    var out: BallVarying;
    out.world = ball.pos + n * ball.radius;
    out.normal = n;
    out.id = i;
    out.position = project(out.world);
    return out;
}

fn studio(rd: vec3f) -> vec3f {
    var c = mix(PAPER * 0.75, vec3f(0.42, 0.56, 0.78), smoothstep(-0.05, 0.8, rd.y));
    let side = normalize(cross(u.sun.xyz, vec3f(0, 1, 0)));
    let top = cross(side, u.sun.xyz);
    let s = vec2f(dot(rd, side), dot(rd, top));
    let window = smoothstep(0.24, 0.21, abs(s.x)) * smoothstep(0.24, 0.21, abs(s.y))
               * smoothstep(0.008, 0.02, min(abs(s.x), abs(s.y))) * step(0.0, dot(rd, u.sun.xyz));
    return c + vec3f(1.0, 0.95, 0.86) * window * 3.0;
}

@fragment fn ballFS(in: BallVarying) -> @location(0) vec4f {
    let n = normalize(in.normal);
    let p = in.world;
    let ball = balls[in.id];
    let rd = normalize(p - u.camera.xyz);
    let bounce = reflect(rd, n);

    var mirror = studio(bounce);
    let hit = trace(p + n * 0.02, bounce, 60);
    var nearest = 1e9;
    if (hit.t >= 0.0) {
        nearest = hit.t;
        let sun = max(dot(hit.normal, u.sun.xyz), 0.0);
        let q = p + bounce * hit.t;
        let shade = ballsNear(q, hit.normal, ALL_BALLS);
        mirror = mix(PORCELAIN, COBALT, hit.tint)
            * (SUNLIGHT * sun * shade.shadow * 0.85 + SKYLIGHT * (0.45 + 0.4 * hit.normal.y) * shade.open);
    }
    for (var i = 0; i < BALLS; i++) {
        if (i == i32(in.id)) { continue; }
        let o = balls[i];
        let d = o.pos - p;
        let along = dot(d, bounce);
        let gap = o.radius * o.radius - dot(d, d) + along * along;
        if (along <= 0.0 || gap <= 0.0) { continue; }
        let t = along - sqrt(gap);
        if (t < nearest && t > 0.0) {
            nearest = t;
            let m = normalize(p + bounce * t - o.pos);
            mirror = mix(VERMILION, vec3f(0.6), o.chrome) * (SUNLIGHT * max(dot(m, u.sun.xyz), 0.0) + SKYLIGHT * (0.6 + 0.4 * m.y));
        }
    }

    let near = ballsNear(p, n, ALL_BALLS & ~(1u << in.id));
    let facing = max(dot(n, u.sun.xyz), 0.0);
    var lit = 0.0;
    if (facing > 0.0) { lit = facing * near.shadow * sunlight(p + n * 0.05, in.position.xy); }
    let ground = textureSampleLevel(heights, smp, (p.xz + HALF) / f32(G), 0.0).x;
    let open = (0.55 + 0.45 * n.y) * (0.35 + 0.65 * smoothstep(-0.5, ball.radius * 1.4, p.y - ground)) * near.open;
    let paint = VERMILION * (SUNLIGHT * lit + SKYLIGHT * open + vec3f(0.22, 0.18, 0.15) * (0.5 - 0.5 * n.y) + near.bounce);
    let fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    let painted = mix(paint, mirror, fresnel * 0.9);
    let metal = mirror * mix(vec3f(0.86, 0.87, 0.89), vec3f(1.0), fresnel);
    return vec4f(mix(painted, metal, ball.chrome), 1.0);
}

// ---- Table

struct TableVarying { @builtin(position) position: vec4f, @location(0) world: vec3f }
@vertex fn tableVS(@builtin(vertex_index) v: u32) -> TableVarying {
    const corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
    let c = corners[v] * 600.0;
    let world = vec3f(c.x, BASE, c.y);
    return TableVarying(project(world), world);
}
@fragment fn tableFS(in: TableVarying) -> @location(0) vec4f {
    let p = in.world;
    let edge = length(max(abs(p.xz) - HALF, vec2f(0.0)));
    let sun = u.sun.y;
    var lit = 1.0;
    if (edge < 110.0) {
        lit = ballsNear(p, vec3f(0, 1, 0), ALL_BALLS).shadow * sunlight(p + vec3f(0, 0.05, 0), in.position.xy);
    }
    let open = 1.0 - 0.55 * exp(-edge * 0.09);
    let c = PAPER * (SUNLIGHT * sun * lit + SKYLIGHT * open + 0.06);
    let far = PAPER * (SUNLIGHT * sun + SKYLIGHT + 0.06);
    return vec4f(mix(c, far, smoothstep(100.0, 400.0, length(p.xz))), 1.0);
}
`;

const lensCode = common + /* wgsl */`
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
struct Varying { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Varying {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Varying(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let away = abs(in.uv.y - 0.52);
    let radius = smoothstep(0.14, 0.55, away) * 0.011 * u.forward.w;
    var c = textureSampleLevel(scene, smp, in.uv, 0.0).rgb;
    if (radius > 0.0002) {
        for (var i = 1; i < 32; i++) {
            let a = f32(i) * 2.39996;
            let o = vec2f(cos(a) / u.camera.w, sin(a)) * sqrt(f32(i) / 32.0) * radius;
            c += textureSampleLevel(scene, smp, in.uv + o, 0.0).rgb;
        }
        c /= 32.0;
    }
    let q = in.uv - 0.5;
    c *= 1.0 - dot(q, q) * 0.45;
    c = c * (1.0 + c * 0.12) / (1.0 + c * 0.42) * 1.16;         // a gentle shoulder
    c = pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
    return vec4f(c + (hash(in.position.xy) - 0.5) * 0.008, 1.0);
}
`;

// ---------------------------------------------------------------- Clock face

const FONT = {      // 5 x 7, one number per row
    0: [14, 17, 17, 17, 17, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 6, 8, 16, 31],
    3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
    6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14],
    9: [14, 17, 17, 15, 1, 2, 12], ":": [0, 4, 4, 0, 4, 4, 0],
};
const face = new Float32Array(G * G);

function print(text, top, scale) {
    const left = Math.round((G - (text.length * 6 - 1) * scale) / 2);
    for (let i = 0; i < text.length; i++) {
        const rows = FONT[text[i]];
        for (let y = 0; y < 7 * scale; y++) for (let x = 0; x < 5 * scale; x++) {
            if (rows[Math.floor(y / scale)] >> (4 - Math.floor(x / scale)) & 1)
                face[(top + y) * G + left + i * 6 * scale + x] = 1;
        }
    }
}
const two = n => String(n).padStart(2, "0");

// ---------------------------------------------------------------- Camera, input and state

const TARGET = [0, 2, 0];
const camera = { yaw: 0, pitch: 0.76, distance: 520, wanted: 520, sway: 1 };
const pointer = { down: false, moved: 0, x: 0, y: 0, idle: 10, strength: 0, ground: [0, 0] };
const program = { from: 0, to: 0, since: 10, auto: true };
const shocks = Array.from({ length: SHOCKS }, () => [0, 0, 100, 0]);
let resetBalls = 1, basis = null;

function setProgram(index) {
    if (index === program.to) { program.since = Math.max(program.since, 3); return; }
    program.from = program.to; program.to = index; program.since = 0;
}

function shock(x, z) {
    shocks.pop();
    shocks.unshift([x, z, 0, 0]);
}

canvas.addEventListener("mousedown", e => {
    pointer.down = true; pointer.moved = 0;
    pointer.x = e.clientX; pointer.y = e.clientY;
});
canvas.addEventListener("mouseup", () => {
    if (pointer.down && pointer.moved < 5) shock(...pickGround());
    pointer.down = false;
});
canvas.addEventListener("blur", () => { pointer.down = false; });
canvas.addEventListener("mousemove", e => {
    const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
    if (pointer.down) {
        pointer.moved += Math.abs(dx) + Math.abs(dy);
        if (pointer.moved >= 5) {
            camera.yaw -= dx * 0.006;
            camera.pitch = Math.min(1.5, Math.max(0.2, camera.pitch + dy * 0.006));
            camera.sway = 0;
        }
    }
    pointer.x = e.clientX; pointer.y = e.clientY;
    pointer.idle = 0;
});
canvas.addEventListener("wheel", e => {
    camera.wanted = Math.min(900, Math.max(130, camera.wanted * (1 - e.deltaY * 0.08)));
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key >= "1" && key <= String(PROGRAMS.length)) { program.auto = false; setProgram(Number(key) - 1); }
    else if (key === "a") { program.auto = !program.auto; program.since = Math.max(program.since, 3); }
    else if (key === "b") resetBalls = 1 + Math.random() * 100;
    else if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
});

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = v => { const l = Math.hypot(v[0], v[1], v[2]); return v.map(x => x / l); };

// Where the pointer meets the pins' average height
function pickGround() {
    const { position, forward, right, up } = basis;
    const nx = (pointer.x / canvas.width * 2 - 1) * TAN_HALF_FOV * canvas.width / canvas.height;
    const ny = (1 - pointer.y / canvas.height * 2) * TAN_HALF_FOV;
    const ray = forward.map((f, i) => f + right[i] * nx + up[i] * ny);
    if (ray[1] > -0.01) return [1e4, 1e4];
    const t = (5 - position[1]) / ray[1];
    return [position[0] + ray[0] * t, position[2] + ray[2] * t];
}

function update(dt, time) {
    // Sways about the front, so that the clock can be read. Dragging takes over
    camera.yaw += Math.cos(time * 0.17) * 0.05 * dt * camera.sway;
    camera.distance += (camera.wanted - camera.distance) * Math.min(1, dt * 7);
    const cp = Math.cos(camera.pitch);
    const out = [Math.sin(camera.yaw) * cp, Math.sin(camera.pitch), Math.cos(camera.yaw) * cp];
    const forward = out.map(x => -x), right = normalize(cross(forward, [0, 1, 0]));
    basis = {
        position: out.map((x, i) => TARGET[i] + x * camera.distance), forward, right, up: cross(right, forward),
    };

    pointer.idle += dt;
    const pressing = pointer.idle < 2.5 && !(pointer.down && pointer.moved >= 5);
    pointer.strength += ((pressing ? 1 : 0) - pointer.strength) * Math.min(1, dt * 5);
    pointer.ground = pickGround();

    for (const s of shocks) s[2] = Math.min(100, s[2] + dt);
    program.since += dt;
    if (program.auto && program.since > PROGRAM_SECONDS) setProgram((program.to + 1) % PROGRAMS.length);
}

// ---------------------------------------------------------------- Main

async function main() {
    if (!navigator.gpu) throw new Error("Pinboard needs WebGPU: use `mgfx run`, not `mgfx render`");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const HDR = "rgba16float", DEPTH = "depth24plus", SAMPLES = 4;
    const buffer = (size, usage) => ({ buffer: device.createBuffer({ size, usage }) });
    const compute = code => device.createComputePipeline({
        layout: "auto", compute: { module: device.createShaderModule({ code }), entryPoint: "main" },
    });
    // Resources by binding number; an automatic layout has only the bindings a shader uses
    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });

    const data = new Float32Array((8 + SHOCKS) * 4);
    const uniforms = buffer(data.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const pins = buffer(G * G * 16, GPUBufferUsage.STORAGE);
    const balls = buffer(BALLS * 32, GPUBufferUsage.STORAGE);
    const highest = buffer(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const digits = buffer(face.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const heights = device.createTexture({
        size: [G, G], format: HDR, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    }).createView();
    const smp = device.createSampler({ magFilter: "linear", minFilter: "linear" });

    const pinPipeline = compute(pinCode), ballPipeline = compute(ballCode);
    const sceneModule = device.createShaderModule({ code: sceneCode });
    const scenePipeline = name => device.createRenderPipeline({
        layout: "auto",
        vertex: { module: sceneModule, entryPoint: name + "VS" },
        fragment: { module: sceneModule, entryPoint: name + "FS", targets: [{ format: HDR }] },
        primitive: { topology: "triangle-list" },
        depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: "less" },
        multisample: { count: SAMPLES },
    });
    const lensModule = device.createShaderModule({ code: lensCode });
    const lensPipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: { module: lensModule, entryPoint: "vs" },
        fragment: { module: lensModule, entryPoint: "fs", targets: [{ format }] },
        primitive: { topology: "triangle-list" },
    });

    const pinGroup = group(pinPipeline, { 0: uniforms, 1: pins, 2: balls, 3: digits, 4: heights, 5: highest });
    const ballGroup = group(ballPipeline, { 0: uniforms, 1: balls, 2: heights });
    const objects = [["pin", 18, G * G], ["ball", SPHERE_U * SPHERE_V * 6, BALLS], ["table", 6, 1]]
        .map(([name, vertices, instances]) => {
            const pipeline = scenePipeline(name);
            const resources = { 0: uniforms, 1: heights, 2: balls, 5: highest };
            if (name !== "table") resources[3] = smp;
            if (name === "pin") resources[4] = pins;
            return { pipeline, bindings: group(pipeline, resources), vertices, instances };
        });

    let targets = null;
    function resize(width, height) {
        if (targets && targets.width === width && targets.height === height) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const make = (textureFormat, sampleCount, usage) => device.createTexture({
            size: [width, height], format: textureFormat, sampleCount, usage,
        });
        const color = make(HDR, SAMPLES, GPUTextureUsage.RENDER_ATTACHMENT);
        const depth = make(DEPTH, SAMPLES, GPUTextureUsage.RENDER_ATTACHMENT);
        const resolved = make(HDR, 1, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING);
        const view = resolved.createView();
        targets = {
            width, height, textures: [color, depth, resolved],
            color: color.createView(), depth: depth.createView(), resolved: view,
            lens: group(lensPipeline, { 0: uniforms, 1: view, 2: smp }),
        };
    }

    let time = 0, programTime = 0, due = 1, last, second = -1;

    function frame(ms) {
        const dt = last === undefined ? 1 / 60 : Math.min(0.05, Math.max(0, (ms - last) / 1000));
        last = ms;
        time += dt;
        programTime += dt * params.tempo.value;
        update(dt, time);

        const now = new Date();
        if (now.getSeconds() !== second) {
            second = now.getSeconds();
            face.fill(0);
            print(two(now.getHours()) + ":" + two(now.getMinutes()), 42, 5);
            print(two(second), 91, 4);
            device.queue.writeBuffer(digits.buffer, 0, face);
        }

        const surface = context.getCurrentTexture();
        resize(surface.width || canvas.width, surface.height || canvas.height);
        const { position, forward, right, up } = basis;
        const elevation = params.sun.value, azimuth = -0.75;
        const sun = [Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth) * 0.6];
        data.set([
            ...position, canvas.width / canvas.height, ...right, TAN_HALF_FOV,
            ...up, programTime, ...forward, params.tilt.value, ...normalize(sun), params.softness.value,
            program.from, program.to, program.since, params.height.value,
            params.stiffness.value, params.damping.value, 1 / STEPS_PER_SECOND, resetBalls,
            ...pointer.ground, pointer.strength, 0, ...shocks.flat(),
        ]);
        device.queue.writeBuffer(uniforms.buffer, 0, data);

        const encoder = device.createCommandEncoder();
        if (due + dt * STEPS_PER_SECOND >= 0.99) device.queue.writeBuffer(highest.buffer, 0, new Uint32Array([0]));
        // A fixed rate, so that the springs do not depend on the display's refresh rate
        due = Math.min(3, due + dt * STEPS_PER_SECOND);
        for (; due >= 0.99; due = Math.max(0, due - 1)) {
            const pass = encoder.beginComputePass();
            pass.setPipeline(pinPipeline);
            pass.setBindGroup(0, pinGroup);
            pass.dispatchWorkgroups(G / 8, G / 8, 1);
            pass.setPipeline(ballPipeline);
            pass.setBindGroup(0, ballGroup);
            pass.dispatchWorkgroups(1, 1, 1);
            pass.end();
            resetBalls = 0;
        }

        const pass = encoder.beginRenderPass({
            colorAttachments: [{
                view: targets.color, resolveTarget: targets.resolved,
                loadOp: "clear", storeOp: "discard", clearValue: { r: 0.9, g: 0.85, b: 0.8, a: 1 },
            }],
            depthStencilAttachment: {
                view: targets.depth, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "discard",
            },
        });
        for (const o of objects) {
            pass.setPipeline(o.pipeline);
            pass.setBindGroup(0, o.bindings);
            pass.draw(o.vertices, o.instances);
        }
        pass.end();

        const lens = encoder.beginRenderPass({ colorAttachments: [{
            view: surface.createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }] });
        lens.setPipeline(lensPipeline);
        lens.setBindGroup(0, targets.lens);
        lens.draw(3);
        lens.end();
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Pinboard";
main().catch(e => console.error(e.message));
