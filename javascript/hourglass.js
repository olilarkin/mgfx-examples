// Hourglass  ·  mgfx run javascript/hourglass.js --width 1200 --height 800
//
// 1 sand, 2 rice, 3 glass beads. F turns the glass, A toggles automatic turns,
// Space pauses, R refills. T switches between a trickle and the full opening.
// Hold the mouse button for slow motion. Scroll to zoom, M mutes, Tab opens the controls.
//
// One particle, one grain of sound. All the particles stay in the simulation
// through a turn. The only data travelling back from the GPU are landings.

window.title = "Hourglass";
const control = (name, value, min, max) => mgfx.param(name, { default: value, min, max });
const material = control("material", 0, 0, 2);
const opening = control("opening", 100, 0, 100);
const speed = control("speed", 1, 0.1, 2);
const zoom = control("zoom", 1, 1, 2.6);
const volume = control("volume", 0.65, 0, 1);
const pitch = control("pitch", 0, -24, 24);
const decay = control("decay", 1, 0.25, 2);
const grit = control("grit", 0.72, 0, 1);
const glassLevel = control("glass", 0.32, 0, 1);
const space = control("space", 0.14, 0, 1);
mgfx.params.visible = false;

let paused = false, muted = false, reset = true, automatic = true;
let panel = false, slow = false, rate = 1;
let orientation = 1, turning = 0, rest = 0;
let lower = 0;   // number last landed in the original lower bulb
function received() { return orientation > 0 ? lower : medium.count - lower; }
function flip() {
    if (!turning) turning = 1;
    paused = false;
}
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key.toLowerCase()) {
        case "1": case "2": case "3": material.value = Number(e.key)-1; break;
        case "t": opening.value = opening.value === 15 ? 100 : 15; break;
        case " ": paused = !paused; break;
        case "f": flip(); break;
        case "a": automatic = !automatic; break;
        case "m": muted = !muted; break;
        case "r": reset = true; paused = false; break;
        case "tab": panel = !panel; break;
    }
});
canvas.addEventListener("mousedown", e => {
    if (e.button === 0 && !panel) slow = true;
});
canvas.addEventListener("mouseup", () => { slow = false; });
canvas.addEventListener("mouseleave", () => { slow = false; });
canvas.addEventListener("wheel", e => {
    if (!panel) zoom.value = Math.max(1, Math.min(2.6, zoom.value * Math.exp(-0.06 * e.deltaY)));
});

// One unit is a sand grain diameter. The fillings occupy similar volumes.
// Rice is a capsule with a line segment of half-length arm * radius.
const materials = [
    { name: "Sand", count: 6144, radius: 0.50, spread: 0.05, arm: 0,
      neck: 1.65, drag: 0.041, friction: 0.09, bounce: 0.19 },
    { name: "Rice", count: 2304, radius: 0.51, spread: 0.04, arm: 1.28,
      neck: 2.14, drag: 0.055, friction: 0.12, bounce: 0.26 },
    { name: "Glass beads", count: 3584, radius: 0.66, spread: 0.025, arm: 0,
      neck: 1.96, drag: 0.026, friction: 0.065, bounce: 0.66 },
];
const names = materials.map(m => m.name);
const capacity = Math.max(...materials.map(m => m.count));
let medium = materials[0];
const HZ = 480, END = 106, HISTORY = 512;
const HIT = 7;   // floats in the WGSL Impact record
const STRIDE = 12; // floats in a Grain
const NX = 128, NY = 224;

const sliders = {
    Speed: speed, Zoom: zoom, Volume: volume, Pitch: pitch,
    Decay: decay, Grit: grit, Glass: glassLevel, Reverb: space,
};
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(12, 12, imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(canvas.width-24, 270), Math.min(canvas.height-24, 345), imgui.Cond.Once);
    if (imgui.begin("Hourglass", imgui.WindowFlags.NoSavedSettings)) {
        material.value = imgui.combo("Material", Math.round(material.value), names);
        imgui.progressBar(received()/medium.count, -1, 17, turning ? "Turning" : received()+" / "+medium.count+" grains");
        if (imgui.button(paused ? "Play" : "Pause")) paused = !paused;
        imgui.sameLine();
        if (imgui.button("Flip")) flip();
        imgui.sameLine();
        if (imgui.button("Refill")) { reset = true; paused = false; }
        imgui.sameLine();
        if (imgui.button("Hide [Tab]")) panel = false;
        automatic = imgui.checkbox("Auto flip", automatic);
        imgui.sameLine();
        muted = imgui.checkbox("Mute", muted);
        imgui.separator();
        opening.value = imgui.sliderInt("Opening", Math.round(opening.value), 0, 100);
        for (const [label, p] of Object.entries(sliders)) {
            p.value = imgui.sliderFloat(label, p.value, p.min, p.max);
        }
    }
    imgui.end();
});

function fill() {
    const { count, radius, spread, arm, neck } = medium;
    const particles = new Float32Array(count * STRIDE);
    const dx = radius*2.04, dy = radius*(1.8+2*arm);
    let i = 0;
    for (let row = 0; i < count; row++) {
        const y = dy*(row+1), q = Math.hypot(y,7)-7;
        const edge = neck + q*(1.06-0.0053*q) - radius*(1.6+arm);
        for (let x = ((row%2)*0.5-Math.floor(edge/dx))*dx; x <= edge && i < count; x += dx) {
            const r = radius + spread*(2*Math.random()-1);
            const a = (Math.random()-0.5)*Math.PI;
            const jitter = arm*(Math.random()-0.5);
            particles.set([x + (Math.random()-0.5)*0.18, -y+jitter, 0, 0, r, Math.random(), -1, 0,
                           r*arm*Math.sin(a), r*arm*Math.cos(a), 0, 0], i++ * STRIDE);
        }
    }
    return particles;
}

const common = /* wgsl */`
struct View {
    size: vec2f, scale: f32, time: f32,
    down: vec2f, lift: f32, material: f32,
    neck: f32, cellWidth: f32, drag: f32, friction: f32,
    bounce: f32, pinch: f32, interval: f32, pad: f32,
}
struct Grain {
    p: vec2f, v: vec2f, radius: f32, seed: f32, side: f32, heat: f32,
    arm: vec2f, spin: f32, pad: f32,
}
@group(0) @binding(0) var<uniform> u: View;
@group(0) @binding(1) var<storage, read> sand: array<Grain>;
const END = ${END}.0;
fn sq(x: f32) -> f32 { return x*x; }
fn radius(y: f32) -> f32 {
    let q = sqrt(y*y + 49.0) - 7.0;
    // Taper the adjustment away from the waist so the bulbs stay fixed.
    return u.neck + q * (1.06 - 0.0053*q) - u.pinch*sq(max(0.0, 1.0-q/7.0));
}
fn slope(y: f32) -> f32 {
    let d = sqrt(y*y + 49.0);
    let q = d - 7.0;
    return (1.06 - 0.0106*q + 2.0*u.pinch/7.0*max(0.0, 1.0-q/7.0)) * y/d;
}
`;

const physics = common + /* wgsl */`
// A linked list per cell. Rebuild it each tick, then all discs read the
// same snapshot and write their new positions to the other buffer.
struct Impact {
    tick: f32, seed: f32, x: f32, energy: f32,
    radius: f32, slip: f32, plate: f32,
}
struct Impacts {
    total: atomic<u32>, lower: atomic<i32>, tick: atomic<u32>, lastPass: atomic<u32>,
    history: array<Impact, ${HISTORY}>,
}
@group(0) @binding(2) var<storage, read_write> result: array<Grain>;
@group(0) @binding(3) var<storage, read_write> heads: array<atomic<i32>>;
@group(0) @binding(4) var<storage, read_write> links: array<i32>;
@group(0) @binding(5) var<storage, read_write> hits: Impacts;
const HZ = ${HZ}.0;

fn cell(p: vec2f) -> i32 {
    let c = vec2i(floor(p/u.cellWidth)) + vec2i(${NX/2}, ${NY/2});
    return c.x + ${NX}*c.y;
}
@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id: vec3u) {
    atomicStore(&heads[id.x], -1);
    if (id.x == 0u) { atomicAdd(&hits.tick, 1u); }
}
@compute @workgroup_size(64)
fn insert(@builtin(global_invocation_id) id: vec3u) {
    links[id.x] = atomicExchange(&heads[cell(sand[id.x].p)], i32(id.x));
}

// In a narrow neck a grain has to clear the throat before another
// can squeeze through. Give each passage a different clearance time.
fn passThroat(seed: f32) -> bool {
    if (u.interval == 0.0) { return true; }
    if (u.interval < 0.0) { return false; }
    let last = atomicLoad(&hits.lastPass);
    let tick = atomicLoad(&hits.tick);
    let wait = u.interval*(0.52+fract(23.0*seed));
    if (last != 0u && f32(tick-last) < wait) { return false; }
    return atomicCompareExchangeWeak(&hits.lastPass,last,tick).exchanged;
}

fn perp(p: vec2f) -> vec2f { return vec2f(-p.y,p.x); }

// Closest points on two non-intersecting capsule axes. One is an endpoint,
// the other its projection clamped to the length of the opposite grain.
fn nearest(p: vec2f, arm: vec2f) -> vec2f {
    return arm*clamp(dot(p,arm)/dot(arm,arm), -1.0, 1.0);
}
fn levers(d: vec2f, a: vec2f, b: vec2f) -> vec4f {
    let candidates = array<vec4f,4>(
        vec4f(a,nearest(d+a,b)), vec4f(-a,nearest(d-a,b)),
        vec4f(nearest(b-d,a),b), vec4f(nearest(-b-d,a),-b));
    var best = 1e6;
    var arms = vec4f(0);
    for (var k = 0; k < 4; k++) {
        let pair = candidates[k];
        let delta = d + pair.xy - pair.zw;
        if (dot(delta,delta) < best) {
            arms = pair;
            best = dot(delta,delta);
        }
    }
    return arms;
}

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) id: vec3u) {
    var g = sand[id.x];
    let rice = u.material == 1.0;
    let c = cell(g.p);
    var push = vec2f(0.0);
    var friction = vec2f(0.0);
    var contacts = 0.0;
    let side = select(-1.0,1.0,g.p.y >= 0.0);
    var torque = 0.0;
    let plate = abs(g.p.y) + abs(g.arm.y) + g.radius >= END;
    var landed = plate;
    var slip = abs(g.v.x);
    for (var row = -1; row <= 1; row++) {
        for (var col = -1; col <= 1; col++) {
            var j = atomicLoad(&heads[c + row*${NX} + col]);
            while (j != -1) {
                let b = sand[j];
                var d = g.p - b.p;
                var arms = vec4f(0);
                if (rice && dot(d,d) < u.cellWidth*u.cellWidth) {
                    arms = levers(d,g.arm,b.arm);
                    d += arms.xy - arms.zw;
                }
                let dd = dot(d, d);
                let gap = g.radius + b.radius;
                if (dd < gap*gap && dd > 1e-10) {
                    let dist = sqrt(dd);
                    let n = d / dist;
                    let dv = b.v - g.v + perp(arms.zw*b.spin - arms.xy*g.spin);
                    let tangent = perp(n);
                    let lever = vec2f(dot(arms.xy,tangent),dot(arms.zw,tangent));
                    let correction = 0.39*(gap-dist)*n/(1.0+1.3*dot(lever,lever));
                    let approach = dot(dv,n);
                    // Damp packed contacts. Rebound is reserved for a
                    // fast incoming particle, so the bed can settle.
                    let rebound = max(0.0,approach-0.17)*max(0.0,u.bounce-0.35);
                    let impulse = u.friction*dv + (0.08*approach+rebound)*n;
                    push += correction;
                    friction += impulse;
                    torque += dot(perp(arms.xy),correction+impulse);
                    contacts += 1.0;
                    if (b.side == side && side*(g.p.y-b.p.y) < 0.0) {
                        landed = true;
                        // Motion along the contact tangent makes a scrape.
                        slip = max(slip, abs(dot(dv,tangent)));
                    }
                }
                j = links[j];
            }
        }
    }

    // The receiving bed grows outwards from its end plate. Contacts within
    // the falling stream do not count, nor does bouncing on the same bed.
    g.heat *= 0.974;
    if (landed && side != g.side && abs(g.p.y) > 1.0) {
        let slot = atomicAdd(&hits.total, 1u) % ${HISTORY}u;
        let energy = min(1.0, length(g.v)*1.28);
        hits.history[slot] = Impact(f32(atomicLoad(&hits.tick)), g.seed, g.p.x*side, energy,
                                    g.radius, min(1.0, slip*1.65), select(0.0,1.0,plate));
        atomicAdd(&hits.lower, i32(side));
        g.side = side;
        g.heat = 0.4 + energy;
    }

    // Resolve overlaps and dissipate relative motion. Velocity is in
    // diameters per tick. Free flight is ballistic.
    var p = g.p + push;
    // Discs brushing one another in free fall shouldn't brake as if
    // they were packed in the bed. Vary air resistance across the stream.
    let airborne = smoothstep(-2.0,6.0,-g.p.y*g.side);
    let air = select(0.00025+0.0027*g.seed*g.seed, 0.00018+0.0008*g.seed, u.material==2.0);
    let drag = mix(u.drag*min(contacts,5.0),air,airborne);
    var v = (g.v + push + friction) * (1.0-drag);
    v += u.down * (540.0 / (HZ*HZ));
    let endY = END - g.radius - abs(g.arm.y);
    if (abs(p.y) > endY) {
        p.y = sign(p.y)*endY;
        if (v.y*p.y > 0.0) {
            torque -= g.arm.x*sign(p.y*g.arm.y)*v.y;
            v.y *= -u.bounce;
        }
        v.x *= 1.0 - 2.0*u.friction;
    }
    let normal = normalize(vec2f(sign(p.x), -slope(p.y)));
    let projection = dot(g.arm,normal);
    let outside = (abs(p.x) - radius(p.y))*abs(normal.x) + g.radius + abs(projection);
    if (outside > 0.0) {
        p -= outside*normal;
        let contact = max(0.0,dot(v,normal))*normal;
        torque -= sign(projection)*dot(perp(g.arm),contact);
        v = (1.0-u.drag)*(v - (1.0+u.bounce)*contact);
    }
    if (rice) {
        g.spin = clamp((g.spin+2.2*torque)*(0.998-0.048*min(contacts,6.0)), -0.28, 0.28);
        g.arm = normalize(g.arm+g.spin*perp(g.arm))*g.radius*${materials[1].arm};
    }
    if (abs(p.y) < 6.0) { v.x *= 1.0-1.75*u.friction; }
    g.v = v / max(1.0, length(v)/0.78);
    g.p = p + g.v;
    if (g.p.y*side <= 0.0 && !passThroat(g.seed)) {
        g.p.y = side*0.001;
        g.v.y = 0.0;
    }
    result[id.x] = g;
}
`;

const grains = common + /* wgsl */`
const EXTENT = vec2f(64,112);
struct Vertex {
    @builtin(position) p: vec4f,
    @location(0) uv: vec2f,
    @location(1) light: vec3f,
}
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Vertex {
    let g = sand[id];
    let corner = vec2f(f32(i & 1u), f32(i >> 1u))*2.0 - 1.0;
    let stretch = min(1.2, length(g.v)*2.4);
    var axis = normalize(g.v + vec2f(0.0, 1e-5));
    var uv = corner*1.18;
    var height = 1.0+stretch;
    if (u.material == 1.0) {
        axis = normalize(g.arm);
        uv.y += corner.y*${materials[1].arm};
        height = 1.0;
    } else if (u.material == 2.0) {
        axis = vec2f(0,1);
        height = 1.0+0.18*stretch;
    }
    let offset = g.radius * (uv.x*vec2f(axis.y,-axis.x) + uv.y*axis*height);
    let pos = (g.p + offset)/EXTENT;
    return Vertex(vec4f(pos.x,-pos.y,0,1), uv, vec3f(g.seed, g.heat, stretch));
}
@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    let seed = in.light.x;
    if (u.material == 1.0) {
        // A warm, slightly translucent kernel with tapered ends and a seam.
        let p = in.uv;
        let d = sq(p.x*(1.0+0.09*p.y*p.y)) + sq(max(0.0,abs(p.y)-${materials[1].arm}));
        let a = 1.0-smoothstep(0.84,1.34,d);
        let seam = exp(-sq((p.x+0.16)*7.0));
        let ivory = mix(vec3f(0.71,0.49,0.28),vec3f(1.4,1.29,1.0),seed);
        let c = ivory*(1.13-0.57*d-0.21*seam+0.35*in.light.z)+5.0*in.light.y;
        return vec4f(c*a,a);
    }
    let d = dot(in.uv,in.uv);
    let a = 1.0-smoothstep(0.85,1.38,d);
    let glint = max(0.0, 1.0-3.0*length(in.uv+vec2f(0.28,0.23)));
    if (u.material == 2.0) {
        // Catchlight on the near face, focused light on the opposite rim.
        let tint = mix(vec3f(0.02,0.21,0.52),vec3f(0.24,1.32,1.18),seed);
        let caustic = max(0.0,1.0-2.6*length(in.uv-vec2f(0.37,0.43)));
        let c = tint*(0.29+0.61*d+2.3*caustic+in.light.z) + 3.4*glint + 6.0*in.light.y;
        return vec4f(c*a,a);
    }
    let gold = mix(vec3f(0.42,0.12,0.01), vec3f(1.65,0.84,0.24), seed*seed);
    let c = gold*(1.13 - 0.48*d + in.light.z) + vec3f(1,0.81,0.42)*(0.94*glint + 12.0*in.light.y);
    return vec4f(c*a,a);
}
`;

const scene = common + /* wgsl */`
@group(0) @binding(2) var bed: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
const cool = vec3f(0.47,0.89,1.0);
const warm = vec3f(1.0,0.47,0.13);

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i&1u)*4.0-1.0, f32(i&2u)*2.0-1.0, 0, 1);
}
fn bell(x: f32) -> f32 { return exp(-x*x); }
fn spot(p: vec2f) -> f32 { return exp(-dot(p,p)); }
fn line(x: f32, width: f32) -> f32 {
    let soft = u.scale*0.56;
    return 1.0-smoothstep(width-soft, width+soft, abs(x));
}
fn hash(p: vec2f) -> f32 {
    var a = fract(vec3f(p.xyx)*vec3f(0.1031,0.1030,0.0973));
    a += dot(a, a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
}
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = smoothstep(vec2f(0),vec2f(1),fract(p));
    return mix(mix(hash(i),hash(i+vec2f(1,0)),f.x),
               mix(hash(i+vec2f(0,1)),hash(i+vec2f(1)),f.x),f.y);
}

// Out of focus lights and motes of dust drifting in a shaft of light.
fn dust(p: vec2f, spacing: f32, size: f32, speed: f32) -> vec3f {
    let t = u.time*speed;
    let q = (p+vec2f(t*0.36,t))/spacing;
    let id = floor(q);
    let seed = hash(id+32.0);
    let center = 0.2+0.6*vec2f(hash(id),hash(id-4.5));
    let d = (fract(q)-center)*spacing + vec2f(sin(t*0.4+seed*47.0),0.0);
    let r = size * (0.25 + 0.75*hash(id-15.0));
    let b = length(d)/r;
    let color = mix(warm,cool,smoothstep(0.35,0.55,seed));
    let iris = (0.9+0.36*b*b)*(1.0-smoothstep(0.4,1.5,b));
    return color * iris * pow(hash(id-1.6),4.0);
}

fn room(p: vec2f) -> vec3f {
    let beam = p.x-0.48*p.y;
    let sky = spot((p+vec2f(114,95))/vec2f(128,164));
    var light = vec3f(0.0018,0.004,0.009);
    let shaft = noise(vec2f(beam*0.025,p.y*0.002))+0.24*noise(vec2f(beam*0.21,3));
    light += vec3f(0.01,0.135,0.185)*sky*(0.34+0.64*shaft);
    light += vec3f(0.005,0.022,0.039)*spot((p-vec2f(62,-10))/vec2f(67,112));
    light += warm*0.056*spot((p-vec2f(155,76))/vec2f(71,55));
    light += 0.075*dust(p+25.0,68.0,10.5,0.0) + 0.17*dust(p,41.0,4.2,0.12);
    light += 0.28*dust(p,18.0,0.77,1.5) + 0.74*dust(p-15.0,11.0,0.38,2.3);
    return light*(1.0-0.65*spot(p/vec2f(83,67)));
}

fn table(p: vec2f) -> vec3f {
    let streak = noise(p*vec2f(0.031,1.1))+0.6*noise(p*vec2f(0.18,2.5));
    var c = cool * (0.018 + 0.18*bell((p.x+114.0)/65.0)) + warm*0.11*bell((p.x-117.0)/46.0);
    c *= (0.36+0.72*streak) * (1.0-smoothstep(89.0,156.0,p.y));
    let shadow = spot(vec2f(p.x/92.0, (p.y-118.0)/10.0));
    c *= 1.0-0.97*shadow;
    let bounce = abs(p.x)-73.0;
    c += warm*0.16*bell(bounce/22.0)*bell((p.y-113.0)/4.0)*streak;
    c += cool*0.09*bell((p.x+93.0)/37.0)*bell((p.y-109.0)/1.8);
    return c;
}

// A cylindrical brass surface reflects two banks of lights and the
// darker room between them. Use a wider lobe for the brushed metal.
fn brass(x: f32) -> vec3f {
    let key = bell((x+0.55)*6.5)+0.33*bell((x+0.83)*14.0);
    let fill = bell((x-0.71)*9.0)+0.22*bell((x-0.34)*4.0);
    let stripe = bell((x+0.64)*43.0)+0.36*bell((x+0.46)*60.0);
    let edge = bell((abs(x)-0.966)*37.0);
    return vec3f(0.058,0.022,0.007) + vec3f(1,0.58,0.21)*(0.68*key + 0.95*fill + 1.3*edge) +
           vec3f(1,0.87,0.59)*stripe*2.2 + vec3f(0.18,0.20,0.21)*bell((x+0.95)*9.0);
}

// Turned rims, recessed grooves and a knurled band around each end.
fn endplate(p: vec2f, background: vec3f) -> vec3f {
    let x = p.x/69.0;
    let arc = sqrt(max(0.0,1.0-x*x));
    let front = abs(p.y)-104.0-3.6*arc;
    let y = front-7.0;
    let grain = hash(floor(p*4.0));
    let edge = abs(y);
    let stripe = line(edge-4.6,0.47);
    let lip = line(edge-6.25,0.61);
    let rim = line(edge-3.25,0.46);
    let cut = line(edge-4.05,0.24)+line(edge-5.42,0.27);
    let inset = line(y,2.7);
    let flute = sin(asin(clamp(x,-1.0,1.0))*276.0);
    let finish = 0.68 + 0.32*grain;
    let polish = mix(brass(-x),brass(x),0.5+0.5*u.down.y);
    var metal = polish*finish;
    metal *= 0.56 + 0.78*lip + 0.68*rim + 1.12*stripe;
    metal *= 1.0-0.93*cut;
    let dark = vec3f(0.006,0.011,0.014) + polish*(0.10+0.055*flute);
    metal = mix(metal,dark*finish,inset);
    metal += vec3f(1,0.73,0.35)*(line(y+6.58,0.17)+line(y+3.54,0.14)+line(y-4.38,0.16))*0.78;
    let extent = 68.7 - 1.3*inset - 1.15*cut - max(0.0,edge-6.1);
    let alpha = line(p.x,extent)*line(y,7.0);
    let back = line(p.x,68.0)*line(abs(p.y)-104.0,3.66*arc);
    let seat = mix(vec3f(0.014,0.008,0.004), polish*0.36, smoothstep(54.0,67.0,abs(p.x)));
    return mix(mix(background,seat,back*smoothstep(54.0,56.0,abs(p.x))),metal,alpha);
}

fn sampleBed(p: vec2f) -> vec4f {
    return textureSampleLevel(bed,smp,0.5 + p/vec2f(128,224),0);
}

// Treat the cross section as a thin shell of revolution. The profile
// derivative tilts both the reflections and the apparent edge thickness.
fn crystal(p: vec2f, q: vec2f, background: vec3f) -> vec3f {
    let r = radius(p.y);
    let grad = slope(p.y);
    let norm = inverseSqrt(1.0+grad*grad);
    let edge = (r-abs(p.x))*norm;
    let thickness = 1.82;
    if (edge < -thickness-0.7 || abs(p.y) > 108.0) { return background; }
    let x = clamp(p.x/(r+thickness/norm),-1.0,1.0);
    let z = sqrt(max(0.0,1.0-x*x));
    let nx = (x*u.down.y+grad*u.down.x)*norm;
    let ny = (x*u.down.x-grad*u.down.y)*norm;
    let fresnel = pow(1.0-z*norm,3.0);
    let height = abs(p.y);
    let shoulder = smoothstep(5.0,53.0,height);

    // Refract the back wall and the contents by different amounts.
    let back = room(vec2f(-q.x*1.4+nx*44.0, q.y*0.86+ny*43.0));
    var c = back * vec3f(0.55,0.77,0.87) + vec3f(0.008,0.019,0.023)*z;
    let bend = vec2f(p.x*(1.0-0.048*z*z),p.y + 1.3*grad*z - sign(p.y)*1.8*z*smoothstep(91.0,108.0,height));
    let s = sampleBed(bend);
    let sx = vec2f(u.down.y,-u.down.x);
    let above = 0.25 * (sampleBed(bend-1.3*u.down).a+sampleBed(bend-4.1*u.down).a
                 +sampleBed(bend-3.0*u.down+sx).a+sampleBed(bend-6.0*u.down-sx).a);
    let top = sq(1.0-above);
    let key = bell((nx+0.49)*2.8);
    let rimLight = bell((nx-0.89)*12.0);
    let light = vec3f(0.37,0.105,0.028) + vec3f(0.79,0.77,0.58)*key + warm*0.98*rimLight;
    let shade = select(vec3f(0.23,0.15,0.09),vec3f(0.09,0.23,0.37),u.material==2.0);
    let other = shade + vec3f(0.59,0.61,0.65)*key + cool*rimLight;
    let lighting = select(other,light,u.material==0.0);
    let rimColor = select(warm,cool,u.material==2.0);
    var grains = s.rgb*(lighting + vec3f(2.6,2.0,1.25)*top);
    grains += s.a*rimColor*0.8*bell(height/12.0);
    c = c*(1.0-s.a) + grains;
    c *= 1.0-0.92*smoothstep(94.0,108.0,height);
    c += vec3f(0.002,0.006,0.01)*z*z;
    c += rimColor*0.2*bell(height/6.0);

    // Long studio lights on the front, narrower secondary reflections
    // on the far surface. Their paths pinch together at the waist.
    let left = nx + 0.72 + 0.12*ny;
    let right = nx - 0.86 - 0.055*ny;
    let window = bell(left*18.0) * (0.09 + 1.45*bell((ny+0.42)*6.5));
    let strip = bell((left+0.064)*78.0) + 0.34*bell((left-0.104)*130.0);
    let rim = bell(right*47.0)+0.18*bell((right+0.08)*16.0);
    c += cool * (window + strip*0.54) * (0.09+0.91*shoulder);
    c += vec3f(1,0.74,0.49)*rim*(0.08+0.53*sq(1.0-ny));
    c += cool*0.045*bell((nx-0.44)*12.0);
    c += vec3f(1.0,0.85,0.55)*0.85*bell((nx+0.21)*19.0)*bell((ny+0.65)*24.0);
    c += vec3f(0.22,0.39,0.43)*bell((height-100.5-2.3*z)*1.2)*z;
    let glaze = mix(cool,vec3f(1,0.73,0.39),smoothstep(-0.6,0.7,nx));
    let bounce = sampleBed(vec2f(-p.x*0.81,p.y*0.95)).rgb;
    c = mix(c,glaze*0.19+0.3*bounce,0.7*fresnel);
    c += glaze * (0.13*bell((edge-1.75)*2.3)+0.66*bell((edge-0.52)*4.5));
    let border = vec3f(0.01,0.04,0.06) + 0.28*bounce + glaze*(0.56*bell((edge+0.19)*4.0)
                 + (1.1+1.0*sin(height*0.16+nx))*line(edge+1.25,0.22));
    c = mix(c,border,1.0-smoothstep(-0.2,0.06,edge));
    return mix(background,c,smoothstep(-thickness-u.scale*0.5,-thickness+u.scale*0.5,edge));
}

@fragment fn fs(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let pos = (pixel.xy - 0.5*u.size)*u.scale;
    let q = pos + vec2f(0,u.lift);
    let p = vec2f(dot(q,vec2f(u.down.y,-u.down.x)),dot(q,u.down));
    var c = room(pos);
    if (pos.y > 88.0) {
        c = mix(c,table(pos),smoothstep(88.0,106.0,pos.y));
        let reflection = vec2f(pos.x,242.6-pos.y) + vec2f(2.5,0.9)*(hash(floor(pos*vec2f(0.5,2.0)))-0.5);
        let weight = 0.27*exp(-0.074*max(0.0,pos.y-120.0))*(1.0-abs(u.down.x));
        c += weight*endplate(reflection,vec3f(0));
    }
    c = crystal(p,q,c);
    if (u.interval < 0.0 && abs(p.y) < 2.0) {
        let cap = brass(p.x/3.4) + warm*0.24*line(abs(p.y)-0.96,0.18);
        c = mix(c,cap,line(p.x,3.4)*line(p.y,1.2));
    }
    if (abs(p.y)>99.0) { c = endplate(p,c); }
    let vignette = 1.0-0.42*smoothstep(89.0,232.0,length(pos));
    return vec4f(c*vignette,1);
}
`;

// Scatter a little of the strongest light across the image before
// compressing the highlights for display.
const lens = /* wgsl */`
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var frame: texture_2d<f32>;
@group(0) @binding(2) var small: texture_2d<f32>;
@group(0) @binding(3) var medium: texture_2d<f32>;
@group(0) @binding(4) var wide: texture_2d<f32>;
struct Vertex { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Vertex {
    let p = vec2f(f32(i&1u)*2.0,f32(i&2u));
    return Vertex(vec4f(2.0*p-1.0,0,1),vec2f(p.x,1.0-p.y));
}
@fragment fn down(in: Vertex) -> @location(0) vec4f {
    let p = in.uv;
    let d = 0.91 / vec2f(textureDimensions(frame));
    let e = vec2f(-d.x,d.y);
    return 0.25*(textureSampleLevel(frame,smp,p+d,0)+textureSampleLevel(frame,smp,p-d,0)
                +textureSampleLevel(frame,smp,p+e,0)+textureSampleLevel(frame,smp,p-e,0));
}
@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    let p = in.uv;
    let bloom = 0.08*textureSampleLevel(small,smp,p,0).rgb
              + 0.09*textureSampleLevel(medium,smp,p,0).rgb
              + 0.14*textureSampleLevel(wide,smp,p,0).rgb;
    let c = textureSampleLevel(frame,smp,p,0).rgb + bloom;
    let grain = fract(52.982*fract(dot(in.pos.xy,vec2f(0.06711,0.005837))));
    return vec4f(pow(1.0-exp(-c),vec3f(0.49)) + (grain-0.5)*0.017,1);
}
`;

// Each hit excites two contact modes and the vessel. Schedule the voices
// from the simulation ticks so several impacts can fall between frames.
const worklet = `
const vessel = [287, 673, 1268, 2355];
const radians = 2*Math.PI / sampleRate;
const rand = (lo,hi) => lo+(hi-lo)*Math.random();

class Pour extends AudioWorkletProcessor {
    constructor() {
        super();
        this.voices = [];
        this.noise = Float32Array.from({length:32768}, () => 2*Math.random()-1);
        this.lines = [0,1,2,3].map(() => new Float32Array(4096));
        this.clock = this.write = 0;
        this.lastTick = this.lastStart = 0;
        this.gain = this.level = this.space = 0;
        this.port.onmessage = ({data}) => {
            this.level = data.level;
            this.space = data.space;
            const b = data.batch;
            if (!b) return;

            // Continue on the audio clock across GPU readbacks. Allow a
            // little headroom for uneven message delivery, and re-anchor
            // after a pause or refill. Never quantize a batch to one onset.
            const step = sampleRate / data.hz;
            const expected = this.clock + 0.012*sampleRate;
            const predicted = this.lastStart + (b[0]-this.lastTick)*step;
            const drift = predicted-expected;
            const start = b[0] <= this.lastTick || Math.abs(drift)>sampleRate*0.025
                ? expected : Math.max(this.clock, expected+0.92*drift);
            this.lastTick = b[0];
            this.lastStart = start;
            // A few milliseconds of spread separate near-simultaneous strikes.
            const spread = Math.min(step,0.004*sampleRate) + 0.006*sampleRate;
            for (let i = 0; i < b.length; i += ${HIT}) {
                const offset = start-this.clock+(b[i]-b[0])*step;
                const scatter = Math.random()*spread;
                this.strike(Math.round(offset+scatter), b[i+1], b[i+2], b[i+3], b[i+4], b[i+5], b[i+6], data);
            }
        };
    }

    strike(wait, seed, x, speed, radius, slip, plate, data) {
        const pan = 0.94*x/(1.6+Math.abs(x)) + rand(-0.06,0.06);
        const force = speed*(1-0.5*slip);
        const pitch = data.pitch*rand(0.9,1.1);
        const decay = data.decay*sampleRate*rand(0.78,1.22);
        let hz, ratio, ring, rub, cutoff, knock, scrape, taps, gap, loss, level;
        if (data.kind === 1) {
            // Rice. A hollow knock, sometimes followed by the other end.
            hz = (580+980*seed+330*force)*0.51/radius;
            ratio = rand(1.8,2.9);
            ring = 0.0045+0.006*force;
            rub = 0.024+0.05*slip;
            cutoff = 0.15+0.26*seed;
            knock = 0.46+0.56*force;
            scrape = 0.38+0.92*slip;
            taps = Math.random() < 0.25+0.53*slip ? 1 : 0;
            gap = rand(0.003,0.019);
            loss = rand(0.24,0.71);
            level = 0.42;
        } else if (data.kind === 2) {
            // Beads. A hard attack and two much more persistent,
            // inharmonic modes. Only a light trace of rolling noise.
            hz = (1010+1850*seed+405*force)*0.66/radius;
            ratio = rand(1.51,2.68);
            ring = 0.006+0.049*force*force;
            rub = 0.012+0.021*slip;
            cutoff = 0.49;
            knock = 0.51+0.49*force;
            scrape = 0.24+0.48*slip;
            taps = Math.floor(rand(0,4)*speed);
            gap = rand(0.005,0.022);
            loss = rand(0.32,0.66);
            level = 0.17;
        } else {
            // Sand. Most grains disappear into the bed with a soft
            // rustle. Let the occasional hard grain stand out.
            const size = 10*(radius-0.45);
            hz = (540+810*force)*(0.8+0.37*seed)/(0.64+size*size);
            ratio = rand(2.45,3.95);
            ring = 0.003+0.005*size;
            rub = 0.072+0.09*slip;
            cutoff = 0.073+0.32*(1-size);
            knock = (0.32+0.64*force)*rand(0.13,0.93);
            scrape = 0.38+0.81*slip;
            taps = Math.random()<force*0.5 ? 1 : 0;
            gap = rand(0.0015,0.009);
            loss = rand(0.12,0.36);
            level = 0.32*(0.65+0.65*size);
        }

        // Randomize the contact face independently of the particle.
        // Its size stays the same on the return trip through the neck.
        level *= (0.23+speed*speed)*rand(0.52,1.41);
        const w = Math.min(2.45,radians*hz*pitch);
        const h = Math.min(2.92,w*ratio);
        const d = Math.exp(-6/(decay*(ring+0.01*plate)));
        const e = Math.exp(-6/(decay*(ring*rand(0.38,0.93)+0.005*plate)));
        const mode = vessel[Math.floor(Math.random()*vessel.length)];
        const g = Math.min(2.6,radians*mode*data.pitch*(1-0.07*data.fill));
        const bowl = (0.084+plate*0.091)*(1-0.5*data.fill);
        const f = Math.exp(-6/(decay*bowl));
        this.voices.push({
            wait, left: Math.round(decay*(Math.max(ring,rub,bowl)+taps*gap)),
            l: level*Math.sqrt(1-pan), r: level*Math.sqrt(1+pan),
            a: 2*d*Math.cos(w), b: d*d, y: 0, z: 0, low: 0.78*knock*Math.sin(w),
            c: 2*e*Math.cos(h), d: e*e, u: 0, v: 0, high: rand(0.26,0.66)*knock*Math.sin(h),
            m: 2*f*Math.cos(g), n: f*f, p: 0, q: 0,
            glass: data.glass*(0.57+0.79*plate)*force*Math.sin(g),
            offset: Math.floor(Math.random()*32768), grit: data.grit*scrape,
            fade: Math.exp(-4.6/(rub*decay)), friction: 0,
            onset: 1, attack: Math.exp(-1/(sampleRate*rand(0.0005,0.0065))),
            taps: taps+1, gap: decay*gap, next: 0, hit: 1, loss,
            fast: 0, slow: 0, cutoff,
        });
    }

    renderGrain(s, l, r) {
        const start = Math.min(s.wait,l.length), end = Math.min(l.length,start+s.left);
        let {y,z,u,v,p,q,offset,friction,fast,slow,hit,next,gap,taps,onset} = s;
        const {a,b,c,d,m,n,low,high,glass,grit,cutoff,fade,attack} = s;
        const left = s.l, right = s.r;
        const stop = start+s.left;
        for (let i = start; i < end; i++) {
            const noise = this.noise[offset++ & 32767];
            if (taps && --next <= 0) {
                taps--;
                y += hit*low;
                u += hit*high;
                p += hit*glass;
                friction += hit*grit;
                next = gap*(1+0.38*noise);
                gap *= 0.77;
                hit *= s.loss;
            }
            fast += cutoff*(noise-fast);
            slow += 0.019*(fast-slow);
            friction *= fade;
            onset *= attack;
            // Band-limited friction sits between the two filter cutoffs.
            let t = y+u+p+(fast-slow)*friction*(1-onset);
            if (stop-i < 64) t *= (stop-i)/64;
            l[i] += t*left;
            r[i] += t*right;

            // Each pair holds the current and previous samples of a
            // damped resonator. Only a new contact adds energy.
            const body = a*y-b*z;
            z = y; y = body;
            const edge = c*u-d*v;
            v = u; u = edge;
            const bowl = m*p-n*q;
            q = p; p = bowl;
        }
        s.wait -= start;
        s.left -= end-start;
        s.y = y; s.z = z; s.u = u; s.v = v; s.p = p; s.q = q;
        s.offset = offset; s.friction = friction; s.fast = fast; s.slow = slow;
        s.taps = taps; s.onset = onset;
        s.hit = hit; s.next = next; s.gap = gap;
    }

    process(inputs, outputs) {
        const [l,r] = outputs[0];
        const n = l.length, voices = this.voices;
        this.clock += n;
        let active = 0;
        for (let j = 0; j < voices.length; j++) {
            const v = voices[j];
            this.renderGrain(v,l,r);
            if (v.left > 0) voices[active++] = v;
        }
        voices.length = active;

        // Keep the early reflections quiet and short by default. Raising
        // Reverb brings up the return and lengthens the tail together.
        const [a,b,c,d] = this.lines;
        let w = this.write;
        const feedback = 0.28 + 0.61*this.space;
        const wet = 0.46*this.space, delta = (this.level-this.gain)/n;
        for (let i = 0; i < n; i++) {
            const p = a[(w-1559)&4095], q = b[(w-2161)&4095];
            const s = c[(w-2731)&4095], t = d[(w-3253)&4095];
            const mix = (p+q+s+t)*0.5;
            a[w] = l[i]+feedback*(p-mix);
            b[w] = r[i]+feedback*(q-mix);
            c[w] = -r[i]+feedback*(s-mix);
            d[w] = l[i]+feedback*(t-mix);
            w = (w+1)&4095;
            const gain = this.gain += delta;
            l[i] = gain*Math.tanh(l[i]+wet*(p+s));
            r[i] = gain*Math.tanh(r[i]+wet*(q+t));
        }
        this.write = w;
        return true;
    }
}
registerProcessor("hourglass", Pour);
`;

let audio, synth;
async function startAudio() {
    audio = new AudioContext();
    const url = URL.createObjectURL(new Blob([worklet], { type: "application/javascript" }));
    try {
        await audio.audioWorklet.addModule(url);
    } finally {
        URL.revokeObjectURL(url);
    }
    synth = new AudioWorkletNode(audio, "hourglass", { numberOfInputs: 0, outputChannelCount: [2] });
    synth.connect(audio.destination);
    await audio.resume();
}

let lastLevel = -1, lastSpace = -1;
function play(batch, fill) {
    if (!synth || audio.currentTime <= 0) return;
    const level = muted ? 0 : volume.value;
    if (!batch && level === lastLevel && space.value === lastSpace) return;
    lastLevel = level;
    lastSpace = space.value;
    synth.port.postMessage({
        batch, fill, kind: Math.round(material.value), level, space: space.value, decay: decay.value, grit: grit.value,
        hz: HZ * rate, pitch: 2 ** (pitch.value/12), glass: glassLevel.value,
    });
}

async function main() {
    if (!navigator.gpu) throw new Error("Hourglass needs WebGPU. Use mgfx run javascript/hourglass.js");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const buffer = (size, usage) => ({ buffer: device.createBuffer({ size, usage }) });
    const uniforms = buffer(64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const sand = [0, 1].map(() => buffer(capacity * STRIDE * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST));
    const heads = buffer(NX * NY * 4, GPUBufferUsage.STORAGE);
    const links = buffer(capacity * 4, GPUBufferUsage.STORAGE);
    const bytes = 16 + HISTORY * HIT * 4;
    const hits = buffer(bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST);
    const readback = [0, 1, 2].map(() => buffer(bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST).buffer);

    const shader = code => device.createShaderModule({ code });
    function group(pipe, ...resources) {
        return device.createBindGroup({
            layout: pipe.getBindGroupLayout(0),
            entries: resources.map((resource, binding) => ({ resource, binding })).filter(e => e.resource),
        });
    }
    const solver = shader(physics);
    function kernel(entryPoint, sets, count) {
        const pipe = device.createComputePipeline({ layout: "auto", compute: { module: solver, entryPoint } });
        const groups = sets.map(set => group(pipe, ...set));
        return (pass, index = 0) => {
            pass.setPipeline(pipe);
            pass.setBindGroup(0, groups[index]);
            pass.dispatchWorkgroups((count || medium.count) / 64);
        };
    }
    const clear = kernel("clear", [[null, null, null, heads, null, hits]], NX * NY);
    const insert = kernel("insert", sand.map(b => [uniforms, b, null, heads, links]));
    const step = kernel("step", sand.map((b, i) => [uniforms, b, sand[1-i], heads, links, hits]));

    function pipeline(code, target, topology = "triangle-list", fragment = "fs") {
        const module = shader(code);
        return device.createRenderPipeline({
            layout: "auto", vertex: { module, entryPoint: "vs" },
            fragment: { module, entryPoint: fragment, targets: [target] }, primitive: { topology },
        });
    }
    const bed = device.createTexture({
        size: [512, 896], format: "rgba16float",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }).createView();
    const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    const over = { operation: "add", srcFactor: "one", dstFactor: "one-minus-src-alpha" };
    const discs = pipeline(grains, { format: "rgba16float", blend: { color: over, alpha: over } }, "triangle-strip");
    const discGroups = sand.map(b => group(discs, uniforms, b));
    const glass = pipeline(scene, { format: "rgba16float" });
    const glassGroup = group(glass, uniforms, null, bed, linear);
    const down = pipeline(lens, { format: "rgba16float" }, "triangle-list", "down");
    const finish = pipeline(lens, { format });
    let targets;
    function resize(w, h) {
        if (targets && targets.w === w && targets.h === h) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const textures = Array.from({length: 6}, (_,i) => device.createTexture({
            size: [Math.max(1,w>>i), Math.max(1,h>>i)], format: "rgba16float",
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }));
        const views = textures.map(t => t.createView());
        targets = {
            w, h, textures, views,
            pyramid: views.slice(0,-1).map(v => group(down, linear, v)),
            final: group(finish, linear, views[0], views[2], views[4], views[5]),
        };
    }
    function draw(encoder, view, pipe, bindings, vertices = 3, instances = 1) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{
            view, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 },
        }] });
        pass.setPipeline(pipe);
        pass.setBindGroup(0, bindings);
        pass.draw(vertices, instances);
        pass.end();
    }

    // Consecutive snapshots overlap. The serial number lets a delayed map
    // catch up without sounding any grain twice.
    let epoch = 0, total = 0, lastTick = 0, previous;
    async function read(from, generation) {
        await from.mapAsync(GPUMapMode.READ);
        try {
            if (generation !== epoch || reset || medium !== materials[Math.round(material.value)]) return;
            const data = from.getMappedRange();
            const header = new Uint32Array(data, 0, 4);
            if (header[2] <= lastTick) return;
            lastTick = header[2];
            if (header[0] <= total) return;
            const records = new Float32Array(data, 16);
            const batch = [];
            for (let i = Math.max(total, header[0] - HISTORY); i < header[0]; i++) {
                const j = i % HISTORY * HIT;
                for (let k = 0; k < HIT; k++) batch.push(records[j+k]);
            }
            lower = header[1];
            total = header[0];
            play(batch, received() / medium.count);
        } finally {
            from.unmap();
        }
    }

    let last, time = 0, debt = 0, current = 0, mag = 1;
    function frame(ms) {
        const dt = last === undefined ? 1/60 : Math.min(0.05, Math.max(0, (ms - last) * 0.001));
        last = ms;
        const kind = Math.round(material.value);
        if (reset || medium !== materials[kind]) {
            medium = materials[kind];
            epoch++;
            current = total = lower = lastTick = turning = rest = time = debt = 0;
            orientation = 1;
            previous = null;
            device.queue.writeBuffer(sand[0].buffer, 0, fill());
            device.queue.writeBuffer(hits.buffer, 0, new Uint32Array(4));
            reset = false;
        }
        // Map the previous frame's copy. No wait on the frame being drawn.
        if (previous) read(previous, epoch).catch(e => console.error("Hourglass readback", String(e)));
        previous = null;
        play();
        rate += (speed.value * (slow ? 0.075 : 1) - rate) * (1 - Math.exp(-dt*10));
        const elapsed = paused ? 0 : dt * rate;
        time += elapsed;
        debt += elapsed * HZ;
        const steps = Math.floor(debt);
        debt -= steps;
        if (turning) {
            turning = Math.max(0, turning - elapsed/1.3);
            if (!turning) orientation *= -1;
        }
        const empty = received() === medium.count;
        rest = empty && !turning ? rest + elapsed : 0;
        if (!paused && automatic && rest > 1.4) flip();
        const angle = turning ? Math.PI * (1 - turning*turning*(3 - 2*turning)) : 0;
        const sin = Math.sin(angle)*orientation, cos = Math.cos(angle)*orientation;
        const output = context.getCurrentTexture();
        const w = output.width || canvas.width, h = output.height || canvas.height;
        resize(w,h);
        mag += (zoom.value - mag) * (1 - Math.exp(-dt * 6));
        // Lift the glass clear of the table and keep the corners in view
        // during a turn, including on portrait displays.
        const lift = Math.min(17, 50*Math.abs(sin));
        const scale = Math.max((282+2*lift)/h, (160+130*Math.abs(sin))/w) / mag;
        const aperture = opening.value / 100;
        // Leave room for one grain at the narrow end. Meter crossings
        // in simulation ticks there, then fade the wait to zero at full width.
        const pinch = (medium.neck - 1.1*(medium.radius+medium.spread)) * (1-aperture**1.5);
        const interval = aperture === 0 ? -1 : HZ*(1-aperture**4)/(0.45+160*aperture**3);
        const cellWidth = 2*(medium.radius+medium.spread)*(1+medium.arm);
        device.queue.writeBuffer(uniforms.buffer, 0, new Float32Array([
            w,h,scale,time, sin,cos,lift,kind, medium.neck,cellWidth,medium.drag,medium.friction,
            medium.bounce,pinch,interval,0,
        ]));

        const cmd = device.createCommandEncoder();
        if (steps) {
            const pass = cmd.beginComputePass();
            for (let i = 0; i < steps; i++) {
                clear(pass);
                insert(pass, current);
                step(pass, current);
                current = 1-current;
            }
            pass.end();
            previous = readback.find(b => b.mapState === "unmapped");
            if (previous) cmd.copyBufferToBuffer(hits.buffer, 0, previous, 0, bytes);
        }
        draw(cmd, bed, discs, discGroups[current], 4, medium.count);
        draw(cmd, targets.views[0], glass, glassGroup);
        targets.pyramid.forEach((bind,i) => draw(cmd, targets.views[i+1], down, bind));
        draw(cmd, output.createView(), finish, targets.final);
        device.queue.submit([cmd.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

startAudio().catch(e => console.warn("Hourglass audio unavailable", String(e)));
main().catch(e => console.error(e.message));
