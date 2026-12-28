// Newage — a low sun caught on the crown of a glass tower.
// Inspired by the cover artwork for Ashra's album New Age of Earth.
//
// mgfx run javascript/newage.js --width 840 --height 840
// mgfx compile javascript/newage.js --web -o newage.html
//
// Drag sideways to orbit, vertically to raise or lower the sun.
// Click to send a flash down the glass.
// Space pauses, Tab opens the controls, R resets the view.

const speed = mgfx.param("speed", { default: 1, min: 0.1, max: 3 });
const brilliance = mgfx.param("brilliance", { default: 1, min: 0.2, max: 1.7 });
const wind = mgfx.param("wind", { default: 1, min: 0, max: 2.5 });
const grain = mgfx.param("grain", { default: 1, min: 0, max: 2 });
mgfx.params.visible = false;

const common = /* wgsl */`
struct Uniforms {
    size: vec4f,       // landscape resolution, output resolution
    clock: vec4f,      // time, tower angle, lateral movement, pulse age
    sun: vec4f,        // position in the gate, radiance, angle of star
    optics: vec2f,     // wind and grain
}
@group(0) @binding(0) var<uniform> u: Uniforms;

const FOCAL = 375.0;
const TILT = 181.0;
const EYE = 0.82;
const HEIGHT = 41.68;
const PI = 3.14159265;

fn sq(x: f32) -> f32 { return x*x; }
fn hash(p: vec2f) -> f32 {
    var a = fract(p.xyx*vec3f(0.1031,0.1030,0.0973));
    a += dot(a, a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
}
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let k = f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2f(1,0)),k.x),
               mix(hash(i+vec2f(0,1)),hash(i+vec2f(1,1)),k.x),k.y)-0.5;
}
fn fbm(q: vec2f) -> f32 {
    var p = q;
    var n = 0.0;
    var a = 1.0;
    for (var i = 0; i < 5; i++) {
        n += a*noise(p);
        p = mat2x2f(1.66,1.22,-1.22,1.66)*p+3.4;
        a *= 0.53;
    }
    return n;
}

@vertex fn quad(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i & 1u)*4.0-1.0, f32(i >> 1u)*4.0-1.0, 0, 1);
}

fn gate(uv: vec2f) -> vec2f {
    return (uv-0.5)*vec2f(u.size.z/u.size.w,1.0)*500.0 + 250.0;
}

// The pitch of the lens sets the vanishing point for the facade, the
// treeline and the drifting seeds. The tower's axis stays in the centre.
fn ray(p: vec2f) -> vec3f {
    let tilt = normalize(vec2f(FOCAL,TILT));
    let y = 250.0-p.y;
    let z = FOCAL*tilt.x-y*tilt.y;
    return vec3f(p.x-250.0-u.clock.z*z/55.0, y*tilt.x+FOCAL*tilt.y, z);
}
fn project(world: vec3f) -> vec2f {
    let tilt = normalize(vec2f(FOCAL,TILT));
    let p = world - vec3f(u.clock.z,EYE,0);
    let d = p.y*tilt.y + p.z*tilt.x;
    return vec2f(p.x+u.clock.z*p.z/55.0, p.z*tilt.y-p.y*tilt.x)*FOCAL/d + 250.0;
}
fn clip(p: vec2f) -> vec4f {
    return vec4f((p-250.0)*vec2f(u.size.w/u.size.z,-1.0)/250.0,0,1);
}
fn pulse(age: f32) -> f32 {
    return smoothstep(0.0,0.14,age)*exp(-max(0.0,age)*1.85);
}
`;

const landscape = common + /* wgsl */`
fn atmosphere(p: vec2f) -> vec3f {
    let t = u.clock.x;
    let q = p/500.0;
    let high = smoothstep(-0.09,0.52,q.y);
    var blue = mix(vec3f(0.006,0.102,0.341),vec3f(0.004,0.311,0.706),high);
    let wisp = fbm(q*vec2f(3.0,5.5) + vec2f(-t*0.021,0.028*t));
    let veil = fbm(q*vec2f(7.4,17.5)+wisp*0.59-vec2f(t*0.016,0.0));
    blue += vec3f(0.011,0.027,0.044)*(wisp+0.49*veil);
    blue += vec3f(0.0,0.038,0.082)*exp(-sq((p.x-250.0)/194.0)-sq((p.y-211.0)/230.0));
    blue *= 1.0-0.24*smoothstep(0.6,1.0,q.y);
    blue *= 1.0-0.46*exp(-q.y*15.0);
    return blue;
}

fn meadow(world: vec2f) -> vec3f {
    let t = u.clock.x;
    let z = world.y;
    let ground = fbm(world*vec2f(0.54,0.62));
    let wind = noise(world*0.52-vec2f(0.68,0.24)*t);
    let p = world + vec2f(0.033,0.008)*wind*u.optics.x;
    let scrub = fbm(p*3.1);
    let grit = noise(p*vec2f(54,38));
    let grass = fbm(p*vec2f(29,9));
    let mottling = 0.66*ground + 0.57*scrub + 0.47*grass + 0.43*grit;
    let land = vec3f(0.059,0.049,0.018) + vec3f(0.379,0.359,0.088)*max(mottling+0.06,0.0);
    let seed = smoothstep(0.30,0.522,grit+0.34*grass+0.21*scrub+0.21*ground);
    let warmth = exp(-sq((world.x+0.1)/3.3));
    let passing = exp(-sq((u.clock.w-1.42-(28.0-z)*0.049)/0.34));
    let gleam = (0.48+0.67*warmth+passing*1.65)*(0.75+0.72*wind);
    let shadow = 1.0-smoothstep(15.0,46.0,z);
    return vec3f(0.008,0.004,0.009) + shadow*(land + vec3f(0.89,0.77,0.28)*seed*gleam);
}

fn glass(point: vec3f, side: bool, p: vec2f) -> vec3f {
    let t = u.clock.x;
    let h = point.y/HEIGHT;
    let x = select(point.x/13.0, point.z/10.0, side);
    let grid = vec2f((x+0.5)*select(16.0,12.0,side), h*22.0);
    let panel = floor(grid);
    let id = hash(panel);
    let column = hash(vec2f(panel.x,4.32));
    let local = fract(grid);
    let edge = min(local,1.0-local);
    let aa = max(vec2f(0.013),vec2f(0.068,0.031)*500.0/u.size.y);
    let lines = 1.0-smoothstep(vec2f(0),aa+vec2f(0.048,0.026),edge);
    let tint = select(vec3f(0.43,0.63,1.0),vec3f(0.65,0.29,0.41),side);
    var color = vec3f(0.006,0.006,0.014) + tint*(0.013+0.032*id+0.024*column);
    let glint = 0.55+0.45*cos(0.6*t+panel.y*0.49+column*1.7);
    color += tint*lines.x*(0.13+0.16*glint);
    color += vec3f(0.38,0.38,0.56)*lines.y*(0.14+0.17*id);
    // Broken strips of cobalt in panes tipped slightly towards the sky.
    let reflection = exp(-sq((panel.y-9.0-1.7*sin(t*0.33)-column*2.0)/1.1));
    color += vec3f(0.021,0.053,0.106)*reflection*smoothstep(0.46,0.9,id);
    color *= (0.05+0.95*smoothstep(0.03,0.68,h))*select(1.0,0.57,side);
    let sun = u.sun.xy;
    let offset = p.x-sun.x+(column-0.5)*5.0;
    let distance = max(0.0,p.y-sun.y);
    let buried = smoothstep(152.0,181.0,sun.y);
    let beam = exp(-sq(offset/15.0)-distance*0.027);
    let gold = vec3f(1.04,0.641,0.048);
    let transit = exp(-sq((fract(t/14.0+0.18)-(1.0-h)*0.58-0.3)*25.0));
    let flash = pulse(u.clock.w-(1.0-h)*1.25) + transit*0.09;
    let flare = (0.9+0.41*id+0.20*lines.x+0.18*glint)*(1.0-buried*0.79);
    color += gold*exp(-distance*0.047)*flare*u.sun.z;
    color += vec3f(1.0,0.286,0.025)*beam*1.05*u.sun.z*(1.0-0.76*buried);
    color += vec3f(0.98,0.36,0.094)*flash*(0.43+0.84*id+lines.y)*flare;
    color += vec3f(0.18,0.44,1.0)*pow(max(0.0,cos(t*0.84+id*44.0)),24.0)
           * smoothstep(0.97,1.0,column)*0.18;
    return color;
}

@fragment fn expose(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let p = gate(pos.xy/u.size.xy);
    let direction = ray(p);
    let origin = vec3f(u.clock.z,EYE,0.0);
    let angle = u.clock.y;
    let cs = cos(angle);
    let sn = sin(angle);
    let rot = mat2x2f(cs,sn,-sn,cs);
    let ro = rot*(origin.xz-vec2f(0,55));
    let dir = rot*direction.xz;
    let rd = select(dir,vec2f(1e-6),abs(dir)<vec2f(1e-6));
    let box = vec2f(6.5,5.0);
    let a = (-box-ro)/rd;
    let b = (box-ro)/rd;
    let front = min(a,b);
    let back = max(a,b);
    let depth = max(front.x,front.y);
    let y = EYE+depth*direction.y;
    if (depth < min(back.x,back.y) && y>=0.0 && y<HEIGHT) {
        let hit = ro+rd*depth;
        return vec4f(glass(vec3f(hit.x,y,hit.y),front.x>front.y,p),1.0);
    }
    if (direction.y < 0.0) {
        let world = origin.xz - direction.xz*EYE/direction.y;
        return vec4f(meadow(world),1.0);
    }
    return vec4f(atmosphere(p),0.0);
}
`;

// Build the dark treeline once, in world coordinates. The fourth component
// weights each vertex's response to the wind, from roots to frond tips.
function grove() {
    let seed = 2301;
    const random = () => (seed = Math.imul(seed,1664525)+1013904223 >>> 0)/4294967296;
    const points = [];
    function strip(a,b,c,d) {
        points.push(...a,...b,...c, ...c,...b,...d);
    }
    function palm(x,z,h) {
        const lean = (random()-0.6)*h*0.15;
        const r = 0.026*h;
        strip([x-r,0,z,0],[x+r,0,z,0],[x+lean-r*0.6,h,z,0.05],[x+lean+r*0.6,h,z,0.05]);
        for (let i=0; i<10; i++) {
            const length = (0.12+random()*0.21)*h;
            const dx = Math.cos(i*2.4+z)*length;
            const dz = Math.sin(i*2.4+z)*length;
            const lift = 0.22+random()*0.76;
            let upper = [x+lean,h,z,0.05], lower = [x+lean,h-r,z,0.05];
            for (let j=1; j<=7; j++) {
                const f = j/7;
                const y = h + length*f*(lift-1.14*f);
                const thickness = (0.4+random())*r*1.34*Math.sin(f*3.13);
                const a = [x+lean+dx*f,y,z+dz*f,0.05+f*0.17];
                const b = [a[0],y-thickness,a[2],a[3]];
                strip(upper,lower,a,b);
                upper = a;
                lower = b;
            }
        }
    }
    // Receding rows and a low, ragged roofline across the other bank.
    for (let z=13; z<47; z+=0.74+random()*0.44) {
        palm(11.5+random()*0.44,z,1.76+random()*0.67);
        palm(-10.0-random()*0.8,z,1.18+random()*0.53);
    }
    for (const side of [-1,1]) {
        for (let i=0; i<84; i++) {
            const z = 13+random()*34;
            const x = side*(11+random()*14);
            const w = 0.4+random()*2.9;
            const h = 0.71+random()*(side<0 ? 1.31 : 0.34);
            strip([x,0,z,0],[x+side*w,0,z,0],[x,h,z,0],[x+side*w,h,z,0]);
        }
    }
    for (let i=0; i<1500; i++) {
        const x = random()*39-19.5, z = 21+random()*24;
        const h = 0.27+random()*0.88+0.17*Math.sin(x*0.9);
        strip([x,0,z,0],[x+0.18,0,z,0],[x-0.04,h,z,0.06],[x+0.12,h*0.86,z,0.06]);
    }
    return new Float32Array(points);
}

const horizon = common + /* wgsl */`
@group(0) @binding(1) var<storage,read> leaves: array<vec4f>;

@vertex fn trees(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let leaf = leaves[i];
    let t = u.clock.x;
    let gust = sin(2.8*t-leaf.z*1.28)+0.58*sin(5.2*t-leaf.x*1.63+leaf.y*1.8);
    let sway = vec3f(0.38,0.35,0.12)*gust*leaf.w*u.optics.x;
    return clip(project(leaf.xyz+sway));
}
@fragment fn ink() -> @location(0) vec4f {
    return vec4f(0.006,0.007,0.013,1.0);
}

struct Speck {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec3f,
}

@vertex fn seed(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Speck {
    let id = vec2f(f32(i%137u),f32(i/137u));
    let k = hash(id+16.1);
    let phase = hash(id+1.6);
    let z = 7.5+15.0*hash(id+6.1);
    let t = u.clock.x;
    let x = 31.0*(hash(id+0.5)-0.5);
    let floaty = smoothstep(0.90,1.0,phase);
    let gust = sin(0.74*t+z*0.61-x*0.39);
    let a = t*(0.58+0.66*k)+phase*49.0;
    let swell = exp(-sq((u.clock.w-1.42-(28.0-z)*0.049)/0.42));
    let dx = u.optics.x*(0.036*gust+floaty*(0.78*sin(a)+0.33*gust));
    let y = k*(0.083+floaty*(1.37+0.65*cos(a)+0.93*swell));
    let p = project(vec3f(x+dx,y,z));
    let uv = vec2f(f32(v & 1u),f32(v >> 1u))*4.0-1.0;
    let extent = 14.0/z*(0.48+k*0.71+0.37*floaty);
    let light = pow(max(0.0,sin(a*2.1+gust*0.72)),6.0);
    let energy = (0.08+light+0.9*swell)*(1.0-0.28*floaty)*k;
    let color = mix(vec3f(1.0,0.63,0.08),vec3f(1.0,0.98,0.63),phase)*energy;
    return Speck(clip(p+uv*extent),uv,color);
}
@fragment fn sparkle(in: Speck) -> @location(0) vec4f {
    return vec4f(in.color*exp(-dot(in.uv,in.uv)*4.0),0);
}
`;

// Eight diffuse rays share a rose halo that turns amber across the glass.
const printFilm = common + /* wgsl */`
@group(0) @binding(1) var plate: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
fn diffraction(delta: vec2f, facade: f32) -> vec3f {
    let t = u.clock.x;
    let angle = -u.sun.w;
    let ca = cos(angle);
    let sa = sin(angle);
    let aberration = vec2f(noise(delta*0.054+t*0.42),noise(delta*0.045-t*0.24));
    let p = mat2x2f(ca,sa,-sa,ca)*delta + aberration*2.4;
    let r = length(p);
    let streak = pulse(u.clock.w);
    let radius = 1.0+0.036*sin(1.34*t)+0.26*streak;
    var rays = 0.0;
    for (var i=0; i<4; i++) {
        let a = f32(i)*PI/4.0;
        let axis = vec2f(cos(a),sin(a));
        let d = abs(dot(p,axis))/radius;
        let cross = dot(p,vec2f(-axis.y,axis.x));
        let reach = 92.0-4.0*cos(a*4.0+0.74*t)+select(0.0,7.0,i==0);
        let width = 6.9+4.6*(1.0-smoothstep(22.0,reach*1.10,d));
        // Scatter a little light beyond each ray and feather the ends.
        let x = cross/(width+1.8*aberration.y);
        let profile = 0.86*exp(-sq(x)) + 0.14*exp(-sq(x*0.54));
        rays += profile*exp(-pow(d/reach,4.0));
    }
    let shimmer = noise(p*0.083+vec2f(t*0.62,-t*0.45));
    let hot = exp(-sq(length(p*vec2f(1,1.29))+shimmer*1.9)/sq(20.5));
    let eclipse = facade*smoothstep(154.0,181.0,u.sun.y);
    let curtain = max(eclipse,facade*smoothstep(0.0,18.0,delta.y));
    let pink = vec3f(1.0,0.395,0.127);
    let shaft = mix(pink,vec3f(0.54,0.122,0.081),curtain);
    let radiance = u.sun.z*(1.0+0.20*shimmer)*(1.0-0.77*eclipse);
    let halo = vec3f(0.60,0.193,0.089)*exp(-sq(r/37.0)) + vec3f(0.068,0.025,0.015)*exp(-sq(r/76.0));
    return radiance*(shaft*rays*0.96 + halo + vec3f(0.82,1.07,1.28)*hot*(1.0-eclipse));
}

@fragment fn print(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy/u.size.zw;
    let p = gate(uv);
    let frame = floor(u.clock.x*15.0);
    let seed = vec2f(frame%139.0,frame%83.0);
    let imperfection = vec2f(noise(p*0.69),noise(p*0.37+6.2));
    let px = vec2f(u.size.w/u.size.z,1.0)/500.0;
    let q = uv+px*(0.59*imperfection+0.18*(vec2f(hash(seed),hash(seed.yx))-0.5));
    var exposure = textureSampleLevel(plate,smp,q,0.0)*0.4;
    for (var i=0; i<6; i++) {
        let a = f32(i)*PI/3.0;
        exposure += textureSampleLevel(plate,smp,q+vec2f(cos(a),sin(a))*px*0.69,0.0)*0.10;
    }
    let d = p-u.sun.xy;
    let flare = diffraction(d,exposure.a);
    var color = exposure.rgb + flare;
    // Faint internal reflections from the front element of the lens.
    let ghost = d - vec2f(14,79) + (u.sun.xy-vec2f(250,153))*1.72;
    color += vec3f(0.075,0.18,0.38)*exp(-dot(ghost,ghost)/2.7)*u.sun.z;
    color += vec3f(0.03,0.07,0.16)*exp(-dot(ghost,ghost)/46.0)*u.sun.z;
    let ghost2 = p-vec2f(489,420)-(u.sun.xy-vec2f(250,153))*vec2f(2.6,0.45);
    color += vec3f(0.28,0.18,0.091)*exp(-sq(ghost2.x/28.0)-sq(ghost2.y/8.0)-sq((u.sun.y-153.0)/32.0))*u.sun.z;
    // Roll off the brightest channels gently so the core bleeds into the rays.
    let shoulder = max(color-0.80,vec3f(0));
    color = min(color,vec3f(0.80)) + 0.20*(1.0-exp(-shoulder/0.20));
    color *= 1.0-0.58*dot(uv-0.5,uv-0.5);
    let fine = hash(floor(pos.xy)+seed*17.0)+hash(floor(pos.xy)*0.93)-1.0;
    let emulsion = noise(p*0.57+seed)+0.48*noise(p*0.286);
    let texture = (fine*0.027+emulsion*0.032)*u.optics.y;
    color += texture*vec3f(0.63,0.8,1.0)*(0.30+0.67*color.b);
    return vec4f(color,1);
}
`;

let paused = false, panel = false;
let time = 0, flashTime = -10, yaw = 0, lift = 0, drag = null;
function reset() {
    mgfx.params.reset();
    time = yaw = lift = 0;
    flashTime = -10;
    paused = false;
    drag = null;
}
const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
canvas.addEventListener("mousedown", e => {
    if (e.button === 0 && !panel) drag = { x:e.clientX, y:e.clientY, yaw, lift, moved:false };
});
canvas.addEventListener("mousemove", e => {
    if (!drag) return;
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
    if (dx*dx+dy*dy>9) drag.moved = true;
    if (!drag.moved) return;
    yaw = clamp(drag.yaw+dx*2.3/canvas.height,-0.84,0.84);
    lift = clamp(drag.lift+dy*210/canvas.height,-89,27);
});
canvas.addEventListener("mouseup", () => {
    if (drag && !drag.moved) flashTime = time;
    drag = null;
});
canvas.addEventListener("blur", () => { drag = null; });
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key===" ") paused = !paused;
    if (key==="r") reset();
    if (key==="tab") { panel = !panel; drag = null; }
});

const controls = { Speed:speed, Brilliance:brilliance, Wind:wind, Grain:grain };
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(14,38,imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(290,canvas.width-28),0,imgui.Cond.Appearing);
    // Keep the sketch's keyboard shortcuts active while the controls are open.
    const flags = imgui.WindowFlags;
    if (imgui.begin("Newage",flags.NoSavedSettings | flags.NoNav | flags.NoFocusOnAppearing)) {
        for (const [label,p] of Object.entries(controls)) {
            p.value = imgui.sliderFloat(label,p.value,p.min,p.max);
        }
        imgui.separator();
        if (imgui.button(paused ? "Play [Space]" : "Pause [Space]")) paused = !paused;
        imgui.sameLine();
        if (imgui.button("Reset [R]")) reset();
        imgui.sameLine();
        if (imgui.button("Hide [Tab]")) panel = false;
    }
    imgui.end();
});

async function main() {
    if (!navigator.gpu) throw new Error("Newage needs WebGPU. Use mgfx run javascript/newage.js");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });
    const hdr = "rgba16float";
    const group = (pipeline,resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: resources.map((resource,binding) => ({ binding, resource })),
    });
    const shader = code => device.createShaderModule({code});
    const pipeline = (module,vertex,fragment,target) => device.createRenderPipeline({
        layout:"auto",
        vertex:{module,entryPoint:vertex},
        fragment:{module,entryPoint:fragment,targets:[target]},
        primitive:{topology:"triangle-list"},
    });
    const foliage = shader(horizon);
    const add = { operation:"add",srcFactor:"one",dstFactor:"one" };
    const expose = pipeline(shader(landscape),"quad","expose",{format:hdr});
    const ink = pipeline(foliage,"trees","ink",{format:hdr});
    const sparkle = pipeline(foliage,"seed","sparkle",{format:hdr,blend:{color:add,alpha:add}});
    const print = pipeline(shader(printFilm),"quad","print",{format});

    function storage(data) {
        const buffer = device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(buffer,0,data);
        return {buffer};
    }
    const data = new Float32Array(16);
    const params = {buffer:device.createBuffer({
        size:data.byteLength,usage:GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })};
    const geometry = grove();
    const tower = group(expose,[params]);
    const palms = group(ink,[params,storage(geometry)]);
    const seeds = group(sparkle,[params]);
    const sampler = device.createSampler({minFilter:"linear",magFilter:"linear"});

    let plate;
    function resize(width,height) {
        const scale = Math.min(1,Math.sqrt(2600000/(width*height)));
        const w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale));
        if (plate && w===plate.w && h===plate.h) return;
        if (plate) plate.texture.destroy();
        const texture = device.createTexture({
            size:[w,h],format:hdr,usage:GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        const view = texture.createView();
        plate = {w,h,texture,view,print:group(print,[params,view,sampler])};
    }

    let last;
    function frame(ms) {
        const dt = last===undefined ? 0 : clamp((ms-last)*0.001,0,0.083);
        last = ms;
        if (!paused) time += dt*speed.value;
        const surface = context.getCurrentTexture();
        const w = surface.width || canvas.width, h = surface.height || canvas.height;
        resize(w,h);
        const angle = yaw+0.32*Math.sin(time*0.117);
        const shift = 3.4*angle+0.11*Math.sin(time*0.33);
        const age = time-flashTime;
        const flash = (1-Math.exp(-age*9))*Math.exp(-age*1.46);
        const sunX = 250 + 8.4*Math.sin(time*0.23) - shift*6.7;
        const sunY = 153 + 3.8*Math.sin(time*0.31) + lift;
        const intensity = brilliance.value*(1+0.067*Math.sin(time*1.32)+flash*1.43);
        const aperture = 0.028+0.058*Math.sin(time*0.43)+0.065*angle+0.21*flash;
        data.set([
            plate.w,plate.h,w,h, time,angle,shift,age,
            sunX,sunY,intensity,aperture, wind.value,grain.value,
        ]);
        device.queue.writeBuffer(params.buffer,0,data);

        const encoder = device.createCommandEncoder();
        const pass = view => encoder.beginRenderPass({colorAttachments:[{
            view,loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:1},
        }]});
        function draw(pass,pipeline,bindings,count=3,instances=1) {
            pass.setPipeline(pipeline);
            pass.setBindGroup(0,bindings);
            pass.draw(count,instances);
        }
        const scene = pass(plate.view);
        draw(scene,expose,tower);
        draw(scene,ink,palms,geometry.length/4);
        draw(scene,sparkle,seeds,3,3800);
        scene.end();
        const film = pass(surface.createView());
        draw(film,print,plate.print);
        film.end();
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Newage";
await main();
