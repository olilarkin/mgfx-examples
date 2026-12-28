// Plasma ball   ·   mgfx run javascript/plasma_ball.js --width 1200 --height 800
// Hold the glass to draw current, drag outside to orbit, scroll to zoom.
// Tab instruments, Space power, P pause, S single pulses, F close-up, M mute.
//
// Reduced model of an 8-inch neon-rich globe. See guides/plasma_ball.md
// for the experimental sources, assumptions and units.

window.title = "Plasma ball";
const {PI, sin, cos, sqrt, hypot, exp} = Math;
const clamp = (x, a=0, b=1) => Math.min(b, Math.max(a,x));
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit = v => {
    const k = 1/(hypot(v[0],v[1],v[2]) || 1);
    return [k*v[0], k*v[1], k*v[2]];
};
const blend = (a,b,t) => a.map((x,i) => x+(b[i]-x)*t);
let seed=36451;
const random = () => (seed=seed*16807%2147483647)/2147483647;
const knob = (name,value,min,max) => mgfx.param(name,{default:value,min,max});
const voltage = knob("peakToPeakKV",9.5,0,12);
const frequency = knob("frequencyKHz",25,5,32);
const zoom = knob("zoom",1,0.78,3.5);
const exposure = knob("exposure",1,0.25,2);
const volume = knob("volume",0.58,0,1);
mgfx.params.visible = false;
let powered=true, paused=false, strobe=false, panel=false, muted=false;
let time=0, pulseTime=0, contact=null, camera, drag, yaw=0, pitch=0.085;

// Dimensions in mm, electrical quantities in SI. Dielectric capacitance
// includes the return through the room. A touch adds a local return through
// a disk of glass in series with the body's capacitance to ground.
const inner=18, wall=98, outer=100, speed=12; // mm/us
const eps0=8.8541878128e-12;
const gasC=4*PI*eps0*1e-3*inner*wall/(wall-inner);
const glassC=eps0*5*PI*0.007**2/((outer-wall)*0.001);
const fingerC=1/(1/glassC+1/100e-12);
const maxChannels=36, knots=64, paths=3;
const riseSpeed=15.4; // mm/s in free gas, before projection onto the sphere
const channels=[];
const channelStride=20; // five vec4s per Channel
const channelData=new Float32Array(maxChannels*channelStride);
let held, coupling=0, circuit;

// Integrate (Cd+Cg) dVg/dt = Cd dVs/dt - G(t) Vg. Time zero is
// ignition. Over one half-cycle Vs = -Vp cos(phase + omega*t).
// Propagate its cosine and sine components separately, then choose
// phase so Vg falls from +threshold to -threshold in that interval.
// This periodic solution avoids aliasing the carrier at display rates.
const bins=192, threshold=1900; // V across the gas, empirical onset
const cosine=Float64Array.from({length:bins+1},(_,i)=>-cos(PI*i/bins));
const sine=Float64Array.from({length:bins+1},(_,i)=>sin(PI*i/bins));
const loss=new Float64Array(bins), gain=new Float64Array(bins);
const gapVoltage=new Float64Array(bins+1);
const flight=(wall-inner)/speed;
function envelope(us) {
    return (1-exp(-us/1.4))*exp(-Math.max(0,us-flight)/3.1);
}
function drive(totalG,cd,V,half) {
    const C=cd+gasC, step=half/bins;
    const result={half,watts:0,current:0,field:0};
    let peak=V; // peak open-circuit gap voltage, after capacitive division
    if (totalG>0 && V>threshold) {
        let a=1,b=0,c=0;
        for (let j=0;j<bins;j++) {
            const k=totalG*envelope((j+0.5)*step)*step*1e-6/C;
            loss[j]=exp(-k);
            // Exact for a linear drive ramp with G held at its midpoint.
            gain[j]=k<1e-8 ? 1-k/2 : (1-loss[j])/k;
            a*=loss[j];
            b=b*loss[j]+(cosine[j+1]-cosine[j])*gain[j];
            c=c*loss[j]+(sine[j+1]-sine[j])*gain[j];
        }
        const onset=threshold*(1+a)/(V*hypot(b,c));
        if (onset<=1) {
            const phase=Math.atan2(c,b)+Math.acos(-onset);
            const x=V*cos(phase), y=V*sin(phase);
            gapVoltage[0]=peak=threshold;
            for (let j=0;j<bins;j++) {
                const delta=x*(cosine[j+1]-cosine[j])+y*(sine[j+1]-sine[j]);
                const v=gapVoltage[j]*loss[j]+delta*gain[j];
                gapVoltage[j+1]=v;
                const mid=(v+gapVoltage[j])*0.5;
                const current=totalG*envelope((j+0.5)*step)*mid;
                result.current=Math.max(result.current,Math.abs(current));
                result.watts+=mid*current/bins;
                peak=Math.max(peak,Math.abs(v));
            }
        }
    }
    if (result.watts===0) {
        for (let j=0;j<=bins;j++) gapVoltage[j]=-V*cosine[j];
    }
    result.field=peak/(0.001*inner*(1-inner/wall));
    result.conductance=result.watts>0 ? totalG : 0;
    return result;
}
function samplePulse(us) {
    const pos=clamp(us/circuit.half)*bins, j=Math.min(bins-1,Math.floor(pos));
    const v=gapVoltage[j]+(gapVoltage[j+1]-gapVoltage[j])*(pos-j);
    return {v,current:v*circuit.conductance*envelope(us)};
}

// A channel represents many pulses retracing an ionised path. The envelope
// evolves in seconds, independently of the microsecond pulse calculation.
function direction(y,az) {
    const r=sqrt(1-y*y);
    return [r*sin(az),y,r*cos(az)];
}
function smooth(x) {
    x=clamp(x);
    return x*x*(3-2*x);
}
function newFork(fine,initial,previous) {
    const side=random()<0.5 ? -1 : 1;
    // When a lower branch dies, its replacement tends to strike above
    // the surviving tip, on the rising side of the hot gas.
    const above=previous ? previous.up<0 : !fine;
    const angle=(above ? 0.47:-0.62)+(random()-0.5)*1.85;
    const spread=(fine ? 0.18:0.28)+random()*(fine ? 0.21:0.29);
    const life=(fine ? 1.1:1.65)+random()*(fine ? 1.35:1.95);
    return {
        age:initial ? life*random()*0.92 : -0.09-random()*(fine ? 0.61:0.31),
        life, fork:(fine ? 0.42:0.11)+random()*(fine ? 0.29:0.38),
        side:side*spread*cos(angle), up:spread*sin(angle),
        strength:(fine ? 0.22:0.62)+random()*(fine ? 0.30:0.76)
    };
}
// A fork starts on the existing stem. As its wall patch separates, the
// split advances toward the electrode. Cool lower patches lose current
// earlier. Reserve a dark interval before reusing a path for a new fork.
function stepFork(c,fine,dt,f) {
    const name=fine ? "twig":"fork";
    let b=c[name];
    const rate=clamp(f/25,0.25,1.25);
    b.age+=dt*(b.age<0 ? rate*(0.24+0.76*c.heat) : 1+0.42*Math.max(0,-b.up));
    if (b.age>=b.life) b=c[name]=newFork(fine,false,b);
    const open=smooth(b.age/(0.62+0.17*b.life));
    const split=b.fork+(1-open)*(0.78-b.fork);
    const up=(b.up+0.12*c.heat*clamp(b.age/b.life))*open;
    const on=smooth(b.age/0.31)*smooth((b.life-b.age)/0.45);
    const share=b.strength*on*(1-c.pull)*clamp(c.heat*1.45)*Math.min(1,rate*1.28);
    return [split,b.side*open,up,share];
}
function ignite(c,initial) {
    // Pick an unoccupied patch, favouring fresh paths below the equator.
    let best=-Infinity;
    const low=!initial && random()<0.55;
    for (let j=0;j<16;j++) {
        const d=direction(random()*(low ? 0.87:1.80)-0.89,random()*2*PI);
        let score=1;
        for (const other of channels) {
            if (other!==c && other.darkTime===0) score=Math.min(score,1-dot(other.d,d));
        }
        score+=random()*0.085;
        if (score>best) { c.d=d; best=score; }
    }
    c.root=c.d;
    c.seed=1+random()*900;
    c.lifetime=4.2+random()*5.4;
    c.age=initial ? 0.5+(c.lifetime-0.84)*random() : -0.045-0.19*random();
    c.level=initial ? 1 : 0;
    c.brightness=0.52+1.02*random();
    c.fork=newFork(false,initial);
    c.twig=newFork(true,initial);
    c.heat=initial ? c.brightness : 0;
    c.rise=initial ? riseSpeed*sqrt(c.heat) : 0;
    c.darkTime=0;
    c.pull=0;
}
function advect(c,dt) {
    const d=c.d, v=[0,c.rise/wall,0];
    // Nearby surface charge pushes wall attachments apart. Normalisation
    // projects both the gas velocity and this repulsion onto the sphere.
    for (const other of channels) {
        if (other===c || other.level<0.01) continue;
        const s=dot(d,other.d);
        if (s<0.87) continue;
        const force=1.35*(s-0.87)*other.level;
        for (let k=0;k<3;k++) v[k]-=force*other.d[k];
    }
    c.d=unit(d.map((x,k)=>x+dt*v[k]));
    // The denser plasma near the bead lags behind the moving outer tip.
    c.root=unit(blend(c.root,c.d,1-exp(-dt*1.15)));
    c.age+=dt*(0.77+0.23*c.heat);
    if (c.d[1]>0.976) c.age=Math.max(c.age,c.lifetime-0.49);
    if (c.age>=c.lifetime) ignite(c,false);
}
function evolve(dt,initial=false) {
    const f=frequency.value, V=powered ? voltage.value : 0;
    // Empirical population and width trends. Below ignition there is
    // only displacement current. A shunt competes for the finite drive.
    coupling+=((contact ? 1:0)-coupling)*(1-exp(-dt*22));
    const cd=14e-12+coupling*fingerC;
    const gapPeak=500*V*cd/(cd+gasC);
    const activity=clamp((gapPeak-threshold)/550);
    const capacity=Math.max(0,(V-4.35)*4.25)*Math.min(1,sqrt(f/17))*(1-0.013*Math.max(f-20,0));
    const count=Math.min(maxChannels,Math.ceil(capacity));
    // A change of drive during pulse inspection must not require seconds
    // of simulated time to establish a visible population.
    const settle=initial || ((paused || strobe) && circuit && (circuit.frequency!==f || circuit.voltage!==V));
    while (channels.length<count) {
        const c={};
        ignite(c,settle);
        channels.push(c);
    }
    const active=activity>0 ? Math.max(1,capacity/(1+2.7*coupling)) : 0;
    // Short interruptions can retrace a warm channel. Longer interruptions
    // leave no such path, so do not simply brighten the old pattern.
    for (let i=0;i<channels.length;i++) {
        const c=channels[i];
        if (i<active || (contact && held===c && i<count)) {
            if (c.darkTime>0.74 || (settle && c.age<0)) ignite(c,settle);
            c.darkTime=0;
        } else c.darkTime+=dt;
    }
    if (contact && count && (!held || channels.indexOf(held)>=count)) {
        held=null;
        for (const c of channels.slice(0,count)) {
            if (!held || dot(c.d,contact)>dot(held.d,contact)) held=c;
        }
    }
    if (!contact || !count) held=null;
    let total=0, visible=0;
    for (let i=0;i<channels.length;i++) {
        const c=channels[i], lock=c===held;
        if (lock) {
            c.darkTime=0;
            c.d=unit(blend(c.d,contact,1-exp(-dt*45)));
            c.root=unit(blend(c.root,c.d,1-exp(-dt*32)));
            c.age=clamp(c.age,0.32,c.lifetime*0.72);
        } else if (i<active) {
            advect(c,dt);
        }
        // During extinction the outer patch goes dark first. The last
        // residual emission at the root vanishes before a new seed is used.
        const left=c.lifetime-c.age;
        const target=lock ? 1 : clamp(active-i);
        c.level+=((i<count ? target:0)-c.level)*(settle ? 1:1-exp(-dt*14));
        c.envelope=lock ? 1 : smooth(c.age/0.16)*smooth(left/0.51);
        c.reach=lock ? 1 : smooth(c.age/0.098)*smooth(left/0.24);
        c.pull+=((lock ? 1:0)-c.pull)*(1-exp(-dt*24));
        c.weight=c.level*c.envelope*c.brightness*(1+11*c.pull);
        total+=c.weight;
        if (c.level*c.envelope>0.1 && activity>0) visible++;
    }
    const g=activity*0.078e-6*sqrt(25/f);
    circuit=drive(total*g,cd,gapPeak,500/f);
    circuit.contactWatts=held && total>0 ? circuit.watts*held.weight/total : 0;
    circuit.visible=circuit.watts>0 ? visible:0;
    circuit.frequency=frequency.value;
    circuit.voltage=V;
    const wattsPerWeight=total>0 ? circuit.watts/total : 0;
    for (let i=0;i<channels.length;i++) {
        const c=channels[i], power=c.weight*wattsPerWeight;
        const emission=power/0.177;
        // First-order heat loss to the surrounding gas. Normalise local
        // power to 0.30 W per hot filament at the default drive.
        const heating=clamp(power/0.30,0,2.15);
        c.heat+=(heating-c.heat)*(1-exp(-dt/0.57));
        // Balance buoyancy against quadratic drag and allow for inertia.
        c.rise+=(riseSpeed*sqrt(c.heat)-c.rise)*(1-exp(-dt/0.29));
        const flutter=1+0.077*sin(time*8.2+c.seed)+0.043*cos(time*14.1+c.seed*8);
        channelData.set([...c.d,emission*flutter, c.seed,c.rise,c.reach,c.pull,
            ...c.root,c.heat, ...stepFork(c,false,dt,f), ...stepFork(c,true,dt,f)],i*channelStride);
    }
    if (strobe) pulseTime=dt>0 ? (pulseTime+dt*1e6)%circuit.half : Math.min(pulseTime,circuit.half);
}

let last, magnification=zoom.value;
function advance(ms) {
    const dt=last===undefined ? 0 : clamp((ms-last)*0.001,0,0.1);
    last=ms;
    magnification+=(zoom.value-magnification)*(1-exp(-dt*11));
    if (paused) {
        if (circuit.frequency!==frequency.value || circuit.voltage!==(powered ? voltage.value:0)) evolve(0);
        return 0;
    }
    // Phase-resolved mode advances five microseconds per second.
    const elapsed=dt*(strobe ? 5e-6:1);
    time+=elapsed;
    evolve(elapsed);
    return elapsed;
}

// Synthesize the power supply and discharge at audio rate. Keep the noise
// generator independent of the simulation's seeded channel positions.
const soundSource=`
class PlasmaSound extends AudioWorkletProcessor {
    constructor() {
        super();
        this.controls={level:0,load:0,touch:0,slide:0,pan:0,rate:25};
        this.level=this.load=this.touch=this.slide=this.pan=0;
        this.phase=this.flutter=this.low=this.high=this.tail=0;
        this.snap=this.burst=this.cluster=0;
        this.ring=this.lastRing=0;
        this.room=new Float32Array(1024);
        this.write=0;
        this.port.onmessage=({data})=>{
            this.controls=data;
            if (data.strike) {
                this.snap=0.72;
                this.burst=0.56;
                this.cluster=1;
                this.pan=data.pan;
            }
        };
    }
    process(inputs,outputs) {
        const left=outputs[0][0], right=outputs[0][1], c=this.controls;
        const {sin,random,tanh}=Math;
        let {level,load,touch,slide,pan,phase,flutter,low,high,tail,snap,burst,cluster,write,ring,lastRing}=this;
        const room=this.room;
        const step=2*Math.PI*50/sampleRate;
        const bandwidth=1-Math.exp(-2*Math.PI*(3800+145*c.rate)/sampleRate);
        for (let i=0;i<left.length;i++) {
            level+=0.004*(c.level-level);
            load+=0.001*(c.load-load);
            touch+=0.002*(c.touch-touch);
            slide+=0.00053*(c.slide-slide);
            pan+=0.002*(c.pan-pan);

            // Transformer vibration and rectifier ripple, centred on the base.
            const noise=2*random()-1;
            flutter+=0.00036*(noise-flutter);
            phase+=step*(1+0.037*flutter);
            if (phase>=2*Math.PI) phase-=2*Math.PI;
            const ripple=sin(2*phase);
            const buzz=1/(1+48*(1-ripple))-1/Math.sqrt(97);
            const hum=0.013*sin(phase)+0.033*ripple+0.016*sin(4*phase+0.6)
                     +0.009*sin(6*phase+0.9)+0.005*sin(10*phase)+buzz*(0.027+0.026*touch);
            const base=hum*(0.56+0.44*load+0.40*touch)*(1+2.7*flutter);

            // Brief pressure pulses excite bursts of filtered noise. A
            // discharge raises the chance of more strikes a few ms later.
            const rate=1.4+13*touch+37*slide+cluster*165;
            if (random()*sampleRate<rate) {
                const amp=(0.12+0.28*touch+0.17*slide)*(0.19+random()**2);
                snap+=(random()<0.5 ? -1:1)*amp;
                burst+=amp*0.8;
                if (cluster<0.04) cluster=0.22+0.58*random();
            }
            low+=bandwidth*(noise-low);
            high+=0.14*(low-high);
            tail+=0.093*(snap-tail);
            const corona=(0.006+0.035*touch+0.024*slide)*(1+0.46*ripple+1.2*buzz+4*flutter);
            const pulse=snap-tail+(low-high)*burst;
            // A lightly excited, damped glass resonance around 1.9 kHz at 48 kHz.
            const vibration=1.922*ring-0.984*lastRing+0.012*pulse;
            lastRing=ring;
            ring=vibration;
            const arc=load*((low-high)*corona+pulse+ring);
            snap*=0.72;
            burst*=0.991;
            cluster*=0.9986;

            // Short, unequal reflections preserve the location of the dry snap.
            const a=room[(write-241)&1023], b=room[(write-413)&1023];
            room[write]=arc+0.18*a-0.22*b;
            write=(write+1)&1023;
            left[i]=level*tanh(base+arc*(1-pan)+0.24*b-0.13*a);
            right[i]=level*tanh(base+arc*(1+pan)+0.24*a-0.13*b);
        }
        this.level=level; this.load=load; this.touch=touch; this.slide=slide;
        this.pan=pan; this.phase=phase; this.flutter=flutter;
        this.low=low; this.high=high; this.tail=tail;
        this.ring=ring; this.lastRing=lastRing;
        this.snap=snap; this.burst=burst; this.cluster=cluster; this.write=write;
        return true;
    }
}
registerProcessor("plasma-sound",PlasmaSound);
`;

let audio, sound, previousContact, strike=false;
async function startAudio() {
    if (typeof AudioContext==="undefined" || typeof AudioWorkletNode==="undefined") return;
    const url=URL.createObjectURL(new Blob([soundSource],{type:"application/javascript"}));
    try {
        audio=new AudioContext();
        await audio.audioWorklet.addModule(url);
        sound=new AudioWorkletNode(audio,"plasma-sound",{numberOfInputs:0,outputChannelCount:[2]});
        sound.connect(audio.destination);
        await audio.resume();
    } catch (err) {
        console.warn("Plasma audio unavailable",String(err));
    } finally {
        URL.revokeObjectURL(url);
    }
}
function enableAudio() {
    if (!audio) startAudio();
    else if (audio.state==="suspended") audio.resume().catch(()=>{});
}
function updateSound(dt) {
    if (!sound || audio.currentTime<=0) return;
    const level=muted || paused || !powered ? 0 : volume.value*clamp(voltage.value/9.5);
    const load=clamp(sqrt(circuit.watts/6),0,1.3);
    const touch=clamp(sqrt(circuit.contactWatts/3.6));
    // Convert travel on the unit sphere to a surface speed in mm/s.
    const speed=contact && previousContact && dt>0 ?
        outer*sqrt(Math.max(0,2-2*dot(contact,previousContact)))/dt : 0;
    const slide=clamp(speed/320)*touch;
    const pan=contact ? 0.56*dot(camera.right,contact) : 0;
    sound.port.postMessage({level,load,touch,slide,pan,rate:frequency.value,
        strike:strike && level>0 && load>0});
    previousContact=contact;
    strike=false;
}

// GPU coordinates are in mm about the centre of the globe. The off-axis
// camera keeps the silhouette circular even with the plinth in frame.
const common=/* wgsl */`
struct Frame {
    film: vec4f,       // render width, height, lens length, optical centre y
    right: vec4f,      // w = camera distance
    up: vec4f,         // w = dt
    back: vec4f,       // w = seconds
    drive: vec4f,      // discharge power, kHz, peak E at electrode, channel count
    pulse: vec4f,      // age since ignition in us (-1 for long exposure), half-period, exposure, on
    display: vec4f,
}
struct Channel {
    end: vec4f,        // wall normal, mean emission
    shape: vec4f,      // seed, rise speed in mm/s, luminous extent, contact
    root: vec4f,       // lagging direction at the electrode, relative heat
    fork: vec4f,       // split radius fraction, lateral and upward slope, current ratio
    twig: vec4f,
}
struct Node {
    p: vec4f,          // world position and seed
    screen: vec4f,     // projected position, depth and front arrival time
    rim: vec4f,        // same-side image of sources close to the rear glass
    echo: vec4f,       // inverted image in the far wall
}
@group(0) @binding(0) var<uniform> u:Frame;
@group(0) @binding(1) var<storage,read> wires:array<Channel>;
const A=${inner}.0;
const B=${wall}.0;
const R=${outer}.0;
const N=${knots}u;
const PATHS=${paths}u;

const IOR=1.51;
const CORE=vec3f(0,-8.0,0);
const PI=3.14159265;
fn sq(x:f32) -> f32 { return x*x; }
fn sat(x:f32) -> f32 { return clamp(x,0.0,1.0); }
fn gauss(x:f32) -> f32 { return exp(-x*x); }
// Divide current only beyond each moving split so the shared stem
// carries the whole discharge. The visible envelope retreats from the wall.
fn distribution(c:Channel,t:f32) -> vec3f {
    let x=c.fork.w*smoothstep(c.fork.x,c.fork.x+0.062,t);
    let y=c.twig.w*smoothstep(c.twig.x,c.twig.x+0.057,t);
    let reach=smoothstep(t-0.09,t+0.02,c.shape.z*1.12-0.10);
    return vec3f(1,x,y)*(c.end.w*reach/(1.0+x+y));
}
fn centre() -> vec2f { return vec2f(0.5*u.film.x,u.film.w); }
fn focus() -> f32 { return u.film.z/u.right.w; }
fn hash(p:vec2f) -> f32 {
    var v=fract(p.xyx*vec3f(0.1031,0.1030,0.0973));
    v+=dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
}
fn noise(p:vec2f) -> f32 {
    let i=floor(p);
    let t=fract(p);
    let w=t*t*(3.0-2.0*t);
    return mix(mix(hash(i),hash(i+vec2f(1,0)),w.x),
               mix(hash(i+vec2f(0,1)),hash(i+1.0),w.x),w.y);
}
@vertex fn quad(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
    return vec4f(f32((i<<1u)&2u)*2.0-1.0,f32(i&2u)*2.0-1.0,0,1);
}
// By Snell's law, n r sin(theta) is conserved at every concentric
// interface. This is the net deflection across the near half of the shell.
fn bend(b:f32) -> f32 {
    return asin(min(1.0,b/B))-asin(b/R)+asin(b/(IOR*R))-asin(b/(IOR*B));
}
fn pulse(t:f32) -> f32 {
    if (u.pulse.x<0.0) { return 1.0; }
    let age=u.pulse.x-t;
    return smoothstep(-0.18,0.18,age)*(0.9+2.3*gauss(age/0.6))*exp(-max(0.0,age-2.3)*0.41);
}
`;

const motion=common+/* wgsl */`
@group(0) @binding(2) var<storage,read_write> nodes:array<Node>;
@group(0) @binding(3) var<storage,read_write> tips:array<vec4f>;
var<workgroup> path:array<vec3f,N>;
var<workgroup> arrival:array<f32,N>;

// Invert the refracted camera ray in its meridian plane to project the
// narrow emission volume. Its impact parameter never exceeds the gas radius.
fn project(p:vec3f) -> vec3f {
    let xy=vec2f(dot(p,u.right.xyz),-dot(p,u.up.xyz));
    let r=length(xy);
    let z=dot(p,u.back.xyz);
    var lo=0.0;
    var hi=B;
    for (var i=0;i<15;i++) {
        let b=(lo+hi)*0.5;
        let angle=asin(b/u.right.w)+bend(b);
        if (b<r*cos(angle)+z*sin(angle)) { lo=b; } else { hi=b; }
    }
    let b=(lo+hi)*0.5;
    let scale=b*u.film.z/sqrt(sq(u.right.w)-b*b);
    return vec3f(centre()+xy*(scale/max(r,0.0001)),z);
}

// One reflected image in the concave far wall. Reflection rotates
// the ray through pi + 2 asin(b/B). Solve for the inverted image.
fn reflected(p:vec3f) -> vec3f {
    let xy=vec2f(dot(p,u.right.xyz),-dot(p,u.up.xyz));
    let r=length(xy);
    let z=dot(p,u.back.xyz);
    var lo=0.0;
    var hi=B;
    for (var i=0;i<14;i++) {
        let b=(lo+hi)*0.5;
        let angle=asin(b/u.right.w)+bend(b)+2.0*asin(b/B);
        if (b<r*cos(angle)-z*sin(angle)) { lo=b; } else { hi=b; }
    }
    let b=(lo+hi)*0.5;
    let scale=b*u.film.z/sqrt(sq(u.right.w)-b*b);
    return vec3f(centre()-xy*(scale/max(r,0.0001)),-sqrt(B*B-b*b));
}

// A second, upright solution exists near the rim. The far-wall
// reflection turns by 2 beta, where beta = asin(b/B). Solve for
// the ray that meets the emitter after crossing its closest point.
fn upright(p:vec3f,us:f32) -> vec4f {
    let rho=min(B,length(p));
    let xy=vec2f(dot(p,u.right.xyz),-dot(p,u.up.xyz));
    let dist=length(xy);
    let theta=atan2(dist,-dot(p,u.back.xyz));
    let limit=asin(rho/u.right.w)+bend(rho)+2.0*asin(rho/B)-0.5*PI;
    if (theta>limit) { return vec4f(0,0,0,-1); }
    var lo=0.0;
    var hi=rho;
    for (var i=0;i<14;i++) {
        let b=(lo+hi)*0.5;
        let angle=asin(b/u.right.w)+bend(b)+2.0*asin(b/B)+asin(b/rho);
        if (angle<PI+theta) { lo=b; } else { hi=b; }
    }
    let b=0.5*(lo+hi);
    let scale=b*u.film.z/sqrt(sq(u.right.w)-b*b);
    return vec4f(centre()+xy*(scale/max(dist,0.0001)),-sqrt(B*B-b*b),us);
}

// Transverse disturbances in the rising gas. A shared root and path
// split continuously, then the daughter terminates at its own wall patch.
fn eddies(t:f32, seed:f32, time:f32) -> vec2f {
    let p=vec2f(t*3.22+seed*0.1,time*0.51+seed);
    let a=vec2f(noise(p),noise(p+17.92));
    let q=vec2f(t*7.81-time*0.31,seed*1.2+time*0.58);
    let b=vec2f(noise(q),noise(q+12.37));
    let s=vec2f(t*17.1+time*0.55,seed*0.27+time*1.01);
    let c=vec2f(noise(s),noise(s+27.6));
    return (a-0.5)*0.42+(b-0.5)*0.089+(c-0.5)*0.021;
}
@compute @workgroup_size(${knots})
fn carry(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) j:u32) {
    let c=wires[g.x];
    let seed=c.shape.x;
    let t=f32(j)/f32(N-1u);
    let r=mix(A,B,t);
    let origin=CORE*(1.0-t);
    let d=normalize(mix(c.root.xyz,c.end.xyz,t));
    let side=normalize(cross(vec3f(0,1,0),d+vec3f(0.0001,0,0)));
    let up=cross(d,side);
    let time=u.back.w;
    let dt=u.up.w;
    let w=(0.58+0.54*fract(0.279*seed))*(1.0-0.53*c.shape.w);
    let root=0.39*vec2f(sin(seed*7.4),cos(seed*0.74))*sq(1.0-t);
    let boundary=1.0-smoothstep(0.41,1.0,t);
    let eddy=eddies(t,seed,time);
    let turbulence=0.52+0.48*sqrt(c.root.w);
    let ripple=w*(root+eddy*boundary*turbulence);
    let field=normalize(d+ripple.x*side+ripple.y*up);
    let base=g.x*PATHS*N+j;
    let old=nodes[base].p;
    var trunk=field;
    if (old.w==seed) {
        // Follow the hot column between discharges. Flow slows at both
        // boundaries, bowing the middle of the channel above its chord.
        let free=4.0*t*(1.0-t);
        let rate=mix(2.7+13.0*sq(1.0-free),56.0,c.shape.w);
        let decay=exp(-dt*rate);
        let lift=vec3f(0,c.shape.y*free*(1.0-c.shape.w),0);
        let previous=normalize(old.xyz-origin);
        let tangent=lift-previous*dot(lift,previous);
        trunk=normalize(mix(field,previous,decay)+tangent*((1.0-decay)/(r*rate)));
        if (dt==0.0) { trunk=(old.xyz-origin)/r; }
    }
    let limit=max(-0.911,-sqrt(1.0-sq(11.9/r)));
    // Construct all daughters from the same advected stem. No discontinuity
    // at a moving fork, even when a dormant branch is replaced.
    for (var branch=0u;branch<PATHS;branch++) {
        let fork=select(c.fork,c.twig,branch==2u);
        let uFork=select(0.0,sat((t-fork.x)/(1.0-fork.x)),branch!=0u);
        let s=uFork*(1.0+uFork*(1.0-uFork));
        var dir=trunk;
        if (uFork>0.0) {
            let curl=eddies(t,seed+43.18*f32(branch),time)-eddy;
            let separation=smoothstep(0.0,0.17,length(fork.yz));
            let off=fork.yz*s+w*boundary*smoothstep(0.0,0.68,uFork)*separation*curl;
            dir=normalize(trunk+off.x*side+off.y*up);
        }
        if (dir.y<limit) {
            let xz=normalize(dir.xz+vec2f(0.00001,0))*sqrt(1.0-limit*limit);
            dir=vec3f(xz.x,limit,xz.y);
        }
        // Reproject a paused stem without feeding round-off back into
        // its world coordinates while the camera or pulse age changes.
        let p=select(origin+dir*r,old.xyz,branch==0u && dt==0.0 && old.w==seed);
        path[j]=p;
        workgroupBarrier();
        // Parallel prefix sum of flight times along each curved channel.
        arrival[j]=distance(p,path[max(1u,j)-1u])/${speed}.0;
        workgroupBarrier();
        for (var step=1u;step<N;step*=2u) {
            let prev=arrival[max(j,step)-step];
            workgroupBarrier();
            if (j>=step) { arrival[j]+=prev; }
            workgroupBarrier();
        }
        let us=arrival[j];
        nodes[base+branch*N]=Node(vec4f(p,seed),vec4f(project(p),us),upright(p,us),vec4f(reflected(p),us));
        if (j==N-1u) {
            // Carry each live attachment's position and power into the
            // lighting pass, including its own pulse travel time.
            tips[g.x*PATHS+branch]=vec4f(p,distribution(c,1.0)[branch]*pulse(us));
        }
    }
}
`;

const scene=common+/* wgsl */`
@group(0) @binding(2) var<storage,read> nodes:array<Node>;
const FLOOR=-134.0;
const blue=vec3f(0.46,0.62,1.0);
const pink=vec3f(1.0,0.062,0.33);
const violet=vec3f(0.23,0.115,1.0);
fn lit() -> f32 {
    let k=sqrt(u.drive.x/5.9);
    if (u.pulse.x<0.0) { return k; }
    return k*(pulse(0.0)+pulse(4.1)+pulse(7.0))*0.48;
}
fn band(x:f32,w:f32,s:f32) -> f32 {
    return 1.0-smoothstep(w-s,w+s,abs(x));
}
// Poly Haven's Machine Shop 01. The JPEG holds (radiance / 256)^(1/5)
// to preserve window highlights. Sample broader lobes for rough surfaces.
@group(0) @binding(3) var environment:texture_2d<f32>;
@group(0) @binding(4) var finish:texture_2d<f32>;
@group(0) @binding(5) var backdrop:texture_2d<f32>;
@group(0) @binding(6) var wood:texture_2d<f32>;
@group(0) @binding(7) var repeatSampler:sampler;
@group(0) @binding(8) var<storage,read> tips:array<vec4f>;
fn uv(d:vec3f) -> vec2f {
    return vec2f(0.827+atan2(d.x,-d.z)/(2.0*PI), 0.5-asin(clamp(d.y,-1.0,1.0))/PI);
}
fn light(tex:texture_2d<f32>,d:vec3f) -> vec3f {
    let x=textureSampleLevel(tex,repeatSampler,uv(d),0).rgb;
    let rgb=256.0*x*x*x*x*x;
    let luminance=dot(rgb,vec3f(0.213,0.715,0.072));
    return mix(rgb,vec3f(luminance),0.47)*vec3f(0.68,0.79,1.0);
}
fn softSpecular(d:vec3f) -> vec3f {
    return light(finish,d)*0.115;
}
fn studioLight(d:vec3f) -> vec3f {
    // Two exposed banks of windows. Flag the others down to keep the
    // central line of sight clear on the reflective glass.
    let key=gauss((d.x+0.895)/0.27);
    let fill=gauss((d.x-0.895)/0.22);
    let weight=0.006+(0.71*key+0.135*fill)*gauss((d.z+0.49)/0.24);
    return light(environment,d)*weight;
}
fn room(d:vec3f) -> vec3f {
    let background=mix(light(finish,d),light(backdrop,d),0.36);
    let desat=dot(background,vec3f(0.33));
    let far=mix(background,vec3f(desat),0.32);
    return vec3f(0.00022,0.00021,0.00035)+far*0.037/(1.0+desat*0.90);
}
// Approximate the extended emission by the brightest parts near the
// wall. The wide specular lobe of the wood spreads the moving reflection.
fn spill(p:vec3f,refl:vec3f,rough:f32) -> vec3f {
    var power=vec2f(0);
    for (var i=0u;i<u32(u.drive.w)*PATHS;i++) {
        let tip=tips[i];
        if (tip.w<0.0004) { continue; }
        let v=tip.xyz-p;
        let litSide=sat(dot(normalize(v),refl));
        let distance2=dot(v,v);
        let energy=tip.w*7600.0/(distance2+1400.0);
        power+=energy*vec2f(pow(litSide,rough),1.0);
    }
    return pink*(power.x*0.022+power.y*0.00027)
           +violet*lit()*(0.032*pow(sat(dot(normalize(CORE-p),refl)),rough*0.34)+0.0015);
}
// The insulated lead falls from the rear of the base and rests on the
// desktop. Find the closest approach to its axis in the camera plane.
fn lead(t:f32) -> vec3f {
    let height=2.1+6.8*gauss(t/0.092)+1.6*gauss((t-0.65)/0.133);
    let z=-44.0-76.0*t-17.0*sin(10.1*t);
    return vec3f(35.0+215.0*t,FLOOR+height,z);
}
fn cable(p:vec3f,d:vec3f,desk:vec3f) -> vec3f {
    if (p.x<0.0 || p.x>290.0 || p.z>7.0 || p.z< -178.0) { return desk; }
    var a=lead(0.0);
    var minimum=1e5;
    var shade=1e5;
    var normal=vec3f(0);
    for (var i=1;i<=22;i++) {
        let b=lead(f32(i)/22.0);
        let v=p-a;
        let axis=b-a;
        let across=axis-d*dot(axis,d);
        let t=sat(dot(v,across)/dot(across,across));
        let w=v-axis*t;
        let diff=w-d*dot(w,d);
        let dist=dot(diff,diff);
        let floorV=v.xz-axis.xz*sat(dot(v.xz,axis.xz)/dot(axis.xz,axis.xz));
        shade=min(shade,dot(floorV,floorV));
        if (dist<minimum) {
            minimum=dist;
            let tangent=normalize(axis);
            let side=normalize(d-tangent*dot(tangent,d));
            normal=normalize(diff-side*sqrt(max(0.0,4.41-dist)));
        }
        a=b;
    }
    let surface=desk*(1.0-0.81*exp(-shade/33.0));
    let r=reflect(d,normal);
    let sky=softSpecular(r);
    let rubber=vec3f(0.00019)+blue*0.014*gauss((normal.y-0.85)/0.13)
               +0.053*sky/(1.0+sky);
    return mix(surface,rubber,band(sqrt(minimum),2.1,1.25/focus()));
}
fn bench(o:vec3f,d:vec3f) -> vec3f {
    let far=room(d);
    if (d.y>=-0.0001) { return far; }
    let p=o+d*((FLOOR-o.y)/d.y);
    let r=length(p.xz);
    if (r>520.0) { return far; }
    let q=vec2f(p.z+p.x*0.27,p.x-p.z*0.27)/481.0+0.56;
    let stain=textureSampleLevel(wood,repeatSampler,q,0).rgb;
    let pores=textureSampleLevel(wood,repeatSampler,q+0.00085,0).r-stain.r;
    let grain=clamp(stain.g*5.2+3.6*pores,0.35,2.2);
    let base=stain*stain*vec3f(0.048,0.058,0.124);
    let edge=gauss((p.x+253.0)/81.0)*gauss((p.z-42.0)/205.0);
    let refl=reflect(d,normalize(vec3f(pores*0.33,1,pores)));
    let gloss=light(backdrop,refl);
    let fill=gloss/(1.0+gloss)*0.005+blue*0.059*edge;
    // The reflection of the pedestal occludes the globe in front of it.
    let foot=length(p.xz+normalize(d.xz)*min(42.0,18.0/max(-d.y,0.09)));
    let visible=smoothstep(36.0,92.0,foot);
    let sh=smoothstep(60.0,108.0,r);
    let wash=spill(p,refl,22.0)*(0.18+1.16*visible);
    let caustic=gauss((p.x+61.0)/5.1)*gauss((p.z-66.0)/39.0);
    let reflection=fill*visible+wash+blue*0.027*caustic;
    let c=cable(p,d,(base+reflection*grain)*(0.017+0.983*sh));
    return mix(c,far,smoothstep(216.0,229.0,max(abs(0.94*p.x-0.36*p.z),abs(0.94*p.z+0.36*p.x))));
}
fn cylinder(o:vec3f,d:vec3f,r:f32) -> vec2f {
    let s=max(1e-8,dot(d.xz,d.xz));
    let b=dot(o.xz,d.xz)/s;
    let disc=b*b-(dot(o.xz,o.xz)-r*r)/s;
    if (disc<0.0) { return vec2f(10000,-10000); }
    let w=sqrt(disc);
    return vec2f(-b-w,-b+w);
}
fn rounded(p:vec2f, radius:f32, base:f32, top:f32, bevel:f32) -> f32 {
    let a=vec2f(p.x-radius,max(base-p.y,p.y-top))+bevel;
    return min(0.0,max(a.x,a.y))+length(max(a,vec2f(0)))-bevel;
}
fn housing(p:vec3f) -> f32 {
    let q=vec2f(length(p.xz),p.y);
    let foot=rounded(q,58.0,FLOOR,-129.0,1.15);
    let lower=rounded(q,65.0,-131.6,-110.7,2.0);
    let neck=rounded(q+vec2f((p.y+110.0)*0.082,0),51.0,-112.0,-92.0,1.3);
    let seat=rounded(q,48.2,-94.0,-90.3,0.73);
    let ring=rounded(q,44.8,-91.0,-89.6,0.6);
    // Round the inside corner where the neck meets the lower casing.
    let shoulder=min(lower,neck)-0.53*sq(sat(1.0-abs(lower-neck)/2.12));
    return min(min(foot,shoulder),min(seat,ring));
}
fn lacquer(p:vec3f,d:vec3f) -> vec3f {
    let e=vec2f(0.12,0.0);
    let n=normalize(vec3f(housing(p+e.xyy)-housing(p-e.xyy),
                          housing(p+e.yxy)-housing(p-e.yxy),
                          housing(p+e.yyx)-housing(p-e.yyx)));
    let r=reflect(d,n);
    let grazing=pow(1.0-sat(-dot(n,d)),3.0);
    let xz=length(p.xz);
    let lambert=sat(dot(n,vec3f(-0.76,0.58,0.29)));
    let machining=0.84+0.31*hash(p.xy*29.0)+0.07*noise(vec2f(p.y*5.0,xz*10.0));
    let groove=1.0-0.43*gauss((p.y+128.3)/0.4)-0.67*gauss((p.y+94.3)/0.52);
    let dark=vec3f(0.00014,0.00016,0.00024)*(0.48+2.8*lambert);
    let up=sat(n.y);
    let key=sat(-n.x)*gauss((n.z-0.36)/0.22);
    let gloss=light(backdrop,r);
    let reflection=gloss/(1.0+gloss)*(0.004+0.031*grazing)+key*blue*0.010;
    let softbox=gauss((n.x+0.78)/0.19)*gauss((n.y-0.47)/0.23)*sat(0.47+n.z);
    let edge=blue*(0.0011*grazing+0.57*softbox+0.026*sq(n.x)*gauss((n.y-0.56)/0.26));
    var purple=vec3f(0);
    if (up>0.07) {
        purple=spill(p,r,43.0)*up*(1.0-0.92*smoothstep(0.76,1.0,up));
        purple+=lit()*pink*0.091*gauss((n.y-0.69)/0.12)*gauss(n.x/0.47);
    }
    let shadow=mix(1.0,0.12+0.88*smoothstep(51.0,55.5,xz),band(p.y+110.7,0.95,1.05));
    let socket=1.0-0.72*smoothstep(-97.0,-90.0,p.y);
    return (dark+reflection+edge+purple)*machining*groove*shadow*socket;
}
fn outside(o:vec3f,d:vec3f) -> vec3f {
    let range=cylinder(o,d,65.3);
    if (range.y>0.0 && d.y<0.0) {
        var t=max(max(range.x,0.0),(-89.4-o.y)/d.y);
        for (var i=0;i<56;i++) {
            if (t>range.y) { break; }
            let p=o+t*d;
            if (p.y<FLOOR) { break; }
            let h=housing(p);
            if (h<0.025) { return lacquer(p,d); }
            t+=h;
        }
    }
    return bench(o,d);
}

// Looking through the glass bead at a dark, irregular conducting core.
// Light from each root wraps around the bead and excites a red sheath.
fn electrode(hit:vec3f,d:vec3f) -> vec3f {
    let p=hit-CORE;
    let n=normalize(p);
    let view=sat(-dot(n,d));
    let r=reflect(d,n);
    let glass=refract(d,n,1.0/IOR);
    let innerNormal=normalize(p+1.32*glass);
    let ray=refract(glass,innerNormal,IOR);
    let chord=sqrt(max(0.0,1.0-sq(A/15.2)*(1.0-view*view)));
    let metal=normalize(innerNormal*16.8+ray*(1.6/(0.22+chord)));
    let xy=metal.xy+vec2f(0.31,0.72)*metal.z;
    let cloudy=noise(4.7*xy);
    let grain=noise(18.5*xy+cloudy*1.43);
    let fleck=noise(59.0*xy+grain);
    let roughness=0.61*cloudy+0.27*grain+0.12*fleck;
    let polish=normalize(metal+0.097*vec3f(grain-0.5,cloudy-0.5,fleck-0.5));
    let dark=vec3f(0.013,0.0021,0.004)*(0.16+2.1*sq(roughness));
    var glow=0.0;
    var spots=0.0;
    var shine=0.0;
    for (var i=0u;i<u32(u.drive.w);i++) {
        let root=nodes[PATHS*i*N];
        let v=root.p.xyz-hit;
        let x=dot(v,v);
        let energy=wires[i].end.w;
        // At the root the brightest sheath dominates. The cooler
        // regions separating adjacent discharges stay partly visible.
        glow=max(glow,sqrt(energy)*exp(-x*0.022));
        spots+=energy*exp(-x*0.39);
        let arc=nodes[PATHS*i*N+13u];
        let a=normalize(arc.p.xyz-hit);
        shine+=energy*pow(sat(dot(a,r)),96.0)*pulse(arc.screen.w);
    }
    let red=vec3f(1.0,0.127,0.129);
    let ruby=vec3f(0.79,0.056,0.11);
    let coat=0.045+0.955*pow(1.0-view,4.5);
    let window=studioLight(normalize(r+0.016*(grain-0.5)))*coat;
    let metalLight=softSpecular(reflect(ray,polish));
    let sheathLight=smoothstep(0.16,0.31,glow);
    let hot=glow*(0.16+0.72*roughness)*(0.12+0.88*sheathLight);
    let sheath=gauss((view-0.21)/0.144)+0.44*gauss((view-0.32)/0.085);
    let edge=red*(0.46+0.74*cloudy+0.69*sheathLight)*(1.3*sheath+0.65*gauss(view/0.22));
    let copper=ruby*(0.005+0.021*roughness+0.41*sat(0.32+metal.y)*sq(roughness));
    let core=dark+metalLight*vec3f(0.17,0.036,0.044)+lit()*(copper+edge);
    let scatter=hot*ruby+spots*vec3f(0.69,0.55,1.42);
    return core+scatter*pulse(0.0)+window+vec3f(0.13,0.085,0.45)*shine*(0.17+coat);
}

fn stem(p:vec3f,d:vec3f) -> vec3f {
    let n=normalize(vec3f(p.x,0,p.z));
    let view=sat(-dot(n,d));
    let r=reflect(d,n);
    // Refract through the cylindrical sleeve onto the ribbed inner post.
    let glass=refract(d,n,1.0/IOR);
    let into=cylinder(p,glass,9.8).x;
    let q=p+into*glass;
    let axis=normalize(vec3f(q.x,0,q.z));
    let through=refract(glass,axis,IOR);
    let inner=cylinder(q,through,8.15);
    let hit=q+through*inner.x;
    let thread=hit.y*2.13+atan2(hit.x,hit.z);
    let cut=0.5+0.5*cos(thread);
    let rough=0.34+0.66*noise(p.xy*4.1);
    var rod=vec3f(0.0024,0.0026,0.0044);
    if (inner.y>=inner.x && inner.x>=0.0) {
        let nr=normalize(vec3f(hit.x,3.96*sin(thread),hit.z));
        let vr=sat(-dot(through,nr));
        let bright=pow(1.0-vr,2.6);
        let edge=gauss((vr-0.52)/0.21);
        let pitch=reflect(through,nr);
        let metal=softSpecular(pitch)*0.008;
        rod=(rod+metal+blue*(0.009*edge+0.036*bright))*(0.22+0.85*cut);
        rod+=lit()*(0.064*pink+0.02*violet)*bright*cut;
    }
    var arcLight=vec3f(0);
    for (var i=0u;i<u32(u.drive.w);i++) {
        let arc=nodes[PATHS*i*N+34u];
        let v=arc.p.xyz-p;
        let alignment=sat(dot(normalize(v),r));
        arcLight+=wires[i].end.w*pow(alignment,62.0)*mix(violet,pink,sat(-v.y*0.08))*pulse(arc.screen.w);
    }
    let edge=gauss((view-0.49)/0.031)+0.37*gauss((view-0.23)/0.08);
    let fresnel=0.04+0.96*pow(1.0-view,4.0);
    let sleeve=studioLight(r)*fresnel*0.52+softSpecular(r)*(0.02+fresnel*0.3);
    let bead=gauss((p.y-CORE.y+15.6)/8.0);
    let seat=gauss((p.y+83.0)/2.1)+0.36*gauss((p.y+87.4)/1.3);
    let scatter=lit()*(pink+violet)*(0.016*edge+0.011*bead+0.007*seat);
    return rod+blue*edge*0.039*rough+sleeve+scatter+0.076*arcLight;
}

// The glass is a hollow sphere. Trace the camera ray through both walls,
// keeping the nearest opaque depth in alpha for the next (emissive) pass.
@fragment fn studio(@builtin(position) px:vec4f) -> @location(0) vec4f {
    let q=px.xy-centre();
    let eye=u.back.xyz*u.right.w;
    let radial=(u.right.xyz*q.x-u.up.xyz*q.y)/max(length(q),0.0001);
    let alpha=atan(length(q)/u.film.z);
    let incident=sin(alpha)*radial-cos(alpha)*u.back.xyz;
    let b=u.right.w*sin(alpha);
    if (b>R) { return vec4f(outside(eye,incident),-1000.0); }

    // The first two reflections come from the outer and inner surfaces.
    // Their angular separation follows the distance travelled in glass.
    let pos=eye+incident*(u.right.w*cos(alpha)-sqrt(max(0.0,R*R-b*b)));
    let n=normalize(pos);
    let view=sat(-dot(n,incident));
    let fresnel=0.041+0.959*pow(1.0-view,5.0);
    let grain=noise(pos.xy*2.7+pos.z*1.63);
    let st=vec2f(pos.x*0.9+pos.z*0.32,pos.y+pos.x*0.12);
    let waviness=vec2f(noise(st*0.072),noise(st*0.091+41.1))-0.5;
    let ripple=waviness*0.025+(grain-0.5)*0.002;
    let refl=reflect(incident,normalize(n+vec3f(ripple+0.004*waviness,0)));
    let wedge=2.0*(asin(b/(B*IOR))-asin(b/(R*IOR)));
    let tangent=radial*dot(refl,u.back.xyz)-u.back.xyz*dot(refl,radial);
    let ghost=normalize(refl*cos(wedge)+tangent*sin(wedge));
    let through=1.0-fresnel;
    let innerF=0.041+0.959*pow(1.0-sqrt(max(0.0,1.0-sq(b/B))),5.0);
    let trans=through*(1.0-innerF);
    let dust=pow(grain,11.0)*(0.003+0.013*sat(n.y));
    let first=studioLight(refl)*fresnel;
    let second=studioLight(ghost)*innerF*through*through;
    var coat=first+second+blue*dust;
    if (b>=B) {
        // The ray cannot enter the gas at grazing incidence.
        let trapped=light(finish,normalize(ghost+0.21*tangent));
        let bevel=gauss((b-B-0.42)/0.38)+0.46*gauss((b-B-1.54)/0.20);
        let edge=mix(blue,vec3f(0.50,0.34,0.62),sat(n.y+0.4));
        let rim=edge*(0.006+0.014*through+0.008*bevel)*(0.43+grain);
        var trappedGlow=0.0;
        for (var i=0u;i<u32(u.drive.w)*PATHS;i++) {
            let tip=tips[i];
            let v=tip.xyz-pos;
            trappedGlow+=tip.w*exp(-dot(v,v)/700.0);
        }
        let trim=pink*trappedGlow*(0.01+0.019*bevel)*(0.55+grain);
        return vec4f(coat+rim+trim+0.047*trapped*through,-1000.0);
    }
    let angle=alpha+bend(b);
    let gas=sin(angle)*radial-cos(angle)*u.back.xyz;
    let axis=cos(angle)*radial+sin(angle)*u.back.xyz;
    let closest=axis*b;
    let halfChord=sqrt(max(0.0,B*B-b*b));
    let entry=closest-halfChord*gas;
    let exitP=closest+halfChord*gas;
    var depth=-1000.0;
    var c=vec3f(0);
    let support=cylinder(entry,gas,11.6);
    let along=dot(CORE-entry,gas);
    let offset=entry+along*gas-CORE;
    let disc=A*A-dot(offset,offset);
    let sphere=along-sqrt(max(0.0,disc));
    let p=entry+support.x*gas;
    if (support.x>=0.0 && support.x<2.0*halfChord && p.y<CORE.y
        && (disc<0.0 || support.x<sphere)) {
        c=stem(p,gas);
        depth=dot(p,u.back.xyz);
    } else if (disc>=0.0) {
        let hit=entry+sphere*gas;
        c=electrode(hit,gas);
        depth=dot(hit,u.back.xyz);
    } else {
        // The bottom of the shell beds into the circular socket.
        let seat=(-89.6-entry.y)/gas.y;
        if (gas.y<0.0 && seat>0.0 && seat<2.0*halfChord) {
            let hit=entry+seat*gas;
            let socket=length(hit.xz);
            let trim=gauss((socket-14.0)/1.1)+0.59*gauss((socket-36.0)/1.2);
            let edge=gauss((socket-39.0)/0.91);
            let bounce=spill(hit,reflect(gas,vec3f(0,1,0)),81.0);
            let rings=lit()*(pink+violet)*0.007*trim+blue*trim*0.008;
            c=0.22*lacquer(hit,gas)+rings+(0.29+0.84*edge)*bounce+blue*0.011*edge;
            depth=dot(hit,u.back.xyz);
        } else {
            let outAngle=angle+bend(b);
            let outDir=sin(outAngle)*radial-cos(outAngle)*u.back.xyz;
            let outP=(cos(outAngle)*radial+sin(outAngle)*u.back.xyz)*b+outDir*sqrt(R*R-b*b);
            c=outside(outP,outDir);
            let backRay=reflect(gas,normalize(exitP));
            c+=studioLight(backRay)*innerF*0.48;
        }
    }
    let grazing=pow(b/B,8.0);
    // Light trapped in the edge of the glass near bright attachments.
    var edgeLight=0.0;
    if (b>82.0) {
        for (var i=0u;i<u32(u.drive.w)*PATHS;i++) {
            let tip=tips[i];
            let dx=tip.xyz-entry;
            let dy=tip.xyz-exitP;
            let toPatch=min(dot(dx,dx),dot(dy,dy));
            edgeLight+=tip.w*exp(-toPatch/320.0);
        }
    }
    coat+=pink*edgeLight*grazing*smoothstep(82.0,93.0,b)*(0.06+0.09*innerF);
    let scatter=lit()*(violet*(0.0019+0.007*gauss(b/33.0))+
                       pink*(0.004*grazing+0.012*gauss((length(offset)-A)/8.0)));
    c=c*trans+coat+scatter;
    return vec4f(c,depth);
}
`;

// Integrate a Gaussian cross-section over the projected length of each
// segment. Adjacent integrals meet without bright beads at the joints.
const plasma=common+/* wgsl */`
@group(0) @binding(2) var<storage,read> nodes:array<Node>;
@group(0) @binding(3) var surface:texture_2d<f32>;
struct Patch {
    @builtin(position) clip:vec4f,
    @location(0) @interpolate(flat) a:vec4f,
    @location(1) @interpolate(flat) b:vec4f,
    @location(2) @interpolate(flat) light:vec4f,
    @location(3) @interpolate(flat) detail:vec4f,
}
fn corner(i:u32) -> vec2f {
    let coords=array<vec2f,6>(vec2f(-1,-1),vec2f(-1,1),vec2f(1,-1),
                              vec2f(1,-1),vec2f(-1,1),vec2f(1,1));
    return coords[i];
}
@vertex fn strand(@builtin(vertex_index) vertex:u32,@builtin(instance_index) instance:u32) -> Patch {
    let image=instance/(u32(u.drive.w)*PATHS*N);
    let reflectedRay=image!=0u;
    let id=(instance/N)%(u32(u.drive.w)*PATHS);
    let j=instance%N;
    let c=wires[id/PATHS];
    let t=f32(j)/f32(N-1u);
    let branch=id%PATHS;
    let energy=distribution(c,t)[branch];
    let start=nodes[id*N+j];
    let next=nodes[id*N+min(j+1u,N-1u)];
    let a=select(select(start.screen,start.echo,reflectedRay),start.rim,image==2u);
    let b=select(select(next.screen,next.echo,reflectedRay),next.rim,image==2u);
    let w=u.film.z/(u.right.w-a.z);
    let seed=c.shape.x+31.7*f32(branch);
    let thickness=0.57+0.79*fract(0.376*seed)+0.17*sin(9.5*t+seed);
    let taper=thickness+1.02*gauss(t/0.28)+0.49*pow(t,5.0);
    let width=w*(0.38+0.68*sq(10.0/u.drive.y))*taper*
              select(1.0,select(0.72,0.46,branch==2u),branch!=0u)*(1.0+0.81*c.shape.w);
    let grazes=1.0-sat(-a.z/B);
    let ghost=select(0.147,0.17+0.4*pow(grazes,4.0),image==2u);
    let amplitude=energy*select(1.0,ghost,reflectedRay);
    let spread=0.54+0.63*fract(seed*0.28);
    let fan=gauss((1.0-t)/(0.051+0.052*fract(seed*0.55)))*w*spread;
    var radius=3.9*width+1.7+fan*6.2+1.2*w;
    if (j==N-1u) { radius=20.0*w; }
    var q=(a.xy+b.xy)*0.5+corner(vertex)*(abs(a.xy-b.xy)*0.5+radius);
    if (amplitude<0.0004 || min(a.w,b.w)<0.0 || (image==2u && length(a.xy-b.xy)>21.0*w)) { q=vec2f(-10.0); }
    let clip=vec4f((q/u.film.xy-0.5)*vec2f(2,-2),0,1);
    return Patch(clip,a,b,vec4f(t,width,amplitude,c.shape.w),vec4f(seed,fan,w,f32(reflectedRay)));
}
fn erf(x:f32) -> f32 {
    let y=clamp(x,-3.0,3.0);
    return tanh(y*(1.12838+0.1047*y*y));
}
fn flux(s:f32,len:f32,r:f32,width:f32) -> f32 {
    return 0.5*gauss(r/width)*(erf(s/width)-erf((s-len)/width));
}
@fragment fn emission(f:Patch) -> @location(0) vec4f {
    let pixel=f.clip.xy;
    let q=pixel-f.a.xy;
    let ab=f.b.xy-f.a.xy;
    let len=max(0.0001,length(ab));
    let dir=ab/len;
    let s=dot(q,dir);
    let r=abs(dot(q,vec2f(-dir.y,dir.x)));
    let node=mix(f.a,f.b,sat(s/len));
    let depth=textureLoad(surface,vec2i(pixel),0).a;
    if (node.z+0.24<depth) { discard; }
    let screenR=length(pixel-centre());
    let impact=u.right.w*screenR/sqrt(sq(screenR)+sq(u.film.z));
    let rim=(1.0-smoothstep(B-0.5,B+0.1,impact))*(1.0-0.29*smoothstep(B-3.8,B,impact));
    let t=f.light.x;
    let touch=f.light.w;
    let energy=f.light.z;
    let near=smoothstep(-74.0,29.0,node.z);
    let luminous=pulse(node.w)*rim*mix(0.38,1.0,near);
    let seed=f.detail.x;
    let w=f.detail.z;
    // Defocus grows with distance from the plane of the electrode.
    let blur=w*abs(node.z-6.0)*0.0052*(1.0+0.4*f.detail.w);
    if (t==1.0) {
        let radial=node.xy-centre();
        let axis=select(vec2f(1,0),radial/max(0.0001,length(radial)),length(radial)>0.01);
        let x=dot(q,vec2f(axis.y,-axis.x))/w;
        let y=dot(q,axis)/w;
        let b=u.right.w*length(radial)/sqrt(sq(length(radial))+sq(u.film.z));
        let k=0.21+0.67*sqrt(max(0.0,1.0-sq(b/B)));
        let h=0.96+0.48*fract(seed*0.91)+0.21*touch;
        let v=vec2f(x,y/k)/h;
        let radius=length(v);
        let direction=v/max(0.0001,radius);
        let corona=noise(direction*3.2+vec2f(seed,seed+radius*0.49));
        let ray=noise(direction*13.1+vec2f(seed,seed+radius*0.39));
        let feather=0.46+0.95*corona+0.25*ray;
        let central=gauss(radius/(1.33+blur/w))+0.37*gauss(radius/2.58);
        let fade=1.0-smoothstep(9.5,11.9,radius);
        let spread=gauss(radius/(4.9+1.4*corona))*feather*fade;
        let streaks=gauss(radius/7.4)*fade*sq(feather)*smoothstep(0.5,1.0,ray);
        let hot=vec3f(1.23,0.149,0.398)*central;
        let halo=vec3f(0.82,0.052,0.199)*(spread*0.262+streaks*0.031);
        let falloff=mix(1.0,0.81,1.0-k);
        return vec4f((hot*falloff+halo)*luminous*pow(energy,0.71),0);
    }
    let fan=f.detail.y;
    let width=sqrt(sq(f.light.y)+sq(blur)+0.26+0.54*sq(fan));
    let norm=f.light.y/width;
    let core=flux(s,len,r,width);
    let aura=flux(s,len,r,width*2.45);
    let attachment=flux(s,len,r,width+2.46*fan)*fan/w;
    // The local excitation falls off radially. Channel strength and
    // the gas around each branch shift the onset of neon emission.
    let radius=mix(A,B,t);
    let field=u.drive.z*sq(A/radius)*(0.92+0.36*fract(seed*0.435));
    let neon=1.0-smoothstep(9900.0,20300.0,field);
    let blue=vec3f(0.205,0.17,1.32);
    let color=mix(blue,vec3f(1.18,0.038,0.33),neon);
    let hot=vec3f(0.30,0.35,0.54)*flux(s,len,r,width*0.58);
    let gas=color*(0.80*core+0.092*aura)+hot*(1.0-0.83*neon);
    let spread=1.0+0.37*gauss(t/0.21);
    let intensity=pow(energy,0.87)*(1.0-0.26*t)/(1.0+2.4*touch);
    let fanLight=vec3f(0.56,0.045,0.15)*attachment;
    return vec4f((gas*norm+fanLight)*luminous*intensity*spread,0);
}
`;

// Linear HDR through all passes. Downsample and diffuse across six scales
// before applying the camera response, display gamma and a little grain.
const lens=common+/* wgsl */`
@group(0) @binding(1) var linearSampler:sampler;
@group(0) @binding(2) var image:texture_2d<f32>;
@group(0) @binding(3) var light:texture_2d<f32>;
@group(0) @binding(4) var haze:texture_2d<f32>;
fn tap(tex:texture_2d<f32>,uv:vec2f) -> vec3f {
    return textureSampleLevel(tex,linearSampler,uv,0).rgb;
}
fn reduce(px:vec4f) -> vec4f {
    let p=1.0/vec2f(textureDimensions(image));
    let uv=px.xy*p*2.0;
    let dx=p*vec2f(0.84,0.84);
    let dy=p*vec2f(-0.84,0.84);
    let c=4.0*tap(image,uv)+tap(image,uv+dx)+tap(image,uv-dx)+tap(image,uv+dy)+tap(image,uv-dy);
    return vec4f(c*0.125,1);
}
@fragment fn shrink(@builtin(position) px:vec4f) -> @location(0) vec4f {
    return reduce(px);
}
// Let the lens scatter bright reflections and the hot electrode as well.
@fragment fn collect(@builtin(position) px:vec4f) -> @location(0) vec4f {
    let c=tap(light,px.xy*2.0/vec2f(textureDimensions(image)));
    let glare=c*smoothstep(0.05,0.45,max(c.r,max(c.g,c.b)));
    return reduce(px)+vec4f(0.29*glare,0);
}
@fragment fn diffuse(@builtin(position) px:vec4f) -> @location(0) vec4f {
    let p=1.0/vec2f(textureDimensions(image));
    let uv=px.xy*p*0.5;
    var c=vec3f(0);
    for (var j=-1;j<=1;j++) {
        for (var i=-1;i<=1;i++) {
            c+=tap(image,uv+p*vec2f(f32(i),f32(j)))*f32((2-abs(i))*(2-abs(j)));
        }
    }
    return vec4f(c/16.0,0.64);
}
@fragment fn photograph(@builtin(position) px:vec4f) -> @location(0) vec4f {
    let uv=px.xy/u.display.xy;
    let rolloff=1.0-dot(uv-0.5,uv-0.5)*0.99;
    let glow=tap(haze,uv);
    let d=0.29/u.film.xy;
    let e=d*vec2f(1,-1);
    let solid=0.25*(tap(image,uv-d)+tap(image,uv+d)+tap(image,uv-e)+tap(image,uv+e));
    let color=solid+tap(light,uv)+vec3f(0.49,0.47,0.55)*glow;
    let x=color*rolloff*u.pulse.z;
    let tone=pow(1.0-exp(-x),vec3f(0.468));
    return vec4f(tone+(hash(px.xy)-0.5)*0.011,1);
}
`;

function view(w,h) {
    const right=[cos(yaw),0,-sin(yaw)];
    const up=[-sin(yaw)*sin(pitch),cos(pitch),-cos(yaw)*sin(pitch)];
    const back=[sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch)];
    const distance=620;
    const scale=Math.min(w/224,h/(310+42*Math.abs(pitch-0.085)))*magnification;
    const cy=h*0.5-scale*(8+12*clamp(2-magnification));
    camera={w,h,right,up,back,cy,distance,lens:distance*scale};
    return camera;
}

// Map the cursor to the visible hemisphere. Retain the last point on the
// rim when a drag leaves the globe. The contact changes the current path,
// while the glass still separates that path from the conductor.
function hit(e,projectToRim=false) {
    if (!camera) return null;
    const {w,h,right,up,back,cy,distance,lens}=camera;
    const x=w*(e.clientX/canvas.width-0.5), y=cy-h*e.clientY/canvas.height;
    const len=hypot(x,y), angle=Math.atan(len/lens);
    if (!projectToRim && distance*sin(angle)>outer) return null;
    const theta=Math.asin(clamp(distance*sin(angle)/outer))-Math.min(angle,Math.asin(outer/distance));
    return back.map((v,k)=>v*cos(theta)+(right[k]*x+up[k]*y)*sin(theta)/(len||1));
}
function release() { drag=null; contact=previousContact=null; }
function closeUp() { zoom.value=zoom.value>1.45 ? 1 : 2.16; }
function resetView() { release(); yaw=0; pitch=0.085; zoom.value=1; }
function setPower() { powered=!powered; paused=false; pulseTime=0; }
function slowMotion() {
    strobe=!strobe;
    pulseTime=0;
    paused=false;
    release();
}
function inspect(t) {
    pulseTime=clamp(t,0,circuit.half);
    paused=strobe=true;
}
function overPanel(e) {
    return panel && e.clientX<Math.min(364,canvas.width) && e.clientY<Math.min(342,canvas.height);
}
canvas.addEventListener("mousedown",e=>{
    enableAudio();
    if (e.button!==0 || overPanel(e) || !camera) return;
    contact=hit(e);
    if (contact) { strobe=paused=false; strike=true; }
    drag={x:e.clientX,y:e.clientY,yaw,pitch};
});
canvas.addEventListener("mousemove",e=>{
    if (!drag) {
        setCursor(!overPanel(e) && hit(e) ? "pointer":"default");
    } else if (contact) contact=hit(e,true);
    else {
        yaw=drag.yaw-(e.clientX-drag.x)*0.007;
        pitch=clamp(drag.pitch+(e.clientY-drag.y)*0.0045,0.025,0.62);
    }
});
canvas.addEventListener("mouseup",release);
canvas.addEventListener("blur",release);
canvas.addEventListener("wheel",e=>{
    if (!overPanel(e)) zoom.value=clamp(zoom.value*exp(-0.061*clamp(e.deltaY,-4,4)),zoom.min,zoom.max);
});
canvas.addEventListener("keydown",e=>{
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    enableAudio();
    const key=e.key.toLowerCase();
    if (key==="arrowleft" || key==="arrowright") {
        voltage.value=clamp(voltage.value+(key==="arrowleft"?-0.25:0.25),voltage.min,voltage.max);
    } else if (key==="arrowup" || key==="arrowdown") {
        frequency.value=clamp(frequency.value+(key==="arrowup"?1:-1),frequency.min,frequency.max);
    } else if (key==="," || key===".") inspect(pulseTime+(key===","?-0.25:0.25));
    else if (e.repeat) return;
    else if (key===" ") setPower();
    else if (key==="m") muted=!muted;
    else if (key==="p") paused=!paused;
    else if (key==="s") slowMotion();
    else if (key==="f") closeUp();
    else if (key==="tab" || key==="h") { panel=!panel; release(); }
    else if (key==="escape") { panel=false; resetView(); }
    else return;
    e.preventDefault();
});
setImGuiRender(()=>{
    if (!panel || !circuit) return;
    imgui.setNextWindowPos(12,24,imgui.Cond.Always);
    imgui.setNextWindowSize(Math.min(346,canvas.width-24),Math.min(316,canvas.height-36),imgui.Cond.Always);
    const flags=imgui.WindowFlags;
    if (imgui.begin("Plasma ball",flags.NoSavedSettings|flags.NoNav|flags.NoCollapse|flags.NoMove|flags.NoResize)) {
        imgui.text(circuit.visible+" channels     "+circuit.watts.toFixed(2)+" W     "+(1000*circuit.current).toFixed(2)+" mA peak");
        imgui.text("Peak radial field    "+(circuit.field*0.001).toFixed(1)+" kV/m");
        if (strobe) {
            const reading=samplePulse(pulseTime);
            imgui.text("Gap    "+(reading.v/1000).toFixed(2)+" kV     "+(1000*reading.current).toFixed(2)+" mA");
        } else {
            imgui.text("Half-cycle    "+circuit.half.toFixed(2)+" us");
        }
        imgui.separator();
        for (const [name,p] of [["Drive (kV pp)",voltage],["Rate (kHz)",frequency],["Exposure",exposure],
                                ["Zoom",zoom],["Volume",volume]]) {
            // ImGui rounds to float32, so 0.78 can land just below the JS minimum.
            p.value=clamp(imgui.sliderFloat(name,p.value,p.min,p.max),p.min,p.max);
        }
        imgui.separator();
        if (imgui.button(powered ? "Power off":"Power on")) setPower();
        imgui.sameLine();
        if (imgui.button(paused ? "Resume":"Pause")) paused=!paused;
        imgui.sameLine();
        if (imgui.button(strobe ? "Real time [S]":"Slow pulse [S]")) slowMotion();
        imgui.sameLine();
        if (imgui.button(muted ? "Unmute [M]" : "Mute [M]")) muted=!muted;
        if (strobe) {
            const t=imgui.sliderFloat("Pulse (us)",pulseTime,0,circuit.half);
            if (Math.abs(t-pulseTime)>0.0001) inspect(t);
            imgui.textDisabled(circuit.watts>0 ? "Time since ignition.  , / .  step 0.25 us" : "No discharge at this drive.");
        } else {
            imgui.textDisabled("Hold the globe to draw current.");
            imgui.textDisabled("Drag outside to orbit. Scroll to zoom.");
        }
        imgui.separator();
        if (imgui.button("Close-up [F]")) closeUp();
        imgui.sameLine();
        if (imgui.button("Reset view")) resetView();
        imgui.sameLine();
        if (imgui.button("Hide [H]")) panel=false;
    }
    imgui.end();
});

async function run() {
    if (!navigator.gpu) throw new Error("Plasma ball needs WebGPU. Use mgfx run javascript/plasma_ball.js");
    const adapter=await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device=await adapter.requestDevice();
    const context=canvas.getContext("webgpu"), format=navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format});
    const hdr="rgba16float";
    const module=code=>device.createShaderModule({code});
    const bind=(p,...items)=>device.createBindGroup({layout:p.getBindGroupLayout(0),
        entries:items.map((resource,binding)=>({binding,resource})).filter(e=>e.resource)});
    const buffer=(size,usage)=>({buffer:device.createBuffer({size,usage:usage|GPUBufferUsage.COPY_DST})});
    const params=new Float32Array(28);
    const uniform=buffer(params.byteLength,GPUBufferUsage.UNIFORM);
    const wire=buffer(channelData.byteLength,GPUBufferUsage.STORAGE);
    const path=buffer(maxChannels*paths*knots*64,GPUBufferUsage.STORAGE);
    const tips=buffer(maxChannels*paths*16,GPUBufferUsage.STORAGE);
    const sampler=device.createSampler({minFilter:"linear",magFilter:"linear"});
    const compute=device.createComputePipeline({layout:"auto",compute:{module:module(motion),entryPoint:"carry"}});
    const simulation=bind(compute,uniform,wire,path,tips);
    function pipeline(shader,fs,target=hdr) {
        const out={format:target};
        if (fs==="emission" || fs==="diffuse") {
            const op=fs==="emission" ? {operation:"add",srcFactor:"one",dstFactor:"one"}
                : {operation:"add",srcFactor:"src-alpha",dstFactor:"one-minus-src-alpha"};
            out.blend={color:op,alpha:op};
        }
        return device.createRenderPipeline({label:fs,layout:"auto",
            vertex:{module:shader,entryPoint:fs==="emission"?"strand":"quad"},
            fragment:{module:shader,entryPoint:fs,targets:[out]},primitive:{topology:"triangle-list"}});
    }
    const picture=pipeline(module(scene),"studio");
    const arcs=pipeline(module(plasma),"emission");
    const optics=module(lens);
    const collect=pipeline(optics,"collect");
    const down=pipeline(optics,"shrink"), up=pipeline(optics,"diffuse"), finish=pipeline(optics,"photograph",format);
    // Prefilter the panorama once. Different lobe widths are used for
    // glass reflections, satin plastic and the out-of-focus room.
    const repeatSampler=device.createSampler({minFilter:"linear",magFilter:"linear",
        addressModeU:"repeat",addressModeV:"repeat"});
    const studio=device.createTextureFromImage("res://../images/plasma_workshop.jpg");
    const desk=device.createTextureFromImage("res://../images/plasma_wood.jpg");
    if (!studio || !desk) throw new Error("Plasma ball needs the workshop and wood textures. See guides/plasma_ball.md");
    const maps=[studio.createView()];
    const prefilter=device.createCommandEncoder();
    for (let i=1;i<=4;i++) {
        const view=device.createTexture({size:[studio.width>>i,studio.height>>i],format:hdr,
            usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}).createView();
        const pass=prefilter.beginRenderPass({colorAttachments:[{view,loadOp:"clear",storeOp:"store",clearValue:[0,0,0,0]}]});
        pass.setPipeline(down);
        pass.setBindGroup(0,bind(down,null,sampler,maps[i-1]));
        pass.draw(3);
        pass.end();
        maps.push(view);
    }
    device.queue.submit([prefilter.finish()]);
    const lamp=bind(picture,uniform,wire,path,maps[0],maps[2],maps[4],desk.createView(),repeatSampler,tips);
    let targets;
    function resize(w,h) {
        if (targets && targets.w===w && targets.h===h) return;
        if (targets) for (const t of targets.textures) t.destroy();
        const scale=Math.min(1,sqrt(2400000/(w*h)));
        const width=Math.max(2,Math.round(w*scale)),height=Math.max(2,Math.round(h*scale));
        const textures=[];
        function texture(i) {
            const t=device.createTexture({size:[width>>i,height>>i],format:hdr,
                usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
            textures.push(t);
            return t.createView();
        }
        const studio=texture(0);
        const levels=clamp(Math.floor(Math.log2(Math.min(width,height)))-2,1,6);
        const mip=Array.from({length:levels+1},(_,i)=>texture(i));
        targets={w,h,width,height,textures,studio,mip,
            discharge:bind(arcs,uniform,wire,path,studio),
            shrink:mip.slice(0,-1).map((v,i)=>i ? bind(down,null,sampler,v) : bind(collect,null,sampler,v,studio)),
            diffuse:mip.slice(1).map(v=>bind(up,null,sampler,v)),
            result:bind(finish,uniform,sampler,studio,mip[0],mip[1])};
    }
    evolve(0,true);
    // The web export runs in QuickJS without the browser's userActivation.
    // Allow autoplay on desktop builds with native WebView support only.
    if (mgfx.hasWebView?.()) startAudio();
    function draw(ms) {
        const dt=advance(ms);
        const surface=context.getCurrentTexture(), w=surface.width||canvas.width,h=surface.height||canvas.height;
        resize(w,h);
        const t=targets, cam=view(t.width,t.height);
        updateSound(dt);
        params.set([cam.w,cam.h,cam.lens,cam.cy,...cam.right,cam.distance,...cam.up,dt,...cam.back,time,
            circuit.watts,frequency.value,circuit.field,channels.length,strobe?pulseTime:-1,circuit.half,
            exposure.value,+powered,w,h,0,0]);
        device.queue.writeBuffer(uniform.buffer,0,params);
        device.queue.writeBuffer(wire.buffer,0,channelData);
        const enc=device.createCommandEncoder();
        if (channels.length) {
            const sim=enc.beginComputePass();
            sim.setPipeline(compute);
            sim.setBindGroup(0,simulation);
            sim.dispatchWorkgroups(channels.length);
            sim.end();
        }
        function paint(view,p,group,loadOp="clear") {
            const pass=enc.beginRenderPass({colorAttachments:[{view,loadOp,storeOp:"store",clearValue:[0,0,0,0]}]});
            pass.setPipeline(p);
            pass.setBindGroup(0,group);
            if (p===arcs) pass.draw(6,channels.length*3*paths*knots);
            else pass.draw(3);
            pass.end();
        }
        paint(t.studio,picture,lamp);
        paint(t.mip[0],arcs,t.discharge);
        for (let j=0;j<t.shrink.length;j++) paint(t.mip[j+1],j ? down:collect,t.shrink[j]);
        for (let j=t.diffuse.length-1;j>=1;j--) paint(t.mip[j],up,t.diffuse[j],"load");
        paint(surface.createView(),finish,t.result);
        device.queue.submit([enc.finish()]);
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
}

await run();
