// Window Pane — the last few minutes of daylight on the lake.
// Inspired by the cover artwork for Coil's 1990 single "Windowpane".
// https://www.brainwashed.com/common/htdocs/discog/loci3.php
//
// mgfx run javascript/window_pane.js --width 900 --height 900
// mgfx compile javascript/window_pane.js --web -o window_pane.html
//
// Drag in the sky to set the sun. Touch the lake to make waves.
// Space pauses, Tab opens the controls, R returns to the opening shot.

const speed = mgfx.param("speed", { default: 1, min: 0.2, max: 2 });
const wind = mgfx.param("wind", { default: 1, min: 0, max: 2 });
const halation = mgfx.param("halation", { default: 1, min: 0, max: 1.8 });
const grain = mgfx.param("grain", { default: 1, min: 0, max: 2 });
mgfx.params.visible = false;

// A hand-drawn, articulated silhouette. Points are in a 600-unit square.
// Each contour starts at a point and continues in cubic Bezier segments.
function silhouette() {
    const vertices = [];
    function contour(joint, x, y, ...curves) {
        const points = [[x,y]];
        for (const [ax,ay,bx,by,cx,cy] of curves) {
            for (let j = 1; j <= 10; j++) {
                const t = j/10, s = 1-t;
                points.push([
                    s*s*s*x + 3*s*s*t*ax + 3*s*t*t*bx + t*t*t*cx,
                    s*s*s*y + 3*s*s*t*ay + 3*s*t*t*by + t*t*t*cy,
                ]);
            }
            x = cx;
            y = cy;
        }
        // Give the contours the same winding. The mask pass adds signed
        // triangle fans, so concavities cancel and overlapping joints unite.
        let area = 0;
        for (let i = 0; i < points.length; i++) {
            const [a,b] = points[i], [c,d] = points[(i+1) % points.length];
            area += a*d - b*c;
        }
        if (area < 0) points.reverse();
        for (let i = 2; i < points.length; i++) {
            vertices.push(...points[0],joint,0, ...points[i-1],joint,0, ...points[i],joint,0);
        }
    }

    // The shoulder and back merge with the head in the backlight.
    contour(0, 312,379,
        [312,393,307,401,307,414], [287,412,277,410,268,420],
        [261,446,256,481,273,508], [284,519,264,531,263,555],
        [312,562,379,564,426,553], [426,524,422,518,425,500],
        [427,487,423,483,424,475], [425,470,418,469,421,466],
        [423,459,416,459,419,454], [414,438,398,421,386,407],
        [375,400,372,393,371,379], [350,373,327,377,312,379]);

    // Only a break in the outline suggests which way the figure is facing.
    contour(1, 338,320,
        [343,320,344,312,353,313], [367,311,370,319,376,327],
        [382,334,384,346,385,356], [386,367,380,378,376,392],
        [372,399,376,407,374,415], [355,424,319,423,309,414],
        [310,401,308,393,305,386], [303,381,308,374,303,373],
        [300,372,292,374,297,368], [301,364,306,360,305,357],
        [305,352,315,346,319,338], [324,330,329,324,338,320]);

    // A foreshortened bend in the arm, almost lost against the torso.
    contour(2, 312,421,
        [290,413,273,432,265,425], [259,402,232,399,221,412],
        [211,423,195,432,187,447], [178,461,180,474,193,482],
        [210,486,234,487,249,494], [269,505,278,518,301,520],
        [321,493,343,445,312,421]);
    contour(3, 247,437,
        [263,431,266,403,265,388], [264,376,265,369,261,360],
        [268,355,277,353,286,356], [293,372,286,378,295,393],
        [300,401,298,411,309,426], [313,442,269,455,247,437]);

    // A single curled gesture, with a small opening for reflected light.
    contour(4, 266,373,
        [262,363,257,355,250,354], [243,357,239,347,244,338],
        [247,330,248,324,254,322], [258,320,262,325,263,320],
        [264,315,258,314,254,312], [249,310,254,306,260,307],
        [271,306,272,317,278,324], [281,330,281,335,286,340],
        [291,347,287,358,289,369], [283,376,272,378,266,373]);
    return new Float32Array(vertices);
}

// Rigid joints rotate around their attachment in the parent's local frame.
function transform(m,x,y) {
    return [m[0]*x - m[1]*y + m[2], m[1]*x + m[0]*y + m[3]];
}
function joint(parent, x, y, angle) {
    const [a,b] = transform(parent,x,y);
    const c = Math.cos(angle), s = Math.sin(angle);
    return [c,s,a-c*x+s*y,b-s*x-c*y];
}
function pose(t) {
    const breath = Math.sin(t*1.24);
    const reach = Math.sin(t*0.51);
    const body = [1,0,2.3*Math.sin(t*0.37),2.1*breath + 1.3*Math.sin(t*1.87)];
    const head = joint(body,344,393,0.039*Math.sin(t*0.44) - breath*0.009);
    const arm = joint(body,309,449,0.036*reach - 0.009*breath);
    const forearm = joint(arm,281,424,0.039*Math.sin(t*0.51));
    const hand = joint(forearm,276,364,0.078*Math.sin(t*0.71) + 0.026*reach);
    return [body,head,arm,forearm,hand];
}

const uniforms = /* wgsl */`
struct Uniforms {
    view: vec4f,       // target pixels, time, figure scale
    look: vec4f,       // sun position, wind, halation
    film: vec4f,       // grain, film frame, brush strength, inverse step count
    pointer: vec4f,    // wave injection in scene units, output pixels
    drops: array<vec4f,3>, // position, radius, impact
    joint: array<vec4f,5>,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

fn square(x: f32) -> f32 { return x*x; }

@vertex fn quad(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i & 1u)*4.0 - 1.0, f32(i >> 1u)*4.0 - 1.0, 0.0, 1.0);
}

// Inverse perspective on the water plane. One grid cell spans two world units.
fn waterPlane(p: vec2f) -> vec2f {
    let y = p.y - 523.0;
    return vec2f((p.x-300.0)*(1.0-0.002*y), y*(2.7-0.009*y));
}

fn waterUV(world: vec2f) -> vec2f {
    return (world + vec2f(1024,1080)) / vec2f(2048,1280);
}
`;

const figure = uniforms + /* wgsl */`
@group(0) @binding(1) var<storage,read> vertices: array<vec4f>;

@vertex fn silhouette(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let v = vertices[i];
    let m = u.joint[u32(v.z)];
    let p = vec2f(dot(v.xy,vec2f(m.x,-m.y)),dot(v.xy,m.yx)) + m.zw;
    let uv = (p - vec2f(120,235)) / 340.0;
    return vec4f(uv*vec2f(2,-2) + vec2f(-1,1),0,1);
}

@fragment fn ink(@builtin(front_facing) front: bool) -> @location(0) vec4f {
    return vec4f(select(-1.0,1.0,front));
}
`;

// Damped wave equation on a horizontal grid, with absorbing borders.
const simulate = uniforms + /* wgsl */`
@group(0) @binding(1) var state: texture_2d<f32>;
@group(0) @binding(2) var next: texture_storage_2d<rgba16float,write>;

fn splash(p: vec2f, centre: vec2f, radius: f32) -> f32 {
    let delta = p - centre;
    let r2 = dot(delta,delta)/(radius*radius);
    return (1.0-r2)*exp(-r2);
}

@compute @workgroup_size(8,8)
fn step(@builtin(global_invocation_id) id: vec3u) {
    let i = vec2i(id.xy);
    let p = vec2f(i)*2.0 - vec2f(1023,1079);
    let h = textureLoad(state,i,0).xy;
    let lap = textureLoad(state,i+vec2i(-1,0),0).x + textureLoad(state,i+vec2i(1,0),0).x
            + textureLoad(state,i+vec2i(0,-1),0).x + textureLoad(state,i+vec2i(0,1),0).x - 4.0*h.x;
    let edge = min(i,vec2i(1023,639)-i);
    let damping = 0.992 * smoothstep(0.0,24.0,f32(min(edge.x,edge.y)));
    var impulse = u.film.z * splash(p,waterPlane(u.pointer.xy),10.0);
    for (var k = 0; k < 3; k++) {
        let d = u.drops[k];
        impulse += d.w*splash(p,waterPlane(d.xy),5.5);
    }
    // The bather displaces water on each breath.
    let delta = (p - vec2f(50,0))/vec2f(73,17);
    let wake = sin(u.view.z*3.3) * exp(-dot(delta,delta));
    let velocity = (h.y + 0.41*lap + impulse*u.film.w + 0.013*wake)*damping;
    textureStore(next,i,vec4f((h.x+velocity)*damping,velocity,0,0));
}
`;

const common = uniforms + /* wgsl */`
fn hash(p: vec2f) -> f32 {
    var q = fract(p.xyx * vec3f(0.1031,0.1030,0.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}

fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let k = f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2f(1,0)),k.x),
               mix(hash(i+vec2f(0,1)),hash(i+vec2f(1,1)),k.x),k.y)-0.5;
}

fn fbm(q: vec2f) -> f32 {
    let rot = mat2x2f(1.67,1.24,-1.24,1.67);
    var p = q;
    var n = 0.0;
    var a = 1.0;
    for (var i = 0; i < 5; i++) {
        n += a*noise(p);
        p = rot*p + 7.7;
        a *= 0.51;
    }
    return n;
}
`;

const scene = common + /* wgsl */`
@group(0) @binding(1) var mask: texture_2d<f32>;
@group(0) @binding(2) var waves: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;

fn body(p: vec2f) -> f32 {
    let local = (p-vec2f(300,523))/u.view.w + vec2f(300,523);
    let uv = (local-vec2f(120,235))/340.0;
    return min(abs(textureSampleLevel(mask,smp,uv,0.0).x),1.0);
}

fn crown(x: f32, period: f32) -> f32 {
    let i = floor(x/period);
    let h = hash(vec2f(i,period));
    let f = (fract(x/period)-0.5)*2.0;
    return (1.0-f*f)*h*h;
}

fn ridge(x: f32) -> f32 {
    let hill = 41.0 + 73.0*exp(-square((x-272.0)/183.0))
             + 8.0*fbm(vec2f(x*0.016,3.7)) + 3.0*noise(vec2f(x*0.35,1.7));
    let trees = (10.0*crown(x+6.1,22.0) + 4.0*crown(x,8.5)
              + 2.7*crown(x,2.0))*smoothstep(16.0,80.0,abs(x-277.0))
              + 10.0*exp(-square((x-209.0)/13.0)) + 21.0*exp(-square((x-323.0)/14.0));
    return hill - trees;
}

fn valley(p: vec2f) -> vec3f {
    let t = u.view.z;
    let sun = u.look.xy;
    let v = p - sun;
    let r = length(v);
    let heat = noise(vec2f(p.x*0.063,p.y*0.31+t*0.84)) + 0.55*noise(p*0.43 - t*0.8);
    let light = 1.0 - smoothstep(20.9,22.7,r + heat*2.0);
    let cloud = fbm(p*vec2f(0.009,0.022) + vec2f(-t*0.013,4.8));
    let scattering = exp(-square(r/105.0))*(1.0+0.13*cloud);
    var sky = mix(vec3f(0.65,0.094,0.149),vec3f(0.83,0.214,0.105),scattering);
    sky += vec3f(0.153,0.541,0.068)*exp(-square(r/65.0));
    sky += vec3f(0.06,0.042,0.021)*cloud;
    sky = mix(sky,vec3f(1.23,1.07,0.76),light);

    // Two wooded banks. Distant crowns dissolve into the red air.
    let x = p.x;
    let leaves = fbm(p*vec2f(0.174,0.111) + vec2f(0.022*t,1.7));
    let treetop = (length((p-vec2f(210,73))/vec2f(10.5,17.5))-1.0)*9.0 + leaves*6.5;
    let trunk = max(abs(x-210.0)-1.25,83.0-p.y);
    let distance = min(min(treetop,trunk),ridge(x) - p.y + heat*1.3 + leaves*3.6);
    let forest = smoothstep(-2.0,2.0,-distance);
    let front = 1.0 - smoothstep(-1.0,1.0,60.0 + 86.0*exp(-square((x-264.0)/168.0))
              + 19.0*fbm(vec2f(x*0.0105,7.1)) - 8.0*crown(x,11.2) - p.y);
    let shade = vec3f(0.100,0.068,0.082);
    let bank = shade + vec3f(0.021,0.006,0.008)*(1.0-front);
    let glow = exp(-pow(r/108.0,3.65))*(0.94+0.12*cloud);
    let above = smoothstep(-42.0,12.0,ridge(sun.x)-sun.y);
    let veiling = (0.12+0.88*above)*(vec3f(0.566,0.043,0.064)*glow + vec3f(0.18,0.068,0.025)*exp(-r*0.029));
    return mix(sky,bank+veiling*u.look.w,forest);
}

fn waterHeight(uv: vec2f) -> f32 {
    return textureSampleLevel(waves,smp,uv,0.0).x;
}

fn lake(p: vec2f) -> vec3f {
    let sun = u.look.xy;
    let t = u.view.z;
    let world = waterPlane(p);
    let uv = waterUV(world);
    let texel = 1.0/vec2f(textureDimensions(waves));
    let wave = vec2f(waterHeight(uv+vec2f(texel.x,0))-waterHeight(uv-vec2f(texel.x,0)),
                     waterHeight(uv+vec2f(0,texel.y))-waterHeight(uv-vec2f(0,texel.y)));

    // Long swells carry several shorter capillary wave trains. Their normals
    // break up the strip of sunlight and refract the silhouette below it.
    let deep = clamp((p.y-293.0)/304.0,0.0,1.0);
    let swell = noise(world/vec2f(106,50)+vec2f(0.091,0.21)*t);
    let w = world + vec2f(swell*15.0,swell*28.0);
    let a = noise(w/vec2f(41,18) + vec2f(-0.38,0.61)*t);
    let b = noise(w/vec2f(22,9) + vec2f(0.26,-0.93)*t+3.8);
    let c = noise(w/vec2f(8.5,4.0) + vec2f(-0.49,1.25)*t);
    let fine = noise(w/vec2f(3.6,1.9) - vec2f(0.57,1.56)*t);
    let normal = vec2f(a+0.78*b+0.42*c+0.21*fine, b+0.65*a-0.65*c+0.41*fine+0.46*swell)
               * u.look.z + 0.99*wave;
    let chop = normal.y;
    let shadow = smoothstep(0.22,0.84,chop+swell*0.24);
    var color = mix(vec3f(0.655,0.091,0.143),vec3f(0.581,0.072,0.127),deep);
    color += vec3f(0.064,0.016,0.022)*(a+swell);
    color = mix(color,vec3f(0.104,0.063,0.084),shadow*(0.1+0.85*deep));

    // As the sun sinks, the wood cuts off direct light on the lake.
    let daylight = smoothstep(-21.0,21.0,ridge(sun.x)-sun.y);
    color *= mix(vec3f(0.64,0.69,0.83),vec3f(1.0),daylight);
    let dx = p.x-sun.x;
    let spread = 12.0+deep*110.0;
    let off = dx + spread*normal.x;
    let path = 1.0-smoothstep(13.0,25.0,abs(off));
    let beam = daylight*path * (1.0-smoothstep(0.13,0.54,abs(chop)*(0.64+1.35*deep)+deep*0.075));
    let gleam = daylight*exp(-square(dx/(26.0+32.0*deep)));
    let gold = vec3f(1.12,0.834,0.172);
    color += vec3f(0.163,0.042,0.004)*gleam*(1.0-deep);
    color = mix(color,gold,beam*(0.81-0.34*deep+0.21*b));

    // Bright and dark faces of a travelling ripple.
    let tilt = wave.y + wave.x*clamp(dx/295.0,-0.85,0.85);
    let glint = smoothstep(0.026,0.54,tilt);
    color = mix(color,vec3f(0.18,0.052,0.073),smoothstep(0.036,0.48,-tilt)*0.77);
    color += glint*vec3f(0.43,0.23,0.053)*(0.78+0.55*gleam+0.5*b);
    let line = 523.0 + 1.2*sin(t*1.9) + (a+b)*2.8 + wave.y;
    let near = p.y - line;
    let reflection = vec2f(p.x+normal.x*(15.0+max(near,0.0)*0.86)+swell*24.0,
                           line-max(0.0,near)*(0.92+normal.y*0.81)-abs(chop)*22.0);
    let ink = vec3f(0.111,0.071,0.084);
    let reflected = body(reflection)*smoothstep(-2.0,2.0,near)*(1.0-smoothstep(0.4,0.95,chop));
    color = mix(color,ink,reflected*0.96);
    let wake = exp(-square((p.x-344.0)/131.0)-square((near-7.0)/(11.0+a*8.0)));
    color = mix(color,ink,smoothstep(0.2,0.85,wake-0.35*chop)*0.92);

    let q = p + vec2f(noise(p*0.21),noise(p*0.27+1.0))*2.2;
    let person = body(q)*(1.0-smoothstep(-1.0,2.4,near));
    var backlight = 0.0;
    if (person > 0.0) {
        // Let reflected light bleed in from both sides of narrow shapes.
        // The core stays dark as the gesture crosses the sun's path.
        var exposed = 0.0;
        for (var i=0; i<16; i++) {
            let angle = f32(i)*2.39996;
            let radius = u.view.w*sqrt(f32(i)+0.5)*3.7;
            exposed += (1.0-body(q+vec2f(cos(angle),sin(angle))*radius))/16.0;
        }
        let spill = daylight*exp(-square((dx+5.0)/33.0) - square((p.y-353.0)/61.0));
        backlight = spill*(0.066+1.29*exposed)*(1.0+0.38*b)*u.look.w;
    }
    color = mix(color,ink+vec3f(0.92,0.087,0.041)*backlight,person);
    for (var k=0; k<3; k++) {
        let d = u.drops[k];
        let delta = (p-d.xy)*vec2f(1,0.61);
        color += vec3f(0.69,0.52,0.18)*exp(-dot(delta,delta)/max(0.001,d.z*d.z))*d.z;
    }
    return color;
}

@fragment fn paint(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    var p = (pos.xy - 0.5*u.view.xy)*600.0/u.view.y + 300.0;
    let t = u.view.z;
    p += 0.66*vec2f(noise(p*0.67 + t*0.2),noise(p*0.51 - t*0.26));
    let shore = 293.8 + 3.4*sin(p.x*0.0062-2.1) + noise(vec2f(p.x/46.0,1.5));
    var col: vec3f;
    if (p.y < shore) {
        col = valley(p);
    } else {
        col = lake(p);
    }
    return vec4f(col,1.0);
}
`;

// A soft negative and an out-of-focus red layer around hot highlights.
const film = common + /* wgsl */`
@group(0) @binding(1) var negative: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var bloom: texture_2d<f32>;

@fragment fn diffuse(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy/ceil(u.view.xy/4.0);
    var sum = vec3f(0);
    for (var y=0; y<4; y++) {
        for (var x=0; x<4; x++) {
            let q = uv + (vec2f(f32(x),f32(y))-1.5)*3.0/u.view.xy;
            let c = textureSampleLevel(negative,smp,q,0.0).rgb;
            sum += c*smoothstep(0.18,0.84,c.g);
        }
    }
    return vec4f(sum/16.0,1.0);
}

@fragment fn develop(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy/u.pointer.zw;
    let frame = u.film.y;
    let seed = vec2f(frame%173.0,frame%71.0);
    let gate = vec2f(hash(seed),hash(seed.yx+8.0))-0.5;
    let q = uv + 0.00043*gate;
    let px = vec2f(0.00231*u.view.y/u.view.x,0.00231);
    var c = textureSampleLevel(negative,smp,q,0.0).rgb * 0.12;
    var glow = vec3f(0.0);
    for (var i=0; i<8; i++) {
        let a = f32(i)*0.785398;
        let d = vec2f(cos(a),sin(a))*px;
        c += textureSampleLevel(negative,smp,q+d,0.0).rgb*0.11;
        glow += textureSampleLevel(bloom,smp,q+d*4.8,0.0).rgb*0.125;
    }
    c += glow * vec3f(0.25,0.058,0.015) * u.look.w;
    let burnt = smoothstep(1.0,1.24,c.r);
    c = min(c,vec3f(1.0,0.929,0.80)) - burnt*vec3f(0.044,0.028,0.001);
    let falloff = dot(uv-0.5,uv-0.5);
    c *= (1.0-0.28*falloff) * (1.0+0.017*gate.y);
    let pixel = q*u.pointer.zw;
    let coarse = noise(pixel*0.45+seed);
    let speckle = hash(floor(pixel)+seed*33.0) + hash(floor(pixel)*0.81+seed) - 1.0;
    c += (coarse*0.039+speckle*0.025)*u.film.x*(0.51+0.76*c.r);
    return vec4f(c,1.0);
}
`;

const clamp = (x,low,high) => Math.min(high,Math.max(low,x));
let paused = false, panel = false, reset = true;
let time = 0, sun = null, dragging = null, touch = null;

function point(e) {
    return [(e.clientX-canvas.width/2)*600/canvas.height+300, e.clientY*600/canvas.height];
}
function move(e) {
    const [x,y] = point(e);
    if (dragging === "sun") sun = [x,clamp(y,24,141)];
    if (dragging === "lake" && y>295 && !paused) touch = [x,clamp(y,305,596)];
}
canvas.addEventListener("mousedown", e => {
    if (panel || e.button !== 0) return;
    dragging = point(e)[1]<295 ? "sun" : "lake";
    move(e);
});
canvas.addEventListener("mousemove", move);
canvas.addEventListener("mouseup", () => { dragging = null; });
canvas.addEventListener("blur", () => { dragging = null; });
canvas.addEventListener("keydown", e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === " ") paused = !paused;
    if (key === "r") reset = true;
    if (key === "tab") { panel = !panel; dragging = null; }
});

const controls = { Speed: speed, Wind: wind, Halation: halation, Grain: grain };
setImGuiRender(() => {
    if (!panel) return;
    imgui.setNextWindowPos(14,14,imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(288,canvas.width-28),0,imgui.Cond.Appearing);
    if (imgui.begin("Window Pane", imgui.WindowFlags.NoSavedSettings)) {
        for (const [label,p] of Object.entries(controls)) {
            p.value = imgui.sliderFloat(label,p.value,p.min,p.max);
        }
        imgui.separator();
        if (imgui.button(paused ? "Play [Space]" : "Pause [Space]")) paused = !paused;
        imgui.sameLine();
        if (imgui.button("Reset [R]")) reset = true;
        imgui.sameLine();
        if (imgui.button("Hide [Tab]")) panel = false;
    }
    imgui.end();
});

// Water falls from the elbow in small groups. Evaluate the release pose
// at the instant of separation so the drop is free of the moving arm.
function droplets(t, previous, scale) {
    const result = [];
    for (const offset of [0.75,0.93,2.95]) {
        const age = ((t-offset)%5.7+5.7)%5.7;
        const [x,y] = transform(pose(t-age)[2],210,485);
        const distance = (523-y)*scale;
        const fall = Math.sqrt(distance/365);
        const hit = age>=fall && age-(t-previous)<fall;
        result.push(300+(x-300)*scale-3*age, 523-Math.max(0,distance-365*age*age),
                    age<fall ? 1.18*scale : 0, hit ? 2.35 : 0);
    }
    return result;
}

async function main() {
    if (!navigator.gpu) throw new Error("Window Pane needs WebGPU. Use mgfx run javascript/window_pane.js");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format});

    const hdr = "rgba16float";
    const rt = GPUTextureUsage.RENDER_ATTACHMENT;
    const texture = (w,h,usage=rt) => device.createTexture({
        size: [w,h], format: hdr, usage: GPUTextureUsage.TEXTURE_BINDING | usage,
    });
    const group = (pipeline, resources) => device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: resources.map((resource,binding) => ({binding,resource})),
    });
    const shader = code => device.createShaderModule({code});
    const pipeline = (module, entryPoint, target, vertex="quad") => device.createRenderPipeline({
        layout: "auto", vertex: {module,entryPoint:vertex},
        fragment: {module,entryPoint,targets:[target]},
        primitive: {topology:"triangle-list"},
    });
    const add = {operation:"add",srcFactor:"one",dstFactor:"one"};
    const ink = pipeline(shader(figure),"ink",{format:hdr,blend:{color:add,alpha:add}},"silhouette");
    const wave = device.createComputePipeline({
        layout:"auto",compute:{module:shader(simulate),entryPoint:"step"},
    });
    const paint = pipeline(shader(scene),"paint",{format:hdr});
    const lens = shader(film);
    const diffuse = pipeline(lens,"diffuse",{format:hdr});
    const develop = pipeline(lens,"develop",{format});
    const sampler = device.createSampler({minFilter:"linear",magFilter:"linear"});

    const data = new Float32Array(12*4);
    const buffer = (size,usage) => device.createBuffer({size,usage:usage | GPUBufferUsage.COPY_DST});
    const params = {buffer:buffer(data.byteLength,GPUBufferUsage.UNIFORM)};
    const points = silhouette();
    const vertices = buffer(points.byteLength,GPUBufferUsage.STORAGE);
    device.queue.writeBuffer(vertices,0,points);
    const mask = texture(768,768).createView();
    const poseGroup = group(ink,[params,{buffer:vertices}]);
    const lake = [0,1].map(() => texture(1024,640,rt | GPUTextureUsage.STORAGE_BINDING).createView());
    const steps = lake.map((v,i) => group(wave,[params,v,lake[1-i]]));
    const views = lake.map(v => group(paint,[params,mask,v,sampler]));

    let targets;
    function resize(width,height) {
        const scale = Math.min(1,Math.sqrt(2300000/(width*height)));
        const w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale));
        if (targets && targets.w===w && targets.h===h) return;
        if (targets) {
            targets.image.destroy();
            targets.blur.destroy();
        }
        const image = texture(w,h), blur = texture(Math.ceil(w/4),Math.ceil(h/4));
        const imageView = image.createView(), blurView = blur.createView();
        targets = {
            w,h,image,blur,imageView,blurView,
            diffuse:group(diffuse,[params,imageView,sampler]),
            develop:group(develop,[params,imageView,sampler,blurView]),
        };
    }

    let last, current = 0, previous = 0, due = 0;
    function frame(ms) {
        const surface = context.getCurrentTexture();
        const width = surface.width || canvas.width, height = surface.height || canvas.height;
        resize(width,height);
        const encoder = device.createCommandEncoder();
        function draw(view,pipeline,bindings,count=3) {
            const pass = encoder.beginRenderPass({colorAttachments:[{
                view, loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:0},
            }]});
            if (pipeline) {
                pass.setPipeline(pipeline);
                pass.setBindGroup(0,bindings);
                pass.draw(count);
            }
            pass.end();
        }
        if (reset) {
            if (last !== undefined) mgfx.params.reset();
            time = previous = due = current = 0;
            sun = touch = dragging = null;
            reset = paused = false;
            last = ms;
            draw(lake[0]);
        }
        const dt = paused ? 0 : Math.min(0.075,Math.max(0,(ms-last)*0.001)*speed.value);
        last = ms;
        time += dt;
        due += dt*60;
        const ticks = Math.floor(due);
        due -= ticks;
        const scale = Math.min(1,width/height*1.31);
        const light = sun || [277+9*Math.sin(time*0.037),88+12*Math.sin(time*0.043)];
        data.set([
            targets.w,targets.h,time,scale,
            ...light,wind.value,halation.value,
            grain.value,Math.floor(time*18),touch ? 4.2 : 0,1/Math.max(1,ticks),
            ...(touch || [0,0]),width,height,
            ...droplets(time,previous,scale),
            ...pose(time).flat(),
        ]);
        device.queue.writeBuffer(params.buffer,0,data);
        for (let i=0; i<ticks; i++) {
            const pass = encoder.beginComputePass();
            pass.setPipeline(wave);
            pass.setBindGroup(0,steps[current]);
            pass.dispatchWorkgroups(128,80,1);
            pass.end();
            current = 1-current;
        }
        if (ticks) {
            touch = null;
            previous = time;
        }
        draw(mask,ink,poseGroup,points.length/4);
        draw(targets.imageView,paint,views[current]);
        draw(targets.blurView,diffuse,targets.diffuse);
        draw(surface.createView(),develop,targets.develop);
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

window.title = "Window Pane";
await main();
