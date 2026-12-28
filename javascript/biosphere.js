// Biosphere — moonrise over a moving sea of nocturnal clouds.
// Inspired by Knut Fjørtoft's cover artwork for Biosphere's 1994 album Patashnik.
// https://biosphere.bandcamp.com/album/patashnik-reissue-with-bonus-album
//
// mgfx run javascript/biosphere.js --width 1280 --height 720
// mgfx compile javascript/biosphere.js --web -o Biosphere.html
//
// Drag to place the moon and relight the clouds, scroll to change altitude.
// Space pauses time, R returns to the opening view, Tab shows the controls.

const wind = mgfx.param("wind", { default: 1, min: 0, max: 4 });
const cover = mgfx.param("cover", { default: 0.5, min: 0, max: 1 });
const haze = mgfx.param("haze", { default: 1, min: 0, max: 2 });
const grain = mgfx.param("grain", { default: 1, min: 0, max: 2 });
const quality = mgfx.param("quality", { default: 0.8, min: 0.3, max: 1 });
mgfx.params.visible = false;

// Bake a repeatable volume once. Gradient noise shapes the large masses and
// inverted distances to jittered cell centres give them their rounded edges.
const noiseSize = 128;
const bake = /* wgsl */`
@group(0) @binding(0) var volume: texture_storage_3d<rgba8unorm, write>;

fn random(p: vec3i, period: i32) -> vec3f {
    var v = vec3u((p + period) % vec3i(period));
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    v ^= v >> vec3u(16u);
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    return vec3f(v) * (1.0 / 4294967296.0);
}

fn gradient(p: vec3f, period: i32) -> f32 {
    let q = p * f32(period);
    let cell = vec3i(floor(q));
    let f = fract(q);
    let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    var n = 0.0;
    for (var i = 0; i < 8; i++) {
        let c = vec3i(i, i >> 1, i >> 2) & vec3i(1);
        let g = normalize(random(cell + c, period) - 0.5);
        let k = select(1.0 - w, w, c == vec3i(1));
        n += dot(g, f - vec3f(c)) * k.x * k.y * k.z;
    }
    return n;
}

fn billows(p: vec3f, period: i32) -> f32 {
    let q = p * f32(period);
    let cell = vec3i(floor(q));
    let f = fract(q);
    var r = 1.5;
    for (var z = -1; z <= 1; z++) {
        for (var y = -1; y <= 1; y++) {
            for (var x = -1; x <= 1; x++) {
                let c = vec3i(x,y,z);
                let d = vec3f(c) + 0.1 + 0.8 * random(cell + c, period) - f;
                r = min(r, dot(d,d));
            }
        }
    }
    return 0.51 - sqrt(r);
}

@compute @workgroup_size(4,4,4)
fn generate(@builtin(global_invocation_id) id: vec3u) {
    let p = (vec3f(id) + 0.5) / f32(${noiseSize});
    let a = gradient(p, 4);
    let b = gradient(p, 9);
    let c = billows(p, 7);
    let d = billows(p, 16);
    let e = billows(p, 32);
    let f = gradient(p, 28);
    textureStore(volume, id, 0.5 + vec4f(
        0.79*a + 0.51*c + 0.29*b,
        0.73*d + 0.38*e + 0.23*f,
        0.77*b + 0.41*f,
        0.95*a + 0.46*b + 0.23*f));
}
`;

const common = /* wgsl */`
struct Uniforms {
    size: vec4f,       // cloud buffer xy, output zw
    moon: vec4f,       // centre in screen heights, radius, camera elevation
    air: vec4f,        // time, cover, haze, grain
    frame: vec4f,      // jitter sequence, history weight, time and height deltas
}
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var field: texture_3d<f32>;
@group(0) @binding(2) var wrap: sampler;
@group(0) @binding(3) var clouds: texture_2d<f32>;
@group(0) @binding(4) var linear: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

fn screen(uv: vec2f) -> vec2f {
    return (uv - 0.5) * vec2f(u.size.z / u.size.w, -1.0);
}

fn noise(p: vec3f) -> vec4f {
    return textureSampleLevel(field, wrap, p, 0.0) - 0.5;
}

fn square(x: f32) -> f32 { return x*x; }
`;

const march = common + /* wgsl */`
// Small curls rise through the body of each cloud as the larger masses drift.
// Sample obliquely so the periodic volume never tiles across the horizon.
const velocity = vec3f(0.052, 0.0, -0.039);
fn weather(p: vec3f) -> vec3f {
    let d = (p - velocity*u.air.x) * 0.160;
    return vec3f(0.848*d.x + 0.53*d.z, d.y, -0.53*d.x + 0.848*d.z) + vec3f(0.21, 0.1, 0.47);
}

fn mass(p: vec3f, q: vec3f) -> f32 {
    let n = noise(q);
    let height = 0.15 + p.z * 0.070 + 0.19 * cos(p.z*2.45 - 0.6) + (u.air.y-0.5)*0.64;
    return height - p.y + (0.735 + 0.115*p.z) * (n.r + n.g*0.42);
}

fn detail(q: vec3f) -> f32 {
    let drift = vec3f(-0.003, -0.007, 0.002) * u.air.x;
    let a = noise(q.yzx*3.47 + drift.yzx);
    let b = noise(q.zxy*11.3 + drift.zxy*4.3);
    return 0.27*a.g + 0.113*b.g + 0.06*b.b;
}

fn density(p: vec3f) -> f32 {
    let q = weather(p);
    return clamp((mass(p,q) + detail(q))*6.0, 0.0, 1.0);
}

fn coarse(p: vec3f) -> f32 {
    return clamp(mass(p, weather(p))*5.0, 0.0, 1.0);
}

// March a second ray toward the moon. Wider steps in the distance soften
// remote shadows. A longer mean free path models light scattered back in.
fn lighting(p: vec3f, l: vec3f, d: f32) -> f32 {
    let a = density(p + l * 0.045);
    let b = density(p + l * 0.124);
    let c = coarse(p + l * 0.27);
    let e = coarse(p + l * 0.55);
    let f = coarse(p + l * 1.13);
    let tau = 0.55*d + 1.4*a + 2.6*b + 4.8*c + 7.0*e + 8.0*f;
    return 1.38*exp(-tau*1.1) + 0.28*exp(-tau*0.21) + 0.18*exp(-tau*0.078);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy / u.size.xy;
    let s = screen(uv);
    if (s.y > 0.19) { return vec4f(0.0); }

    let jitter = fract(52.9829189 * fract(dot(pos.xy, vec2f(0.06711056, 0.00583715))) + u.frame.x);
    let dir = vec3f(s, 1.0);
    let light = normalize(vec3f(u.moon.xy + vec2f(0.0, 0.46), 1.0));
    let forward = exp(-dot(s-u.moon.xy, s-u.moon.xy)*2.2);
    let eye = vec3f(0.0, u.moon.w, 0.0);
    var z = 1.4 + jitter*0.06;
    var depth = 0.0;
    var opacity = 0.0;
    var color = vec3f(0.0);

    for (var i = 0; i < 176; i++) {
        if (z > 12.3 || opacity > 0.995) { break; }
        let p = eye + dir*z;
        let q = weather(p);
        let m = mass(p,q);
        if (m < -0.20) {
            z += min(0.32, -0.37*m);
            continue;
        }
        let stepSize = 0.024 + 0.0032*z;
        let d = clamp((m + detail(q))*6.0, 0.0, 1.0);
        if (d > 0.002) {
            let direct = lighting(p,light,d);
            let sky = 1.0 - coarse(p + vec3f(0,0.24,0));
            let alpha = (1.0-opacity) * (1.0-exp(-stepSize*25.0*d));
            var c = vec3f(0.006,0.011,0.123) + vec3f(0.0,0.044,0.15)*sky;
            c += vec3f(0.002,0.456,0.794) * direct * (0.52 + 0.24*forward);
            c += vec3f(0.21,0.37,0.25) * square(direct) * (0.20 + 0.29*forward);
            let lowMist = 1.0 - smoothstep(0.325,0.78,p.y + noise(q*2.0).a*0.22);
            let fog = min(0.008*z + 0.84*lowMist, 0.85);
            c = mix(c, vec3f(0.0,0.452,0.96), min(1.0,fog*u.air.z));
            color += c * alpha;
            depth += z * alpha;
            opacity += alpha;
        }
        z += stepSize;
    }

    let result = vec4f(color, opacity) * (1.0 - smoothstep(0.14,0.19,s.y));
    // Follow the moving air back to last frame's pixel.
    let distance = depth / max(0.01, opacity);
    let motion = (velocity.xy - s*velocity.z)*u.frame.z - vec2f(0.0,u.frame.w);
    let offset = motion / max(distance, 1.5) * vec2f(u.size.w/u.size.z, -1.0);
    let old = textureSampleLevel(clouds, linear, uv - offset, 0.0);
    return mix(result, old, u.frame.y);
}
`;

const sky = common + /* wgsl */`
fn hash(p: vec2f) -> vec3f {
    var a = fract(p.xyx * vec3f(0.1031,0.1030,0.0973));
    a += dot(a,a.yxz + 33.33);
    return fract((a.xxy+a.yxx)*a.zyx);
}

fn stars(p: vec2f) -> f32 {
    let cell = p*24.0;
    let h = hash(floor(cell));
    let d = (fract(cell) - mix(vec2f(0.1),vec2f(0.9),h.xy))*u.size.w/24.0;
    let intensity = pow(h.z,8.0);
    let r2 = dot(d,d);
    let size = max(0.55,u.size.w*0.00072);
    return intensity * (0.65*exp(-r2/(size*size)) + 0.08*exp(-r2/(14.0*size*size)));
}

fn basin(p: vec2f, centre: vec2f, axes: vec2f) -> f32 {
    return length((p - centre)/axes);
}

// A shadowed bowl with a pale ejecta blanket and a sunward rim.
fn impacts(n: vec3f, scale: f32) -> f32 {
    let p = n.xy * scale;
    let h = hash(floor(p));
    let rad = 0.04 + 0.18*pow(h.z,3.0);
    let delta = (fract(p) - 0.5 + 0.38*(h.xy - 0.5))/rad;
    let r = length(vec3f(delta,dot(delta,n.xy)/max(n.z,0.12)));
    let rim = exp(-square(4.0*(r-1.0)));
    return rim*(0.19 + 0.18*delta.y) - 0.22*(1.0-smoothstep(0.58,1.0,r))
           + 0.11*exp(-r*0.88);
}

// Impact basins on the visible hemisphere, broken up by ridges at
// progressively smaller scales. Work in 3D so the limb foreshortens.
fn lunar(n: vec3f) -> vec3f {
    let a = noise(n*0.47 + 0.2);
    let b = noise(n*1.52);
    let c = noise(n*4.65);
    let d = noise(n*16.8);
    let relief = 0.63*b.a + 0.52*c.a + 0.29*d.a;
    let p = vec2f(n.x*0.866 + n.y*0.50, n.y*0.866 - n.x*0.50) + a.ba*0.21 + b.ba*0.095 + c.ba*0.055;
    var sea = basin(p,vec2f(-0.51,0.12),vec2f(0.27,0.29));
    sea = min(sea,basin(p,vec2f(-0.20,0.43),vec2f(0.24,0.21)));
    sea = min(sea,basin(p,vec2f(-0.34,-0.18),vec2f(0.20,0.19)));
    sea = min(sea,basin(p,vec2f(0.18,0.54),vec2f(0.135,0.15)));
    sea = min(sea,basin(p,vec2f(0.37,0.18),vec2f(0.164,0.14)));
    sea = min(sea,basin(p,vec2f(0.72,0.31),vec2f(0.094,0.107)));
    sea = min(sea,basin(p,vec2f(0.57,-0.10),vec2f(0.10,0.12)));
    sea = min(sea,basin(p,vec2f(-0.18,0.77),vec2f(0.144,0.059)));
    let highlands = smoothstep(0.73,1.26,sea + relief + a.r*0.55);
    let scars = 0.76*impacts(n,6.25) + 0.75*impacts(n,13.9) + 0.62*impacts(n,29.5);
    let texture = 0.42*relief + 0.18*a.g + 0.165*d.g + scars;
    let albedo = clamp(0.29 + highlands*0.706 + texture, 0.04, 1.18);
    let rim = 0.72 + 0.28*smoothstep(0.0,0.48,n.z);
    return mix(vec3f(0.002,0.296,0.614),vec3f(1.07,1.14,1.18), albedo*rim);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy / u.size.zw;
    let s = screen(uv);
    let m = s - u.moon.xy;
    let r = length(m);
    let radius = u.moon.z;
    let air = 1.0 - smoothstep(-0.06,0.55,s.y);
    var color = mix(vec3f(0.037,0.028,0.23),vec3f(0.012,0.072,0.325),air);
    color += vec3f(0.00,0.186,0.404) * exp(-max(s.y,0.0)*8.4);
    color += vec3f(0.003,0.102,0.193)*exp(-r*r*4.2);
    color += vec3f(0.074,0.184,0.25)*exp(-max(0.0,r-radius)*35.0) * smoothstep(0.055,0.29,s.y)*0.37;
    color += stars(s) * smoothstep(0.04,0.42,s.y)*vec3f(0.76,0.91,1.0);

    // Wind-stretched wisps at the inversion hide the lower lunar limb.
    let v = vec3f(s.x - 0.0027*u.air.x, s.y*6.0, 0.46);
    let veil = noise(v*0.56).a + 0.51*noise(v*1.77).a + 0.24*noise(v*5.8).a;
    let clear = smoothstep(0.063,0.217,s.y + veil*0.036 + (1.0-u.air.z)*0.067);
    color += vec3f(0.013,0.061,0.104)*veil*air;
    if (r < radius + 1.0 / u.size.w) {
        let xy = m/radius;
        let n = vec3f(xy,sqrt(max(0.0,1.0-dot(xy,xy))));
        let edge = clamp((radius-r)*u.size.w + 0.5, 0.0, 1.0);
        let moonlight = lunar(n) * mix(vec3f(0.14,0.71,1.0),vec3f(1.0),clear);
        color = mix(color, moonlight, edge*clear);
    }

    let cloud = textureSampleLevel(clouds, linear, uv, 0.0);
    color = color*(1.0-cloud.a) + cloud.rgb;
    let mist = smoothstep(0.818,1.065,uv.y+veil*0.085) * u.air.z;
    color = mix(color,vec3f(0.003,0.561,1.10),min(mist,0.94));
    let vignette = dot(uv-0.5,uv-0.5);
    color *= 1.0 - vignette*0.54;

    // Keep the print grain fixed to the screen so it doesn't shimmer.
    let h = hash(pos.xy);
    let speckle = (h.x+h.y-1.0) + (h.z-0.5)*0.6;
    let print = sin((pos.x+pos.y)*2.8) * sin((pos.y-pos.x)*1.9);
    color += u.air.w*(speckle*0.082 + print*0.036)*vec3f(0.75,0.93,1.0);
    return vec4f(color,1.0);
}
`;

// The moon slowly rises and sets in the haze until placed by hand.
const clamp = (a, low, high) => Math.min(high, Math.max(low, a));
const openingHeight = 1.61;
let paused = false, dragging = false, panel = false;
let time = 0, frameCount = 0, settle = 0;
let moon = null, height = openingHeight, altitude = height;

function reset() {
    mgfx.params.reset();
    time = frameCount = 0;
    moon = null;
    altitude = height = openingHeight;
    paused = dragging = false;
}

function positionMoon(e) {
    moon = { x: e.clientX/canvas.width - 0.5, y: clamp(0.5 - e.clientY/canvas.height, 0.06, 0.29) };
    settle = 12;
}
canvas.addEventListener("mousedown", e => {
    if (e.button === 0 && !panel) {
        dragging = true;
        positionMoon(e);
    }
});
canvas.addEventListener("mousemove", e => { if (dragging) positionMoon(e); });
canvas.addEventListener("mouseup", () => { dragging = false; });
canvas.addEventListener("blur", () => { dragging = false; });
canvas.addEventListener("wheel", e => {
    if (!panel) altitude = clamp(altitude + e.deltaY*0.065, 1.05, 2.1);
});
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === " ") paused = !paused;
    if (key === "r") reset();
    if (key === "tab") { panel = !panel; dragging = false; }
});

const controls = { Wind: wind, "Cloud cover": cover, Haze: haze, "Film grain": grain, Quality: quality };
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(14, 14, imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(308, canvas.width-28), 0, imgui.Cond.Appearing);
    if (imgui.begin("Biosphere", imgui.WindowFlags.NoSavedSettings)) {
        for (const [label, p] of Object.entries(controls)) {
            const value = imgui.sliderFloat(label, p.value, p.min, p.max);
            if (value !== p.value) {
                p.value = value;
                settle = 12;
            }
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
    if (!navigator.gpu) throw new Error("Biosphere needs WebGPU. Use mgfx run javascript/biosphere.js");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });

    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: resources.map((resource, binding) => ({ binding, resource })),
    });
    const render = (code, format) => {
        const module = device.createShaderModule({ code });
        return device.createRenderPipeline({
            layout: "auto",
            vertex: { module, entryPoint: "vs" },
            fragment: { module, entryPoint: "fs", targets: [{ format }] },
            primitive: { topology: "triangle-list" },
        });
    };
    const field = device.createTexture({
        size: [noiseSize, noiseSize, noiseSize], dimension: "3d", format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    }).createView({ dimension: "3d" });
    const bakePipeline = device.createComputePipeline({
        layout: "auto", compute: { module: device.createShaderModule({ code: bake }), entryPoint: "generate" },
    });
    const init = device.createCommandEncoder();
    const compute = init.beginComputePass();
    compute.setPipeline(bakePipeline);
    compute.setBindGroup(0, group(bakePipeline, [field]));
    compute.dispatchWorkgroups(noiseSize/4, noiseSize/4, noiseSize/4);
    compute.end();
    device.queue.submit([init.finish()]);

    const data = new Float32Array(16);
    const buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const wrap = device.createSampler({
        minFilter: "linear", magFilter: "linear",
        addressModeU: "repeat", addressModeV: "repeat", addressModeW: "repeat",
    });
    const linear = device.createSampler({ minFilter: "linear", magFilter: "linear" });
    const marchPipeline = render(march, "rgba16float");
    const skyPipeline = render(sky, format);
    let targets;
    function resize(width, height) {
        // Bound the ray count on Retina displays. The sky stays at native resolution.
        const scale = quality.value * Math.min(1, Math.sqrt(1500000/(width*height)));
        const w = Math.max(1, Math.round(width*scale)), h = Math.max(1, Math.round(height*scale));
        if (targets && targets.w === w && targets.h === h) return;
        if (targets) targets.textures.forEach(t => t.destroy());
        const textures = [0,1].map(() => device.createTexture({
            size: [w,h], format: "rgba16float",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
        }));
        const views = textures.map(t => t.createView());
        const bindings = views.map(v => [{ buffer }, field, wrap, v, linear]);
        targets = {
            w, h, textures, views,
            march: bindings.map(b => group(marchPipeline, b)),
            sky: bindings.map(b => group(skyPipeline, b)),
        };
        frameCount = 0;
    }

    let last;
    function frame(ms) {
        const dt = last === undefined ? 0 : Math.min((ms-last)/1000,0.1);
        last = ms;
        const advance = paused ? 0 : dt*wind.value;
        time += advance;
        const lift = (altitude-height)*(1-Math.exp(-dt*6));
        height += lift;

        const surface = context.getCurrentTexture();
        const w = surface.width || canvas.width, h = surface.height || canvas.height;
        resize(w,h);
        const aspect = w/h;
        const radius = Math.min(0.193,0.269*aspect);
        const limit = aspect*0.48 - radius;
        const moonX = clamp(moon ? moon.x*aspect : 0.085*Math.sin(time*0.022), -limit, limit);
        const moonY = moon ? moon.y : 0.106 + 0.038*Math.sin(time*0.033);
        const weight = Math.min(frameCount/(frameCount+1), dragging ? 0.42 : 0.74);
        data.set([
            targets.w, targets.h, w, h,
            moonX, moonY, radius, height,
            time, cover.value, haze.value, grain.value,
            (frameCount*0.61803399)%1, weight, advance, lift,
        ]);
        device.queue.writeBuffer(buffer, 0, data);
        const encoder = device.createCommandEncoder();
        function draw(view, pipeline, bindings) {
            const pass = encoder.beginRenderPass({ colorAttachments: [{
                view, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 },
            }] });
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, bindings);
            pass.draw(3);
            pass.end();
        }
        // Let the jitter converge after changing the view, then reuse the
        // finished cloud image while paused. The surface still needs repainting.
        if (advance || Math.abs(lift) > 0.00001 || !frameCount) settle = 12;
        if (settle > 0) {
            const i = frameCount % 2;
            draw(targets.views[i], marchPipeline, targets.march[1-i]);
            frameCount++;
            settle--;
        }
        draw(surface.createView(), skyPipeline, targets.sky[(frameCount-1) % 2]);
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Biosphere";
await main();
