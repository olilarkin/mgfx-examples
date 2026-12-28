// Van de Graaff   /   mgfx run javascript/van_de_graaff.js --width 1200 --height 800
// Drag the grounded ball to change the gap. Drag elsewhere to orbit, wheel to zoom.
// Space motor, M mute, F focus, X section, E electric field, P pause, Tab instruments.

window.title = "Van de Graaff";
const {sin, cos, hypot, sqrt, exp, PI} = Math;
const tau = 2*PI;
const clamp = (x, a, b) => Math.max(a, Math.min(x,b));
const add = (a,b) => a.map((x,i) => x+b[i]);
const sub = (a,b) => a.map((x,i) => x-b[i]);
const mul = (a,s) => a.map(x => x*s);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = a => mul(a,1/(hypot(...a)||1));
const mix = (a,b,t) => add(mul(a,1-t),mul(b,t));
function random(seed) {
    return () => (seed = seed*16807 % 2147483647)/2147483647;
}
const rand = random(7309);
const param = (name,value,min,max) => mgfx.param(name,{default:value,min,max});
const gap = param("gapMM",154,32,260);
const speed = param("beltSpeed",4.6,0,8);
const leakage = param("resistanceGOhm",240,20,500);
const volume = param("volume",0.54,0,1);
const zoom = param("zoom",1,0.72,3.2);
mgfx.params.visible = false;

// World coordinates in mm. Only the two smooth conducting spheres participate
// in the field solve. Reflect each point charge in the opposite sphere until
// the potentials are -1 V and 0 V. Image weights are q / (4 pi epsilon_0) in V mm.
const R = 128, r = 53, height = 423, beltWidth = 52, rollerRadius = 21;
const bottom=130, top=392, beltLength=2*(top-bottom)+tau*(rollerRadius+1);
const epsilon0=8.8541878128e-12, beltDensity=16e-6; // C/m², magnitude
const currentAt=v=>beltDensity*beltWidth*0.001*v;
const nominalD=R+r+154;
function electrodes(g) {
    const D = R+g+r;
    const images = [];
    let x = 0, q = -R, sum = 0;
    while (Math.abs(q)>1e-9) {
        images.push([x,q]);
        if (q<0) sum -= q;
        const center = q<0 ? D : 0, radius = q<0 ? r : R;
        const k = radius/(x-center);
        x = center+radius*k;
        q *= -Math.abs(k);
    }
    function field([px,py,pz]) {
        let fx=0, radial=0;
        const y=py-height, rho2=y*y+pz*pz;
        for (const [xi,w] of images) {
            const dx=px-xi, d2=dx*dx+rho2;
            const f=w/(d2*sqrt(d2));
            fx+=dx*f;
            radial+=f;
        }
        return [fx,y*radial,pz*radial];
    }
    // A peak field criterion for spark inception at the grounded ball in
    // ambient air. Model corona on the dome as a separate voltage ceiling.
    const air = 3000; // V/mm
    return {D,g,field,C:4*PI*epsilon0*sum*0.001,
        strike:air/Math.abs(field([D-r,height,0])[0]),
        limit:air/Math.abs(field([R,height,0])[0])};
}

let pair, charge, volts=0, joules=0, lastKV=0, travel=0, velocity=0;
let motor=true, paused=false, muted=false, cut=false, lines=false, panel=false;
let sparkAge=1, scatter=1, sparkGap=0, sparks=[], fieldLines=[];
const lightSamples = new Float32Array(16*4);

// Midpoint displacement around a field line. The ends of the conducting
// path stay on the metal. Branches dwindle before reaching either terminal.
function discharge() {
    const a = (rand()-0.5)*0.36, b = (rand()-0.36)*0.35;
    let p = add([pair.D,height,0],mul(unit([-1,a,b]),r));
    const path = [p];
    for (let i=0;i<64;i++) {
        const step = pair.g/48;
        const mid = add(p,mul(unit(pair.field(p)),step/2));
        p=add(p,mul(unit(pair.field(mid)),step));
        if (hypot(...sub(p,[0,height,0]))<R) break;
        path.push(p);
    }
    path.push(add([0,height,0],mul(unit(sub(p,[0,height,0])),R)));
    const main=Array.from({length:65},(_,i)=>{
        const k=i*(path.length-1)/64, j=Math.floor(k);
        return mix(path[j],path[Math.min(j+1,path.length-1)],k-j);
    });
    const segments=[];
    function split(points,i,j,width) {
        if (j-i<=1) return;
        const mid=(i+j)/2, v=mix(points[i],points[j],0.5);
        const offset=[0.3*(rand()-0.5),rand()-0.5,rand()-0.5];
        const base=points[mid] ? mix(v,points[mid],0.19) : v;
        points[mid]=add(base,mul(offset,width));
        split(points,i,mid,width*0.58);
        split(points,mid,j,width*0.58);
    }
    split(main,0,64,pair.g*0.37);
    for (let i=0;i<16;i++) lightSamples.set([...main[2+4*i],1],4*i);
    function channel(points,power,branch) {
        const n=points.length-1;
        for (let i=0;i<n;i++) {
            const k=branch ? (1-i/n)**1.25 : 1;
            segments.push(...points[i],power*k*(0.78+0.44*rand()),...points[i+1],0);
        }
    }
    channel(main,1,false);
    for (let i=0;i<12;i++) {
        const t=5+Math.floor(40*rand());
        const dir=unit([-0.62-rand(),(i%2?1:-1)*(0.38+rand()),rand()-0.5]);
        const len=pair.g*(0.08+0.29*rand());
        const twig=[main[t]];
        twig[16]=add(main[t],mul(dir,len));
        split(twig,0,16,len*0.52);
        channel(twig,0.18+0.32*rand(),true);
        const tip=[twig[6]];
        tip[8]=add(tip[0],mul([-0.28,rand()-0.5,rand()-0.5],len*0.73));
        split(tip,0,8,len*0.28);
        channel(tip,0.09,true);
    }
    return new Float32Array(segments);
}

// Integrate in the plane through both centres. Arrowheads point from
// positive induced surface charge towards the negatively charged dome.
function flux() {
    const result=[];
    for (let i=-8;i<=8;i++) {
        const angle=i*0.233;
        let p=add([pair.D,height,0],mul([-cos(angle),sin(angle),0],r));
        for (let j=0;j<140;j++) {
            const u=unit(pair.field(add(p,mul(unit(pair.field(p)),2))));
            const next=add(p,mul(u,4));
            result.push(...p,1,...next,1);
            if (j%26===Math.min(18,Math.floor(pair.g/9))) {
                for (const sign of [-1,1]) {
                    const wing=add(add(p,mul(u,-6)),mul([-u[1],u[0],0],sign*3));
                    result.push(...p,1,...wing,1);
                }
            }
            p=next;
            if (hypot(...sub(p,[0,height,0]))<=R) break;
        }
    }
    return new Float32Array(result);
}

function advance(dt) {
    if (!pair || gap.value!==pair.g) {
        pair=electrodes(gap.value);
        fieldLines=[];
        if (charge===undefined) {
            // Open on a charged machine, just at the first spark.
            velocity=motor ? speed.value : 0;
            charge=pair.C*Math.min(pair.strike,currentAt(velocity)*leakage.value*1e9);
        }
        volts=charge/pair.C;
    }
    if (lines && !fieldLines.length) fieldLines=flux();
    if (paused) return;
    const target=motor ? speed.value : 0;
    const resistance=leakage.value*1e9;
    // Integrate dq/dt = |sigma| w v - q/(RC) with motor inertia. Charge,
    // not potential, is conserved when the grounded electrode moves.
    const count=Math.max(1,Math.ceil(dt*240)), h=dt/count;
    const decay=exp(-h/(pair.C*resistance));
    for (let i=0;i<count;i++) {
        sparkAge+=h;
        velocity+=(target-velocity)*(1-exp(-h/0.16));
        travel=(travel+h*velocity*1000)%beltLength;
        const current=currentAt(velocity);
        charge=charge*decay+current*resistance*pair.C*(1-decay);
        charge=Math.min(charge,pair.limit*pair.C);
        volts=charge/pair.C;
        if (volts>=pair.strike*scatter-1e-6) {
            joules=0.5*charge*volts;
            lastKV=volts/1000;
            sparkAge=0;
            sparkGap=pair.g;
            sparks=discharge();
            playSpark(joules,pair.g);
            charge=volts=0;
            scatter=0.985+0.03*rand();
        }
    }
}

// Procedural sound. A bipolar pressure pulse, a rapidly damped burst of
// coloured noise and a few much smaller restrikes excite the room.
const sampleRate=48000;
function crack(seed) {
    const noise=random(seed);
    const data=new Float32Array(sampleRate*0.24);
    const duration=0.00012+noise()*0.00017;
    for (let j=0;j<6;j++) {
        const start=j===0 ? 0 : Math.floor(sampleRate*(0.0003+noise()**2*0.026));
        const strength=j===0 ? 1 : (0.07+noise()*0.35)*exp(-start/620);
        let low=0, high=0;
        for (let i=0;i<2400;i++) {
            const t=i/sampleRate, s=t/duration;
            const n=noise()*2-1;
            low+=0.65*(n-low);
            high+=0.09*(low-high);
            data[start+i]+=strength*((1-s)*exp(-s) + 1.2*(low-high)*exp(-t/0.003)
                + 0.41*high*exp(-t/0.011));
        }
    }
    // Sparse early wall returns and a diffuse high-frequency roll-off.
    for (const delay of [229,467,853,1319,1933]) {
        let filter=0;
        for (let i=delay;i<data.length;i++) {
            filter+=0.52*(data[i-delay]-filter);
            data[i]+=filter*(delay===229 ? -0.34 : 0.24);
        }
    }
    for (let i=0;i<data.length;i++) data[i]=Math.tanh(1.6*data[i]);
    return data;
}

let audio, master, whirr, drive, hiss;
const sounds=[], dice=random(127);
function startAudio() {
    if (typeof AudioContext==="undefined") return;
    if (!audio) {
        audio=new AudioContext();
        master=audio.createGain();
        master.gain.value=volume.value;
        master.connect(audio.destination);
        // Precompute independent variations so no synthesis blocks a flash.
        for (let i=0;i<9;i++) {
            const data=crack(4351+i*61);
            const buffer=audio.createBuffer(1,data.length,sampleRate);
            buffer.getChannelData(0).set(data);
            sounds.push(buffer);
        }
        const loop=audio.createBuffer(1,sampleRate,sampleRate);
        const samples=loop.getChannelData(0);
        let smooth=0;
        for (let i=0;i<samples.length;i++) {
            const phase=tau*i/sampleRate;
            smooth+=0.08*(dice()*2-1-smooth);
            samples[i]=0.19*sin(35*phase)+0.08*sin(70*phase)+0.04*sin(210*phase)
                + smooth*(0.44+0.13*sin(6*phase));
        }
        drive=audio.createGain();
        drive.gain.value=0;
        whirr=audio.createBufferSource();
        whirr.buffer=loop;
        whirr.loop=true;
        whirr.connect(drive).connect(master);
        whirr.start();
        // Sparse high-passed ticks as the surface field approaches inception.
        const corona=audio.createBufferSource();
        const air=audio.createBuffer(1,sampleRate*2,sampleRate);
        const ticks=air.getChannelData(0);
        let prev=0, envelope=0;
        for (let i=0;i<ticks.length;i++) {
            const n=dice()-0.5;
            if (dice()<0.003) envelope=dice()**2;
            ticks[i]=(n-prev)*(0.04+envelope);
            envelope*=0.976;
            prev=n;
        }
        hiss=audio.createGain();
        hiss.gain.value=0;
        corona.buffer=air;
        corona.loop=true;
        corona.connect(hiss).connect(master);
        corona.start();
    }
    if (audio.state!=="running") audio.resume().catch(()=>{});
}
function playSpark(energy,mm) {
    // The browser clock can be stopped pending a gesture even after resume().
    if (!audio || muted || audio.state!=="running" || audio.currentTime<=0) return;
    const src=audio.createBufferSource(), level=audio.createGain();
    src.buffer=sounds[Math.floor(dice()*sounds.length)];
    src.playbackRate.value=(0.94+0.13*dice())*(154/mm)**0.27;
    level.gain.value=Math.min(0.92,1.27*sqrt(energy));
    src.connect(level).connect(master);
    src.onended=()=>{src.disconnect();level.disconnect();};
    src.start();
}

// Indexed meshes. A per-vertex translation weight lets the earth lead flex
// with the stand. Profiles run from bottom to top in radius/height pairs.
const STEEL=0, DOME=1, BALL=2, BRASS=3, BLACK=4, ENAMEL=5, RUBBER=6,
    BELT=7, RED=8, METER=9, PILOT=10, DIAL=11, SCREW=12, CERAMIC=13;
const vertexFloats=11; // position, material, normal, translation weight, local coordinates
function assembly() {
    const v=[], indices=[];
    let weight=0, first=0;
    function vertex(p,n,m,uv=[0,0,0]) {
        v.push(...p,m,...n,weight,...uv);
    }
    function connect(count) {
        const k=v.length/vertexFloats-count*2;
        for (let i=0;i<count;i++) {
            const a=k+i,b=k+(i+1)%count;
            indices.push(a,b,a+count,b,b+count,a+count);
        }
    }
    function section() {
        const range={first,count:indices.length-first};
        first=indices.length;
        return range;
    }
    const up=([x,y,z])=>[x,y,z], front=([x,y,z])=>[x,-z,y], side=([x,y,z])=>[y,-x,z];
    function turn(at,profile,mat,n=48,orient=up) {
        for (let j=0;j<profile.length;j++) {
            const [rad,h]=profile[j], a=profile[Math.max(j-1,0)], b=profile[Math.min(j+1,profile.length-1)];
            const [dr,dy]=unit(sub(b,a));
            for (let i=0;i<n;i++) {
                const x=sin(tau*i/n),z=cos(tau*i/n);
                vertex(add(at,orient([x*rad,h,z*rad])),orient([x*dy,-dr,z*dy]),mat,[x*rad,-z*rad,h]);
            }
            if (j) connect(n);
        }
    }
    function cylinder(at,rad,len,mat,orient=up,n=40) {
        const f=Math.min(rad*0.08,len*0.22,1);
        turn(at,[[0,0],[rad-f,0],[rad,f],[rad,len-f],[rad-f,len],[0,len]],mat,n,orient);
    }
    function box(at,w,depth,radius,profile,mat) {
        const nx=w/2-radius,nz=depth/2-radius,steps=8;
        for (let j=0;j<profile.length;j++) {
            const [inset,y]=profile[j],rr=radius-inset;
            const [dr,dy]=unit(sub(profile[Math.min(j+1,profile.length-1)],profile[Math.max(0,j-1)]));
            for (let k=0;k<4;k++) {
                for (let i=0;i<=steps;i++) {
                    const a=(k+i/steps)*PI/2, x=sin(a), z=cos(a);
                    const u=(k<2?nx:-nx)+x*rr, t=(k===1||k===2?-nz:nz)+z*rr;
                    vertex(add(at,[u,y,t]),[x*dy,dr,z*dy],mat,[u,y,t]);
                }
            }
            if (j) connect(4*(steps+1));
            if (j===0||j===profile.length-1) {
                const top=j>0, count=4*(steps+1), start=v.length/vertexFloats-count;
                for (let k=1;k<count-1;k++)
                    indices.push(start,start+k+(top?0:1),start+k+(top?1:0));
            }
        }
    }
    function tube(points,rad,mat,sides=12,flex=false) {
        let u;
        for (let j=0;j<points.length;j++) {
            const p=points[j], dir=unit(sub(points[Math.min(j+1,points.length-1)],points[Math.max(j-1,0)]));
            if (!u) u=Math.abs(dir[0])<0.8 ? [1,0,0] : [0,0,1];
            const axis=unit(cross(dir,u));
            u=cross(axis,dir);
            if (flex) {
                const t=clamp((j/(points.length-1)-0.24)*2,0,1);
                weight=t*t*(3-2*t);
            }
            for (let i=0;i<sides;i++) {
                const normal=add(mul(u,cos(tau*i/sides)),mul(axis,sin(tau*i/sides)));
                vertex(add(p,mul(normal,rad)),normal,mat);
            }
            if (j) connect(sides);
        }
    }
    function cable(points,rad,mat,flex=false) {
        const path=[points[0]];
        for (let i=0;i<points.length-1;i+=3) {
            const [a,b,c,d]=points.slice(i,i+4);
            for (let j=1;j<=24;j++) {
                const t=j/24;
                path.push(mix(mix(mix(a,b,t),mix(b,c,t),t),mix(mix(b,c,t),mix(c,d,t),t),t));
            }
        }
        tube(path,rad,mat,16,flex);
    }
    const origin=[0,0,0];
    // Powder coated motor housing, recessed bottom flange, rubber feet.
    for (const x of [-107,107]) for (const z of [-76,76]) {
        cylinder([x,0,z],15,12,RUBBER);
        cylinder([x,7,z],15.3,2,STEEL);
    }
    box(origin,258,190,19,[[4,9],[1,10],[0,12],[0,17],[1,19],[4,19]],BLACK);
    box(origin,254,186,17,[[3,19],[0.5,19],[0,20],[0,22],[1,23],[3,23]],STEEL);
    box(origin,252,184,16,[[3,23],[0.3,23],[0,24],[0,80],[0.65,83],[2,85],[5,87],[8,87.5],[11,87.5]],ENAMEL);
    for (const x of [-106,106]) for (const z of [-72,72]) cylinder([x,87,z],4,2,SCREW);
    for (const x of [-110,110]) for (const y of [30,77]) cylinder([x,y,91],2.7,2.4,SCREW,front);
    // Faux ivory moving-coil instrument marked in kV and its glass bezel.
    turn([-65,55,91],[[0,0],[30,0],[30,2],[29,5],[26,6],[25,4],[0,4]],BLACK,72,front);
    cylinder([-65,55,95],25.8,2.1,BRASS,front,72);
    cylinder([-65,55,96.8],24,0.6,METER,front,72);
    turn([0,54,91],[[0,0],[24,0],[24,3],[22,5],[18,5],[18,14],[16.5,18],[13,19],[0,19]],DIAL,96,front);
    cylinder([0,54,110],11.5,0.7,STEEL,front,64);
    cylinder([41,55,91],9,6,STEEL,front);
    turn([41,55,96],[[7,0],[7,2],[5,5],[2,6],[0,6]],PILOT,32,front);
    cylinder([82,55,91],11,6,BLACK,front);
    cylinder([82,55,97],8,4,BRASS,front);
    cylinder([82,55,101],7,21,RED,front);
    for (let i=0;i<4;i++) cylinder([82,55,122+i*3],6.4-i*0.56,2.5,RED,front);
    // Mains lead and strain relief emerging behind the case.
    cylinder([-86,40,-120],9,29,BLACK,front);
    cable([[-86,40,-120],[-86,40,-250],[-260,4,-185],[-342,4,-155],
           [-440,4,-119],[-533,4,-147],[-880,4,-256]],4,RUBBER);
    // Stepped clamp for the clear tube.
    turn(origin,[[0,88],[71,88],[72,89],[71,93],[60,94],[58,96],[58,101],[57,102],[0,102]],BLACK,96);
    cylinder([0,95,0],59,3,BRASS,up,96);
    for (let i=0;i<8;i++) {
        const a=i*tau/8;
        cylinder([65*cos(a),93,65*sin(a)],3.9,3,STEEL,up,6);
    }
    // Two rollers on parallel axles. The belt goes up the +X side of
    // the mechanism, over the top roller and back down the other side.
    const rot=([x,y,z])=>[0.8*x-0.6*z,y,0.6*x+0.8*z];
    const axle=p=>rot(front(p));
    cylinder(rot([0,102,-36]),6,top-93,CERAMIC);
    // Drive coupling on the lower axle, behind the belt.
    cylinder(rot([0,101,-36]),10,bottom-101,BLACK);
    cylinder(rot([0,bottom,-43]),11,13,STEEL,axle);
    for (const y of [bottom,top]) {
        cylinder(rot([0,y,-42]),5,80,STEEL,axle);
        cylinder(rot([0,y,-29]),rollerRadius,58,y===bottom?CERAMIC:BLACK,axle,64);
        for (const z of [-30,29]) cylinder(rot([0,y,z]),21.5,1.5,BRASS,axle,64);
        cylinder(rot([0,y,31]),10,3,BLACK,axle);
        cylinder(rot([0,y,34]),6,5,STEEL,axle,6);
        // Pointed electrodes facing the charged side, with a small air gap.
        const h=y+(y===bottom?5:-5);
        cylinder(rot([35,h,-25]),3.5,50,BRASS,axle);
        for (let j=-22;j<=22;j+=4) tube([rot([35,h,j]),rot([24.6,h,j])],0.65,BRASS,6);
    }
    tube([[35,101,0],[35,135,0]].map(rot),2.5,BRASS);
    // Terminate on the rear half so the contact remains visible in section.
    tube([rot([35,387,0]),[61,387,14],[90,411,-6],[126,411,-10]],3,BRASS);
    cylinder([122,411,-10],8,4,BRASS,side);
    // Wrap the dielectric strip over the rollers, keeping arc length as UV.
    let previous, length=0;
    for (let half=0;half<2;half++) {
        for (let i=0;i<=32;i++) {
            const a=(half+i/32)*PI;
            const n=[cos(a),sin(a),0], p=add([0,half?bottom:top,0],mul(n,rollerRadius+1));
            if (previous) length+=hypot(...sub(p,previous));
            for (const z of [-beltWidth/2,beltWidth/2]) vertex(rot(add(p,[0,0,z])),rot(n),BELT,[z,length,0]);
            if (previous) {
                const k=v.length/vertexFloats-4;
                indices.push(k,k+2,k+1,k+1,k+2,k+3);
            }
            previous=p;
        }
    }
    const k=v.length/vertexFloats-2;
    for (const z of [-beltWidth/2,beltWidth/2]) vertex(rot([22,top,z]),rot([1,0,0]),BELT,[z,length+top-bottom,0]);
    indices.push(k,k+2,k+1,k+1,k+2,k+3);
    // A thick red flexible lead joins the two binding posts. All parts
    // after it move with the small sphere (weight = 1).
    cable([[82,55,132],[82,55,158],[114,4,164],[165,4,151],
           [232,4,134],[297,4,145],[324,12,102],
           [337,16,82],[nominalD,30,74],[nominalD,30,55]],4,RED,true);
    const base=[nominalD,0,0];
    turn(base,[[0,0],[62,0],[64,3],[64,5],[69,6],[70,9],[70,15],[69,18],[65,20],
        [52,23],[45,27],[36,35],[32,43],[32,49],[30,51],[0,51]],BLACK,96);
    cylinder([nominalD,13,0],70.3,3,BRASS,up,96);
    cylinder([nominalD,30,32],9,13,BRASS,front);
    cylinder([nominalD,30,44],7,15,RED,front);
    cylinder([nominalD,49,0],24,6,BRASS);
    turn(base,[[20,54],[20,60],[16,63],[16,103],[14,107],[11,109],[0,109]],BLACK,64);
    for (let i=0;i<8;i++) cylinder([nominalD,63+5*i,0],17.5,2.7,RUBBER,up,64);
    cylinder([nominalD,107,0],14,8,BRASS);
    cylinder([nominalD,114,0],8,262,STEEL);
    cylinder([nominalD,351,0],11,14,BRASS);
    cylinder([nominalD,365,0],15,9,STEEL);
    function sphere(cx,radius,from,mat,n) {
        const profile=[];
        for (let i=0;i<=n/2;i++) {
            const a=from+(PI/2-from)*2*i/n;
            profile.push([radius*cos(a),radius*sin(a)]);
        }
        turn([cx,height,0],profile,mat,n);
    }
    sphere(nominalD,r,-PI/2,BALL,96);
    weight=0;
    // Hollow terminal with a smoothly turned edge around the column.
    sphere(0,R,-Math.acos(56/R),DOME,160);
    turn([0,height,0],[[51,-109],[51,-114],[52,-115.8],[54,-116],[56,-115],[61,-112.5]],STEEL,112);
    const fixed=section();
    turn(origin,[[51,101],[51,318]],STEEL,112);
    const glass=section();
    return {vertices:new Float32Array(v),indices:new Uint32Array(indices),fixed,glass};
}

// A stackless bounding volume hierarchy for mirror rays. The rasterizer and
// tracer share the vertex buffer, including the earth lead's blend weights.
// A node stores the first index after its subtree so a miss skips both children.
function reflectionTree({vertices:v, indices, fixed}) {
    const order=[], nodes=[], faces=[];
    const centers=new Float32Array(fixed.count);
    for (let i=0;i<fixed.count;i+=3) {
        const a=vertexFloats*indices[i], b=vertexFloats*indices[i+1], c=vertexFloats*indices[i+2];
        if (v[a+3]===DOME || v[a+3]===BALL) continue; // intersect the spheres analytically
        for (let axis=0;axis<3;axis++) centers[i+axis]=(v[a+axis]+v[b+axis]+v[c+axis])/3;
        order.push(i);
    }
    function build(first,end) {
        const base=nodes.length;
        let left=Infinity, low=Infinity, back=Infinity, right=-Infinity, high=-Infinity, front=-Infinity;
        let wMin=1, wMax=0;
        nodes.length+=12;
        if (end-first>8) {
            for (let j=first;j<end;j++) {
                const i=order[j], x=centers[i], y=centers[i+1], z=centers[i+2];
                if (x<left) left=x;
                if (x>right) right=x;
                if (y<low) low=y;
                if (y>high) high=y;
                if (z<back) back=z;
                if (z>front) front=z;
            }
            const lengths=[right-left,high-low,front-back];
            const axis=lengths.indexOf(Math.max(...lengths));
            const pivot=[left,low,back][axis]+lengths[axis]*0.5;
            let split=first;
            for (let j=first;j<end;j++) {
                const tri=order[j];
                if (centers[tri+axis]<pivot) {
                    order[j]=order[split];
                    order[split++]=tri;
                }
            }
            if (split===first || split===end) split=(first+end)>>1;
            const a=build(first,split), b=build(split,end);
            for (let k=0;k<3;k++) {
                nodes[base+k]=Math.min(nodes[a+k],nodes[b+k]);
                nodes[base+4+k]=Math.max(nodes[a+4+k],nodes[b+4+k]);
            }
            wMin=Math.min(nodes[a+8],nodes[b+8]);
            wMax=Math.max(nodes[a+9],nodes[b+9]);
            nodes[base+7]=0;
        } else {
            nodes[base+7]=end-first;
            for (let j=first;j<end;j++) {
                for (let k=0;k<3;k++) {
                    const idx=indices[order[j]+k], i=idx*vertexFloats;
                    faces.push(idx);
                    left=Math.min(left,v[i]); right=Math.max(right,v[i]);
                    low=Math.min(low,v[i+1]); high=Math.max(high,v[i+1]);
                    back=Math.min(back,v[i+2]); front=Math.max(front,v[i+2]);
                    wMin=Math.min(wMin,v[i+7]); wMax=Math.max(wMax,v[i+7]);
                }
            }
            nodes[base]=left; nodes[base+1]=low; nodes[base+2]=back;
            nodes[base+4]=right; nodes[base+5]=high; nodes[base+6]=front;
        }
        nodes[base+3]=nodes.length/12;
        nodes[base+8]=wMin; nodes[base+9]=wMax;
        nodes[base+10]=first*3; nodes[base+11]=0;
        return base;
    }
    build(0,order.length);
    return {nodes:new Float32Array(nodes),faces:new Uint32Array(faces)};
}

const common=/* wgsl */`
struct Frame {
    eye:vec4f, right:vec4f, up:vec4f, back:vec4f,
    // Small sphere X, flash, voltage fraction, field strength fraction.
    state:vec4f,
    // Belt phase, drive setting, section, pilot.
    machine:vec4f,
    samples:array<vec4f,16>,
    display:vec4f
}
@group(0) @binding(0) var<uniform> f:Frame;
const H=${height}.0;
const R=${R}.0;
const BALL=${r}.0;
const ice=vec3f(0.49,0.78,1.0);
const amber=vec3f(1,0.47,0.16);
const uvLight=vec3f(0.29,0.14,1.0);
fn size() -> vec2f { return vec2f(f.up.w,f.back.w); }
fn world(p:vec3f,weight:f32) -> vec3f {
    return p+vec3f(weight*(f.state.x-${nominalD}.0),0,0);
}
fn sq(x:f32) -> f32 { return x*x; }
fn cameraRay(pixel:vec2f) -> vec3f {
    let uv=(pixel-size()*0.5)/f.right.w;
    return f.right.xyz*uv.x-f.up.xyz*uv.y-f.back.xyz;
}
// The camera and the mirrors see the same continuous blue studio surround.
// Its lighting is fixed in world space, independent of the camera orientation.
fn studioWall(o:vec3f,d:vec3f) -> vec3f {
    let center=vec3f(139,250,0);
    let offset=o-center;
    let b=dot(offset,d);
    let wall=offset+d*(sqrt(max(0.0,b*b+sq(2200.0)-dot(offset,offset)))-b);
    let glow=exp(-sq((wall.y+220.0)/815.0)-0.65*sq(wall.x/1840.0));
    return vec3f(0.005,0.007,0.012)+vec3f(0.018,0.032,0.055)*glow;
}
fn benchFade(p:vec2f) -> f32 {
    return smoothstep(325.0,710.0,length((p-vec2f(120,0))*vec2f(0.67,1.0)));
}
fn hash(p:vec2f) -> f32 {
    var p3=fract(p.xyx*vec3f(0.1031,0.1030,0.0973));
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
}
fn noise(p:vec2f) -> f32 {
    let i=floor(p);
    let s=fract(p);
    let t=s*s*(3.0-2.0*s);
    return mix(mix(hash(i),hash(i+vec2f(1,0)),t.x),
               mix(hash(i+vec2f(0,1)),hash(i+1.0),t.x),t.y);
}
fn rect(p:vec2f, halfSize:vec2f, blur:f32) -> f32 {
    let d=abs(p)-halfSize;
    return 1.0-smoothstep(-blur,blur,max(d.x,d.y));
}
fn project(p:vec3f) -> vec4f {
    let v=p-f.eye.xyz;
    let z=-dot(v,f.back.xyz);
    return vec4f(vec2f(dot(v,f.right.xyz),dot(v,f.up.xyz))*2.0*f.right.w/size(),z-20.0,z);
}
@vertex fn quad(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
    return vec4f(f32(i&1u)*4.0-1.0,f32(i>>1u)*4.0-1.0,0,1);
}
`;

const shadowSize=[1792,896];
const room=common+/* wgsl */`
// Project the same meshes that are drawn in the scene along the key light.
// Store three height ranges separately so contact shadows stay sharp.
const mapSize=vec2f(${shadowSize.join(",")});
const keyDir=normalize(vec3f(-0.59,0.89,0.73));
const rimDir=normalize(vec3f(0.59,0.48,-0.93));
const keySlope=-keyDir.xz/keyDir.y;
fn shadowUV(p:vec2f) -> vec2f { return (p+vec2f(960,512))/mapSize; }
struct Caster {
    @builtin(position) clip:vec4f,
    @location(0) height:f32
}
@vertex fn projectShadow(@location(0) pos:vec4f,@location(1) n:vec4f) -> Caster {
    let p=world(pos.xyz,n.w);
    let uv=shadowUV(p.xz+keySlope*p.y);
    return Caster(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),p.y);
}
@fragment fn imprint(c:Caster) -> @location(0) vec4f {
    let h=c.height;
    let near=smoothstep(5,13,h);
    let mid=smoothstep(22,55,h);
    return vec4f(1.0-near,near*(1.0-mid),mid*(1.0-smoothstep(96,148,h)),1);
}

@group(0) @binding(1) var shadowMap:texture_2d<f32>;
@group(0) @binding(2) var linear:sampler;
fn coverage(uv:vec2f) -> vec3f { return textureSampleLevel(shadowMap,linear,uv,0).rgb; }
fn shadow(p:vec2f) -> f32 {
    let uv=shadowUV(p);
    var mask=coverage(uv);
    var dir=vec2f(1,0);
    for (var j=1;j<=20;j++) {
        dir=mat2x2f(-0.73737,0.67549,-0.67549,-0.73737)*dir;
        let offset=dir*sqrt(f32(j)*0.05)/mapSize;
        mask.x+=coverage(uv+2.0*offset).x;
        mask.y+=coverage(uv+7.0*offset).y;
        mask.z+=coverage(uv+21.0*offset).z;
    }
    mask/=21.0;
    let shade=max(mask.x,max(mask.y,mask.z));
    let base=length(max(abs(p)-vec2f(110,76),vec2f(0)))-19.0;
    let stand=length(p-vec2f(f.state.x,0))-63.0;
    let contact=smoothstep(-13,17,base)*smoothstep(-1,12,stand);
    // High objects cast broad penumbrae under the large studio light.
    let q=p-keySlope*H;
    let high=exp(-sq(length(q)/176.0))+0.42*exp(-sq(length(q-vec2f(f.state.x,0))/131.0));
    return (0.09+0.91*contact)*(1.0-0.77*shade)*(1.0-0.38*high);
}

// Subtle grain on a dark, oiled wood surface. Suppress fine fibres as the
// pixel footprint grows at grazing incidence.
fn walnut(p:vec2f,footprint:f32) -> f32 {
    let swirl=noise(p*vec2f(0.003,0.012));
    let y=p.y+swirl*9.0+1.3*noise(p*vec2f(0.014,0.039));
    let q=vec2f(p.x,y);
    let grain=noise(q*vec2f(0.009,0.16));
    let pores=noise(q*vec2f(0.082,0.96));
    let ring=sin(y*1.47+grain*5.5);
    return 0.72+0.43*swirl+(grain-0.5)*0.34*(1.0-smoothstep(3,14,footprint))+
        ((pores-0.5)*0.37+0.09*ring)*(1.0-smoothstep(0.7,5.0,footprint));
}
fn environment(o:vec3f,ray:vec3f,cone:f32) -> vec3f {
    let backdrop=studioWall(o,ray);
    if (ray.y>=-0.001) { return backdrop; }
    let t=-o.y/ray.y;
    let p=o.xz+ray.xz*t;
    let fade=benchFade(p);
    if (fade>=1.0) { return backdrop; }
    let grain=walnut(p,t*cone/(-ray.y));
    let lamp=exp(-sq((p.x+158.0)/454.0)-sq((p.y-132.0)/404.0));
    let sheen=exp(-sq((p.x-347.0)/231.0)-sq((p.y+120.0)/347.0));
    var bench=vec3f(0.131,0.068,0.036)*(0.62+0.69*lamp)*grain;
    bench+=ice*0.10*sheen+vec3f(0.032,0.045,0.065)*exp(-sq((p.y+270.0)/212.0));
    bench*=shadow(p);
    bench+=vec3f(0.079,0.008,0.002)*exp(-sq(p.x/121.0)-sq((p.y-105.0)/46.0));
    bench+=uvLight*0.048*f.state.y*exp(-sq((p.x-214.0)/240.0)-sq(p.y/181.0));
    return mix(bench,backdrop,fade);
}
@fragment fn background(@builtin(position) frag:vec4f) -> @location(0) vec4f {
    return vec4f(environment(f.eye.xyz,normalize(cameraRay(frag.xy)),1.0/f.right.w),1);
}
`;

const modelShader=room+/* wgsl */`
struct Surface {
    @builtin(position) clip:vec4f,
    @location(0) p:vec3f, @location(1) n:vec3f, @location(2) local:vec3f,
    @location(3) @interpolate(flat) material:u32
}
@vertex fn model(@location(0) pos:vec4f,@location(1) n:vec4f,@location(2) local:vec3f) -> Surface {
    let p=world(pos.xyz,n.w);
    return Surface(project(p),p,n.xyz,local,u32(pos.w));
}

// Area lights above the worktop. No painted reflections: the softboxes
// are the same key and rim sources used for the hardware's diffuse light.
fn softbox(d:vec3f,axis:vec3f,halfSize:vec2f,blur:f32) -> f32 {
    if (dot(d,axis)<=0.0) { return 0.0; }
    let right=normalize(cross(vec3f(0,1,0),axis));
    let p=vec2f(dot(d,right),dot(d,cross(axis,right)))/max(0.01,dot(d,axis));
    let q=abs(p)-halfSize;
    let edge=length(max(q+0.05,vec2f(0)))+min(0.0,max(q.x,q.y))-0.05;
    return 1.0-smoothstep(-blur,blur,edge)+0.15*exp(-max(edge,0.0)*6.5);
}
fn lighting(d:vec3f,blur:f32) -> vec3f {
    let sky=smoothstep(0.01,0.98,d.y);
    let key=softbox(d,keyDir,vec2f(0.34,0.52),0.075+blur);
    let rim=softbox(d,rimDir,vec2f(0.095,0.39),0.025+blur);
    let fill=softbox(d,normalize(vec3f(0.90,0.23,0.45)),vec2f(0.092,0.64),0.023+blur);
    let side=softbox(d,normalize(vec3f(-1,0.14,-0.54)),vec2f(0.067,0.64),0.018+blur);
    let overhead=softbox(d,normalize(vec3f(-0.11,1,-0.47)),vec2f(0.98,0.086),0.038+blur);
    return vec3f(0.094,0.146,0.205)*sky+vec3f(0.84,0.91,1.0)*key*1.62+
        vec3f(1,0.73,0.43)*rim*1.9+ice*(1.12*fill+1.5*side+1.63*overhead);
}
fn studio(p:vec3f,d:vec3f,blur:f32) -> vec3f {
    let ground=smoothstep(0.01,0.8,-d.y);
    return mix(studioWall(p,d),vec3f(0.11,0.06,0.04),ground)+lighting(d,blur);
}
fn flash(p:vec3f,n:vec3f,d:vec3f) -> vec3f {
    if (f.state.y<=0.0) { return vec3f(0); }
    var glow=0.0;
    for (var i=0;i<16;i++) {
        let v=f.samples[i].xyz-p;
        let s=dot(v,v)+2.0;
        let l=v*inverseSqrt(s);
        let spec=exp(-max(0.0,1.0-dot(l,d))*93.0);
        glow+=(3.0*max(0.0,dot(l,n))+78.0*spec)*152.0/(64.0+s);
    }
    return f.state.y*glow*vec3f(0.37,0.22,1.0);
}
fn disc(p:vec2f,r:f32) -> f32 {
    return 1.0-smoothstep(r-0.45,r+0.45,length(p));
}
fn stroke(p:vec2f,a:vec2f,b:vec2f,w:f32) -> f32 {
    let v=b-a;
    return disc(p-mix(a,b,saturate(dot(p-a,v)/dot(v,v))),w);
}
fn gauge(p:vec2f) -> vec3f {
    let q=p+vec2f(0,10);
    let a=atan2(q.x,q.y);
    let len=length(q);
    let red=vec3f(0.64,0.019,0.006);
    let ink=vec3f(0.009,0.012,0.016);
    var c=vec3f(0.79,0.63,0.39)*(0.76-0.26*smoothstep(16,24,length(p)));
    if (abs(a)<0.807) {
        let k=a/0.08;
        let tick=abs(fract(k+0.5)-0.5);
        let major=abs(fract(k/5.0+0.5)-0.5)<0.07;
        let mark=rect(vec2f(tick*2.0,len-25.0),vec2f(0.32,select(1.6,3.1,major)),0.37);
        c=mix(c,select(ink,red,a>0.46),max(mark,1.0-smoothstep(0.22,0.67,abs(len-28.0))));
    }
    // kV legend
    let l=p+vec2f(0,1);
    let glyph=max(max(stroke(l,vec2f(-4,-2),vec2f(-4,3),0.52),
                      stroke(l,vec2f(-4,-0.5),vec2f(-1.7,1.5),0.51)),
                  max(stroke(l,vec2f(-3.6,0),vec2f(-1.7,-2),0.52),
                  max(stroke(l,vec2f(-0.1,3),vec2f(2,-2),0.53),stroke(l,vec2f(2,-2),vec2f(4,3),0.53))));
    c=mix(c,ink,glyph);
    let needle=mix(-0.8,0.8,f.state.z);
    c=mix(c,red,stroke(q,vec2f(0),vec2f(sin(needle),cos(needle))*26.0,0.58));
    return mix(c,ink,disc(q,3.2));
}
`;

const hardware=modelShader+/* wgsl */`
fn materialColor(s:Surface,v:vec3f) -> vec3f {
    let m=s.material;
    let p=s.p;
    let uv=s.local.xy;
    var n=normalize(s.n);
    let micro=hash(floor(s.clip.xy))-0.5;
    let surfaceUV=vec2f(atan2(n.x,n.z+0.000001)*107.0,p.y);
    let spin=noise(surfaceUV*vec2f(0.023,4.9))-0.5;
    var color=vec3f(0.009,0.011,0.014);
    var metal=0.0;
    var shine=0.06;
    var blur=0.095;
    var ao=0.16+0.84*smoothstep(0,18,p.y);
    var emit=vec3f(0);
    if (m==${STEEL}u || m==${SCREW}u) {
        color=vec3f(0.73,0.77,0.79);
        metal=0.92;
        blur=0.058;
        if (m==${SCREW}u && abs(uv.x+0.61*uv.y)<0.72) { color*=0.055; }
    } else if (m==${BRASS}u) {
        color=vec3f(0.97,0.51,0.14);
        metal=0.86;
        blur=0.061;
    } else if (m==${ENAMEL}u) {
        color=vec3f(0.52,0.043,0.008);
        n=normalize(n+0.024*vec3f(micro,noise(p.xy*2.3)-0.5,spin));
        if (p.z>91.8) {
            for (var i=0;i<4;i++) {
                let cx=array<f32,4>(-65,0,41,82);
                let rad=array<f32,4>(30,24,9,11);
                let d=length(p.xy-vec2f(cx[i]+1.0,54.0))-rad[i];
                ao*=0.34+0.66*smoothstep(0,4,d);
            }
            let q=p.xy-vec2f(0,54);
            let a=atan2(q.x,q.y);
            if (abs(a)<2.28) {
                let k=abs(fract(a/0.45+0.5)-0.5);
                color=mix(color,vec3f(0.98,0.86,0.62),rect(vec2f(k*11.0,length(q)-27.0),vec2f(0.82,1.95),0.58));
            }
            // Earth symbol under the binding post.
            let u=p.xy-vec2f(82,33);
            let ink=max(max(rect(u,vec2f(7,0.65),0.4),rect(u+vec2f(0,3),vec2f(4.8,0.65),0.4)),
                       max(rect(u+vec2f(0,6),vec2f(2.1,0.65),0.4),rect(u-vec2f(0,3),vec2f(0.7,3),0.4)));
            color=mix(color,vec3f(0.91,0.85,0.63),ink);
        }
        if (abs(p.x)>125.8 && abs(p.z)<58.0) {
            let u=vec2f(fract(p.z/9.0+0.5)*9.0-4.5,p.y-55.0);
            let vent=length(vec2f(u.x,max(0.0,abs(u.y)-15.0)));
            color*=0.036+0.964*smoothstep(1.5,2.5,vent);
            shine*=smoothstep(1.5,2.5,vent);
            color+=vec3f(0.1,0.04,0.01)*exp(-sq((vent-2.7)/0.4));
        }
        if (p.y>87.3) { ao*=0.17+0.83*smoothstep(66,101,length(p.xz)); }
    } else if (m==${BELT}u) {
        let t=s.local.y-f.machine.x;
        let seam=exp(-sq((fract(t/${beltLength}+0.5)-0.5)*132.0));
        color=vec3f(0.69,0.58,0.38)*(0.86+0.19*noise(vec2f(uv.x,t)*0.28)-0.48*seam);
        color*=1.0-0.33*smoothstep(24,26,abs(uv.x));
        shine=0.012;
        if (p.y<315) { ao*=0.27+0.73*smoothstep(0.0,79.0,310.0-p.y); }
    } else if (m==${RED}u) {
        color=vec3f(0.61,0.027,0.009);
        shine=0.063;
        ao=0.49+0.51*smoothstep(0.0,7.0,p.y);
    } else if (m==${METER}u) {
        color=gauge(uv);
        emit=color*0.21*f.machine.w;
        shine=0.075;
    } else if (m==${DIAL}u) {
        let a=atan2(uv.x,uv.y);
        if (s.local.z<18.0) { n=normalize(n+0.21*sin(a*44.0)*vec3f(cos(a),-sin(a),0)); }
        let angle=(f.machine.y-0.5)*4.5;
        let mark=stroke(uv,vec2f(sin(angle),cos(angle))*12.3,vec2f(sin(angle),cos(angle))*21,1.35);
        color=mix(color,vec3f(0.88,0.84,0.68),mark);
    } else if (m==${PILOT}u) {
        color=vec3f(0.28,0.015,0.002);
        emit=vec3f(2.8,0.29,0.011)*f.machine.w*(0.88+0.12*sin(uv.x*2.4));
    } else if (m==${RUBBER}u) {
        shine=0.017;
        blur=0.22;
    } else if (m==${CERAMIC}u) {
        color=vec3f(0.69,0.69,0.58);
    }
    if (p.y>94.0 && p.y<350.0 && length(p.xz)<49.0) {
        ao*=0.29+0.71*smoothstep(0,32,p.y-100);
    }
    let d=reflect(-v,n);
    let fresnel=pow(1.0-saturate(dot(n,v)),5.0);
    let spec=mix(vec3f(shine+0.43*fresnel),color,metal);
    let key=max(dot(n,keyDir),0.0);
    let rim=max(dot(n,rimDir),0.0);
    let diff=vec3f(0.14,0.16,0.18)+vec3f(0.83,0.87,0.9)*key+vec3f(0.92,0.58,0.29)*rim;
    var c=color*diff*(1.0-metal)+spec*studio(p,d,blur);
    c+=flash(p,n,d)*0.41;
    c=c*ao*(0.98+0.052*micro)+emit;
    // The mains lead disappears into the same falloff as the worktop.
    if (m==${RUBBER}u && p.x < -200.0) {
        c=mix(c,studioWall(p,-v),benchFade(p.xz));
    }
    return c;
}

fn plastic(p:vec3f,n:vec3f,v:vec3f,transmitted:vec3f) -> vec3f {
    let cosine=saturate(dot(v,n));
    let fresnel=0.039+0.961*pow(1.0-cosine,5.0);
    let spec=studio(p,reflect(-v,n),0.026);
    let edge=0.37*exp(-sq((cosine-0.37)/0.027))+0.19*exp(-sq((cosine-0.5)/0.017));
    let ao=0.23+0.77*smoothstep(0.0,31.0,min(309.0-p.y,p.y-101.0));
    let base=transmitted*vec3f(0.84,0.92,0.95)*(1.0-fresnel)/(1.0+fresnel);
    return base+(spec*(fresnel+0.062)+ice*(0.021+edge))*ao;
}

@group(0) @binding(6) var inner:texture_2d<f32>;
@fragment fn acrylic(s:Surface) -> @location(0) vec4f {
    let v=normalize(f.eye.xyz-s.p);
    let n=normalize(s.n);
    let refracted=refract(-v,n,1.0/1.49);
    let q=project(s.p+refracted*4.0/max(0.1,-dot(refracted,n)));
    let transmitted=textureSampleLevel(inner,linear,0.5+q.xy/q.w*vec2f(0.5,-0.5),0).rgb;
    return vec4f(plastic(s.p,n,v,transmitted),1);
}

// A sphere pixel launches a ray from the actual point on the curved surface.
// This preserves parallax even for the column and the nearby moving electrode.
struct Node { lo:vec4f, hi:vec4f, range:vec4f }
@group(0) @binding(3) var<storage,read> tree:array<Node>;
@group(0) @binding(4) var<storage,read> vertices:array<f32>;
@group(0) @binding(5) var<storage,read> faces:array<u32>;
const stride=${vertexFloats}u;
struct SparkSegment { a:vec4f, b:vec4f }
@group(0) @binding(7) var<storage,read> sparkPath:array<SparkSegment>;

fn attr(i:u32) -> vec3f {
    return vec3f(vertices[i],vertices[i+1],vertices[i+2]);
}
fn position(i:u32) -> vec3f {
    return world(attr(i),vertices[i+7]);
}
struct Hit { t:f32, index:u32, uv:vec2f }
fn nearest(o:vec3f,d:vec3f,limit:f32) -> Hit {
    var hit=Hit(limit,0,vec2f(0));
    let inv=1.0/select(d,vec3f(1e-8),abs(d)<vec3f(1e-8));
    let shift=f.state.x-${nominalD}.0;
    var id=0u;
    let end=u32(tree[0].lo.w);
    while (id<end) {
        let node=tree[id];
        let x=node.range.xy*shift;
        let lo=node.lo.xyz+vec3f(min(x.x,x.y),0,0)-0.001;
        let hi=node.hi.xyz+vec3f(max(x.x,x.y),0,0)+0.001;
        let a=(lo-o)*inv;
        let b=(hi-o)*inv;
        let enter=min(a,b);
        let leave=max(a,b);
        let t0=max(max(enter.x,enter.y),max(0.0,enter.z));
        let t1=min(min(leave.x,leave.y),min(hit.t,leave.z));
        if (t1<t0) {
            id=u32(node.lo.w);
            continue;
        }
        id++;
        let first=u32(node.range.z);
        for (var j=first;j<first+3u*u32(node.hi.w);j+=3u) {
            let p=position(stride*faces[j]);
            let e1=position(stride*faces[j+1])-p;
            let e2=position(stride*faces[j+2])-p;
            let h=cross(d,e2);
            let det=dot(e1,h);
            if (abs(det)<1e-7) { continue; }
            let s=o-p;
            let u=dot(s,h)/det;
            if (u<0.0 || u>1.0) { continue; }
            let q=cross(s,e1);
            let v=dot(d,q)/det;
            let t=dot(e2,q)/det;
            if (v>=0.0 && u+v<=1.0 && t>0.02 && t<hit.t) {
                hit=Hit(t,j,vec2f(u,v));
            }
        }
    }
    return hit;
}
fn surfaceAt(hit:Hit,p:vec3f,pixel:vec4f) -> Surface {
    let i=hit.index;
    let a=stride*faces[i];
    let b=stride*faces[i+1];
    let c=stride*faces[i+2];
    let w=vec3f(1.0-hit.uv.x-hit.uv.y,hit.uv);
    let n=mat3x3f(attr(a+4),attr(b+4),attr(c+4))*w;
    let local=mat3x3f(attr(a+8),attr(b+8),attr(c+8))*w;
    return Surface(pixel,p,n,local,u32(vertices[a+3]));
}

// Distance to the same jagged 64-segment path used by the plasma pass.
// Account for the angular footprint of a pixel in the curved mirror.
fn reflectedArc(o:vec3f,d:vec3f,limit:f32,cone:f32) -> vec3f {
    if (f.state.y<=0.0) { return vec3f(0); }
    let middle=vec3f(0.5*(R+f.state.x-BALL),H,0);
    let bound=0.59*(f.state.x-R-BALL)+18.0;
    let rel=middle-o;
    if (length(rel-d*clamp(dot(rel,d),0.0,limit))>bound) { return vec3f(0); }
    var light=vec3f(0);
    for (var i=0;i<64;i++) {
        let a=sparkPath[i].a.xyz-o;
        let b=sparkPath[i].b.xyz-o;
        let s=a-d*dot(a,d);
        let e=b-d*dot(b,d)-s;
        let u=saturate(-dot(s,e)/max(dot(e,e),0.00001));
        let t=dot(mix(a,b,u),d);
        if (t>0.0 && t<limit) {
            let h=length(s+u*e);
            let w=0.84+cone*t;
            let core=exp(-sq(h/w))/w;
            light=max(light,vec3f(4.0,2.8,6.0)*core+uvLight*exp(-sq(h/(3.0+w))));
        }
    }
    return light*f.state.y;
}

fn interior(p:vec3f,n:vec3f) -> vec3f {
    let inner=0.025+0.2*saturate(dot(-n,normalize(vec3f(-0.5,0.75,1))));
    return ice*(inner+0.32*exp(-sq(p.z/4.8)));
}
fn mirror(p:vec3f,dir:vec3f,big:bool,pixel:vec4f) -> vec3f {
    var o=p;
    var d=dir;
    var otherDome=!big;
    var throughput=vec3f(1);
    var light=vec3f(0);
    let cone=0.005+1.0/(pixel.w*f.right.w*select(BALL,R,big));
    // Also resolve the image in the opposite sphere, without recursion.
    for (var bounce=0;bounce<2;bounce++) {
        let center=vec3f(select(f.state.x,0.0,otherDome),H,0);
        let radius=select(BALL,R,otherDome);
        let offset=center-o;
        let axis=dot(offset,d);
        let det=axis*axis+radius*radius-dot(offset,offset);
        var sphereT=10000.0;
        if (det>0.0 && axis>0.0) {
            for (var k=0;k<2;k++) {
                let t=axis+select(-1.0,1.0,k==1)*sqrt(det);
                let q=o+t*d;
                if (otherDome && (q.y<H-115.0 || (f.machine.z>0.5 && q.z>0.0))) { continue; }
                sphereT=t;
                break;
            }
        }
        let hit=nearest(o,d,sphereT);
        light+=throughput*reflectedArc(o,d,hit.t,cone);
        let q=o+d*hit.t;
        if (hit.t==sphereT && sphereT<10000.0) {
            let n=normalize(q-center);
            if (dot(n,d)>0.0) { return light+throughput*interior(q,n); }
            throughput*=vec3f(0.82,0.87,0.91);
            o=q;
            d=reflect(d,n);
            otherDome=!otherDome;
            continue;
        }
        var c=vec3f(0);
        if (hit.t<sphereT) {
            c=materialColor(surfaceAt(hit,q,pixel),-d);
        } else {
            c=environment(o,d,cone)+lighting(d,0.036);
        }
        // Apply the clear column in front of the belt or worktop.
        let a=dot(d.xz,d.xz);
        let b=dot(o.xz,d.xz);
        let disc2=b*b-a*(dot(o.xz,o.xz)-51.0*51.0);
        if (disc2>0.0 && a>1e-6) {
            let t=(-b-sqrt(disc2))/a;
            let g=o+d*t;
            if (t>0.0 && t<hit.t && g.y>101.0 && g.y<318.0) {
                c=plastic(g,normalize(vec3f(g.x,0,g.z)),-d,c);
            }
        }
        return light+throughput*c;
    }
    return light+throughput*studio(o,d,0.07);
}

@fragment fn solid(s:Surface) -> @location(0) vec4f {
    let p=s.p;
    let dx=dpdx(p);
    let dy=dpdy(p);
    let v=normalize(f.eye.xyz-p);
    let large=s.material==${DOME}u;
    if (!large && s.material!=${BALL}u) { return vec4f(materialColor(s,v),1); }
    if (large && f.machine.z>0.5 && p.z>0) { discard; }
    let center=vec3f(select(f.state.x,0.0,large),H,0);
    var n=normalize(p-center);
    if (dot(n,v)<0) { return vec4f(interior(p,n),1); }
    let y=p.y-H;
    let seam=select(0.0,exp(-sq(y/1.23)),large);
    let spin=noise(vec2f(atan2(n.x,n.z)*2.5,p.y*4.9))-0.5;
    n=normalize(n+vec3f(0,0.003*spin+0.21*y*seam,0));
    let d=reflect(-v,n);
    // One mirror pixel can cover the entire width of a lead. Trace two
    // samples there, merging them smoothly into one as the camera moves in.
    let radius=select(BALL,R,large);
    let pixels=s.clip.w*f.right.w*radius;
    let detail=d.y < -0.43 || d.x*select(-1.0,1.0,large)>0.78;
    let spread=select(0.0,1.0-smoothstep(146.0,185.0,pixels),detail);
    let count=select(1,2,spread>0.0);
    var reflected=vec3f(0);
    for (var i=0;i<count;i++) {
        let delta=(0.23*dx+0.29*dy)*spread*select(-1.0,1.0,i==1);
        let q=p+delta;
        let normal=normalize(n+delta/radius);
        reflected+=mirror(q,reflect(normalize(q-f.eye.xyz),normal),large,s.clip);
    }
    reflected/=f32(count);
    var c=reflected*vec3f(0.82,0.87,0.91)*(1.0+0.052*spin);
    c+=vec3f(0.005,0.006,0.008)+ice*0.055*pow(1.0-saturate(dot(v,n)),4.0);
    c*=1.0-0.68*seam;
    return vec4f(c+flash(p,n,d)*0.48,1);
}
`;

// Instanced, depth-tested capsules with a subpixel core. Thin branches
// still deposit light in the bloom pyramid at a distance.
const plasma=common+/* wgsl */`
struct Segment { a:vec4f, b:vec4f }
@group(0) @binding(1) var<storage,read> segments:array<Segment>;
struct Channel {
    @builtin(position) clip:vec4f,
    @location(0) uv:vec2f, @location(1) info:vec3f
}
@vertex fn arc(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32) -> Channel {
    let line=segments[j];
    let a=project(line.a.xyz);
    let b=project(line.b.xyz);
    let delta=(b.xy/b.w-a.xy/a.w)*0.5*size();
    let len=max(length(delta),0.00001);
    let dir=delta/len;
    let t=array<f32,6>(0,1,0,0,1,1);
    let side=array<f32,6>(-1,-1,1,1,-1,1);
    var cp=mix(a,b,t[i]);
    let scale=f.right.w/cp.w;
    let radius=select(max(1.0,1.06*scale)*6.0,1.55,line.b.w>0.0);
    let end=(t[i]*2.0-1.0)*radius;
    let offset=dir*end+vec2f(-dir.y,dir.x)*side[i]*radius;
    cp=vec4f(cp.xy+2.0*offset/size()*cp.w,cp.zw);
    return Channel(cp,vec2f(len*t[i]+end,side[i]*radius),vec3f(len,line.a.w,line.b.w));
}
@fragment fn gas(c:Channel) -> @location(0) vec4f {
    let x=max(0.0,max(-c.uv.x,c.uv.x-c.info.x));
    let d=length(vec2f(x,c.uv.y));
    if (c.info.z>0.0) {
        return vec4f(vec3f(0.06,0.54,0.72)*sqrt(f.state.w)*exp(-sq(d/0.68)),1);
    }
    let w=max(0.65,f.right.w*c.clip.w);
    let power=c.info.y;
    let core=exp(-sq(d/(0.38+w*0.41*power)));
    let glow=exp(-sq(d/(1.44+1.46*w)));
    let rgb=vec3f(6.1,4.9,10.2)*core*power+uvLight*glow*1.14;
    return vec4f(rgb*f.state.y*power*min(1.0,0.5+c.info.x*0.35),1);
}
`;

const optics=common+/* wgsl */`
@group(0) @binding(1) var src:texture_2d<f32>;
@group(0) @binding(2) var linear:sampler;
@group(0) @binding(3) var bloom:texture_2d<f32>;
fn rgb(uv:vec2f) -> vec3f {return textureSampleLevel(src,linear,uv,0).rgb;}
@fragment fn shrink(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let res=vec2f(textureDimensions(src));
    let uv=p.xy/floor(res*0.5);
    let o=vec2f(0.84)/res;
    let m=vec2f(o.x,-o.y);
    let sum=4.0*rgb(uv)+rgb(uv+o)+rgb(uv-o)+rgb(uv+m)+rgb(uv-m);
    return vec4f(sum/8.0,1);
}
@fragment fn spread(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let px=1.0/vec2f(textureDimensions(src));
    let uv=p.xy*px*0.5;
    var sum=vec3f(0);
    for (var x=-1;x<=1;x++) {
        for (var y=-1;y<=1;y++) {
            sum+=rgb(uv+vec2f(f32(x),f32(y))*px)*f32((2-abs(x))*(2-abs(y)));
        }
    }
    return vec4f(sum/16.0,0.73);
}
@fragment fn film(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let uv=p.xy/f.display.xy;
    let halo=textureSampleLevel(bloom,linear,uv,0).rgb;
    var c=rgb(uv)+halo*0.23;
    c*=1.19*(1.0-0.96*dot(uv-0.5,uv-0.5));
    c=max(vec3f(0),c-0.003);
    c=(c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14);
    c=pow(c,vec3f(1.0/2.2));
    return vec4f(c+(hash(p.xy)-0.5)*0.019,1);
}
`;

let yaw=0.29, pitch=0.14, camera, drag;
function viewpoint(w,h) {
    const focus=clamp((zoom.value-1)/1.08,0,1);
    const oblique=clamp((Math.abs(yaw)-0.3)*1.3,0,1);
    const tilt=clamp((pitch-0.14)*2.5,0,1);
    const span=Math.max(686+54*oblique+58*tilt+(lines?88:0),830*h/w)/zoom.value;
    const aim=mix([139,251-12*tilt+(lines?33:0),0],[205,height,0],focus);
    const back=[sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch)];
    const right=[cos(yaw),0,-sin(yaw)], up=cross(back,right);
    const distance=1380;
    camera={eye:add(aim,mul(back,distance)),right,up,back,distance,focal:h*distance/span,w,h};
    return camera;
}

function projectPoint(p) {
    const {eye,right,up,back,focal,w,h}=camera;
    const v=sub(p,eye), k=focal/-dot(v,back);
    return {x:canvas.width*(0.5+dot(v,right)*k/w),y:canvas.height*(0.5-dot(v,up)*k/h),
        scale:k*canvas.width/w};
}
function locate(e) {
    if (!camera || panel) return;
    const over=(p,radius)=>{
        const a=projectPoint(p);
        return hypot(e.clientX-a.x,e.clientY-a.y)<=a.scale*radius+3;
    };
    if (over([pair.D,height,0],r)) return "gap";
    if (over([0,54,110],24)) return "speed";
    if (over([41,55,97],13)) return "power";
    if (over([0,height,0],R)) return "dome";
}
function focusGap() { zoom.value=zoom.value>1.5 ? 1 : 2.15; }
function resetView() { yaw=0.29; pitch=0.14; zoom.value=1; }
canvas.addEventListener("mousedown",e=>{
    startAudio();
    if (panel || e.button!==0 || !camera) return;
    const action=locate(e);
    drag={x:e.clientX,y:e.clientY,yaw,pitch,action,gap:gap.value,speed:speed.value,moved:false};
});
canvas.addEventListener("mousemove",e=>{
    if (!drag) {
        const hit=locate(e);
        setCursor(hit==="gap"?"ew-resize":hit==="speed"?"ns-resize":hit?"pointer":"default");
        return;
    }
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if (hypot(dx,dy)>2) drag.moved=true;
    if (!drag.moved) return;
    if (drag.action==="gap") {
        const start=projectPoint([R+r+drag.gap,height,0]);
        const k=start.scale*cos(yaw);
        // Invert the perspective divide for motion parallel to the X axis.
        gap.value=clamp(drag.gap+dx/(k+(start.x+dx-canvas.width/2)*camera.back[0]*
            start.scale*camera.w/(camera.focal*canvas.width)),gap.min,gap.max);
    } else if (drag.action==="speed") {
        speed.value=clamp(drag.speed-dy*0.05,speed.min,speed.max);
    } else {
        yaw=clamp(drag.yaw-dx*0.006,-1.1,1.1);
        pitch=clamp(drag.pitch+dy*0.005,-0.07,0.61);
    }
});
canvas.addEventListener("mouseup",()=>{
    if (drag && !drag.moved) {
        if (drag.action==="power" || drag.action==="speed") motor=!motor;
        if (drag.action==="dome" || drag.action==="gap") focusGap();
    }
    drag=null;
});
canvas.addEventListener("blur",()=>drag=null);
canvas.addEventListener("wheel",e=>{
    if (!panel) zoom.value=clamp(zoom.value*exp(-0.066*clamp(e.deltaY,-4,4)),zoom.min,zoom.max);
});
canvas.addEventListener("keydown",e=>{
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    startAudio();
    const key=e.key.toLowerCase();
    if (key==="arrowleft" || key==="arrowright") {
        gap.value=clamp(gap.value+(key==="arrowleft"?-5:5),gap.min,gap.max);
    } else if (e.repeat) return;
    else if (key===" ") motor=!motor;
    else if (key==="m") muted=!muted;
    else if (key==="p") paused=!paused;
    else if (key==="e") lines=!lines;
    else if (key==="x") cut=!cut;
    else if (key==="f") focusGap();
    else if (key==="tab") { panel=!panel; drag=null; }
    else if (key==="escape") { panel=false; resetView(); }
    else return;
    e.preventDefault();
});
setImGuiRender(()=>{
    if (!panel || !pair) return;
    imgui.setNextWindowPos(14,32,imgui.Cond.Appearing);
    imgui.setNextWindowSize(Math.min(344,canvas.width-28),Math.min(328,canvas.height-44),imgui.Cond.Appearing);
    const flags=imgui.WindowFlags;
    if (imgui.begin("Van de Graaff",flags.NoSavedSettings|flags.NoNav|flags.NoFocusOnAppearing)) {
        imgui.text("Dome  "+(-volts/1000).toFixed(1)+" kV     "+(pair.C*1e12).toFixed(2)+" pF");
        const threshold=pair.strike*scatter;
        const ceiling=Math.min(pair.limit,currentAt(motor?speed.value:0)*leakage.value*1e9);
        const state=paused ? "Paused" : !motor || !speed.value ? "Discharging through leakage" :
            ceiling<threshold ? (ceiling===pair.limit ? "Corona limit" : "Leakage limit") : "Charging";
        imgui.progressBar(clamp(volts/threshold,0,1),-1,17,"Threshold  "+(threshold/1000).toFixed(1)+" kV");
        imgui.text(state+"   /   "+(currentAt(velocity)*1e6).toFixed(2)+" uA");
        imgui.text("Last spark   "+lastKV.toFixed(1)+" kV    "+(joules*1000).toFixed(1)+" mJ");
        imgui.separator();
        for (const [label,p] of [["Gap (mm)",gap],["Belt (m/s)",speed],["Leak (GOhm)",leakage],["Volume",volume],["Zoom",zoom]]) {
            p.value=imgui.sliderFloat(label,p.value,p.min,p.max);
        }
        if (imgui.button(motor?"Motor off":"Motor on")) motor=!motor;
        imgui.sameLine();
        if (imgui.button(paused?"Play":"Pause")) paused=!paused;
        imgui.sameLine();
        if (imgui.button(muted?"Unmute":"Mute")) muted=!muted;
        cut=imgui.checkbox("Cutaway [X]",cut);
        imgui.sameLine();
        lines=imgui.checkbox("Field lines [E]",lines);
        if (imgui.button("Focus [F]")) focusGap();
        imgui.sameLine();
        if (imgui.button("Reset view")) resetView();
        imgui.sameLine();
        if (imgui.button("Hide [Tab]")) panel=false;
        imgui.textDisabled("Hide to orbit or drag the grounded ball.");
    }
    imgui.end();
});

async function run() {
    if (!navigator.gpu) throw new Error("Van de Graaff requires WebGPU. Use mgfx run javascript/van_de_graaff.js");
    const adapter=await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device=await adapter.requestDevice();
    const context=canvas.getContext("webgpu"), format=navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format});
    const hdr="rgba16float", depth="depth24plus", samples=4;
    const frame=new Float32Array(24+lightSamples.length+4);
    const U=GPUBufferUsage;
    function buffer(size,usage) {
        return device.createBuffer({size,usage:usage|U.COPY_DST});
    }
    const uniform={buffer:buffer(frame.byteLength,U.UNIFORM)};
    const paths={buffer:buffer(4096*32,U.STORAGE)};
    const sampler=device.createSampler({minFilter:"linear",magFilter:"linear"});
    const data=assembly();
    const vertices=buffer(data.vertices.byteLength,U.VERTEX|U.STORAGE);
    const tree=reflectionTree(data);
    function storage(array) {
        const b=buffer(array.byteLength,U.STORAGE);
        device.queue.writeBuffer(b,0,array);
        return {buffer:b};
    }
    const indices=buffer(data.indices.byteLength,U.INDEX);
    device.queue.writeBuffer(vertices,0,data.vertices);
    device.queue.writeBuffer(indices,0,data.indices);
    const layout=[{arrayStride:vertexFloats*4,attributes:[
        {shaderLocation:0,offset:0,format:"float32x4"},
        {shaderLocation:1,offset:16,format:"float32x4"},
        {shaderLocation:2,offset:32,format:"float32x3"}
    ]}];
    const compile=code=>device.createShaderModule({code});
    const parts=compile(hardware), lens=compile(optics);
    function pipeline(module,vs,fs,msaa=false,output=hdr) {
        const target={format:output};
        if (fs==="gas" || fs==="spread") {
            const op=fs==="gas"?{operation:"add",srcFactor:"one",dstFactor:"one"}
                :{operation:"add",srcFactor:"src-alpha",dstFactor:"one-minus-src-alpha"};
            target.blend={color:op,alpha:op};
        }
        if (fs==="imprint") {
            const op={operation:"max",srcFactor:"one",dstFactor:"one"};
            target.blend={color:op,alpha:op};
        }
        const desc={layout:"auto",label:fs,vertex:{module,entryPoint:vs,buffers:vs==="model"||vs==="projectShadow"?layout:[]},
            fragment:{module,entryPoint:fs,targets:[target]},
            primitive:{topology:"triangle-list",cullMode:fs==="acrylic"?"back":"none"}};
        if (msaa) {
            desc.multisample={count:samples};
            desc.depthStencil={format:depth,depthWriteEnabled:fs==="solid",
                depthCompare:vs==="quad"?"always":"less"};
        }
        return device.createRenderPipeline(desc);
    }
    const stage=compile(room);
    const shadow=pipeline(stage,"projectShadow","imprint",false,"rgba8unorm");
    const shadowMap=device.createTexture({size:shadowSize,format:"rgba8unorm",
        usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}).createView();
    const scene=pipeline(stage,"quad","background",true);
    const solids=pipeline(parts,"model","solid",true);
    const glass=pipeline(parts,"model","acrylic",true);
    const arcs=pipeline(compile(plasma),"arc","gas",true);
    const down=pipeline(lens,"quad","shrink");
    const up=pipeline(lens,"quad","spread");
    const film=pipeline(lens,"quad","film",false,format);
    const bind=(p,resources)=>device.createBindGroup({layout:p.getBindGroupLayout(0),
        entries:resources.map((resource,binding)=>({binding,resource})).filter(e=>e.resource)});
    const shadowGroup=bind(shadow,[uniform]), roomGroup=bind(scene,[uniform,shadowMap,sampler]);
    const solidGroup=bind(solids,[uniform,shadowMap,sampler,storage(tree.nodes),{buffer:vertices},
        storage(tree.faces),null,paths]);
    const arcGroup=bind(arcs,[uniform,paths]);

    let targets;
    function resize(w,h) {
        if (targets && targets.w===w && targets.h===h) return;
        if (targets) for (const t of targets.textures) t.destroy();
        const textures=[];
        const scale=Math.min(1,sqrt(2400000/(w*h)));
        const width=Math.max(2,Math.round(w*scale)), tall=Math.max(2,Math.round(h*scale));
        function texture(x,y,kind=hdr,count=1) {
            const t=device.createTexture({size:[x,y],format:kind,sampleCount:count,
                usage:GPUTextureUsage.RENDER_ATTACHMENT|(count===1?GPUTextureUsage.TEXTURE_BINDING:0)});
            textures.push(t);
            return t.createView();
        }
        const inner=texture(width,tall);
        const levels=clamp(Math.floor(Math.log2(Math.min(width,tall)))-3,1,6);
        const mip=Array.from({length:levels+1},(_,i)=>texture(width>>i,tall>>i));
        targets={w,h,width,tall,textures,inner,mip,ms:texture(width,tall,hdr,samples),z:texture(width,tall,depth,samples),
            cover:bind(glass,[uniform,null,sampler,null,null,null,inner]),
            down:mip.slice(0,-1).map(view=>bind(down,[null,view,sampler])),
            up:mip.slice(1).map(view=>bind(up,[null,view,sampler])),
            print:bind(film,[uniform,mip[0],sampler,mip[1]])};
    }
    startAudio();
    let last, lastSpark, lastField, shadowGap;
    function draw(ms) {
        const dt=last===undefined?0:clamp((ms-last)/1000,0,0.1);
        last=ms;
        advance(dt);
        if (audio) {
            master.gain.value=muted||paused ? 0 : volume.value;
            drive.gain.value=0.028*Math.min(velocity,6);
            const fraction=volts/Math.min(pair.strike*scatter,pair.limit);
            hiss.gain.value=0.095*clamp((fraction-0.72)/0.28,0,1)**2;
            whirr.playbackRate.value=Math.max(0.1,velocity/(tau*rollerRadius*0.001*35));
        }
        const surface=context.getCurrentTexture(), w=surface.width||canvas.width, h=surface.height||canvas.height;
        resize(w,h);
        // All 3D passes use the capped render dimensions. Only the final
        // tone map runs at the full display resolution on HiDPI screens.
        const cam=viewpoint(targets.width,targets.tall);
        // A short photographic afterimage makes a sub-frame discharge visible.
        const flash=sparkAge>0.29 ? 0 : (0.63+sqrt(joules))*exp(-sparkAge*14)*exp(-Math.abs(sparkGap-pair.g)*0.25);
        frame.set([...cam.eye,cam.distance,...cam.right,cam.focal,...cam.up,cam.w,...cam.back,cam.h,
            pair.D,flash,clamp(volts/400000,0,1),volts/pair.strike,
            travel,speed.value/8,+cut,+motor]);
        frame.set(lightSamples,24);
        frame.set([w,h],24+lightSamples.length);
        device.queue.writeBuffer(uniform.buffer,0,frame);
        if (lastSpark!==sparks && sparks.length) {
            device.queue.writeBuffer(paths.buffer,0,sparks);
            lastSpark=sparks;
        }
        if (lines && fieldLines!==lastField) {
            device.queue.writeBuffer(paths.buffer,512*32,fieldLines);
            lastField=fieldLines;
        }
        const enc=device.createCommandEncoder(), t=targets;
        function pass3D(second) {
            const loadOp=second?"load":"clear",storeOp=second?"discard":"store";
            return enc.beginRenderPass({colorAttachments:[{view:t.ms,resolveTarget:second?t.mip[0]:t.inner,
                loadOp,storeOp,clearValue:[0,0,0,1]}],
                depthStencilAttachment:{view:t.z,depthClearValue:1,depthLoadOp:loadOp,depthStoreOp:storeOp}});
        }
        function use(pass,p,group) {
            pass.setPipeline(p);
            pass.setBindGroup(0,group);
        }
        function geometry(pass,range) {
            pass.setVertexBuffer(0,vertices);
            pass.setIndexBuffer(indices,"uint32");
            pass.drawIndexed(range.count,1,range.first);
        }
        // The light is fixed in world space. Only moving the ball and its
        // flexible lead changes the shadow cast onto the work surface.
        if (shadowGap!==pair.g) {
            const cast=enc.beginRenderPass({colorAttachments:[{view:shadowMap,
                loadOp:"clear",storeOp:"store",clearValue:[0,0,0,0]}]});
            use(cast,shadow,shadowGroup);
            geometry(cast,data.fixed);
            cast.end();
            shadowGap=pair.g;
        }
        const pass=pass3D(false);
        use(pass,scene,roomGroup);
        pass.draw(3);
        use(pass,solids,solidGroup);
        geometry(pass,data.fixed);
        use(pass,arcs,arcGroup);
        if (flash>0) pass.draw(6,sparks.length/8);
        if (lines) pass.draw(6,fieldLines.length/8,0,512);
        pass.end();
        const cover=pass3D(true);
        use(cover,glass,t.cover);
        geometry(cover,data.glass);
        cover.end();
        function print(view,p,group,loadOp="clear") {
            const out=enc.beginRenderPass({colorAttachments:[{view,loadOp,storeOp:"store",clearValue:[0,0,0,1]}]});
            use(out,p,group);
            out.draw(3);
            out.end();
        }
        for (let i=0;i<t.down.length;i++) print(t.mip[i+1],down,t.down[i]);
        for (let i=t.up.length-1;i>0;i--) print(t.mip[i],up,t.up[i],"load");
        print(surface.createView(),film,t.print);
        device.queue.submit([enc.finish()]);
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
}

await run();
