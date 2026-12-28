// LED Wall
// mgfx run javascript/led_wall.js --width 1280 --height 720
//
// Click the wall to send out a wave. Drag to look around, scroll to zoom.
// 1 / 2 / 3 change the animation, Space pauses, Tab opens controls, R resets.
//
// One texel per RGB package, in linear light. Both the camera and the floor
// see the same emitters, including parts of the display outside the picture.
const columns = 512, rows = 112, pitch = 0.05, plinth = 0.11; // metres
const mipCount = 5;
const patterns = ["Marbling", "Silk", "Interference"];
const speed = mgfx.param("speed", { default: 1, min: 0, max: 3 });
const pattern = mgfx.param("pattern", { default: 0, min: 0, max: 2 });
const hue = mgfx.param("hue", { default: 0, min: 0, max: 1 });
const brightness = mgfx.param("brightness", { default: 1, min: 0, max: 2 });
const bloom = mgfx.param("bloom", { default: 1, min: 0, max: 2 });
const reflection = mgfx.param("reflection", { default: 1, min: 0, max: 2 });
const roughness = mgfx.param("roughness", { default: 0.36, min: 0, max: 1 });
mgfx.params.visible = false;

const screen = /* wgsl */`
struct Vertex { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Vertex {
    let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Vertex(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0-xy.y));
}
`;

const common = screen + /* wgsl */`
struct Uniforms {
    view: vec4f,     // image dimensions, focal length and horizon in pixels
    eye: vec4f,      // camera position and palette offset
    lens: vec4f,     // sin and cos of yaw, time, brightness
    finish: vec4f,   // floor roughness, reflection strength, glow, pattern
    pulses: array<vec4f,4>,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

const PITCH = ${pitch};
const BASE = ${plinth};
const GRID = vec2f(${columns}, ${rows});
const WALL = GRID * PITCH;
const PI = 3.14159265;
fn sq(x: f32) -> f32 { return x*x; }

fn hash(p: vec2f) -> f32 {
    var q = fract(p.xyx * vec3f(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
`;

// The display controller. The texture's first row is the bottom strip of LEDs.
const drive = common + /* wgsl */`
fn spectrum(h: f32) -> vec3f {
    const colors = array<vec3f, 13>(
        vec3f(0.47,0.16,0.86), vec3f(0.81,0.23,0.97), vec3f(1.0,0.13,0.69),
        vec3f(0.98,0.09,0.38), vec3f(0.92,0.12,0.125), vec3f(1.0,0.49,0.18),
        vec3f(1.0,0.86,0.46), vec3f(0.27,0.83,0.48), vec3f(0.10,0.87,0.98),
        vec3f(0.18,0.55,1.0), vec3f(0.17,0.14,0.53), vec3f(0.29,0.095,0.61),
        vec3f(0.47,0.16,0.86)
    );
    let k = fract(h) * 12.0;
    let i = i32(k);
    let c = mix(colors[i],colors[i+1],smoothstep(-0.14,1.14,fract(k)));
    return pow(c,vec3f(2.52));
}

fn marble(p: vec2f, t: f32) -> f32 {
    var q = p * 1.19 + vec2f(0.16,0.2);
    q += 0.84 * sin(q.yx*1.35 + vec2f(0.41,-0.35)*t + vec2f(0.9,2.5));
    q += 0.44 * sin(q.yx*1.71 + vec2f(-0.31,0.42)*t + vec2f(3.2,0.4));
    let a = sin(dot(q, vec2f(1.24,0.63)) - t*0.54);
    let b = cos(dot(q, vec2f(-0.62,1.45)) + t*0.43);
    return 0.26 + 0.26*a + 0.28*b + 0.22*sin(q.x*0.9 + q.y + 1.6*b + t*0.28)
        + 0.13*cos(q.y*0.61 - q.x*0.7 - t*0.29) + t*0.038;
}

@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    let p = in.pos.xy * PITCH;
    let t = u.lens.z;
    var h = 0.0;
    var gain = 1.0;
    switch i32(u.finish.w) {
        case 1: {
            let y = p.y + 0.86*sin(p.x*1.3-t*0.8) + 0.47*sin(p.x*2.1 + p.y*1.5 + t*0.64);
            h = y*0.38 + p.x*0.11 + 0.15*sin(2.4*y-t) - t*0.17;
            gain = 0.14 + 0.94*sq(cos(y*2.9-t*0.85));
        }
        case 2: {
            let a = length(p - vec2f(3.0 + 1.8*sin(t*0.43), 2.2 + sin(t*0.72)));
            let b = length(p - vec2f(10.0 - 3.5*cos(t*0.52), 2.9 - 1.9*cos(t*0.38)));
            h = 0.29*a - t*0.22 + 0.17*sin(b*3.7-t*1.22);
            gain = 0.04 + sq(0.53 + 0.47*cos(a*5.2-b*3.3-t*1.7));
        }
        default: { h = marble(p,t+7.5); }
    }

    for (var i = 0; i < 4; i++) {
        let pulse = u.pulses[i];
        let age = t - pulse.z;
        if (pulse.w > 0.0 && age < 5.0) {
            let r = length(p - pulse.xy);
            let d = r - 3.6*age;
            let wave = exp(-sq(d*1.45)-0.32*r);
            h += 0.67*wave*cos(9.0*d);
            gain += 4.0*wave;
        }
    }
    let led = spectrum(h + u.eye.w);
    let calibration = 0.87 + 0.20*hash(in.pos.xy) + 0.06*hash(floor(in.pos.xy/16.0));
    return vec4f(led * gain * calibration * u.lens.w, 1.0);
}
`;

const gallery = common + /* wgsl */`
@group(0) @binding(1) var leds: texture_2d<f32>;
@group(0) @binding(2) var linear: sampler;

fn panel(p: vec2f, level: f32) -> vec3f {
    return textureSampleLevel(leds, linear, p/WALL, level).rgb;
}

// Periodic Gaussian, normalised to unit mean over a cell. Convolving the
// package with the pixel footprint adds their variances. At grazing angles
// the columns merge well before the rows do, so filter each independently.
fn comb(x: vec2f, variance: vec2f) -> f32 {
    let v = min(variance, vec2f(0.25));
    let a = -0.5/v;
    let g = exp(a*x*x) + exp(a*(x-1.0)*(x-1.0)) + exp(a*(x+1.0)*(x+1.0));
    let weight = mix(g*inverseSqrt(2.0*PI*v),vec2f(1.0),smoothstep(vec2f(0.15),vec2f(0.25),v));
    return weight.x*weight.y;
}

fn emit(p: vec2f, footprint: vec2f, cosine: f32) -> vec3f {
    let cell = p/PITCH;
    let centre = floor(cell) + 0.5;
    let f = cell - centre;
    let sigma = footprint/PITCH;
    let width = max(sigma.x,sigma.y);
    // Keep a single drive value across each resolved diode, then prefilter
    // its neighbourhood as the footprint grows to cover multiple packages.
    let uv = mix(centre,cell,smoothstep(vec2f(0.15),vec2f(0.42),sigma));
    let intensity = panel(uv*PITCH, log2(max(1.0,1.8*width)));
    let core = comb(f, sigma*sigma + sq(0.088));
    let lens = comb(f, sigma*sigma + sq(0.174));
    var profile = 0.61*core + 0.36*lens + 0.03;
    // At close range the dark socket and the glint off the bevel of the
    // clear encapsulant are visible. Fade them out below pixel scale.
    if (width < 0.105) {
        let r = length(f);
        let band = exp(-sq((r-0.29)/0.036));
        let glint = exp(-sq((r-0.235)/0.034))*saturate(0.42+f.x-2.1*f.y);
        let detail = 1.0 - smoothstep(0.024,0.105,width);
        profile *= 1.0 + detail*(1.7*glint-0.72*band);
    }
    // Generalised Lambertian source. One cosine is already accounted for
    // by the projected area of the panel.
    return intensity * profile * (0.64 * pow(cosine,0.34));
}

fn noise(p: vec2f) -> f32 {
    let q = floor(p);
    let f = fract(p);
    let s = f*f*(3.0-2.0*f);
    return mix(mix(hash(q),hash(q+vec2f(1,0)),s.x),
               mix(hash(q+vec2f(0,1)),hash(q+1.0),s.x),s.y) - 0.5;
}
fn grain(p: vec2f) -> vec2f {
    return vec2f(noise(p),noise(p+vec2f(138.3,99.7)));
}

// Diffuse irradiance of a vertical light field at a floor point. Substitute
// x = z*tan(a), y = length(x,z)*tan(b) in the form-factor integral. Sampling
// angles concentrates the budget on the closest strips even right at the toe.
fn bounce(p: vec3f) -> vec3f {
    let z = max(p.z,0.001);
    let a0 = atan(-p.x/z);
    let da = (atan((WALL.x-p.x)/z) - a0) / 4.0;
    var flux = vec3f(0.0);
    for (var i = 0; i < 4; i++) {
        let a = a0 + (f32(i)+0.5)*da;
        let r = z / cos(a);
        let x = p.x + r*sin(a);
        let b0 = atan(BASE/r);
        let db = (atan((BASE+WALL.y)/r) - b0) / 3.0;
        for (var j = 0; j < 3; j++) {
            let b = b0 + (f32(j)+0.5)*db;
            let y = r*tan(b) - BASE;
            let c = cos(a)*cos(b);
            let omega = da*db*cos(b);
            flux += panel(vec2f(x,y),log2(1.0+r*9.0)) * (sin(b)*omega*pow(c,0.34));
        }
    }
    return flux*(0.64/PI);
}

// A polished concrete slab. The normal varies in world space so the
// distorted image stays attached to the floor as the viewer moves.
fn stone(p: vec3f, ray: vec3f, pixel: vec2f) -> vec3f {
    let q = p.xz;
    let mottling = noise(q*1.9) + 0.56*noise(q*7.1);
    let grit = grain(q*82.0);
    let ridges = grain(q*vec2f(9.0,13.0)) + 0.73*grain(q*vec2f(17.0,34.0)) + 0.62*grit;
    let finish = u.finish.x;
    let slope = (ridges + grain(q*2.45)*0.54) * (0.085*finish);
    let n = normalize(vec3f(slope.x,1.0,slope.y));
    let r = reflect(ray,n);
    let nv = saturate(dot(-ray,n));
    let fresnel = 0.084 + 0.916*pow(1.0-nv,5.0);
    let distance = p.z/max(0.0001,-r.z);
    let hit = p.xy + distance*r.xy - vec2f(0,BASE);

    // Project a cone of microfacet slopes back onto the LED plane. The
    // specular lobe spreads along the floor as the return path lengthens.
    let alpha = 0.089*sq(finish) * (1.0 + 0.62*mottling);
    let spread = 2.0*alpha*distance*vec2f(nv,1.0) / max(-r.z,0.15);
    let sigma = sqrt(pixel*pixel + spread*spread);
    let edge = min(hit,WALL-hit)/max(sigma,vec2f(0.001));
    let mask = smoothstep(vec2f(-1.6),vec2f(1.6),edge);
    var specular = vec3f(0.0);
    if (r.z < 0.0 && mask.x*mask.y > 0.0) {
        specular = emit(hit,sigma,-r.z)*(mask.x*mask.y*fresnel);
    }

    let joint = abs(fract((q+vec2f(0.36,0.0))/3.2+0.5)-0.5)*3.2;
    let seam = smoothstep(0.0,0.016,min(joint.x,joint.y));
    let stoneColor = vec3f(0.0012,0.0013,0.0021) + 0.045*bounce(p);
    let polish = 1.37 + 0.68*mottling + 0.56*grit.y;
    return (stoneColor + u.finish.y*specular*polish)*(1.0+0.28*grit.x)*(0.42+0.58*seam);
}

// Unlit end of the exhibition hall, ceiling baffles and steel framing.
fn hall(p: vec3f) -> vec3f {
    let ceiling = p.y > 6.99;
    let q = select(select(p.zy,p.xy,p.z < -0.24),p.xz,ceiling);
    let d = abs(fract(q/vec2f(3.0,1.65)+0.5)-0.5);
    let gap = min(d.x,d.y);
    let rib = smoothstep(0.022,0.044,gap);
    let lip = exp(-sq((gap-0.054)/0.014));
    let body = 0.23 + 0.53*rib + lip*0.95;
    let nearest = clamp(p.xy, vec2f(0.0,BASE), WALL+vec2f(0,BASE));
    let spill = panel(nearest-vec2f(0,BASE),4.0)*exp(-0.45*length(p-vec3f(nearest,0.0)));
    return (vec3f(0.0015,0.0015,0.0029)+spill*0.006)*body*(1.0+noise(q*5.0)*0.25);
}

@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    let uv = (in.pos.xy - vec2f(u.view.x*0.5,u.view.w)) / u.view.z;
    let s = u.lens.x;
    let c = u.lens.y;
    let ray = vec3f(s + uv.x*c, -uv.y, uv.x*s - c);
    let dir = normalize(ray);
    let eye = u.eye.xyz;
    let k = max(-ray.z,0.0001);
    let t = eye.z/k;
    let wall = eye.xy + ray.xy*t;
    // Analytic screen-space derivatives on the wall and its mirror image.
    let pixel = 0.43*t/u.view.z * vec2f(1.0/k, sqrt(1.0+sq(ray.y*s/k)));
    let floorT = eye.y / max(-ray.y,0.0001);
    let endX = select(-1.4,WALL.x+1.4,ray.x>0.0);
    let endT = abs(endX-eye.x)/max(abs(ray.x),0.0001);
    let roofT = (7.0-eye.y)/max(ray.y,0.0001);
    let backT = (0.25+eye.z)/k;
    let roomT = min(min(endT,roofT),backT);
    var color = vec3f(0.0);
    if (t < min(roomT,floorT)) {
        let p = wall-vec2f(0,BASE);
        let edge = min(p,WALL-p)/pixel;
        let cover = smoothstep(vec2f(-1.25),vec2f(1.25),edge);
        if (cover.x*cover.y < 1.0) {
            if (p.y < 0.0 && wall.x >= 0.0 && wall.x < WALL.x) {
                let rim = smoothstep(BASE*0.87,BASE,wall.y);
                color = vec3f(0.0006,0.0007,0.0012) + panel(vec2f(wall.x,0.0),1.0)*(0.002+0.024*rim);
            } else {
                color = hall(eye + roomT*ray);
            }
        }
        if (cover.x*cover.y > 0.0) {
            color = mix(color,emit(p,pixel,-dir.z),cover.x*cover.y);
        }
    } else if (floorT < roomT) {
        let p = eye + ray*floorT;
        if (p.z > 0.0) {
            color = stone(p,dir,pixel);
        }
    } else {
        color = hall(eye + roomT*ray);
    }
    return vec4f(color,1.0);
}
`;

// Build power-of-two averages of the driver values for rough reflections.
// Also used to collect light at several radii for the camera bloom.
const reduce = screen + /* wgsl */`
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linear: sampler;
@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    return textureSampleLevel(source,linear,in.uv,0.0);
}
`;

const photograph = common + /* wgsl */`
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var linear: sampler;

fn glow(uv: vec2f, level: f32) -> vec3f {
    let d = exp2(level)*0.64/u.view.xy;
    return 0.25*(textureSampleLevel(scene,linear,uv+d,level).rgb
               + textureSampleLevel(scene,linear,uv-d,level).rgb
               + textureSampleLevel(scene,linear,uv+vec2f(d.x,-d.y),level).rgb
               + textureSampleLevel(scene,linear,uv-vec2f(d.x,-d.y),level).rgb);
}

@fragment fn fs(in: Vertex) -> @location(0) vec4f {
    var c = textureSampleLevel(scene,linear,in.uv,0.0).rgb;
    let halo = glow(in.uv,1.0)*0.084 + glow(in.uv,2.0)*0.04
             + glow(in.uv,3.0)*0.019 + glow(in.uv,4.0)*0.011;
    c += u.finish.z*halo;
    let corner = in.uv-0.5;
    c *= 1.0-0.68*dot(corner,corner);
    let peak = max(c.r,max(c.g,c.b));
    c += 0.13*peak*smoothstep(0.77,4.6,peak);
    c = saturate(c*(2.51*c+0.03)/(c*(2.43*c+0.59)+0.14));
    let grain = (hash(in.pos.xy)-0.5)*0.018;
    return vec4f(pow(c,vec3f(1.0/2.2))+grain,1.0);
}
`;

const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
let paused = false, panel = false, time = 0;
let yaw = 0, lift = 0, zoom = 1, wantedZoom = 1;
let camera, drag;
const pulses = new Float32Array(16);
function reset() {
    mgfx.params.reset();
    paused = false;
    drag = null;
    yaw = lift = time = 0;
    zoom = wantedZoom = 1;
    pulses.fill(0);
}

function view(w,h) {
    const focal = Math.max(1.08*h, 0.61*w);
    const opening = 1.39 - Math.atan(0.44*w/focal);
    const angle = clamp(opening+yaw, -1.13, 1.13);
    const s = Math.sin(angle), c = Math.cos(angle);
    // Travel along the wall while turning, keeping the near edge in frame.
    const focus = columns*pitch*0.5 - 7.75*Math.sin(2*angle);
    return { x: focus - 6.35*s, y: 1.68, z: 6.35*c, s, c,
             focal: focal*zoom/h, horizon: 0.49+lift, angle, opening };
}

function splash(x,y) {
    if (!camera) return;
    const v = camera;
    const u = (x-canvas.width*0.5)/(canvas.height*v.focal);
    const distance = v.z/(v.c-u*v.s);
    const px = v.x + distance*(v.s+u*v.c);
    const py = v.y + distance*(v.horizon-y/canvas.height)/v.focal - plinth;
    if (distance > 0 && px >= 0 && px < columns*pitch && py >= 0 && py < rows*pitch) {
        pulses.copyWithin(4,0,12);
        pulses.set([px,py,time,1]);
    }
}

canvas.addEventListener("mousedown", e => {
    if (e.button === 0 && !panel && camera) {
        drag = { x:e.clientX, y:e.clientY, angle:camera.angle, lift, moved:false };
    }
});
canvas.addEventListener("mousemove", e => {
    if (!drag) return;
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
    if (Math.hypot(dx,dy) > 3) drag.moved = true;
    if (drag.moved) {
        yaw = clamp(drag.angle - 2.4*dx/canvas.width,-1.13,1.13) - camera.opening;
        lift = clamp(drag.lift+dy/canvas.height,-0.36,0.34);
    }
});
canvas.addEventListener("mouseup", e => {
    if (drag && !drag.moved) splash(e.clientX,e.clientY);
    drag = null;
});
canvas.addEventListener("blur", () => { drag = null; });
canvas.addEventListener("wheel", e => {
    if (!panel) wantedZoom = clamp(wantedZoom*Math.exp(e.deltaY*0.09),0.72,4.5);
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === " ") paused = !paused;
    if (k === "r") reset();
    if (k === "tab") { panel = !panel; drag = null; }
    if (["1","2","3"].includes(k)) pattern.value = Number(k)-1;
});

const sliders = { Speed:speed, Hue:hue, Brightness:brightness, Bloom:bloom, Reflection:reflection, Roughness:roughness };
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(16,16,imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(330,canvas.width-32),0,imgui.Cond.Appearing);
    if (imgui.begin("LED Wall",imgui.WindowFlags.NoSavedSettings)) {
        pattern.value = imgui.combo("Pattern",Math.round(pattern.value),patterns);
        for (const [label,p] of Object.entries(sliders)) {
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
    if (!navigator.gpu) throw new Error("LED Wall needs WebGPU. Use mgfx run javascript/led_wall.js");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const hdr = "rgba16float";
    function pipeline(code, target = hdr) {
        const module = device.createShaderModule({ code });
        return device.createRenderPipeline({
            layout: "auto",
            vertex: { module, entryPoint: "vs" },
            fragment: { module, entryPoint: "fs", targets: [{ format:target }] },
            primitive: { topology: "triangle-list" },
        });
    }
    const group = (pipe, resources) => device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: resources.map((resource,binding) => ({ binding, resource })),
    });
    const data = new Float32Array(32);
    const uniforms = { buffer: device.createBuffer({
        size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }) };
    const linear = device.createSampler({ minFilter:"linear", magFilter:"linear", mipmapFilter:"linear" });
    const drivePipe = pipeline(drive), roomPipe = pipeline(gallery);
    const downPipe = pipeline(reduce), outputPipe = pipeline(photograph,format);
    const driveGroup = group(drivePipe,[uniforms]);

    function pyramid(w,h,reader) {
        const count = Math.min(mipCount,1+Math.floor(Math.log2(Math.max(w,h))));
        const texture = device.createTexture({
            size: [w,h], format: hdr, mipLevelCount: count,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        const levels = Array.from({length:count},(_,i) => texture.createView({ baseMipLevel:i, mipLevelCount:1 }));
        const down = levels.slice(0,-1).map(v => group(downPipe,[v,linear]));
        const read = group(reader,[uniforms,texture.createView(),linear]);
        return { w,h,texture,levels,down,read };
    }

    function draw(encoder,view,pipe,bindings) {
        const pass = encoder.beginRenderPass({ colorAttachments:[{
            view, loadOp:"clear", storeOp:"store", clearValue:{ r:0,g:0,b:0,a:1 },
        }] });
        pass.setPipeline(pipe);
        pass.setBindGroup(0,bindings);
        pass.draw(3);
        pass.end();
    }
    function render(encoder,buffer,pipe,bindings) {
        draw(encoder,buffer.levels[0],pipe,bindings);
        buffer.down.forEach((source,i) => draw(encoder,buffer.levels[i+1],downPipe,source));
    }

    const leds = pyramid(columns,rows,roomPipe);
    let scene, last;
    function frame(ms) {
        const dt = last === undefined ? 0 : clamp((ms-last)/1000,0,0.1);
        last = ms;
        if (!paused) time += dt*speed.value;
        zoom += (wantedZoom-zoom)*(1-Math.exp(-12*dt));
        const target = context.getCurrentTexture();
        const w = target.width || canvas.width, h = target.height || canvas.height;
        if (!scene || w !== scene.w || h !== scene.h) {
            if (scene) scene.texture.destroy();
            scene = pyramid(w,h,outputPipe);
        }
        camera = view(w,h);
        data.set([
            w,h,camera.focal*h,camera.horizon*h,
            camera.x,camera.y,camera.z,hue.value,
            camera.s,camera.c,time,brightness.value,
            roughness.value,reflection.value,bloom.value,Math.round(pattern.value),
        ]);
        data.set(pulses,16);
        device.queue.writeBuffer(uniforms.buffer,0,data);
        const encoder = device.createCommandEncoder();
        render(encoder,leds,drivePipe,driveGroup);
        render(encoder,scene,roomPipe,leds.read);
        draw(encoder,target.createView(),outputPipe,scene.read);
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "LED Wall";
await main();
