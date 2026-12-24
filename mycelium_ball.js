// Mycelium - a million agents grow a living sculpture
//
// Three species of slime mould (Physarum) share a 3D volume. Each agent smells the
// trail ahead of it, turns towards its own kind and away from the others, moves, and
// leaves more trail. Nobody draws the veins; they emerge. Every frame, on the GPU:
//
//   1. agents    1,048,576 agents sense, steer, move and deposit with atomics
//   2. trails    the deposits diffuse and decay in a 160^3 volume
//   3. light     shadows and ambient occlusion are marched into an 80^3 volume
//   4. scene     the volume is ray marched with lit, translucent flesh
//   5. bloom     a mip chain down and up, then tone mapping
//
//   drag             orbit             scroll    zoom
//   right/Shift-drag burn a hole       1 - 4     sphere, torus, gyroid, helix
//   Space            mutate            A         automatic shape changes on / off
//   R                start again       Tab       show / hide the sliders
//
// mgfx run examples/webgpu_js_demo/mycelium.js

const AGENTS = 1 << 20;
const N = 160;              // trail volume
const L = 80;               // light volume
const STEPS_PER_SECOND = 60;
const BLOOM_LEVELS = 5;
const TAN_HALF_FOV = 0.4;
const SHAPES = ["sphere", "torus", "gyroid", "helix"];
const SHAPE_SECONDS = 18, MORPH_SECONDS = 3;

const params = {
    sense:   mgfx.param("sense",   { default: 5,    min: 2,   max: 20 }),     // voxels ahead
    angle:   mgfx.param("angle",   { default: 0.55, min: 0.1, max: 1.5 }),    // sensor cone, radians
    turn:    mgfx.param("turn",    { default: 0.35, min: 0.05, max: 1 }),
    speed:   mgfx.param("speed",   { default: 0.9,  min: 0.1, max: 2 }),      // voxels per step
    rivalry: mgfx.param("rivalry", { default: 0.9,  min: 0,   max: 2 }),      // avoid other species
    decay:   mgfx.param("decay",   { default: 0.9,  min: 0.7, max: 0.98 }),
    density: mgfx.param("density", { default: 1,    min: 0.2, max: 3 }),
    glow:    mgfx.param("glow",    { default: 1,    min: 0,   max: 3 }),
    quality: mgfx.param("quality", { default: 0.5,  min: 0.3, max: 1 }),      // scene resolution
};
mgfx.params.visible = false;

const PALETTES = [      // linear RGB, one color per species
    [[1.0, 0.20, 0.05], [0.03, 0.42, 0.62], [0.95, 0.62, 0.22]],
    [[0.85, 0.05, 0.30], [0.16, 0.10, 0.80], [0.10, 0.75, 0.65]],
    [[0.20, 0.65, 0.12], [0.95, 0.45, 0.04], [0.03, 0.22, 0.42]],
    [[0.80, 0.72, 0.60], [0.75, 0.05, 0.03], [0.08, 0.12, 0.22]],
];

// ---------------------------------------------------------------- Shaders

const common = /* wgsl */`
struct Uniforms {
    camera: vec4f,      // xyz, aspect
    right: vec4f,       // xyz, tan(fov / 2)
    up: vec4f,          // xyz, time
    forward: vec4f,     // xyz, frame
    rayFrom: vec4f,     // pointer ray; w = burn strength
    rayDir: vec4f,      // xyz, glow
    genome: vec4f,      // sense distance, sense angle, turn, speed
    trail: vec4f,       // rivalry, decay, density, -
    shape: vec4f,       // from, to, mix, -
    colors: array<vec4f, 3>,
    sun: vec4f,
}
@group(0) @binding(0) var<uniform> u: Uniforms;
const N = ${N};
const VOXEL = 2.0 / f32(N);

fn uvw(p: vec3f) -> vec3f { return p * 0.5 + 0.5; }

fn rayDistance(p: vec3f) -> f32 {
    let q = p - u.rayFrom.xyz;
    return length(q - u.rayDir.xyz * dot(q, u.rayDir.xyz));
}

fn shapeDistance(p: vec3f, id: i32) -> f32 {
    switch id {
        case 1: {
            let q = vec3f(p.x, p.y * 0.86 - p.z * 0.5, p.y * 0.5 + p.z * 0.86);
            return length(vec2f(length(q.xz) - 0.6, q.y)) - 0.28;
        }
        case 2: {
            let q = p * 5.2;
            let g = dot(sin(q), cos(q.yzx)) / 5.2 * 0.8;
            return max(length(p) - 0.9, abs(g) - 0.055);
        }
        case 3: {
            let a = p.y * 3.6;
            let c = cos(a) * 0.42; let s = sin(a) * 0.42;
            let d = min(length(p.xz - vec2f(c, s)), length(p.xz + vec2f(c, s))) - 0.2;
            return max(d * 0.6, abs(p.y) - 0.82);
        }
        default: { return length(p) - 0.84; }
    }
}
fn boundary(p: vec3f) -> f32 {
    return mix(shapeDistance(p, i32(u.shape.x)), shapeDistance(p, i32(u.shape.y)), u.shape.z);
}
`;

const agentCode = common + /* wgsl */`
struct Agent { pos: vec3f, species: u32, dir: vec3f, seed: u32 }
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> deposits: array<atomic<u32>>;
@group(0) @binding(3) var trails: texture_3d<f32>;
@group(0) @binding(4) var smp: sampler;

fn random(seed: ptr<function, u32>) -> f32 {
    *seed = *seed * 747796405u + 2891336453u;
    let s = *seed;
    let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return f32((w >> 22u) ^ w) / 4294967296.0;
}
fn randomDir(seed: ptr<function, u32>) -> vec3f {
    let z = random(seed) * 2.0 - 1.0;
    let a = random(seed) * 6.2831853;
    return vec3f(sqrt(max(0.0, 1.0 - z * z)) * vec2f(cos(a), sin(a)), z);
}

@compute @workgroup_size(64)
fn init(@builtin(global_invocation_id) id: vec3u) {
    var seed = id.x * 1973u + 9277u + u32(u.forward.w) * 26699u;
    for (var i = 0; i < 3; i++) { random(&seed); }
    var a: Agent;
    a.species = id.x % 3u;
    // A mist, which condenses into threads
    a.pos = randomDir(&seed) * 0.84 * pow(random(&seed), 0.333);
    a.dir = randomDir(&seed);
    a.seed = seed;
    agents[id.x] = a;
}

fn smell(p: vec3f, weights: vec3f) -> f32 {
    let t = textureSampleLevel(trails, smp, uvw(p), 0.0).rgb;
    // Crowded veins lose their appeal, or everything would end up in one
    return dot(min(t, vec3f(3.0)) - max(t - 4.0, vec3f(0.0)) * 0.5, weights);
}

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) id: vec3u) {
    var a = agents[id.x];
    var seed = a.seed;
    var weights = vec3f(-u.trail.x);
    weights[a.species] = 1.0;

    // Look ahead, and in three directions around a cone with a random roll
    let reach = u.genome.x * VOXEL;
    let helper = select(vec3f(0, 1, 0), vec3f(1, 0, 0), abs(a.dir.y) > 0.9);
    let side = normalize(cross(a.dir, helper));
    let top = cross(side, a.dir);
    let roll = random(&seed) * 6.2831853;
    var best = smell(a.pos + a.dir * reach, weights);
    var wish = a.dir;
    for (var i = 0; i < 3; i++) {
        let t = roll + f32(i) * 2.0943951;
        let d = a.dir * cos(u.genome.y) + (side * cos(t) + top * sin(t)) * sin(u.genome.y);
        let s = smell(a.pos + d * reach, weights);
        if (s > best) { best = s; wish = d; }
    }
    var dir = mix(a.dir, wish, u.genome.z) + randomDir(&seed) * 0.09;

    // Stay in the shape, or swim to it
    let outside = boundary(a.pos);
    if (outside > -0.03) {
        let e = 0.01;
        let g = vec3f(boundary(a.pos + vec3f(e, 0, 0)), boundary(a.pos + vec3f(0, e, 0)),
                      boundary(a.pos + vec3f(0, 0, e))) - outside;
        dir -= g / max(length(g), 1e-5) * clamp(0.15 + outside * 5.0, 0.0, 0.7);
    }
    var speed = u.genome.w * (0.7 + 0.6 * random(&seed));

    // Flee the pointer
    if (u.rayFrom.w > 0.0) {
        let q = a.pos - u.rayFrom.xyz;
        let away = q - u.rayDir.xyz * dot(q, u.rayDir.xyz);
        let d = length(away);
        let fear = smoothstep(0.24, 0.08, d) * u.rayFrom.w;
        dir += away / max(d, 1e-4) * fear * 2.0;
        speed *= 1.0 + fear * 2.0;
    }

    a.dir = dir / max(length(dir), 1e-5);
    a.pos = clamp(a.pos + a.dir * speed * VOXEL, vec3f(-0.985), vec3f(0.985));
    a.seed = seed;
    agents[id.x] = a;

    let cell = vec3u(uvw(a.pos) * f32(N));
    atomicAdd(&deposits[((cell.z * N + cell.y) * N + cell.x) * 3u + a.species], 1u);
}
`;

const trailCode = common + /* wgsl */`
@group(0) @binding(1) var<storage, read_write> deposits: array<atomic<u32>>;
@group(0) @binding(2) var source: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var target_: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let center = (vec3f(id) + 0.5) / f32(N);
    // Eight filtered taps on the voxel's corners are a 27-voxel tent filter
    var blur = vec3f(0.0);
    for (var i = 0u; i < 8u; i++) {
        let corner = vec3f(f32(i & 1u), f32((i >> 1u) & 1u), f32(i >> 2u)) - 0.5;
        blur += textureSampleLevel(source, smp, center + corner / f32(N), 0.0).rgb;
    }
    let here = textureLoad(source, id, 0).rgb;
    let i = ((id.z * N + id.y) * N + id.x) * 3u;
    let added = vec3f(f32(atomicExchange(&deposits[i], 0u)), f32(atomicExchange(&deposits[i + 1u], 0u)),
                      f32(atomicExchange(&deposits[i + 2u], 0u)));
    var value = (mix(here, blur / 8.0, 0.55) + added * 0.12) * u.trail.y;
    value *= 1.0 - u.rayFrom.w * 0.3 * smoothstep(0.2, 0.06, rayDistance(center * 2.0 - 1.0));
    textureStore(target_, id, vec4f(min(value, vec3f(60.0)), 0.0));
}
`;

const matter = /* wgsl */`
fn solid(t: vec3f) -> f32 { return smoothstep(0.35, 1.8, t.x + t.y + t.z); }
`;

const lightCode = common + matter + /* wgsl */`
@group(0) @binding(1) var trails: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var target_: texture_storage_3d<rgba16float, write>;

fn density(p: vec3f) -> f32 {
    if (any(abs(p) > vec3f(1.0))) { return 0.0; }
    return solid(textureSampleLevel(trails, smp, uvw(p), 0.0).rgb);
}

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let p = (vec3f(id) + 0.5) / ${L / 2}.0 - 1.0;
    var depth = 0.0;
    for (var i = 0; i < 26; i++) { depth += density(p + u.sun.xyz * (f32(i) + 0.8) * 0.045); }
    var closed = 0.0;
    for (var i = 0u; i < 8u; i++) {
        let d = normalize(vec3f(f32(i & 1u), f32((i >> 1u) & 1u), f32(i >> 2u)) - 0.5);
        closed += density(p + d * 0.05) + density(p + d * 0.12) + density(p + d * 0.22);
    }
    textureStore(target_, id, vec4f(exp(-depth * 0.55 * u.trail.z), exp(-closed * 0.2), 0.0, 0.0));
}
`;

const fullscreen = /* wgsl */`
struct Varying { @builtin(position) position: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Varying {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Varying(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
`;

const sceneCode = common + matter + fullscreen + /* wgsl */`
@group(0) @binding(1) var trails: texture_3d<f32>;
@group(0) @binding(2) var light: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;

fn trailAt(p: vec3f) -> vec3f { return textureSampleLevel(trails, smp, uvw(p), 0.0).rgb; }
fn total(p: vec3f) -> f32 { return dot(trailAt(p), vec3f(1.0)); }

fn backdrop(rd: vec3f) -> vec3f {
    let halo = pow(max(dot(rd, u.forward.xyz), 0.0), 10.0);
    let tint = mix(vec3f(0.10, 0.13, 0.2), u.colors[1].rgb, 0.35);
    return tint * (0.012 + 0.07 * halo) * (1.0 + 0.6 * rd.y);
}

@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let ndc = vec2f(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
    let ro = u.camera.xyz;
    let rd = normalize(u.forward.xyz + (u.right.xyz * ndc.x * u.camera.w + u.up.xyz * ndc.y) * u.right.w);
    var color = vec3f(0.0);
    var through = 1.0;

    let a = (vec3f(-1.0) - ro) / rd;
    let b = (vec3f(1.0) - ro) / rd;
    let lo = min(a, b); let hi = max(a, b);
    let near = max(max(lo.x, max(lo.y, lo.z)), 0.0);
    let far = min(hi.x, min(hi.y, hi.z));

    if (far > near) {
        let dt = VOXEL * 1.1;
        let noise = fract(52.9829189 * fract(dot(in.position.xy, vec2f(0.06711056, 0.00583715)))
                          + (u.forward.w % 64.0) * 0.61803399);
        let halfway = normalize(u.sun.xyz - rd);
        var t = near + dt * noise;
        for (var i = 0; i < 260 && t < far && through > 0.015; i++) {
            let p = ro + rd * t;
            let trail = trailAt(p);
            let amount = solid(trail);
            if (amount < 0.004) { t += dt * 1.5; continue; }

            let e = VOXEL * 1.2;
            let g = vec3f(total(p + vec3f(e, 0, 0)) - total(p - vec3f(e, 0, 0)),
                          total(p + vec3f(0, e, 0)) - total(p - vec3f(0, e, 0)),
                          total(p + vec3f(0, 0, e)) - total(p - vec3f(0, 0, e)));
            let n = -g / max(length(g), 1e-4);
            let lit = textureSampleLevel(light, smp, uvw(p + n * VOXEL * 1.5), 0.0).rg;

            // Sharpened, so that species keep their colors where they touch
            let w = trail * trail;
            let share = w / max(w.x + w.y + w.z, 1e-5);
            let albedo = u.colors[0].rgb * share.x + u.colors[1].rgb * share.y + u.colors[2].rgb * share.z;

            let wrap = max(dot(n, u.sun.xyz) * 0.7 + 0.3, 0.0);
            let sheen = pow(max(dot(n, halfway), 0.0), 48.0);
            let rim = pow(1.0 - abs(dot(n, rd)), 3.0);
            let sky = mix(vec3f(0.10, 0.08, 0.09), vec3f(0.30, 0.42, 0.62), n.y * 0.5 + 0.5);
            var c = albedo * (vec3f(1.0, 0.9, 0.76) * 2.1 * wrap * lit.r + sky * lit.g * 0.42);
            c += vec3f(1.0, 0.92, 0.82) * sheen * lit.r * 0.9;
            c += (albedo + 0.05) * rim * lit.g * 0.3;

            // Nutrient pulses run outwards through the thickest veins
            let pulse = pow(0.5 + 0.5 * sin(length(p) * 13.0 - u.up.w * 2.2 + dot(share, vec3f(0.0, 2.1, 4.2))), 8.0);
            let core = smoothstep(3.0, 9.0, dot(trail, vec3f(1.0)));
            c += albedo * core * (0.05 + 1.6 * pulse) * u.rayDir.w;

            let alpha = 1.0 - exp(-amount * u.trail.z * dt * 55.0);
            color += through * alpha * c;
            through *= 1.0 - alpha;
            t += dt;
        }
    }
    // A spark at the pointer. The ray starts at the camera, so it is seen end on
    if (u.rayFrom.w > 0.0) {
        let d = length(cross(rd, u.rayDir.xyz));
        color += vec3f(1.0, 0.45, 0.15) * u.rayFrom.w * 0.00012 / (d * d + 0.00006);
    }
    return vec4f(color + backdrop(rd) * through, 1.0);
}
`;

const downCode = fullscreen + /* wgsl */`
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let px = 1.0 / vec2f(textureDimensions(source));
    var c = textureSampleLevel(source, smp, in.uv, 0.0).rgb * 4.0;
    for (var i = 0; i < 4; i++) {
        let o = vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0;
        c += textureSampleLevel(source, smp, in.uv + o * px, 0.0).rgb;
    }
    return vec4f(min(c / 8.0, vec3f(20.0)), 1.0);
}
`;

const upCode = fullscreen + /* wgsl */`
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let px = 1.0 / vec2f(textureDimensions(source));
    var c = vec3f(0.0);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
        c += textureSampleLevel(source, smp, in.uv + vec2f(f32(x), f32(y)) * px, 0.0).rgb
            * f32((2 - abs(x)) * (2 - abs(y)));
    } }
    return vec4f(c / 16.0, 1.0);
}
`;

const finalCode = common + fullscreen + /* wgsl */`
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var bloom: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
@fragment fn fs(in: Varying) -> @location(0) vec4f {
    let q = in.uv - 0.5;
    let shift = q * dot(q, q) * 0.006;
    var c = vec3f(textureSampleLevel(scene, smp, in.uv - shift, 0.0).r,
                  textureSampleLevel(scene, smp, in.uv, 0.0).g,
                  textureSampleLevel(scene, smp, in.uv + shift, 0.0).b);
    c += textureSampleLevel(bloom, smp, in.uv, 0.0).rgb * 0.045;
    c *= 1.0 - dot(q, q) * 0.9;
    c = max(mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, 1.12), vec3f(0.0)) * 0.72;
    c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14);     // ACES fit
    c = pow(clamp(c, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
    let grain = fract(sin(dot(in.position.xy + u.forward.w % 97.0, vec2f(12.9898, 78.233))) * 43758.5453);
    return vec4f(c + (grain - 0.5) * 0.018, 1.0);
}
`;

// ---------------------------------------------------------------- Camera, input and state

const camera = { yaw: 0.6, pitch: 0.3, distance: 3.1, wanted: 3.1, spin: 1 };
const pointer = { mode: null, x: 0, y: 0, burn: 0 };
const shape = { from: 0, to: 0, mix: 1, age: 0, auto: true };
let palette = 0, restart = true, basis = null;
let colors = PALETTES[0].map(c => [...c]);

function setShape(index) {
    if (index === shape.to) return;
    shape.from = shape.to; shape.to = index;
    shape.mix = 0; shape.age = 0;
}

function mutate() {
    const between = (a, b) => a + Math.random() * (b - a);
    params.sense.value = between(4, 10);
    params.angle.value = between(0.3, 1.1);
    params.turn.value = between(0.15, 0.7);
    params.speed.value = between(0.5, 1.4);
    params.rivalry.value = between(0.1, 1.6);
    params.decay.value = between(0.84, 0.94);
    palette = (palette + 1) % PALETTES.length;
}

canvas.addEventListener("mousedown", e => {
    pointer.mode = e.button === 2 || e.shiftKey ? "burn" : "orbit";
    pointer.x = e.clientX; pointer.y = e.clientY;
});
canvas.addEventListener("mouseup", () => { pointer.mode = null; });
canvas.addEventListener("blur", () => { pointer.mode = null; });
canvas.addEventListener("mousemove", e => {
    if (pointer.mode === "orbit") {
        camera.yaw -= (e.clientX - pointer.x) * 0.007;
        camera.pitch = Math.min(1.5, Math.max(-1.5, camera.pitch + (e.clientY - pointer.y) * 0.007));
        camera.spin = 0;
    }
    pointer.x = e.clientX; pointer.y = e.clientY;
});
canvas.addEventListener("wheel", e => {
    camera.wanted = Math.min(7, Math.max(1.3, camera.wanted * (1 - e.deltaY * 0.08)));
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key >= "1" && key <= String(SHAPES.length)) { shape.auto = false; setShape(Number(key) - 1); }
    else if (key === " ") mutate();
    else if (key === "a") { shape.auto = !shape.auto; shape.age = 0; }
    else if (key === "r") restart = true;
    else if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
});

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = v => { const l = Math.hypot(v[0], v[1], v[2]); return v.map(x => x / l); };

function update(dt) {
    camera.spin += ((pointer.mode ? 0 : 1) - camera.spin) * Math.min(1, dt * 0.8);
    camera.yaw += dt * 0.16 * camera.spin;
    camera.distance += (camera.wanted - camera.distance) * Math.min(1, dt * 7);
    const cp = Math.cos(camera.pitch);
    const out = [Math.sin(camera.yaw) * cp, Math.sin(camera.pitch), Math.cos(camera.yaw) * cp];
    const forward = out.map(x => -x), right = normalize(cross(forward, [0, 1, 0]));
    basis = { position: out.map(x => x * camera.distance), forward, right, up: cross(right, forward) };

    pointer.burn += ((pointer.mode === "burn" ? 1 : 0) - pointer.burn) * Math.min(1, dt * 9);
    if (pointer.burn < 0.01) pointer.burn = 0;

    shape.age += dt;
    shape.mix = Math.min(1, shape.mix + dt / MORPH_SECONDS);
    if (shape.auto && shape.age > SHAPE_SECONDS) setShape((shape.to + 1) % SHAPES.length);

    const k = Math.min(1, dt * 2);
    colors.forEach((c, i) => c.forEach((x, j) => { c[j] = x + (PALETTES[palette][i][j] - x) * k; }));
}

// ---------------------------------------------------------------- Main

async function main() {
    if (!navigator.gpu) throw new Error("Mycelium needs WebGPU: use `mgfx run`, not `mgfx render`");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const buffer = (size, usage) => device.createBuffer({ size, usage });
    const volume = size => device.createTexture({
        size: [size, size, size], format: "rgba16float", dimension: "3d",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    }).createView({ dimension: "3d" });
    const compute = (code, entryPoint) => device.createComputePipeline({
        layout: "auto", compute: { module: device.createShaderModule({ code }), entryPoint },
    });
    const render = (code, targetFormat, blend) => {
        const module = device.createShaderModule({ code });
        const target = blend ? { format: targetFormat, blend } : { format: targetFormat };
        return device.createRenderPipeline({
            layout: "auto",
            vertex: { module, entryPoint: "vs" },
            fragment: { module, entryPoint: "fs", targets: [target] },
            primitive: { topology: "triangle-list" },
        });
    };
    // Resources by binding number; an automatic layout has only the bindings a shader uses
    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource })),
    });

    const data = new Float32Array(13 * 4);
    const uniforms = { buffer: buffer(data.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST) };
    const agents = { buffer: buffer(AGENTS * 32, GPUBufferUsage.STORAGE) };
    const deposits = { buffer: buffer(N * N * N * 3 * 4, GPUBufferUsage.STORAGE) };
    const trails = [volume(N), volume(N)], light = volume(L);
    const smp = device.createSampler({
        magFilter: "linear", minFilter: "linear",
        addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge", addressModeW: "clamp-to-edge",
    });

    const HDR = "rgba16float";
    const add = { operation: "add", srcFactor: "one", dstFactor: "one" };
    const initPipeline = compute(agentCode, "init"), stepPipeline = compute(agentCode, "step");
    const trailPipeline = compute(trailCode, "main"), lightPipeline = compute(lightCode, "main");
    const scenePipeline = render(sceneCode, HDR), downPipeline = render(downCode, HDR);
    const upPipeline = render(upCode, HDR, { color: add, alpha: add }), finalPipeline = render(finalCode, format);

    const initGroup = group(initPipeline, { 0: uniforms, 1: agents });
    const stepGroups = trails.map(t => group(stepPipeline, { 0: uniforms, 1: agents, 2: deposits, 3: t, 4: smp }));
    const trailGroups = [0, 1].map(i => group(trailPipeline,
        { 0: uniforms, 1: deposits, 2: trails[i], 3: smp, 4: trails[1 - i] }));
    const lightGroups = trails.map(t => group(lightPipeline, { 0: uniforms, 1: t, 2: smp, 3: light }));
    const sceneGroups = trails.map(t => group(scenePipeline, { 0: uniforms, 1: t, 2: light, 3: smp }));

    // Everything that depends on the window's size
    let targets = null;
    function resize(width, height) {
        const w = Math.max(64, Math.round(width * params.quality.value));
        const h = Math.max(64, Math.round(height * params.quality.value));
        if (targets && targets.w === w && targets.h === h) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const textures = [];
        for (let i = 0; i <= BLOOM_LEVELS; i++) textures.push(device.createTexture({
            size: [Math.max(1, w >> i), Math.max(1, h >> i)], format: HDR,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }));
        const views = textures.map(t => t.createView());
        targets = {
            w, h, textures, views,
            down: views.slice(0, -1).map(v => group(downPipeline, { 0: v, 1: smp })),
            up: views.map(v => group(upPipeline, { 0: v, 1: smp })),
            final: group(finalPipeline, { 0: uniforms, 1: views[0], 2: views[1], 3: smp }),
        };
    }

    function dispatch(encoder, pipeline, bindings, x, y, z) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.dispatchWorkgroups(x, y, z);
        pass.end();
    }
    function draw(encoder, view, pipeline, bindings, loadOp = "clear") {
        const pass = encoder.beginRenderPass({ colorAttachments: [{
            view, loadOp, storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.draw(3);
        pass.end();
    }

    const sun = normalize([0.55, 0.75, 0.35]);
    let current = 0, due = 0, frameCount = 0, time = 0, last;

    function frame(ms) {
        const dt = last === undefined ? 1 / 60 : Math.min(0.05, Math.max(0, (ms - last) / 1000));
        last = ms;
        time += dt;
        update(dt);

        const surface = context.getCurrentTexture(), aspect = canvas.width / canvas.height;
        resize(surface.width || canvas.width, surface.height || canvas.height);

        const { position, forward, right, up } = basis, p = params;
        const nx = (pointer.x / canvas.width * 2 - 1) * aspect * TAN_HALF_FOV;
        const ny = (1 - pointer.y / canvas.height * 2) * TAN_HALF_FOV;
        const ray = normalize(forward.map((f, i) => f + right[i] * nx + up[i] * ny));
        const ease = shape.mix * shape.mix * (3 - 2 * shape.mix);
        data.set([
            ...position, aspect, ...right, TAN_HALF_FOV, ...up, time, ...forward, frameCount,
            ...position, pointer.burn, ...ray, p.glow.value,
            p.sense.value, p.angle.value, p.turn.value, p.speed.value,
            p.rivalry.value, p.decay.value, p.density.value, 0,
            shape.from, shape.to, ease, 0,
            ...colors[0], 0, ...colors[1], 0, ...colors[2], 0, ...sun, 0,
        ]);
        device.queue.writeBuffer(uniforms.buffer, 0, data);

        const encoder = device.createCommandEncoder();
        if (restart) dispatch(encoder, initPipeline, initGroup, AGENTS / 64, 1, 1);
        restart = false;

        // A fixed rate, so that growth does not depend on the display's refresh rate
        due = Math.min(2, due + dt * STEPS_PER_SECOND);
        for (; due >= 0.99; due = Math.max(0, due - 1)) {
            dispatch(encoder, stepPipeline, stepGroups[current], AGENTS / 64, 1, 1);
            dispatch(encoder, trailPipeline, trailGroups[current], N / 4, N / 4, N / 4);
            current = 1 - current;
        }
        dispatch(encoder, lightPipeline, lightGroups[current], L / 4, L / 4, L / 4);

        const { views } = targets;
        draw(encoder, views[0], scenePipeline, sceneGroups[current]);
        for (let i = 0; i < BLOOM_LEVELS; i++) draw(encoder, views[i + 1], downPipeline, targets.down[i]);
        for (let i = BLOOM_LEVELS; i > 1; i--) draw(encoder, views[i - 1], upPipeline, targets.up[i], "load");
        draw(encoder, surface.createView(), finalPipeline, targets.final);
        device.queue.submit([encoder.finish()]);

        frameCount++;
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Mycelium";
main().catch(e => console.error(e.message));
