// Lava lamp  ·  mgfx run javascript/lava_lamp.js --width 1280 --height 720
//
// Click or F for a close-up, scroll to zoom. Space pauses, H toggles the
// heater, C starts with settled wax, R restores the warm start. Tab for controls.

window.title = "Lava lamp";
const control = (name, value, min, max) => mgfx.param(name, { default: value, min, max });
const power = control("heater", 1, 0, 1.4);
const speed = control("speed", 1, 0, 2);
const tension = control("surfaceTension", 1, 0.5, 1.6);
const viscosity = control("viscosity", 1, 0.5, 1.6);
const glow = control("glow", 1, 0, 2);
const zoom = control("zoom", 1, 1, 2.35);
mgfx.params.visible = false;

let paused = false, panel = false, restart = "warm", lastPower = 1;
const sliders = {Heater:power, Speed:speed, Tension:tension, Viscosity:viscosity, Glow:glow, Zoom:zoom};
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(12,12,imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(292,canvas.width-24),Math.min(233,canvas.height-24),imgui.Cond.Once);
    if (imgui.begin("Lava lamp",imgui.WindowFlags.NoSavedSettings)) {
        for (const [label,p] of Object.entries(sliders)) {
            p.value = imgui.sliderFloat(label,p.value,p.min,p.max);
        }
        imgui.separator();
        if (imgui.button(paused ? "Play" : "Pause")) paused = !paused;
        imgui.sameLine();
        if (imgui.button("Cold start")) restart = "cold";
        imgui.sameLine();
        if (imgui.button("Warm start")) restart = "warm";
        if (imgui.button("Hide [Tab]")) panel = false;
    }
    imgui.end();
});

function closeUp() { zoom.value = zoom.value > 1.5 ? 1 : 2.13; }
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key.toLowerCase()) {
        case " ": paused = !paused; break;
        case "tab": panel = !panel; break;
        case "f": closeUp(); break;
        case "h":
            if (power.value > 0) { lastPower = power.value; power.value = 0; }
            else power.value = lastPower;
            break;
        case "r": restart = "warm"; break;
        case "c": restart = "cold"; break;
    }
});
canvas.addEventListener("mousedown", e => {
    if (e.button === 0 && !panel) closeUp();
});
canvas.addEventListener("wheel", e => {
    if (panel) return;
    zoom.value = Math.max(1, Math.min(2.35, zoom.value * Math.exp(-0.06 * e.deltaY)));
});

// One unit is 5 cm. Y is measured from the heating plate. Each particle
// carries the same wax mass, even when the surface breaks up into satellites.
const COUNT = 896, HZ = 120;
const GRID = [10, 16, 10], CELLS = GRID[0]*GRID[1]*GRID[2], CAPACITY = 48;
const VOLUME = [64, 112, 64];

// Deterministic initial conditions only. No emitters or recycling during play.
function initialWax(cold) {
    const state = new Float32Array(COUNT*8);
    let count = 0, seed = 13;
    const rand = () => (seed = seed*16807 % 2147483647) / 2147483647;
    function add(x, y, z, heat, vy) {
        state.set([x, y, z, heat, 0, vy, 0, 0], count++*8);
    }
    // Seed a range of cooling and rising drops and a plume on the pool.
    function drop(x, y, z, r, stretch, temperature, vy) {
        const n = Math.max(1, Math.round(4.18879*r*r*r*stretch/0.00112));
        const turn = rand()*6.283185;
        for (let i = 0; i < n; i++) {
            const a = i*2.399963 + turn, h = (2*i+1)/n-1;
            const b = Math.sqrt(1-h*h);
            const s = n === 1 ? 0 : r*Math.cbrt((0.47+i*0.6823278)%1);
            add(x+s*b*Math.cos(a), y+s*h*stretch, z+s*b*Math.sin(a), temperature, vy);
        }
    }
    if (!cold) {
        drop(-0.093, 2.69, 0.014, 0.356, 1.22, 0.59, 0.27);
        drop( 0.305, 1.98,-0.09,  0.181, 1.02, 0.31,-0.26);
        drop( 0.045, 2.13, 0.34,  0.084, 1,    0.43,-0.08);
        drop(-0.338, 1.72, 0.065, 0.144, 1.06, 0.35,-0.26);
        drop(-0.225, 1.99,-0.21,  0.072, 1,    0.52, 0.18);
        drop( 0.463, 0.68, 0.04,  0.124, 1,    0.34,-0.21);
        drop( 0.466, 1.36, 0.02,  0.067, 1,    0.35,-0.21);
        drop(-0.485, 0.52,-0.04,  0.082, 1,    0.63, 0.10);
        drop(-0.044, 1.07,-0.08,  0.301, 1.22, 0.77, 0.44);
        drop(-0.067, 0.685,-0.085,0.142, 1.35, 0.75, 0.35);
        drop(-0.063, 0.414,-0.07, 0.175, 1.24, 0.71, 0.26);
    }
    // A staggered spiral packs the bottom with a slightly domed free surface.
    const pool = COUNT-count;
    for (let i = 0; i < pool; i++) {
        const a = 2.399963*i;
        const h = (i+0.5)/pool;
        const r = Math.sqrt((i*0.754877666+0.3)%1)*(0.80+0.10*Math.sin(h*3.14));
        const y = 0.044+h*(pool*0.00044 + 0.28*(0.43-r*r));
        add(r*Math.cos(a), y, r*Math.sin(a), cold ? 0.20 : 0.79-0.56*r, 0);
    }
    return state;
}

const shared = /* wgsl */`
struct Uniforms {
    frame: vec4f,   // width, height, magnification, render scale
    wax: vec4f,     // heater, cohesion, viscosity, bloom
}
@group(0) @binding(0) var<uniform> u: Uniforms;
const HEIGHT = 3.26;
const WALL = 0.045;
fn radius(y: f32) -> f32 {
    let a = 0.89+0.315*y;
    let b = 1.055-0.116*y;
    let h = max(0.0, 0.082-abs(a-b));
    return min(a,b)-h*h*(0.25/0.082);
}
const DIMS = vec3u(${VOLUME.join(",")});
const ORIGIN = vec3f(1.0,0.125,1.0);
const SCALE = 32.0;
`;

// A many-body dissipative particle fluid. Short-range density-dependent
// pressure opposes longer-range attraction. Missing neighbours at a free
// surface give rise to surface tension. Viscosity and thermal diffusion use
// symmetric pair exchanges, so an isolated drop keeps its momentum and heat.
const physics = shared + /* wgsl */`
const DT = 1.0 / ${HZ}.0;
const RANGE = 0.22;
const GRID = vec3u(${GRID.join(",")});
const CAP = ${CAPACITY}u;
struct Particle { p: vec3f, heat: f32, v: vec3f, gain: f32 }
@group(0) @binding(1) var<storage,read> src: array<Particle>;
@group(0) @binding(2) var<storage,read_write> dst: array<Particle>;
@group(0) @binding(3) var<storage,read_write> counts: array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> ids: array<u32>;
@group(0) @binding(5) var<storage,read_write> density: array<vec2f>;

fn bin(p: vec3f) -> vec3u {
    return vec3u((p+vec3f(1.10,0.0,1.10))/RANGE);
}
fn index(c: vec3u) -> u32 { return (c.z*GRID.y+c.y)*GRID.x+c.x; }

@compute @workgroup_size(64)
fn clear(@builtin(global_invocation_id) id: vec3u) {
    atomicStore(&counts[id.x],0u);
}
@compute @workgroup_size(64)
fn sortWax(@builtin(global_invocation_id) id: vec3u) {
    let cell = index(bin(src[id.x].p));
    let slot = atomicAdd(&counts[cell],1u);
    if (slot<CAP) { ids[cell*CAP+slot] = id.x; }
}

// Different entry points specialise this loop for density and force.
fn neighbours(i: u32, pressureOnly: bool) -> vec4f {
    let a = src[i];
    let cell = bin(a.p);
    let lo = max(cell,vec3u(1))-1u;
    let hi = min(cell+1u,GRID-1u);
    var result = vec4f(0.0);
    for (var z=lo.z; z<=hi.z; z++) {
        for (var y=lo.y; y<=hi.y; y++) {
            for (var x=lo.x; x<=hi.x; x++) {
                let n = index(vec3u(x,y,z));
                let size = min(CAP,atomicLoad(&counts[n]));
                for (var k=0u; k<size; k++) {
                    let j = ids[n*CAP+k];
                    let delta = a.p-src[j].p;
                    let r2 = dot(delta,delta);
                    if (r2>=RANGE*RANGE || i==j) { continue; }
                    let r = sqrt(max(1e-10,r2));
                    let w = 1.0-r/RANGE;
                    let d = max(0.0,1.0-r/(0.75*RANGE));
                    if (pressureOnly) {
                        result.x += d*d;
                        result.y += 1.0-smoothstep(0.54,1.0,r/RANGE);
                    } else {
                        let pressure = 1.95*(density[i].x+density[j].x)*d;
                        // A thin carrier film inhibits fusion of drops
                        // with different temperatures. The weak outer
                        // repulsion lets a stretched neck release.
                        let film = smoothstep(0.055,0.125,abs(a.heat-src[j].heat));
                        let barrier = smoothstep(0.73,0.85,r/RANGE)*smoothstep(0.0,0.09,w);
                        let f = 34.0*u.wax.y*(pressure-w+film*w*1.32+0.043*barrier);
                        let dv = f*delta/r + 5.2*u.wax.z*w*w*(src[j].v-a.v);
                        let dq = (1.0-film)*2.3*w*w*(src[j].heat-a.heat);
                        result += vec4f(dv,dq);
                    }
                }
            }
        }
    }
    return result;
}
@compute @workgroup_size(64)
fn measure(@builtin(global_invocation_id) id: vec3u) {
    density[id.x] = neighbours(id.x,true).xy;
}

// Reduced carrier model. A stream function r²(1-r²/R²)² g(y)/2 gives
// upward flow over the element and equal return flux along the glass.
// g vanishes at both ends. This also turns the flow across the two plates.
fn carrier(p: vec3f, R: f32) -> vec3f {
    let f = dot(p.xz,p.xz)/(R*R);
    let a = exp(-4.0*p.y);
    let b = exp(-4.0*(HEIGHT-p.y));
    let g = (1.0-a)*(1.0-b);
    let dg = 4.0*(a-b);
    let dr = (radius(p.y+0.01)-radius(p.y-0.01))*50.0;
    let vertical = g*(1.0-f)*(1.0-3.0*f);
    let radial = -0.5*(1.0-f)*((1.0-f)*dg+4.0*f*g*dr/R);
    // An off-centre heating element breaks axial symmetry. Add the curl
    // of a second stream function about z to form a broad convection roll.
    let roll = vec3f((1.0-f)*(R*(1.0-f)*dg + (1.0+3.0*f)*g*dr),
                     4.0*g*(1.0-f)*p.x/R,0.0);
    return 0.21*u.wax.x*(vec3f(radial*p.x,vertical,radial*p.z) + 0.18*roll);
}

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) id: vec3u) {
    let a = src[id.x];
    let force = neighbours(id.x,false);
    let R = radius(a.p.y)-WALL;
    let r = length(a.p.xz);
    // Conduction from the bulb through the floor, loss to the bath,
    // and faster cooling in the boundary layers at the sides and neck.
    let heater = a.p.xz-vec2f(0.12,0.0);
    let bulb = exp(-7.0*dot(heater,heater)-4.3*a.p.y);
    let neck = exp(-3.3*(HEIGHT-a.p.y));
    let side = exp(-5.5*max(0.0,R-r));
    let bath = 0.12 + u.wax.x*(0.47-0.25*a.p.y/HEIGHT);
    let exchange = 6.2*bulb*(u.wax.x-a.heat)
                 + 0.09*(bath-a.heat) + (0.42*side+1.4*neck)*(0.14-a.heat);
    let heat = clamp(a.heat+DT*(force.w+exchange),0.0,1.4);
    // Boussinesq approximation. Neutral buoyancy at 0.5, linear density
    // change with temperature, plus drag relative to the bath.
    let buoyancy = 196.2*0.055*(heat-0.5);
    let drag = (carrier(a.p,R)-a.v)*4.0;
    let wetting = 28.0*exp(-12.0*a.p.y);
    let accel = force.xyz+drag+vec3f(0,buoyancy-wetting,0);
    var v = a.v+DT*accel;
    var p = a.p+DT*v;
    // Inelastic, sliding contacts. Project out the normal velocity on
    // the sloping wall as well as on the flat heater and liquid surface.
    let gap = 0.046;
    if (p.y<gap || p.y>HEIGHT-gap) {
        p.y = clamp(p.y,gap,HEIGHT-gap);
        v.y = 0.0;
    }
    let limit = radius(p.y)-WALL-gap;
    if (length(p.xz)>limit) {
        let xz = normalize(p.xz);
        let slope = (radius(p.y+0.01)-radius(p.y-0.01))*50.0;
        let normal = normalize(vec3f(xz.x,-slope,xz.y));
        p = vec3f(limit*xz.x,p.y,limit*xz.y);
        v -= max(0.0,dot(normal,v))*normal;
    }
    // The surface kernel is wider than one particle. Near isolated
    // drops compensate for the missing neighbours in the reconstruction
    // only. This factor never enters the force or heat balances.
    let count = density[id.x].y;
    let gain = 1.0+4.6*(1.0-smoothstep(4.0,13.0,count))/(1.0+count);
    dst[id.x] = Particle(p,heat,v,gain);
}
`;

// Reconstruct a continuous density and heat field at 32 samples per unit.
// Each workgroup splats one compact Gaussian, in fixed point so overlapping
// contributions can be summed in parallel. The final pass also clears the
// scratch volume for the next frame.
const surface = shared + /* wgsl */`
struct Sample { p: vec3f, heat: f32, v: vec3f, gain: f32 }
struct Voxel { mass: atomic<u32>, energy: atomic<u32> }
@group(0) @binding(1) var<storage,read> wax: array<Sample>;
@group(0) @binding(2) var<storage,read_write> grid: array<Voxel>;
@group(0) @binding(3) var volume: texture_storage_3d<rgba16float,write>;
fn offset(c: vec3u) -> u32 { return (c.z*DIMS.y+c.y)*DIMS.x+c.x; }

@compute @workgroup_size(64)
fn deposit(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) thread: u32) {
    let a = wax[group.x];
    let center = (a.p+ORIGIN)*SCALE-0.5;
    let lo = vec3i(floor(center))-7;
    for (var k=thread; k<4096u; k+=64u) {
        let cell = lo+vec3i(i32(k%16u),i32((k/16u)%16u),i32(k/256u));
        let delta = vec3f(cell)-center;
        let d2 = dot(delta,delta);
        if (d2>=64.0 || any(vec3u(cell)>=DIMS)) { continue; }
        let i = offset(vec3u(cell));
        let mass = 4096.0*a.gain*max(0.0,exp(-0.052*d2)-0.036);
        atomicAdd(&grid[i].mass,u32(mass));
        atomicAdd(&grid[i].energy,u32(mass*a.heat));
    }
}
@compute @workgroup_size(4,4,4)
fn resolve(@builtin(global_invocation_id) c: vec3u) {
    let i = offset(c);
    let m = f32(atomicExchange(&grid[i].mass,0u));
    let h = f32(atomicExchange(&grid[i].energy,0u));
    textureStore(volume,c,vec4f(m,h,0,0)/4096.0);
}
`;

const screen = shared + /* wgsl */`
struct Vertex { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Vertex {
    let uv = vec2f(f32((i<<1u)&2u),f32(i&2u));
    return Vertex(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);
}
fn bell(x: f32) -> f32 { return exp(-x*x); }
fn hash(p: vec2f) -> f32 {
    var q = fract(vec3f(p.xyx)*vec3f(0.1031,0.11369,0.13787));
    q += dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
fn noise(x: vec2f) -> f32 {
    let i = floor(x);
    let f = smoothstep(vec2f(0),vec2f(1),fract(x));
    return mix(mix(hash(i),hash(i+vec2f(1,0)),f.x),
               mix(hash(i+vec2f(0,1)),hash(i+1.0),f.x),f.y);
}
`;

const scene = screen + /* wgsl */`
@group(0) @binding(1) var field: texture_3d<f32>;
@group(0) @binding(2) var linear: sampler;
@group(0) @binding(3) var room: texture_2d<f32>;

const FLOOR = -2.53;
const JOIN = -1.17;
const BASE = 0.015;
const CAP = 3.32;
const TOP = 4.46;
const FAR = 100.0;
const GOLD = vec3f(1.0,0.53,0.235);
const IVORY = vec3f(1.0,0.91,0.81);

fn backdrop(q: vec2f) -> vec3f {
    let c = textureSampleLevel(room,linear,q,0).rgb;
    return 0.49*c*c*vec3f(0.81,1.00,1.23);
}

// Intersection with a solid truncated cone. Intervals allow successive
// refractions to start on either side of a surface, including inside glass.
fn cone(o: vec3f, d: vec3f, y0: f32, y1: f32, r0: f32, r1: f32) -> vec2f {
    let slope = (r1-r0)/(y1-y0);
    let b = r0+slope*(o.y-y0);
    let v = d.y*slope;
    let A = dot(d.xz,d.xz)-v*v;
    let B = dot(o.xz,d.xz)-v*b;
    let C = dot(o.xz,o.xz)-b*b;
    let disc = B*B-A*C;
    if (disc<0.0) { return vec2f(FAR,-FAR); }
    let dy = select(d.y,1e-7,abs(d.y)<1e-7);
    let ts = (vec2f(y0,y1)-o.y)/dy;
    let side = (-B+vec2f(-1,1)*sqrt(disc))/A;
    return vec2f(max(side.x,min(ts.x,ts.y)),min(side.y,max(ts.x,ts.y)));
}
fn bottle(o: vec3f, d: vec3f, inset: f32) -> vec2f {
    let lower = cone(o,d,BASE,CAP,0.89+0.315*BASE-inset,0.89+0.315*CAP-inset);
    let upper = cone(o,d,BASE,CAP,1.055-0.116*BASE-inset,1.055-0.116*CAP-inset);
    var t = vec2f(max(upper.x,lower.x),min(upper.y,lower.y));
    // Three tangent planes in the radial profile smooth the shoulder,
    // following the same rounded join as the particle boundary.
    if (t.x<t.y && min(o.y+d.y*t.x,o.y+d.y*t.y)<0.58 &&
                    max(o.y+d.y*t.x,o.y+d.y*t.y)>0.19) {
        for (var i=0; i<3; i++) {
            let y = 0.288+f32(i)*0.095;
            let dr = (radius(y+0.001)-radius(y-0.001))*500.0;
            let r = radius(y)-inset;
            let bound = cone(o,d,BASE,CAP,r+(BASE-y)*dr,r+(CAP-y)*dr);
            t = vec2f(max(bound.x,t.x),min(bound.y,t.y));
        }
    }
    return t;
}
fn glassNormal(p: vec3f) -> vec3f {
    let dr = (radius(p.y+0.002)-radius(p.y-0.002))*250.0;
    let xz = normalize(p.xz);
    return normalize(vec3f(xz.x,-dr,xz.y));
}

// Brushed aluminium. The cap and stand see the same strip lights reflected
// in the bottle. Turned rims roll the normals across the last few mm.
fn metal(p: vec3f, d: vec3f, y0: f32, y1: f32, r0: f32, r1: f32) -> vec3f {
    let slope = (r1-r0)/(y1-y0);
    let h = (p.y-y0)/(y1-y0);
    let edge = min(p.y-y0,y1-p.y);
    let R = mix(r0,r1,h);
    let xz = p.xz/length(p.xz);
    let ring = 1.0-smoothstep(0.001,0.034,edge);
    let lid = 1.0-smoothstep(0.0,0.032,edge+max(0.0,0.032-(R-length(p.xz))));
    let signY = select(-1.0,1.0,h>0.5);
    let ny = mix(-slope,signY*1.25,ring);
    let n = normalize(vec3f(xz.x,ny,xz.y));
    let l = reflect(d,n);
    let a = atan2(l.x,l.z);
    let high = y0>=CAP;
    let foot = y0<JOIN;
    let lines = noise(vec2f(a*3.5,p.y*395.0))-0.5;
    let grain = hash(floor(vec2f(a*800.0,p.y*620.0)))-0.5;
    let brush = 1.0+0.12*lines+0.119*grain;
    let soft = bell((a+1.10)*1.44);
    let key = bell((a+0.89+0.045*h+0.018*lines)*3.73);
    let rim = bell((a-1.74+0.08*h)*4.6);
    let floorView = smoothstep(-0.77,-0.21,l.y);
    var c = vec3f(0.0045,0.0038,0.003);
    c += vec3f(0.091,0.103,0.114)*soft + IVORY*key*1.32;
    c += GOLD*(0.97*rim+0.078*bell((a-1.95)*1.25));
    c += vec3f(0.042,0.041,0.04)*bell((a+2.07)*2.4);
    c += vec3f(0.008,0.007,0.006)*bell((a-0.32)*2.3);
    c *= mix(vec3f(0.088,0.066,0.052),vec3f(1.0),floorView);
    c += vec3f(0.005,0.0022,0.001)*(1.0-floorView);
    c *= brush*(0.77+0.23*h);
    if (lid>0.5) { c = vec3f(0.045,0.037,0.03)*(1.0+0.6*xz.x); }
    c *= 1.0+ring*(0.3+1.3*bell((a+0.8)*1.1));
    c += IVORY*0.14*bell((edge-0.017)*180.0)*soft;
    if (foot) { c *= smoothstep(0.001,0.049,p.y-FLOOR); }
    if (!high) { c *= 0.22+0.78*smoothstep(0.002,0.027,abs(p.y-JOIN)); }
    if (!foot) {
        let seam = select(BASE-p.y,p.y-CAP,high);
        c += vec3f(0.099,0.019,0.009)*exp(-seam*36.0)*u.wax.x;
    }
    return c;
}

fn wood(p: vec3f, d: vec3f) -> vec3f {
    let loc = p.xz;
    let r = length(loc);
    let broad = noise(loc*vec2f(0.36,2.4));
    let wave = noise(loc*vec2f(0.52,7.0));
    let fibre = noise(loc*vec2f(1.8,68.0)+broad*8.0);
    let rough = noise(loc*vec2f(14.0,188.0));
    let texture = (0.43+0.58*broad+0.35*wave+0.28*fibre+0.25*rough);
    var c = vec3f(0.012,0.005,0.0025)*texture;
    c += GOLD*0.033*bell((p.x+6.6)*0.76)*texture;
    c += vec3f(0.063,0.012,0.0016)*u.wax.x*exp(-0.55*r)*texture;
    c *= 0.18+0.82*smoothstep(0.82,2.35,r);
    if (p.z>0.0 && abs(p.x)<1.3) {
        let refl = normalize(vec3f(d.x+0.03*(rough-0.5),-d.y,d.z));
        let t = cone(p,refl,FLOOR,JOIN,1.045,0.515);
        if (t.y>t.x && t.x>0.0) {
            let hit = p+refl*t.x;
            c += metal(hit,refl,FLOOR,JOIN,1.045,0.515)*0.28*exp(-0.50*t.x)*texture;
        }
    }
    return c*(0.22+0.78*smoothstep(1.03,1.18,r));
}

fn sampleWax(p: vec3f) -> vec2f {
    return textureSampleLevel(field,linear,(p+ORIGIN)*SCALE/vec3f(DIMS),0).rg;
}
fn mass(p: vec3f) -> f32 { return sampleWax(p).x; }
const ISO = 4.2;
fn normal(p: vec3f) -> vec3f {
    let s = vec3f(0.056,0,0);
    let g = vec3f(mass(p-s.xyy)-mass(p+s.xyy),
                  mass(p-s.yxy)-mass(p+s.yxy),
                  mass(p-s.yyx)-mass(p+s.yyx));
    return g*inverseSqrt(max(1e-8,dot(g,g)));
}
fn lightWax(p: vec3f, ray: vec3f, distance: f32) -> vec3f {
    let n = normal(p);
    let angle = clamp(-dot(n,ray),0.0,1.0);
    let layer = sampleWax(p);
    let heat = layer.y/max(layer.x,0.01);
    let source = normalize(vec3f(-p.x,-p.y-0.55,-p.z));
    let diffuse = clamp(0.5+0.5*dot(n,source),0.0,1.0);
    let y = max(0.0,p.y);
    let edge = pow(1.0-angle,2.3);
    let base = exp(-2.9*y);
    // Translucent wax is lit from below. The short wavelengths are
    // absorbed first. Light that diffuses through thin edges travels less.
    let lit = 0.50+0.82*diffuse+0.21*heat+0.31*edge;
    var c = vec3f(2.14+1.6*base,0.048+0.40*exp(-0.76*y)+1.26*base,0.024+0.12*base);
    c *= lit*exp(-vec3f(0.21,0.34,0.23)*distance);
    c *= mix(vec3f(0.68,0.43,0.58),vec3f(1.0),smoothstep(0.035,0.19,distance));
    c += vec3f(1.0,0.41,0.20)*0.33*pow(diffuse,7.0);
    let bounce = reflect(ray,n);
    c += IVORY*(1.19*bell(length((bounce-vec3f(0.82,0.45,0.34))*vec3f(1,0.53,1))*15.0)
               +0.061*bell(length(bounce-vec3f(-0.65,0.38,0.65))*4.0));
    c += vec3f(0.67,0.21,0.095)*bell(length(bounce-source)*4.2);
    return c*(0.019+u.wax.x);
}

fn liquid(o: vec3f, d: vec3f, len: f32, uv: vec2f) -> vec3f {
    let end = o+len*d;
    let back = glassNormal(end);
    let rim = 1.0-abs(dot(d,back));
    let inGlass = refract(d,-back,1.34/1.51);
    let outRay = refract(inGlass,-back,1.51);
    let env = backdrop(uv+0.39*vec2f(outRay.x,-outRay.y));
    let absorption = exp(-len*vec3f(0.86,1.98,0.98));
    let pink = vec3f(0.18,0.024,0.062);
    var c = env*absorption+vec3f(0.003,0.001,0.015);
    c += pink*(0.028+0.39*rim*rim);
    c += vec3f(0.58,0.042,0.011)*exp(-4.8*end.y)*u.wax.x;
    c += pink*0.98*exp(-23.0*abs(end.y-HEIGHT));
    // A faint second image is reflected in the back of the bottle.
    let secondary = reflect(d,back);
    var ghost = 0.0;
    let travel = max(0.0,bottle(end,secondary,WALL).y);
    for (var i=1; i<=18; i++) {
        ghost = max(ghost,mass(end+secondary*(travel*f32(i)/19.0)));
    }
    c += vec3f(0.10,0.012,0.005)*smoothstep(0.24,9.0,ghost)*u.wax.x;
    let dt = 0.035;
    var t = 0.0;
    var closest = 0.0;
    for (var i=0; i<62; i++) {
        if (t>len) { break; }
        let p = o+t*d;
        let s = mass(p);
        closest = max(closest,s);
        if (s>ISO && p.y<=HEIGHT) {
            var lo = max(0.0,t-dt);
            var hi = t;
            for (var j=0; j<5; j++) {
                let mid = (lo+hi)*0.5;
                if (mass(o+d*mid)>ISO) { hi = mid; }
                else { lo = mid; }
            }
            c = lightWax(o+d*hi,d,hi);
            break;
        }
        t += dt;
    }
    c += vec3f(0.041,0.005,0.003)*min(1.0,closest/ISO)*u.wax.x;
    return c;
}

fn glass(p: vec3f, d: vec3f, uv: vec2f) -> vec3f {
    let n = glassNormal(p);
    let facing = clamp(-dot(d,n),0.0,1.0);
    let fresnel = 0.043+0.957*pow(1.0-facing,5.0);
    let through = refract(d,n,1.0/1.51);
    let wall = bottle(p,through,WALL);
    var c = vec3f(0.071,0.012,0.033);
    if (wall.x<wall.y) {
        let inside = p+wall.x*through;
        let ray = refract(through,glassNormal(inside),1.51/1.34);
        let path = bottle(inside,ray,WALL);
        c = liquid(inside,ray,path.y,uv);
    }
    let v = reflect(d,n);
    let a = atan2(v.x,v.z);
    let left = bell((a+0.98)*7.5);
    let window = bell((a+0.98)*mix(36.0,14.0,smoothstep(1.2,3.26,p.y)));
    let high = smoothstep(1.66,3.36,p.y);
    let right = bell((a-2.06)*14.0);
    let lights = IVORY*((0.20*left+1.79*window)*(0.07+1.66*high))
               + GOLD*(0.10+0.52*high)*right;
    let contour = vec3f(0.10,0.026,0.052)*(0.34+0.51*high);
    c *= 0.34+0.66*smoothstep(0.065,0.48,facing);
    c = mix(c,lights+contour,fresnel);
    c += vec3f(0.14,0.023,0.078)*bell((facing-0.295)*21.0);
    c += vec3f(0.105,0.034,0.061)*bell((facing-0.112)*39.0);
    // Tiny inclusions on the inside surface, fixed to the glass.
    let st = vec2f(atan2(n.x,n.z),p.y)*8.0;
    let cell = floor(st);
    let offset = vec2f(hash(cell),hash(cell+19.0))*0.78+0.11;
    let dotSize = hash(cell+42.0);
    let dotR = length(fract(st)-offset);
    c += IVORY*(0.09+0.33*hash(cell+3.0))*bell(dotR/0.038)*smoothstep(0.77,1.0,dotSize);
    let level = HEIGHT+0.034*pow(abs(n.x),4.0);
    c *= 1.0-0.65*bell((p.y-level+0.02)*84.0);
    c += vec3f(0.47,0.076,0.104)*bell((p.y-level)*75.0);
    c += IVORY*(0.31+0.46*left)*bell((p.y-level-0.012)*185.0);
    c += vec3f(0.225,0.028,0.033)*u.wax.x*exp(-13.0*(CAP-p.y));
    c += vec3f(3.9,1.36,0.28)*u.wax.x*exp(-22.0*(p.y-BASE));
    return c;
}

fn picture(uv: vec2f) -> vec3f {
    let aspect = u.frame.x/u.frame.y;
    let zoom = u.frame.z;
    let q = (uv-0.5)*vec2f(aspect,-1.0);
    let center = mix(0.82,1.64,smoothstep(1.0,2.13,zoom));
    let h = max(8.18,2.75/aspect)/zoom;
    let o = vec3f(0.0,1.42,27.0);
    let d = normalize(vec3f(q*h+vec2f(0,center-o.y),-o.z));
    // The tabletop hides the lower fifth of the background plate.
    let fit = min(1.22,1.78/aspect);
    let bg = (uv-vec2f(0.5,0.4))*vec2f(aspect/1.78,1.0)*fit/zoom+vec2f(0.5,0.4*fit);
    if (abs(q.x*h)<1.15) {
        let foot = cone(o,d,FLOOR,JOIN,1.045,0.515);
        let base = cone(o,d,JOIN,BASE,0.515,0.908);
        let cap = cone(o,d,CAP,TOP,0.692,0.484);
        let vessel = bottle(o,d,0.0);
        if (vessel.y>vessel.x && (cap.y<cap.x || cap.x>vessel.x) &&
            (base.y<base.x || base.x>vessel.x)) {
            return glass(o+d*vessel.x,d,bg);
        }
        if (cap.y>cap.x) { return metal(o+d*cap.x,d,CAP,TOP,0.692,0.484); }
        if (base.y>base.x && (foot.y<foot.x || base.x<foot.x)) {
            return metal(o+d*base.x,d,JOIN,BASE,0.515,0.908);
        }
        if (foot.y>foot.x) { return metal(o+d*foot.x,d,FLOOR,JOIN,1.045,0.515); }
    }
    let t = (FLOOR-o.y)/d.y;
    let table = o+d*t;
    if (t>0.0 && table.z>-8.4) { return wood(table,d); }
    return backdrop(bg);
}
@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    // Supersample the lamp silhouettes, especially the moving wax edge.
    // Keep the background and the broad tabletop at one sample per pixel.
    let aspect = u.frame.x/u.frame.y;
    let x = (in.uv.x-0.5)*max(8.18*aspect,2.75)/u.frame.z;
    if (abs(x)>1.15) { return vec4f(picture(in.uv),1); }
    var color = vec3f(0);
    for (var i=0u; i<4u; i++) {
        let offset = vec2f(f32(i%2u),f32(i/2u))*0.5-0.25;
        color += picture(in.uv+offset/(u.frame.xy*u.frame.w));
    }
    return vec4f(color*0.25,1);
}
`;

const lens = screen + /* wgsl */`
@group(0) @binding(1) var linear: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var small: texture_2d<f32>;
@group(0) @binding(4) var medium: texture_2d<f32>;
@group(0) @binding(5) var large: texture_2d<f32>;
@group(0) @binding(6) var wide: texture_2d<f32>;

@fragment fn down(in: Vertex) -> @location(0) vec4f {
    let delta = 0.86/vec2f(textureDimensions(source));
    let a = delta*vec2f(1,-1);
    let uv = in.uv;
    return 0.25*(textureSampleLevel(source,linear,uv+delta,0)
                +textureSampleLevel(source,linear,uv-delta,0)
                +textureSampleLevel(source,linear,uv+a,0)
                +textureSampleLevel(source,linear,uv-a,0));
}
@fragment fn finish(in: Vertex) -> @location(0) vec4f {
    let q = in.uv;
    let bloom = 0.051*textureSampleLevel(small,linear,q,0).rgb
               +0.045*textureSampleLevel(medium,linear,q,0).rgb
               +0.049*textureSampleLevel(large,linear,q,0).rgb
               +0.064*textureSampleLevel(wide,linear,q,0).rgb;
    let pixel = 0.295/vec2f(textureDimensions(source));
    let a = pixel*vec2f(1,-1);
    var c = 0.25*(textureSampleLevel(source,linear,q+pixel,0).rgb
                 +textureSampleLevel(source,linear,q-pixel,0).rgb
                 +textureSampleLevel(source,linear,q+a,0).rgb
                 +textureSampleLevel(source,linear,q-a,0).rgb);
    c += bloom*u.wax.w;
    c *= 1.0-0.97*dot(q-0.5,q-0.5);
    let grain = (hash(in.p.xy)-0.5)*0.011;
    return vec4f(pow(1.0-exp(-c),vec3f(0.46))+grain,1);
}
`;

async function main() {
    if (!navigator.gpu) throw new Error("Lava lamp needs WebGPU. Use mgfx run javascript/lava_lamp.js");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device, format});
    const storage = (size, extra = 0) => ({buffer: device.createBuffer({
        size, usage: GPUBufferUsage.STORAGE | extra,
    })});
    function group(pipe, ...resources) {
        return device.createBindGroup({
            layout: pipe.getBindGroupLayout(0),
            entries: resources.map((resource, binding) => ({resource, binding})).filter(e => e.resource),
        });
    }
    const module = code => device.createShaderModule({code});
    function kernel(shader, entryPoint, ...sets) {
        const pipe = device.createComputePipeline({layout:"auto", compute:{module: shader, entryPoint}});
        const groups = sets.map(set => group(pipe,...set));
        return (pass, side, x, y = 1, z = 1) => {
            pass.setPipeline(pipe);
            pass.setBindGroup(0,groups[side]);
            pass.dispatchWorkgroups(x,y,z);
        };
    }
    const uniforms = {buffer: device.createBuffer({size:32, usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})};
    const particles = [0,1].map(() => storage(COUNT*32, GPUBufferUsage.COPY_DST));
    const counts = storage(CELLS*4), ids = storage(CELLS*CAPACITY*4), density = storage(COUNT*8);
    const solver = module(physics);
    const clear = kernel(solver, "clear", [null,null,null,counts]);
    const sort = kernel(solver, "sortWax", ...particles.map(p => [null,p,null,counts,ids]));
    const measure = kernel(solver, "measure", ...particles.map(p => [uniforms,p,null,counts,ids,density]));
    const step = kernel(solver, "step", ...particles.map((p,i) => [uniforms,p,particles[1-i],counts,ids,density]));

    let side = 0;
    function simulate(pass, steps) {
        for (let i=0; i<steps; i++) {
            clear(pass,0,CELLS/64);
            sort(pass,side,COUNT/64);
            measure(pass,side,COUNT/64);
            step(pass,side,COUNT/64);
            side = 1-side;
        }
    }
    // Reconstruct the volume only after the last physics tick of this frame.
    const grid = storage(VOLUME[0]*VOLUME[1]*VOLUME[2]*8);
    const volume = device.createTexture({
        dimension:"3d", size:VOLUME, format:"rgba16float",
        usage:GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    }).createView({dimension:"3d"});
    const field = module(surface);
    const deposit = kernel(field,"deposit", ...particles.map(p => [null,p,grid]));
    const resolve = kernel(field,"resolve", [null,null,grid,volume]);
    const room = device.createTextureFromImage("res://../images/lava_lamp.jpg");
    if (!room) throw new Error("Include images/lava_lamp.jpg with the sketch");
    const linear = device.createSampler({minFilter:"linear", magFilter:"linear"});
    const render = (module, entryPoint, target = "rgba16float") => device.createRenderPipeline({
        layout:"auto", vertex:{module,entryPoint:"vs"},
        fragment:{module,entryPoint,targets:[{format:target}]},
        primitive:{topology:"triangle-list"},
    });
    const picture = render(module(scene),"fs");
    const bindings = group(picture, uniforms, volume, linear, room.createView());
    const optics = module(lens);
    const down = render(optics,"down"), finish = render(optics,"finish",format);
    let targets;
    function resize(w,h) {
        if (targets && targets.w===w && targets.h===h) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const scale = Math.min(1,Math.sqrt(2500000/(w*h)));
        const textures = Array.from({length:7}, (_,i) => device.createTexture({
            size:[Math.max(1,Math.round(w*scale/2**i)), Math.max(1,Math.round(h*scale/2**i))],
            format:"rgba16float", usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING,
        }));
        const views = textures.map(t => t.createView());
        targets = {w, h, scale, textures, views,
            pyramid: views.slice(0,-1).map(v => group(down,null,linear,v)),
            lens: group(finish,uniforms,linear,views[0],views[2],views[3],views[5],views[6]),
        };
    }
    let last, debt = 0, scale = zoom.value;
    function frame(ms) {
        const dt = last===undefined ? 0 : Math.min(0.08, Math.max(0,(ms-last)*0.001));
        last = ms;
        scale += (zoom.value-scale)*(1-Math.exp(-dt*5));
        if (Math.abs(zoom.value-scale)<0.0001) scale = zoom.value;
        if (restart) {
            side = 0;
            device.queue.writeBuffer(particles[0].buffer,0,initialWax(restart==="cold"));
            debt = 0;
        }
        if (!paused) debt += dt*speed.value*HZ;
        const steps = Math.floor(debt);
        debt -= steps;
        const output = context.getCurrentTexture();
        const w = output.width || canvas.width, h = output.height || canvas.height;
        resize(w,h);
        device.queue.writeBuffer(uniforms.buffer,0,new Float32Array([
            w,h,scale,targets.scale, power.value,tension.value,viscosity.value,glow.value,
        ]));
        const cmd = device.createCommandEncoder();
        if (steps || restart) {
            const pass = cmd.beginComputePass();
            // Relax the initial packing and establish the kernel widths.
            simulate(pass,steps+(restart ? 7 : 0));
            deposit(pass,side,COUNT);
            resolve(pass,0,...VOLUME.map(n => n/4));
            pass.end();
            restart = null;
        }
        function paint(view,pipe,bind) {
            const pass = cmd.beginRenderPass({colorAttachments:[{
                view,loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:1},
            }]});
            pass.setPipeline(pipe);
            pass.setBindGroup(0,bind);
            pass.draw(3);
            pass.end();
        }
        paint(targets.views[0],picture,bindings);
        targets.pyramid.forEach((bind,i) => paint(targets.views[i+1],down,bind));
        paint(output.createView(),finish,targets.lens);
        device.queue.submit([cmd.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
await main();
