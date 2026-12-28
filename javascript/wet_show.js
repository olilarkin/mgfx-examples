// Wet Show  •  oil and dye between two glass plates
// mgfx run javascript/wet_show.js --width 1280 --height 720 --watch
// mgfx run javascript/wet_show.js --save-params show.json
// mgfx run javascript/wet_show.js --params show.json --headless --no-hidpi --width 1920 --height 1080 --video show.mp4 --fps 30 --frames 900
//
// 1–4 load plates, P changes just the colours, Tab opens the mixing desk.
// With the desk hidden, click to pour or drag to stir. Space pauses, R restarts,
// N mixes a new plate. Tilt a laptop with a motion sensor and the liquid runs
// downhill, the heavy inks first. L takes the way it is held now as level.
// The border is a tank that holds the liquid in, T opens and closes it. Set Border to zero for a full-bleed projection.
// 1 Ribbon, 2 Emulsion, 3 Squeeze, 4 Ultraviolet.
// Raise Coalescence to join drops sooner. Lower Surface tension for easier breakup.
// The simulation needs the WebGPU backend of 'mgfx run'.

window.title = "Wet Show";
const plates = ["Ribbon", "Emulsion", "Squeeze", "Ultraviolet"];
// Each row is six independent inks, the transmitted light, the keyline and the gate.
// Colours are sRGB. Add a row here or edit any swatch live.
const palettes = {
    "Fillmore":    ["ee138a","18134f","0875dc","fb5b16","ffcf22","8f238d", "fff4cc","240729","09040d"],
    "Tangerine":   ["e30c88","14115e","631366","e34209","ffdb0f","075530", "ffe8ac","300a24","090608"],
    "Solar":       ["9e1a12","ffce35","0956af","d24477","219978","763580", "fffbd4","3c1116","0d0609"],
    "Blacklight":  ["b00976","151052","0825a7","70137d","d4ae12","087d62", "ffe9de","0d062b","04020a"],
    "Peacock":     ["16d1bf","0a113b","066bac","ff8176","ffe596","2e4871", "faffec","081b30","020b13"],
    "Sepia":       ["f1bf77","201322","6e3334","bf5a32","fff4cd","452c2b", "fff8dd","1c0a16","130b13"]
};
const names = Object.keys(palettes);
const swatches = ["Ink 1", "Ink 2", "Ink 3", "Ink 4", "Ink 5", "Ink 6", "Light", "Outline", "Gate"];
const param = (name, value, min, max) => mgfx.param(name, {default: value, min, max});
const plate = param("plate", 1, 1, plates.length);
const seed = param("seed", 1, 1, 9999);
const rate = param("speed", 1, 0, 2);
const stir = param("stir", 1, 0, 2);
const tension = param("tension", 1, 0, 2);
const merge = param("coalescence", 1, 0, 2);
const viscosity = param("viscosity", 1, 0.1, 3);
const supply = param("supply", 1, 0, 2);
const drops = param("drops", 1, 0, 2);
const tilt = param("tilt", 1, 0, 3);
const tank = param("tank", 1, 0, 1);
const zoom = param("zoom", 1, 0.8, 2.5);
const gate = param("border", 1, 0, 1);
const grain = param("grain", 1, 0, 2);
const focus = param("softness", 1, 0, 3);
const gain = param("exposure", 1, 0.1, 2);
const gloss = param("gloss", 1, 0, 2);
const brush = param("pourInk", 1, 1, 6);
// -1 follows the plate. Every other value is a packed 0xRRGGBB colour.
const colours = swatches.map(s => param(s.toLowerCase().replace(" ", ""), -1, -1, 0xffffff));
mgfx.params.visible = false;
const unpack = v => [v >> 16, (v >> 8) & 255, v & 255].map(x => x / 255);
const pack = rgb => rgb.reduce((v, x) => v * 256 + Math.round(255 * Math.min(1, Math.max(0, x))), 0);
function rgb(i) {
    const v = colours[i].value;
    return unpack(v < 0 ? parseInt(palettes[names[Math.round(plate.value)-1]][i], 16) : Math.round(v));
}
let custom = null;
function currentPalette() {
    const row = colours.map((_, j) => pack(rgb(j)));
    const index = names.findIndex(n => palettes[n].every((hex, j) => row[j] === parseInt(hex, 16)));
    if (index>=0) return index;
    custom = row;
    return names.length;
}
function loadPalette(i) {
    colours.forEach((c, j) => {
        if (i<0) c.value = -1;
        else c.value = i===names.length ? custom[j] : parseInt(palettes[names[i]][j], 16);
    });
}
let reset = true, paused = false, panel = false;
function setPlate(i) {
    // A hand-mixed palette should survive a change of motion.
    loadPalette(currentPalette()===names.length ? names.length : -1);
    plate.value = i;
    reset = true;
}
const isTank = () => tank.value>=0.5;
function setTank(closed) {
    tank.value = +closed;
    reset = true;  // drops outside the walls cannot get in
}
const sliders = {Speed:rate, Stirring:stir, Viscosity:viscosity, "Surface tension":tension,
    Coalescence:merge, "Fresh ink":supply, Droplets:drops, Tilt:tilt, Zoom:zoom, Exposure:gain, Reflections:gloss,
    Softness:focus, Grain:grain, Border:gate};
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(14, 14, imgui.Cond.Once);
    imgui.setNextWindowSize(341, Math.min(canvas.height-28, 690), imgui.Cond.Once);
    if (imgui.begin("Wet Show", imgui.WindowFlags.NoSavedSettings)) {
        const p = imgui.combo("Plate", Math.round(plate.value)-1, plates);
        if (p !== Math.round(plate.value)-1) setPlate(p+1);
        const i = currentPalette();
        const choice = imgui.combo("Palette", i, custom ? [...names, "Custom"] : names);
        if (choice !== i) loadPalette(choice);
        for (let j=0; j<swatches.length; ++j) {
            const c = rgb(j), col = imgui.colorEdit3(swatches[j], c);
            if (pack(col) !== pack(c)) colours[j].value = pack(col);
        }
        imgui.separator();
        brush.value = imgui.combo("Click to pour", Math.round(brush.value)-1, swatches.slice(0,6))+1;
        const closed = imgui.checkbox("Tank", isTank());
        if (closed !== isTank()) setTank(closed);
        for (const [label, s] of Object.entries(sliders))
            s.value = imgui.sliderFloat(label, s.value, s.min, s.max);
        if (imgui.button(paused ? "Play" : "Pause")) paused = !paused;
        imgui.sameLine();
        if (imgui.button("Restart")) reset = true;
        imgui.sameLine();
        if (imgui.button("Remix")) seed.value = seed.value % 9999 + 1;
        imgui.sameLine();
        if (imgui.button("Hide [Tab]")) panel = false;
    }
    imgui.end();
});

canvas.addEventListener("keydown", e => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (/^[1-4]$/.test(k)) setPlate(Number(k));
    if (k === "p") loadPalette((currentPalette()+1) % (names.length+(custom ? 1 : 0)));
    if (k === "r") reset = true;
    if (k === "l") level = null;
    if (k === "t") setTank(!isTank());
    if (k === "n") seed.value = seed.value % 9999 + 1;
    if (k === " ") paused = !paused;
    if (k === "tab") panel = !panel;
});
// Gravity along the plate, in g: x to the right and y down the picture. The
// first reading counts as level, so the device need not lie flat to begin with.
let level = null, turned = 0;
const pull = [0,0], lean = [0,0];
window.addEventListener("devicemotion", e => {
    const a = e.accelerationIncludingGravity;
    if (a?.x == null) return;  // no sensor
    // The sensor reports the reaction to gravity, with y towards the hinge of a
    // laptop or the top of a phone. A phone can turn the picture against it.
    const angle = globalThis.screen?.orientation?.angle ?? 0;
    if (angle !== turned) level = null;
    turned = angle;
    const c = Math.cos(angle*Math.PI/180), s = Math.sin(angle*Math.PI/180);
    const now = [(a.y*s-a.x*c)/9.80665, (a.x*s+a.y*c)/9.80665];
    level ??= now;
    pull[0] = now[0]-level[0];
    pull[1] = now[1]-level[1];
});
globalThis.DeviceMotionEvent?.requestPermission();  // an iPhone asks at the first tap
function viewport() {
    const aspect = canvas.width / Math.max(canvas.height, 1);
    const height = Math.min(1, 1.92 / aspect) / zoom.value;
    return [height * aspect, height];
}
const hand = {down:false, x:0, y:0, prevX:0, prevY:0, pour:0};
function move(e) {
    const [w,h] = viewport();
    hand.x = (e.clientX/canvas.width-0.5)*w;
    hand.y = (e.clientY/canvas.height-0.5)*h;
}
canvas.addEventListener("mousedown", e => {
    if (panel || e.button !== 0) return;
    move(e);
    hand.down = true;
    hand.prevX = hand.x;
    hand.prevY = hand.y;
    hand.pour = 0.23;
});
canvas.addEventListener("mousemove", e => { if (hand.down) move(e); });
canvas.addEventListener("mouseup", () => hand.down = false);
canvas.addEventListener("blur", () => hand.down = false);

// The camera looks into the middle of a larger periodic plate. All physical
// coordinates are in picture heights, including the radii and brush positions.
const W = 336, H = 224, SCALE = 4;
const INITIAL = 768, COUNT = 1152;  // Leave slots for pinch-off on a freshly loaded plate.
const DROP_BYTES = 96;              // Six 16-byte rows in the WGSL Drop structure.
const common = /* wgsl */`
struct Settings {
    clock: vec4f,       // simulation time, dt, plate, seed
    view: vec4f,        // visible size, framebuffer size
    flow: vec4f,        // stir, tension, viscosity, droplet density
    lens: vec4f,        // gate, grain, defocus, exposure
    drag: vec4f,        // centre and velocity
    light: vec4f,       // gloss, squeeze envelope, reset, coalescence
    tilt: vec4f,        // acceleration along the plate, x and y, tank
    sources: array<vec4f, 5>,   // x, y, increment in radius squared, ink
    ink: array<vec4f, 9>,
}
@group(0) @binding(0) var<uniform> u: Settings;
const TAU = 6.283185307;
const box = vec2f(2.5, 1.666666667);
const texel = 1.0 / vec2f(${W}, ${H});
fn local(p: vec2f) -> vec2f { return p - box * round(p / box); }
fn uv(p: vec2f) -> vec2f { return p / box + 0.5; }
fn turn(p: vec2f) -> vec2f { return vec2f(-p.y,p.x); }
fn rot(p: vec2f, a: f32) -> vec2f { return p*cos(a) + turn(p)*sin(a); }
fn sq(a: f32) -> f32 { return a*a; }
// Distance to the rounded edge of the slide carrier, negative inside. The
// result is in picture heights of the window, before the zoom.
fn carrier(q: vec2f, size: f32) -> f32 {
    let squeeze = u.clock.z==3;
    let rad = select(0.043,0.075,squeeze)*size;
    let inset = select(vec2f(0.056,0.026),vec2f(0.005),squeeze)*size;
    let z = (abs(q)-0.5+inset)*vec2f(u.view.x/u.view.y,1)+rad;
    return length(max(z,vec2f(0)))+min(max(z.x,z.y),0.0)-rad;
}
// The same edge as the wall of a tank, in the coordinates of the plate
fn wall(p: vec2f) -> f32 {
    return select(-10.0,carrier(p/u.view.xy,u.lens.x)*u.view.y,u.tilt.z>0);
}
fn wallNormal(p: vec2f) -> vec2f {
    let e = vec2f(0.002,0);
    let g = vec2f(wall(p+e.xy)-wall(p-e.xy),wall(p+e.yx)-wall(p-e.yx));
    return g/max(1e-6,length(g));
}
fn hash(a: f32) -> f32 {
    var n = u32(a) * 747796405u + 2891336453u;
    n = ((n >> ((n >> 28u) + 4u)) ^ n) * 277803737u;
    return f32((n >> 22u) ^ n) * 2.3283064e-10;
}
fn noise(p: vec2f) -> f32 {
    let cell = floor(p);
    let f = smoothstep(vec2f(0),vec2f(1),fract(p));
    let n = 1000000.0 + cell.x + cell.y*937.0;
    return mix(mix(hash(n),hash(n+1),f.x),mix(hash(n+937),hash(n+938),f.x),f.y);
}
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i<<1u)&2u),f32(i&2u));
    return vec4f(p*2.0-1.0,0,1);
}
`;

// A shallow, viscous sheet. Backtrace momentum, diffuse it, apply plate drag
// and interfacial stress, then solve for pressure to remove divergence.
const momentum = common + /* wgsl */`
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var vel: texture_2d<f32>;
@group(0) @binding(3) var a: texture_2d<f32>;
@group(0) @binding(4) var b: texture_2d<f32>;
@group(0) @binding(5) var wake: texture_2d<f32>;

fn eddy(p: vec2f, c: vec2f, r: f32, spin: f32) -> vec2f {
    let d = local(p-c);
    return turn(d)*spin*exp(-dot(d,d)/(r*r));
}
fn drive(p: vec2f) -> vec2f {
    let mode = u.clock.z;
    let t = u.clock.x * select(1.0,0.54,mode==2) + (u.clock.w-1)*9.23 + select(0.0,4.8,mode==4);
    let q = TAU*p/box;
    // Rock the plate while making broad opposing strokes.
    var v = vec2f(0.23*cos(t*0.79-0.44), -0.186*sin(t*0.67+0.58));
    v += vec2f(0.19*sin(q.y+t*0.8),0.17*sin(q.x*2.0-t*0.96));
    v += eddy(p,vec2f(0.42*sin(t*0.83),-0.19*cos(t*1.13)),0.55,2.48*cos(t*0.69-0.4));
    v += eddy(p,vec2f(-0.53*cos(t*0.66),0.3*sin(t*1.24)),0.37,-2.75*sin(t*0.74+1.1));
    v += eddy(p,vec2f(0.58*cos(t*0.75),0.36*cos(t*1.43)),0.235,2.07*sin(t*1.79));
    v += eddy(p,vec2f(-0.28*sin(t*1.42),-0.4*cos(t*0.74)),0.138,-1.8*cos(1.62*t));
    v += eddy(p,vec2f(-0.25*cos(t*1.14),0.18*sin(t*1.02)),0.123,2.4*cos(t*1.38));
    v += eddy(p,vec2f(0.42*sin(t*1.45),0.3*cos(t*1.27)),0.078,2.3*sin(t*1.12));
    if (mode==2) {
        v = 0.29*v + vec2f(-0.15,0.1)*sin(q.x+q.y+t);
    }
    if (mode==4) { v = 1.22*v+eddy(p,vec2f(0.07,0.18*sin(t)),0.63,-1.23); }
    if (mode==3) {
        // The gradient of a lobed stream function drives alternating
        // outward fingers and inward necks during separation of the plates.
        let d = p - vec2f(0.02,-0.01);
        let r = max(0.001,length(d));
        let a0 = atan2(d.y,d.x);
        let a1 = 5.0*a0 + 0.58*sin(3.0*a0+0.55) + 0.14*t;
        let radial = 0.167*exp(-sq((r-0.336)/0.185));
        let tangential = 1.0 - 2.0*r*(r-0.336)/sq(0.185);
        let flower = (d*cos(a1)*(1.0+0.348*cos(3.0*a0+0.55))
                  - turn(d)*sin(a1)*tangential/5.0)*radial/r + turn(d)*0.085;
        let c = rot(vec2f(0.275,0.115),0.38*t);
        let whirl = eddy(p,c,0.31,5.4) + eddy(p,-c,0.32,5.9) + eddy(p,turn(c),0.23,-4.8);
        v = mix(0.56*v + whirl, flower, u.light.y);
    }
    return v*u.flow.x;
}
fn sampleV(x: vec2f) -> vec2f { return textureSampleLevel(vel,s,x,0).xy; }
// Diffuse-interface capillary force proportional to -sum(laplacian(c) grad(c)).
// Its gradient component is absorbed by the pressure projection.
fn stress(field: texture_2d<f32>, x: vec2f, mask: vec4f) -> vec2f {
    let c = textureSampleLevel(field,s,x,0);
    let l = textureSampleLevel(field,s,x-vec2f(texel.x,0),0);
    let r = textureSampleLevel(field,s,x+vec2f(texel.x,0),0);
    let t = textureSampleLevel(field,s,x-vec2f(0,texel.y),0);
    let d = textureSampleLevel(field,s,x+vec2f(0,texel.y),0);
    let lap = (l+r+t+d-4.0*c)*mask;
    return -vec2f(dot(lap,r-l), dot(lap,d-t));
}
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec4f {
    let x = f.xy*texel;
    let p = (x-0.5)*box;
    let dt = u.clock.y;
    let old = textureSampleLevel(vel,s,x,0);
    let q = x - dt*sampleV(x-0.5*dt*old.xy/box)/box;
    let mean = (sampleV(q+vec2f(texel.x,0))+sampleV(q-vec2f(texel.x,0))+
                sampleV(q+vec2f(0,texel.y))+sampleV(q-vec2f(0,texel.y)))*0.25;
    var v = mix(sampleV(q),mean,min(0.9,dt*19.0*u.flow.z));
    var imposed = drive(p);
    if (u.light.z==0) {
        // On a tilted plate the sheet slides downhill. The inks differ in
        // density, so the heavy ones overtake and fold into the light ones.
        let m = textureSampleLevel(a,s,x,0);
        let n = textureSampleLevel(b,s,x,0);
        let weight = dot(m,vec4f(0.45,1.0,0.8,0.3))+dot(n.xy,vec2f(0.1,0.65));
        // In a tank the walls hold up the average weight, and only the
        // difference between the inks sets them moving.
        let pull = select(0.5+2.6*weight,5.0*(weight-0.6),u.tilt.z>0);
        imposed += u.tilt.xy*pull/u.flow.z;
    }
    v = mix(v,imposed,1.0-exp(-dt*6.2/u.flow.z));
    v += dt*0.27*u.flow.y*(stress(a,x,vec4f(1))+stress(b,x,vec4f(1,1,0,0)));
    v += min(0.51,dt*23.0)*textureSampleLevel(wake,s,x,0).xy;
    let d = local(p-u.drag.xy);
    v += dt*12.0*u.drag.zw*exp(-dot(d,d)*56.0);
    if (u.light.z>0) { return vec4f(imposed,0,0); }
    return vec4f(v,old.z,0);
}
`;
const pressureBase = common + /* wgsl */`
@group(0) @binding(1) var field: texture_2d<f32>;
fn atCell(p: vec2i) -> vec4f {
    let dims = vec2i(textureDimensions(field));
    return textureLoad(field,(p+dims)%dims,0);
}
`;
// Use the quad vertex without the settings binding in the Poisson passes.
const divergence = pressureBase + /* wgsl */`
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec2f {
    let i = vec2i(f.xy);
    let v = atCell(i);
    let div = v.x-atCell(i-vec2i(1,0)).x+v.y-atCell(i-vec2i(0,1)).y;
    return vec2f(v.z*0.97,div);
}`;
const jacobi = pressureBase + /* wgsl */`
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec2f {
    let i = vec2i(f.xy);
    let q = atCell(i);
    let p = (atCell(i+vec2i(1,0)).x+atCell(i-vec2i(1,0)).x+
             atCell(i+vec2i(0,1)).x+atCell(i-vec2i(0,1)).x-q.y)*0.25;
    return vec2f(mix(q.x,p,0.87),q.y);
}`;
const project = pressureBase + /* wgsl */`
@group(0) @binding(2) var predicted: texture_2d<f32>;
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec4f {
    let i = vec2i(f.xy);
    let p = atCell(i).x;
    let grad = vec2f(atCell(i+vec2i(1,0)).x,atCell(i+vec2i(0,1)).x)-p;
    let v = textureLoad(predicted,i,0).xy-grad;
    return vec4f(v/max(1.0,length(v)*0.68),p,0);
}`;

// With walls the pressure has to act across the whole tank at once. That takes
// too many Jacobi passes, so solve it by red-black over-relaxation instead,
// starting from the previous step. Velocities sit on the right and lower faces
// of a cell, and nothing flows through a face next to a solid cell.
const tankBase = common + /* wgsl */`
const size = vec2i(${W},${H});
fn wrap(i: vec2i) -> vec2i { return (i+size)%size; }
fn at(i: vec2i) -> u32 { let j = wrap(i); return u32(j.x+j.y*size.x); }
fn liquid(i: vec2i) -> f32 { return step(wall((vec2f(wrap(i))+0.5)*texel*box-0.5*box),0.0); }
`;
const tankPressure = tankBase + /* wgsl */`
struct Cell { p: f32, div: f32, open: f32, right: f32, left: f32, down: f32, up: f32, pad: f32 }
@group(0) @binding(1) var predicted: texture_2d<f32>;
@group(0) @binding(2) var<storage,read_write> cells: array<Cell>;
@compute @workgroup_size(8,8)
fn begin(@builtin(global_invocation_id) id: vec3u) {
    let i = vec2i(id.xy);
    let c = liquid(i);
    let r = c*liquid(i+vec2i(1,0));
    let l = c*liquid(i-vec2i(1,0));
    let d = c*liquid(i+vec2i(0,1));
    let t = c*liquid(i-vec2i(0,1));
    let v = textureLoad(predicted,i,0).xy;
    let div = v.x*r-textureLoad(predicted,wrap(i-vec2i(1,0)),0).x*l
             +v.y*d-textureLoad(predicted,wrap(i-vec2i(0,1)),0).y*t;
    let p = select(cells[at(i)].p*c,0.0,u.light.z>0);
    cells[at(i)] = Cell(p,div,r+l+d+t,r,l,d,t,0);
}
fn relax(id: vec3u, colour: u32) {
    let i = vec2i(i32(id.x*2u+((id.y+colour)&1u)),i32(id.y));
    let c = cells[at(i)];
    if (c.open<0.5) { return; }
    let sum = c.right*cells[at(i+vec2i(1,0))].p+c.left*cells[at(i-vec2i(1,0))].p
             +c.down*cells[at(i+vec2i(0,1))].p+c.up*cells[at(i-vec2i(0,1))].p;
    cells[at(i)].p = mix(c.p,(sum-c.div)/c.open,1.93);
}
@compute @workgroup_size(8,8) fn red(@builtin(global_invocation_id) id: vec3u) { relax(id,0u); }
@compute @workgroup_size(8,8) fn black(@builtin(global_invocation_id) id: vec3u) { relax(id,1u); }
`;
const tankProject = tankBase + /* wgsl */`
struct Cell { p: f32, div: f32, open: f32, right: f32, left: f32, down: f32, up: f32, pad: f32 }
@group(0) @binding(1) var predicted: texture_2d<f32>;
@group(0) @binding(2) var<storage,read> cells: array<Cell>;
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec4f {
    let i = vec2i(f.xy);
    let c = cells[at(i)];
    let grad = vec2f(cells[at(i+vec2i(1,0))].p,cells[at(i+vec2i(0,1))].p)-c.p;
    let v = (textureLoad(predicted,i,0).xy-grad)*vec2f(c.right,c.down);
    return vec4f(v/max(1.0,length(v)*0.68),c.p,0);
}`;

// Six phase fractions + optical thickness and entrained air. Transporting
// fractions instead of RGB permits a complete palette swap at any instant.
const dye = common + /* wgsl */`
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var vel: texture_2d<f32>;
@group(0) @binding(3) var a: texture_2d<f32>;
@group(0) @binding(4) var b: texture_2d<f32>;
struct Film {
    @location(0) lo: vec4f,
    @location(1) hi: vec4f,
}
fn pigment(i: f32, h: f32, speck: f32) -> Film {
    return Film(1.0-step(vec4f(0.5),abs(vec4f(0,1,2,3)-i)),
                vec4f(1.0-step(vec2f(0.5),abs(vec2f(4,5)-i)),h,speck));
}
fn twist(p: vec2f, c: vec2f, r: f32, amount: f32) -> vec2f {
    let d = local(p-c);
    return p+rot(d,amount*exp(-dot(d,d)/sq(r)))-d;
}
fn fleck(p: vec2f) -> f32 {
    let cell = floor(p);
    let k = 1000000.0+cell.x+427.0*cell.y;
    let d = fract(p)-0.16-0.68*vec2f(hash(k),hash(k+71));
    return 1.0-smoothstep(0.01,0.04+0.22*pow(hash(k+53),7.0),length(d));
}
fn start(p: vec2f) -> Film {
    let mode = u.clock.z;
    let rnd = (u.clock.w-1.0);
    var q = p;
    let h = 0.55*noise(5.0*p) + 0.3*noise(16.0*p)+0.15*noise(36.0*p);
    let dust = fleck(p*12.0) + fleck(p*32.0);
    if (mode==3) {
        let r = length(p-vec2f(0.02,-0.01));
        let d = twist(p,vec2f(0.02,0),0.195,3.9);
        let w = noise(vec2f(11,22)*d+sin(12.0*d.yx));
        let red = r>0.343+0.041*(h-0.45) || (w>0.893 && r<0.273);
        return pigment(select(1.0,0.0,red),h+(w-0.5)*0.85,dust);
    }
    q += vec2f(0.35*sin(8.41*rnd),0.21*sin(3.7*rnd));
    q = twist(q,vec2f(-0.35,-0.125),0.32,1.73);
    q = twist(q,vec2f(0.41,0.085),0.38,-2.07);
    q = twist(q,vec2f(0.073,0.35),0.22,1.38);
    q = twist(q,vec2f(-0.018,-0.086),0.147,-1.5);
    q += 0.042*vec2f(noise(q*6.0),noise(q.yx*7.0))-0.021;
    let t = TAU*q/box;
    var band = fract(0.55+q.y/box.y+0.119*sin(t.x)+0.043*sin(2.0*t.x-t.y));
    if (mode==2) {
        let m = mix(p,q,0.21);
        band = fract(0.48+m.x/box.x+0.48*m.y/box.y+0.17*(h-0.5));
    }
    var i = 0.0;
    if (band>0.25) { i=5; }
    if (band>0.267) { i=0; }
    if (band>0.43) { i=1; }
    if (band>0.52) { i=2; }
    if (band>0.533) { i=0; }
    if (band>0.562) { i=3; }
    if (band>0.676) { i=4; }
    if (band>0.694) { i=1; }
    if (band>0.715) { i=2; }
    if (band>0.92) { i=1; }
    if (mode==2) {
        i = select(0.0,5.0,band<0.17);
        if (band>0.394) { i=2; }
        if (band>0.461) { i=1; }
        if (band>0.504) { i=0; }
        if (band>0.526) { i=5; }
        if (band>0.542) { i=4; }
        if (band>0.68) { i=5; }
        if (band>0.747) { i=3; }
    }
    if (mode==4) {
        if (band>0.436 && band<0.56) { i=2; }
        if (band>0.599 && band<0.66) { i=0; }
        if (band>0.69 && band<0.713) { i=5; }
    }
    // Tiny pockets caught in the sheet can stretch and pinch off. The top
    // plate also carries discrete, nearly spherical drops.
    let pocket = fleck(9.0*q+5.1)+0.8*fleck(21.0*p);
    if (pocket>0.44) { i = floor(noise(p*8.0)*6); }
    return pigment(i,h*0.72+0.28*noise(q*vec2f(5,30)),dust);
}
// In a thin gap a source of area pi*dR^2 displaces fluid radially by
// dR^2/(2r). Spread the source over the pipette bore to regularise r=0.
// Add all the fluxes before tracing so overlapping pours cannot stamp rings.
fn displacement(p: vec2f) -> vec2f {
    var ds = u.clock.y*textureSampleLevel(vel,s,uv(p),0).xy;
    for (var j=0; j<5; j++) {
        let src = u.sources[j];
        let d = local(p-src.xy);
        let rr = dot(d,d);
        let bore2 = 0.0012+0.015*src.z/u.clock.y;
        ds += 0.5*d*src.z*(1.0-smoothstep(0.01,0.51,rr))*inverseSqrt(sq(rr)+sq(bore2));
    }
    return ds;
}
@fragment fn fs(@builtin(position) f: vec4f) -> Film {
    let p = (f.xy/vec2f(textureDimensions(a))-0.5)*box;
    let dt = u.clock.y;
    if (u.light.z>0) { return start(p); }
    if (wall(p)>0) {
        return Film(textureSampleLevel(a,s,uv(p),0),textureSampleLevel(b,s,uv(p),0));
    }
    let mid = p-0.5*displacement(p);
    var origin = p-displacement(mid);
    let beyond = wall(origin);
    if (beyond>0) { origin -= wallNormal(origin)*beyond; }  // no ink comes out of the wall
    let y = uv(origin);
    var lo = textureSampleLevel(a,s,y,0);
    var hi = textureSampleLevel(b,s,y,0);
    for (var j=0; j<5; j++) {
        let src = u.sources[j];
        let d = local(mid-src.xy);
        let rr = dot(d,d);
        let bore2 = 0.0012+0.015*src.z/dt;
        if (rr<bore2 && src.z>0) {
            let h = noise(14.0*mid+u.clock.x*1.3);
            let w = noise(41.0*mid-u.clock.x*0.67);
            let fresh = pigment(src.w,0.07+0.56*h+0.3*w,0.33*smoothstep(0.85,0.96,w));
            let weight = 1.0-exp(-5.0*src.z/bore2*sq(1.0-rr/bore2));
            lo = mix(lo,fresh.lo,weight);
            hi = mix(hi,fresh.hi,weight);
        }
    }
    // Local phase separation counters numerical mixing. Retain the diffuse
    // interface, whose width sets the optical profile of each meniscus.
    let k = (1.6+2.7*u.flow.y)*dt;
    lo *= (1.0+k*lo);
    let end = hi.xy*(1.0+k*hi.xy);
    let total = max(0.0001, dot(lo,vec4f(1))+end.x+end.y);
    return Film(lo/total,vec4f(end/total,hi.zw));
}
`;

// A drop owns a fixed area (pi * mass at unit density). Its outline consists
// of two round caps and a neck along the principal axis of extension.
const bead = common + /* wgsl */`
struct Drop {
    pos: vec2f, r: f32, pigment: f32,
    axis: vec2f, speed: vec2f,
    mass: f32, extension: f32, fraction: f32, cooldown: f32,
    profile: vec4f,  // normalised cap radii, neck radius, centroid from the waist
    marks: vec2f, contact: f32, mate: u32,
    contrast: vec2f, bend: f32,
}
const slots = ${COUNT}u;
const corners = array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),
                              vec2f(-1,1),vec2f(1,-1),vec2f(1,1));
fn filament(b: f32, e: f32) -> f32 { return 0.72*b*e*sq(e*e*e); }
// Blend an ellipse into a pair of lobes only under sustained extension.
// Both sides have a horizontal tangent at the waist.
fn width2(x: f32, r: f32, g: vec3f, e: f32) -> f32 {
    let centre = r*e+filament(g.y,e);
    let ellipse = sq(0.5*(g.x+g.y))*(1.0-sq(x/(centre+r)));
    let dx = x-centre;
    var lobe = r*r-dx*dx;
    if (dx<0.0) {
        let q = max(0.0,1.0-sq(dx/max(1e-7,r*e)));
        let z = min(1.0,q/max(0.0001,1.4*(1.0-e)));
        lobe = mix(g.z*g.z,r*r,q*z*(2.0-z));
    }
    return mix(ellipse,lobe,smoothstep(0.38,0.83,e));
}
// Integrate both halves to preserve area and centre of mass during necking.
fn moments(r: f32, g: vec3f, e: f32) -> vec2f {
    let span = r*(1.0+e)+filament(g.y,e);
    var integral = vec2f(0);
    for (var i=0; i<16; i++) {
        let x = (f32(i)+0.5)*span/16.0;
        integral += vec2f(1,x)*sqrt(max(0.0,width2(x,r,g,e)));
    }
    return integral*(span/8.0);
}
fn profile(e: f32, fraction: f32) -> vec4f {
    if (e<=0.38) {
        let r = inverseSqrt(1.0+e+filament(1.0,e));
        return vec4f(r,r,r,0);
    }
    let a = sqrt(1.0-fraction);
    let b = mix(a,sqrt(fraction),smoothstep(0.38,0.78,e));
    let g = vec3f(a,b,b*(1.0-smoothstep(0.28,1.0,e)));
    let left = moments(a,g,e);
    let right = moments(b,g,e);
    let area = left.x+right.x;
    return vec4f(g,(right.y-left.y)/area)*sqrt(0.5*TAU/area);
}
fn lobes(drop: Drop) -> vec2f {
    let g = drop.profile;
    return (vec2f(-g.x,g.y)*drop.extension +
            vec2f(-1,1)*filament(g.y,drop.extension)-g.w)*drop.r;
}
`;

// Transfer drag and optical displacement from both ends to the bottom plate.
const coupling = bead + /* wgsl */`
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var vel: texture_2d<f32>;
@group(0) @binding(3) var<storage,read> drops: array<Drop>;
struct Splat {
    @builtin(position) clip: vec4f,
    @location(0) unit: vec2f,
    @location(1) motion: vec4f,
}
@vertex fn splat(@builtin(vertex_index) i: u32, @builtin(instance_index) j: u32) -> Splat {
    let drop = drops[j/2u];
    let side = j%2u;
    let r = drop.profile[side]*drop.r;
    let p = corners[i]*2.42;
    let c = drop.pos+drop.axis*lobes(drop)[side];
    let x = (c+p*r)/box*vec2f(2,-2);
    let weight = 0.5+0.5*smoothstep(0.1,0.94,drop.extension);
    return Splat(vec4f(x,0,1),p,vec4f(drop.speed,r,weight));
}
@fragment fn wake(f: Splat) -> @location(0) vec4f {
    let d = f.unit;
    let v = textureSampleLevel(vel,s,f.clip.xy*texel*0.5,0).xy;
    let force = (f.motion.xy-v)*exp(-dot(d,d)*0.95);
    let lens = d*f.motion.z*0.53*exp(-dot(d,d)*0.59);
    return vec4f(force,lens)*f.motion.w;
}
`;
const particles = bead + /* wgsl */`
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var vel: texture_2d<f32>;
@group(0) @binding(3) var a: texture_2d<f32>;
@group(0) @binding(4) var b: texture_2d<f32>;
@group(0) @binding(5) var<storage,read> before: array<Drop>;
@group(0) @binding(6) var<storage,read_write> after: array<Drop>;
fn flowAt(p: vec2f) -> vec2f { return textureSampleLevel(vel,s,uv(p),0).xy; }
fn current(p: vec2f) -> vec2f {
    var v = flowAt(p);
    for (var j=0;j<5;j++) {
        let src = u.sources[j];
        let d = local(p-src.xy);
        let rr = dot(d,d);
        let rate = src.z/max(0.00001,u.clock.y);
        v += select(0.21,0.067,u.clock.z==3)*d*rate*(1.0-smoothstep(0.01,0.51,rr))/(rr+0.006);
    }
    return v;
}
fn colourAt(p: vec2f) -> f32 {
    let x = textureSampleLevel(a,s,uv(p),0);
    let y = textureSampleLevel(b,s,uv(p),0);
    let m = array<f32,6>(x.x,x.y,x.z,x.w,y.x,y.y);
    var best = 0;
    for (var j=1;j<6;j++) { if (m[j]>m[best]) { best=j; } }
    return f32(best);
}
fn initial(id: u32, k: f32, mode: f32) -> Drop {
    if (id>=${INITIAL}u) { return Drop(); }
    let size = hash(k+6);
    var r = 0.002+0.058*pow(size,12);
    if (id<12u) { r=0.055+0.051*size; }
    if (mode==2) { r = 0.004+0.089*pow(size,4.7); }
    if (mode==3) { r = 0.002+0.024*pow(size,5.0); }
    if (mode==4) { r *= 0.82; }
    var p = (vec2f(hash(k+32),hash(k+41))-0.5)*box;
    var col = floor(hash(k+17)*6.0);
    if (hash(k+1)<select(0.40,0.91,mode==2)) {
        col = colourAt(p+0.11*vec2f(hash(k+3)-0.5,hash(k+4)-0.5));
    }
    var delay = 0.16+select(1.36,5.3,mode==2)*hash(k+13);
    if (mode==3) {
        col = select(1.0,2.0,hash(k+2)<0.19);
        if (id<10u) {
            let angle = TAU*(f32(id)+0.3+hash(k)*0.2)/10.0;
            p = vec2f(cos(angle),sin(angle))*(0.376+0.155*size);
            r = 0.035+0.044*hash(k+9);
            col = 2;
        } else if (length(p)<0.32) { col=0; }
        // A pair of blue drops rides the inward stroke of the squeeze.
        if (id==2u || id==3u) {
            p = select(vec2f(-0.16,0.307),vec2f(-0.087,0.181),id==2u);
            r = select(0.067,0.058,id==2u);
            delay = 1.32;
        }
        if (id>=160u && id<448u) {
            p = vec2f(0.4,0.24)*vec2f(hash(k+22)-0.5,hash(k+25)-0.5);
            col = floor(hash(k+37)*6.0);
            r = 0.005+0.042*pow(size,3.0);
            delay += 0.4;
        }
    }
    return Drop(p,r*sqrt(u.flow.w),col,vec2f(1,0),flowAt(p),r*r,0.0,
                0.24+0.26*hash(k+31),delay,vec4f(1,1,1,0),
                vec2f(hash(k+11),hash(k+39)),0,slots,vec2f(0),0);
}
// An elongated drop displaces more oil along its axis than across it.
fn reach(d: Drop, n: vec2f) -> f32 {
    let along = dot(n,d.axis);
    let extent = lobes(d)*along + d.profile.xy*d.r;
    return max(extent.x,extent.y);
}
@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) index: vec3u) {
    let id = index.x;
    let k = f32(id)*91.0 + u.clock.w*721.0;
    let mode = u.clock.z;
    let dt = u.clock.y;
    var drop = before[id];
    if (u.light.z>0) {
        drop = initial(id,k,mode);
        if (wall(drop.pos)>-0.5*drop.r) { drop = Drop(); }
    }
    if (drop.mass==0) { after[id]=Drop(); return; }
    var targetRadius = sqrt(drop.mass*u.flow.w);
    if (mode==3 && id>=160u && id<448u) {
        let age = u.clock.x-3.35-2.84*hash(k+12);
        if (age<=0) { drop.r=0; after[id]=drop; return; }
        targetRadius *= smoothstep(0.0,0.41,age);
    }
    if (u.light.z>0) { after[id]=drop; return; }
    drop.r = mix(drop.r,targetRadius,1.0-exp(-dt*6.0));
    drop.cooldown = max(0.0,drop.cooldown-dt);
    let r = drop.r;
    let p = drop.pos;
    var push = vec2f(0);
    var squeeze = vec2f(0);
    var nearest = slots;
    var best = 1.03;
    for (var j=0u; j<slots; j++) {
        let other = before[j];
        let d = local(p-other.pos);
        let rr = dot(d,d);
        let radii = r+other.r;
        if (rr>sq(2.3*radii) || rr<1e-12 || other.r<=0.0001) { continue; }
        let dist = sqrt(rr);
        let n = d/dist;
        let contact = reach(drop,-n)+reach(other,n);
        let overlap = contact-dist;
        let weight = other.mass/(drop.mass+other.mass);
        if (overlap>0.0) {
            push += n*overlap*weight;
            squeeze -= vec2f(n.x*n.x-n.y*n.y,2.0*n.x*n.y)*overlap*weight;
        }
        // Contact has to last long enough to drain the intervening film.
        // Only mutually chosen neighbours may exchange mass this step.
        if (u.light.w>0 && other.pigment==drop.pigment && drop.cooldown+other.cooldown==0 &&
            max(drop.extension,other.extension)<0.34 && min(r,other.r)>0.013 &&
            min(weight,1.0-weight)>0.095 && drop.mass+other.mass<0.015) {
            let proximity = dist/contact;
            if (proximity<1.34) {
                push -= n*weight*0.081*u.light.w*radii*(1.0-smoothstep(1.0,1.34,proximity));
            }
            if (proximity<best) { nearest=j; best=proximity; }
        }
    }
    drop.contact = select(0.0,drop.contact+dt,nearest!=slots && nearest==drop.mate);
    drop.mate = nearest;
    let slip = (0.91+0.16*drop.marks.x)*mix(1.0,0.43,u.light.y);
    let lag = select(0.026+1.25*r,0.009+0.28*r,mode==3);
    let v = current(p);
    let run = u.tilt.xy*min(1.0,14.0*r);  // large drops run ahead of the film
    drop.speed = mix(drop.speed,v*slip+run,1.0-exp(-dt/lag));
    let collision = push/max(1.0,length(push)/max(0.002,0.42*r));
    drop.pos = local(p+dt*drop.speed+select(min(0.59,dt*35.0),0.58,dt==0)*collision);
    let normal = wallNormal(drop.pos);
    let over = wall(drop.pos)+reach(drop,normal);
    if (over>0) {
        drop.pos -= normal*over;
        drop.speed -= normal*max(0.0,dot(drop.speed,normal));
    }
    if (dt>0 && r>0.003) {
        // Symmetric strain stretches the drop, rigid rotation only turns it.
        // A larger drop takes longer to round off under capillary pressure.
        let span = max(0.012,r);
        let dx = (current(p+vec2f(span,0))-current(p-vec2f(span,0)))/(2.0*span);
        let dy = (current(p+vec2f(0,span))-current(p-vec2f(0,span)))/(2.0*span);
        let spin = 0.5*(dx.y-dy.x);
        let strain = 0.5*vec2f(dx.x-dy.y,dx.y+dy.x)+squeeze*7.0;
        let dir = 0.5*atan2(strain.y,strain.x+1e-8);
        let axis = rot(drop.axis,spin*dt);
        var main = vec2f(cos(dir),sin(dir));
        if (dot(main,axis)<0) { main = -main; }
        let alignRate = 0.4+11.0*sq(1.0-drop.extension);
        drop.axis = normalize(mix(axis,main,1.0-exp(-dt*alignRate)));
        let ext = dot(strain,vec2f(sq(drop.axis.x)-sq(drop.axis.y),2.0*drop.axis.x*drop.axis.y));
        let resistance = select(0.76,0.45,mode==2)*mix(1.0,1.64,u.light.y);
        let capillary = resistance*(0.43+0.57*u.flow.y)*pow(0.066/r,0.80);
        let stress = max(0.0,ext)/capillary;
        let mobility = 1.0/(0.55+0.45*u.flow.z);
        let force = max(0.0,stress-0.28);
        let resting = min(0.20,0.22*stress);
        let limit = select(1.2,0.30,r<0.040 || drop.cooldown>0);
        let breaking = smoothstep(0.59,0.84,drop.extension);
        let targetLength = min(limit,resting+1.55*force*force+1.20*breaking);
        let velocity = clamp((targetLength-drop.extension)*4.3,-1.52,1.55);
        // The last stretch draws the neck into a filament before separation.
        drop.extension = clamp(drop.extension+velocity*dt*mobility/(1.0+0.47*breaking),0.0,1.0);
        drop.profile = profile(drop.extension,drop.fraction);
        // Transverse flow can bow the thread. This shear leaves the
        // cross-sectional area unchanged and dies away at the two caps.
        var bend = 0.0;
        if (drop.extension>0.4) {
            let end = r*drop.axis;
            let crossFlow = dot(v-0.5*(current(p+end)+current(p-end)),turn(drop.axis));
            bend = clamp(0.22*crossFlow/r,-0.16,0.16);
        }
        drop.bend = mix(drop.bend,bend,1.0-exp(-11.0*dt));
        drop.contrast *= exp(-dt*6.0*mobility);
    }
    after[id] = drop;
}

// Resolve mutual contacts and allocate daughter drops in a fixed order after
// the parallel force pass. No two invocations can claim the same slot.
@compute @workgroup_size(1)
fn exchange() {
    let drainTime = select(0.1,0.24,u.clock.z==2)*u.flow.z/max(0.001,u.light.w);
    var free = 0u;
    for (var i=0u;i<slots;i++) {
        var left = after[i];
        if (left.mass<=0) { continue; }
        if (left.extension>=1.0) {
            while (free<slots && after[free].mass>0) { free++; }
            if (free==slots) {
                // Keep the neck intact until another pair frees a slot.
                after[i].extension = 0.86;
                after[i].profile = profile(0.86,left.fraction);
                continue;
            }
            let w = left.fraction;
            // At pinch-off the end caps are the daughter circles. Keep the
            // centre of mass exact even with numerical integration error.
            let separation = (sqrt(w)+sqrt(1.0-w)+2.0*filament(sqrt(w),1.0))*left.r;
            left.cooldown = 0.92;
            left.extension = 0.0;
            left.profile = vec4f(1,1,1,0);
            left.mate = slots;
            left.contact = 0;
            left.bend = 0;
            left.contrast = vec2f(0);
            var right = left;
            left.pos = local(left.pos-left.axis*w*separation);
            right.pos = local(right.pos+right.axis*(1.0-w)*separation);
            let kick = left.axis*left.r*1.25;
            left.speed -= w*kick;
            right.speed += (1.0-w)*kick;
            left.mass *= 1.0-w;
            right.mass *= w;
            left.r *= sqrt(1.0-w);
            right.r *= sqrt(w);
            right.fraction = 0.23+0.27*hash(f32(i)+floor(u.clock.x*31.0));
            after[i] = left;
            after[free] = right;
            free++;
        } else if (left.mate>i && left.mate<slots && left.contact>drainTime) {
            let j = left.mate;
            var right = after[j];
            if (right.mate!=i || right.contact<drainTime) { continue; }
            if (left.mass<right.mass) { let tmp = left; left=right; right=tmp; }
            let delta = local(right.pos-left.pos);
            let mass = left.mass+right.mass;
            let w = right.mass/mass;
            let gap = length(delta);
            left.pos = local(left.pos+w*delta);
            left.speed = mix(left.speed,right.speed,w);
            left.contrast = right.marks-left.marks;
            left.marks = mix(left.marks,right.marks,w);
            if (gap<1e-7) { continue; }
            left.axis = delta/gap;
            // Match the existing distance between the two cap centres.
            left.extension = clamp(0.80+0.11*(0.5-w)+0.46*(gap/(left.r+right.r)-1.0),0.6,0.87);
            left.fraction = w;
            left.mass = mass;
            left.r = sqrt(sq(left.r)+sq(right.r));
            left.profile = profile(left.extension,w);
            left.cooldown = 0.66;
            left.mate = slots;
            left.contact = 0;
            after[i] = left;
            after[j] = Drop();
        }
    }
}
`;

// Projection. Light passing through a sloped interface leaves a dark line
// next to a narrow caustic. Keep the two plates in slightly different focus.
const optics = bead + /* wgsl */`
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var a: texture_2d<f32>;
@group(0) @binding(3) var b: texture_2d<f32>;
@group(0) @binding(4) var wake: texture_2d<f32>;
fn pigmentAt(x: vec2f) -> vec3f {
    let m = textureSampleLevel(a,s,x,0);
    let n = textureSampleLevel(b,s,x,0);
    return u.ink[0].rgb*m.x+u.ink[1].rgb*m.y+u.ink[2].rgb*m.z+
           u.ink[3].rgb*m.w+u.ink[4].rgb*n.x+u.ink[5].rgb*n.y;
}
fn sampleFilm(x: vec2f) -> vec3f {
    let m = textureSampleLevel(a,s,x,0);
    let n = textureSampleLevel(b,s,x,0);
    let tint = u.ink[0].rgb*m.x+u.ink[1].rgb*m.y+u.ink[2].rgb*m.z+
               u.ink[3].rgb*m.w+u.ink[4].rgb*n.x+u.ink[5].rgb*n.y;
    let edge = clamp(2.0*(1.0-dot(m,m)-dot(n.xy,n.xy)),0.0,1.0);
    let h = dot(m,vec4f(0.9,0.33,0.65,0.74))+dot(n.xy,vec2f(1.0,0.45));
    let caustic = smoothstep(0.32,0.87,h)*(1.0-edge);
    let thickness = n.z-0.5;
    var col = tint*(1.0+0.39*thickness);
    col = mix(col,u.ink[7].rgb,0.33*edge+0.39*n.w);
    col += u.ink[6].rgb*caustic*edge*0.48*u.light.x;
    return col;
}
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec4f {
    let p = (f.xy/u.view.zw-0.5)*u.view.xy;
    let offset = textureSampleLevel(wake,s,uv(p),0).zw;
    let x = uv(p-offset);
    let c = sampleFilm(x);
    let outside = pigmentAt(uv(p+offset*0.48));
    return vec4f(mix(c,outside,0.12),1);
}
@group(0) @binding(5) var<storage,read> drops: array<Drop>;
struct Point {
    @builtin(position) clip: vec4f,
    @location(0) xy: vec2f,
    @location(1) @interpolate(flat) id: u32,
}
@vertex fn dropVS(@builtin(vertex_index) i: u32, @builtin(instance_index) j: u32) -> Point {
    let drop = drops[j];
    let g = drop.profile;
    let gap = filament(g.y,drop.extension);
    let corner = corners[i];
    let span = select(g.x,g.y,corner.x>0.0)*(1.0+drop.extension)+gap;
    let p = corner*(vec2f(span,g.x+abs(drop.bend))+0.18);
    let offset = drop.axis*(p.x-g.w)+turn(drop.axis)*p.y;
    let pos = (drop.pos+offset*drop.r)*vec2f(2,-2)/u.view.xy;
    return Point(vec4f(pos,0,1),p,j);
}
@fragment fn dropFS(f: Point) -> @location(0) vec4f {
    let drop = drops[f.id];
    let g = drop.profile;
    let e = drop.extension;
    let axis = drop.axis;
    let x = f.xy.x;
    let bow = smoothstep(0.4,0.8,e)*(1.0-smoothstep(0.91,1.0,e));
    let y = f.xy.y-drop.bend*bow*exp(-sq(2.2*x));
    let cap = select(g.x,g.y,x>0);
    let centre = cap*e+filament(g.y,e);
    let dx = abs(x)-centre;
    let capNormal = vec2f(sign(x)*dx,y)/cap;
    let half2 = width2(abs(x),cap,g.xyz,e);
    let middle = (1.0-smoothstep(-0.5*cap,0.0,dx))*smoothstep(0.47,0.83,e);
    let scale = mix(cap,max(0.025,sqrt(max(0.0,half2))),middle);
    let distanceToEdge = (sqrt(max(0.0,scale*scale+y*y-half2))-scale);
    if (distanceToEdge>0.16) { discard; }
    let r = drop.r;
    // Carry the original optical densities into the joined shape until
    // the liquids have had time to mix.
    let blend = smoothstep(-0.21,0.21,x)-drop.fraction;
    let marks = drop.marks+blend*drop.contrast;
    let z = marks.x;
    let k = marks.y;
    let aa = min(0.48,(0.0012+0.006*z*z+0.55*u.view.y/u.view.w)/(r+0.00001));
    let mode = u.clock.z;
    let hue = u.ink[i32(drop.pigment)].rgb;
    let split = smoothstep(0.38,0.93,e);
    let ellipseNormal = vec2f(x/(centre+cap),y/(0.5*(g.x+g.y)));
    let normal = mix(ellipseNormal,capNormal,split);
    let p = axis*normal.x+turn(axis)*normal.y;
    let d = clamp(1.0+distanceToEdge/cap,0.0,1.16);
    let world = (f.clip.xy/u.view.zw-0.5)*u.view.xy;
    let refracted = uv(world+p*r*cap*(0.59-0.81*d*d)+vec2f(0.003,-0.003));
    let behind = pigmentAt(refracted);
    let core = exp(-dot(p,p)*2.9);
    let ring = exp(-sq((d-0.975)/(0.026+0.37*aa)));
    let rim = exp(-sq((d-0.915)/(0.024+0.52*aa)));
    let shape = dot(p,vec2f(-0.34,-0.78));
    let glass = select(0.075,1.0,mode==3);
    var col = hue*(0.93+0.1*core+0.042*shape-0.05*pow(d,6));
    col = mix(col,behind,(0.035+0.69*pow(k,3.5))*(1.0-glass*0.71));
    col = mix(col,u.ink[7].rgb,(0.19+0.3*z)*ring);
    let spotPos = mix((world-drop.pos)/r,p,split);
    let spot = (spotPos-vec2f(0.32*z-0.18,k*0.27-0.16))/(0.038+0.15*z);
    let pin = (1.0-smoothstep(0.055,0.16,k))*(1.0-smoothstep(0.7,1.3,length(spot)));
    col = mix(col,u.ink[7].rgb,0.82*pin);
    let lamp = vec2f((abs(p.x)-0.846)*26.0,(p.y+0.12)*7.9);
    let glint = exp(-dot(lamp,lamp));
    col += u.ink[6].rgb*(0.23*rim*(0.5-0.45*shape)+1.23*glint)*glass*u.light.x;
    let opacity = smoothstep(0.0005,0.002,r)*(1.0-smoothstep(-aa,min(aa,0.14),distanceToEdge));
    return vec4f(col*opacity,opacity);
}
`;
const projector = common + /* wgsl */`
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var image: texture_2d<f32>;
fn light(q: vec2f) -> vec3f { return textureSampleLevel(image,s,q,0).rgb; }
@fragment fn fs(@builtin(position) f: vec4f) -> @location(0) vec4f {
    let q = f.xy/u.view.zw;
    let p = q-0.5;
    let mode = u.clock.z;
    let age = u.clock.x;
    let height = u.view.w;
    let r2 = dot(p,p);
    let blur = (0.00248+0.004*r2)*u.lens.z*select(1.0,0.53,mode==3 || mode==2);
    let d = vec2f(height/u.view.z,1)*blur;
    var col = light(q)*0.10;
    for (var i=0; i<12; i++) {
        let v = rot(vec2f(1,0),f32(i)*2.4)*sqrt(f32(i+1)/5.0);
        col += 0.075*light(q+d*v);
    }
    // Falloff of the condenser lamp and the rounded edge of the slide carrier.
    let sdf = carrier(p,1.0);
    let falloff = 1.0-0.26*r2-1.12*r2*r2;
    let flicker = (hash(floor(age*24.0)+18.0)-0.5)*0.024;
    let beam = max(0.34,falloff)+flicker*u.lens.y;
    col *= beam*u.lens.w*select(0.93,0.79,mode==4);
    let aperture = 1.0-smoothstep(-0.0035,0.0035,sdf);
    let gateCol = u.ink[8].rgb+col*(0.075*exp(-abs(sdf)*29.0));
    col = mix(col,gateCol,u.lens.x*(1.0-aperture));
    let pix = floor(f.xy*min(1.0,720.0/height));
    let grain = hash(pix.x+pix.y*3719.0+floor(age*24.0)*3511.0)-0.5;
    col += (0.012+0.035*sqrt(max(0.0,dot(col,vec3f(0.333)))))*grain*u.lens.y;
    return vec4f(col,1);
}
`;

// Offset feeds give the current fresh material to fold, even over long runs.
function pipette(time, dt, index, mode) {
    const dense = mode===2, squeeze = mode===3;
    const fine = index>=2;
    const period = fine ? 1.29+index*0.22 : (dense ? 3.9 : 2.64) + index*0.79;
    const t = (time + (squeeze ? -2.64-index*0.18 : index*0.99-0.12))/period;
    if (t < 0 && squeeze) return [0,0,0,0];
    const cycle = Math.floor(t), age = (t-cycle)*period;
    const k = cycle+5*(Math.round(seed.value)-1);
    const angle = k*2.4+index*3.7+0.38+mode*0.17;
    const radius = (fine ? 0.099 : dense ? 0.21 : squeeze ? 0.28 : 0.318) + 0.051*Math.sin(k*9.35+index);
    const x = Math.cos(angle)*(squeeze ? (fine ? 0.51 : 0.25) : index===1 ? 0.79 : 0.61);
    const y = Math.sin(angle)*(squeeze ? (fine ? 0.39 : 0.22) : index===1 ? 0.47 : 0.39);
    const duration = fine ? 0.61 : 1.24+index*0.22;
    const speed = 1.0-Math.cos(2*Math.PI*Math.min(1,age/duration));
    const area = supply.value*radius*radius*speed*dt/duration;
    const sequence = squeeze ? [2,1,4,3,2,5,1,0,4,3,1,2] : [0,2,3,1,0,4,2,5,0,1,2,3];
    const n = k*2+index*3+(age<duration*0.23 ? 1 : 0) + (squeeze ? Math.floor(age*6) : 0);
    const ink = sequence[(n%sequence.length+sequence.length)%sequence.length];
    return [x,y,area,ink];
}

// Keep the pipettes over the tank.
function feed(time, dt, index, mode) {
    const [x,y,area,ink] = pipette(time,dt,index,mode);
    if (!isTank()) return [x,y,area,ink];
    const [w,h] = viewport().map(size => 0.42*size);
    return [Math.min(w,Math.max(-w,x)),Math.min(h,Math.max(-h,y)),area,ink];
}

async function main() {
    if (!navigator.gpu) throw new Error("Wet Show needs WebGPU. Use mgfx run javascript/wet_show.js");
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format});
    const half = "rgba16float", pair = "rg16float";
    const storage = (size, usage) => device.createBuffer({size,usage});
    const texture = (w,h,format) => device.createTexture({size:[w,h],format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING});
    const sampler = device.createSampler({magFilter:"linear",minFilter:"linear",
        addressModeU:"repeat", addressModeV:"repeat"});
    const clamp = device.createSampler({magFilter:"linear",minFilter:"linear"});
    const params = storage((12+swatches.length)*16,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
    const uniform = {buffer:params};
    function pipeline(code, formats, vs="vs", fs="fs", blend) {
        const module = device.createShaderModule({code});
        return device.createRenderPipeline({layout:"auto",vertex:{module,entryPoint:vs},
            fragment:{module,entryPoint:fs, targets:formats.map(format => blend ? {format,blend} : {format})},
            primitive:{topology:"triangle-list"}});
    }
    const group = (pipe,...resources) => device.createBindGroup({
        layout:pipe.getBindGroupLayout(0),
        entries:resources.map((resource,binding) => ({resource,binding})).filter(e=>e.resource)
    });
    const forcePipe = pipeline(momentum,[half]);
    const divPipe = pipeline(divergence,[pair]);
    const iterPipe = pipeline(jacobi,[pair]);
    const projection = pipeline(project,[half]);
    const tankModule = device.createShaderModule({code:tankPressure});
    const [tankBegin, tankRed, tankBlack] = ["begin","red","black"].map(entryPoint =>
        device.createComputePipeline({layout:"auto",compute:{module:tankModule,entryPoint}}));
    const tankProjection = pipeline(tankProject,[half]);
    const advect = pipeline(dye,[half,half]);
    const dropModule = device.createShaderModule({code:particles});
    const solver = entryPoint => device.createComputePipeline({layout:"auto",
        compute:{module:dropModule,entryPoint}});
    const integrate = solver("step");
    const exchange = solver("exchange");
    const tint = pipeline(optics,[half]);
    const add = {operation:"add",srcFactor:"one",dstFactor:"one"};
    const displace = pipeline(coupling,[half],"splat","wake",{color:add,alpha:add});
    const over = {operation:"add",srcFactor:"one",dstFactor:"one-minus-src-alpha"};
    const beads = pipeline(optics,[half],"dropVS","dropFS",{color:over,alpha:over});
    const show = pipeline(projector,[format]);

    const predicted = texture(W,H,half).createView();
    const velocity = texture(W,H,half).createView();
    const wake = texture(W*2,H*2,half).createView();
    const sides = [0,1];
    const pressure = sides.map(()=>texture(W,H,pair).createView());
    const phases = sides.map(()=>[0,1].map(()=>texture(W*SCALE,H*SCALE,half).createView()));
    const balls = sides.map(()=>({buffer:storage(COUNT*DROP_BYTES,GPUBufferUsage.STORAGE)}));
    const forceGroups = phases.map(fields=>group(forcePipe,uniform,sampler,velocity,...fields,wake));
    const wakeGroups = balls.map(buffer=>group(displace,null,sampler,velocity,buffer));
    const divGroup = group(divPipe,null,predicted);
    const iterGroups = pressure.map(view=>group(iterPipe,null,view));
    const projectGroup = group(projection,null,pressure[0],predicted);
    const cells = {buffer:storage(W*H*32,GPUBufferUsage.STORAGE)};
    const beginGroup = group(tankBegin,uniform,predicted,cells);
    const [redGroup, blackGroup] = [tankRed,tankBlack].map(pipe=>group(pipe,null,null,cells));
    const tankProjectGroup = group(tankProjection,null,predicted,cells);
    const dyeGroups = phases.map(fields=>group(advect,uniform,sampler,velocity,...fields));
    const ballGroups = sides.map(i=>group(integrate,uniform,sampler,velocity,...phases[1-i],balls[i],balls[1-i]));
    const exchangeGroups = balls.map(buffer=>group(exchange,uniform,null,null,null,null,null,buffer));
    const tintGroups = phases.map(fields=>group(tint,uniform,sampler,...fields,wake));
    const beadGroups = sides.map(i=>group(beads,uniform,sampler,...phases[i],null,balls[i]));
    let screen, picture, finalGroup;
    let side = 0, previous, time = 0, activeSeed, activePlate;

    function paint(encoder, views, pipe, bindings, drawDrops=false) {
        const pass = encoder.beginRenderPass({colorAttachments:views.map(view=>({
            view,loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:0}
        }))});
        pass.setPipeline(pipe);
        pass.setBindGroup(0,bindings);
        if (pipe===displace) pass.draw(6,2*COUNT);
        else pass.draw(3);
        if (drawDrops) {
            pass.setPipeline(beads);
            pass.setBindGroup(0,beadGroups[side]);
            pass.draw(6,COUNT);
        }
        pass.end();
    }
    function step(dt, target, settle=false) {
        time += dt;
        const mode = activePlate;
        const press = mode===3 ? Math.min(1,Math.max(0,(3.34-time)/1.18)) : 0;
        const vx = (hand.x-hand.prevX)/Math.max(dt,0.001);
        const vy = (hand.y-hand.prevY)/Math.max(dt,0.001);
        const dragScale = hand.down ? Math.min(1,1.5/Math.max(0.001,Math.hypot(vx,vy))) : 0;
        hand.prevX = hand.x;
        hand.prevY = hand.y;
        // The liquid takes a moment to follow a quick knock.
        const follow = 1-Math.exp(-dt*9);
        for (let j=0; j<2; ++j) lean[j] += (Math.min(1,Math.max(-1,pull[j]))-lean[j])*follow;
        const amount = Math.min(dt,hand.pour)*0.061;
        hand.pour -= Math.min(dt,hand.pour);
        const data = new Float32Array([
            time,dt,mode,activeSeed,...viewport(),screen.width,screen.height,
            stir.value,tension.value,viscosity.value,drops.value,
            gate.value,grain.value,focus.value,gain.value,
            hand.x,hand.y,vx*dragScale,vy*dragScale,
            gloss.value,press,+reset,merge.value,
            lean[0]*tilt.value,lean[1]*tilt.value,+isTank(),0,
            hand.x,hand.y,amount,Math.round(brush.value)-1,
            ...[0,1,2,3].flatMap(j => feed(time,dt,j,mode)),
            ...colours.flatMap((_,j)=>[...rgb(j),1])
        ]);
        device.queue.writeBuffer(params,0,data);
        const cmd = device.createCommandEncoder();
        if (dt>0 || reset) {
            paint(cmd,[predicted],forcePipe,forceGroups[side]);
            if (isTank()) {
                const solve = cmd.beginComputePass();
                solve.setPipeline(tankBegin);
                solve.setBindGroup(0,beginGroup);
                solve.dispatchWorkgroups(W/8,H/8);
                for (let i=0; i<60; i++) {
                    solve.setPipeline(i%2 ? tankBlack : tankRed);
                    solve.setBindGroup(0,i%2 ? blackGroup : redGroup);
                    solve.dispatchWorkgroups(W/16,H/8);
                }
                solve.end();
                paint(cmd,[velocity],tankProjection,tankProjectGroup);
            } else {
                paint(cmd,[pressure[0]],divPipe,divGroup);
                for (let i=0; i<10; i++) paint(cmd,[pressure[1-i%2]],iterPipe,iterGroups[i%2]);
                paint(cmd,[velocity],projection,projectGroup);
            }
            paint(cmd,phases[1-side],advect,dyeGroups[side]);
        }
        // Pack a fresh emulsion before it reaches the screen. Zero time
        // iterations resolve intersections without advancing the plate.
        const passes = settle ? 22 : dt>0 || reset ? 1 : 0;
        for (let j=0; j<passes; ++j) {
            const compute = cmd.beginComputePass();
            compute.setPipeline(integrate);
            compute.setBindGroup(0,ballGroups[side]);
            compute.dispatchWorkgroups(COUNT/64);
            side = 1-side;
            if (dt>0) {
                compute.setPipeline(exchange);
                compute.setBindGroup(0,exchangeGroups[side]);
                compute.dispatchWorkgroups(1);
            }
            compute.end();
        }
        reset = false;
        if (passes) paint(cmd,[wake],displace,wakeGroups[side]);
        if (target) {
            paint(cmd,[picture],tint,tintGroups[side],true);
            paint(cmd,[target],show,finalGroup);
        }
        device.queue.submit([cmd.finish()]);
    }
    function frame(ms) {
        const surface = context.getCurrentTexture();
        if (!screen || screen.width!==surface.width || screen.height!==surface.height) {
            if (screen) screen.destroy();
            screen = texture(surface.width,surface.height,half);
            picture = screen.createView();
            finalGroup = group(show,uniform,clamp,picture);
        }
        const delta = Math.min(0.067,Math.max(0,(ms-(previous ?? ms))/1000));
        previous = ms;
        if (reset || activePlate!==Math.round(plate.value) || activeSeed!==Math.round(seed.value)) {
            reset = true;
            time = 0;
            activePlate = Math.round(plate.value);
            activeSeed = Math.round(seed.value);
            hand.pour = 0;
        }
        const fresh = reset;
        if (fresh) step(0,null);
        const dt = paused || fresh ? 0 : delta*rate.value;
        const steps = Math.max(1,Math.ceil(dt*90-0.0001));
        for (let i=0; i<steps; ++i) step(dt/steps,i===steps-1 ? surface.createView() : null,fresh);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
await main();
