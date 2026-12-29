// Flyby  ·  mgfx run javascript/flyby.js --width 1200 --height 800
//
// Wear headphones. Drag or use the arrow keys to turn. Space holds the
// sources in place. 1–3 solo a voice, P changes profile, B compares mono,
// M mutes and R resets. Click in the browser to enable sound.
window.title = "Flyby";

const TAU = 2 * Math.PI;
const opening = 0.51;
let time = 0, yaw = opening, solo = -1, hold = false;
const density = 160; // samples per trail
const trails = new Float32Array(3 * density * 4);
const frame = new Float32Array(24);

const paths = [
    // starting angle, angular speed, radius, height, two inclinations and trail duration
    [-1.42, 0.68, 1.48, -0.02, -0.34,  0.24, 5.2],
    [ 1.22, 0.47, 1.50,  0.25,  0.31,  0.13, 7.9],
    [ 2.14, 0.85, 1.32, -0.08, -0.43, -0.15, 4.1],
];

// World coordinates in metres. +x is right, +y up and -z forward at yaw 0.
// Each path cuts across the others in projection but passes at a different
// height. Sample the very same curve for the acoustic source and its wake.
function position(i, t, offset) {
    const path = paths[i];
    const a = path[0]+path[1]*t;
    // Stagger the close passes so that one source comes up to an ear
    // while the others trace the outside of the scene.
    const pass = Math.max(0,Math.cos(t*0.32-1.6-2.09*i)) ** 5;
    const r = path[2] + 0.12*Math.sin(2*a+i) - 0.64*pass;
    const sin = Math.sin(a), cos = Math.cos(a);
    const y = path[3]+path[4]*sin+path[5]*cos+0.086*Math.sin(2*a+0.37*t+i);
    trails[offset] = r*sin;
    trails[offset+1] = y*(1-0.48*pass);
    trails[offset+2] = -r*cos;
}

// Three mono excitations. Short, bright attacks give the ear a position
// cue, and the longer resonances carry through the turns. Render the loops
// once so their timing doesn't depend on the display's refresh rate.
const voices = [
    { name:"Glass", color:"#51eaff", length:20, hits:[0, 2, 5, 8, 9, 12, 15, 18] },
    { name:"Wood", color:"#ffbb67", length:24, hits:[1, 4, 7, 10, 14, 16, 19, 22] },
    { name:"Silk", color:"#ff618b", length:16, hits:[3, 6, 11, 13, 15] },
];
const tick = 0.218;
function sound(ac, index) {
    const { length, hits } = voices[index];
    const rate = ac.sampleRate;
    const buffer = ac.createBuffer(1, Math.round(rate*tick*length), rate);
    const samples = buffer.getChannelData(0);
    let seed = 227 + index;
    function white() {
        seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
        return seed/2147483648 - 1;
    }
    // Impulse response of a damped mode, with a short attack and a tail
    // that wraps through the start of the loop without a hard cut.
    function mode(start, freq, decay, amplitude) {
        const r = Math.exp(-1/(rate*decay));
        const a = 2*r*Math.cos(TAU*freq/rate);
        const count = Math.ceil(7*decay*rate);
        let prev = 0, y = amplitude*Math.sin(TAU*freq/rate);
        for (let i = 0; i < count; i++) {
            samples[(start+i)%samples.length] += y*Math.min(1,i/92);
            const next = a*y-r*r*prev;
            prev = y;
            y = next;
        }
    }
    function brush(start, decay, level) {
        let low = 0, high = 0;
        const fade = Math.exp(-1/(rate*decay));
        for (let i = 0; i < 6*decay*rate; i++) {
            const noise = white();
            low += 0.12*(noise-low);
            high += 0.75*(noise-high);
            samples[(start+i)%samples.length] += level*(high-low)*Math.min(1,i/40);
            level *= fade;
        }
    }
    hits.forEach((hit,n) => {
        const t = Math.round(rate*hit*tick);
        const amp = 0.77+0.23*white();
        if (index === 0) {
            // Glass droplets. The rim rings at two slightly different rates.
            const f = [659.25, 987.77, 880, 493.88, 1318.5][n%5];
            mode(t,f,0.36,0.135*amp);
            mode(t,f+2.7,0.405,0.07*amp);
            mode(t,f*2.003,0.47,0.042*amp);
            mode(t,2.74*f,0.057,0.087*amp);
            mode(t,4.91*f,0.023,0.077*amp);
            brush(t,0.009,0.24*amp);
        } else if (index === 1) {
            // Hollow wood. A rounded low knock with a hard, noisy edge.
            const f = [164.81, 246.94, 329.63, 220, 164.81, 329.63, 440, 246.94][n];
            mode(t,f,0.225,0.33*amp);
            mode(t,f*0.5,0.34,0.17*amp);
            mode(t,2.01*f,0.112,0.158*amp);
            mode(t,3.99*f,0.06,0.165*amp);
            mode(t,7.17*f,0.028,0.10*amp);
            mode(t,3162,0.013,0.065*amp);
            brush(t,0.019,0.31*amp);
        } else {
            // Soft flutter of a seed pod. Increasingly close impacts.
            for (let k = 0; k < 10; k++) {
                const at = t+Math.round(rate*(0.047*k-0.0023*k*k+0.003*white()));
                const level = Math.sin(0.3*(k+1))*amp;
                brush(at,0.024,0.196*level);
                mode(at,2770+1200*white(),0.016,0.041*level);
            }
        }
    });
    // Quieter after-images travel with their source. Read from a snapshot
    // so the wrap point gets exactly the same treatment as the rest.
    const clean = samples.slice();
    for (const [delay,gain] of [[1.5,0.23],[3,0.115],[4.5,0.068]]) {
        const offset = Math.round(tick*rate*delay);
        for (let i = 0; i < samples.length; i++) {
            samples[(i+offset)%samples.length] += gain*clean[i];
        }
    }
    return buffer;
}

const profiles = ["ambient","direct","sadie","reverberant"];
let profile = 0, mono = false, muted = false, playing = 1;
const audible = i => solo < 0 ? i < playing : i === solo;
let audio, current, startAt, failure = "";
let updateMix = () => {}, setProfile = () => {};

function place() {
    if (!current) return;
    const x = Math.sin(yaw), z = -Math.cos(yaw);
    const c = Math.cos(elevation), s = Math.sin(elevation);
    current.scene.setListenerOrientation(c*x,s,c*z,-s*x,c,-s*z);
    current.sources.forEach((source,i) => {
        const offset = 8+i*4;
        source.setPosition(frame[offset],frame[offset+1],frame[offset+2]);
    });
}

async function startAudio() {
    if (typeof ResonanceAudio === "undefined") {
        failure = "Spatial audio needs MGFX 0.0.6 or newer";
        return;
    }
    const ac = audio = new AudioContext();
    const master = ac.createGain();
    master.gain.value = 0.75;
    master.connect(ac.destination);
    const dry = ac.createGain();
    dry.gain.value = 0;
    dry.connect(master);
    const players = voices.map((_,i) => {
        const player = ac.createBufferSource();
        player.buffer = sound(ac,i);
        player.loop = true;
        const gain = ac.createGain();
        player.connect(gain);
        gain.connect(dry);
        return {player,gain};
    });
    function fade(node, value) {
        node.gain.setTargetAtTime(value,ac.currentTime,0.018);
    }
    updateMix = () => {
        fade(master,muted ? 0 : 0.75);
        players.forEach(({gain},i) => fade(gain,audible(i) ? 1 : 0));
        fade(dry,mono ? 0.57 : 0);
        if (current) fade(current.scene.output,mono ? 0 : 1);
    };

    // A renderer has a fixed profile. Build each one only on demand, leave
    // the previous one audible during loading, then crossfade the same inputs.
    const bank = [];
    setProfile = async () => {
        const wanted = profile;
        try {
            if (!bank[wanted]) {
                const scene = new ResonanceAudio(ac,{
                    profile:profiles[wanted], maxSources:voices.length, ambisonicOrder:3,
                });
                scene.output.gain.value = 0;
                const sources = voices.map(() => scene.createSource({minDistance:1.02,nearFieldGain:0.4}));
                bank[wanted] = { scene, sources, index:wanted, connected:false };
            }
            const next = bank[wanted];
            await next.scene.ready;
            if (wanted !== profile) return;
            failure = "";
            if (next === current) return;
            const old = current;
            current = next;
            place();
            if (!next.connected) {
                players.forEach(({gain},i) => gain.connect(next.sources[i].input));
                next.scene.output.connect(master);
                next.connected = true;
            }
            if (old) {
                fade(old.scene.output,0);
                setTimeout(() => {
                    if (old === current || !old.connected) return;
                    players.forEach(({gain},i) => gain.disconnect(old.sources[i].input));
                    old.scene.output.disconnect();
                    old.connected = false;
                },150);
            }
            updateMix();
            if (startAt === undefined) {
                startAt = ac.currentTime+0.065;
                players.forEach(({player}) => player.start(startAt));
            }
        } catch (error) {
            bank[wanted] = null;
            if (wanted === profile) failure = "Could not load "+profiles[wanted]+" · Press P to change profile";
            console.warn("Spatial audio:",String(error));
        }
    };
    await ac.resume();
    setProfile();
}

function pulse(i, now) {
    if (startAt === undefined || now < startAt || muted) return 0;
    const { length, hits } = voices[i];
    const beat = (now-startAt)/tick%length;
    let age = length;
    for (const hit of hits) age = Math.min(age,(beat-hit+length)%length);
    return Math.exp(-age*2.65);
}

// Both the headband and the acoustic listener rotate about the centre
// between the ear cups. The observer stays put.
let elevation = 0, drag, hover = "", visible = 5, pinned = false;
const keys = new Set();
const limit = angle => Math.min(1.1, Math.max(-1.1,angle));
function control(key) {
    visible = 3;
    switch (key) {
        case "1": case "2": case "3":
            playing = 3;
            solo = solo === Number(key)-1 ? -1 : Number(key)-1;
            break;
        case " ": hold = !hold; return;
        case "b": mono = !mono; break;
        case "m": muted = !muted; break;
        case "p":
            mono = false;
            profile = (profile+1)%profiles.length;
            setProfile();
            break;
        case "r":
            keys.clear();
            yaw = opening;
            time = elevation = profile = 0;
            playing = 3;
            solo = -1;
            hold = mono = muted = false;
            setProfile();
            break;
        case "tab": pinned = !pinned; visible = 0; return;
        default: return;
    }
    updateMix();
}
canvas.addEventListener("keydown", e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
    if (e.key.startsWith("Arrow")) keys.add(e.key);
    control(e.key.toLowerCase());
});
canvas.addEventListener("keyup", e => keys.delete(e.key));
window.addEventListener("blur", () => { keys.clear(); drag = null; });
function turn(dt) {
    const x = Number(keys.has("ArrowRight"))-Number(keys.has("ArrowLeft"));
    const y = Number(keys.has("ArrowUp"))-Number(keys.has("ArrowDown"));
    if (x || y) {
        visible = 2;
        yaw += x*dt*1.8;
        elevation = limit(elevation+y*dt*1.2);
    }
    if (!drag && !hover) visible = Math.max(0,visible-dt);
}

// Compact controls appear on movement, then leave the whole frame to the art.
const buttons = [
    [" ", -249, 44, "Hold the lights in place and keep listening"],
    ["1", -184, 82, "Solo glass"], ["2", -102, 82, "Solo wood"], ["3", -24, 74, "Solo silk"],
    ["b", 66, 94, "Compare the same sounds in mono"],
    ["p", 170, 114, "Change binaural profile"], ["m", 249, 44, "Mute sound"],
];
// Keep the tap targets large on phones by splitting the strip into two rows.
const compact = buttons.map(([key,x,w,hint],i) =>
    [key, x+(i<4 ? 128 : -138), w, hint, i<4 ? -46 : 0]);
function dock() {
    const small = canvas.width<520;
    const width = small ? 310 : 548;
    const scale = Math.max(0.1,Math.min(1.22,Math.max(1,canvas.width/1250),(canvas.width-12)/width));
    return { scale, width, items:small ? compact : buttons, offset:small ? -46 : 0 };
}
function hit(e) {
    const { scale, items } = dock();
    const x = (e.clientX-canvas.width/2)/scale;
    const y = (e.clientY-canvas.height)/scale+32;
    return items.find(([,cx,w,,cy=0]) => Math.abs(x-cx)<=w/2 && Math.abs(y-cy)<=22)?.[0] || "";
}
canvas.addEventListener("mousedown", e => {
    if (e.button!==0) return;
    if (pinned || visible>0 || failure || audio?.currentTime===0) {
        const button = hit(e);
        if (button) { control(button); return; }
    }
    visible = 3;
    drag = { x:e.clientX, y:e.clientY, yaw, elevation };
});
canvas.addEventListener("mousemove", e => {
    visible = 3;
    hover = drag ? "" : hit(e);
    if (!drag) return;
    yaw = drag.yaw+TAU*(e.clientX-drag.x)/canvas.width;
    elevation = limit(drag.elevation+Math.PI*(drag.y-e.clientY)/canvas.height);
});
canvas.addEventListener("mouseup", () => { drag = null; });
canvas.addEventListener("mouseleave", () => { drag = null; hover = ""; });

setOverlayRender(() => {
    const waiting = audio && audio.currentTime===0;
    if (!(pinned || visible || waiting || failure || current?.index !== profile)) return;
    const { scale, width, items, offset } = dock();
    const g = overlayCtx;
    g.save();
    g.translate(canvas.width/2,canvas.height);
    g.scale(scale,scale);
    g.translate(0,-32);
    g.globalAlpha = pinned || waiting || failure || current?.index !== profile ? 1 : Math.min(1,visible*2);
    function box(x,y,w,h,color) {
        g.fillStyle = color;
        g.beginPath();
        g.roundRect(x,y,w,h,h/2);
        g.fill();
    }
    function text(str,x,y,color) {
        g.fillStyle = color;
        g.fillText(str,x,y);
    }
    const white = "#f0f6ff", soft = "#bfcbdd";
    g.textAlign = "center";
    g.font = "14px sans-serif";
    let hint = "Wear headphones   ·   Drag to turn and tilt";
    if (hover) {
        hint = buttons.find(b => b[0]===hover)[3];
        if (solo >= 0 && Number(hover)===solo+1) hint = "Hear all three sounds";
        if (hover===" " && hold) hint = "Resume flight";
        if (hover==="b" && mono) hint = "Return to binaural sound";
        if (hover==="m" && muted) hint = "Unmute sound";
    }
    if (drag || keys.size) {
        const angle = a => Math.round(Math.atan2(Math.sin(a),Math.cos(a))*360/TAU)+"°";
        hint = "Turn  "+angle(yaw)+"      Tilt  "+angle(elevation);
        // Project a pair of labels on the ear axis while the head turns.
        const unit = frame[2]*canvas.width/(frame[0]*scale);
        for (const side of [-1,1]) {
            const x = 0.89*side*Math.cos(yaw)*unit;
            const y = (0.89*side*Math.sin(yaw)*frame[7]+0.04)*unit-canvas.height/(2*scale)+32;
            box(x-13,y-13,26,26,"rgba(4,8,15,0.84)");
            text(side===1 ? "R" : "L",x,y+5,white);
        }
    }
    if (current?.index !== profile) hint = "Loading "+profiles[profile]+"…";
    if (waiting) hint = "Put on headphones and click to listen";
    const message = failure || hint;
    const span = g.measureText(message).width+26;
    box(-span/2,offset-52,span,25,"rgba(4,8,15,0.76)");
    text(message,0,offset-35,white);
    box(-width/2,-21,width,42,"rgba(9,15,26,0.93)");
    if (offset) box(-width/2,offset-21,width,42,"rgba(9,15,26,0.93)");
    for (const [key,x,w,,y=0] of items) {
        g.save();
        g.translate(0,y);
        const active = key===hover || (key===" " && hold) || (key==="b" && mono) || (key==="m" && muted);
        if (active) box(x-w/2+2,-17,w-4,34,"#243247");
        if (Number(key)) {
            const i = Number(key)-1, voice = voices[i];
            if (solo===i) box(x-w/2+2,-17,w-4,34,"#243247");
            const lit = audible(i);
            box(x-29,-4,8,8,lit ? voice.color : "#495366");
            text(voice.name,x+6,5,lit ? white : "#8795ab");
        } else if (key==="p") {
            const name = ["Ambient","Direct","SADIE","Reverberant"][profile];
            text(name+"  ›",x,5,soft);
        } else if (key==="b") {
            text(mono ? "Mono" : "Binaural",x,5,white);
        } else if (key===" ") {
            if (hold) {
                g.fillStyle = white;
                g.beginPath(); g.moveTo(x-5,-7); g.lineTo(x+7,0); g.lineTo(x-5,7); g.fill();
            } else {
                box(x-5,-6,3.5,12,white);
                box(x+1.5,-6,3.5,12,white);
            }
        } else {
            g.strokeStyle = white;
            g.lineWidth = 1.6;
            g.beginPath();
            g.arc(x,-1,7.5,Math.PI,TAU);
            if (muted) { g.moveTo(x-10,10); g.lineTo(x+10,-10); }
            g.stroke();
            for (const dx of [-6,6]) box(x+dx-2,-2,4,9,white);
        }
        g.restore();
    }
    g.restore();
});

function trajectories() {
    const now = audio?.currentTime || 0;
    // Let the listener localise Glass before the other two join in.
    // All three loops run from the same sample, even when soloing.
    if (playing < 3 && now-startAt > (playing===1 ? 13 : 21)*tick) {
        playing++;
        updateMix();
    }
    for (let i = 0; i < voices.length; i++) {
        const offset = i*density*4;
        for (let j = 0; j < density; j++) {
            position(i,time-paths[i][6]*j/(density-1),offset+4*j);
        }
        frame.set(trails.subarray(offset,offset+3),8+4*i);
        frame[11+4*i] = audible(i) ? 0.93+1.55*pulse(i,now) : (solo>=0 ? 0.002 : 0.48);
    }
}

const common = /* wgsl */ `
struct Frame {
    size: vec2f, scale: f32, time: f32,
    ear: vec2f, pitch: vec2f,
    lights: array<vec4f,3>,
    tilt: vec2f,
}
@group(0) @binding(0) var<uniform> u: Frame;
const tau = 6.283185307;
const tint = array<vec3f,3>(vec3f(0.006,0.61,1.0), vec3f(1.0,0.335,0.037), vec3f(1.0,0.013,0.12));
fn project(p: vec3f) -> vec4f {
    let y = p.y*u.pitch.x - p.z*u.pitch.y;
    let z = p.z*u.pitch.x + p.y*u.pitch.y;
    return vec4f(vec2f(p.x,y-0.04)*u.scale*2.0/u.size, 0.5 - z*0.13, 1);
}
fn hash(x: u32) -> f32 {
    var n = (x ^ (x >> 16u)) * 2246822519u;
    n = (n ^ (n >> 13u)) * 3266489917u;
    return f32(n ^ (n >> 16u)) * 2.3283064e-10;
}
fn rand(id: vec2f) -> f32 {
    let p = vec2u(vec2i(id));
    return hash((p.x * 1597334677u) ^ (p.y * 3812015801u));
}
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let t = f*f*(3.0-2.0*f);
    return mix(mix(rand(i), rand(i+vec2f(1,0)), t.x),
               mix(rand(i+vec2f(0,1)), rand(i+vec2f(1,1)), t.x), t.y);
}
struct Quad {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
}
@vertex fn screen(@builtin(vertex_index) id: u32) -> Quad {
    let uv = vec2f(f32((id<<1u)&2u), f32(id&2u));
    return Quad(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),uv);
}
`;

// A lathe for the ear cups, yokes, pivots and headband. Each instance sweeps
// a thin slice of every profile. Only the cross sections need uploading.
function headphones() {
    const data = [];
    const leather = 0, alloy = 1, shell = 2, copper = 3, grille = 4, lamp = 5, cloth = 6;
    function strip(part, finish, angle, points) {
        for (let j = 1; j < points.length; j++) {
            const [x,y] = points[j-1], [xx,yy] = points[j];
            for (const k of [0,1,2,2,1,3]) {
                data.push(...points[j-1+(k&1)], y-yy, xx-x, part, finish, angle, k>>1);
            }
        }
    }
    function oval(x,y,w,h,power) {
        const curve = a => Math.sign(a)*Math.pow(Math.abs(a),power);
        return Array.from({ length: 49 }, (_,i) => [
            x + w*curve(Math.cos(TAU*i/48)), y + h*curve(Math.sin(TAU*i/48)),
        ]);
    }
    // Symmetric sections of the arch. Values are radius and front/back
    // offset. Nested bands leave a gap between the suspension and leather.
    strip(0, shell, 1.40, oval(0.605,0,0.019,0.103,0.27));
    for (const z of [-0.091,0.091]) strip(0, alloy, 1.45, oval(0.607,z,0.021,0.009,0.5));
    strip(0, leather, 1.22, oval(0.542,0,0.042,0.103,0.52));
    strip(0, copper, 1.23, oval(0.566,0.095,0.005,0.004,1));
    for (const side of [-1,1]) {
        // x along the axle, y the distance from the centre.
        const cup = (m,p) => strip(side,m,Math.PI,p);
        cup(cloth, [[0.446,0],[0.446,0.234]]);
        cup(leather, oval(0.393,0.219,0.086,0.068,0.72));
        cup(shell, [[0.461,0],[0.461,0.264],[0.467,0.272],[0.499,0.274],[0.514,0.257],[0.514,0]]);
        cup(alloy, [[0.479,0.265],[0.481,0.274],[0.49,0.274],[0.492,0.265]]);
        cup(copper, [[0.50,0.27],[0.505,0.273],[0.508,0.271],[0.51,0.252]]);
        cup(shell, [[0.51,0.25],[0.515,0.271],[0.529,0.275],[0.557,0.268],[0.598,0.243],
                    [0.613,0.219],[0.617,0.19],[0.617,0]]);
        cup(alloy, [[0.573,0.251],[0.586,0.260],[0.61,0.237],[0.616,0.223],[0.62,0.215],[0.62,0.209],[0.611,0.206]]);
        cup(lamp, [[0.618,0.210],[0.619,0.202]]);
        cup(grille, [[0.619,0.202],[0.641,0.16],[0.654,0.111],[0.657,0.05],[0.657,0]]);
        cup(copper, [[0.651,0.084],[0.657,0.086],[0.662,0.081],[0.664,0.077]]);
        cup(shell, [[0.658,0.078],[0.664,0.074],[0.664,0]]);

        strip(2*side, alloy, 1.63, oval(0.535,0.305,0.027,0.013,0.34));
        strip(2*side, shell, 0.24, oval(0.548,0.337,0.055,0.044,0.26));
        strip(2*side, copper, 0.251, oval(0.598,0.352,0.006,0.01,0.4));
        for (const id of [3,4]) {
            strip(id*side, shell, Math.PI, [[0.245,0.028],[0.285,0.041],[0.317,0.047],[0.328,0.043],[0.328,0]]);
            strip(id*side, alloy, Math.PI, [[0.324,0.042],[0.330,0.036],[0.332,0.031],[0.332,0]]);
            strip(id*side, copper, Math.PI, [[0.332,0.016],[0.334,0.014],[0.334,0]]);
        }
    }
    return new Float32Array(data);
}

const model = common + /* wgsl */ `
struct Surface {
    @builtin(position) pos: vec4f,
    @location(0) world: vec3f,
    @location(1) n: vec3f,
    @location(2) local: vec3f,
    @location(3) uv: vec2f,
    @location(4) @interpolate(flat) id: vec2f,
}
fn orient(p: vec3f) -> vec3f {
    let v = vec3f(p.x,p.y*u.tilt.x-p.z*u.tilt.y,dot(u.tilt.yx,p.yz));
    return vec3f(dot(u.ear,vec2f(v.x,-v.z)),v.y,dot(u.ear.yx,v.xz));
}
fn tilt(p: vec3f, side: f32) -> vec3f {
    let a = p.xy-vec2f(0.51,0);
    return vec3f(side*(0.51+0.9916*a.x+0.1296*a.y), 0.9916*a.y-0.1296*a.x, p.z);
}
@vertex fn lathe(@location(0) section: vec4f, @location(1) info: vec4f,
                 @builtin(instance_index) k: u32) -> Surface {
    let a = info.z*((f32(k)+info.w)/72.0-1.0);
    let part = abs(info.x);
    let side = sign(info.x);
    let radial = vec3f(0,cos(a),sin(a));
    var p = vec3f(section.x,0,0) + section.y*radial;
    var n = vec3f(section.z,0,0) + section.w*radial;
    if (part == 0.0) {
        p = vec3f(section.x*radial.z,section.x*radial.y+0.064,section.y);
        n = vec3f(section.z*radial.z,section.z*radial.y,section.w);
    } else {
        if (part >= 3.0) {
            let front = select(1.0,-1.0,part == 4.0);
            p = vec3f(0.535 + p.z,-0.016+p.y,front*p.x);
            n = vec3f(n.z,n.y,front*n.x);
        }
        p.y *= 1.10;
        n.y /= 1.10;
        p = tilt(p,side)-vec3f(0,0.117,0);
        n = vec3f(side*(n.x*0.9916+n.y*0.1296),n.y*0.9916-n.x*0.1296,n.z);
    }
    let world = orient(p);
    return Surface(project(world),world,orient(normalize(n)),p,vec2f(a,section.y),info.xy);
}
fn soft(x: f32) -> f32 { return exp(-x*x); }
fn stripLight(r: vec3f, axis: vec3f, width: f32) -> f32 {
    return soft(dot(r,axis)/width);
}
@fragment fn shade(s: Surface) -> @location(0) vec4f {
    let v = vec3f(0,u.pitch.y,u.pitch.x);
    let p = s.local;
    let mat = i32(s.id.y);
    let side = abs(s.id.x);
    let uv = s.uv;
    let grit = rand(floor(s.pos.xy))-0.5;
    let a = uv.x;
    var n = s.n;
    var albedo = vec3f(0.045,0.055,0.083);
    var metal = 0.32;
    var width = 0.20;
    let radial = vec2f(cos(a),sin(a))*uv.y;
    let pitch = max(0.0001, length(fwidth(radial)));
    var light = vec3f(0);
    if (mat == 0) {
        let fold = noise(vec2f(a*136.0,uv.y*35.0))*noise(vec2f(a*39.0,uv.y*11.0));
        let crease = 0.48*soft((fold-0.57)*6.0);
        n += vec3f(0.12*grit,0.1*(fold-0.2),-0.13*crease);
        albedo = vec3f(0.026,0.031,0.047) * (0.76+0.34*grit-crease);
        metal = 0.095;
        width = 0.38;
    } else if (mat == 1 || mat == 3) {
        albedo = select(vec3f(0.295,0.31,0.346),vec3f(0.75,0.30,0.107),mat == 3);
        metal = 0.82 + 0.16*grit;
        width = 0.12;
    } else if (mat == 4 || mat == 6) {
        let holes = radial*126.0;
        let hole = fract(holes + vec2f(0.5*floor(holes.y),0))-0.5;
        let screen = mix(0.08,0.46,smoothstep(0.29,0.44,length(hole)));
        let mesh = mix(screen,0.22,smoothstep(0.004,0.013,pitch));
        albedo = vec3f(0.09,0.11,0.15)*mesh;
        metal = select(0.56*mesh,0.016,mat==6);
    } else if (mat == 5) {
        light = vec3f(1,0.36,0.083)*1.2;
    } else if (side==1.0 && abs(p.x)>0.61 && uv.y<0.075) {
        // Five inset brass bars on the face plate.
        let x = round(radial.y*71.0);
        let d = max(abs(radial.y-x/71.0)-0.0036,abs(radial.x)-0.035+abs(x)*0.010);
        if (abs(x)<3.0) { light = vec3f(1.0,0.67,0.32)*(1.0-smoothstep(0.0,pitch*0.5,d)); }
    }
    n = normalize(n);
    if (dot(n,v)<0.0) { n = -n; }
    let r = reflect(-v,n);
    let rim = pow(1.0-abs(dot(n,v)),3.5);
    let silver = vec3f(0.65,0.80,1.0);
    var spec = silver*(0.023+0.48*soft((r.y-0.72)/width));
    spec += vec3f(0.61,0.81,1)*stripLight(r,vec3f(0.9,0.1,-0.4),width)*max(0.0,r.y+0.16);
    spec += vec3f(0.97,0.89,0.78)*stripLight(r,vec3f(0.55,0.3,0.8),0.57*width)*max(0.0,r.x+0.2);
    var diffuse = vec3f(0.15,0.17,0.24) + max(0.0,dot(n,vec3f(-0.35,0.9,0.23)))*silver*0.75;
    for (var i = 0u; i < 3u; i++) {
        let l = u.lights[i].xyz-s.world;
        let energy = tint[i]*u.lights[i].w/(0.35+dot(l,l));
        diffuse += 2.1*energy*max(0.0,dot(n,normalize(l)));
        spec += 2.6*energy*soft((1.0-dot(r,normalize(l)))/(width+0.012));
    }
    let cavity = select(1.0,0.31+0.69*smoothstep(0.17,0.28,uv.y),side==1.0 && abs(p.x)<0.47);
    let finish = mix(vec3f(0.96), albedo*2.8,select(0.0,0.86,mat==3));
    let c = diffuse*albedo*0.76 + spec*finish*(metal+rim*0.54) + rim*silver*0.06;
    return vec4f(light + c*cavity,1);
}
`;

// Vary the radius, winding and phase from one filament to the next. Each
// mote continues to move out from its filament as the head flies on.
const particles = common + /* wgsl */ `
@group(0) @binding(1) var<storage,read> trail: array<vec4f>;
struct Particle {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
    @location(1) rgb: vec3f,
    @location(2) kind: f32,
}
const count = 18000u;
const threads = 29u;
const samples = ${density}u;

fn filament(i: u32, seed: u32, f: f32) -> vec3f {
    let k = f*f32(samples-1u);
    let j = i*samples+min(u32(k),samples-2u);
    let p = mix(trail[j].xyz,trail[j+1u].xyz,fract(k));
    let axis = normalize(trail[j+1u].xyz-trail[j].xyz);
    let wing = normalize(cross(axis,vec3f(0,1,0)));
    let up = cross(wing,axis);
    let turn = hash(seed+86u)*tau + f*(6.0+6.0*hash(seed+747u)) - u.time*1.5;
    let radius = (0.008+0.112*hash(seed+438u))*sin(pow(f,0.68)*3.0);
    let wind = sin(p.z*8.0+p.x*3.0+u.time+turn)*wing*0.025*f;
    return p+(cos(turn)*wing+sin(turn)*up)*radius+wind;
}

@vertex fn silk(@builtin(vertex_index) v: u32, @builtin(instance_index) id: u32) -> Particle {
    let i = id / threads;
    let seed = id % threads + i*59u;
    let f = f32(v>>1u)/320.0;
    let pos = project(filament(i,seed,f));
    let delta = (project(filament(i,seed,f+0.001)).xy-pos.xy)*u.size;
    let normal = normalize(vec2f(-delta.y,delta.x));
    let width = 0.003+0.028*pow(hash(seed+444u),3.0);
    let px = max(1.1,width*u.scale);
    let x = f32(v&1u)*2.0-1.0;
    let strength = u.lights[i].w*pow(1.0-f,1.32)*(0.095+0.63*hash(seed+217u));
    let col = tint[i]*strength*(u.scale*0.0058/px);
    return Particle(pos+vec4f(normal*x*px*2.0/u.size,0,0),vec2f(x,0),col,0);
}

@vertex fn dust(@builtin(vertex_index) corner: u32, @builtin(instance_index) id: u32) -> Particle {
    let i = id / count;
    let h = id % count;
    let seed = h%37u + i*59u;
    let uv = vec2f(f32(corner&1u),f32(corner>>1u))*2.0-1.0;
    let strength = u.lights[i].w;
    var col = tint[i]*strength;
    var center = project(u.lights[i].xyz);
    var size = u.scale*0.33;
    var kind = 1.0;
    if (h>0u) {
        let f = fract(hash(id) + u.time*(0.16+0.034*hash(seed)));
        let width = 0.007 + f*0.024 + pow(hash(id+716u),3.0)*(0.25+f*0.70);
        let jitter = vec3f(hash(id+495u),hash(id+650u),hash(id+317u))-0.5;
        center = project(filament(i,seed,f)+jitter*width);
        let spark = pow(hash(id+999u),11.0);
        let radiusPx = (0.002+0.007*spark)*u.scale;
        size = max(1.65,radiusPx);
        let flux = (0.077+2.9*spark)*pow(1.0-f,1.65);
        col *= flux * (0.28+0.72*hash(seed))*pow(radiusPx/size,2.0);
        kind = 0.0;
    }
    center += vec4f(2.0*size*uv/u.size,0,0);
    return Particle(center,uv,col,kind);
}
@fragment fn glow(s: Particle) -> @location(0) vec4f {
    let d = dot(s.uv,s.uv);
    if (s.kind > 0.0) {
        let p = abs(s.uv);
        let beam = exp(-130.0*p.y-3.8*p.x) + 0.3*exp(-185.0*p.x-8.0*p.y);
        let spark = 78.0*exp(-d*229.0) + 1.2*exp(-d*56.0) + 0.11*exp(-d*5.0);
        return vec4f(s.rgb*(spark+2.1*beam)*(1.0-smoothstep(0.75,1.0,d)),1);
    }
    return vec4f(s.rgb*exp(-d*4.7),1);
}
`;

const atmosphere = common + /* wgsl */ `
fn stars(p: vec2f, freq: f32, brightness: f32) -> vec3f {
    let q = p*freq;
    let i = floor(q);
    let n = rand(i+815.0);
    let offset = vec2f(rand(i+29.0),rand(i+184.0))*0.8+0.1;
    let d = (fract(q)-offset)*u.scale/freq;
    let r2 = dot(d,d)/max(0.46,u.scale*u.scale*0.000007);
    return mix(vec3f(0.39,0.6,1.0),vec3f(1.0,0.79,0.52),rand(i+57.0))
        * pow(n,6.0) * brightness * (exp(-r2)+0.032*exp(-r2*0.063));
}
@fragment fn sky(q: Quad) -> @location(0) vec4f {
    let p = (q.uv-0.5)*u.size/u.scale;
    var m = p*1.55+23.0;
    var nebula = 0.0;
    var strength = 0.5;
    for (var i = 0; i < 6; i++) {
        nebula += noise(m)*strength;
        m = mat2x2f(0.8,-0.6,0.6,0.8)*m*2.09+17.0;
        strength *= 0.52;
    }
    let haze = exp(-1.6*dot(p,p)) * (0.2+3.3*nebula*nebula);
    var col = vec3f(0.0006,0.001,0.0035) + vec3f(0.004,0.018,0.052)*haze;
    col += stars(p,41.0,0.046) + stars(p,14.0,0.51);
    return vec4f(col,1);
}
`;

const lens = common + /* wgsl */ `
@group(0) @binding(1) var linear: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var near: texture_2d<f32>;
@group(0) @binding(4) var mid: texture_2d<f32>;
@group(0) @binding(5) var far: texture_2d<f32>;

fn blur(tex: texture_2d<f32>, p: vec2f, amount: f32) -> vec3f {
    let d = amount/vec2f(textureDimensions(tex));
    return 0.25*(textureSampleLevel(tex,linear,p+d,0).rgb + textureSampleLevel(tex,linear,p-d,0).rgb
        + textureSampleLevel(tex,linear,p+vec2f(-d.x,d.y),0).rgb + textureSampleLevel(tex,linear,p+vec2f(d.x,-d.y),0).rgb);
}
@fragment fn down(q: Quad) -> @location(0) vec4f {
    let d = 1.0/vec2f(textureDimensions(src));
    let p = q.uv;
    let axes = textureSampleLevel(src,linear,p+vec2f(d.x,0),0).rgb
             + textureSampleLevel(src,linear,p-vec2f(d.x,0),0).rgb
             + textureSampleLevel(src,linear,p+vec2f(0,d.y),0).rgb
             + textureSampleLevel(src,linear,p-vec2f(0,d.y),0).rgb;
    return vec4f(0.25*(blur(src,p,1.0)+textureSampleLevel(src,linear,p,0).rgb)+0.125*axes,1);
}
@fragment fn finish(q: Quad) -> @location(0) vec4f {
    let p = q.uv;
    let d = p-0.5;
    let base = textureSampleLevel(src,linear,p,0).rgb;
    let bloom = 0.19*blur(near,p,0.38)+0.19*blur(mid,p,0.38)+0.14*blur(far,p,0.22);
    let c = (base + bloom)*(1.04-1.69*dot(d,d));
    let grain = (rand(q.pos.xy)-0.5)*0.021;
    return vec4f(pow(1.0-exp(-c),vec3f(0.54))+grain,1);
}
`;

async function main() {
    if (!navigator.gpu) throw new Error("Flyby needs WebGPU");
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format });
    function buffer(data, usage) {
        const buffer = device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
        device.queue.writeBuffer(buffer,0,data);
        return { buffer };
    }
    const params = buffer(frame, GPUBufferUsage.UNIFORM);
    const track = buffer(trails, GPUBufferUsage.STORAGE);
    const sections = headphones();
    const geometry = buffer(sections, GPUBufferUsage.VERTEX);
    const hdr = "rgba16float";
    const plus = { operation: "add", srcFactor: "one", dstFactor: "one" };
    function pipeline(code, vertex, fragment, target = { format: hdr }, buffers = []) {
        const module = device.createShaderModule({ code });
        const depth = fragment === "down" || fragment === "finish" ? undefined : {
            format: "depth24plus", depthCompare: "less-equal", depthWriteEnabled: vertex === "lathe",
        };
        return device.createRenderPipeline({
            layout: "auto", vertex: { module, entryPoint: vertex, buffers },
            fragment: { module, entryPoint: fragment, targets: [target] },
            primitive: { topology: fragment === "glow" ? "triangle-strip" : "triangle-list" },
            depthStencil: depth,
        });
    }
    function group(pipe, ...resources) {
        return device.createBindGroup({
            layout: pipe.getBindGroupLayout(0),
            entries: resources.map((resource,binding) => ({ resource,binding })).filter(e => e.resource),
        });
    }
    const sky = pipeline(atmosphere,"screen","sky");
    const shell = pipeline(model,"lathe","shade",{format:hdr},[{
        arrayStride: 32, attributes: [0,1].map(i => ({shaderLocation:i, offset:i*16, format:"float32x4"})),
    }]);
    const silk = pipeline(particles,"silk","glow",{format:hdr, blend:{color:plus,alpha:plus}});
    const ribbons = group(silk,params,track);
    const wake = pipeline(particles,"dust","glow",{format:hdr, blend:{color:plus, alpha:plus}});
    const down = pipeline(lens,"screen","down");
    const finish = pipeline(lens,"screen","finish",{format});
    const background = group(sky,params);
    const object = group(shell,params);
    const lights = group(wake,params,track);
    const linear = device.createSampler({magFilter:"linear",minFilter:"linear"});
    let targets;
    function resize(w, h) {
        if (targets) targets.textures.forEach(t => t.destroy());
        const scale = Math.min(1.75, 2400/w, 1600/h);
        const textures = Array.from({length:7}, (_,i) => device.createTexture({
            size: [Math.max(1,(w*scale)>>i),Math.max(1,(h*scale)>>i)],
            format:hdr, usage:GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        }));
        const views = textures.map(t => t.createView());
        const depth = device.createTexture({
            size:[textures[0].width,textures[0].height], format:"depth24plus", usage:GPUTextureUsage.RENDER_ATTACHMENT,
        });
        targets = {
            w,h,textures:[...textures,depth],views,depth:depth.createView(),
            pyramid: views.slice(0,-1).map(v => group(down,null,linear,v)),
            scene: group(finish,null,linear,views[0],views[2],views[4],views[6]),
        };
    }
    function attachment(view) {
        return {view, loadOp:"clear", storeOp:"store", clearValue:{r:0,g:0,b:0,a:1}};
    }
    let last;
    function draw(ms) {
        const dt = last === undefined ? 0 : Math.min(0.08,Math.max(0,(ms-last)*0.001));
        last = ms;
        turn(dt);
        if (!hold) time += dt;
        const output = context.getCurrentTexture();
        const w = output.width || canvas.width, h = output.height || canvas.height;
        if (!targets || targets.w !== w || targets.h !== h) resize(w,h);
        const width = targets.textures[0].width, height = targets.textures[0].height;
        frame.set([width,height,Math.min(width/3.72,height/2.54),time,
                   Math.cos(yaw),Math.sin(yaw),Math.cos(0.39),Math.sin(0.39)]);
        frame.set([Math.cos(elevation),Math.sin(elevation)],20);
        trajectories();
        place();
        device.queue.writeBuffer(params.buffer,0,frame);
        device.queue.writeBuffer(track.buffer,0,trails);
        const cmd = device.createCommandEncoder();
        const pass = cmd.beginRenderPass({
            colorAttachments:[attachment(targets.views[0])],
            depthStencilAttachment:{view:targets.depth,depthClearValue:1,depthLoadOp:"clear",depthStoreOp:"discard"},
        });
        pass.setPipeline(sky);
        pass.setBindGroup(0,background);
        pass.draw(3);
        pass.setPipeline(shell);
        pass.setBindGroup(0,object);
        pass.setVertexBuffer(0,geometry.buffer);
        pass.draw(sections.length/8,144);
        pass.setPipeline(silk);
        pass.setBindGroup(0,ribbons);
        pass.draw(640,3*29);
        pass.setPipeline(wake);
        pass.setBindGroup(0,lights);
        pass.draw(4,3*18000);
        pass.end();
        function filter(view, pipe, bindings) {
            const p = cmd.beginRenderPass({colorAttachments:[attachment(view)]});
            p.setPipeline(pipe);
            p.setBindGroup(0,bindings);
            p.draw(3);
            p.end();
        }
        targets.pyramid.forEach((g,i) => filter(targets.views[i+1],down,g));
        filter(output.createView(),finish,targets.scene);
        device.queue.submit([cmd.finish()]);
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
    startAudio().catch(error => {
        failure = "Audio unavailable";
        console.warn("Flyby:",String(error));
    });
}
main().catch(e => console.error(String(e)));
