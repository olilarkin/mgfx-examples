// Dreamachine  ·  mgfx run javascript/dreamachine.js --width 1200 --height 800
// Brion Gysin and Ian Sommerville. Dimensions in inches from the Temple Press
// construction drawing (1992), pp. 10–16. See guides/dreamachine.md.
// Starts still. Space plays at 1/16 speed. Full speed requires confirmation.
window.title = "Dreamachine";
const tau = 2 * Math.PI;
const rpm = 78;
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const initialAngle = -0.31;
const slow = 1 / 16;
let angle = initialAngle, speed = 0, light = true, lift = 0;
let yaw, pitch, zoom;
function home() {
    yaw = 0.39;
    pitch = 0.227;
    zoom = 1;
}
home();

// 78 RPM is always a separate, explicit choice. Every exit from real time
// disarms it. Neither a subsequent play command nor a drag can restart it.
let dialog = "", hidden = false, drag = null, hover = "";
function stop() {
    speed = 0;
    dialog = "";
    drag = null;
}
function control(action) {
    if (speed === 1) { stop(); return; }
    if (dialog) {
        const confirmed = dialog === "warning" && action === "confirm";
        stop();
        if (confirmed) speed = 1;
        return;
    }
    switch (action) {
        case "slow": speed = speed ? 0 : slow; break;
        case "full": stop(); hidden = false; dialog = "warning"; break;
        case "info": stop(); hidden = false; dialog = "info"; break;
        case "light": light = !light; break;
        case "zoom": zoom = zoom > 1.1 ? 1 : 2.25; break;
        case "reset": stop(); home(); angle = initialAngle; lift = 0; light = true; break;
        case "hide": hidden = !hidden; break;
    }
}

canvas.addEventListener("keydown", e => {
    if (e.repeat) return;
    if (speed === 1) { stop(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "escape") { stop(); return; }
    if (dialog) { control(key === "y" ? "confirm" : "cancel"); return; }
    if (key === "arrowright" || key === "arrowleft") {
        speed = 0;
        angle += (key === "arrowright" ? -1 : 1)*tau/64;
    } else if (key === "arrowup" || key === "arrowdown") {
        // One third to one half of the way down from the open end.
        lift = clamp(lift + (key === "arrowup" ? 1 : -1)*2/3, 0, 16/3);
    } else {
        control({" ":"slow", "7":"full", l:"light", f:"zoom", r:"reset", i:"info", h:"hide"}[key]);
    }
});
canvas.addEventListener("blur", () => { stop(); hover = ""; });
canvas.addEventListener("wheel", e => {
    if (dialog || speed===1) return;
    zoom = clamp(zoom*Math.exp(-0.075*clamp(e.deltaY,-4,4)), 1, 3.6);
});

// All hit regions come from the same layout as the overlay, in logical pixels.
let buttons = [];
function buttonAt(x,y) {
    return buttons.find(b => x>=b.x && x<b.x+b.w && y>=b.y && y<b.y+b.h)?.id || "";
}
canvas.addEventListener("mousedown", e => {
    if (speed===1) { stop(); return; }
    if (e.button !== 0) return;
    const x = e.clientX, y = e.clientY, id = buttonAt(x,y);
    if (dialog || id) { control(id); return; }
    drag = {x,y,yaw,pitch,moved:false};
});
canvas.addEventListener("mousemove", e => {
    const x = e.clientX, y = e.clientY;
    hover = buttonAt(x,y);
    setCursor(hover || speed===1 ? "pointer" : "default");
    if (!drag) return;
    const dx = x-drag.x, dy = y-drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<4) return;
    drag.moved = true;
    yaw = clamp(drag.yaw - dx*3/canvas.width, -1.02, 1.02);
    pitch = clamp(drag.pitch + dy*1.45/canvas.height, 0.025, 0.86);
});
canvas.addEventListener("mouseup", () => {
    if (drag && !drag.moved) control("hide");
    drag = null;
});

const ink = "#f9efdb", gold = "#ffbe69", dark = "#1d1814";
function controls() {
    buttons = [];
    if (hidden) return;
    const g = overlayCtx, w = overlay.width, h = overlay.height;
    const s = Math.min(1.15, Math.max(1,h/850), (w-16)/368, h/470);
    if (s<=0) return;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = 1.4;
    g.textBaseline = "middle";
    function text(str,x,y,size,color=ink,align="center",face="sans-serif") {
        g.fillStyle = color;
        g.font = size+"px "+face;
        g.textAlign = align;
        g.fillText(str,x,y);
    }
    function rect(x,y,w,h,r,fill,stroke) {
        g.beginPath();
        g.roundRect(x,y,w,h,r);
        if (fill) { g.fillStyle = fill; g.fill(); }
        if (stroke) { g.strokeStyle = stroke; g.stroke(); }
    }
    function line(color,...points) {
        g.beginPath();
        g.moveTo(points[0],points[1]);
        for (let i=2;i<points.length;i+=2) g.lineTo(points[i],points[i+1]);
        g.strokeStyle = color;
        g.stroke();
    }
    function circle(x,y,r,color,fill=false) {
        g.beginPath();
        g.arc(x,y,r,0,tau);
        if (fill) { g.fillStyle=color; g.fill(); }
        else { g.strokeStyle=color; g.stroke(); }
    }
    function caution(x,y,color) {
        line(color,x-8,y+6,x,y-8,x+8,y+6,x-8,y+6);
        line(color,x,y-2,x,y+1);
        circle(x,y+3.5,0.85,color,true);
    }
    if (dialog) {
        g.fillStyle="rgba(5,6,7,0.70)";
        g.fillRect(0,0,w,h);
        const warn = dialog==="warning";
        const scale = Math.min(1.18,(w-18)/394,(h-12)/(warn ? 268 : 348));
        g.save();
        g.translate(w/2,h/2);
        g.scale(scale,scale);
        const button = (id,x,y,bw,str,accent=false) => {
            buttons.push({id,x:w/2+x*scale,y:h/2+y*scale,w:bw*scale,h:42*scale});
            rect(x,y,bw,42,21,accent ? gold : hover===id ? "#48423a" : "#302e2b");
            text(str,x+bw/2,y+21,15,accent ? dark : ink);
        };
        const border = "#54483a";
        if (warn) {
            rect(-197,-134,394,268,18,"#191818",border);
            caution(-156,-96,gold);
            text("Flashing light", -135,-96,24,gold,"left","Georgia");
            const lines = [
                "At 78 RPM, the openings pass the lamp",
                "10.4 times per second. Flashing light can",
                "trigger seizures. Avoid this mode if you",
                "are sensitive to flicker.",
            ];
            lines.forEach((l,i)=>text(l,-166,-54+i*21,15,ink,"left"));
            text("Click anywhere or press any key to stop.",-166,45,14,gold,"left");
            button("cancel",-168,70,144,"Cancel",true);
            button("confirm",-14,70,182,"Start 78 RPM  [Y]");
        } else {
            rect(-197,-174,394,348,18,"#191818",border);
            text("Dreamachine",-168,-138,28,ink,"left","Georgia");
            text("Brion Gysin and Ian Sommerville, 1960",-168,-106,15,gold,"left");
            text("A turntable spins a cut cylinder around a fixed",-168,-72,15,ink,"left");
            text("bulb. Slow motion runs at 1/16 speed.",-168,-51,15,ink,"left");
            const rows = [
                ["Drag  /  Scroll","Orbit  /  Zoom"],
                ["Left  /  Right","Step the cylinder"],
                ["Up  /  Down","Raise or lower the bulb"],
                ["Space  /  L","Slow motion  /  Lamp"],
                ["H  /  R","Hide controls  /  Reset"],
            ];
            rows.forEach(([keys,what],i)=>{
                text(keys,-168,-14+i*24,14,gold,"left");
                text(what,-34,-14+i*24,14,ink,"left");
            });
            button("close",-168,110,336,"Close");
        }
        g.restore();
        return;
    }

    const cx = w/2, cy = h-36*s;
    g.save();
    g.translate(cx,cy);
    g.scale(s,s);
    const hit = (id,x,width) => {
        buttons.push({id,x:cx+x*s,y:cy-24*s,w:width*s,h:48*s});
        if (hover===id) rect(x+1,-19,width-2,38,19,"rgba(250,235,213,0.10)");
    };
    const panel = width => rect(-width/2,-24,width,48,24,"rgba(17,17,17,0.94)","rgba(235,208,166,0.25)");
    if (speed===1) {
        panel(310);
        hit("stop",-155,310);
        rect(-132,-6,12,12,1,gold);
        text("Stop   /   78 RPM   ·   10.4 Hz",7,0,15);
    } else {
        panel(368);
        hit("slow",-182,135);
        hit("full",-43,103);
        hit("light",64,40);
        hit("zoom",104,40);
        hit("info",144,38);
        circle(-159,0,16,gold,true);
        g.fillStyle = dark;
        if (speed) {
            g.fillRect(-164,-6,3.5,12);
            g.fillRect(-157.5,-6,3.5,12);
        } else {
            g.beginPath();
            g.moveTo(-163,-7); g.lineTo(-152,0); g.lineTo(-163,7);
            g.closePath(); g.fill();
        }
        text("Slow motion",-95,0,14);
        line("#59524a",-45,-9,-45,9);
        caution(-26,0,gold);
        text("78 RPM",19,0,14);
        line("#59524a",62,-9,62,9);
        const bulbColor = light ? gold : ink;
        circle(84,0,4.4,bulbColor,light);
        for (let i=0;i<8;i++) {
            const x = Math.cos(i*tau/8), y = Math.sin(i*tau/8);
            line(bulbColor,84+x*7,y*7,84+x*9,y*9);
        }
        circle(122,-2,6.4,ink);
        line(ink,127,3,132,8);
        line(ink,119,-2,125,-2);
        if (zoom<=1.1) line(ink,122,-5,122,1);
        circle(162,0,8.2,ink);
        circle(162,-3.8,1.1,ink,true);
        line(ink,162,-0.4,162,4);
    }
    g.restore();
    if (w>695 && h>450 && zoom<1.15 && speed!==1) {
        text("Dreamachine",28*s,39*s,29*s,ink,"left","Georgia");
        text("Brion Gysin & Ian Sommerville",29*s,68*s,13*s,"#c6beb1","left");
    }
}

const common = /* wgsl */`
struct Settings {
    frame: vec4f,   // resolution, rotation (clockwise from above), lamp power
    camera: vec4f,  // azimuth, elevation, magnification, lamp lift
}
@group(0) @binding(0) var<uniform> u: Settings;

struct Vertex {
    @builtin(position) p: vec4f,
    @location(0) uv: vec2f,
}
@vertex fn vs(@builtin(vertex_index) id: u32) -> Vertex {
    let p = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
    return Vertex(vec4f(p * 2.0 - 1.0, 0, 1), vec2f(p.x, 1.0 - p.y));
}

fn hash(p: vec2f) -> f32 {
    var q = fract(p.xyx * vec3f(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
fn sq(x: f32) -> f32 { return x*x; }
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
`;

const scene = common + /* wgsl */`
const TAU = 6.28318530718;
const R = 32.0 / TAU;
fn bulb() -> vec3f { return vec3f(0,16.0+u.camera.w,0); }
const AMBER = vec3f(1.0,0.305,0.055);
const KEY = vec3f(0.66,0.82,1.0);
const FLOOR = -3.82;
const FAR = 10000.0;
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let a = fract(p);
    let f = a*a*(3.0-2.0*a);
    return mix(mix(hash(i), hash(i+vec2f(1,0)), f.x),
               mix(hash(i+vec2f(0,1)), hash(i+1.0), f.x), f.y);
}
fn grain(p: vec2f) -> f32 {
    return 0.5*noise(p)+0.28*noise(p*2.13)+0.15*noise(p*4.21)+0.07*noise(p*9.1);
}
fn longitude(p: vec3f) -> f32 {
    return (atan2(p.x,p.z)+u.frame.z)*R;
}

// Unroll the wall into four copies of an 8 x 32 panel. Negative distances
// are open. Quarter circles and cusps follow the five labelled templates.
// The lower B's reflect vertically, while C and D also change handedness.
fn cut(x: f32, y: f32) -> f32 {
    let a = fract((x+4.0)/8.0)*8.0-4.0;
    let b = abs(a)-2.0;
    let c = a-select(-4.0,4.0,a>0.0);
    let h = abs(y);
    let A = length(vec2f(a,max(h-2.0,0.0)))-1.0;
    let E = max(abs(c)-1.0, max(h-2.0,1.0-length(vec2f(abs(c)-1.0,h-2.0))));
    let side = select(-1.0,1.0,a>0.0) * select(-1.0,1.0,h>=5.0);
    let B = max(abs(b)-1.0, length(vec2f(b+side,max(abs(h-5.0)-1.0,0.0)))-2.0);
    let f = select(-1.0,1.0,y>=0.0);
    let C = max(length(vec2f(c,max(8.0-h,0.0)))-1.0,
                length(vec2f(c+f,max(h-11.0,0.0)))-2.0);
    let D = max(max(abs(a)-1.0, length(vec2f(a-f,max(h-11.0,0.0)))-2.0),
                max(8.0-h,1.0-length(vec2f(abs(a)-1.0,h-8.0))));
    return min(min(A,E),min(B,min(C,D)));
}

// Trace a shadow from a room surface to the filament. The projected width
// of the frosted envelope softens the edges with distance from the drum.
fn projected(p: vec3f) -> f32 {
    let v = p-bulb();
    let t = min(1.0,R/max(0.001,length(v.xz)));
    let y = u.camera.w+v.y*t;
    let penumbra = 1.12*(1.0-t)+0.025;
    let d = min(cut(longitude(v),y),16.0-abs(y));
    return 1.0-smoothstep(-penumbra,penumbra,d);
}
fn wood(uv: vec2f) -> f32 {
    let p = uv*vec2f(0.42,4.0);
    let w = grain(p*vec2f(0.42,0.19));
    let f = vec2f(p.x,p.y+w*3.2+0.18*sin(p.x*1.2));
    let rings = 0.5+0.5*sin(f.y*8.0+5.0*noise(f*0.85));
    return 0.39 + 0.52*w + 0.24*rings + 0.26*noise(f*vec2f(3,9));
}
fn room(ro: vec3f, rd: vec3f) -> vec3f {
    let back = (-19.0-ro.z)/min(-0.0001,rd.z);
    let floorT = (FLOOR-ro.y)/min(-0.0001,rd.y);
    let p = ro + rd*min(back,floorT);
    let l = bulb()-p;
    let d2 = dot(l,l);
    let r = length(l);
    let lamp = u.frame.w;
    let pool = projected(p);
    let warm = vec3f(1.0,0.36,0.081)*lamp;
    if (back < floorT) {
        let tex = 0.72+0.34*grain(p.xy*0.26)+0.18*noise(p.xy*6.2);
        let cool = vec3f(0.014,0.066,0.09)*exp(-0.00155*dot(p.xy-vec2f(-22,24),p.xy-vec2f(-22,24)));
        let direct = pow(19.0/r,3.0);
        let base = vec3f(0.002,0.004,0.009)+cool;
        let spill = warm*direct*(0.037+0.33*pool);
        return (base+spill)*tex*(0.25+0.75*smoothstep(0.0,7.0,p.y-FLOOR));
    }
    // Dark stained tabletop with broad reflected light below the lamp.
    let uv = p.xz*vec2f(0.75,1.2);
    let stain = 0.48+0.41*wood(uv*0.65)+0.15*grain(uv*vec2f(0.41,2.7));
    let w = abs(p.xz-vec2f(1.65,0.0))-vec2f(9.2,7.05);
    let edge = length(max(w,vec2f(0)))+min(max(w.x,w.y),0.0);
    let shadow = smoothstep(-0.6,0.7,edge)*(0.35+0.65*smoothstep(0.0,4.3,edge));
    let direct = 19.82*19.82*l.y/(r*d2);
    let refl = reflect(rd,vec3f(0,1,0));
    let gleam = pow(sat(dot(refl,normalize(l))),7.0);
    let sky = vec3f(0.007,0.013,0.022) + KEY*(0.07*exp(-sq((p.x+14.0)/9.0)-sq(p.z/20.0)));
    let haze = warm*(direct*(0.015+0.38*pool)+gleam*0.26);
    return (sky+haze)*vec3f(1,0.83,0.7)*stain*stain*(0.028+0.972*shadow);
}

// Horizontal cross section of a vertical cylinder, both intersections.
fn roots(ro: vec3f, rd: vec3f, r: f32) -> vec2f {
    let a = dot(rd.xz,rd.xz);
    let b = dot(ro.xz,rd.xz);
    let h = a*r*r-sq(ro.x*rd.z-ro.z*rd.x);
    let s = sqrt(max(h,0.0));
    return select(vec2f(FAR),vec2f(-b-s,-b+s)/a,h>0.0);
}

// Analytic solids for the motor board, arm, spindle and suspended lamp.
struct Hit {
    t: f32,
    n: vec3f,
    m: i32,
}
fn box(hit: Hit, ro: vec3f, rd: vec3f, center: vec3f, size: vec3f, bevel: f32, mat: i32) -> Hit {
    let o = ro-center;
    let d = -o/rd;
    let a = size/abs(rd);
    let entry = d-a;
    let exit = d+a;
    let t = max(max(entry.x,entry.y),entry.z);
    if (t>0.0 && t<hit.t && t<min(min(exit.x,exit.y),exit.z)) {
        let q = o+t*rd;
        let n = normalize(q-clamp(q,bevel-size,size-bevel));
        return Hit(t,n,mat);
    }
    return hit;
}
fn cylinder(hit: Hit, ro: vec3f, rd: vec3f, center: vec3f, radius: f32, halfH: f32, mat: i32) -> Hit {
    let o = ro-center;
    let ts = roots(o,rd,radius);
    let cap = -o.y/rd.y;
    let h = halfH/abs(rd.y);
    let t = max(ts.x,cap-h);
    if (t>0.0 && t<hit.t && t<min(ts.y,cap+h)) {
        let p = o+rd*t;
        let v = p.xz/radius;
        let k = min(0.024,min(radius,halfH)*0.32);
        let side = sat((length(p.xz)-radius+k)/k);
        let end = sign(p.y)*sat((abs(p.y)-halfH+k)/k);
        return Hit(t,normalize(vec3f(v.x*side,end,v.y*side)),mat);
    }
    return hit;
}
fn barrel(hit: Hit, ro: vec3f, rd: vec3f, center: vec3f, radius: f32, halfZ: f32, mat: i32) -> Hit {
    let h = cylinder(hit,ro.xzy,rd.xzy,center.xzy,radius,halfZ,mat);
    return Hit(h.t,select(hit.n,h.n.xzy,h.t<hit.t),h.m);
}
fn sphere(hit: Hit, ro: vec3f, rd: vec3f, center: vec3f, radius: f32, mat: i32) -> Hit {
    let o = ro-center;
    let b = dot(o,rd);
    let det = b*b-dot(o,o)+radius*radius;
    let t = -b-sqrt(max(0.0,det));
    if (det>0.0 && t>0.0 && t<hit.t) { return Hit(t,(o+rd*t)/radius,mat); }
    return hit;
}

const CHROME = 1;
const BLACK = 2;
const DECK = 3;
const WALNUT = 4;
const PLATTER = 5;
const MAT = 6;
const PILOT = 7;
const GLASS = 8;
const BRASS = 9;
const CORD = 10;
const KNOB = 11;
fn player(ro: vec3f, rd: vec3f) -> Hit {
    var h = Hit(FAR,vec3f(0),0);
    let bounds = box(h,ro,rd,vec3f(1.65,-1.2,0),vec3f(9.3,2.65,7.1),0.01,0);
    if (bounds.t==FAR) { return h; }
    h = box(h,ro,rd,vec3f(1.65,-2.37,0),vec3f(9.2,1.04,7.0),0.096,WALNUT);
    h = box(h,ro,rd,vec3f(1.65,-1.305,0),vec3f(9.14,0.045,6.94),0.024,CHROME);
    h = box(h,ro,rd,vec3f(1.65,-1.18,0),vec3f(9.09,0.085,6.89),0.035,BLACK);
    h = box(h,ro,rd,vec3f(1.65,-1.06,0),vec3f(9.04,0.072,6.84),0.035,DECK);
    // Rubber isolation feet and inset power lamp.
    for (var i=0; i<4; i++) {
        let foot = vec3f(1.65+select(-7.85,7.85,(i&1)==1),-3.61,select(-5.86,5.86,i>1));
        h = cylinder(h,ro,rd,foot,0.72,0.21,BLACK);
    }
    h = barrel(h,ro,rd,vec3f(-6.42,-2.32,7.0),0.158,0.037,BRASS);
    h = barrel(h,ro,rd,vec3f(-6.42,-2.32,7.043),0.104,0.025,PILOT);
    // Rubber mat, machined platter and the shadow gap below it.
    h = cylinder(h,ro,rd,vec3f(0,-0.79,0),5.83,0.2,BLACK);
    h = cylinder(h,ro,rd,vec3f(0,-0.43,0),6.02,0.31,PLATTER);
    h = cylinder(h,ro,rd,vec3f(0,-0.06,0),5.93,0.06,MAT);
    h = cylinder(h,ro,rd,vec3f(0,0.2,0),0.14,0.23,CHROME);
    // Selector and power switch.
    h = cylinder(h,ro,rd,vec3f(-6.08,-0.94,5.42),0.84,0.065,BLACK);
    h = cylinder(h,ro,rd,vec3f(-6.08,-0.72,5.42),0.63,0.2,KNOB);
    h = box(h,ro,rd,vec3f(8.57,-0.91,5.63),vec3f(1.07,0.09,0.53),0.045,BLACK);
    h = box(h,ro,rd,vec3f(8.57,-0.816,5.63),vec3f(0.74,0.07,0.34),0.035,CHROME);
    // Parked pickup with counterweight, bearing, cue lever and cartridge.
    h = cylinder(h,ro,rd,vec3f(8.36,-0.88,-4.45),1.47,0.13,BLACK);
    h = cylinder(h,ro,rd,vec3f(8.36,-0.61,-4.45),1.05,0.26,CHROME);
    h = cylinder(h,ro,rd,vec3f(8.36,-0.09,-4.45),0.81,0.45,BLACK);
    h = cylinder(h,ro,rd,vec3f(8.36,0.38,-4.45),0.88,0.27,CHROME);
    h = cylinder(h,ro,rd,vec3f(8.36,0.69,-4.45),0.59,0.066,BLACK);
    h = barrel(h,ro,rd,vec3f(8.36,0.37,-5.94),0.69,0.65,CHROME);
    h = barrel(h,ro,rd,vec3f(8.36,0.37,-5.51),0.71,0.105,BLACK);
    h = cylinder(h,ro,rd,vec3f(9.43,-0.18,-3.29),0.15,0.84,CHROME);
    h = sphere(h,ro,rd,vec3f(9.43,0.67,-3.29),0.23,BLACK);
    h = barrel(h,ro,rd,vec3f(8.36,0.36,-0.65),0.165,4.3,CHROME);
    h = cylinder(h,ro,rd,vec3f(8.36,-0.375,1.9),0.28,0.57,BLACK);
    h = barrel(h,ro,rd,vec3f(8.36,0.36,2.66),0.244,0.25,BRASS);
    h = box(h,ro,rd,vec3f(8.22,0.35,3.72),vec3f(0.54,0.22,0.88),0.07,BLACK);
    h = box(h,ro,rd,vec3f(8.22,0.58,3.72),vec3f(0.53,0.036,0.87),0.025,CHROME);
    h = box(h,ro,rd,vec3f(8.22,-0.08,3.97),vec3f(0.35,0.29,0.42),0.035,BRASS);
    h = box(h,ro,rd,vec3f(8.99,0.43,3.16),vec3f(0.46,0.052,0.09),0.038,CHROME);
    return h;
}
fn lamp(origin: vec3f, rd: vec3f, last: Hit) -> Hit {
    let ro = origin-vec3f(0,u.camera.w,0);
    var h = cylinder(last,ro,rd,vec3f(0,50,0),0.092,30.0,CORD);
    h = cylinder(h,ro,rd,vec3f(0,19.2,0),0.64,0.9,BLACK);
    h = cylinder(h,ro,rd,vec3f(0,20.19,0),0.32,0.18,BRASS);
    h = cylinder(h,ro,rd,vec3f(0,18.48,0),0.68,0.21,BRASS);
    h = cylinder(h,ro,rd,vec3f(0,17.8,0),0.53,0.5,BRASS);
    h = cylinder(h,ro,rd,vec3f(0,17.19,0),0.62,0.31,GLASS);
    h = sphere(h,ro,rd,vec3f(0,16,0),1.18,GLASS);
    return h;
}

fn highlight(n: vec3f, rd: vec3f) -> vec3f {
    let q = reflect(rd,n);
    let bank = exp(-sq((q.x+0.75)*13.0))*0.75+exp(-sq((q.x+0.49)*32.0))*0.38;
    let panel = exp(-sq((q.z-0.45)*9.0))*0.82 + exp(-sq((q.x-0.88)*25.0))*1.1;
    return vec3f(0.016)+KEY*(bank+0.15*sat(q.y)+0.125*sat(q.z))+
           vec3f(1,0.76,0.54)*panel+AMBER*(0.07+0.45*sat(-q.z))*u.frame.w;
}
fn solid(p: vec3f, rd: vec3f, h: Hit) -> vec3f {
    let n = h.n;
    let m = h.m;
    let lampOn = u.frame.w;
    let r = length(p.xz);
    let k = sat(dot(n,vec3f(-0.68,0.58,0.45)));
    let rim = pow(1.0-sat(dot(-rd,n)),3.0);
    let spec = highlight(n,rd);
    let glow = AMBER*lampOn;
    if (m==GLASS) {
        return mix(vec3f(0.22+0.32*k)+spec*0.16, vec3f(59,34,14)*(1.0-0.72*rim),lampOn);
    }
    if (m==CORD) {
        return (spec*0.048+0.009)*(0.74+0.26*sin(p.y*49.0+n.x*4.0));
    }
    if (m==PILOT) { return vec3f(0.09,0.013,0.003)+vec3f(3,0.48,0.028)*lampOn; }
    if (m==WALNUT) {
        let uv = vec2f(p.x+p.z,p.y);
        let f = wood(uv)*wood(uv*vec2f(1.24,1.07)+0.21);
        let l = 0.14+0.75*k+0.11*sat(n.x)+0.25*exp(-sq((p.x+5.0)*0.28));
        let lip = smoothstep(-3.44,-3.05,p.y);
        return vec3f(0.20,0.066,0.024)*l*f*(0.52+0.48*lip)+spec*(0.015+0.16*rim);
    }
    if (m==MAT) {
        let groove = 0.8+0.2*cos(53.0*r);
        return (vec3f(0.025)+spec*0.025+glow*select(0.006,0.19,r<R))*groove;
    }
    if (m==PLATTER) {
        let y = p.y+0.43;
        let band = smoothstep(0.095,0.123,abs(y));
        let grooves = 0.87+0.13*cos(y*135.0);
        // An engraved index line travels with the platter.
        let mark = 1.0-smoothstep(0.017,0.062,abs(longitude(p)));
        return (0.058+spec*0.62)*grooves*(0.18+0.82*band)+mark*vec3f(0.7,0.54,0.27);
    }
    if (m==DECK) {
        let ao = 0.21+0.79*smoothstep(5.9,6.65,r);
        let arm = smoothstep(0.55,1.8,length(p.xz-vec2f(8.36,-4.45)));
        let shade = 1.0-0.55*exp(-sq((p.x-8.65)*1.8))*step(abs(p.z),4.5);
        let selector = length(p.xz-vec2f(-6.08,5.42));
        let shadow = 0.34+0.66*smoothstep(0.68,1.18,selector);
        let pickup = 0.23+0.77*smoothstep(0.49,1.16,length(p.xz-vec2f(8.35,3.93)));
        let toggle = 0.22+0.78*smoothstep(0.51,0.92,length((p.xz-vec2f(8.57,5.63))*vec2f(0.5,1)));
        let metal = KEY*0.065+0.045*spec+glow*0.16*projected(p);
        return metal*ao*shade*(0.22+0.78*arm)*shadow*pickup*toggle;
    }
    if (m==BLACK) { return vec3f(0.009+0.018*k)+spec*(0.047+0.12*rim); }
    if (m==BRASS) { return (spec+0.12)*vec3f(0.85,0.49,0.18); }
    if (m==KNOB) {
        let q = p.xz-vec2f(-6.08,5.42);
        let tick = step(abs(q.x),0.055)*step(0.16,q.y)*step(0.9,n.y);
        return (spec+0.026)*(0.86+0.14*sin(atan2(q.x,q.y)*53.0))*(1.0-tick);
    }
    return (spec+0.026)*(0.98+0.045*noise(p.xy*84.0));
}

// Each crossing samples both faces of the stock. A ray which clears only
// one of them sees the cut edge. The far wall faces the lamp, so the
// diffuse light there is proportional to cos(incidence) / distance^2.
fn shell(under: vec3f, ro: vec3f, rd: vec3f, t: f32, inside: bool, px: f32) -> vec3f {
    let p = ro+t*rd;
    let y = p.y-16.0;
    if (abs(y)>16.15) { return under; }
    let n = vec3f(p.x/R,0,p.z/R);
    let facing = dot(n,rd);
    let x = longitude(p);
    let d = min(cut(x,y),16.0-abs(y));
    let inner = p-rd*(0.052/(sign(facing)*max(abs(facing),0.075)));
    let e = min(cut(longitude(inner),inner.y-16.0),16.0-abs(inner.y-16.0));
    let aa = px*(0.57+0.38/max(abs(facing),0.1));
    let coverage = smoothstep(-aa,aa,max(d,e));
    if (coverage==0.0) { return under; }
    let v = vec2f(x,y);
    let fibre = 0.88+0.15*noise(v*vec2f(55,93))+0.09*grain(v*vec2f(4,12));
    let lampOn = u.frame.w;
    let falloff = pow(inverseSqrt(1.0+sq((y-u.camera.w)/R)),3.0);
    let foot = 0.58+0.42*smoothstep(0.0,1.7,p.y);
    var surface: vec3f;
    if (inside) {
        let irradiance = 0.17+5.35*falloff;
        surface = vec3f(0.021,0.024,0.026)+vec3f(1,0.39,0.065)*irradiance*lampOn;
    } else {
        let lateral = dot(n,vec3f(-rd.z,0,rd.x));
        let key = exp(-sq((lateral+0.66)/0.26));
        let strip = exp(-sq((lateral+0.81)/0.066));
        let warm = exp(-sq((lateral-0.83)/0.19));
        let glancing = pow(1.0-sat(-facing),2.6);
        let cool = vec3f(0.39,0.76,1.0)*(0.015+key*0.074+strip*0.15);
        let bounce = vec3f(1,0.51,0.18)*(0.004+warm*0.089+glancing*0.25);
        let scatter = AMBER*(0.002+0.033*falloff+0.11*exp(-6.0*abs(d)))*lampOn;
        surface = cool*(0.56+0.44*smoothstep(0.0,26.0,p.y))+bounce+scatter;
        // Hairline rim at the punch and the top of the rolled sheet.
        surface += vec3f(1,0.77,0.46)*0.38*exp(-abs(d)*56.0);
    }
    let edge = (vec3f(0.16)+vec3f(1,0.56,0.20)*(0.31+2.6*falloff)*lampOn);
    let face = smoothstep(-aa,aa,select(d,e,inside));
    return mix(under,mix(edge,surface,face)*fibre*foot,coverage);
}

@fragment fn picture(in: Vertex) -> @location(0) vec4f {
    let size = u.frame.xy;
    let a = u.camera.x;
    let b = u.camera.y;
    let eye = vec3f(sin(a)*cos(b),sin(b),cos(a)*cos(b));
    let right = vec3f(cos(a),0,-sin(a));
    let up = cross(eye,right);
    let aim = vec3f(0.65/u.camera.z,16.0-1.85/u.camera.z+u.camera.w*(1.0-1.0/u.camera.z),0);
    let ro = aim+eye*94.0;
    let scale = max(47.0,28.5*size.y/size.x)/u.camera.z;
    let q = (in.uv-vec2f(0.5,0.5-0.055/u.camera.z))*vec2f(size.x/size.y,-1.0)*scale;
    let rd = normalize(right*q.x+up*q.y-eye*94.0);
    let ts = roots(ro,rd,R);
    var hit = player(ro,rd);
    if (ts.x<FAR) { hit = lamp(ro,rd,hit); }
    var c: vec3f;
    if (hit.t<FAR) { c = solid(ro+hit.t*rd,rd,hit); }
    else { c = room(ro,rd); }
    let px = scale/size.y;
    if (ts.y<hit.t) { c = shell(c,ro,rd,ts.y,true,px); }
    if (ts.x<hit.t) { c = shell(c,ro,rd,ts.x,false,px); }
    return vec4f(c,1.0);
}
`;

// A wide, low-intensity halo and a tight glow from the same HDR exposure.
const lens = common + /* wgsl */`
@group(0) @binding(1) var linear: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var fine: texture_2d<f32>;
@group(0) @binding(4) var mid: texture_2d<f32>;
@group(0) @binding(5) var soft: texture_2d<f32>;
@group(0) @binding(6) var wide: texture_2d<f32>;

@fragment fn down(in: Vertex) -> @location(0) vec4f {
    let q = in.uv;
    let d = 0.94/vec2f(textureDimensions(source));
    let b = vec2f(d.x,-d.y);
    return 0.25*(textureSampleLevel(source,linear,q+d,0)+textureSampleLevel(source,linear,q-d,0)
                +textureSampleLevel(source,linear,q+b,0)+textureSampleLevel(source,linear,q-b,0));
}
@fragment fn finish(in: Vertex) -> @location(0) vec4f {
    let q = in.uv;
    let d = q-0.5;
    let halo = textureSampleLevel(fine,linear,q,0).rgb*0.061
              +textureSampleLevel(mid,linear,q,0).rgb*0.051
              +textureSampleLevel(soft,linear,q,0).rgb*0.048
              +textureSampleLevel(wide,linear,q,0).rgb*0.068;
    let s = 0.34/vec2f(textureDimensions(source));
    let t = vec2f(s.x,-s.y);
    var c = 0.25*(textureSampleLevel(source,linear,q+s,0).rgb+textureSampleLevel(source,linear,q-s,0).rgb
                 +textureSampleLevel(source,linear,q+t,0).rgb+textureSampleLevel(source,linear,q-t,0).rgb);
    c += halo*vec3f(1.0,0.62,0.34);
    c *= exp(-dot(d,d)*3.65);
    let grain = (hash(in.p.xy)-0.5)*0.023;
    return vec4f(pow(1.0-exp(-c),vec3f(0.49))+grain,1);
}
`;

async function main() {
    if (!navigator.gpu) throw new Error("Dreamachine requires WebGPU.");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available.");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format});
    const uniforms = {buffer: device.createBuffer({size:32,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})};
    const sampler = device.createSampler({minFilter:"linear",magFilter:"linear"});
    function pipeline(module,entryPoint,target="rgba16float") {
        return device.createRenderPipeline({
            layout:"auto",vertex:{module,entryPoint:"vs"},
            fragment:{module,entryPoint,targets:[{format:target}]},
        });
    }
    function group(pipe,...resources) {
        return device.createBindGroup({
            layout:pipe.getBindGroupLayout(0),
            entries:resources.map((resource,binding)=>({resource,binding})).filter(e=>e.resource),
        });
    }
    const draw = pipeline(device.createShaderModule({code:scene}),"picture");
    const geometry = group(draw,uniforms);
    const optics = device.createShaderModule({code:lens});
    const down = pipeline(optics,"down"), finish = pipeline(optics,"finish",format);

    let targets;
    function resize(w,h) {
        if (targets && targets.w===w && targets.h===h) return;
        if (targets) targets.textures.forEach(t=>t.destroy());
        const scale = Math.min(1.5,Math.sqrt(2700000/(w*h)));
        const textures = Array.from({length:7},(_,i)=>device.createTexture({
            size:[Math.max(1,Math.round(w*scale/2**i)),Math.max(1,Math.round(h*scale/2**i))],
            format:"rgba16float",usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING,
        }));
        const v = textures.map(t=>t.createView());
        targets = {w,h,textures,v,
            pyramid:v.slice(0,-1).map(t=>group(down,null,sampler,t)),
            lens:group(finish,null,sampler,v[0],v[2],v[3],v[5],v[6]),
        };
    }
    setOverlayRender(controls);
    let last;
    function frame(ms) {
        const elapsed = last===undefined ? 0 : (ms-last)/1000;
        last = ms;
        if (elapsed>0.3) speed = 0;
        angle = (angle+elapsed*speed*rpm*tau/60)%tau;
        const output = context.getCurrentTexture();
        resize(output.width || canvas.width, output.height || canvas.height);
        const {v,pyramid} = targets;
        const state = new Float32Array([
            targets.textures[0].width,targets.textures[0].height,angle,+light,
            yaw,pitch,zoom,lift,
        ]);
        const cmd = device.createCommandEncoder();
        function paint(view,pipe,bind) {
            const pass = cmd.beginRenderPass({colorAttachments:[{
                view,loadOp:"clear",storeOp:"store",clearValue:{r:0,g:0,b:0,a:1},
            }]});
            pass.setPipeline(pipe);
            pass.setBindGroup(0,bind);
            pass.draw(3);
            pass.end();
        }
        // Reuse the HDR scene and its entire bloom pyramid while the
        // machine is stationary, including while hovering over controls.
        if (!targets.state || state.some((x,i)=>x!==targets.state[i])) {
            device.queue.writeBuffer(uniforms.buffer,0,state);
            paint(v[0],draw,geometry);
            pyramid.forEach((bind,i)=>paint(v[i+1],down,bind));
            targets.state = state;
        }
        paint(output.createView(),finish,targets.lens);
        device.queue.submit([cmd.finish()]);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
await main();
