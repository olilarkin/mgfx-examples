// Nixie • four clear Z5660M-style indicators. All dimensions in millimetres.
// mgfx run javascript/nixie.js --width 1280 --height 720
// Click a tube to inspect it, drag to orbit, scroll to zoom. Tab for controls.
// Space switches the supply, 0–9 select cathodes, C clock, S sweep, R replay.

const TAU = 2 * Math.PI;
const {sin, cos, sqrt, hypot} = Math;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
function ease(t) { t = clamp(t, 0, 1); return t*t*(3 - 2*t); }
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const scale = (a, s) => a.map(v => v*s);
const unit = a => scale(a, 1 / (hypot(...a) || 1));
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const centres = [-55.5, -18.5, 18.5, 55.5];
const mid = 32.5;
const lights = 24; // quadrature points per luminous path

// A bent wire per character. Each command ends in x,y, with two optional
// cubic handles. These are centre lines, independent of fonts or raster size.
const six = [[6.5,15], [-3,3,-8.4,-1,-8.4,-6.3], [-8.4,-18,8.4,-18,8.4,-6.3],
             [8.4,4.9,-6.8,4.6,-8.3,-5.2]];
const digits = [
    [[0,15], [11.6,15,11.6,-15,0,-15], [-11.6,-15,-11.6,15,0,15]],
    [[-5.7,8.1],[1.8,15],[1.8,-15]],
    [[-8.3,7.2],[-8.3,17.9,8.3,17.5,8.3,7.2],[8.3,-1,-8.3,-4,-8.3,-15],[8.5,-15]],
    [[-8,15],[8,15],[-1.7,2.1],[10.5,4.1,12.3,-14.9,0,-15],[-4.3,-15,-7.1,-12.6,-8.5,-9]],
    [[4.5,-15],[4.5,15],[-9,-6.2],[9,-6.2]],
    [[7.5,15],[-6.6,15],[-7.6,1.4],[0,7.4,8.3,3.1,8.3,-5.6],[8.3,-17.2,-5.3,-18.1,-8.4,-9.1]],
    six,
    [[-8.5,15],[8.5,15],[-4.8,-15]],
    [[0,0.7],[-10.4,0.7,-10.4,15,0,15],[10.4,15,10.4,0.7,0,0.7],
      [-11.5,0.7,-11.5,-15,0,-15],[11.5,-15,11.5,0.7,0,0.7]],
    six.map(p => p.map(x => -x)),
];
// The thin 1 and 7 sit forward to limit obstruction of other characters.
// This depth order and the mechanics inside the bulb are approximations.
const stack = [1,7,4,2,3,5,0,9,6,8];
function path(commands) {
    const result = [commands[0]];
    for (const next of commands.slice(1)) {
        const [x,y] = result[result.length-1];
        if (next.length === 2) {
            // Keep the bisecting tangent at a bend local to the joint.
            const delta=sub(next,[x,y]);
            const span=scale(unit(delta),0.77);
            result.push(add([x,y],span),sub(next,span),next);
            continue;
        }
        const [a,b,c,d,e,f] = next;
        for (let j = 1; j <= 24; j++) {
            const u = j / 24, v = 1-u;
            result.push([x*v*v*v + 3*a*u*v*v + 3*c*u*u*v + e*u*u*u,
                         y*v*v*v + 3*b*u*v*v + 3*d*u*u*v + f*u*u*u]);
        }
    }
    return result;
}

const BRASS=0, WOOD=1, IRON=2, COPPER=3, MICA=4, BLACK=5, MESH=6, WIRE=7, GLASS=8, DECK=9, SCREW=10;
function assembly() {
    const vertices = [], indices = [], samples = [];
    let first = 0;
    function section() {
        const range = {first, count:indices.length-first};
        first = indices.length;
        return range;
    }
    function vertex(p, n, material, value=0, tangent=[0,0,0]) {
        vertices.push(...p, material, ...n, value, ...tangent);
    }
    // Stitch a pair of neighbouring rings.
    function join(n) {
        const a = vertices.length/11 - 2*n;
        for (let i = 0; i < n; i++) {
            const j = (i+1)%n;
            indices.push(a+i,a+j,a+i+n, a+j,a+j+n,a+i+n);
        }
    }
    // A profile lists radius, height and optionally local glass thickness.
    // Repeated points allow a sharp crease between two smooth surfaces.
    function turn(centre, profile, material, n=48, front=false, value=0) {
        const orient = (x,y,z) => front ? [x,-z,y] : [x,y,z];
        for (let j=0; j<profile.length; j++) {
            const [r,y,w=value] = profile[j];
            const a = profile[Math.max(j-1,0)], b = profile[Math.min(j+1,profile.length-1)];
            const [dr,dy] = unit([b[0]-a[0],b[1]-a[1]]);
            for (let i=0; i<n; i++) {
                const s = sin(i*TAU/n), c = cos(i*TAU/n);
                vertex(add(centre,orient(r*s,y,r*c)),orient(dy*s,-dr,dy*c),material,w,
                       [r*s,r*c,profile[0][0]]);
            }
            if (j) join(n);
        }
    }
    function rod(points,r,material,sides=7,digit=-1) {
        const closed = hypot(...sub(points[0],points[points.length-1])) < 0.0001;
        let side;
        for (let j=0; j<points.length; j++) {
            const prev = points[j-1] || (closed ? points[points.length-2] : points[0]);
            const next = points[j+1] || (closed ? points[1] : points[j]);
            const p = points[j], t = unit(add(unit(sub(p,prev)),unit(sub(next,p))));
            if (!side) side = Math.abs(t[2]) < 0.97 ? [0,0,1] : [1,0,0];
            const across = unit(cross(t,side));
            side = cross(across,t);
            function ring(angle, link=true) {
                for (let k=0; k<sides; k++) {
                    const phi = TAU*k/sides;
                    const radial = add(scale(across,sin(phi)),scale(side,cos(phi)));
                    const n = add(scale(radial,cos(angle)),scale(t,sin(angle)));
                    vertex(add(p,scale(n,r)),n,material,digit,t);
                }
                if (link) join(sides);
            }
            const cap = !closed && digit>=0 && !j;
            if (cap) { ring(-TAU/4,false); ring(-TAU/8); }
            ring(0,j || cap);
            if (!closed && digit>=0 && j===points.length-1) { ring(TAU/8); ring(TAU/4); }
        }
    }
    // Six gridded faces rounded at the edges.
    function box(centre, size, material, bevel=0) {
        const h = scale(size,0.5);
        for (let axis=0; axis<3; axis++) for (const dir of [-1,1]) {
            const u = (axis+1)%3, v = (axis+2)%3;
            const levels = x => bevel ? [-x,bevel-x,x-bevel,x] : [-x,x];
            const n = levels(h[u]).length;
            const base = vertices.length/11;
            for (const y of levels(h[v])) for (const x of levels(h[u])) {
                const p = [0,0,0];
                p[axis]=dir*h[axis]; p[u]=dir*x; p[v]=y;
                const core = p.map((q,i) => clamp(q,bevel-h[i],h[i]-bevel));
                const normal = bevel ? unit(sub(p,core)) : [0,0,0];
                if (!bevel) normal[axis]=dir;
                vertex(add(centre,add(core,scale(normal,bevel))),normal,material);
            }
            for (let j=0;j<n-1;j++) for (let i=0;i<n-1;i++) {
                const a = base+j*n+i;
                indices.push(a,a+1,a+n,a+1,a+1+n,a+n);
            }
        }
    }
    function screw(x,y,z,r,front=false) {
        const profile = [[r*1.26,0],[r*1.26,0.15],[r,0.21],[r,0.38],
                         [r*0.88,0.76],[r*0.64,0.93],[0,0.93]];
        turn([x,y,z],profile,SCREW,28,front,Math.sin(x*37+z));
    }
    // Walnut case, inset top, recessed controls, and turned brass hardware.
    box([0,-16.1,0],[169,26,57],WOOD,1.6);
    box([0,-2,0],[170,3.6,58],BRASS,0.6);
    box([0,-0.23,0],[165,0.46,53],DECK,0.17);
    box([0,-29.5,0],[170,2.7,58],BRASS,0.52);
    for (const x of [-79,-37,0,37,79]) {
        for (const z of [-22,22]) screw(x,0,z,1.6);
        for (const y of [-2.1,-29.6]) screw(x,y,28.92,0.85,true);
    }
    for (const s of [-1,1]) {
        const x = s*53;
        turn([x,-15.8,28.4],[[8.7,0],[8.7,0.8],[8.45,1.1],[7.9,1.4],[7.1,1.5],[6.9,1.2],[0,1.2]],BRASS,64,true);
        turn([x,-15.8,29.55],[[6.75,0],[6.6,0.8],[0,0.8]],BLACK,48,true);
        turn([x,-15.8,30],[[5.5,0],[5.6,2.4],[5.4,3.1],[4.6,3.7],[0,4.0]],s<0?BRASS:SCREW,64,true,0.37);
        for (const dx of [-11,11]) screw(x+dx,-15.8,28.48,1.65,true);
        for (const z of [-20,20]) turn([s*71,-34,z],[[5.4,0],[6,0.6],[6,3.3]],BLACK);
    }
    const casework = section();

    // Small turned stand used when a single tube is selected.
    turn([0,0,0],[[20,-11.5],[20.7,-11.2],[20.7,-10.4],[20.3,-10.16],
        [19.95,-10.16],[19.95,-2.1],[20.3,-2.1],[20.7,-1.83],[20.7,-0.42],
        [20.39,-0.13],[20.06,0],[16,0],[0,0]],BRASS,128);
    turn([0,0,0],[[20.02,-10.16],[20.24,-9.97],[20.26,-2.35],[20.02,-2.1]],BLACK,128);
    const stand=section();

    // The following geometry is instanced once per socket.
    turn([0,0,0],[[16.3,0],[16.3,0.3],[16.1,0.55],[15.75,0.64],[15.7,0.85],
        [15.7,4.9],[15.63,5],[15.7,5.13],[15.7,5.64],[15.58,5.86],[15.43,5.91],
        [14.72,5.91],[14.62,5.8],[14.62,5.8],[14.62,4.4]],BRASS,128);
    turn([0,0,0],[[14.74,4.3],[14.74,5.15],[14.5,5.3],[0,5.3]],BLACK,96);
    for (let i=0;i<13;i++) {
        const phi = TAU*i/13;
        const x = sin(phi)*9.3, z=cos(phi)*9.3;
        turn([x,5.2,z],[[1,0],[1,0.6],[0.76,0.85],[0.66,1.9],[0.51,2.2],[0.51,3],[0,3]],COPPER,12);
        if (i<10) {
            const a = (i%2===0?1:-1)*(1.6+0.62*(i%5));
            const depth = (4.5-i)*0.78;
            rod([[x,8,z],[x,9,z],[x*0.85,10,z*0.86],[a,12,depth],[a,14.5,depth],
                 [0,15.45,depth]],0.17,COPPER);
        } else if (i===10) {
            rod([[x,8,z],[x,10,z],[-10.5,12,3],[-10.5,16,4.6]],0.23,IRON);
        }
    }
    turn([0,8.2,0],[[1.36,0],[1.31,1.5],[1.16,1.9],[0,1.9]],BLACK,24);
    for (const sign of [-1,1]) {
        const y = mid+sign*17.6;
        box([0,y,0],[22.7,0.67,11.7],MICA,0.19);
        box([0,y+sign*0.43,0],[22.2,0.32,10.6],IRON,0.12);
        rod([[sign*10.86,12.3,3.5],[sign*10.86,51.6,3.5]],0.32,COPPER);
        for (const s of [-1,1]) {
            rod([[s*10.4,y,4],[s*10.4,y,5.37],[s*9.9,y,5.7]],0.39,IRON);
            turn([s*9.65,y+0.31,-0.5],[[0.95,0],[0.95,0.51],[0.72,0.74],[0,0.74]],COPPER,16);
        }
        // Insulator beads between the stacked cathodes.
        for (let j=0;j<=10;j++) {
            turn([0,y-sign*0.54,(j-5)*0.78],[[1.03,-0.29],[1.1,0],[1.03,0.29],[0,0.29]],MICA,16,true);
        }
    }
    const tube = section();
    const wires = [];
    for (let digit=0; digit<10; digit++) {
        const z = (4.5-stack.indexOf(digit))*0.78;
        const line = path(digits[digit]).map(([x,y])=>[x,y+mid,z]);
        let length=0;
        const edges=[];
        rod(line,0.115,WIRE,14,digit);
        for (let i=1;i<line.length;i++) {
            const a=line[i-1], b=line[i], d=hypot(...sub(b,a));
            edges.push({a,b,length,d});
            length+=d;
        }
        wires.push(section());
        // Equal arc-length samples are used as small local sources in the
        // lighting calculation. They move in depth when the cathode switches.
        for (let i=0;i<lights;i++) {
            const l = length*(i+0.5)/lights;
            const e = edges.find(e=>l<=e.length+e.d);
            samples.push(...add(e.a,scale(sub(e.b,e.a),(l-e.length)/e.d)),length/lights);
        }
        for (const sign of [-1,1]) {
            const end = line.reduce((a,b)=>sign*(b[1]-a[1])>0 ? b:a);
            rod([end,[end[0],mid+sign*16.2,z],[0,mid+sign*17.05,z]],0.095,IRON);
        }
        section();
    }
    const cathodes = {first:wires[0].first,count:first-wires[0].first};

    // The side plates and screen lift off with the anode in cutaway view.
    box([0,32.5,-5.15],[20.6,35.6,0.42],BLACK,0.12);
    for (const s of [-1,1]) box([s*10.56,32.1,-1.1],[0.45,38,8.2],IRON,0.16);
    // Etched hexagonal anode, bowed across the face. Each shared edge is
    // made only once. Truncate boundary cells against the metal rim.
    const face = (x,y) => [x,mid+y,7.28-0.020*x*x];
    const cell=1.04, pitch=sqrt(3)*cell;
    for (let j=-12;j<=12;j++) for (let i=-7;i<=7;i++) {
        const x=(i+0.5*(j&1))*pitch, y=1.5*j*cell;
        const point = k=>[x+cell*sin(k*TAU/6),y+cell*cos(k*TAU/6)];
        for (let k=0;k<3;k++) {
            const a=point(k), b=point(k+1), delta=sub(b,a);
            let lo=0, hi=1;
            for (let axis=0;axis<2;axis++) {
                const limit=axis===0 ? 10.1 : 17.34;
                if (Math.abs(delta[axis])<1e-5) {
                    if (Math.abs(a[axis])>limit) hi=-1;
                } else {
                    const t=(-limit-a[axis])/delta[axis], u=(limit-a[axis])/delta[axis];
                    lo=Math.max(lo,Math.min(t,u)); hi=Math.min(hi,Math.max(t,u));
                }
            }
            if (hi-lo>0.001) rod([face(...add(a,scale(delta,lo))),face(...add(a,scale(delta,hi)))],0.075,MESH,6);
        }
    }
    for (const s of [-1,1]) {
        rod([face(10.1*s,-17.4),face(10.1*s,17.4)],0.24,IRON);
        rod(Array.from({length:25},(_,i)=>face((i-12)*10.1/12,s*17.32)),0.28,IRON);
        turn([0,mid+s*16.76,6.9],[[1.4,0],[1.4,0.56],[1.22,0.78],[0.84,0.83],[0.64,0.67],
             [0.48,0.92],[0,0.94]],IRON,32,true);
    }
    const grid = section();
    // Rolled foot, cylindrical wall, blown shoulder and sealed exhaust tip.
    turn([0,5.25,0],[[13.7,0,2],[14.25,0.52,2],[14.4,1.1,1.7],[14.32,1.47,1.6],
        [14.29,1.78,1.5],[14.57,2.58,1.2],[14.6,3.3,0.91],[14.6,45.9,0.86],
        [14.56,47.2,0.87],[14.42,48.4,0.86],[14.15,49.42,0.89],[13.68,50.38,0.93],
        [12.97,51.21,0.98],[12.05,51.94,1],[10.9,52.58,1.02],[9.56,53.08,1.04],
        [7.5,53.67,1.1],[5.55,54.1,1.2],[4.45,54.52,1.28],[3.87,55.05,1.35],
        [3.47,55.97,1.45],[3.32,57.2,1.5],[2.94,58.02,1.6],[2.06,58.74,1.65],
        [1.46,59.14,1.7],[1.13,60,1.6],[0.94,61.26,1.3],[0.61,61.83,1.1],[0,62,1]],GLASS,128);
    const bulb = section();
    return {casework,stand,tube,cathodes,wires,grid,bulb,samples:new Float32Array(samples),
            vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}

const common = /* wgsl */`
struct Frame {
    eye: vec4f,   // position and elapsed time
    right: vec4f, // camera basis and focal length in pixels
    up: vec4f,    // width
    back: vec4f,  // height
    current: vec4f, // mA
    settings: vec4f, // exposure, room light, glow, selected tube or -1
    source: array<vec4f,${lights*4}>,
}
@group(0) @binding(0) var<uniform> f: Frame;
const centres = vec4f(${centres.join(',')});
const NEON = vec3f(1,0.152,0.019);
const GOLD = vec3f(1,0.633,0.331);

fn sq(x:f32) -> f32 {return x*x;}
fn hash(p:vec2f) -> f32 {
    var a = fract(p.xyx*vec3f(0.1031,0.1030,0.0973));
    a += dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
}
fn noise(p:vec2f) -> f32 {
    let i=floor(p);
    let a=fract(p);
    let k=a*a*(3.0-2.0*a);
    return mix(mix(hash(i),hash(i+vec2f(1,0)),k.x),
               mix(hash(i+vec2f(0,1)),hash(i+vec2f(1)),k.x),k.y);
}
fn size() -> vec2f { return vec2f(f.up.w,f.back.w); }
fn screen(d:vec3f) -> vec2f { return vec2f(dot(d,f.right.xyz),-dot(d,f.up.xyz)); }
fn project(p:vec3f) -> vec4f {
    let v = p - f.eye.xyz;
    let z = -dot(v,f.back.xyz);
    return vec4f(screen(v)*vec2f(2,-2)*f.right.w/size(),z-5.0,z);
}
@vertex fn quad(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
    return vec4f(f32(i&1u)*4.0-1.0,f32(i>>1u)*4.0-1.0,1,1);
}
`;

const scene = common + /* wgsl */`
// The out-of-focus bench and test equipment are shaded in world space.
fn wood(p:vec2f) -> f32 {
    var q = p * vec2f(0.065,1.22);
    q.y += 1.6*noise(q*vec2f(0.5,0.15))+0.55*noise(q);
    let ring=sin(3.1*q.y+4.3*noise(q*0.62));
    let pore=noise(q*vec2f(4,5));
    return 0.3+0.32*noise(q)+0.07*ring+0.17*pore+0.16*noise(p*5)-0.33*smoothstep(0.67,0.92,pore);
}
fn workshop(p:vec2f) -> vec3f {
    let n = noise(p*0.035);
    var c=vec3f(0.0065,0.004,0.0036)*(0.35+n+noise(p*0.098)*0.5);
    // Dark bakelite panels with the occasional illuminated meter.
    let tile = floor((p+vec2f(29,2))/vec2f(81,56));
    let id=hash(tile);
    let q = (fract((p+vec2f(29,2))/vec2f(81,56))-0.5)*vec2f(81,56);
    let panel = 1.0-smoothstep(22.0,30.0,max(abs(q.x)*0.71,abs(q.y)));
    let dial=q-vec2f(33.0*id-20.0,7);
    let rim=length(dial);
    c *= 0.43 + panel*(0.4+id);
    c += GOLD*(0.003*exp(-sq((rim-16.0)/2.5))+0.0018*exp(-sq((q.y+25.0)/2.0)));
    c += GOLD*(0.012+0.032*id)*smoothstep(0.36,0.64,id)*(1.0-smoothstep(9.0,14.0,rim))
       * (0.22+0.78*smoothstep(0.2,3.4,abs(dial.x-0.78*dial.y)));
    c += vec3f(0.023,0.008,0.002)*exp(-sq((p.x-119.0)/59.0))*n;
    // Defocused pinpoints of light, in two depth bands.
    for (var j=0; j<2; j++) {
        let g = p*(0.045+f32(j)*0.018)+17.3*f32(j);
        let cell=floor(g);
        let r=hash(cell);
        let spot=fract(g)-0.24-vec2f(hash(cell+67.0),hash(cell+7.8))*0.52;
        let d=length(spot)/(0.045+0.14*hash(cell-4.3));
        c += mix(vec3f(0.83,0.7,0.47),vec3f(1,0.34,0.069),hash(cell-8.3))
           *pow(r,12.0)*0.104*(1.0-smoothstep(0.65,1.3,d)+0.22*exp(-d*d*0.32));
    }
    return c;
}
@fragment fn room(@builtin(position) frag:vec4f) -> @location(0) vec4f {
    let uv=(frag.xy-0.5*size())/f.right.w;
    let ray=f.right.xyz*uv.x-f.up.xyz*uv.y-f.back.xyz;
    let far = f.eye.xyz+ray*(length(f.eye.xyz)+220.0);
    let p = vec2f(atan2(far.x,-far.z)*190.0, far.y*0.63);
    var c=workshop(p);
    if (ray.y < -0.001) {
        let single=f.settings.w>=0.0;
        let h = (select(-34.0,-11.5,single)-f.eye.y)/ray.y;
        let q = f.eye.xz+h*ray.xz-vec2f(select(0.0,centres[u32(max(0.0,f.settings.w))],single),0);
        let d = select(length(max(abs(q)-vec2f(84,28),vec2f(0))),length(q)-20.7,single);
        let grain = mix(wood(q),0.7,smoothstep(57,128,length(q)));
        let bench = vec3f(0.059,0.024,0.009)*grain*(0.24+noise(q*0.013))*
            (0.075+0.925*smoothstep(0.0,27.0,d));
        c=mix(c,bench,1.0-smoothstep(105,230,length(q)));
    }
    return vec4f(c*0.54*f.settings.y,1);
}

// Studio reflections. Each rectangular emitter is projected onto the
// corresponding wall, so highlights follow the surface as the eye moves.
fn panel(p:vec2f, span:vec2f, blur:f32) -> f32 {
    let d=abs(p)-span;
    return 1.0-smoothstep(-blur,blur,max(d.x,d.y));
}
fn studio(r:vec3f, blur:f32) -> vec3f {
    let sky = smoothstep(-0.4,0.8,r.y);
    var c=mix(vec3f(0.026,0.011,0.005),vec3f(0.072,0.06,0.051),sky);
    let side=r.zy/max(0.13,abs(r.x));
    let top=r.xz/max(0.1,r.y);
    c *= 0.25+0.75*smoothstep(-0.32,0.16,r.x+0.2*r.y);
    if (r.x>0.0) {
        c+=GOLD*(12.0*panel(side-vec2f(-0.82,0.82),vec2f(0.23,0.41),blur)
             +0.23*panel(side-vec2f(0.28,0.45),vec2f(0.037,0.56),blur));
    } else {
        c+=vec3f(0.91,0.89,0.81)*0.19*panel(side-vec2f(0.58,0.62),vec2f(0.056,0.68),blur);
        c+=GOLD*4.2*panel(side-vec2f(-1.22,0.8),vec2f(0.14,0.32),blur);
    }
    if (r.y>0.0) {
        c+=vec3f(0.97,0.92,0.79)*(6.1*panel(top-vec2f(-0.47,0.66),vec2f(0.14,0.19),blur)
                                     +10.1*panel(top-vec2f(0.61,0.72),vec2f(0.14,0.21),blur));
        c+=GOLD*12.1*panel(top-vec2f(1.29,-0.64),vec2f(0.6,0.088),blur);
    }
    return c;
}
struct Vertex {
    @location(0) pos: vec4f,
    @location(1) normal: vec4f,
    @location(2) tangent: vec3f,
}
struct Surface {
    @builtin(position) clip:vec4f,
    @location(0) p:vec3f,
    @location(1) n:vec3f,
    @location(2) @interpolate(flat) kind:u32,
    @location(3) @interpolate(flat) id:u32,
    @location(4) value:f32,
    @location(5) irradiance:f32,
    @location(6) local:vec3f,
}
// Discrete line integral over the lit numeral. The softened inverse square
// kernel represents a source with finite radius instead of a point singularity.
fn illumination(p:vec3f, n:vec3f, id:u32) -> f32 {
    var e=0.0;
    for (var i=0u; i<${lights}u; i++) {
        let s=f.source[id*${lights}u+i];
        let v=s.xyz-p;
        let d2=dot(v,v)+2.7;
        e+=s.w*(0.12+max(0.0,dot(n,v)*inverseSqrt(d2)))/d2;
    }
    return e*(f.current[id]/4.5);
}
@vertex fn solid(v:Vertex, @builtin(instance_index) index:u32) -> Surface {
    var out:Surface;
    let kind=u32(v.pos.w);
    let id=min(index,3u);
    let offset=select(centres[id],0.0,index==4u);
    out.p=v.pos.xyz+vec3f(offset,0,0);
    out.clip=project(out.p);
    out.n=v.normal.xyz;
    out.kind=kind;
    out.id=id;
    out.value=v.normal.w;
    out.local=v.tangent;
    out.irradiance=0.0;
    if (index<4u && kind!=${GLASS}u && f.current[id]>0.0) {
        out.irradiance=illumination(v.pos.xyz,v.normal.xyz,id);
    }
    return out;
}

@fragment fn hardware(a:Surface) -> @location(0) vec4f {
    let p=a.p;
    let view=normalize(f.eye.xyz-p);
    var n=normalize(a.n);
    let k=a.kind;
    let roomLight=f.settings.y;
    let q=select(p.xy+vec2f(p.z*0.38,0.0),p.xz,abs(n.y)>0.6);
    let grain=noise(q*9.0)-0.5;
    let mottling=noise(q*1.7)+0.52*noise(q*0.45)+grain*0.37;
    let tarnish=smoothstep(1.05,1.44,mottling);
    let brassy=k==${BRASS}u || k==${DECK}u || k==${SCREW}u;
    let polish=select(0.36,0.15,k==${SCREW}u);
    let brushed=0.6*grain+noise(q*vec2f(0.14,17.0))-0.5;
    if (brassy) {
        n=normalize(n+vec3f(grain,brushed,noise(q*7.0)-0.5)*(0.049+tarnish*0.16));
    }
    let r=reflect(-view,n);
    let sky=max(0.0,dot(n,normalize(vec3f(0.7,1,0.23))));
    let fresnel=pow(1.0-saturate(dot(view,n)),4.0);
    let key=vec3f(1,0.82,0.68)*(0.084+0.22*sky);
    var c=vec3f(0);
    if (k==${WOOD}u) {
        let uv=vec2f(p.x+0.87*p.z,p.y);
        let g=wood(uv);
        let edge=smoothstep(0,4,min(-3.4-p.y,p.y+29.0));
        c=vec3f(0.056,0.016,0.0058)*g*g*g*(0.24+0.76*edge)
          +studio(r,0.54)*(0.012+0.09*fresnel)*(0.28+0.67*g);
        for (var i=-1;i<=1;i+=2) {
            c*=0.24+0.76*smoothstep(8,13,length(p.xy-vec2f(f32(i)*53.0,-15.8)));
        }
        c*=roomLight;
    } else if (brassy) {
        let stain=(0.86-0.41*tarnish+0.21*brushed)*(0.85+0.22*noise(q*0.31));
        let metal=mix(vec3f(0.38,0.199,0.079),vec3f(0.22,0.111,0.062),tarnish);
        let reflected=studio(r,polish+0.3*tarnish);
        let strips=0.38*exp(-sq((r.x-0.74)/0.19))+0.13*exp(-sq((r.x+0.55)/0.23));
        let shine=strips*exp(-sq((r.y-0.02)/0.43))*smoothstep(-0.5,0.38,r.z);
        c=(key*0.42+reflected*(0.58+0.33*fresnel)+GOLD*shine*1.36)*metal*stain*roomLight;
        if (k==${DECK}u) {
            let d=vec2f(min(min(abs(p.x-centres.x),abs(p.x-centres.y)),min(abs(p.x-centres.z),abs(p.x-centres.w))),p.z);
            c*=0.07+0.85*smoothstep(15.6,23.5,length(d));
            // The rough lid catches the virtual images of the four cathodes.
            for (var j=0u; j<4u; j++) {
                let h=vec3f(centres[j],32.5,0)-p;
                c+=NEON*stain*f.current[j]*(0.004+0.11*exp(-sq((h.x+18.0*r.x)/8.2)))
                   *smoothstep(14.0,25.0,length(d))*exp(-dot(h.xz,h.xz)*0.001);
            }
        }
        if (k==${BRASS}u && p.y>=0.0) {
            c*=0.39+0.61*smoothstep(0,1.65,p.y);
            c+=NEON*(0.09+0.25*sky)*a.irradiance;
        }
        if (k==${SCREW}u) {
            let q2=a.local.xy/a.local.z;
            let slot=abs(dot(q2,vec2f(cos(a.value*3.0),sin(a.value*3.0))));
            let head=1.0-smoothstep(0.62,0.78,length(q2));
            c*=1.0-0.96*head*(1.0-smoothstep(0.061,0.119,slot));
        }
    } else {
        var metal=vec3f(0.177,0.152,0.135);
        if (k==${COPPER}u) { metal=vec3f(0.39,0.132,0.055); }
        if (k==${BLACK}u) { metal=vec3f(0.03,0.027,0.024); }
        if (k==${MICA}u) { metal=vec3f(0.35,0.32,0.26); }
        let thin=k==${MESH}u || k==${WIRE}u;
        // Smooth the small, bright reflections on sub-pixel wire.
        let spec=studio(r,select(0.15,0.36,thin));
        let sheen=select(spec*0.51,0.24*spec/(1.0+spec*0.54),thin);
        c=metal*(key*0.72+sheen)*(0.62+0.2*grain+0.14*mottling)*roomLight;
        let falloff=exp(-sq((p.y-32.5)/15.0));
        c+=vec3f(1,0.25,0.055)*a.irradiance*metal.r*(1.36+2.25*falloff+0.7*grain);
    }
    return vec4f(max(c,vec3f(0)),1);
}
`;

const discharge = common + /* wgsl */`
// Sweep a larger shell around the selected wire. Integrate a luminous
// annulus along each sight line, accounting for the opaque metal core.
struct Plasma {
    @builtin(position) clip:vec4f,
    @location(0) axis:vec3f,
    @location(1) radial:vec3f,
    @location(2) t:vec3f,
    @location(3) @interpolate(flat) id:u32,
}
const radius = 1.49;
@vertex fn sheath(@location(0) p:vec4f, @location(1) n:vec4f, @location(2) t:vec3f,
                  @builtin(instance_index) id:u32) -> Plasma {
    var a:Plasma;
    a.axis=p.xyz-0.115*n.xyz+vec3f(centres[id],0,0);
    a.radial=n.xyz*radius;
    a.t=t;
    a.id=id;
    let h=project(a.axis+a.radial);
    // Keep the emission in front of its metal core, behind adjacent wires.
    let z=project(a.axis).w-0.27;
    a.clip=vec4f(h.xy,h.w*(1.0-5.0/z),h.w);
    return a;
}
fn chord(r:f32, d:f32) -> f32 { return sqrt(max(0.0,r*r-d*d)); }
@fragment fn gas(a:Plasma) -> @location(0) vec4f {
    let v=normalize(f.eye.xyz-a.axis);
    let t=normalize(a.t);
    let axis=cross(v,t);
    // Distance between the sight line and the local wire axis. Treat the
    // hemispherical ends separately so strokes do not extend past the tips.
    let lineDist=abs(dot(axis,a.radial))/max(length(axis),0.001);
    let cap=smoothstep(0.025,0.36,abs(dot(t,a.radial)));
    let d=mix(lineDist,length(cross(v,a.radial)),cap);
    let i=f.current[a.id];
    let power=clamp(i/4.5,0,1.5);
    // Below full-glow current the cathode is only partly covered.
    let strike=noise(a.axis.xy*0.29+a.axis.z)+0.27*noise(a.axis.xy*0.82);
    let cover=1.0-smoothstep(i*0.43,i*0.43+0.12,strike);
    let jitter=0.94+0.12*noise(a.axis.xy*2.8);
    let r=(0.49+0.16*sqrt(power))*jitter;
    let core=chord(r,d)-chord(0.24,d);
    let hot=core*(0.67+0.33*smoothstep(0.09,0.19,d));
    let veil=exp(-sq(d/0.91));
    let c=vec3f(8.8,2.64,0.51)*hot+vec3f(1.42,0.132,0.006)*veil;
    return vec4f(c*cover*power*jitter*min(1.42,1.0/max(0.1,length(axis))),0);
}
`;

const glass = scene + /* wgsl */`
@group(0) @binding(1) var inside:texture_2d<f32>;
@group(0) @binding(2) var linear:sampler;

// Estimate the return image of the glowing wire in the far wall. Trace
// the reflected ray back to the cathode and soften the point samples.
fn ghost(p:vec3f,v:vec3f,id:u32) -> vec3f {
    let d = -2.0*dot(p.xz,v.xz)/dot(v.xz,v.xz);
    let far=p+v*d;
    let n=normalize(vec3f(far.x,0,far.z));
    let reflected=reflect(v,n);
    var energy=0.0;
    for (var j=0u; j<${lights}u; j++) {
        let source=f.source[id*${lights}u+j];
        let path=source.xyz-far;
        let perp=cross(path,reflected);
        let weight=1.0/(1.0+dot(perp,perp)*0.34);
        energy+=weight*weight*source.w;
    }
    let wall=smoothstep(9.8,14.2,abs(dot(p,normalize(cross(v,vec3f(0,1,0))))));
    return NEON*energy*0.012*f.current[id]*wall*(1.0-smoothstep(50.0,54.0,far.y));
}
@fragment fn envelope(a:Surface) -> @location(0) vec4f {
    let v=normalize(f.eye.xyz-a.p);
    let p=a.p-vec3f(centres[a.id],0,0);
    let uv=vec2f(14.6*atan2(p.x,p.z)+f32(a.id)*57.0,p.y);
    let foot=1.0-smoothstep(7.4,11.1,p.y);
    let neck=smoothstep(51,62,p.y);
    let ripple=vec3f(noise(uv*vec2f(0.58,0.16)),noise(uv*vec2f(0.17,1.9)),noise(uv*0.32))-0.5;
    let fold=(0.002+foot*0.13+neck*0.089)*sin(p.y*8.6+0.34*sin(uv.x*0.64));
    let n=normalize(a.n+ripple*(0.023+0.215*foot+0.121*neck)+vec3f(0,fold,0));
    let c=saturate(dot(v,n));
    let fresnel=0.041+0.959*pow(1.0-c,5.0);
    let r=reflect(-v,n);
    // Snell refraction through the local parallel slab (soda-lime glass).
    let transmitted=refract(-v,n,1.0/1.51);
    let through=a.value/max(0.1,-dot(transmitted,n));
    let q=project(a.p+through*transmitted);
    let sampleAt=q.xy/q.w*vec2f(0.5,-0.5)+0.5;
    var base=textureSampleLevel(inside,linear,sampleAt,0.0).rgb;
    let dirt=noise(uv*6.4);
    let spots=smoothstep(0.85,0.985,dirt)*smoothstep(0.39,0.81,noise(uv*1.41));
    let scatter=0.006+0.21*spots+0.018*noise(uv*0.33);
    let reflection=studio(r,0.018+scatter);
    let warm=studio(reflect(-v,normalize(n+ripple*0.08+vec3f(0,0.084,0))),0.039);
    let reflected=(reflection+warm*0.67)*f.settings.y;
    if (p.y<52.0 && f.current[a.id]>0.0) {
        base+=ghost(p,-v,a.id);
    }
    // The compound curves at the shoulder and the rolled foot compress
    // internal reflections of the cathode into thin bright rings.
    let ellipse=length(vec2f(dot(f.right.xyz,p)/5.3,(p.y-52.05)/0.86));
    let arc=exp(-sq((ellipse-1.0+0.09*ripple.y)/0.14))*(0.16+0.84*sq(sin(uv.x*0.49)));
    let edge=exp(-sq((c-0.39+0.012*ripple.y)/0.036))*exp(-sq((p.y-32.5)/11.0));
    let echo=exp(-sq((c-0.45+0.021*ripple.x)/0.022))*exp(-sq((p.y-32.5)/9.5));
    let spill=(0.0009*foot+0.078*edge+0.052*echo+0.059*arc)*f.current[a.id];
    let fog=vec3f(0.05,0.041,0.033)*scatter*f.settings.y;
    let line=0.11*exp(-sq((c-0.16)/0.053))+0.064*exp(-sq((c-0.27)/0.034));
    let fillet=exp(-sq((p.y-7.1+0.55*ripple.y)/0.15));
    let bevel=exp(-sq((r.y-0.06)/0.043))*sq(sin(6.1*p.y+2.0*ripple.x));
    let caustic=(0.12*fillet+0.21*foot*bevel)*sq(sin(0.41*uv.x+0.3))
        +line*(0.12+0.87*foot+neck*0.56)+0.25*neck*bevel;
    base*=exp(-vec3f(0.014,0.019,0.027)*through)*(1.0-scatter)*(1.0-fresnel)/(1.0+fresnel);
    return vec4f(base+reflected*fresnel+fog+NEON*spill+GOLD*caustic*f.settings.y,1);
}
`;

const lens = common + /* wgsl */`
@group(0) @binding(1) var src:texture_2d<f32>;
@group(0) @binding(2) var linear:sampler;
@group(0) @binding(3) var bloom:texture_2d<f32>;
fn rgb(p:vec2f) -> vec3f {return textureSampleLevel(src,linear,p,0).rgb;}
@fragment fn down(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let px=1.0/vec2f(textureDimensions(src));
    let uv=p.xy/floor(0.5*vec2f(textureDimensions(src)));
    var sum=rgb(uv)*4.0;
    for (var i=0; i<4; i++) {
        let o=vec2f(f32(i&1),f32(i>>1))*2.0-1.0;
        sum+=rgb(uv+o*px);
    }
    return vec4f(sum*0.125,1);
}
@fragment fn up(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let px=1.0/vec2f(textureDimensions(src));
    let uv=p.xy*px*0.5;
    var sum=vec3f(0);
    for (var x=-1; x<=1; x++) {
        for (var y=-1; y<=1; y++) {
            sum+=rgb(uv+vec2f(f32(x),f32(y))*px)*f32((2-abs(x))*(2-abs(y)));
        }
    }
    return vec4f(sum/16.0,0.76);
}
@fragment fn film(@builtin(position) p:vec4f) -> @location(0) vec4f {
    let uv=p.xy/size();
    let d=uv-0.5;
    let halation=textureSampleLevel(bloom,linear,uv,0).rgb;
    let px=0.44/vec2f(textureDimensions(src));
    var c=rgb(uv)*0.68;
    c+=(rgb(uv+px)+rgb(uv-px)+rgb(uv+vec2f(px.x,-px.y))+rgb(uv+vec2f(-px.x,px.y)))*0.08;
    c+=vec3f(0.31,0.22,0.16)*halation*f.settings.z;
    c*=f.settings.x*(1.0-0.83*dot(d,d));
    // Film shoulder and a faint grain in the toe.
    c=1.0-exp(-1.27*c);
    c=pow(c,vec3f(1.0/2.2));
    c=max(c-vec3f(0.024,0.02,0.016),vec3f(0))*1.026;
    return vec4f(c+(hash(p.xy+fract(f.eye.w)*91.0)-0.5)*0.014,1);
}
`;

// A DC ballast and cold-cathode discharge per socket. The nominal 150 V
// ignition, 140 V sustaining, 120 V extinction and 3–6 mA range come from
// the RFT Z5660M data sheet. The low-current knee is interpolated.
const supply = mgfx.param("supply", {default:170, min:100, max:180});
const ballast = mgfx.param("ballast", {default:6.8, min:6.8, max:15});
const exposure = mgfx.param("exposure", {default:1, min:0.25, max:2.5});
const ambient = mgfx.param("ambient", {default:1, min:0.05, max:2.5});
const glow = mgfx.param("glow", {default:1, min:0, max:2.5});
mgfx.params.visible = false;

function drive(tube, digit, volts, kohm) {
    const lit = tube.digit===digit && tube.current>0;
    tube.digit=digit;
    if (volts < (lit ? 120 : 150)) tube.current=0;
    else if (volts < 140+3*kohm) tube.current=(volts-120)/(kohm+20/3);
    else tube.current=(volts-140)/kohm;
}

const tubes = centres.map(()=>({digit:0,current:0}));
const modes = ["Years","Clock","Sweep","Manual"];
let mode=0, number=2026, time=5.6, power=true, pause=false;
let inspect=-1, panelOpen=false, cutaway=false, drag=null;
let yaw=0, pitch=0.083, zoom=1, tracking=true, push=0;
let camera, view;
function select(i) {
    inspect=i;
    zoom=1;
    tracking=false;
    push=0;
    view=null;
}
function replay() {
    time=0; mode=0; inspect=-1; zoom=1; pitch=0.083; yaw=0;
    tracking=true; power=true; pause=false; cutaway=false;
    view=null;
}
function changeMode(m) {
    mode=m;
    pause=false;
    tracking=false;
    if (m===0) replay();
}
function togglePower() {
    // Manual power takes precedence over the timed blackout.
    if (mode===0) {
        if (time<=1.37) power=false;
        changeMode(3);
    }
    power=!power;
}
function display() {
    if (!pause) {
        if (mode===0) {
            number=1984;
            for (const [start,year] of [[2.46,2001],[3.52,2010],[4.28,2023],[5,2026]]) {
                if (time>=start) number=year;
            }
        } else if (mode===1) {
            const now = new Date();
            number=now.getHours()*100+now.getMinutes();
        } else if (mode===2) number=Math.floor(time*1.8)%10*1111;
    }
    const voltage=power && (mode!==0 || time>1.37) ? supply.value : 0;
    for (let i=0;i<4;i++) drive(tubes[i],Math.floor(number/10**(3-i))%10,voltage,ballast.value);
}

function frameCamera(width,height,dt) {
    const aspect=width/height;
    // Match the slow push and retreat of the reference shot. Interacting
    // with the camera releases it from the track.
    if (tracking) push=ease(time/4.2)*(1-ease((time-6.3)/4.3));
    const span=inspect>=0 ? Math.max(89,49/aspect) :
        Math.max(mix(126,81,push),mix(216,146,push)/aspect);
    const aim={x:centres[inspect] || 0,y:inspect>=0?mix(27,mid,ease(zoom-1)):mix(18,29,push),span:span/zoom,yaw,pitch};
    if (!view) view={...aim};
    for (const k in aim) view[k]=mix(view[k],aim[k],1-Math.exp(-dt*9));
    const a=view.yaw, b=view.pitch;
    const back=[sin(a)*cos(b),sin(b),cos(a)*cos(b)];
    const right=[cos(a),0,-sin(a)], up=cross(back,right);
    const distance=Math.max(142,view.span*3.65);
    const eye=add([view.x,view.y,0],scale(back,distance));
    camera={eye,right,up,back,focal:height*distance/view.span,width,height};
    return camera;
}

function pick(x,y) {
    if (!camera) return;
    if (inspect>=0) { select(-1); return; }
    const {eye,right,up,back,focal,height,width}=camera;
    const ray=sub(add(scale(right,(x/canvas.width-0.5)*width/focal),
                      scale(up,(0.5-y/canvas.height)*height/focal)),back);
    let nearest=Infinity, hit=-1;
    for (let i=0;i<4;i++) {
        const dx=eye[0]-centres[i];
        const t=-(dx*ray[0]+eye[2]*ray[2])/(ray[0]*ray[0]+ray[2]*ray[2]);
        const p=add(eye,scale(ray,t));
        if (t>0 && t<nearest && p[1]>0 && p[1]<68 && hypot(p[0]-centres[i],p[2])<16) {
            nearest=t; hit=i;
        }
    }
    if (hit>=0) select(hit);
    else togglePower();
}
canvas.addEventListener("mousedown",e=>{
    if (e.button===0 && !panelOpen) drag={x:e.clientX,y:e.clientY,yaw,pitch,moved:false};
});
canvas.addEventListener("mousemove",e=>{
    if (!drag) return;
    const x=e.clientX-drag.x, y=e.clientY-drag.y;
    if (hypot(x,y)>3) drag.moved=true;
    if (drag.moved) {
        tracking=false;
        yaw=clamp(drag.yaw-x*0.006,-1.39,1.39);
        pitch=clamp(drag.pitch+y*0.005,-0.11,0.97);
    }
});
canvas.addEventListener("mouseup",e=>{
    if (drag && !drag.moved) pick(e.clientX,e.clientY);
    drag=null;
});
canvas.addEventListener("blur",()=>drag=null);
canvas.addEventListener("wheel",e=>{
    if (panelOpen) return;
    zoom=clamp(zoom*Math.exp(0.097*clamp(e.deltaY,-3,3)),0.64,3.3);
    tracking=false;
});
canvas.addEventListener("keydown",e=>{
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const key=e.key.toLowerCase();
    if (/^[0-9]$/.test(key)) {
        const d=Number(key);
        if (inspect<0) number=d*1111;
        else {
            const place=10**(3-inspect);
            number+=(d-Math.floor(number/place)%10)*place;
        }
        changeMode(3);
    } else if (key===" ") togglePower();
    else if (key==="tab") panelOpen=!panelOpen;
    else if (key==="c") changeMode(1);
    else if (key==="s") changeMode(2);
    else if (key==="p") pause=!pause;
    else if (key==="r") replay();
    else if (key==="x") cutaway=!cutaway;
    else if (key==="escape") {panelOpen=false; select(-1); yaw=0; pitch=0.083;}
    else if (key==="arrowright") select((inspect+1)%4);
    else if (key==="arrowleft") select(inspect<0?3:(inspect+3)%4);
    else return;
    e.preventDefault();
});

setImGuiRender(()=>{
    if (!panelOpen) return;
    imgui.setNextWindowPos(14,36,imgui.Cond.Once);
    imgui.setNextWindowSize(Math.min(324,canvas.width-28),0,imgui.Cond.Appearing);
    const flags=imgui.WindowFlags;
    if (imgui.begin("Nixie   /   Z5660M",flags.NoSavedSettings|flags.NoNav|flags.NoFocusOnAppearing)) {
        const m=imgui.combo("Display",mode,modes);
        if (m!==mode) changeMode(m);
        if (mode===3) number=imgui.sliderInt("Number",number,0,9999);
        const focus=imgui.combo("View",inspect+1,["Assembly","Tube 1","Tube 2","Tube 3","Tube 4"])-1;
        if (focus!==inspect) select(focus);
        if (imgui.button(power && (mode!==0 || time>1.37)?"Power off":"Power on")) togglePower();
        imgui.sameLine();
        if (imgui.button(pause?"Play":"Pause")) pause=!pause;
        imgui.sameLine();
        if (imgui.button("Replay")) replay();
        cutaway=imgui.checkbox("Hide glass and anode cage",cutaway);
        imgui.separator();
        for (const [label,p] of [["Supply (V)",supply],["Load (kOhm)",ballast],
              ["Room light",ambient],["Exposure",exposure],["Bloom",glow]]) {
            p.value=imgui.sliderFloat(label,p.value,p.min,p.max);
        }
        const currents=tubes.map(t=>t.current.toFixed(2));
        imgui.text((inspect<0 ? currents.join("  /  ") : currents[inspect])+" mA");
        if (imgui.button("Reset")) { mgfx.params.reset(); replay(); }
        imgui.sameLine();
        if (imgui.button("Close [Tab]")) panelOpen=false;
    }
    imgui.end();
});

async function main() {
    if (!navigator.gpu) throw new Error("Nixie requires WebGPU. Use mgfx run javascript/nixie.js");
    const adapter=await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter available");
    const device=await adapter.requestDevice();
    const context=canvas.getContext("webgpu");
    const format=navigator.gpu.getPreferredCanvasFormat();
    context.configure({device,format});
    const HDR="rgba16float", DEPTH="depth24plus", MSAA=4;
    const frame=new Float32Array(24+16*lights);
    const uniform={buffer:device.createBuffer({size:frame.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})};
    const sampler=device.createSampler({magFilter:"linear",minFilter:"linear"});
    const bind=(pipeline,resources)=>device.createBindGroup({
        layout:pipeline.getBindGroupLayout(0),
        entries:resources.map((resource,binding)=>({binding,resource})).filter(e=>e.resource),
    });
    function upload(data,usage) {
        const buffer=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(buffer,0,data);
        return buffer;
    }
    const model=assembly();
    const vertices=upload(model.vertices,GPUBufferUsage.VERTEX);
    const indices=upload(model.indices,GPUBufferUsage.INDEX);
    const buffers=[{arrayStride:44,attributes:[
        {shaderLocation:0,offset:0,format:"float32x4"},
        {shaderLocation:1,offset:16,format:"float32x4"},
        {shaderLocation:2,offset:32,format:"float32x3"},
    ]}];
    const shader=code=>device.createShaderModule({code});
    const opaque=shader(scene), optics=shader(lens);
    function blend(srcFactor,dstFactor) {
        const op={operation:"add",srcFactor,dstFactor};
        return {color:op,alpha:op};
    }
    function pipeline(module,vs,fs,ms,blending,target=HDR) {
        const description={
            label:fs, layout:"auto",
            vertex:{module,entryPoint:vs,buffers:vs==="quad"?[]:buffers},
            fragment:{module,entryPoint:fs,targets:[blending?{format:target,blend:blending}:{format:target}]},
            primitive:{topology:"triangle-list",cullMode:vs==="quad"?"none":"back"},
        };
        if (ms) {
            description.multisample={count:MSAA};
            description.depthStencil={format:DEPTH,depthWriteEnabled:vs==="solid",
                depthCompare:vs==="quad"?"always":"less"};
        }
        return device.createRenderPipeline(description);
    }
    const background=pipeline(opaque,"quad","room",true);
    const metal=pipeline(opaque,"solid","hardware",true);
    const plasma=pipeline(shader(discharge),"sheath","gas",true,blend("one","one"));
    const shell=pipeline(shader(glass),"solid","envelope",true);
    const down=pipeline(optics,"quad","down",false);
    const up=pipeline(optics,"quad","up",false,blend("src-alpha","one-minus-src-alpha"));
    const print=pipeline(optics,"quad","film",false,null,format);
    const roomGroup=bind(background,[uniform]), metalGroup=bind(metal,[uniform]), gasGroup=bind(plasma,[uniform]);

    let targets;
    function resize(width,height) {
        if (targets && targets.width===width && targets.height===height) return;
        if (targets) for (const t of targets.textures) t.destroy();
        const textures=[];
        const scale=Math.min(1,sqrt(2400000/(width*height)));
        const w=Math.max(2,Math.round(width*scale)), h=Math.max(2,Math.round(height*scale));
        function texture(width,height,format=HDR,sampleCount=1) {
            const t=device.createTexture({size:[width,height],format,sampleCount,
                usage:GPUTextureUsage.RENDER_ATTACHMENT|(sampleCount===1?GPUTextureUsage.TEXTURE_BINDING:0)});
            textures.push(t);
            return t.createView();
        }
        const inner=texture(w,h), ms=texture(w,h,HDR,MSAA), depth=texture(w,h,DEPTH,MSAA);
        const levels=clamp(Math.floor(Math.log2(Math.min(w,h)))-3,1,7);
        const chain=Array.from({length:levels+1},(_,i)=>texture(w>>i,h>>i));
        targets={width,height,textures,inner,ms,depth,chain,levels,
            glass:bind(shell,[uniform,inner,sampler]),
            down:chain.slice(0,-1).map(t=>bind(down,[null,t,sampler])),
            up:chain.slice(1).map(t=>bind(up,[null,t,sampler])),
            print:bind(print,[uniform,chain[0],sampler,chain[1]])};
    }
    let last;
    function draw(ms) {
        const dt=last===undefined ? 0:clamp((ms-last)/1000,0,0.1);
        last=ms;
        if (!pause) time=(time+dt)%120;
        if (mode===0 && time>=12) time-=12;
        display();
        const surface=context.getCurrentTexture();
        const w=surface.width||canvas.width,h=surface.height||canvas.height;
        resize(w,h);
        const cam=frameCamera(w,h,dt);
        frame.set([...cam.eye,time,...cam.right,cam.focal,...cam.up,w,...cam.back,h,
            ...tubes.map(t=>t.current),
            exposure.value,ambient.value,glow.value,inspect]);
        for (let i=0;i<4;i++) {
            const offset=4*lights*tubes[i].digit;
            frame.set(model.samples.subarray(offset,offset+4*lights),24+4*lights*i);
        }
        device.queue.writeBuffer(uniform.buffer,0,frame);
        const enc=device.createCommandEncoder();
        const t=targets;
        function scenePass(resolveTarget,load,keep) {
            const loadOp=load?"load":"clear",storeOp=keep?"store":"discard";
            return enc.beginRenderPass({
                colorAttachments:[{view:t.ms,resolveTarget,loadOp,storeOp,clearValue:[0,0,0,1]}],
                depthStencilAttachment:{view:t.depth,depthClearValue:1,depthLoadOp:loadOp,depthStoreOp:storeOp},
            });
        }
        function use(pass,pipeline,group) {
            pass.setPipeline(pipeline);
            pass.setBindGroup(0,group);
        }
        function parts(pass,range,firstInstance=Math.max(0,inspect),count=inspect<0?4:1) {
            pass.drawIndexed(range.count,count,range.first,0,firstInstance);
        }
        function geometry(pass) {
            pass.setVertexBuffer(0,vertices);
            pass.setIndexBuffer(indices,"uint32");
        }
        const pass=scenePass(cutaway?t.chain[0]:t.inner,false,!cutaway);
        use(pass,background,roomGroup);
        pass.draw(3);
        geometry(pass);
        use(pass,metal,metalGroup);
        if (inspect<0) parts(pass,model.casework,4,1);
        else parts(pass,model.stand);
        parts(pass,model.tube);
        parts(pass,model.cathodes);
        if (!cutaway) parts(pass,model.grid);
        use(pass,plasma,gasGroup);
        for (let i=0;i<4;i++) {
            if ((inspect<0 || i===inspect) && tubes[i].current>0) parts(pass,model.wires[tubes[i].digit],i,1);
        }
        pass.end();
        if (!cutaway) {
            const cover=scenePass(t.chain[0],true,false);
            geometry(cover);
            use(cover,shell,t.glass);
            parts(cover,model.bulb);
            cover.end();
        }
        function fullscreen(view,pipeline,bindings,loadOp="clear") {
            const pass=enc.beginRenderPass({colorAttachments:[{view,loadOp,storeOp:"store",clearValue:[0,0,0,0]}]});
            use(pass,pipeline,bindings);
            pass.draw(3);
            pass.end();
        }
        for (let i=0;i<t.levels;i++) fullscreen(t.chain[i+1],down,t.down[i]);
        for (let i=t.levels;i>1;i--) fullscreen(t.chain[i-1],up,t.up[i-1],"load");
        fullscreen(surface.createView(),print,t.print);
        device.queue.submit([enc.finish()]);
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
}
window.title="Nixie";
await main();
