// Cyanotype — four mechanical studies, plates VII–X
// Click the side arrows or press Left/Right to change plates. C toggles cycling.
// mgfx run javascript/cyanotype.js --watch
// Click or Space to stop/start. Drag across the sheet to turn the crank.
// Scroll to magnify, then drag to pan. 1–3 inspect the figures, 0 fits the sheet.
// Shift + Left/Right steps the mechanism. M mutes sound. Tab shows the parameters.
// R resets the motion, view and parameters.

window.title = "Cyanotype  ·  Mechanical Studies";
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 1200;
    window.height = 800;
}

const speed = mgfx.param("speed", { default: 1, min: -2, max: 3 });
const grain = mgfx.param("grain", { default: 1, min: 0, max: 2 });
const interval = mgfx.param("interval", { default: 9, min: 4, max: 30 });
const volume = mgfx.param("volume", { default: .65, min: 0, max: 1 });
const visualDelay = mgfx.param("visualDelay", { default: 0, min: -100, max: 300 });
mgfx.params.visible = false;

// A little light spreads beyond the brightest strokes in a contact print.
postprocess.addEffect("bloom", { threshold:.39, intensity:.23, blurPasses:2 });

const PI = Math.PI, TAU = 2 * PI;
const { sin, cos, sqrt } = Math;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const blue = "#063463", deep = "#062744", steel = "#205576", light = "#91bed0";
const ivory = "#fff9df", ink = "#f0f1dd", frost = "#c3e3dd", shadow = "#05234c";

// The contact print is fixed to the paper, even as the mechanism moves.
// At a change of plate, a wet front obscures the old negative. The next
// one develops through the same blue bath from the other side.
const wash = new RuntimeShader(`
    uniform float2 halfSize;
    uniform float grain;
    uniform float sheet;
    uniform float bath;

    float hash(float2 p) {
        float3 a = fract(p.xyx * float3(.1031,.1030,.0973));
        a += dot(a, a.yzx + 33.33);
        return fract((a.x + a.y)*a.z);
    }
    float noise(float2 p) {
        float2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+float2(1,0)),f.x),
                   mix(hash(i+float2(0,1)),hash(i+1.),f.x),f.y)-.5;
    }
    // Thin split fibres on the ridge, shaded on the side facing away
    // from the light. Let a fold run out before it reaches the other edge.
    float crease(float2 p, float tooth) {
        float x = p.x + 2.7*noise(p.yy*.016) + .45*tooth;
        return (.45+noise(p*.009))*(.29*exp(-abs(x)*1.2)
                  + .078*exp(-abs(x-3.)*.14) - .098*exp(-abs(x+3.)*.18));
    }
    half4 main(float2 pos) {
        float2 q = pos - float2(0,500);
        float2 uv = q/halfSize;
        float2 d = halfSize - abs(q);
        float e = min(d.x,d.y);
        float2 p = pos + sheet*float2(141.3,-83.7);
        float n = noise(p*.011);
        float cloud = noise(p*.0038)*.86 + n*.52 + noise(p*.031)*.32;
        float speckle = hash(floor(p*1.76))-.5;
        float fiber = noise(p*float2(.21,1.54));
        float tooth = noise(p*.61) + .85*speckle + .63*fiber;
        float crumb = noise(p*.167);
        float2 edge = d.x<d.y ? pos.yx : pos.xy;
        float streak = noise(edge*float2(.009,.83));
        float margin = e-12. + 15.*cloud+4.2*tooth+13.*streak+5.*crumb;
        float bare = 1.-smoothstep(-1.5,1.8,margin);
        float brush = (1.-smoothstep(0.,68.,e))*(.36+streak);
        float wear = (1.-smoothstep(0.,50.,margin))*smoothstep(.15,.84,tooth+.4*streak);
        float wrinkle = crease(float2(pos.x + .011*q.y - 274.,p.y),tooth)
                      + crease(float2(pos.y + .004*q.x - 554.,p.x),tooth)*.78;
        float value = .255*cloud + .075*tooth + .065*crumb + 1.48*wrinkle
                    + .033*noise(p*float2(.002,.18)) + .24*brush + wear*.32;
        float fade = .082*dot(uv,uv) + .036 + .11*smoothstep(.35,.88,-tooth);
        float dust = smoothstep(.81,1.23,tooth+.34*crumb);
        float l = clamp((max(0.,value)+dust*.6)*grain,0.,.86);
        float b = min(1.-l,(max(0.,-value)*2.15+abs(speckle)*.16)*grain+fade);
        float3 pigment = float3(.009,.074,.142)*b + float3(.55,.81,.8)*l;
        float3 paper = float3(.88,.83,.72) + (.1*tooth+.13*cloud-.115*wear)*grain;
        float mask = 0.;
        if (bath!=0.) {
            float front = .5 + .37*uv.x + .11*uv.y + .35*cloud + .14*crumb + .032*tooth;
            front = clamp(front,0.,1.);
            mask = smoothstep(-.19,.16,1.35*abs(bath)-.19 - (bath>0. ? front : 1.-front));
        }
        float3 cyan = float3(.012,.139,.294) + float3(.025,.082,.113)*4.*mask*(1.-mask);
        float4 print = float4(pigment + cyan*mask*(1.-l-b), l+b+mask*(1.-l-b));
        return half4(mix(print,float4(paper,1),bare));
    }
`);

function draw(path, width = 1, color = ink, fill = null) {
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(path);
    }
    if (width) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke(path);
    }
}

const paths = new Map();
function shape(svg, width, color, fill) {
    if (!paths.has(svg)) paths.set(svg, new Path2D(svg));
    draw(paths.get(svg), width, color, fill);
}

function line(x, y, x2, y2, width = 1, color = ink) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
}

function circle(x, y, r, width = 1, color = ink, fill = null) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (width) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
    }
}

function arc(x, y, r, a, b, w = 1, color = ink) {
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, a, b);
    ctx.stroke();
}

function place(x, y, angle = 0, sx = 1, sy = sx) {
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
}

// Set captions once at drawing scale. Keep fine type on the same plane
// as the engraving when zooming in.
const type = new Map();
function label(text, x, y, size, spacing = 0, italic = false) {
    const id = [text, size, spacing, italic].join("/");
    if (!type.has(id)) {
        const b = new ParagraphBuilder({ maxLines: 1 });
        b.pushStyle({ fontFamily: "Baskerville", fontSize: size, color: ink, letterSpacing: spacing, italic });
        b.addText(text);
        b.pop();
        const p = b.build();
        p.layout(1000);
        type.set(id, p);
        b.dispose();
    }
    const p = type.get(id);
    p.paint(x - (p.longestLine - spacing)/2, y - p.alphabeticBaseline);
}

function ticks(r, start, end, n, step, length, width = 1, color = frost) {
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
        const a = start + (end - start)*i/n;
        const d = r + length*(i % step ? .44 : 1);
        ctx.moveTo(r*cos(a), r*sin(a));
        ctx.lineTo(d*cos(a), d*sin(a));
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
}

function pivot(x, y, r, angle = 0) {
    circle(x, y, r, 1.7, ivory, deep);
    circle(x, y, r*.68, 1, frost, steel);
    const c = r*.42*cos(angle), s = r*.42*sin(angle);
    line(x-c, y-s, x+c, y+s, 1.3, ink);
}

function link(x, y, X, Y, w = 7) {
    line(x, y, X, Y, w+3, deep);
    line(x, y, X, Y, w, ink);
    line(x, y, X, Y, w*.53, steel);
    line(x, y, X, Y, w*.13, frost);
}

// Three wheels on 3-unit module centres. The rim and spokes are a single
// compound path so that the train and its bridges show through the openings.
function wheel(teeth, spokes) {
    const r = 1.5 * teeth, step = TAU / teeth;
    const blank = new Path2D(), web = new Path2D();
    const ring = r-9, boss = r*.3;
    for (let i = 0; i < teeth; i++) {
        for (const [t, h] of [[-.42,-3.42],[-.29,-1.7],[-.15,2.84],[.15,2.84],[.29,-1.7],[.42,-3.42]]) {
            const a = (i + t)*step;
            if (i === 0 && t === -.42) blank.moveTo((r+h)*cos(a), (r+h)*sin(a));
            else blank.lineTo((r+h)*cos(a), (r+h)*sin(a));
        }
    }
    blank.closePath();
    for (let i = 0; i < spokes; i++) {
        const a = TAU*i/spokes, b = TAU*(i+1)/spokes;
        const f = 3.2/ring, g = 3.5/boss;
        blank.moveTo(ring*cos(b-f), ring*sin(b-f));
        blank.arc(0,0,ring,b-f,a+f,true);
        blank.lineTo(boss*cos(a+g), boss*sin(a+g));
        blank.arc(0,0,boss,a+g,b-g);
        blank.closePath();
        web.moveTo(boss*cos(a), boss*sin(a));
        web.lineTo((ring+2)*cos(a), (ring+2)*sin(a));
        web.addCircle((r-6.5)*cos(a), (r-6.5)*sin(a), 1);
    }
    return (x, y, angle) => {
        place(x, y, angle);
        draw(blank, 1.55, ivory, steel);
        circle(0, 0, r-5, .85, frost);
        draw(web, 1, ink);
        circle(0, 0, boss-2, 1.1, ink, deep);
        pivot(0, 0, boss*.63, .6);
        ctx.restore();
    };
}

const pinion = wheel(16, 5), driver = wheel(32, 6), follower = wheel(24, 6);

function train(a) {
    pinion(0, 278, PI/16 - 2*a);
    driver(0, 350, a);
    follower(0, 434, PI/24 - a*4/3);
    glint("tooth",0,302,3.2);
    glint("tooth",0,398,3.2);
}

// A wing is laid out in span/chord coordinates. The leading spar, radial
// veins and cross-veins all meet the same pair of curved edges.
function makeWing(hind) {
    const span = hind ? 548 : 596;
    let seed = hind ? 827 : 226;
    function jitter() {
        seed = (seed * 16807) % 2147483647;
        return seed/2147483647 - .5;
    }
    function point(u, v) {
        u = clamp(u, 0, 1);
        const top = -(6+42*u+sin(PI*u)*(hind ? 23 : 34))*sqrt(1-u**11);
        const base = hind ? 9+90*sin(PI*u**.69)+52*u : 8+65*sin(2.17*u)+20*u;
        const bottom = base*sqrt(1-u**6);
        return [span*u, top + (bottom-top)*v];
    }
    function curve(path, from, to, at, move = true) {
        for (let i = 0; i <= 80; i++) {
            const u = from + (to-from)*(.5-.5*cos(PI*i/80));
            const p = point(u, at(u));
            if (move && i === 0) path.moveTo(...p);
            else path.lineTo(...p);
        }
    }
    const edge = new Path2D(), ribs = new Path2D(), veins = new Path2D();
    const cells = new Path2D(), bars = new Path2D(), band = new Path2D();
    curve(edge, 0, 1, () => 0);
    curve(edge, 1, 0, () => 1, false);
    edge.closePath();
    curve(ribs, 0, 1, () => .066);
    curve(ribs, 0, 1, () => .955);
    curve(bars, 0, .84, u => .215 - .105*u);
    curve(bars, 0, 1, u => .42-.21*sin(2.5*u));
    curve(bars, 0, 1, u => .7 - .26*sin(PI*u));
    curve(bars, 0, .69, u => .78 + .22*(u/.69)**3);
    for (let i = 0; i < 7; i++) {
        const start = .08 + i*.104;
        curve(veins, start, start+.23, u => {
            const t = (u-start)/.23;
            return (.7-.26*sin(PI*u))*(1-t*t) + t*t;
        });
    }
    // Join staggered rows in pairs. Adjacent cells share their vertices
    // so the fine net of veins closes even where the membrane narrows.
    let previous;
    const rows = [.066,.14,.24,.37,.51,.64,.75,.84,.91,.955];
    for (let j = 0; j < rows.length; j++) {
        const row = [], v = rows[j], n = 64;
        for (let i = 0; i <= n; i++) {
            const u = i === 0 || i === n ? i/n : (i+.48*jitter())/n;
            const odd = (i+j)%2;
            const offset = (odd-.5+.6*jitter())*sin(PI*v)*.057;
            const p = point(u, v+offset);
            row.push(p);
            if (i) cells.lineTo(...p);
            else cells.moveTo(...p);
            if (previous && !odd) {
                cells.lineTo(...previous[i]);
                cells.moveTo(...p);
            }
        }
        previous = row;
    }
    // A row of short engraved strokes gives the trailing edge a silver lip.
    const glints = new Path2D();
    for (let i = 1; i < 180; i++) {
        const u = i/180;
        glints.moveTo(...point(u,1));
        glints.lineTo(...point(u-.014,.92-.09*(.5+jitter())));
        glints.moveTo(...point(u,0));
        glints.lineTo(...point(u+.005,.06));
    }
    curve(band,.805,.9,() => .015);
    curve(band,.88,.78,() => .135,false);
    band.closePath();
    const braces = new Path2D();
    for (const [u, v, s, t] of [[0,.47,.39,.16],[.025,.5,.265,.49],[.265,.49,.39,.16],
                               [.265,.49,.49,.46],[.49,.46,.39,.16],[.49,.46,.68,.14],
                               [.265,.49,.165,.81],[.165,.81,.06,.4],[.165,.81,.49,.46]]) {
        braces.moveTo(...point(u,v));
        braces.lineTo(...point(s,t));
    }
    function plan(lift) {
        draw(edge, 2.75, ivory, "rgba(95,191,220," + (.12+.34*lift) + ")");
        draw(cells, .92, "rgba(185,235,244,0.72)");
        draw(glints, 1, frost);
        draw(veins, 1.45, frost);
        draw(ribs, 1.4, ink);
        draw(bars, 2.05, ink);
        draw(band, 1.2, ivory, frost);
        draw(braces, 6.2, deep);
        draw(braces, 4.5, ink);
        draw(braces, 2.05, blue);
        for (const [u,v] of [[.39,.16],[.265,.49],[.49,.46],[.165,.81],[.68,.14]]) {
            pivot(...point(u,v), u > .45 ? 4 : 6, 2*u);
        }
        shape("M-6 -10 L36 -10 L106 -18 L43 3 L70 18 L21 12 L-6 10 Z", 2, ink, deep);
        line(7,-2,67,-11,2);
        pivot(30, 2, 5, -.6);
        pivot(0, 0, 12);
    }
    function side() {
        draw(edge, 3.2, ivory, steel);
        draw(cells, 1, light);
        draw(bars, 2.1, ink);
        draw(braces, 2, frost);
    }
    return { span, plan, side };
}
const forewing = makeWing(false), hindwing = makeWing(true);

// Engraving. Clip straight graver strokes to the metal shells. Varying the
// widths of the bright and dark strips gives the cylinders their curvature.
const hatching = new Path2D();
for (let y = -650; y < 990; y += 3.4) {
    hatching.moveTo(-650, y);
    hatching.lineTo(650, y-656);
}
function shell(svg, width = 2, color = steel) {
    shape(svg, width, ivory, color);
    ctx.save();
    ctx.clip(paths.get(svg));
    draw(hatching, .9, light);
    ctx.restore();
}

function strut(x, y, X, Y, r) {
    const d = Math.hypot(X-x,Y-y);
    place(x, y, Math.atan2(Y-y,X-x), d/100, r/8);
    shape("M0 -8 Q46 -4 100 -4 V4 Q42 4 0 8 Z", 2, ink, deep);
    shape("M5 -4 L90 -1 M5 3 L50 2 M14 -7 V7 M18 -7 V7 M80 -4 V4", 1.5, frost);
    ctx.restore();
    pivot(x, y, r+1.3, 2);
}

function leg(x, y, kneeX, kneeY, jointX, jointY, tipX, tipY) {
    strut(x,y,kneeX,kneeY,8);
    strut(kneeX,kneeY,jointX,jointY,5.8);
    strut(jointX,jointY,tipX,tipY,3.8);
    place(tipX,tipY,Math.atan2(tipY-jointY,tipX-jointX));
    shape("M0 0 Q12 4 19 -2 M0 0 Q9 -3 13 -9 M-5 -3 V3", 1.6);
    ctx.restore();
}

function eye() {
    circle(0,0,31,2.8,ivory,blue);
    ticks(26, 0, TAU, 48, 4, 5, 1.2);
    circle(0,0,26,1.4,ivory,deep);
    circle(0,0,22,1.2,frost,steel);
    for (let i = -5; i <= 5; i++) {
        const k = i/6, a = Math.asin(k);
        const h = 22*cos(a);
        ctx.beginPath();
        ctx.moveTo(22*k,-h);
        ctx.quadraticCurveTo(22*k+13*k*cos(a),0,22*k,h);
        ctx.moveTo(-h,22*k);
        ctx.quadraticCurveTo(0,22*k+13*k*cos(a),h,22*k);
        ctx.lineWidth = .75;
        ctx.strokeStyle = light;
        ctx.stroke();
    }
    arc(0,0,19,3.36,4.94,2.3,ink);
    circle(-6,-8,4,0,ink,ivory);
    circle(-12,-2,1.8,0,ink,ivory);
}

function head() {
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        shape("M25 192 C34 140 101 146 110 87 M29 186 C42 151 98 146 109 94", 1.8);
        shape("M28 180 l8 5 M32 174 l8 5 M37 168 l8 5", 2);
        pivot(110,87,4,1);
        shape("M6 180 Q2 164 19 151 Q13 167 22 176", 1.8, ink, blue);
        ctx.restore();
    }
    shell("M-26 256 L-26 224 H26 V256 Z");
    for (let y = 236; y <= 255; y += 5) line(-28,y,28,y,2.2);
    shell("M-48 235 Q-80 219 -50 187 Q0 148 50 187 Q80 219 48 235 Q0 259 -48 235 Z");
    shape("M-26 183 Q0 161 26 183 L14 212 L10 239 H-10 L-14 212 Z", 2, ink, deep);
    for (const s of [-1,1]) {
        place(37*s,207,.21*s,1,1.09);
        eye();
        ctx.restore();
    }
    for (let y = 218; y <= 236; y += 4) line(-6,y,6,y,1.5,frost);
    pivot(0,191,10,PI/2);
    circle(0,208,3.6,1.5,ivory,steel);
}

function abdomen() {
    place(0,465);
    // A threaded core visible between the telescoping sections.
    for (let i = 0; i < 8; i++) {
        const r = 1.23 - .081*i;
        place(0, i*45, 0, r, 1);
        shell("M-24 2 H24 L18 43 H-18 Z", 2.1);
        shape("M-16 4 H16 L12 44 H-12 Z", 1.3, ivory, deep);
        shape("M-9 5 L-7 41 M-6 5 L-5 41 M8 5 L6 41 M13 6 L10 41", 1.35, ink);
        shape("M-22 6 L-18 39 M-19 7 L-16 39", 1.5, ink);
        for (let k = 0; k < 6; k++) line(-5,14+k*4,6,12+k*4,1.1,light);
        shape("M-24 0 H24 L25 9 H-25 Z M-24 40 H24 V45 H-24 Z", 1.8, ink, deep);
        line(-24,5,24,5,2.3,ivory);
        pivot(0,6,5,.8*i);
        ctx.restore();
    }
    shell("M-14 359 L-10 385 L0 398 L10 385 L14 359 Z");
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        shape("M9 365 C28 378 7 399 14 415 Q1 403 6 385 Z", 1.7, ink, blue);
        pivot(9,369,4,-.6);
        ctx.restore();
    }
    line(0,368,0,399,2);
    ctx.restore();
}

function chassis() {
    shell("M-30 245 Q0 255 30 245 C43 309 88 291 78 360 L70 408 Q49 488 0 499 Q-49 488 -70 408 L-78 360 C-88 291 -43 309 -30 245 Z",2.7);
    shape("M0 251 C39 249 18 285 50 308 Q87 349 51 404 C46 425 48 478 0 480 C-48 478 -46 425 -51 404 Q-87 349 -50 308 C-18 285 -39 249 0 251 Z",2,ink,shadow);
    circle(0,350,55,1.4,frost);
    circle(0,434,42,1.3,frost);
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        shape("M31 267 L69 304 L83 329 V410 L57 439 L44 474 L34 466 L59 378 L66 319 L26 282 Z",2.3,ink,deep);
        shape("M38 281 L64 308 M75 326 L75 408 L57 429 M60 388 L67 384 L67 368",1.4,ink);
        pivot(67,315,6,.65);
        pivot(46,457,5,.65);
        pivot(68,366,7,.65);
        ctx.restore();
    }
}

// Pick the outward root of the rod-length constraint on each guide.
// The two crank pins are a quarter turn apart. Both views project the
// same span and chord vectors, including feathering on the return stroke.
function stroke(a, rear) {
    const s = rear ? 1 : -1;
    const t = rear ? a+PI/2 : a;
    const x = 19*cos(t), y = 350+19*sin(t), guide = s*24;
    const end = y + s*sqrt(56**2 - (guide-x)**2);
    const elevation = .08+(s*(end-350)-28)*.0107;
    const sweep = rear ? .23+.068*sin(a) : -.214+.048*cos(a);
    const pitch = .31*cos(t);
    const u = cos(sweep), v = sin(sweep), h = sin(elevation), l = cos(elevation);
    return {
        x, y, end, guide, hinge: rear ? 395 : 337,
        span: [u*l, v*l, h],
        chord: [-v*cos(pitch)-u*h*sin(pitch), u*cos(pitch)-v*h*sin(pitch), l*sin(pitch)]
    };
}

function crank(front, back) {
    circle(0,350,23,1.8,ink,blue);
    circle(0,350,16,1,light);
    for (const {x,y,end,guide,hinge} of [front,back]) {
        const s = Math.sign(guide);
        line(guide,350+s*19,guide,350+s*78,9,deep);
        line(guide,350+s*19,guide,350+s*78,1.4,light);
        link(x,y,guide,end,6);
        pivot(x,y,4.8,1);
        // The slider pin runs in a slot in the end of the rocker.
        place(s*70,hinge,Math.atan2(end-hinge,guide-s*70));
        shape("M0 -5 H82 A5 5 0 0 1 82 5 H0 Z",1.6,ink,steel);
        line(40,0,80,0,5,deep);
        ctx.restore();
        pivot(guide,end,5,-.7);
        glint(s<0 ? "front" : "rear",guide,end,4.5);
    }
    pivot(0,350,9,Math.atan2(front.y-350,front.x));
}

function plan(a, front, back) {
    abdomen();
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        leg(46,299,119,226,177,168,161,122);
        leg(57,394,184,466,256,581,303,612);
        leg(37,451,113,514,153,632,190,675);
        ctx.restore();
    }
    chassis();
    head();
    train(a);
    crank(front,back);
    for (const s of [-1,1]) {
        for (const wing of [front,back]) {
            const {hinge, span, chord} = wing;
            place(70*s,hinge,0,s,1);
            ctx.transform(span[0],span[1],chord[0],chord[1],0,0);
            const blade = wing === front ? forewing : hindwing;
            blade.plan(span[2]);
            ctx.restore();
        }
    }
}

function profile(a, front, back) {
    place(0,0,0,.5);
    ctx.setLineDash([23,5,3,5]);
    line(-434,0,443,0,1.6,light);
    ctx.setLineDash([]);

    // Side projection, looking along the transverse shaft.
    for (const wing of [front,back]) {
        const {hinge, span, chord} = wing;
        const blade = wing === front ? forewing : hindwing;
        const x = hinge-528, X = x+blade.span*span[1], Y = -blade.span*span[2]-35;
        place(x,-35);
        ctx.transform(span[1],-span[2],chord[1],-chord[2],0,0);
        blade.side();
        ctx.restore();
        link(x,-35,X,Y,5);
    }
    // Legs are staggered along the keel.
    leg(-204,32,-268,66,-309,121,-350,127);
    leg(-131,40,-91,101,-148,145,-187,145);
    leg(-82,30,31,83,120,141,172,141);
    place(-53,0,-PI/2);
    ctx.translate(0,-465);
    abdomen();
    ctx.restore();
    shell("M-304 16 Q-300 -33 -232 -29 C-204 -75 -87 -63 -37 -8 L-29 12 Q-180 99 -304 16 Z",3);
    shape("M-257 2 Q-179 -95 -43 -4 Q-121 57 -257 2 Z",3,ink,deep);
    for (let i = -240; i < -45; i += 12) line(i,13,i+19,31,2.2);
    place(-169,-11,0,.84);
    driver(0,0,a);
    ctx.restore();
    pivot(-191,-35,11,.4);
    pivot(-133,-35,11,-.4);
    link(-229,4,-169,-11,9);
    link(-169,-11,-71,4,10);
    pivot(-169,-11,12,a);
    glint("front",-191,-35,9);
    glint("rear",-133,-35,9);
    shape("M-322 -24 Q-354 -95 -427 -83 M-314 -33 Q-323 -91 -386 -104",2.8,ink);
    circle(-427,-83,4,2,ink);
    circle(-386,-104,4,2,ink);
    shell("M-292 -28 Q-359 -76 -362 14 L-343 38 L-300 27 Z",3);
    place(-319,-7,0,1.17);
    eye();
    ctx.restore();
    ctx.restore();
    label("Fig. 2.    Side elevation.",0,144,26,1,true);
}

function arrow(x,y,a,len = 11) {
    place(x,y,a,len/11);
    shape("M0 0 L-12 2.7 L-9 0 L-12 -2.7 Z",.8,ink,ink);
    ctx.restore();
}

function rotation(x,y,r,a,b,sign) {
    arc(x,y,r,a,b,1.15,frost);
    const end = sign === 1 ? b : a;
    arrow(x+r*cos(end),y+r*sin(end),end+sign*PI/2);
}

function detail(a) {
    place(-19,-12);
    line(-203,0,225,0,1,light);
    const m = 1.63;
    for (const [x,r] of [[-72,24],[0,48],[84,36]]) {
        const h = (r+20)*m;
        line(x*m,-h,x*m,h,.9,light);
        ctx.setLineDash([5,5]);
        circle(x*m,0,r*m,1.25,frost);
        circle(x*m,0,(r+8)*m,.9,light);
        ctx.setLineDash([]);
    }
    place(0,0,-PI/2,m);
    ctx.translate(0,-350);
    train(a);
    ctx.restore();
    rotation(-72*m,0,60,PI*.97,PI*1.64,-1);
    rotation(0,0,105,-2.36,-.78,1);
    rotation(84*m,0,79,-1.83,.08,-1);
    rotation(0,0,105,.78,2.36,1);
    label("16 T",-72*m,87,17,1,true);
    label("24 T",84*m,103,17,1,true);
    label("32 T",0,-123,17,1,true);
    ctx.restore();
    label("Fig. 3.    Wheel train.",0,144,26,1,true);
}

// Construction lines and dimensions stay fixed to the sheet.
function paper(w,h) {
    ctx.fillStyle = blue;
    ctx.fillRect(-w,500-h,2*w,2*h);
    ctx.beginPath();
    for (let x = 0; x < w-38; x += 25) {
        for (const side of [-1,1]) {
            ctx.moveTo(side*x,538-h);
            ctx.lineTo(side*x,462+h);
        }
    }
    for (let y = 0; y < h-38; y += 25) {
        for (const side of [-1,1]) {
            ctx.moveTo(38-w,500+y*side);
            ctx.lineTo(w-38,500+y*side);
        }
    }
    ctx.strokeStyle = "rgba(159,218,239,0.087)";
    ctx.lineWidth = .94;
    ctx.stroke();

    ctx.strokeStyle = frost;
    ctx.lineWidth = 1.9;
    ctx.strokeRect(29-w,529-h,2*w-58,2*h-58);
    ctx.lineWidth = .8;
    ctx.strokeRect(36-w,536-h,2*w-72,2*h-72);
    for (const side of [-1,1]) {
        for (const v of [-1,1]) {
            place((w-33)*side,500+v*(h-33));
            circle(0,0,10,1.4,ink,blue);
            circle(0,0,4,1,ink);
            line(-17,0,17,0,1);
            line(0,-17,0,17,1);
            ctx.restore();
        }
        line(0,500+(h-21)*side,0,500+(h-54)*side,1.5);
        line((w-21)*side,500,(w-54)*side,500,1.5);
    }
}

function dimension(x,y,d,angle,value,at=d/2) {
    place(x,y,angle);
    line(0,-6,0,6,1,frost);
    line(d,-6,d,6,1,frost);
    line(0,0,at-27,0,1,frost);
    line(at+27,0,d,0,1,frost);
    arrow(0,0,PI);
    arrow(d,0,0);
    label(value,at,5,17,1,true);
    ctx.restore();
}

function callout(x,y,X,Y,s,text) {
    line(x,y,X,Y,1.15,frost);
    line(X,Y,X+21*s,Y,1.15,frost);
    circle(x,y,3.1,1,ink,blue);
    circle(X+36*s,Y,15,1.25,ink,blue);
    label(text,X+36*s,Y+6,19,0,true);
}

function construction() {
    ctx.setLineDash([19,6,3,6]);
    line(0,53,0,899,1,light);
    line(-692,373,692,373,1,light);
    circle(0,366,250,1,light);
    circle(0,366,202,.85,light);
    ctx.setLineDash([]);
    place(0,366);
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        arc(0,0,254,-1.29,1.29,.9,light);
        ticks(254,-1.22,1.22,100,5,11,1.1,light);
        ctx.setLineDash([6,6]);
        arc(70,-29,596,-.295,.065,1,light);
        arc(70,29,548,-.04,.44,1,light);
        ctx.setLineDash([]);
        ctx.restore();
    }
    ctx.restore();
    dimension(99,847,342,-PI/2,"85.5");
    line(26,505,108,505,.9,light);
    line(19,847,108,847,.9,light);
    dimension(-666,373,596,0,"149");
    dimension(70,373,548,0,"137");
    callout(-110,87,-210,79,-1,"A");
    callout(37,315,256,162,1,"B");
    callout(46,457,232,638,1,"C");
    callout(-21,629,-131,738,-1,"D");
}

// Engraver's Roman capitals for the four headings. Keep the hairlines and
// the ink traps at the serifs on machines without a system serif face.
const letters = {
    A:[32,"M0 32 L3 31 15 0 H17 L29 31 32 32 H19 L23 30 20 22 H9 L6 30 11 32 Z M10 20 H19 L15 7 Z"],
    B:[26,"M0 0 H12 C28 0 28 13 17 15 C31 17 28 32 14 32 H0 L4 30 V2 Z M9 14 H12 Q19 14 19 8 Q19 1 9 2 Z M9 30 Q21 31 21 23 Q21 16 9 16 Z"],
    D:[30,"M0 0 H12 C36 0 36 32 12 32 H0 L4 30 V2 Z M9 30 C29 34 29 -1 9 2 Z"],
    E:[25,"M0 0 H23 L24 8 Q22 1 14 2 H9 V14 H16 L19 9 V22 L16 16 H9 V30 H16 Q22 30 25 23 L23 32 H0 L4 30 V2 Z"],
    H:[32,"M0 0 H13 L9 2 V14 H23 V2 L19 0 H32 L28 2 V30 L32 32 H19 L23 30 V16 H9 V30 L13 32 H0 L4 30 V2 Z"],
    I:[13,"M0 0 H13 L9 2 V30 L13 32 H0 L4 30 V2 Z"],
    L:[25,"M0 0 H14 L9 2 V30 H16 Q21 30 25 23 L23 32 H0 L4 30 V2 Z"],
    N:[31,"M0 0 H9 L25 23 V3 L20 0 H31 L27 3 V33 H26 L6 5 V29 L11 32 H0 L4 29 V3 Z"],
    P:[25,"M0 0 H13 C29 0 29 19 9 18 V30 L14 32 H0 L4 30 V2 Z M9 16 C22 18 22 0 9 2 Z"],
    R:[29,"M0 0 H13 C28 0 28 13 17 16 L26 30 29 32 H21 L12 17 H9 V30 L13 32 H0 L4 30 V2 Z M9 15 C22 17 22 0 9 2 Z"],
    S:[22,"M19 0 L20 9 C14 -5 -2 4 9 11 L16 15 C29 23 19 38 5 31 L2 32 1 22 C7 39 26 28 13 21 L6 17 C-6 9 3 -5 17 2 Z"],
    U:[32,"M0 0 H14 L9 2 V21 C9 34 25 33 25 21 V3 L20 0 H32 L27 3 V21 C27 37 4 37 4 21 V2 Z"],
    Y:[31,"M0 0 H13 L10 2 17 15 24 2 20 0 H31 L27 2 18 18 V30 L23 32 H8 L13 30 V18 L4 2 Z"],
    Z:[25,"M2 0 H25 V1 L6 30 H15 Q22 30 25 23 L24 32 H0 V31 L19 2 H11 Q5 1 1 9 Z"]
};

function heading(text) {
    const span = [...text].reduce((d,c) => d+letters[c][0]+7,-7);
    place(-486,65,-.007,1.21);
    ctx.translate(-span/2,0);
    for (let i=0; i<text.length; i++) {
        const [w,path] = letters[text[i]];
        place(0,.34*sin(8*i),.009*cos(i*4));
        shape(path,.38,ink,ink);
        ctx.restore();
        ctx.translate(w+7,0);
    }
    ctx.restore();
}

// The paper carries small broken scratches, lint and flecks where the
// sensitiser did not take. Make one set per print, never per frame.
function paperMarks(seed) {
    const hair = new Path2D(), spots = new Path2D(), scuffs = new Path2D();
    function rand() {
        seed = (seed*16807)%2147483647;
        return seed/2147483647;
    }
    for (let i=0; i<1900; i++) {
        const x = (rand()-.5)*1820, y = rand()*1350-170;
        const a = rand()*TAU, h = rand()**3*15+1.8;
        hair.moveTo(x,y);
        hair.quadraticCurveTo(x+.5*h*cos(a)+1.3,y+.5*h*sin(a),x+h*cos(a),y+h*sin(a));
        if (i%8 === 0) {
            for (let k=0; k<6; k++)
                spots.addCircle(x+rand()*14,y+rand()*8,.3+rand()**4*1.4);
        }
        if (i%150 === 0) {
            for (let k=0; k<20; k++) {
                const u = rand()*80, v = u+rand()*14;
                scuffs.moveTo(x+u*cos(a),y+u*sin(a)+rand()*2);
                scuffs.lineTo(x+v*cos(a),y+v*sin(a)+rand()*2);
            }
        }
    }
    return () => {
        draw(hair,.59,"rgba(234,233,187,.25)");
        draw(spots,0,ink,"rgba(245,241,199,.52)");
        draw(scuffs,.77,"rgba(225,238,211,.27)");
    };
}
const marks = [144,616,221,839].map(paperMarks);

function titles(plate) {
    heading(plate.title);
    label(plate.subtitle,-486,134,17,4);
    place(565,81,-.047);
    oval(0,0,121,27,1.5,frost);
    oval(0,0,117,24,1,light);
    label("PLATE  "+plate.number,0,8,25,3);
    for (const x of [-96,96]) {
        place(x,0);
        shape("M-5 0 L0 -5 L5 0 L0 5 Z",1,frost,frost);
        ctx.restore();
    }
    ctx.restore();
    place(465,122);
    for (let i = 0; i < 10; i++) {
        if (i%2 === 0) {
            ctx.fillStyle = ink;
            ctx.fillRect(i*20,0,20,6);
        }
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        ctx.strokeRect(i*20,0,20,6);
    }
    label("0",0,23,15);
    label("25",100,23,15);
    label("50 mm",200,23,15);
    ctx.restore();
    label("Fig. 1.    "+plate.caption+".",0,929,26,1,true);
}

// Plate VIII. A riveted survey vessel, with a pressure dome at the bow,
// twin pumps driven by one crankshaft and a folding specimen grab.
function oval(x,y,rx,ry,w=1,color=ink,fill=null) {
    ctx.beginPath();
    ctx.ellipse(x,y,rx,ry,0,0,TAU);
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (w) {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.stroke();
    }
}

function bolts(r,count,size,ry=r) {
    for (let i=0; i<count; i++) {
        const a = TAU*i/count;
        circle(r*cos(a),ry*sin(a),size,.9,ink,deep);
    }
}

function porthole(x,y,r) {
    place(x,y,0,r/50);
    circle(0,0,50,2.6,ink,deep);
    circle(0,0,37,2,ivory,steel);
    circle(0,0,31,1.3,frost,deep);
    bolts(43,12,2);
    arc(0,0,26,PI,4.61,3);
    arc(0,0,21,3.53,4.23,1.4);
    arc(0,0,27,.32,1.4,1.7,light);
    ctx.restore();
}

function screw(a,side) {
    // Orthographic projection of three raked blades about the propeller axis.
    for (let i=0; i<3; i++) {
        const t = a+TAU*i/3;
        ctx.save();
        if (side) ctx.transform(.39,-sin(t),-.075,cos(t),0,0);
        else ctx.rotate(t);
        shell("M-8 -12 C-66 -52 -47 -116 8 -108 Q65 -102 19 -57 Q4 -39 7 -10 Z",2.1);
        shape("M-9 -11 Q-39 -111 28 -100 M-14 -22 Q-27 -93 15 -98 M-1 -10 Q-6 -63 24 -81",1.6);
        ctx.restore();
    }
    if (side) {
        shape("M-26 -16 Q59 0 -26 16 Z",2.5,ink,deep);
        line(-6,-10,-6,10,1.6);
    } else {
        circle(0,0,23,2.5,ivory,deep);
        bolts(18,9,1.6);
        pivot(0,0,12,a);
    }
}

function screwStudy(a) {
    place(0,-18);
    line(-159,0,159,0,1,light);
    ctx.setLineDash([9,5]);
    circle(0,0,112,1,frost);
    ctx.setLineDash([]);
    screw(2*a,false);
    glint("blade",-10,-112,2.8,10,-112);
    rotation(0,0,124,-1.9,-.37,1);
    rotation(0,0,124,1.24,2.77,1);
    dimension(150,110,220,-PI/2,"55");
    ctx.restore();
    label("Fig. 2.    Propeller.",0,144,26,1,true);
}

function pump(a) {
    const x = 23*cos(a), y = 23*sin(a);
    const piston = y-sqrt(70*70-x*x);
    shell("M-36 -122 H36 V-40 H29 V-112 H-29 V-40 H-36 Z");
    shape("M-42 -126 H42 V-116 H-42 Z M-41 -44 H41 V-36 H-41 Z",2,ink,deep);
    shape("M-18 -136 H18 V-126 H-18 Z M-11 -140 H11 V-136 H-11 Z",2,ink,steel);
    for (const s of [-1,1]) {
        line(46*s,-117,46*s,-34,3.5,ink);
        line(45*s,-34,26*s,17,5,ink);
        pivot(46*s,-38,5);
    }
    circle(0,0,34,2,ink,blue);
    circle(0,0,28,1.3);
    link(0,0,x,y,16);
    pivot(0,0,9,a);
    place(0,piston);
    shell("M-28 -12 H28 V12 H-28 Z");
    line(-28,-7,28,-7,2);
    glint("piston",-25,-7,3,25,-7);
    ctx.restore();
    link(x,y,0,piston,9);
    pivot(0,piston,6,a);
    pivot(x,y,6,a);
}

function pumpStudy(a) {
    place(-72,37,0,1.15);
    link(-36,0,159,0,12);
    for (let i=0; i<2; i++) {
        place(125*i,0);
        pump(a+PI*i);
        ctx.restore();
    }
    rotation(0,0,47,.3,2.75,1);
    rotation(125,0,47,.3,2.75,1);
    dimension(193,-116,80,PI/2,"20");
    ctx.restore();
    label("Fig. 3.    Ballast pumps.",0,144,26,1,true);
}

function vessel(a) {
    place(0,399);
    ctx.setLineDash([24,6,3,6]);
    line(-688,21,678,21,1,light);
    line(-147,-327,-147,221,1,light);
    ctx.setLineDash([]);
    dimension(-611,203,1184,0,"296",320);
    line(-611,38,-611,212,.95,light);
    line(573,146,573,212,.95,light);
    dimension(-660,170,325,-PI/2,"81.25");
    // Periscope, turret and deck rail.
    shape("M-145 -191 V-306 H-172 V-323 H-128 V-191 Z M-176 -327 H-168 V-302 H-176 Z",2,ink,deep);
    shape("M-144 -298 H-128 M-144 -292 H-128 M-144 -260 H-128 M-144 -254 H-128",2);
    shell("M-248 -146 Q-213 -156 -213 -212 Q-145 -271 -77 -212 Q-77 -156 -42 -146 Z");
    shape("M-221 -222 H-69 V-209 H-221 Z M-235 -166 H-56 V-156 H-235 Z",2,ink,deep);
    for (let i=-1;i<=1;i++) porthole(-145+44*i,-188,18);
    shape("M-82 -190 H182 L210 -135 H-60 M-82 -182 H186 M-74 -144 H246 L284 -124",2);
    for (let i=0;i<7;i++) line(-50+i*36,-190,-50+i*36,-144,2.6);
    // Tail planes and longitudinal hull seams.
    shell("M275 -73 Q443 -173 548 -149 L501 -34 L503 71 L542 143 Q415 135 306 88 Z");
    shape("M396 -75 L528 -133 L496 -43 M402 80 L521 127 L490 65 M440 -89 V100",2);
    const hull = "M-510 -126 C-335 -174 -62 -169 188 -137 Q339 -119 488 -13 L493 52 Q366 118 170 150 Q-256 191 -510 135 Z";
    shape(hull,3,ivory,blue);
    ctx.save();
    ctx.clip(paths.get(hull));
    for (let i=-8;i<=8;i++) {
        place(0,11+i*18,0,1,-i/8 || .01);
        shape("M-550 29 Q-233 -32 106 -4 Q356 13 511 138",1.9,frost);
        ctx.restore();
    }
    for (let x=-464;x<500;x+=72) {
        place(x,0);
        shape("M0 -165 Q-41 0 0 165 M-8 -165 Q-49 0 -8 165",1.5,frost);
        for (let j=-152;j<165;j+=16) circle(-24+20*(j/165)**2,j,1.7,0,ink,ivory);
        ctx.restore();
    }
    ctx.restore();
    // Glass dome held by a bolted collar.
    shape("M-510 -119 C-651 -92 -641 105 -510 130 Z",3.2,ivory,deep);
    shape("M-510 -95 Q-673 0 -510 112 M-510 -46 Q-689 8 -510 53 M-598 -51 Q-558 -60 -510 -48 M-608 9 H-510 M-598 58 L-510 53",1.8,frost);
    shape("M-602 -10 Q-594 -81 -539 -100 M-593 -29 Q-583 -68 -551 -83",3.6);
    shape("M-524 -128 H-492 V135 H-524 Z M-532 -118 H-524 V126 H-532 Z",2,ink,steel);
    for (let y=-116;y<136;y+=17) circle(-507,y,3,1.2,ivory,deep);
    // Running gear seen through the open section.
    const cut = "M-256 -117 H121 Q242 -111 371 -10 V64 Q205 134 -256 129 Z";
    shape(cut,4,ink,deep);
    shape("M-245 -108 H117 Q245 -96 361 -5 V56 Q177 126 -245 119 Z",1.5);
    for (const x of [-413,-317]) porthole(x,-20,43);
    shape("M-472 55 H-287 M-467 62 H-287 M-457 71 H-298",2);
    link(-215,40,549,40,18);
    for (const x of [-222,-29,140,286,347,488,523]) {
        place(x,40);
        shell("M-10 -20 H10 V20 H-10 Z");
        line(-5,-19,-5,19,1.6);
        ctx.restore();
    }
    place(-126,40,0,1.59);
    driver(0,0,a);
    ctx.restore();
    place(-55,-50,0,1.59);
    pinion(0,0,3*Math.atan2(-90,71)+PI/16-2*a);
    ctx.restore();
    for (let i=0;i<2;i++) {
        place(41+107*i,40,0,.96);
        pump(a+i*PI);
        ctx.restore();
    }
    shape("M41 -96 H148 Q205 -98 205 -64 V8 Q205 27 229 27 H279 M218 -55 H239 V10 H218 Z",3);
    porthole(254,-9,23);
    place(564,40);
    screw(2*a,true);
    ctx.restore();
    // A two-joint sampling arm and opposed claws below the keel.
    const t = .35*sin(a), j = t+.65*cos(a);
    const x = -45+103*cos(1.29+t), y = 162+103*sin(1.29+t);
    const X = x+81*sin(j), Y = y+81*cos(j);
    link(-45,162,x,y,23);
    link(x,y,X,Y,17);
    pivot(-45,162,22,a);
    pivot(x,y,16,j);
    for (const s of [-1,1]) {
        place(X,Y,-s*(.32+.27*cos(2*a)),s,1);
        shell("M-1 0 C46 5 42 48 3 61 Q33 26 0 18 Z");
        ctx.restore();
    }
    pivot(X,Y,13,t);
    callout(-169,-314,-245,-289,-1,"A");
    callout(-559,-72,-467,-199,1,"B");
    callout(283,-64,370,-226,1,"C");
    callout(527,20,604,-121,1,"D");
    ctx.restore();
}

// Plate IX. Each piston slides along a different radius but the big ends
// of all seven rods share the same crank pin. Work in each bore's frame.
function throwPosition(t) {
    const x = 43*cos(t), y = 43*sin(t);
    return {x, y, piston:y-sqrt(195*195-x*x)};
}

function cylinder(t) {
    const {x,y,piston} = throwPosition(t);
    line(0,-128,0,-370,1,light);
    shape("M-49 -304 H49 L45 -123 H-45 Z",2,ink,deep);
    // Cooling fins, paired pushrods and rocker covers.
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        shape("M39 -308 H54 V-178 L45 -149 V-123 H39 Z",2,ink,steel);
        for (let k=0; k<18; k++) {
            const u = -286+k*7;
            line(50,u,66-k*.4,u,3.2,ink);
            line(53,u+2,64-k*.4,u+2,.8,light);
        }
        link(38,-120,83,-326,6);
        shape("M52 -304 L72 -344 Q81 -353 91 -339 L90 -310 Q88 -296 52 -304 Z",2,ink,deep);
        pivot(81,-326,7,t);
        shape("M34 -282 L52 -293 L69 -322 L42 -343 L18 -325 Z",2,ink,steel);
        line(31,-317,48,-266,5,ink);
        line(41,-262,55,-267,4);
        for (let i=0;i<6;i++) line(23+2*i,-319+6*i,38+2*i,-326+6*i,1.6);
        link(81,-326,31,-318+5*cos(t),7);
        pivot(57,-322,6,.3);
        ctx.restore();
    }
    shell("M-34 -305 L-19 -334 H19 L34 -305 V-282 H-34 Z");
    shape("M-10 -334 V-355 H10 V-334 Z M-14 -332 H14 V-326 H-14 Z",2,ink,deep);
    for (let i=0;i<4;i++) line(-11,-351+4*i,11,-351+4*i,1.5);
    for (const y of [-302,-290,-149,-136]) line(-55,y,55,y,3);
    place(0,piston);
    shell("M-36 -26 H36 V27 H19 V21 H-19 V27 H-36 Z");
    shape("M-35 -21 H35 M-35 -16 H35 M-35 -11 H35 M-35 19 H35",2.3);
    ctx.restore();
    link(x,y,0,piston,14);
    pivot(0,piston,12,t);
}

function engine(a) {
    place(0,474);
    // A graduated setting circle and flanged crankcase.
    ctx.setLineDash([15,7,3,7]);
    line(-675,0,675,0,1,light);
    line(0,-417,0,397,1,light);
    for (const r of [209,265,357,410]) circle(0,0,r,1,light);
    ctx.setLineDash([]);
    circle(0,0,382,1.4,frost);
    circle(0,0,387,.85,light);
    ticks(382,0,TAU,360,10,17,1.2,frost);
    circle(0,0,159,2.5,ink,steel);
    circle(0,0,144,2,ink,blue);
    circle(0,0,127,1,light);
    bolts(151,56,3);
    for (let i=0; i<7; i++) {
        const t = TAU*i/7;
        place(0,0,t);
        // Curved intake runner tucked between adjacent heads.
        shape("M55 -111 C97 -209 167 -238 92 -316",26,ink);
        shape("M55 -111 C97 -209 167 -238 92 -316",21,deep);
        shape("M59 -114 C102 -209 171 -238 96 -319",2.4,frost);
        shape("M75 -281 L114 -310 M79 -276 L118 -305 M76 -142 L102 -120 M83 -151 L108 -130",3.3);
        ctx.restore();
    }
    circle(0,0,122,3,ink,shadow);
    circle(0,0,113,1.6,frost);
    bolts(117,35,2);
    circle(0,0,84,2,light);
    for (let i=0; i<7; i++) {
        const t = TAU*i/7;
        place(0,0,t);
        cylinder(a-t);
        glint("bore"+i,-26,-303,4,26,-303);
        ctx.restore();
    }
    // Crescent counterweight is diametrically opposite the crank pin.
    place(0,0,a);
    shell("M-43 -69 Q-123 0 -43 69 L48 26 Q79 0 48 -26 Z",2.6);
    arc(0,0,69,2.26,4.02,3);
    for (const s of [-1,1]) pivot(-46,39*s,9,.4);
    circle(0,0,29,2.5,ink,blue);
    pivot(0,0,20);
    pivot(43,0,16,PI/2);
    ctx.restore();
    rotation(0,0,425,-.57,.31,1);
    rotation(0,0,425,PI-.57,PI+.31,1);
    dimension(-543,142,283,-PI/2,"70.75");
    line(-552,-141,-322,-141,1,light);
    line(-552,142,-369,142,1,light);
    dimension(553,103,205,-PI/2,"51.25");
    line(359,-102,562,-102,1,light);
    line(373,103,562,103,1,light);
    callout(-272,-218,-421,-269,-1,"A");
    callout(271,-215,425,-266,1,"B");
    callout(98,178,310,325,1,"C");
    callout(-107,126,-244,362,-1,"D");
    ctx.restore();
}

function throwStudy(a) {
    // Rotate the top cylinder onto its side to show the throw and rod length.
    place(-104,-5,PI/2,1.1);
    const {x,y,piston} = throwPosition(a);
    ctx.setLineDash([6,5]);
    line(0,85,0,-290,1,light);
    circle(0,0,43,1.4,frost);
    ctx.setLineDash([]);
    shell("M-41 -271 H41 V-114 H35 V-265 H-35 V-114 H-41 Z");
    place(0,piston);
    shell("M-32 -19 H32 V19 H-32 Z");
    line(-31,-12,31,-12,2);
    glint("piston",-28,-12,3,28,-12);
    ctx.restore();
    link(0,0,x,y,19);
    link(x,y,0,piston,11);
    pivot(x,y,10,a);
    pivot(0,piston,10,a);
    pivot(0,0,12,a);
    rotation(0,0,69,-.26,3.3,1);
    ctx.restore();
    dimension(-57,-98,215,0,"48.75");
    label("Fig. 2.    Crank throw.",0,162,29,1,true);
}

function valveStudy(a) {
    // An eccentric disc running against a flat follower.
    const t = a/2, x = 20*cos(t), y = 20*sin(t);
    place(0,26);
    line(0,-174,0,88,1,light);
    circle(0,0,75,1.2,frost);
    circle(x,y,53,2.8,ivory,steel);
    circle(x,y,46,1.6,ivory,blue);
    link(0,0,x,y,10);
    pivot(x,y,7,t);
    pivot(0,0,15,t);
    rotation(0,0,85,-.63,1.08,1);
    const top = y-57;
    link(0,top,0,-164+y,14);
    line(-37,top,37,top,8,ink);
    glint("spring",-17,top+5,3,17,top+5);
    for (const s of [-1,1]) {
        line(45*s,-126,45*s,-34,5,ink);
        line(53*s,-126,53*s,-34,2);
    }
    for (let k=0;k<16;k++) {
        const dx = k%2 ? -25 : 25;
        line(dx,top+(-129-top)*k/16,-dx,top+(-129-top)*(k+1)/16,2.4);
    }
    line(-62,-129,62,-129,7,ink);
    dimension(120,-127,92,PI/2,"23");
    ctx.restore();
    label("Fig. 3.    Cam & tappet.",0,162,29,1,true);
}

// Plate X. The top and bottom halves of an orbit are printed separately.
// On the far side the arms pass behind the spindle and on the near side
// they cross in front. The tilt is shared by the orbits and the pedestal.
function globe(r,t,ringed=false) {
    place(0,0,ringed ? -.32 : .28);
    if (ringed) {
        oval(0,0,r*1.76,r*.42,3.3);
        oval(0,0,r*2.04,r*.52,1.5);
        oval(0,0,r*1.91,r*.48,2,frost);
    }
    circle(0,0,r,2.8,ivory,deep);
    // Lines of latitude and meridians seen on the near hemisphere.
    for (let i=-6;i<=6;i++) {
        const y = i*r/7, x = sqrt(r*r-y*y);
        line(-x,y,x,y,i ? .9 : 1.9,frost);
    }
    for (let i=0;i<10;i++) {
        const k = sin(t+i*PI/10);
        oval(0,0,Math.max(.01,Math.abs(k)*r),r,1,light);
    }
    circle(0,0,r*.94,1.35,ink);
    arc(0,0,.87*r,3.3,4.55,2.3,ink);
    if (ringed) {
        for (const k of [1.76,1.91,2.04]) {
            ctx.beginPath();
            ctx.ellipse(0,0,r*k,r*(k*.36-.216),0,0,PI);
            ctx.lineWidth = 3;
            ctx.strokeStyle = ink;
            ctx.stroke();
        }
    }
    ctx.restore();
}

function sun(a) {
    place(0,224);
    for (let i=0;i<32;i++) {
        place(0,0,TAU*i/32+a/6);
        if (i%2) {
            shape("M-6 -67 Q-12 -84 0 -96 Q7 -102 2 -117 Q18 -99 8 -90 Q3 -81 6 -67 Z",1.55,ink,steel);
        } else {
            shape("M-6 -69 L0 -141 L6 -69 Z",1.7,ink,deep);
            line(0,-71,0,-120,1.4);
        }
        ctx.restore();
    }
    circle(0,0,74,2.7,ink,deep);
    circle(0,0,68,1.7);
    circle(0,0,61,2,ink,steel);
    for (let k=-16;k<=16;k++) {
        const w = sqrt(60*60-(k*3.5)**2);
        line(-w,k*3.5,w,k*3.5,.9,light);
    }
    circle(0,0,42,2.2,ink,deep);
    ticks(43,0,TAU,72,3,13,1.2);
    circle(0,0,35,1.5,frost,steel);
    pivot(0,0,16,a);
    ctx.restore();
}

function planet(i,t,r,y) {
    const x = r*cos(t), z = r*.215*sin(t);
    const h = [85,105,155,106][i], size = [21,34,45,48][i];
    link(0,y,x,y+z,9);
    link(x,y+z,x,y+z-h,7);
    place(x,y+z);
    oval(0,0,13,6,1.9,ink,deep);
    oval(0,-6,13,6,1.9,ink,deep);
    line(-9,-h+size+8,9,-h+size+8,4);
    ctx.translate(0,-h);
    if (i===1) {
        oval(0,0,74,21,1.2);
        link(0,0,74*cos(6*t),21*sin(6*t),4);
        circle(74*cos(6*t),21*sin(6*t),10,1.6,ivory,steel);
    }
    globe(size,t*5,i===3);
    ctx.restore();
}

function plinth(a) {
    place(0,704);
    // Turned flutes and mouldings on the clockwork drum.
    shell("M-148 115 C-131 87 -92 102 -92 56 V-37 Q-42 -71 -40 -142 H40 Q42 -71 92 -37 V56 C92 102 131 87 148 115 Z");
    for (let i=-9;i<=9;i++) line(i*9,-25,i*9,57,i%3 ? 1.25 : 3,frost);
    for (const [y,w,h] of [[-129,56,13],[-95,66,12],[-48,104,17],[-30,109,14],[54,108,15],[72,115,14],[108,154,17],[125,165,15]]) {
        oval(0,y,w,h,2,ink,blue);
        oval(0,y-h*.42,w,h,1.4);
    }
    // Two winding handles with porcelain grips.
    for (const s of [-1,1]) {
        place(0,0,0,s,1);
        link(94,9,141,9,13);
        link(141,9,141+36*cos(a),9+37*sin(a),10);
        pivot(141,9,10,a);
        pivot(141+36*cos(a),9+37*sin(a),10,a);
        ctx.restore();
    }
    porthole(0,12,39);
    line(0,12,23*cos(a),12+23*sin(a),3);
    pivot(0,12,6,a);
    ctx.restore();
}

function orrery(a) {
    ctx.setLineDash([19,6,3,6]);
    line(-697,470,697,470,1,light);
    line(0,61,0,886,1,light);
    oval(0,464,657,148,1.3,light);
    circle(0,224,155,1,light);
    ctx.setLineDash([]);
    // An engraved protractor at the foot of each of the planetary rings.
    const radii = [159,292,430,598], heights = [373,402,433,465];
    const angles = [a+3.63,2*a/3+1.35,a/3+3.86,a/6+PI+.1];
    for (let i=3; i>=0; i--) {
        const r = radii[i], y = heights[i];
        oval(0,y,r,.215*r,2.2,ink);
        oval(0,y+5,r,.215*r,1.15,frost);
        place(0,y,0,1,.215);
        ticks(r,0,TAU,48+48*i,4,i===3 ? 34 : 19,2.3);
        ctx.restore();
        if (sin(angles[i])<0) planet(i,angles[i],r,y);
    }
    plinth(a);
    link(0,224,0,580,34);
    for (let i=0;i<4;i++) {
        const y = heights[i];
        oval(0,y,44,12,2,ink,blue);
        oval(0,y-6,44,12,1.6,ink,deep);
    }
    place(0,520,0,1.38);
    driver(0,0,-a);
    glint("tooth",0,-48,3.2);
    glint("ratchet",0,0,6);
    ctx.restore();
    sun(a);
    for (let i=0;i<4;i++) {
        if (sin(angles[i])>=0) planet(i,angles[i],radii[i],heights[i]);
    }
    dimension(-599,629,1198,0,"299.5",271);
    callout(-64,175,-208,122,-1,"A");
    callout(54,540,201,673,1,"B");
    callout(-57,772,-160,828,-1,"C");
    callout(589,491,639,567,1,"D");
}

function lunarStudy(a) {
    // Project the illuminated hemisphere onto five successive lunar discs.
    place(0,-28);
    line(-204,0,204,0,1,light);
    for (let i=-2;i<=2;i++) {
        const t = a+i*PI/3;
        place(i*81,0,0,sin(t)<0 ? -1 : 1,1);
        circle(0,0,34,1.8,ink,deep);
        glint("moon"+i,-6,-34,2.8,6,-34);
        for (let j=-16;j<=16;j++) {
            const x = sqrt(33**2-(j*2)**2);
            line(cos(t)*x,j*2,x,j*2,1.7,frost);
        }
        ctx.restore();
    }
    rotation(0,0,88,-2.19,-.95,1);
    rotation(0,0,88,.95,2.19,1);
    ctx.restore();
    label("Fig. 2.    Lunar phases.",0,144,26,1,true);
}

function armillaryStudy(a) {
    place(0,-11,.37);
    line(0,-150,0,149,2.2);
    circle(0,0,114,2.2);
    circle(0,0,124,1.6);
    ticks(114,0,TAU,120,5,10,1.3);
    for (let k=0;k<4;k++) oval(0,0,Math.max(.01,100*Math.abs(sin(a+k*PI/4))),100,1.6);
    glint("bearing",0,-100,3.3,0,-79);
    glint("bearing",0,79,3.3,0,100);
    for (let k=-2;k<=2;k++) oval(0,k*37,sqrt(10000-(37*k)**2),15,1.4);
    globe(38,a);
    ctx.rotate(-.54);
    oval(0,0,139,31,2.3);
    oval(0,5,139,31,1.3);
    ctx.restore();
    label("Fig. 3.    Armillary sphere.",0,144,26,1,true);
}

// Sound follows the paper coordinates of the camera. At full view we hear
// the three drawings spread across the table. Moving over an inset brings
// that mechanism to the centre and takes the other two out of the mix.
function listeningPoint(view, figures, scale) {
    const {side,train,planY} = figures;
    const stacked = side[0] === train[0];
    let y = view.y;
    if (stacked && y > side[1]) {
        // On tall paper the window can hit the lower margin before the
        // third figure reaches its centre. Account for that limit on travel.
        const bottom = 500+(1-1/view.zoom)*canvas.height/(2*fit());
        const span = train[1]-side[1];
        y = side[1]+(y-side[1])*span/Math.min(span,bottom-side[1]);
    }
    function proximity([x,cy,k]) {
        const distance = Math.max(Math.abs(view.x-x)/(216*k), Math.abs(y-cy)/(145*k));
        return clamp((1.34-distance)/.54,0,1);
    }
    const left = proximity(side), right = proximity(train);
    const focus = [Math.max(0,1-left-right),left,right];
    const full = stacked ? Math.min(1.82,1500/(510*side[2])) : 1.82;
    const blend = clamp((view.zoom-1)/(full-1),0,1);
    const x = [0,side[0],train[0]];
    // These parts also appear in the main engraving. Follow them when
    // scrolling directly into the wings or the stern of the vessel.
    if (y-planY < 580 && (current===0 || current===1)) {
        const detail = current===0 ? (Math.abs(view.x)-105)/170 : (view.x-325)/145;
        const amount = focus[0]*clamp(detail,0,1)*clamp((580-y+planY)/80,0,1);
        focus[0] -= amount;
        focus[1] += amount;
        x[1] += (view.x-x[1])*amount*blend;
    }
    const gains = [], pans = [];
    for (let i=0; i<3; i++) {
        const bed = i ? .46 : .8;
        gains.push(bed*(1-blend)+1.16*blend*focus[i]);
        pans.push(clamp((x[i]-view.x)*view.zoom*scale,-.78,.78));
    }
    return {gains,pans};
}

// One common angular score. Two turns cover both the four-stroke firing
// order and the half-speed cam. Store shaft angles, never frame numbers.
function contactCycle(plate) {
    const events = [];
    function pass(count, offset, contact) {
        for (let k=0; k<2*count; k++) {
            const a = offset+k*TAU/count;
            const angle = a-2*TAU*Math.floor(a/(2*TAU));
            contact(k,(group,name,power,pitch=1,pan=0,mark=name) => {
                events.push({angle,group,name,power,pitch,pan,mark});
            });
        }
    }
    if (plate===0) {
        // At the ends of the stroke, the connecting rod and crank line up.
        for (const sign of [-1,1]) {
            const shift = sign>0 ? PI/2 : 0;
            const extended = sign*Math.acos(sign*24/(56+19))-shift;
            const folded = sign*Math.acos(sign*24/(56-19))+PI-shift;
            pass(1,extended,(_,hit)=>{
                hit(0,"pin",.86,sign>0 ? .83 : 1,sign*.26,sign>0 ? "rear" : "front");
                hit(1,"hinge",.62,1,sign*.28);
            });
            pass(1,folded,(_,hit)=>{
                hit(0,"pin",.66,1.21,sign*.26,sign>0 ? "rear" : "front");
                hit(1,"hinge",.47,.74,sign*.28);
            });
        }
        // The driver meshes with both pinions simultaneously.
        pass(32,0,(k,hit)=>{
            hit(2,"tooth",k%8 ? .68 : .96,k%2 ? 1 : .85);
            hit(0,"tooth",k%2 ? .12 : .24,.82);
        });
    } else if (plate===1) {
        // Jaw closed, pumps at opposite stops. The blade pointing up in
        // the end view passes the vertical twice per shaft revolution.
        pass(2,PI/2,(k,hit)=>{
            const side = k%2 ? -1 : 1;
            hit(0,"jaw",.96);
            hit(0,"piston",.61,1,side*.18);
            hit(2,"piston",1,1+side*.07,side*.38);
            hit(2,"valve",.47,1,side*.38);
        });
        pass(2,0,(_,hit)=>hit(0,"hull",.63));
        pass(6,0,(k,hit)=>hit(1,"blade",.89,1+.03*(k%3)));
    } else if (plate===2) {
        // A cylinder reaches top dead centre every seventh of a turn.
        pass(7,-PI/2,(k,hit)=>{
            const azimuth=k*TAU/7;
            hit(0,k%2 ? "valve" : "exhaust",k%2 ? .66 : 1,1+.035*cos(azimuth),.54*sin(azimuth),"bore"+k%7);
        });
        pass(2,PI/2,(k,hit)=>hit(1,"piston",.88,k%2 ? .78 : 1.1,k%2 ? .32 : -.32));
        pass(1,PI,(k,hit)=>hit(2,"spring",1,k%2 ? 1.08 : .91));
    } else {
        // Winding wheel, successive full moons, and edge-on hoops.
        pass(32,0,(k,hit)=>hit(0,"tooth",k%4 ? .28 : .64,.65));
        pass(2,0,(k,hit)=>hit(0,"ratchet",.83,k%2 ? .9 : 1.04));
        for (let i=-2; i<=2; i++)
            pass(1,PI-i*PI/3,(_,hit)=>hit(1,"detent",.83,1,i*.28,"moon"+i));
        pass(8,0,(k,hit)=>hit(2,"bearing",.75,1+.03*sin(k*PI/4)));
    }
    return events.sort((a,b)=>a.angle-b.angle);
}
const cycles = [0,1,2,3].map(contactCycle);

// Catch a little light on the contacting edges. The nearest video frame
// to the actual strike gets the brightest accent, even in reverse.
let highlights;
function contactLight(plate,angle) {
    highlights = {};
    const turn=angle-2*TAU*Math.floor(angle/(2*TAU));
    for (const event of cycles[plate]) {
        const d=Math.abs(event.angle-turn);
        const width=event.name==="tooth" ? .065 : .115;
        const amount=1-Math.min(d,2*TAU-d)/width;
        if (amount>0) highlights[event.mark]=amount;
    }
}
function glint(mark,x,y,r,X=x,Y=y) {
    const light=highlights[mark];
    if (!light) return;
    ctx.save();
    ctx.globalAlpha=.9*light;
    if (x===X && y===Y) circle(x,y,r,0,ivory,ivory);
    else line(x,y,X,Y,r*2,ivory);
    ctx.restore();
}

// An impact excites three inharmonic modes and a short burst of filtered
// noise. These are material resonances in Hz, decay times in seconds, the
// bandwidth of the contact, and the duration of its noisy attack.
const mechanismSource = `
const cycles = ${JSON.stringify(cycles)};
const {PI,sin,cos,sqrt}=Math;
const contacts = {
    pin:     [687,  1903, 4550, .016, 7200, .005],
    hinge:   [315,   953, 2303, .019, 2110, .018],
    tooth:   [1396, 3440, 5923, .005, 8700, .003],
    jaw:     [207,   581, 1923, .039, 2300, .011],
    hull:    [86,    164,  411, .138,  380, .055],
    blade:   [62,    108,  186, .061,  540, .055],
    piston:  [148,   462, 1175, .037, 1450, .019],
    valve:   [386,  1223, 3214, .023, 5200, .005],
    exhaust: [72,    155,  342, .061,  960, .058],
    spring:  [667,  1660, 4250, .062, 4200, .016],
    ratchet: [328,  1176, 2594, .031, 3300, .012],
    detent:  [711,  2253, 4667, .043, 6600, .005],
    bearing: [242,   914, 3205, .053, 2600, .008]
};
// Band edges for the rubbing surfaces of the three figures on each plate.
const friction = [
    [[180,1280],[125,2490],[920,3600]],
    [[90,850],[36,350],[370,3140]],
    [[55,425],[105,1010],[690,3760]],
    [[195,765],[830,4900],[280,1540]]
];
const tau = 2*Math.PI;
const decay = seconds => Math.exp(-1/(sampleRate*seconds));
const pole = hz => 1-Math.exp(-tau*hz/sampleRate);

class Mechanism extends AudioWorkletProcessor {
    constructor() {
        super();
        // Browser worklets have a standard MessagePort. MGFX's native
        // bridge has a minimal port and queues eight 128-sample blocks.
        this.outputLead = typeof this.port.start==="function" ? 0 : 1024/sampleRate;
        this.seed = 49187;
        this.level = this.target = 0;
        this.lastL = this.lastR = this.tailL = this.tailR = 0;
        this.age = this.write = this.next = 0;
        this.roomL = new Float32Array(4096);
        this.roomR = new Float32Array(4096);
        this.voices = Array.from({length:24},()=>({remaining:0}));
        this.groups = Array.from({length:3},()=>({
            gain:0, pan:0, rub:0, low:0, high:0, flutter:0, body:0, last:0
        }));
        this.port.onmessage = ({data})=>this.update(data);
    }
    random() {
        this.seed = (Math.imul(this.seed,1664525)+1013904223)>>>0;
        return this.seed/2147483648-1;
    }
    update(data) {
        if (!data.level) {
            this.through=undefined;
            this.target=0;
            return;
        }
        if (this.plate!==data.plate) {
            this.plate = data.plate;
            this.through=undefined;
            this.tailL = this.lastL;
            this.tailR = this.lastR;
            this.level = 0;
            this.roomL.fill(0);
            this.roomR.fill(0);
            for (const v of this.voices) v.remaining = 0;
            for (let i=0; i<3; i++) {
                const g=this.groups[i], band=friction[this.plate][i];
                g.gain=g.pan=g.rub=g.low=g.high=g.body=g.last=0;
                g.slow=pole(band[0]);
                g.fast=pole(band[1]);
                g.norm=1/Math.sqrt(g.fast-g.slow);
            }
        }
        this.age = 0;
        this.data = data;
        this.target = data.level;
        if (data.hand) {
            // Hand turns and single steps are live input. There is no
            // prediction or extra frame of waiting for these contacts.
            this.crossings(data.phase-data.hand,data.phase,0);
        }
    }
    strike(event, wait) {
        const {group,name,power,pitch,pan}=event;
        const v = this.voices[this.next];
        this.next = (this.next+1)%this.voices.length;
        const m = contacts[name];
        const tune = pitch*(1+.035*this.random());
        v.group=group;
        v.pan=pan;
        v.wait=wait;
        v.remaining=Math.ceil(6*Math.max(m[3],m[5])*sampleRate);
        v.power=power*Math.min(1.35,sqrt(this.data.rate))*(1+.11*this.random());
        v.pole=pole(m[4]*tune);
        v.damping=decay(m[3]);
        v.fall=decay(m[5]);
        v.noise=1/sqrt(v.pole);
        v.lp=v.a=v.b=v.c=0;
        const w=tau*tune/sampleRate;
        v.ca=2*cos(w*m[0]); v.pa=-sin(w*m[0]);
        v.cb=2*cos(w*m[1]); v.pb=-sin(w*m[1]);
        v.cc=2*cos(w*m[2]); v.pc=-sin(w*m[2]);
    }
    crossings(from,to,frames) {
        if (from===to) return;
        const events=cycles[this.plate], period=2*tau;
        const reverse=to<from;
        // Search a half-open range, including the arrival and excluding
        // the departure. A contact on a block boundary belongs to one block.
        const sign=reverse ? -1 : 1;
        const travel=Math.abs(to-from);
        const edge=from+sign*1e-10; // keep exact stops on the same side of floating-point roundoff
        const start=edge-period*Math.floor(edge/period);
        let lo=0, hi=events.length;
        while (lo<hi) {
            const i=(lo+hi)>>1;
            if (reverse ? events[i].angle<start : events[i].angle<=start) lo=i+1;
            else hi=i;
        }
        let i=reverse ? lo-1 : lo, offset=0;
        // A mouse jump across the paper can span several turns. Limit
        // instantaneous strikes in that case, without limiting playback.
        for (let n=0; n<24; n++) {
            if (i===events.length) { i=0; offset+=period; }
            if (i<0) { i=events.length-1; offset-=period; }
            const event=events[i];
            const distance=sign*(event.angle+offset-start);
            if (distance>travel) break;
            this.strike(event,Math.round(frames*distance/travel));
            i+=sign;
        }
    }
    surfaces(a) {
        // Evaluate the instantaneous surface speeds at the centre of
        // each audio block, including the two offset dragonfly sliders.
        const g=this.groups;
        if (this.plate===0) {
            let air=0;
            for (let s=-1;s<=1;s+=2) {
                const t=s>0 ? a+PI/2 : a, x=19*cos(t), y=19*sin(t);
                const dx=s*24-x, rod=sqrt(56*56-dx*dx);
                const elevation=.08+(s*y+rod-28)*.0107;
                air+=Math.abs(.0107*cos(elevation)*(s*x-dx*y/rod));
            }
            g[0].motion=.07+.26*Math.abs(sin(2*a));
            g[1].motion=6.3*air*air;
            g[2].motion=.13+.11*cos(32*a);
        } else if (this.plate===1) {
            g[0].motion=.07+.42*Math.abs(cos(a));
            g[1].motion=.22+1.15*(.5+.5*cos(6*a))**5;
            g[2].motion=.82*Math.abs(cos(a));
        } else if (this.plate===2) {
            g[0].motion=.31+.27*cos(7*(a+PI/2));
            g[1].motion=.74*Math.abs(cos(a)*(1-43*sin(a)/sqrt(195**2-(43*cos(a))**2)));
            g[2].motion=.42*Math.abs(cos(a/2));
        } else {
            g[0].motion=.16+.12*cos(2*a);
            g[1].motion=.14*Math.abs(sin(a));
            g[2].motion=.2+.18*cos(8*a);
        }
    }
    process(inputs,outputs) {
        const l=outputs[0][0], r=outputs[0][1], data=this.data;
        if (!data) return true;
        // A backgrounded or stalled drawing must not leave its motor running.
        this.age+=l.length;
        if (this.age>.12*sampleRate) this.target=0;
        if (!this.target && this.level<.000001) {
            this.data=null;
            this.plate=undefined;
            this.lastL=this.lastR=0;
            return true;
        }
        // Reconstruct the same shaft at the audio block's sample times.
        // No message arrival time or display refresh interval sets a beat.
        const a=data.phase+(currentFrame/sampleRate+this.outputLead-data.time)*data.velocity;
        const end=a+l.length*data.velocity/sampleRate;
        if (this.target && data.velocity) {
            // Reject old travel on a discontinuity (e.g. a tab restored
            // after a stall). Ordinary blocks share their exact endpoint.
            const from=this.through;
            const continuous=from!==undefined && Math.abs(from-a)<.000001;
            this.crossings(continuous ? from : a,end,l.length);
            this.through=end;
        } else this.through=undefined;
        this.surfaces((a+end)/2);
        const slew=1-decay(.004), follow=1-decay(.003);
        for (let j=0;j<3;j++) {
            const g=this.groups[j];
            let {gain,pan,rub,low,high,flutter,body,last}=g;
            const drag=g.motion*Math.min(1.4,Math.sqrt(data.rate));
            const w=tau*(84+53*j)*(1+.26*data.rate)/sampleRate;
            const resonance=1.987*Math.cos(w);
            for (let i=0;i<l.length;i++) {
                gain+=slew*(data.gains[j]-gain);
                pan+=slew*(data.pans[j]-pan);
                rub+=follow*(drag-rub);
                const n=this.random();
                low+=g.slow*(n-low);
                high+=g.fast*(n-high);
                flutter+=.0018*(n-flutter);
                const b=resonance*body-.9871*last+n*w*.117;
                last=body; body=b;
                const sample=.089*rub*gain*((high-low)*g.norm*(1+11*flutter)+.51*b);
                l[i]+=sample*(1-pan);
                r[i]+=sample*(1+pan);
            }
            g.gain=gain; g.pan=pan; g.rub=rub; g.low=low; g.high=high;
            g.flutter=flutter; g.body=body; g.last=last;
        }
        for (let j=0;j<this.voices.length;j++) {
            const v=this.voices[j];
            if (!v.remaining) continue;
            if (v.wait>=l.length) { v.wait-=l.length; continue; }
            const group=this.groups[v.group];
            const pan=Math.max(-.86,Math.min(.86,group.pan+v.pan));
            let {a,b,c,pa,pb,pc,power,lp,noise}=v;
            const end=Math.min(l.length,v.wait+v.remaining);
            for (let i=v.wait;i<end;i++) {
                const x=v.ca*a-pa, y=v.cb*b-pb, z=v.cc*c-pc;
                pa=a; a=x; pb=b; b=y; pc=c; c=z;
                lp+=v.pole*(this.random()-lp);
                const sample=group.gain*power*(.2*a+.135*b+.093*c+.64*lp*noise);
                l[i]+=sample*(1-pan);
                r[i]+=sample*(1+pan);
                power*=v.damping;
                noise*=v.fall;
            }
            v.remaining-=end-v.wait;
            v.wait=0;
            v.a=a; v.b=b; v.c=c; v.pa=pa; v.pb=pb; v.pc=pc;
            v.power=power; v.noise=noise; v.lp=lp;
        }
        // Short, unequal cabinet reflections give the metal a sense of size.
        const L=this.roomL, R=this.roomR;
        const release=decay(.003);
        let w=this.write, level=this.level, tailL=this.tailL, tailR=this.tailR;
        for (let i=0;i<l.length;i++) {
            const a=L[(w-659)&4095], b=R[(w-953)&4095];
            L[w]=l[i]+.32*b-.16*a;
            R[w]=r[i]+.31*a-.15*b;
            level+=slew*(this.target-level);
            l[i]=tailL+level*Math.tanh(1.42*(l[i]+.13*a+.08*b));
            r[i]=tailR+level*Math.tanh(1.42*(r[i]+.14*b+.07*a));
            tailL*=release;
            tailR*=release;
            w=(w+1)&4095;
        }
        this.write=w;
        this.level=level;
        this.tailL=tailL; this.tailR=tailR;
        this.lastL=l[l.length-1]; this.lastR=r[r.length-1];
        return true;
    }
}
registerProcessor("cyanotype-mechanism",Mechanism);
`;

let audio, mechanism, muted = false, previousAngle, stoppedLevel;
async function startAudio() {
    if (typeof AudioContext==="undefined" || typeof AudioWorkletNode==="undefined") return;
    try {
        audio = new AudioContext();
        await audio.resume();
    } catch {
        return; // The raster renderer has no audio device.
    }
    const url=URL.createObjectURL(new Blob([mechanismSource],{type:"application/javascript"}));
    try {
        await audio.audioWorklet.addModule(url);
        mechanism=new AudioWorkletNode(audio,"cyanotype-mechanism",{numberOfInputs:0,outputChannelCount:[2]});
        mechanism.connect(audio.destination);
    } finally {
        URL.revokeObjectURL(url);
    }
}

// AudioContext.currentTime advances a block at a time. Interpolate it
// between paints to keep the drawing smooth. The correction affects the
// time and the angle together, so it cannot modulate the audio tempo.
let clockTime, lastAudio;
function driveTime(dt) {
    const now=mechanism && audio.currentTime;
    if (!now) {
        clockTime=undefined;
        return dt;
    }
    const predicted=clockTime+dt;
    if (clockTime===undefined || now-lastAudio>.12 || Math.abs(now-predicted)>.05) {
        // Device start, a suspended tab or a seek. Re-anchor locally
        // without replaying all the contacts from the missing interval.
        clockTime=now;
        previousAngle=undefined;
    } else {
        const correction=clamp((now-predicted)*.08,-dt*.25,dt*.25);
        dt+=correction;
        clockTime+=dt;
    }
    lastAudio=now;
    return dt;
}

function updateSound(dt,bath,figures,velocity,hand) {
    if (clockTime===undefined) return;
    const level=muted ? 0 : volume.value*(1-Math.abs(bath))**2;
    const stopped=!level || (!velocity && !hand);
    if (stopped && stoppedLevel===level) return;
    stoppedLevel=stopped ? level : undefined;
    if (!level) {
        mechanism.port.postMessage({level:0});
        return;
    }
    const mix=listeningPoint(camera,figures,fit()*2/canvas.width);
    const rate=hand ? Math.min(4,Math.abs(hand)*3/(TAU*Math.max(.004,dt))) : Math.abs(velocity)*3/TAU;
    const time=clockTime-visualDelay.value*.001;
    mechanism.port.postMessage({plate:current,level,...mix,phase,time,velocity,rate,hand});
}

const plates = [
    { title:"LIBELLULA", subtitle:"CLOCKWORK DRAGONFLY", number:"VII",
      caption:"Plan", focus:[0,333,1.15], main:dragonfly, left:profile, right:detail },
    { title:"NEREID", subtitle:"DIVING VESSEL", number:"VIII",
      caption:"Longitudinal section", focus:[86,408,1.18], main:vessel, left:screwStudy, right:pumpStudy },
    { title:"ZEPHYR", subtitle:"RADIAL AERO ENGINE", number:"IX",
      caption:"Front elevation", focus:[0,473,1.28], main:engine, left:throwStudy, right:valveStudy },
    { title:"SIDEREA", subtitle:"CLOCKWORK ORRERY", number:"X",
      caption:"Elevation", focus:[0,372,1.36], main:orrery, left:lunarStudy, right:armillaryStudy }
];

function dragonfly(a,front,back) {
    construction();
    plan(a,front,back);
}

let current = 0, age = 0, cycling = true;
const rinse = .85; // Seconds to wash out a plate, then the same time to develop the next.

function changePlate(direction) {
    previousAngle = undefined;
    pressedArrow = 0;
    current = (current+direction+plates.length)%plates.length;
    age = 0;
    drag = null;
    Object.assign(target,home);
    Object.assign(camera,home);
}

const start = -.91;
let phase = start, paused = false, last, drag;
const home = { x: 0, y: 500, zoom: 1 };
const camera = { ...home }, target = { ...home };

function fit() {
    return Math.min(canvas.width/1500,canvas.height/1000);
}

// The two navigation buttons sit on the registration marks. Keep them in
// window coordinates so they remain reachable when inspecting a detail.
let hoveredArrow = 0, pressedArrow = 0;
function arrowLayout() {
    const radius = clamp(26*fit(),18,34);
    return { radius, inset:Math.max(35*fit(),radius+8), y:canvas.height/2 };
}

function arrowAt(e) {
    if (mgfx.params.visible) return 0;
    const {radius,inset,y} = arrowLayout();
    const x = Math.min(e.clientX,canvas.width-e.clientX);
    if (Math.hypot(x-inset,e.clientY-y) > Math.max(23,radius+3)) return 0;
    return e.clientX < canvas.width/2 ? -1 : 1;
}

function hoverArrow(direction) {
    if (direction===hoveredArrow) return;
    hoveredArrow = direction;
    setCursor(direction ? "pointer" : "default");
}

function drawArrows() {
    if (mgfx.params.visible) return;
    const {radius,inset,y} = arrowLayout();
    for (const dir of [-1,1]) {
        const over = hoveredArrow===dir, pressed = pressedArrow===dir && over;
        const scale = radius/26 * (pressed ? .92 : 1);
        place(dir<0 ? inset : canvas.width-inset,y,0,dir*scale,scale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        circle(0,0,26,1.65,over ? ivory : frost,over ? ivory : deep);
        circle(0,0,22.5,1,over ? steel : light);
        const pen = over ? deep : ivory;
        line(-12,0,10,0,2.8,pen);
        shape("M1 -9 L13 0 L1 9 L5 0 Z",1.4,pen,pen);
        ctx.restore();
    }
}

// Move the two smaller studies below the plan on square and portrait paper.
// Their origins also serve as the centres for the keyboard close-ups.
function layout() {
    const height = canvas.height/fit();
    if (height < 1350) {
        if (current === 2) return { planY:0, side:[-511,785,.86], train:[511,785,.86] };
        return { planY:0, side:[-461,785,1], train:[455,785,1] };
    }
    const stacked = height > 1800;
    const row = (height-1000)/(stacked ? 2 : 1);
    const k = Math.min(row/372,stacked ? 2.65 : 1.47);
    const planY = (1000-height)/2;
    const y = planY+975+row/2;
    return {
        planY,
        side: [stacked ? 0 : -357,y,k],
        train: [stacked ? 0 : 357,stacked ? y+row : y,k]
    };
}

function inspectFigure(key) {
    const {planY,side,train} = layout();
    const [fx,fy,k] = plates[current].focus;
    const [x,y,size] = key === "1" ? [fx,fy+planY,k] : key === "2" ? side : train;
    const zoom = Math.min(canvas.width/510,canvas.height/354)/(fit()*size);
    Object.assign(target,{x,y,zoom});
}

function limitView() {
    const k = (1 - 1/target.zoom) / (2*fit());
    target.x = clamp(target.x, -canvas.width*k, canvas.width*k);
    target.y = clamp(target.y, 500-canvas.height*k, 500+canvas.height*k);
}

canvas.addEventListener("keydown", e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey && (key === "arrowleft" || key === "arrowright")) {
        paused = true;
        phase += key === "arrowright" ? PI/60 : -PI/60;
        return;
    }
    if (e.repeat) return;
    if (key === "m") muted = !muted;
    if (key === " ") paused = !paused;
    if (key === "]" || key === "arrowdown" || key === "arrowright") changePlate(1);
    if (key === "[" || key === "arrowup" || key === "arrowleft") changePlate(-1);
    if (key === "c") {
        cycling = !cycling;
        age = 0;
    }
    if (key === "tab") {
        pressedArrow = 0;
        hoverArrow(0);
        mgfx.params.visible = !mgfx.params.visible;
    }
    if (key === "r") {
        changePlate(-current);
        cycling = true;
        phase = start;
        paused = false;
        mgfx.params.reset();
    }
    if (key === "0") Object.assign(target,home);
    if (key === "1" || key === "2" || key === "3") inspectFigure(key);
});

canvas.addEventListener("wheel", e => {
    if (mgfx.params.visible) return;
    const next = clamp(target.zoom*Math.exp(.13*clamp(e.deltaY,-4,4)),1,6);
    const d = (1/target.zoom-1/next)/fit();
    target.x += d*(e.clientX-canvas.width/2);
    target.y += d*(e.clientY-canvas.height/2);
    target.zoom = next;
    limitView();
});
canvas.addEventListener("mousedown", e => {
    if (e.button !== 0 || mgfx.params.visible) return;
    pressedArrow = arrowAt(e);
    if (pressedArrow) {
        hoverArrow(pressedArrow);
        return;
    }
    // A first browser click may only just have unlocked the audio device.
    const unlocking = mechanism && audio.currentTime===0 && !paused;
    drag = { x:e.clientX, y:e.clientY, phase, view:{...target}, moved:false, unlocking };
});
canvas.addEventListener("mousemove", e => {
    if (!drag) {
        hoverArrow(arrowAt(e));
        return;
    }
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<3) return;
    drag.moved = true;
    if (drag.view.zoom === 1) phase = drag.phase + dx*TAU/(fit()*500);
    else {
        target.x = drag.view.x - dx/(fit()*target.zoom);
        target.y = drag.view.y - dy/(fit()*target.zoom);
        limitView();
    }
});
canvas.addEventListener("mouseup", e => {
    if (pressedArrow) {
        const direction = pressedArrow;
        pressedArrow = 0;
        if (arrowAt(e)===direction) changePlate(direction);
        return;
    }
    if (drag && !drag.moved) {
        const x = (drag.x-canvas.width/2)/(fit()*camera.zoom)+camera.x;
        const y = (drag.y-canvas.height/2)/(fit()*camera.zoom)+camera.y-layout().planY;
        if (Math.hypot((x-565)/124,(y-81)/34) <= 1) changePlate(1);
        else if (!drag.unlocking) paused = !paused;
    }
    drag = null;
});
canvas.addEventListener("blur", () => {
    drag = null;
    pressedArrow = 0;
    hoverArrow(0);
});

// Keep exposure time separate from shaft rotation, so a slow or reversed
// drive still shows the whole collection. Negative age is development time.
function exposure(dt) {
    const duration = interval.value;
    if (!cycling || paused || drag || pressedArrow || target.zoom !== 1 || mgfx.params.visible) {
        if (age < 0 || age > duration-2*rinse) age = 0;
        return 0;
    }
    age += dt;
    if (age >= duration-rinse) {
        const remainder = age-duration;
        changePlate(1);
        age = remainder;
    }
    return age < 0 ? age/rinse : Math.max(0,(age-duration+2*rinse)/rinse);
}

function frame(ms) {
    const dt = last === undefined ? 0 : clamp((ms-last)*.001,0,.1);
    last = ms;
    const elapsed = driveTime(dt);
    const hand = phase-(previousAngle ?? phase);
    const velocity = paused || (drag && drag.view.zoom===1) ? 0 : speed.value*TAU/3;
    phase += elapsed*velocity;
    previousAngle = phase;
    const bath = exposure(dt);
    const plate = plates[current];
    const front = stroke(phase,false), back = stroke(phase,true);
    const scale = fit();
    const w = canvas.width/(2*scale), h = canvas.height/(2*scale);
    const figures = layout();
    const {planY,side,train} = figures;
    limitView();
    for (const field of ["x","y","zoom"]) {
        camera[field] += (target[field]-camera[field])*(1-Math.exp(-dt*13));
    }
    updateSound(dt,bath,figures,velocity,hand);
    contactLight(current,phase);
    ctx.save();
    ctx.translate(canvas.width/2,canvas.height/2);
    ctx.scale(scale*camera.zoom,scale*camera.zoom);
    ctx.translate(-camera.x,-camera.y);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    paper(w,h);
    place(0,planY);
    plate.main(phase,front,back);
    titles(plate);
    ctx.restore();
    place(side[0],side[1],0,side[2]);
    plate.left(phase,front,back);
    ctx.restore();
    place(train[0],train[1],0,train[2]);
    plate.right(phase,front,back);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = Math.min(1,grain.value);
    marks[current]();
    ctx.restore();
    wash.setUniform("halfSize",w,h);
    wash.setUniform("grain",grain.value);
    wash.setUniform("sheet",current);
    wash.setUniform("bath",bath);
    ctx.fillRectWithShader(wash,-w,500-h,2*w,2*h);
    ctx.restore();
    drawArrows();
    requestAnimationFrame(frame);
}
startAudio().catch(err=>console.warn("Cyanotype audio unavailable",String(err)));
requestAnimationFrame(frame);
