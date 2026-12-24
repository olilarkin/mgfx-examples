// Pelagia — a bloom of luminous jellyfish
// mgfx run examples/webgpu_js_demo/pelagia.js --width 1280 --height 800
//
// Drag to turn the nearest jellyfish, scroll to zoom, click to send a pulse.
// 1–3 change the pigments, Space pauses, R resets the view, Tab shows the sliders.
//
// Each tentacle is a chain of equal-length segments. A WebGPU workgroup integrates
// the direction field along one chain with a parallel prefix sum. The same points
// support both hair-thin tentacles and the folded membranes of the oral arms.
// Draw the two sides of the bell separately, with the arms and threads between
// them. A half-resolution background keeps the other six animals out of focus.

const ARMS = 8, THREADS = 128, POINTS = 256;
const BLOOM = 6;
const school = [ // screen position, relative size, inclination in radians
    [ 0.10,  0.25, 1.00,  0.60],
    [-0.68,  0.34, 0.32,  0.34],
    [ 0.73, -0.45, 0.39, -0.42],
    [-0.43,  0.75, 0.14, -0.28],
    [ 0.83,  0.61, 0.16,  0.57],
    [-0.86, -0.65, 0.18, -0.28],
    [ 0.47, -0.84, 0.13,  0.30],
];
const pigments = [ // canals, tissue, iridescent fringe (linear light)
    [1.00, 0.245, 0.032,  0.72, 0.028, 0.115, 0.055, 0.71, 1.00],
    [0.08, 1.00, 0.80,    0.04, 0.25, 1.00,   0.69, 0.27, 1.00],
    [1.00, 0.55, 0.12,    0.65, 0.04, 0.72,   0.79, 0.26, 1.00],
];
const speed = mgfx.param("speed", { default: 1, min: 0, max: 2.5 });
const current = mgfx.param("current", { default: 1, min: 0, max: 2 });
const glow = mgfx.param("glow", { default: 1, min: 0, max: 3 });
const plankton = mgfx.param("plankton", { default: 1, min: 0, max: 2 });
mgfx.params.visible = false;

const common = /* wgsl */`
const TAU = 6.283185307;
const ARMS = ${ARMS}u;
const THREADS = ${THREADS}u;
const POINTS = ${POINTS}u;
struct Uniforms {
    frame: vec4f,     // time, aspect, pixels per unit, time since flash
    camera: vec4f,    // yaw, pitch, zoom, current
    hot: vec4f,       // w = bloom intensity
    silk: vec4f,      // w = plankton density
    edge: vec4f,      // w = pulse strength
    school: array<vec4f, ${school.length}>,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

fn hash(x: f32) -> f32 {
    var n = u32(x) * 747796405u + 2891336453u;
    n = ((n >> ((n >> 28u) + 4u)) ^ n) * 277803737u;
    return f32((n >> 22u) ^ n) * 2.3283064e-10;
}
fn turn(p: vec2f, a: f32) -> vec2f {
    return p * cos(a) + vec2f(-p.y, p.x) * sin(a);
}
fn sq(x: f32) -> f32 { return x * x; }
fn pulse(s: f32) -> f32 {
    return u.edge.w * exp(-sq((s - u.frame.w * 1.65) * 3.7));
}
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let v = fract(p);
    let f = v * v * (3.0 - 2.0 * v);
    let k = 65536.0 + i.x + i.y * 173.0;
    return mix(mix(hash(k), hash(k + 1.0), f.x),
               mix(hash(k + 173.0), hash(k + 174.0), f.x), f.y);
}
`;

const anatomy = common + /* wgsl */`
struct Animal {
    center: vec2f,
    size: f32,
    tilt: f32,
    spin: f32,
    pitch: f32,
    t: f32,
    beat: f32,
    light: f32,
}
fn animal(id: u32) -> Animal {
    let def = u.school[id];
    let main = id == 0u;
    let t = u.frame.x * (1.21 - def.z * 0.21) + f32(id) * 7.4;
    let beat = t * 2.32 - 0.9;
    // Stand the nearest animal more upright as the window gets narrower.
    let portrait = 1.0-smoothstep(0.52,1.24,u.frame.y);
    let tilt = def.w * select(1.0, 1.0-0.63*portrait, main) + 0.10 * sin(0.72*t);
    let pitch = -0.35 + 0.16 * sin(0.51*t) + select(0.0, u.camera.y, main);
    let spin = 0.24*t + select(0.0, u.camera.x, main);
    let size = def.z * select(1.0-0.35*portrait, min(1.0, 1.18*u.frame.y) * u.camera.z, main);
    var center = vec2f(def.x * min(u.frame.y, select(2.12, 1.65, main)), def.y) * 2.0;
    center += vec2f(sin(0.41*t), sin(0.68*t)) * select(0.18, 0.105, main);
    center.y += select(0.0, 0.24*portrait, main);
    center += turn(vec2f(0.0, size * 0.084 * sin(beat - 0.3)), -tilt);
    return Animal(center, size, tilt, spin, pitch, t, beat, select(0.46*size, 1.0, main));
}
fn orient(p: vec3f, j: Animal) -> vec3f {
    let xz = turn(p.xz, j.spin);
    let yz = turn(vec2f(p.y, xz.y), j.pitch);
    return vec3f(turn(vec2f(xz.x, yz.x), -j.tilt), yz.y);
}
fn project(p: vec3f, j: Animal) -> vec4f {
    let w = 1.0 - p.z * 0.14;
    return vec4f((j.center * w + p.xy * j.size) / vec2f(2.0*u.frame.y, 2.0), w*0.5, w);
}

// A contraction travels from the apex to the scalloped margin. The outer
// tentacles use this exact surface at v = 1 as their attachment point.
fn bell(a: f32, v: f32, j: Animal) -> vec3f {
    let phi = v * 1.88;
    let margin = pow(v, 6.0);
    let lobe = cos(16.0*a + 0.36*sin(3.0*a + j.t));
    let fold = sin(48.0*a + 1.6*sin(8.0*a + 12.0*v - j.t));
    let beat = sin(j.beat - 1.7*v);
    let wave = sin(3.0*a + j.t) + 0.47*sin(7.0*a - 1.45*j.t);
    let r = sin(phi) * (1.12 + 0.105*beat*v - 0.065*margin
          + 0.023*wave*v + 0.018*lobe*v*v + margin*(0.027*lobe + 0.014*fold));
    let h = (0.88 - 0.09*beat)*cos(phi) + 0.085*wave*v*v
          - margin*(0.056*lobe + 0.015*fold + 0.083*beat);
    return vec3f(r*cos(a), h, r*sin(a));
}
`;

const streamers = anatomy + /* wgsl */`
@group(0) @binding(1) var<storage, read_write> paths: array<vec4f>;
var<workgroup> chain: array<vec3f, POINTS>;

@compute @workgroup_size(${POINTS})
fn integrate(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) i: u32) {
    let j = animal(group.y);
    let k = group.x;
    let arm = k < ARMS;
    let seed = f32(k + 341u*group.y);
    let a = select((f32(k)-f32(ARMS)+0.5) / f32(THREADS), f32(k)/f32(ARMS), arm) * TAU;
    let dir = vec2f(cos(a), sin(a));
    let root = select(bell(a, 1.0, j), vec3f(0.22*dir.x, 0.32, 0.22*dir.y), arm);
    let reach = select(2.3 + 3.4 * hash(seed), 2.45 + 0.90*hash(seed), arm);
    let ds = reach / f32(POINTS-1u);
    let s = f32(i) * ds;
    let phase = 6.28 * hash(seed+925.0);
    let lag = j.t - s * 1.08;

    // Sweeping current, a radial response to each jet, and a smaller corkscrew
    // motion. Neighbours see almost the same flow but have different lengths.
    let flow = vec2f(0.53*sin(1.17*lag - 0.45*s + 0.63*dir.x),
                     0.36*cos(1.24*lag - 0.72*s + 0.65*dir.y));
    let jet = 0.23 * sin(j.beat - 1.95*s + 0.32*sin(a*3.0));
    let helix = turn(dir, -s*2.74 + j.t*0.82 + 0.50*sin(4.0*s+a));
    let curl = vec2f(cos(phase + 4.3*lag), sin(phase + 4.8*lag));
    var lateral = u.camera.w * (flow + 0.085*curl) + dir * jet;
    if (arm) {
        lateral = lateral*0.68 + 0.34*helix + 0.052*dir;
    } else {
        lateral += 0.27*helix - dir * (0.27*exp(-s*0.68) + 0.21*sin(phase)*sin(s));
    }
    let step = normalize(vec3f(lateral.x, -1.0, lateral.y)) * ds;
    // The inclusive scan starts at the root. All lanes finish reading the
    // previous step before any lane overwrites its own partial sum.
    chain[i] = select(step, root, i == 0u);
    for (var offset = 1u; offset < POINTS; offset *= 2u) {
        workgroupBarrier();
        var delta = vec3f(0.0);
        if (i >= offset) { delta = chain[i-offset]; }
        workgroupBarrier();
        chain[i] += delta;
    }
    let index = (group.y*(ARMS+THREADS) + k)*POINTS + i;
    paths[index] = vec4f(chain[i], s);
}
`;

const SLICES = 640, RINGS = 96, PLEATS = 32;
const tissues = anatomy + /* wgsl */`
@group(0) @binding(1) var<storage, read> paths: array<vec4f>;

struct Surface {
    @builtin(position) clip: vec4f,
    @location(0) pos: vec3f,
    @location(1) uv: vec2f,
    @location(2) state: vec3f,   // time, attenuation, distance along the animal
    @location(3) normal: vec3f,
}
@vertex fn dome(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Surface {
    let j = animal(id);
    let a = TAU * f32(i % ${SLICES+1}u) / ${SLICES}.0;
    let v = max(0.0001, f32(i / ${SLICES+1}u) / ${RINGS}.0);
    let p = bell(a,v,j);
    let da = bell(a+0.002,v,j) - p;
    let dv = bell(a,v+0.002,j) - p;
    let n = orient(normalize(cross(da,dv)), j);
    let world = orient(p,j);
    return Surface(project(world,j), world, vec2f(a,v), vec3f(j.t,j.light,v), n);
}
fn line(d: f32, width: f32) -> f32 {
    let aa = max(0.0001, fwidth(d));
    return (1.0-smoothstep(width-aa*0.55, width+aa*0.55, abs(d))) * min(1.0, 2.2*width/aa);
}

// Tiny fluorescent cells on the exumbrella. The lattice is in tissue space,
// so it stretches with the dome and stays put as the animal turns.
fn cells(p: vec2f) -> f32 {
    let coord = floor(p);
    let seed = 7000.0 + coord.x + 181.0*coord.y;
    let r = hash(seed);
    let d = length(fract(p) - 0.2 - 0.6*vec2f(hash(seed+431.0),hash(seed+975.0)));
    let w = 0.025 + 0.16*pow(r, 7.0);
    return line(d, w) * (0.3+2.0*r*r);
}

@fragment fn skin(in: Surface, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let a = in.uv.x;
    let v = in.uv.y;
    let t = in.state.x;
    let n = normalize(in.normal);
    let view = normalize(vec3f(0.0,0.0,7.14)-in.pos);
    let fresnel = pow(1.0-clamp(abs(dot(n,view)),0.0,1.0), 2.6);
    let light = normalize(vec3f(-0.44,0.83,0.34));
    let diffuse = 0.5+0.5*dot(n,light);
    let gleam = pow(max(0.0,dot(reflect(-view,n),light)), 15.0);
    let flash = pulse(v);

    let radius = sin(v*1.88);
    let waviness = sin(11.0*v + 3.0*a - 0.4*t) + 0.28*cos(32.0*v - a*5.0)
                 + 0.099*sin(68.0*v + 16.0*a);
    let longitude = a + 0.024*waviness + 0.012*cos(a*7.0 + v*8.0);
    let q = longitude * 16.0 / TAU;
    let x = fract(q+0.5)-0.5;
    let branch = abs(x) - (0.29+0.021*sin(22.0*v+4.0*a))*smoothstep(0.29,0.74,v);
    let fine = abs(branch) - 0.119*smoothstep(0.56,0.89,v);
    let primary = line(x, 0.008+0.009*v) + 0.26*exp(-abs(x)*15.0);
    let fork = line(branch,0.008) + 0.78*line(fine,0.005);
    let veins = smoothstep(0.03,0.21,v) * (primary + fork*smoothstep(0.29,0.54,v));
    let mottling = noise(vec2f(q*4.0, v*16.0));
    let rays = 0.5+0.5*cos(6.28318*q + 1.3*mottling);
    let petal = pow(rays, 1.5) * exp(-sq((v-0.45)*4.1));
    let pleat = sq(cos(a*96.0+3.0*sin(a*16.0+v*12.0)));
    let rim = line(1.0-v,0.005+0.004*pleat) + 0.28*line(v-0.977,0.002)
            + 0.27*pleat*smoothstep(0.944,1.0,v);
    let dots = cells(vec2f(q*6.0,v*26.0)) * smoothstep(0.16,0.52,v);
    let sparks = smoothstep(0.65,1.0,v) * cells(vec2f(q*14.0,v*65.0));
    let glow = 0.62 + 0.38*sin(t*2.32 - 7.0*v + 0.42*sin(5.0*a));
    let shell = mix(u.silk.rgb, u.hot.rgb, 0.25 + 0.65*mottling);
    let tint = mix(u.edge.rgb, vec3f(0.85,0.73,1.0), 0.5+0.5*sin(12.0*dot(view,n)+v*4.0));
    let lit = (0.19+0.69*diffuse)*mix(0.55,1.0,glow);
    var c = shell * (0.035 + 0.19*mottling + 0.71*petal) * lit;
    c += u.hot.rgb * (0.26+0.77*glow) * (veins*0.82 + 0.86*dots + 1.1*sparks);
    c += tint * (0.23*fresnel + 0.38*gleam) * (0.46 + rays*0.54);
    c += u.edge.rgb * fresnel * (0.49+diffuse) * (0.36+0.64*radius);
    c += mix(u.hot.rgb,vec3f(1.0,0.8,0.58),0.38) * rim * (1.1+0.8*glow);
    c += flash * (tint+0.3) * (veins+0.4*dots+0.3);
    let alpha = 0.12 + 0.36*fresnel + 0.08*mottling + 0.19*petal + 0.17*rim;
    let attenuation = in.state.y * select(0.54,1.0,front);
    let scattered = mix(vec3f(0.5,0.93,1.15),vec3f(1.0),in.state.y);
    return vec4f(c * attenuation * scattered, alpha*sqrt(attenuation));
}

@vertex fn membrane(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Surface {
    let j = animal(id/ARMS);
    let arm = id%ARMS;
    let row = i / ${PLEATS+1}u;
    let p = paths[(id/ARMS * (THREADS+ARMS) + arm)*POINTS + row];
    let v = f32(row)/f32(POINTS-1u);
    let x = 2.0*f32(i % ${PLEATS+1}u)/${PLEATS}.0 - 1.0;
    let seed = f32(arm)*TAU/f32(ARMS);
    let s = p.w;
    let phi = seed + 4.7*s - 1.17*j.t + 0.47*sin(6.0*s + 2.0*seed);
    let flounce = 26.0*s - 2.1*j.t + 2.6*x + 1.27*sin(9.0*s + seed);
    let lace = 0.72*sin(flounce) + 0.28*cos(2.35*flounce - 6.0*x);
    let ripple = 0.093*sin(89.0*s-4.0*j.t+3.0*lace+3.0*x);
    let width = (0.24 + 0.050*sin(8.0*s+seed) + 0.033*cos(17.0*s-seed))
              * (1.0 - 0.41*v) * smoothstep(0.0,0.24,1.0-v) * (0.48+0.52*smoothstep(0.0,0.16,v));
    let offset = turn(vec2f(x*(1.0+0.17*lace+ripple*x*x),0.76*lace*x*x) * width, phi);
    let world = orient(p.xyz + vec3f(offset.x, -0.047*cos(flounce)*x*x, offset.y), j);
    return Surface(project(world,j),world,vec2f(x,v),vec3f(j.t,j.light,s+0.39),vec3f(0.0));
}
@fragment fn frill(in: Surface) -> @location(0) vec4f {
    let n = normalize(cross(dpdx(in.pos),dpdy(in.pos)));
    let edge = pow(1.0-abs(n.z), 2.1);
    let diffuse = abs(dot(n,normalize(vec3f(-0.4,0.8,0.3))));
    let x = in.uv.x;
    let v = in.uv.y;
    let s = in.state.z;
    let hem = line(1.0-abs(x),0.042);
    let vein = line(x,0.033) + 0.41*line(abs(x)-0.07,0.013);
    let ribs = 0.5+0.5*cos(121.0*s + 5.1*x + 1.6*sin(x*7.0+s*10.0));
    let specks = cells(vec2f(x*9.0,s*48.0)) * smoothstep(0.31,1.0,abs(x));
    let shade = 0.15+0.85*smoothstep(-0.47,0.40,in.pos.z);
    let tint = mix(u.silk.rgb,u.hot.rgb,0.32+0.30*cos(s*5.1+x));
    let base = (0.083 + 0.26*diffuse + 0.18*ribs*abs(x) + 0.46*edge);
    var c = tint * base + u.hot.rgb*(0.66*vein + 0.82*hem + 0.88*specks);
    c += u.edge.rgb * (0.14*edge + 0.61*hem*diffuse + 0.065*pow(diffuse,6.0));
    c += pulse(s) * (u.edge.rgb+0.15) * (0.35+hem+vein);
    let fade = in.state.y * (1.0-0.64*v);
    return vec4f(c * shade * fade, (0.47+0.12*edge)*sqrt(fade));
}

struct Thread {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec4f,
}
@vertex fn filament(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Thread {
    let j = animal(id/THREADS);
    let k = id%THREADS;
    let start = (id/THREADS*(THREADS+ARMS) + ARMS + k)*POINTS;
    let row = i/2u;
    let p = paths[start+row];
    let forward = paths[start+min(POINTS-1u,row+1u)].xyz;
    let back = paths[start+max(1u,row)-1u].xyz;
    let tangent = orient(forward-back,j).xy;
    let normal = vec2f(-tangent.y,tangent.x) / max(0.00001,length(tangent));
    let world = orient(p.xyz,j);
    let v = f32(row)/f32(POINTS-1u);
    let x = f32(i%2u)*2.0-1.0;
    let seed = hash(f32(k)+163.0);
    let w = (0.0013 + 0.0047*pow(seed,4.0)) * (1.0 - 0.85*v);
    let width = max(w, 0.84/(u.frame.z*j.size));
    let pos = project(world+vec3f(normal*x*width,0.0),j);
    let light = 0.24 + 0.76*smoothstep(-0.7,0.68,world.z);
    let fade = light * j.light * (w/width) * (1.0-v*v);
    let color = mix(u.hot.rgb, u.edge.rgb, smoothstep(0.47,0.93,hash(f32(k))));
    let stream = 0.5+0.5*cos(9.7*p.w-3.2*j.t+seed*91.0);
    let c = color * (0.54+0.82*seed+0.65*pow(stream,16.0)) + pulse(p.w+1.0)*(u.edge.rgb+0.4)*2.0;
    return Thread(pos, vec2f(x,p.w+seed), vec4f(c*fade,0.28*fade));
}
@fragment fn hair(in: Thread) -> @location(0) vec4f {
    let beads = 0.86 + 0.14*sin(in.uv.y*113.0);
    return in.color * (1.0-sq(in.uv.x)) * beads;
}
`;

// The water and the more distant animals share a soft focal plane. Nearer
// plankton is drawn as instanced discs with a wider blur on either side of focus.
const ocean = common + /* wgsl */`
@vertex fn mote(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Particle {
    let f = f32(id)*8.0;
    let t = u.frame.x;
    let z = hash(f+1.0);
    let speed = 0.02+z*z*0.066;
    let a = TAU*hash(f+2.0);
    let drift = vec2f(0.05*sin(0.53*t+a),0.027*cos(0.47*t+a));
    let origin = vec2f(hash(f+3.0),hash(f+4.0))*2.0-1.0;
    var center = origin*vec2f(2.1,1.04) + drift;
    center.y = 2.08*(fract((center.y-speed*t)*0.481+0.5)-0.5);
    center.x += 0.083*sin(t*0.36+a+center.y) - 0.16*z*sin(u.camera.x);
    let bokeh = pow(abs(z-0.46)*1.87, 7.0);
    let r = 0.0012 + 0.0026*hash(f+7.0) + 0.037*bokeh;
    let corner = array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),
                                vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[i];
    let clip = vec4f((center + r*corner)/vec2f(u.frame.y,1.0),0.1,1.0);
    let light = (0.035 + 0.89*pow(hash(f+5.0), 7.0)) * (0.59+0.41*cos(t*1.4+a));
    let c = mix(vec3f(0.15,0.69,1.0),u.hot.rgb,smoothstep(0.78,1.0,hash(f+6.0)));
    return Particle(clip,corner,vec4f(c*light*u.silk.w/(1.0+30.0*bokeh), bokeh));
}
struct Particle {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec4f,
}
@fragment fn dust(in: Particle) -> @location(0) vec4f {
    let d = dot(in.uv,in.uv);
    let spot = mix(exp(-4.6*d), 1.0-smoothstep(0.48,1.0,d), smoothstep(0.0,0.13,in.color.w));
    return vec4f(spot*in.color.rgb,0.0);
}
`;

const screen = /* wgsl */`
struct Quad {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
}
@vertex fn quad(@builtin(vertex_index) i: u32) -> Quad {
    let uv = vec2f(f32((i<<1u)&2u), f32(i&2u));
    return Quad(vec4f(uv*vec2f(2.0,-2.0)+vec2f(-1.0,1.0),0.5,1.0),uv);
}
`;
const optics = common + screen + /* wgsl */`
@fragment fn sea(in: Quad) -> @location(0) vec4f {
    let p = (in.uv-0.5)*vec2f(2.0*u.frame.y,2.0);
    let t = u.frame.x * 0.14;
    let source = vec2f(-0.81+0.17*sin(t), -1.91);
    let ray = p-source;
    let r = length(ray);
    let az = atan2(ray.x,ray.y);
    var shafts = 0.0;
    var amp = 1.0;
    var scale = 6.0;
    for (var k=0; k<5; k++) {
        shafts += amp*noise(vec2f(az*scale+t*0.6, t+scale));
        amp *= 0.65;
        scale *= 2.37;
    }
    let caustic = noise(vec2f(az*83.0-t, t*0.9));
    let mist = 0.32*noise(p*2.4+t*0.66) + 0.17*noise(p*6.0-t);
    let depth = exp(-r*1.86 + mist);
    let shaftsLight = (0.16+sq(shafts)*0.53+0.27*caustic)*depth;
    let horizon = vec3f(0.0009,0.003,0.011) + vec3f(0.001,0.006,0.019)*(1.0-p.y);
    var c = horizon + vec3f(0.019,0.53,0.76)*shaftsLight;
    c += vec3f(0.011,0.11,0.205)*exp(-dot(p,p)*1.14) * (0.19+mist);
    return vec4f(c,1.0);
}

@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var bloom: texture_2d<f32>;
fn sampleAt(uv: vec2f) -> vec3f { return textureSampleLevel(src,smp,uv,0.0).rgb; }

@fragment fn shrink(in: Quad) -> @location(0) vec4f {
    let d = 0.65/vec2f(textureDimensions(src));
    let e = vec2f(d.x,-d.y);
    let p = in.uv;
    let c = sampleAt(p+d)+sampleAt(p-d)+sampleAt(p+e)+sampleAt(p-e);
    return vec4f(c*0.25, 1.0);
}
@fragment fn expand(in: Quad) -> @location(0) vec4f {
    let d = 1.0/vec2f(textureDimensions(src));
    let p = in.uv;
    let x = vec2f(d.x,0.0);
    let y = vec2f(0.0,d.y);
    let c = 4.0*sampleAt(p) + 2.0*(sampleAt(p+x)+sampleAt(p-x)+sampleAt(p+y)+sampleAt(p-y))
          + sampleAt(p+x+y)+sampleAt(p-x-y)+sampleAt(p+x-y)+sampleAt(p-x+y);
    return vec4f(c/16.0,1.0);
}
@fragment fn expose(in: Quad) -> @location(0) vec4f {
    let p = in.uv-0.5;
    let fringe = p*dot(p,p)*0.004;
    var c = vec3f(sampleAt(in.uv+fringe).r,sampleAt(in.uv).g,sampleAt(in.uv-fringe).b);
    c += u.hot.w*0.062*textureSampleLevel(bloom,smp,in.uv,0.0).rgb;
    c *= 1.02-1.30*dot(p,p);
    c = c*(2.51*c+0.03)/(c*(2.43*c+0.59)+0.14);
    c = pow(clamp(c,vec3f(0.0),vec3f(1.0)),vec3f(1.0/2.2));
    let grain = hash(in.clip.x + floor(in.clip.y)*4096.0)-0.5;
    return vec4f(c+0.022*grain,1.0);
}
`;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const view = { yaw: 0, pitch: 0, zoom: 1 };
const goal = { ...view };
let drag, paused = false, time = 0, flash = -6, strength = 0.46, palette = 0;
const color = pigments[0].slice();

canvas.addEventListener("mousedown", e => {
    drag = { x: e.clientX, y: e.clientY, yaw: goal.yaw, pitch: goal.pitch, moved: false };
});
canvas.addEventListener("mousemove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved ||= Math.hypot(dx, dy) > 3;
    if (drag.moved) {
        goal.yaw = drag.yaw - dx*0.009;
        goal.pitch = clamp(drag.pitch + dy*0.007, -1.05, 1.7);
    }
});
canvas.addEventListener("mouseup", () => {
    if (drag && !drag.moved) { flash = time; strength = 1; }
    drag = null;
});
canvas.addEventListener("blur", () => { drag = null; });
canvas.addEventListener("wheel", e => {
    goal.zoom = clamp(goal.zoom * Math.exp(e.deltaY * 0.08), 0.55, 2.2);
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (["1","2","3"].includes(key)) palette = Number(key)-1;
    if (key === " ") paused = !paused;
    if (key === "r") Object.assign(goal, { yaw: 0, pitch: 0, zoom: 1 });
    if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
    if (key === "escape") window.close();
});

async function main() {
    if (!navigator.gpu) throw new Error("Pelagia requires WebGPU. Use mgfx run pelagia.js");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });
    const hdr = "rgba16float";
    const data = new Float32Array((5+school.length)*4);
    data.set(school.flat(), 20);
    const uniforms = { buffer: device.createBuffer({
        size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }) };
    const paths = { buffer: device.createBuffer({
        size: school.length*(ARMS+THREADS)*POINTS*16, usage: GPUBufferUsage.STORAGE,
    }) };
    const sampler = device.createSampler({ minFilter: "linear", magFilter: "linear" });

    function bind(pipeline, resources) {
        return device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: Object.entries(resources).map(([key, resource]) => ({ binding: Number(key), resource })),
        });
    }
    const moduleFor = code => device.createShaderModule({ code });
    const integrate = device.createComputePipeline({
        layout: "auto", compute: { module: moduleFor(streamers), entryPoint: "integrate" },
    });
    const simulation = bind(integrate, { 0: uniforms, 1: paths });
    const tissue = moduleFor(tissues), lens = moduleFor(optics), snow = moduleFor(ocean);
    const over = { operation: "add", srcFactor: "one", dstFactor: "one-minus-src-alpha" };
    const add = { operation: "add", srcFactor: "one", dstFactor: "one" };

    function render(module, vertex, fragment, blend, cullMode = "none", samples = 1, dest = hdr) {
        const target = { format: dest };
        if (blend) target.blend = { color: blend, alpha: blend };
        return device.createRenderPipeline({
            label: fragment, layout: "auto",
            vertex: { module, entryPoint: vertex },
            fragment: { module, entryPoint: fragment, targets: [target] },
            primitive: { topology: "triangle-list", cullMode },
            multisample: { count: samples },
        });
    }

    // A shared index grid addresses procedural vertices. Distant animals skip
    // rows and columns while still sampling the same curves.
    function grid(cols, rows, dx = 1, dy = 1) {
        const indices = new Uint32Array((cols/dx)*(rows/dy)*6);
        let i = 0;
        const stride = (cols+1)*dy;
        for (let y = 0; y < rows; y += dy) {
            for (let x = 0; x < cols; x += dx) {
                const a = (cols+1)*y + x, b = a + stride;
                indices[i++] = a;
                indices[i++] = a+dx;
                indices[i++] = b;
                indices[i++] = b;
                indices[i++] = a+dx;
                indices[i++] = b+dx;
            }
        }
        const buffer = device.createBuffer({
            size: indices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(buffer, 0, indices);
        return { buffer, count: indices.length };
    }

    function animals(near) {
        const step = near ? 1 : 4;
        const dome = grid(SLICES,RINGS,step,step);
        function part(vs, fs, mesh, instances, cull, buffers) {
            const pipeline = render(tissue, vs, fs, over, cull, near ? 4 : 1);
            const group = bind(pipeline, buffers);
            const first = near ? 0 : instances;
            const count = near ? instances : instances*(school.length-1);
            return pass => {
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, group);
                pass.setIndexBuffer(mesh.buffer, "uint32");
                pass.drawIndexed(mesh.count, count, 0, 0, first);
            };
        }
        const rear = part("dome","skin",dome,1,"front",{ 0: uniforms });
        const stride = near ? 1 : 5; // divides the 255 segments per path
        const arms = part("membrane","frill",grid(PLEATS,POINTS-1,step,stride),ARMS,"none",{ 0: uniforms, 1: paths });
        const strands = part("filament","hair",grid(1,POINTS-1,1,stride),THREADS,"none",{ 0: uniforms, 1: paths });
        const front = part("dome","skin",dome,1,"back",{ 0: uniforms });
        return pass => { rear(pass); arms(pass); strands(pass); front(pass); };
    }
    const far = animals(false), near = animals(true);
    const sea = render(lens,"quad","sea");
    const water = bind(sea, { 0: uniforms });
    const focus = render(lens,"quad","expand",null,"none",4);
    const dust = render(snow,"mote","dust",add,"none",4);
    const particles = bind(dust, { 0: uniforms });
    const shrink = render(lens,"quad","shrink");
    const expand = render(lens,"quad","expand",add);
    const expose = render(lens,"quad","expose",null,"none",1,format);

    let targets;
    function resize(w, h) {
        if (targets && targets.w === w && targets.h === h) return;
        if (targets) targets.textures.forEach(texture => texture.destroy());
        const textures = [];
        function texture(level, samples = 1) {
            const tex = device.createTexture({
                size: [Math.max(1,w >> level), Math.max(1,h >> level)], format: hdr, sampleCount: samples,
                usage: GPUTextureUsage.RENDER_ATTACHMENT | (samples === 1 ? GPUTextureUsage.TEXTURE_BINDING : 0),
            });
            textures.push(tex);
            return tex.createView();
        }
        const bg = texture(1), msaa = texture(0,4);
        const levels = Array.from({ length: BLOOM+1 }, (_, i) => texture(i));
        const sample = (pipeline, source) => bind(pipeline, { 1: source, 2: sampler });
        targets = {
            w, h, textures, bg, msaa, levels,
            focus: sample(focus,bg),
            down: levels.slice(0,-1).map(v => sample(shrink,v)),
            up: levels.map(v => sample(expand,v)),
            final: bind(expose, { 0: uniforms, 1: levels[0], 2: sampler, 3: levels[1] }),
        };
    }

    let last;
    function frame(ms) {
        const dt = last === undefined ? 0 : clamp((ms-last)*0.001,0,0.05);
        last = ms;
        if (!paused) time += dt*speed.value;
        // A faint spontaneous wave between the stronger, click-driven pulses.
        if (time-flash > 10) { flash = time; strength = 0.46; }
        for (const k of Object.keys(view)) view[k] += (goal[k]-view[k])*(1-Math.exp(-12*dt));
        color.forEach((v,i) => { color[i] += (pigments[palette][i]-v)*(1-Math.exp(-3*dt)); });

        const surface = context.getCurrentTexture();
        resize(surface.width || canvas.width, surface.height || canvas.height);
        const { w, h, levels } = targets;
        data.set([
            time, w/h, h*0.25, time-flash,
            view.yaw, view.pitch, view.zoom, current.value,
            ...color.slice(0,3), glow.value, ...color.slice(3,6), plankton.value, ...color.slice(6), strength,
        ]);
        device.queue.writeBuffer(uniforms.buffer, 0, data);
        const encoder = device.createCommandEncoder();
        const compute = encoder.beginComputePass();
        compute.setPipeline(integrate);
        compute.setBindGroup(0, simulation);
        compute.dispatchWorkgroups(THREADS+ARMS, school.length, 1);
        compute.end();

        function begin(view, loadOp = "clear", resolveTarget) {
            const attachment = { view, loadOp, storeOp: "store", clearValue: {r:0,g:0,b:0,a:1} };
            if (resolveTarget) { attachment.resolveTarget = resolveTarget; attachment.storeOp = "discard"; }
            return encoder.beginRenderPass({ colorAttachments: [attachment] });
        }
        function draw(pass, pipeline, group, vertices = 3, instances = 1) {
            pass.setPipeline(pipeline);
            pass.setBindGroup(0,group);
            pass.draw(vertices, instances);
        }
        const background = begin(targets.bg);
        draw(background,sea,water);
        far(background);
        background.end();

        const scene = begin(targets.msaa,"clear",levels[0]);
        draw(scene,focus,targets.focus);
        near(scene);
        draw(scene,dust,particles,6,3200);
        scene.end();

        // A pyramid of successively wider halos, composited in linear light.
        function post(view, pipeline, group, loadOp) {
            const pass = begin(view,loadOp);
            draw(pass,pipeline,group);
            pass.end();
        }
        for (let i=0; i<BLOOM; i++) post(levels[i+1],shrink,targets.down[i]);
        for (let i=BLOOM; i>1; i--) post(levels[i-1],expand,targets.up[i],"load");
        post(surface.createView(),expose,targets.final);
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Pelagia";
await main();
