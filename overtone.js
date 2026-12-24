// Overtone — mgfx run overtone.js --fullscreen
window.title = "Overtone";
window.width = 1280;
window.height = 800;

const TAU = Math.PI * 2;
const wrap = (value, n) => value - n * Math.floor(value/n);
const clamp = (x, a=0, b=1) => Math.min(b, Math.max(a, x));

// Each fold is bounded by two moving curves in polar coordinates. Invert
// the interval at the pixel to shade an entire sheet of fine filaments.
const silk = new RuntimeShader(`
uniform float2 size;
uniform float time;
uniform float pulse;
uniform float bar;
uniform float phase;
uniform float mode;
uniform float3 sound;
uniform float3 cold;
uniform float3 warm;
uniform float3 ice;

float hash(float2 p) {
    float3 q = fract(p.xyx * float3(0.1031,0.1030,0.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
float sq(float x) { return x*x; }
// Two drifting layers of motes catch the same light as the folds.
float dust(float2 pos, float t, float radius) {
    float2 cell = floor(pos);
    float h = hash(cell);
    float2 q = fract(pos)-.5 + .37*sin(float2(6.28*h,36.1*h)+t);
    float z = dot(q,q) / (radius*radius);
    return (.92+.9*sin(h*76.+2.*t))*sq(h)*(.93*exp(-z)+.065*exp(-z*.05));
}

half4 main(float2 p) {
    float t = time;
    float scale = min(size.x*.76,size.y);
    float2 uv = (p-.5*size) / scale;
    float2 v = uv * float2(1.84,2.65);
    v.y += v.x*.11;
    float grain = hash(p)-.5;
    float r = length(v) / (1. + .063*pulse + .042*bar + .068*sound.x);
    float a = atan(v.y,v.x) + .26*t + .24*sin(.7*t);
    float twist = mode<.5 ? 1.24 : mode<1.5 ? .3 : 3.1;
    a += twist*(r-.65) + .16*sin(2.*a-t+r*3.);
    float d = r-.64;
    float3 light = cold*(.028+.07*exp(-5.*d*d))/(1.+r*r);
    if (r<1.38 && r>.02) {
        float ripple = exp(-sq((r-.21-.82*phase)*6.));
        float petals = mode<.5 ? 3. : mode<1.5 ? 7. : 2.;
        float phi = petals*a - 1.31*t + .52*sin(2.*a+t);
        float bend = .064*sin(2.*a+.9*t) + .03*sin(5.*a-1.6*t);
        bend += (.006+.032*sound.y)*sin(11.*a+1.2*t+3.*r);
        bend += .023*ripple;
        float spiral = (mode<.5 ? 2. : mode<1.5 ? 4. : 1.)*a+.55*t;
        for (int j=0; j<6; ++j) {
            float i = float(j);
            float k = i*1.047198;
            float m = .595 + .126*cos(phi+k) + .095*sin(spiral-k) + bend;
            float h = .192*cos(spiral+k+.54*sin(phi)) + .055*sin(phi-k+t);
            float width = abs(h)+.009;
            float x = (r-m)/width;
            float edge = abs(r-m)-width;
            float along = a+.35*t+.43*k;
            float f = .5+.5*cos(along+.62*sin(2.*a-t)+.9*r);
            float3 dye = mix(cold,ice,smoothstep(.16,.66,f));
            dye = mix(dye,warm,smoothstep(.56,.84,f));
            float shine = .17+.97*sq(.5+.5*cos(3.*along+.9*t+2.*x*width));
            float fade = .5+.5*sin(spiral-1.3*k+.4*t);
            float gain = (.22+1.36*fade*fade)*(.88+.21*pulse+.24*bar+.65*ripple+.54*sound.z);
            float rim = 1./(1.+sq(edge/.004));
            float glow = 1./(1.+sq(edge/.035));
            float fibres = .0;
            if (abs(x) < 1.) {
                float u = acos(clamp(x,-1.,1.));
                float line = .5+.5*cos(u*54.+1.7*sin(5.*a+k+u*2.));
                float density = 1./sqrt(.014+1.-x*x);
                float threads = mix(sq(sq(line)),.24,smoothstep(1.,4.,density*90./(width*scale)));
                fibres = (.066+.38*threads)*density*sqrt(.16/width);
                fibres *= (.73+.55*cos(u*4.+along)) * smoothstep(0.,.007,-edge);
            }
            float power = shine*(fibres+.49*rim)+.083*glow;
            light += (dye+.23*power)*gain*power;
        }
    }
    float2 pos = uv+float2(.013*sin(t),.012*cos(t));
    float speck = dust(pos*52.,t,.038)+dust(pos*23.,.59*t,.029);
    float falloff = exp(-3.3*d*d);
    light += speck*falloff*(.23+.6*pulse+1.4*sound.z) * (.15+sqrt(light));
    float3 c = 1.-exp(-light*1.95);
    c += float3(.009,.011,.025) + grain*(.012+.029*c.b);
    return half4(c,1);
}`);

const clock = mgfx.clock;
// The native clock is wall time even in offline renders. Keep the raster
// exporter off the network and drive its preview with virtual frame time.
const offline = performance.timeOrigin === 0;
if (!offline && clock.linkAvailable) clock.setLinkEnabled(true);

const shapes = ["Veil", "Iris", "Vortex"];
const palettes = [
    { name:"Ember", cold:[.15,.18,1.17], ice:[.32,.92,1.25], warm:[1.52,.265,.123] },
    { name:"Boreal", cold:[.09,.29,.88], ice:[.16,1.2,.95], warm:[.81,.20,1.16] },
    { name:"Solar", cold:[.89,.062,.1], ice:[1.33,.43,.075], warm:[1.2,.93,.34] },
    { name:"Pearl", cold:[.23,.29,.37], ice:[.62,.76,.9], warm:[1.12,1.04,.92] },
];
let shape = 0, palette = 0, offset = 0, showInfo = true, help = false;
let lastMs = 0, localBeat = 0, beat = 0, phase = 0, paused = false;
let snapshot = clock.capture();
let message = "", until = 0;
function notify(text, feedback=false) {
    if (feedback && help) return;
    message = text;
    until = lastMs + 1700;
}

// Audio is opt-in. The analyser is a sink in MGFX and never routed to
// the speakers. Stop capture on device changes and on failed setup.
let input = null, opening = false, device = null, gainDB = 0;
const edges = [30,175,2400,14000];
const levels = [0,0,0];
function stopInput() {
    if (!input) return;
    input.stream.getTracks().forEach(track => track.stop());
    input.context?.close().catch(e => console.warn(String(e)));
    input = null;
}
async function toggleInput() {
    if (opening) return;
    if (input) return stopInput();
    if (offline || !navigator.mediaDevices || typeof AudioContext === "undefined")
        return notify("Audio input unavailable");
    opening = true;
    try {
        const audio = device ? {deviceId: {exact:device.deviceId}} : true;
        const stream = await navigator.mediaDevices.getUserMedia({audio});
        input = {stream};
        const context = new AudioContext();
        input.context = context;
        const analyser = context.createAnalyser();
        analyser.smoothingTimeConstant = .36;
        context.createMediaStreamSource(stream).connect(analyser);
        await context.resume();
        input.analyser = analyser;
        input.bins = new Float32Array(analyser.frequencyBinCount);
    } catch (e) {
        stopInput();
        console.warn("Audio input:",String(e));
        notify("Cannot open input · Check device and permissions");
    } finally {
        opening = false;
    }
}
async function nextDevice() {
    if (opening) return;
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!devices.length) return notify("No input devices found");
        const index = devices.findIndex(d => d.deviceId === device?.deviceId);
        device = devices[index+1] || null;
        if (!device && !input) notify("Default input",true);
        if (input) {
            stopInput();
            await toggleInput();
        }
    } catch (e) {
        notify("Cannot list audio devices");
    }
}
function analyse(dt) {
    const active = input?.analyser;
    if (active) active.getFloatFrequencyData(input.bins);
    // Peak dB per band, with a lower floor for quieter high frequencies.
    for (let b=0;b<3;b++) {
        let target = 0;
        if (active) {
            const step = input.context.sampleRate / active.fftSize;
            let peak = -120;
            for (let j=Math.round(edges[b]/step);j<edges[b+1]/step;j++)
                peak = Math.max(peak,input.bins[j]);
            target = clamp((peak + gainDB + 65 + 6*b)/48) ** 2;
        }
        const tau = target > levels[b] ? .025 : .19;
        levels[b] += (target - levels[b])*(1-Math.exp(-dt/tau));
    }
}

function control(key) {
    switch (key) {
        case "h":
            showInfo = !showInfo;
            help = false;
            if (showInfo) showCursor(); else hideCursor();
            break;
        case "?": case "/":
            help = !help;
            until = 0;
            showInfo = true;
            showCursor();
            break;
        case "escape":
            if (help) help = false;
            else { stopInput(); window.close(); }
            break;
        case "l":
            if (!clock.linkAvailable) return notify("Link unavailable in this build");
            if (snapshot.linkEnabled) clock.setStartStopSync(false);
            if (!clock.setLinkEnabled(!snapshot.linkEnabled)) notify("Link unavailable");
            break;
        case "s":
            if (!snapshot.linkEnabled) return notify("Enable Link first");
            clock.setStartStopSync(!snapshot.startStopSync);
            notify(snapshot.startStopSync ? "Continuous motion" : "Following Link Start/Stop",true);
            break;
        case "-": case "=": case "+":
            if (snapshot.linkEnabled) return notify("Adjust tempo in Live or disable Link");
            clock.setTempo(clamp(snapshot.bpm+(key==="-" ? -1 : 1),20,300));
            break;
        case "arrowleft": case "arrowright":
            offset = clamp(offset + (key==="arrowleft" ? -5 : 5),-500,500);
            notify("Display offset  " + signed(offset) + " ms",true);
            break;
        case "m": toggleInput(); break;
        case "d": nextDevice(); break;
        case "[": case "]":
            gainDB = clamp(gainDB + (key==="[" ? -3 : 3),-30,30);
            notify("Input sensitivity  " + signed(gainDB) + " dB",true);
            break;
        case "1": case "2": case "3":
            shape = Number(key)-1;
            notify(shapes[shape],true);
            break;
        case "c":
            palette = (palette+1)%palettes.length;
            notify(palettes[palette].name,true);
            break;
    }
}
canvas.addEventListener("keydown", e => {
    const key = e.key.toLowerCase();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.repeat && !["arrowleft","arrowright","[","]","-","+","="].includes(key)) return;
    control(key);
});

function draw(ms) {
    const dt = (ms-lastMs)/1000;
    lastMs = ms;
    snapshot = clock.capture(4,offset);
    paused = snapshot.linkEnabled && snapshot.startStopSync && !snapshot.playing;
    if (!paused) {
        // Only phase is shared across peers. Take it directly for every
        // accent and reserve the continuous beat count for slow motion.
        if (snapshot.linkEnabled || !offline) {
            beat = snapshot.beat;
            phase = snapshot.phase;
        } else {
            localBeat += dt*snapshot.bpm/60;
            beat = localBeat + offset*snapshot.bpm/60000;
            phase = wrap(beat,4);
        }
    }
    analyse(dt);
    const colors = palettes[palette];
    const hit = phase%1;
    // A brief anticipation rounds off the attack at the beat boundary.
    const pulse = Math.exp(-5.4*hit) + Math.exp(-32*(1-hit));
    const bar = Math.exp(-2.8*phase) + Math.exp(-22*(4-phase));
    silk.setUniform("size",canvas.width,canvas.height)
        .setUniform("time",beat*TAU/32)
        .setUniform("pulse",pulse)
        .setUniform("phase",phase)
        .setUniform("mode",shape)
        .setUniform("bar",bar)
        .setUniform("sound",...levels)
        .setUniform("cold",...colors.cold)
        .setUniform("ice",...colors.ice)
        .setUniform("warm",...colors.warm);
    ctx.fillRectWithShader(silk,0,0,canvas.width,canvas.height);
    buttons.length = 0;
    if (showInfo) drawInfo();
    requestAnimationFrame(draw);
}

const white = "#f3f5ff", muted = "#afb4cb", coral = "#ff9079", mint = "#77f4cf";
const signed = n => (n>0 ? "+" : "") + n;
function label(text,x,y,size,color=white,align="left",family="Helvetica Neue") {
    ctx.fillStyle = color;
    ctx.font = size+"px "+family;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillText(text,x,y);
}
function box(x,y,w,h,r,color,outline=false) {
    ctx.beginPath();
    ctx.roundRect(x,y,w,h,r);
    if (outline) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = color;
        ctx.stroke();
    } else {
        ctx.fillStyle = color;
        ctx.fill();
    }
}
// All on-screen shortcuts also respond to pointer clicks.
const buttons = [];
let uiScale = 1;
canvas.addEventListener("click", e => {
    if (e.button !== 0) return;
    if (!showInfo) return control("h");
    const x = e.clientX/uiScale, y = e.clientY/uiScale;
    for (const [left,top,w,h,key] of buttons) {
        if (x>=left && x<left+w && y>=top && y<top+h) return control(key);
    }
});
function shortcut(x,y,key,text) {
    buttons.push([x-6,y-16,38+text.length*8,32,key.toLowerCase()]);
    box(x,y-10,21,20,5,"#53566b",true);
    label(key,x+10.5,y,12,white,"center","Menlo");
    label(text,x+30,y,14,muted);
}
function logo(x,y) {
    ctx.save();
    ctx.translate(x,y);
    ctx.lineWidth = 1.15;
    for (let j=0;j<10;j++) {
        ctx.rotate(Math.PI/10);
        ctx.strokeStyle = j<5 ? "#a5baff" : "#ffac94";
        ctx.beginPath();
        ctx.ellipse(0,0,16,6.6,0,0,TAU);
        ctx.stroke();
    }
    ctx.restore();
    for (let i=0;i<8;i++) label("OVERTONE"[i],x+34+i*14,y,16,white,"center");
}

function drawInfo() {
    const s = uiScale = clamp(Math.min(canvas.width/810,canvas.height/510),.1,1.15);
    const w = canvas.width/s, h = canvas.height/s;
    const y = 37, bottom = h-35;
    ctx.save();
    ctx.scale(s,s);
    logo(43,y);
    const linked = snapshot.linkEnabled && snapshot.peers>0;
    const status = !snapshot.linkEnabled ? "Local" :
        !linked ? "Link · Waiting" : "Link · "+snapshot.peers+(snapshot.peers===1 ? " peer" : " peers");
    const color = linked ? mint : snapshot.linkEnabled ? coral : muted;
    label(status,w-220,y,14,color,"right");
    buttons.push([w-332,y-16,124,32,"l"]);
    box(w-202,y-8,1,16,0,"#53566b");
    label(snapshot.bpm.toFixed(1),w-132,y,17,white,"right","Menlo");
    label("BPM",w-125,y+1,11,muted);
    for (let i=0;i<4;i++) {
        const active = i===Math.floor(phase) && !paused;
        box(w-84+i*15,y-3,11,6,2,active ? coral : "#3e4056");
    }
    if (snapshot.startStopSync) label(paused ? "Stopped" : "Playing",w-29,y+26,13,muted,"right");
    const inputLabel = opening ? "Opening input…" : input ? "Audio on" : "Audio off";
    shortcut(29,bottom,"M",inputLabel);
    if (input && !opening) {
        for (let i=0;i<3;i++) {
            const bar = 3+levels[i]*18;
            box(128+i*6,bottom-bar/2,3,bar,1,mint);
        }
    }
    if (!opening && (input || device)) {
        const name = device?.label || "Default input";
        shortcut(166,bottom,"D",name.length>31 ? name.slice(0,30)+"…" : name);
    }
    shortcut(w-217,bottom,"H","Hide");
    shortcut(w-128,bottom,"?","Controls");
    if (help) drawHelp(w,h);
    if (lastMs<until) {
        const width = message.length*7.5+32;
        const y = help ? h/2+153 : bottom-34;
        box((w-width)/2,y-14,width,28,8,"rgba(9,10,23,0.94)");
        label(message,w/2,y,14,white,"center");
    }
    ctx.restore();
}
function drawHelp(w,h) {
    const rows = [
        ["L","Ableton Link",snapshot.linkEnabled ? "On" : "Off"],
        ["S","Follow Start/Stop",snapshot.startStopSync ? "On" : "Off"],
        ["-  +","Local tempo",snapshot.linkEnabled ? "Link" : snapshot.bpm.toFixed(1)+" BPM"],
        ["←  →","Display offset",signed(offset)+" ms"],
        ["M","Audio input",input ? "On" : "Off"],
        ["D","Next device", (device?.label || "Default").slice(0,16)],
        ["[  ]","Input sensitivity",signed(gainDB)+" dB"],
        ["1  2  3","Shape",shapes[shape]],
        ["C","Palette",palettes[palette].name],
        ["H","Hide overlay",""],
    ];
    ctx.save();
    ctx.translate(w/2-211,h/2-182);
    box(0,0,422,364,18,"rgba(9,10,23,0.96)");
    box(0,0,422,364,18,"#42445a",true);
    label("Controls",26,32,20);
    label("?   Close",396,32,14,muted,"right");
    buttons.push([w/2+110,h/2-166,90,32,"?"]);
    for (let i=0;i<rows.length;i++) {
        const [key,title,value] = rows[i], y = 77+28*i;
        const keys = key.split("  ");
        keys.forEach((symbol,j) => {
            const action = symbol==="←" ? "arrowleft" : symbol==="→" ? "arrowright" : symbol.toLowerCase();
            const x = 30+24*j;
            label(symbol,x,y,13,coral,"center","Menlo");
            buttons.push([w/2-211+x-12,h/2-182+y-13,keys.length===1 ? 380 : 24,26,action]);
        });
        label(title,103,y,15);
        label(value,396,y,14,muted,"right");
    }
    ctx.restore();
}

requestAnimationFrame(draw);
