export const pulseCount = 8;
export const bloomScale = 4;

const uniforms = /* wgsl */`
struct Uniforms {
    field: vec2f, time: f32, frame: f32,
    view: vec2f, glow: f32, foodGain: f32,
    pointer: vec4f,                      // x, y, pull, spin
    sensorAngle: f32, sensorDistance: f32, turn: f32, speed: f32,
    decay: f32, diffuse: f32, next: f32, previous: f32,
    palette: array<vec4f, 3>,
    background: vec4f,
    pulses: array<vec4f, ${pulseCount}>, // x, y, age, strength
    segments: vec4f,                     // count, stroke radius
}
@group(0) @binding(0) var<uniform> u: Uniforms;

// Squared, so the strongest species wins and mixtures do not wash out to white.
fn inkOf(t: vec3f) -> vec3f {
    let w = t * t;
    return (u.palette[0].rgb * w.x + u.palette[1].rgb * w.y + u.palette[2].rgb * w.z) / max(w.x + w.y + w.z, 1e-6);
}
fn ringAt(p: vec2f, pulse: vec4f) -> f32 {
    let off = (distance(p, pulse.xy) - pulse.z * 330.0) / 20.0;
    return pulse.w * exp(-off * off - pulse.z * 1.7);
}
`;

export const simulation = uniforms + /* wgsl */`
struct Agent { position: vec2f, heading: f32, species: u32 }
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> deposits: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read> trail: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> nextTrail: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> food: array<f32>;
@group(0) @binding(6) var<storage, read> segments: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> bloom: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> bloomTemp: array<vec4f>;

const tau = 6.2831853;

fn hash(seed: u32) -> u32 {
    let state = seed * 747796405u + 2891336453u;
    let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}
fn unit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }

fn cell(p: vec2f) -> u32 {
    let size = vec2i(u.field);
    let q = clamp(vec2i(p), vec2i(0), size - 1);
    return u32(q.y * size.x + q.x);
}
fn wrap(p: vec2f) -> vec2f { return p - floor(p / u.field) * u.field; }

@compute @workgroup_size(256)
fn seed(@builtin(global_invocation_id) id: vec3u) {
    let a = hash(id.x);
    let b = hash(a);
    let c = hash(b);
    let species = id.x % 3u;
    // A mixed drop of spores, each facing any way.
    let angle = unit(a) * tau;
    let radius = u.field.y * 0.42 * sqrt(unit(b));
    agents[id.x] = Agent(wrap(u.field * 0.5 + vec2f(cos(angle), sin(angle)) * radius), unit(c) * tau, species);
}

fn sense(p: vec2f, heading: f32, weights: vec3f) -> f32 {
    let i = cell(wrap(p + vec2f(cos(heading), sin(heading)) * u.sensorDistance));
    let t = trail[i].rgb;
    // A crowded trail loses its appeal, so the colony spreads instead of piling into one strand.
    return dot(t * exp(-t / 1.6), weights) + u.foodGain * food[i];
}

@compute @workgroup_size(256)
fn wander(@builtin(global_invocation_id) id: vec3u) {
    var agent = agents[id.x];
    let random = hash(id.x ^ hash(u32(u.frame)));
    var weights = vec3f(1.0, u.next, u.previous);
    if (agent.species == 1u) { weights = weights.zxy; }
    if (agent.species == 2u) { weights = weights.yzx; }

    let p = agent.position;
    let ahead = sense(p, agent.heading, weights);
    let left = sense(p, agent.heading - u.sensorAngle, weights);
    let right = sense(p, agent.heading + u.sensorAngle, weights);
    let amount = u.turn * (0.5 + unit(random));
    if (ahead < left && ahead < right) {
        agent.heading += select(-amount, amount, (random & 1u) == 1u);
    } else if (left > ahead) {
        agent.heading -= amount;
    } else if (right > ahead) {
        agent.heading += amount;
    }
    agent.heading += (unit(hash(random)) - 0.5) * 0.12;

    let onWord = smoothstep(0.75, 1.0, food[cell(p)]) * step(0.01, u.foodGain);
    let direction = vec2f(cos(agent.heading), sin(agent.heading));
    var velocity = direction * u.speed * (0.75 + 0.5 * unit(hash(id.x))) * (1.0 - 0.6 * onWord);

    for (var i = 0; i < ${pulseCount}; i++) {
        let pulse = u.pulses[i];
        if (pulse.w > 0.0) {
            let away = p - pulse.xy;
            velocity += away / max(length(away), 1.0) * ringAt(p, pulse) * 7.0 * (1.0 - 0.9 * onWord);
        }
    }
    let toPointer = u.pointer.xy - p;
    let reach = exp(-dot(toPointer, toPointer) / 24000.0);
    let inward = toPointer / max(length(toPointer), 12.0);
    velocity += reach * (inward * u.pointer.z + vec2f(-inward.y, inward.x) * u.pointer.w);

    agent.position = wrap(p + velocity);
    // A few spores drift off each step and start again somewhere else.
    let luck = hash(random ^ 0x9e3779b9u);
    if (unit(luck) < 0.0006) {
        agent.position = vec2f(unit(hash(luck)), unit(hash(luck + 1u))) * u.field;
    }
    agent.heading = agent.heading - floor(agent.heading / tau) * tau;
    agents[id.x] = agent;
    atomicAdd(&deposits[cell(agent.position) * 3u + agent.species], 1u);
}

@compute @workgroup_size(8, 8)
fn spread(@builtin(global_invocation_id) id: vec3u) {
    let size = vec2i(u.field);
    let p = vec2i(id.xy);
    if (any(p >= size)) { return; }
    var sum = vec4f(0.0);
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let q = (p + vec2i(x, y) + size) % size;
            sum += trail[q.y * size.x + q.x];
        }
    }
    let i = u32(p.y * size.x + p.x);
    let added = vec3f(
        f32(atomicExchange(&deposits[i * 3u], 0u)),
        f32(atomicExchange(&deposits[i * 3u + 1u], 0u)),
        f32(atomicExchange(&deposits[i * 3u + 2u], 0u)));
    let old = mix(trail[i], sum / 9.0, u.diffuse).rgb;
    // Scaled by the decay, so brightness does not depend on it.
    nextTrail[i] = vec4f(old * u.decay + min(added, vec3f(12.0)) * (1.0 - u.decay) * 0.55, 1.0);
}

// Runs only when the word changes: 1 on a stroke, falling away with distance.
@compute @workgroup_size(8, 8)
fn inscribe(@builtin(global_invocation_id) id: vec3u) {
    if (any(vec2f(id.xy) >= u.field)) { return; }
    let p = vec2f(id.xy) + 0.5;
    var nearest = 1e6;
    for (var i = 0u; i < u32(u.segments.x); i++) {
        let s = segments[i];
        let along = s.zw - s.xy;
        let t = clamp(dot(p - s.xy, along) / max(dot(along, along), 1e-4), 0.0, 1.0);
        nearest = min(nearest, distance(p, s.xy + along * t));
    }
    food[cell(p)] = exp(-max(0.0, nearest - u.segments.y) / 34.0);
}

fn bloomSize() -> vec2i { return vec2i(u.field) / ${bloomScale}; }

@compute @workgroup_size(8, 8)
fn shrink(@builtin(global_invocation_id) id: vec3u) {
    let size = bloomSize();
    let p = vec2i(id.xy);
    if (any(p >= size)) { return; }
    var sum = vec3f(0.0);
    for (var y = 0; y < ${bloomScale}; y++) {
        for (var x = 0; x < ${bloomScale}; x++) {
            let q = p * ${bloomScale} + vec2i(x, y);
            let t = trail[q.y * i32(u.field.x) + q.x].rgb;
            let total = min(dot(t, vec3f(1.0)), 2.5);
            sum += inkOf(t) * total * min(1.0, total * 0.5);
        }
    }
    bloom[p.y * size.x + p.x] = vec4f(sum / f32(${bloomScale * bloomScale}), 1.0);
}

@compute @workgroup_size(8, 8)
fn blurX(@builtin(global_invocation_id) id: vec3u) {
    let size = bloomSize();
    let p = vec2i(id.xy);
    if (any(p >= size)) { return; }
    var sum = vec4f(0.0);
    for (var k = -14; k <= 14; k++) {
        let x = clamp(p.x + k, 0, size.x - 1);
        sum += bloom[p.y * size.x + x] * exp(-f32(k * k) / 60.0);
    }
    bloomTemp[p.y * size.x + p.x] = sum / 13.7;
}

@compute @workgroup_size(8, 8)
fn blurY(@builtin(global_invocation_id) id: vec3u) {
    let size = bloomSize();
    let p = vec2i(id.xy);
    if (any(p >= size)) { return; }
    var sum = vec4f(0.0);
    for (var k = -14; k <= 14; k++) {
        let y = clamp(p.y + k, 0, size.y - 1);
        sum += bloomTemp[y * size.x + p.x] * exp(-f32(k * k) / 60.0);
    }
    bloom[p.y * size.x + p.x] = sum / 13.7;
}
`;

export const display = uniforms + /* wgsl */`
@group(0) @binding(1) var<storage, read> trail: array<vec4f>;
@group(0) @binding(2) var<storage, read> bloom: array<vec4f>;

struct Varyings { @builtin(position) position: vec4f, @location(0) uv: vec2f }

@vertex
fn vertex(@builtin(vertex_index) i: u32) -> Varyings {
    let corner = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Varyings(vec4f(corner * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), corner);
}

fn load(p: vec2i) -> vec3f {
    let size = vec2i(u.field);
    let q = clamp(p, vec2i(0), size - 1);
    return trail[q.y * size.x + q.x].rgb;
}
fn sampleTrail(p: vec2f) -> vec3f {
    let q = p - 0.5;
    let i = vec2i(floor(q));
    let f = fract(q);
    return mix(mix(load(i), load(i + vec2i(1, 0)), f.x), mix(load(i + vec2i(0, 1)), load(i + 1), f.x), f.y);
}
fn loadBloom(p: vec2i) -> vec3f {
    let size = vec2i(u.field) / ${bloomScale};
    let q = clamp(p, vec2i(0), size - 1);
    return bloom[q.y * size.x + q.x].rgb;
}
fn sampleBloom(p: vec2f) -> vec3f {
    let q = p / ${bloomScale}.0 - 0.5;
    let i = vec2i(floor(q));
    let f = fract(q);
    return mix(mix(loadBloom(i), loadBloom(i + vec2i(1, 0)), f.x), mix(loadBloom(i + vec2i(0, 1)), loadBloom(i + 1), f.x), f.y);
}
fn height(t: vec3f) -> f32 { return 1.0 - exp(-dot(t, vec3f(0.6))); }
fn film(x: vec3f) -> vec3f { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }

@fragment
fn fragment(in: Varyings) -> @location(0) vec4f {
    let p = (0.5 + (in.uv - 0.5) * u.view) * u.field;
    let t = sampleTrail(p);
    let h = height(t);
    let e = 1.2;
    let slope = vec2f(
        height(sampleTrail(p + vec2f(e, 0.0))) - height(sampleTrail(p - vec2f(e, 0.0))),
        height(sampleTrail(p + vec2f(0.0, e))) - height(sampleTrail(p - vec2f(0.0, e))));
    let normal = normalize(vec3f(-slope * 2.6, 1.0));

    // The trails are a landscape, lit by a low lamp that circles it slowly.
    let turn = u.time * 0.12 - 2.2;
    let lamp = normalize(vec3f(cos(turn), sin(turn), 0.75));
    var shade = 0.0;
    for (var i = 1; i <= 8; i++) {
        let reach = f32(i) * 2.2;
        shade = max(shade, height(load(vec2i(p + lamp.xy * reach))) - h - reach * 0.022);
    }
    let light = max(dot(normal, lamp), 0.0) * (1.0 - 0.75 * smoothstep(0.0, 0.5, shade));
    let shine = pow(max(dot(normal, normalize(lamp + vec3f(0.0, 0.0, 1.0))), 0.0), 60.0);

    let ink = inkOf(t);
    var color = u.background.rgb * (1.0 - 0.7 * smoothstep(0.0, 0.5, shade));
    color += ink * h * h * (0.22 + 1.5 * light);
    color += mix(ink, vec3f(1.0), 0.6) * shine * h * h * 0.55;
    color += mix(ink, vec3f(1.0), 0.12) * smoothstep(0.85, 1.0, h) * 0.3;

    var ring = 0.0;
    for (var i = 0; i < ${pulseCount}; i++) { ring += max(0.0, ringAt(p, u.pulses[i])); }
    color *= 1.0 + 2.2 * ring;
    color += sampleBloom(p) * u.glow * (0.3 + ring);

    let edge = in.uv - 0.5;
    color *= 1.0 - 1.1 * dot(edge, edge);
    // Dither hides banding in the dark water.
    let grain = fract(52.9829189 * fract(dot(in.position.xy, vec2f(0.06711056, 0.00583715)))) - 0.5;
    return vec4f(pow(film(color), vec3f(1.0 / 2.2)) + grain / 255.0, 1.0);
}
`;
