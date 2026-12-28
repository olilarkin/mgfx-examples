// Evangelion • NERV display studies
// mgfx run javascript/evangelion.js --watch
// 1–9 latch a monitor, 0 switches automatically. Click / arrows to step,
// drag horizontally to shuttle, Space to freeze, R to restart, M to mute, Tab for settings.
// Reference timecodes below are in "Interfaces of Neon Genesis Evangelion".

window.title = "EVANGELION  /  NERV";
if (canvas.width === 800 && canvas.height === 600) {
    window.width = 960;
    window.height = 720;
}

const monitor = mgfx.param("monitor", { default: 0, min: 0, max: 9 });
const speed = mgfx.param("speed", { default: 1, min: 0, max: 2 });
const analog = mgfx.param("analog", { default: 1, min: 0, max: 1.5 });
const volume = mgfx.param("volume", { default: .90, min: 0, max: 1 });
mgfx.params.visible = false;

// Shared by the drawings and their sound cues.
const ballotCut = 2.5, denial = 1.58, traceLock = 3.4, neuralAlert = 2.5;
const gateOpen = 2.85, compareAt = 2.75, resultAt = 3.72, blueAt = 3.86, blueAgain = 4.27;
const votes = [7, 7, 7, 7, 6, 6, 2, 2, 4, 4, 5, 5, 6, 6, 1, 1, 1, 1, 0, 0, 4, 4, 2, 2];

const W = 960, H = 720, PI = Math.PI, TAU = 2 * PI, DEG = PI / 180;
const { sin, cos, floor, abs, exp, min, max } = Math;
const clamp = n => min(1, max(0, n));
const wrap = (n, m) => n - floor(n / m) * m;
const ramp = (a, b, t) => clamp((t - a) / (b - a));
const pad = (n, len = 2) => String(n).padStart(len, "0");
const amber = "#ffa20d", orange = "#ff8626", mint = "#62e8b4", black = "#020102";

function randomAt(i) {
    let n = Math.imul(i ^ 0x59f32, 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function place(x, y, angle = 0) {
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle * DEG);
}

function halo(color, radius = 6) {
    ctx.shadowBlur = color ? radius * analog.value : 0;
    if (color) ctx.shadowColor = color;
}

function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
}

function box(x, y, w, h, color, width = 2, radius = 0, fill = null) {
    ctx.beginPath();
    if (radius) ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    paint(color, width, fill);
}

function paint(color, width, fill) {
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (color) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
    }
}

function path(points, color, width = 2, fill = null) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    if (fill) ctx.closePath();
    paint(color, width, fill);
}

function segment(x, y, u, v) {
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
}

function cross(x, y, r) {
    segment(x - r, y, x + r, y);
    segment(x, y - r, x, y + r);
}

function ring(x, y, r, color, width = 2, fill = null) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    paint(color, width, fill);
}

function gradient(g, stops) {
    for (const [at, color] of stops) g.addColorStop(at, color);
    return g;
}

function vertical(y1, y2, stops) {
    return gradient(ctx.createLinearGradient(0, y1, 0, y2), stops);
}

// Typeset in cap-height boxes. The source squeezes even adjacent lines of
// the same face to quite different widths. Cache the shaped runs and a dim
// copy for the light that bleeds past the edge of the type.
const bold = "Helvetica", regular = "Helvetica Neue";
const typeCache = new Map();
function label(str, x, y, w, h, color = orange, face = bold, spacing = 0) {
    const key = [str, color, face, spacing, h >= 12].join("|");
    let p = typeCache.get(key);
    if (!p) {
        function typeset(ink) {
            const b = new ParagraphBuilder({ maxLines: 1 });
            b.pushStyle({ fontFamily: face, fontSize: 100, bold: face !== regular,
                          color: ink, letterSpacing: spacing });
            b.addText(str);
            const run = b.build();
            b.dispose();
            run.layout(20000);
            return run;
        }
        p = { ink: typeset(color), glow: h >= 12 ? typeset("#29" + color.slice(1)) : null };
        if (typeCache.size >= 384) {
            const oldest = typeCache.keys().next().value;
            const retired = typeCache.get(oldest);
            retired.ink.dispose();
            if (retired.glow) retired.glow.dispose();
            typeCache.delete(oldest);
        }
        typeCache.set(key, p);
    }
    if (!p.ink.longestLine) return;
    const sx = w / p.ink.longestLine, sy = h / 72;
    const base = -p.ink.alphabeticBaseline;
    place(x, y + h);
    ctx.scale(sx, sy);
    if (p.glow && analog.value) {
        const dx = 1.55 * analog.value / sx, dy = 1.1 * analog.value / sy;
        p.glow.paint(-dx, base);
        p.glow.paint(dx, base);
        p.glow.paint(0, base + dy);
        p.glow.paint(0, base - dy);
    }
    p.ink.paint(0, base);
    ctx.restore();
}

function legend(str, x, y, w, h, color = orange, fill = "#1a0305", inset = 6) {
    box(x, y, w, h, color, 2.6, min(7, h * 0.18), fill);
    label(str, x + inset, y + 5, w - inset * 2, h - 10, color);
}

// The heavy, flared strokes of the two Mincho captions are part of the
// artwork. Draw them as outlines so they survive machines without CJK fonts.
const petition = new Path2D(
    // 提
    "M45 48L61 49L60 26L89 29L83 34V48L91 41L100 52H84V68L99 65L85 77L84 108Q85 124 57 123Q58 111 45 107V104L60 105V85L51 91L45 71L61 69V54L49 54Z " +
    "M99 26L122 32H147L157 26L178 34L171 40V62L150 65V61H123V64L101 67Z M123 37V45H148V37Z M123 50V57H148V50Z " +
    "M94 70L157 70L167 64L186 75H148V88L157 80L181 92H148V104L186 103Q178 110 178 121Q121 123 112 102Q99 119 81 123Q96 106 96 78L125 82L119 86L116 97L126 102V75H99Z " +
    // 訴
    "M218 33H240L251 27L268 38H222Z M211 45H242L253 38L271 51H215Z M217 57H242L251 51L268 63H220Z M217 69H242L251 63L270 76H221Z " +
    "M217 80L238 85H245L253 78L271 86L265 91V120L246 122V115H238V122L217 124Z M238 89V110H246V89Z " +
    "M273 33L296 40Q317 33 328 25L351 43Q330 47 299 46V61H320L332 52L355 66H332V81Q356 84 351 98Q348 106 333 99V122Q327 127 310 124V83L298 80Q294 114 264 125Q278 93 273 33Z M298 66V75L310 77V66Z"
);
const resolution = new Path2D(
    // 決
    "M823 32Q862 30 854 47Q845 58 833 49Q832 41 823 32Z M815 56Q844 53 842 68L858 50Q841 95 851 110Q856 127 835 127Q817 127 827 104L816 96L831 95L842 72Q833 83 822 72Q821 62 815 56Z " +
    "M860 48L882 49L881 30L913 34L907 40V49L923 41L947 52L939 57V77L946 69L958 85H911Q924 102 958 107Q945 118 945 130Q916 125 905 85Q899 120 849 128Q873 112 880 85H858L855 80L881 81L882 54L864 54Z M907 54L906 81H917L918 54Z " +
    // 議
    "M990 32H1008L1019 26L1036 38H993Z M985 44H1011L1022 38L1041 51H989Z M989 57H1010L1020 51L1037 63H992Z M989 69H1010L1020 63L1038 75H992Z " +
    "M988 80L1008 85H1014L1021 78L1038 86L1032 91V125L1014 128V121H1008V128L989 129Z M1008 90V116H1014V90Z " +
    "M1047 31Q1074 29 1075 44H1080L1082 28L1109 32L1092 44H1099L1109 38L1125 49H1089V55H1100L1107 50L1121 61H1089V66H1109L1115 61L1129 71H1037L1034 66H1065V61H1045L1042 55H1065V49H1041L1039 44H1055Q1055 37 1047 31Z " +
    "M1035 84L1059 72L1078 77L1070 81V90H1081L1079 72L1101 74V90L1112 90L1104 76Q1124 74 1124 85L1120 89L1128 95H1112L1126 101L1116 112L1125 104L1125 118Q1136 133 1108 129L1094 122L1068 128L1087 113L1082 99L1070 103V115Q1070 129 1047 129Q1046 118 1034 117L1050 114V110L1038 113L1033 99L1050 98V95H1035V90H1050V85Z M1101 95L1104 101L1110 95Z M1070 95V99L1081 95Z"
);


// 審議中 and 否決 on the small square-cut indicator stamp. Its strokes
// have to stay heavy even when the whole display is reduced to 480 lines.
const deliberation = new Path2D(
    "M17 0H24V3H39V10H34V6H6V10H1V3H17Z M8 8L32 7V10L23 11V16H40V19H29L40 24L37 28L34 26V41H28V39H12V41H6V26L3 28L0 24L12 19H1V16H17V11H8Z " +
    "M17 20L12 24H17Z M23 20V24H28Z M12 27V30H17V27Z M23 27V30H28V27Z M12 33V36H17V33Z M23 33V36H28V33Z M7 12L12 11L16 16H10Z M25 16L29 11L34 12L31 16Z " +
    "M46 1H57V5H46Z M44 7H58V11H44Z M46 13H57V16H46Z M46 18H57V21H46Z M45 23H57V40H45Z M50 27V36H53V27Z " +
    "M63 1H68L70 5H73L76 0H82L79 5H84V8H74V10H82V13H74V15H85V18H58V15H68V13H60V10H68V8H59V5H65Z " +
    "M58 21L70 18V22L67 23V25H72L71 19H76L77 25H85V28H78L79 31L82 28L85 31L81 35L85 38L83 42L77 38L71 42L69 39L74 34L72 28H67V30L71 29V32L67 34V41H60L59 37H62V35L58 36V32L62 31V28H58V25H62V24H58Z M78 20L82 19L85 23L81 24Z " +
    "M105 0H112V7H127V31H121V28H112V42H105V28H96V31H90V7H105Z M96 12V23H105V12Z M112 12V23H121V12Z"
);
const rejected = new Path2D(
    "M11 2H57V6H39L36 9V22H29V14L12 22L8 18L29 6H11Z M40 12L44 9L58 17L54 22Z M16 23H52V41H45V38H23V41H16Z M23 27V34H45V27Z " +
    "M71 2L76 0L84 6L80 10Z M69 13L73 11L82 17L78 22Z M70 38L79 23L84 26L76 42Z M95 0H102V6H115V21H120V25H104Q108 33 121 36L117 42Q104 39 99 29Q94 39 82 42L79 38Q91 34 94 25H84V21H95V11H85V6H95Z M102 11V21H108V11Z"
);

function stamp(x,y,w,h,denied,bright) {
    place(x,y);
    ctx.scale(w/128,h/42);
    const ink = denied ? "#ad0909" : bright ? "#ffd464" : "#940d05";
    halo(ink,bright ? 3 : 6);
    ctx.fillStyle = ink;
    ctx.fill(denied ? rejected : deliberation);
    ctx.restore();
}

// 01:59 • oblique close-up. Each piece of type has its own foreshortening.
function verdict(t) {
    const done = t >= denial;
    const lit = t < .84 || done;
    const ink = "#ed711e", edge = "#db5023";
    place(0,0);
    ctx.lineCap = "butt";
    path([10,-8,-10,136],edge);
    path([544,-5,972,111],edge);
    path([693,-4,972,77],edge);
    path([-5,665,439,725],edge);
    path([-5,708,161,729],edge);
    for (let side = 0; side < 2; side++) {
        ctx.save();
        if (!side) ctx.transform(.96,.245,-.12,.85,12,-77);
        else ctx.transform(.72,.19,-.015,.85,728,109);
        halo("#7a0e02",5);
        ctx.fillStyle = ink;
        ctx.save();
        if (side) {
            ctx.translate(-787, 13);
            ctx.scale(1, .86);
        }
        ctx.fill(side ? resolution : petition);
        ctx.restore();
        halo(null);
        for (const y of [0,12,132,144]) box(12,y,386,6,"#5edacb",2);
        ctx.restore();
    }
    ctx.save();
    ctx.transform(1,.24,-.13,1,37,65);
    label("CODE : 239",0,0,290,40,ink,regular);
    ctx.restore();
    ctx.save();
    ctx.transform(1,.235,-.115,1,87,137);
    const commands = ["FILE:MAGI_SYS","EXTENTION:4088","EX_MODE:OFF","PRIORITY:AAA"];
    for (let i=0; i<4; i++) label(commands[i],0,i*28,commands[i].length*20,18,ink,bold,13);
    ctx.restore();
    ctx.save();
    ctx.transform(1,.22,-.02,1,802,320);
    const rim = done ? "#710a0a" : "#ffd663";
    for (const inset of [0,7]) box(inset,inset,175-2*inset,84-2*inset,rim,1.9);
    stamp(19,16,137,54,done,true);
    ctx.restore();

    halo("#911908",7);
    ctx.beginPath();
    segment(380,420,432,386);
    segment(656,434,696,484);
    segment(456,555,622,583);
    paint(ink,12);
    ctx.save();
    ctx.transform(1,.17,-.075,1,477,462);
    label("MAGI",0,0,134,36,ink,"Times");
    ctx.restore();
    const affirmative = done ? "#85b6e4" : "#5de69a";
    const ice = done ? "#080832" : "#010d08";
    const negative = t < .22 ? affirmative : t >= .44 && t < 1.27 ? black : "#a00c02";
    path([393,16,724,106,719,404,615,469,471,441,368,331],edge,2.3,lit ? affirmative : black);
    path([18,270,298,328,467,502,457,665,-31,595],edge,2.3,lit ? affirmative : black);
    path([613,530,776,429,972,468,972,743,607,689],edge,2.3,negative);
    if (lit) {
        ctx.save();
        ctx.transform(1,.215,-.047,1,380,241);
        label("BALTHASAR·2",0,0,335,47,ice,regular);
        ctx.restore();
        ctx.save();
        ctx.transform(1,.17,-.097,1,80,438);
        label("CASPER·3",0,0,337,46,ice,regular);
        ctx.restore();
    }
    if (negative !== black) {
        ctx.transform(1,.165,-.031,1,643,542);
        label("MELCHIOR·1",0,0,333,42,t < .22 ? ice : "#410002");
    }
    ctx.restore();
}

function magi(t) {
    if (t >= ballotCut) return verdict(t - ballotCut);
    // 01:43 • code 132. Small misregistration between the paint and keyline.
    place(0, -0.7);
    ctx.rotate(0.0057);
    halo("#8a1908", 9);
    box(61, 65, 841, 607, "#ff9d08", 7);
    ring(483, 394, 198, "#ffa430", 2.8);
    ctx.fillStyle = amber;
    ctx.save();
    ctx.translate(90, 92);
    ctx.scale(2 / 3, 2 / 3);
    ctx.fill(petition);
    ctx.fill(resolution);
    ctx.restore();
    halo(null);
    for (const x of [99, 615]) {
        for (const y of [89, 97, 180, 188]) box(x, y, 250, 4, "#62f8dc", 1.9, 0.8);
    }
    label("CODE : 132", 106, 202, 188, 39, amber);
    const data = ["FILE:MAGI_SYS", "EXTENTION:2048", "EX_MODE:ON", "PRIORITY:A"];
    for (let i = 0; i < data.length; i++)
        label(data[i], 106, 260 + 25 * i, data[i].length * 13.5, 17, amber, bold, 11);
    if (floor(t * 3) % 2 === 0) rect(241, 354, 28, 2, amber);
    label("MAGI", 406, 368, 152, 37, amber, "Times", 0);
    halo("#7a0705", 10);
    box(704, 216, 157, 66, "#520305", 5, 2);
    box(710, 222, 145, 54, "#520305", 3);
    stamp(719,229,122,42,false,false);
    halo(null);

    // Bit order: Melchior, Balthasar, Casper. Uneven holds from the cut.
    const mask = votes[floor(t * votes.length / ballotCut)];
    function chamber(x, y, angle, number, name, w) {
        const lit = mask & (1 << (number - 1));
        place(x, y, angle);
        halo("#a82d0e", 6);
        box(-110, -110, 220, 220, "#ffac38", 3, 0, black);
        if (lit) {
            const wash = gradient(ctx.createLinearGradient(-103, -110, 85, 110),
                [[0, "#83f1ca"], [0.55, mint], [1, "#59e6ac"]]);
            halo("#f8f8a0", 6);
            box(-108, -108, 216, 217, "#cafab2", 1.4, 2, wash);
            halo(null);
            label(String(number), -32, angle ? 12 : -80, 64, 70, "#020907");
            label(name, -w / 2, angle ? -92 : 71, w, 25, "#02150e", regular, 5);
        }
        ctx.restore();
    }
    chamber(482, 198, 0, 2, "BALTHASAR", 198);
    chamber(312, 493, 60, 3, "CASPER", 154);
    chamber(650, 493, -60, 1, "MELCHIOR", 193);
    ctx.restore();
}

// 00:02 and 02:09 • two bundles of faceted traces resolve to one.
function counter(value, x, y, color) {
    const masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
    ctx.beginPath();
    for (const c of value) {
        if (c === ":") {
            segment(x + 7, y + 7, x + 7, y + 8);
            segment(x + 7, y + 22, x + 7, y + 23);
        } else {
            const mask = masks[Number(c)];
            const spans = [[0,0,14,0], [14,0,14,14], [14,14,14,28], [0,28,14,28],
                           [0,14,0,28], [0,0,0,14], [0,14,14,14]];
            for (let j = 0; j < 7; j++) {
                if (!(mask & (1 << j))) continue;
                const [a, b, c, d] = spans[j];
                segment(x + a, y + b, x + c, y + d);
            }
        }
        x += 21;
    }
    paint(color, 2.4);
}

// Project four rails and the transverse hoops of each tube. The spacing
// increases as the tangent steepens, as in the early wireframe render.
function bundle(shift, twist, color, weight) {
    ctx.beginPath();
    for (let j = 0; j < 7; j++) {
        const crest = 41 + 62 * j + shift;
        let prev;
        for (let i = -11; i <= 22; i++) {
            const u = TAU * i / 20;
            const x = crest + i * 48;
            const y = 367 - 191 * cos(u);
            const slope = 191 * TAU / 960 * sin(u);
            const normal = 10 / Math.sqrt(1 + slope * slope);
            const next = [];
            for (let k = 0; k < 4; k++) {
                const a = twist + k * PI / 2 + j * 0.13 + u * 0.35;
                const offset = cos(a) * normal;
                const px = x - slope * offset + 7 * sin(a), py = y + offset + 3.8 * sin(a);
                if (prev) segment(prev[k * 2], prev[k * 2 + 1], px, py);
                next.push(px, py);
            }
            ctx.moveTo(next[0], next[1]);
            for (let k = 2; k <= 6; k += 2) ctx.lineTo(next[k], next[k + 1]);
            ctx.closePath();
            prev = next;
        }
    }
    paint(color, weight);
}

function syncScope(t) {
    const phase = floor(t * 24) / 24;
    const lock = ramp(1.1, traceLock, phase);
    const white = "#ffe3d9", pink = "#ffd2cb";
    if (t < 2.1) {
        halo("#9b1704", 9);
        box(623, 49, 174, 77, orange, 4, 8);
        label("EVA-01", 630, 62, 161, 54);
        label("SUBJECT:", 635, 138, 128, 21);
        label("REI AYANAMI", 634, 169, 241, 36);
        halo(null);
    }
    place(0, 1.5);
    ctx.rotate(-0.002);
    halo("#a4402c", 9);
    path([0,82, 960,82], white, 8);
    path([0,633, 960,633], white, 8);
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) segment(86, 94 + i * 8.87, 100, 94 + i * 8.87);
    for (let i = 0; i <= 23; i++) segment(867, 99 + i * 22.13, 879, 99 + i * 22.13);
    for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++) cross(155 + 222.5 * i, 120 + j * 222.5, 12.5);
    for (let i = -52; i <= 55; i++) {
        const x = 467 + i * 8.9, len = i % 5 ? 0.4 : i % 10 ? 12 : 20;
        segment(x, i === 0 ? 633 : 655 - len / 2, x, 655 + len / 2);
    }
    cross(728, 39, 5);
    segment(724, 51, 732, 51);
    paint(pink, 2.1);
    const ticks = floor(phase * 12);
    const delta = floor(38163 * (1 - lock) ** 2 + 28 * randomAt(ticks));
    counter("0:" + pad(floor(delta / 1000)) + ":" + pad((delta * 97 + 145 * ticks) % 100000, 5), 748, 29, pink);
    halo(null);
    for (let i = -5; i <= 5; i++) {
        const x = 467 + i * 89, w = i > 0 ? 32 : i < 0 ? 24 : 15;
        label((i > 0 ? "+" : "") + i, x - w / 2, 676, w, 18, white);
    }
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const phaseError = (1 - lock) * (82 + 49 * cos(phase * 2.2));
    const theta = 0.48 * phase;
    if (lock < 1) {
        ctx.globalAlpha = min(1, 3 * (1 - lock));
        halo("#8d0909", 8);
        bundle(phaseError, -theta, "#7d1112", 2.8);
        halo(null);
        bundle(-0.29 * phaseError, theta, "#426cd3", 1.7);
        bundle(0.23 * phaseError, theta + 0.7, t < 2.1 ? "#d87132" : "#ac3680", 1.7);
    }
    ctx.globalAlpha = 0.56 + 0.44 * lock;
    halo(lock > 0.7 ? "#ad3f25" : "#763f78", 6);
    bundle(0, theta, lock > 0.7 ? white : "#d299e1", 2);
    ctx.restore();
    ctx.restore();
}

// 00:55 / 02:26 • sample the chart at fixed paper positions, so a spike
// keeps its shape as it travels past the comparator.
function signal(ch, s) {
    const burst = (c, w) => exp(-(((wrap(s - c + 380, 760) - 380) / w) ** 2));
    const noise = n => randomAt(floor(s / n) + ch * 60017 + n * 431) * 2 - 1;
    const ragged = 0.49 * noise(4) + 0.36 * noise(9) + 0.22 * noise(21);
    const drift = 5 * sin(s * 0.028 + ch) + 3 * sin(s * 0.069);
    switch (ch) {
        case 1: return drift + ragged * (7 + 49 * burst(90, 62) + 42 * burst(446, 43) + 28 * burst(657, 41));
        case 2: return 2 * drift + ragged * (12 + 31 * burst(148, 78) + 50 * burst(278, 37)) +
            burst(280, 53) * (46 * sin(s * .105) - 20 * cos(s * .252));
        case 3: return drift * .45 + ragged * (5 + 45 * burst(40, 80) + 30 * burst(456, 26));
        case 4: return 34 * cos(.041 * s - 3.7 * sin(.009 * s)) +
            burst(328, 106) * (14 * sin(.072 * s) + 3 * ragged);
        default: return drift + ragged * (10 + 80 * burst(220, 92) + 39 * burst(705, 55));
    }
}

function neurograph(t) {
    const alert = t >= neuralAlert;
    const paper = floor(t * 16) * 11;
    const names = ["TEMPORAL LODE", "AMYGDARA", "HIPPOCAMPUS", "PARIETAL LODE", "MOTOR CORTEX", "SENSORY CORTEX"];
    place(alert ? 63 : 5, -2);
    ctx.transform(alert ? 0.935 : 1, alert ? -0.003 : 0.006, -0.007, 1, 0, 0);
    const band = vertical(0, 683, alert ?
        [[0, "#230101"], [.55, "#400403"], [.86, "#2c0302"], [1, black]] :
        [[0, "#4a4a13"], [.3, "#303e19"], [.75, "#36418a"], [.87, "#181f7a"], [1, black]]);
    for (let ch = 0; ch <= 5; ch++) rect(190 * ch, 0, 53, 683, band);
    halo("#ed2800", 6);
    ctx.beginPath();
    for (let i = 0; i <= 128; i++) {
        const y = 36 + (i - 6) * 5.66;
        segment(96, y, 96 - (i % 6 === 0 ? 36 : i % 3 === 0 ? 18 : 9), y);
    }
    paint(orange, 2.7);
    halo(null);
    for (let ch = 0; ch <= 5; ch++) {
        const x = 190 * ch - 20;
        const w = [136, 98, 122, 131, 136, 151][ch];
        place(x, 200, -90);
        label(names[ch], 0, -9, w, 19);
        ctx.restore();
        label(pad(ch), x - 12, 214, 26, 19);
        label("-" + pad(ch), x - 24, alert ? 631 : 658, 34, 18);
    }
    halo("#fc0000", 15);
    path([-90,207,1000,207], "#b01119", 6);
    path([-90,207,1000,207], "#ff524b", 2.5);
    halo(null);
    ctx.globalCompositeOperation = "screen";
    for (let ch = 0; ch <= 5; ch++) {
        if (!alert && !ch) continue;
        const hot = alert && (ch === 2 || ch === 3);
        ctx.beginPath();
        for (let y = -12; y <= 735; y += 4) {
            const x = ch * 190 - 66 + signal(ch, y - paper);
            if (y === -12) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        const c = hot ? "#b6ffce" : alert ? "#62e6a3" : "#bcd6da";
        halo(hot ? "#38ff62" : c, hot ? 18 : 5);
        paint(c, hot ? 4.6 : alert ? 3 : 4.5);
        halo(null);
    }
    ctx.restore();
}

// 00:30 and 00:49 • the D24 gate stalls, then clears the other bank.
function borderLine(t) {
    const step = floor(t * 24) / 24;
    const open = step >= gateOpen;
    const red = "#970e02", gold = "#ffad19", on = "#affbc3";
    place(1, -2);
    ctx.rotate(.0045);
    ctx.lineCap = "butt";
    halo("#fd3407", 6);
    ctx.beginPath();
    for (const x of [275, 637, 840]) segment(x, -5, x, 735);
    for (let i = 0; i < 5; i++) {
        const y = 123 + i * 134;
        segment(-10, y, 83, y);
        if (i < 2) segment(302, y - 17, 438, y - 102);
    }
    segment(729, 405, 729, 735);
    for (let i = 0; i < 3; i++) segment(729, 405 + i * 134, 802, 405 + i * 134);
    paint(gold, 3);
    halo(null);
    const left = ["A13", "A14", "D22", "D23", "D24"];
    for (let i = 0; i < 5; i++) label(left[i], 14, 58 + i * 134, 41, 19, gold);
    for (let i = 0; i < 4; i++)
        label("D" + (23 + i), 375, 101 + i * 134 + (i > 1 ? 133 : 0), 45, 19, gold);
    for (let i = 0; i < 3; i++) label("C" + (50 + i), 685, 396 + 134 * i, 44, 20, gold);
    label("AGTG01001", 279, 162, 74, 15, gold);
    label("ATCA01100", 642, 470, 76, 15, gold);
    for (const x of [330, 661]) label("ABSOLUTE-L", x, 340, 130, 20, gold);
    for (let side of [-1, 1]) {
        place(737 + 8 * side, side === 1 ? 5 : 130, side * 90);
        label("ABSOLUTE-LINE", 0, -16, 126, 16, gold);
        ctx.restore();
    }
    const bus = open ? on : red;
    halo(open ? "#b5e296" : "#ac1605", 5);
    path([361,735,361,448,391,448], bus, 12);
    path([738,-5,738,251,709,251], bus, 12);
    path([343,409,386,409], bus, 10);
    path([713,291,757,291], bus, 10);
    halo(null);
    for (let i = 0; i < 5; i++) {
        path([353,441 + 60*i,369,457 + 60*i], black, 2.6);
        path([730,-2 + 60*i,746,14 + 60*i], black, 2.6);
    }
    function relay(x, y, direction, level) {
        place(x, y);
        ctx.scale(direction, 1);
        const front = 320 * clamp(level) - 30;
        let fill = level < 1 ? red : mint;
        if (level > 0 && level < 1) {
            fill = gradient(ctx.createLinearGradient(front - 36, 0, front + 36, 0),
                [[0,mint], [.42,"#94dfbc"], [.62,"#af6347"], [1,red]]);
        }
        halo(level >= 1 ? "#78ffc0" : "#750002", 4);
        path([0,0, 263,-163, 263,-91, 0,72], level >= 1 ? "#9ffbd1" : red, 1.3, fill);
        halo("#eb6311", 5);
        path([0,0, 45,-28, 45,-2, 0,26], "#ffc23e", 1, "#ff9900");
        ctx.restore();
    }
    for (let i = -1; i < 7; i++) {
        relay(56, 84 + i * 134, 1, (step - .33 - i * .10) * 7);
        if (i !== 2) {
            let level = (step - 1.33 - i * .12) * 6;
            if (i === 1 && !open && step > 1.3) level = .19 + .075 * cos(14 * step);
            if (i > 2) level = (step - gateOpen - (i - 3) * .12) * 7;
            relay(419, 127 + i * 134, 1, level);
        }
        relay(1045, 264 + i * 134, -1, (step - 3.36 - i * .13) * 7);
    }
    // The amber tab is at the near edge on both banks.
    for (let i = -1; i < 5; i++) {
        const y = 101 + 134 * i;
        path([782,y,827,y+28,827,y+53,782,y+25], "#ffbc2c", 1.4, "#ff9800");
    }
    halo(open ? "#d3ff9c" : "#a61b03", 5);
    path([392,406,709,209,709,297,392,494], open ? "#e0ffb1" : red, 2, open ? mint : red);
    for (const [x,y] of [[392,406], [693,219]]) {
        path([x,y,x+16,y-10,x+16,y+78,x,y+88], gold, 1, gold);
        for (let j = 0; j < 3; j++) {
            const a = y + 30 * j + 3;
            path([x,a,x+16,a+15,x+16,a+28,x,a+13], null, 0, open ? "#ffe9a5" : red);
        }
    }
    place(424, 402, -31.8);
    label("BORDER-LINE", 0, 0, 265, 44, open ? "#ffe2ab" : "#ff9e34");
    ctx.restore();
    ctx.restore();
}

// 00:50 • fifth Angel, inner torus. The two scales turn at different rates.
function torus(t) {
    const frame = floor(t * 24) / 24;
    const power = ramp(.42, 1.56, frame) * ramp(4.89, 3.58, frame);
    place(7, -3);
    ctx.rotate(.0065);
    const surround = vertical(0, 720, [[0,"#9a991d"], [.15,"#617f09"], [.45,"#3d6b0c"],
        [.66,"#407456"], [.87,"#477c88"], [1,"#2d6292"]]);
    rect(-10,-10,990,750,surround);
    halo("#ed5513", 5);
    ctx.beginPath();
    for (const x of [56, 889]) {
        for (let i = 0; i < 4; i++) {
            const y = 83 + i * 190;
            cross(x, y, 22);
            segment(x < 100 ? -10 : 935, y, x < 100 ? 20 : 970, y);
        }
    }
    for (const x of [0, 950]) segment(x, -10, x, 740);
    paint("rgba(255,167,100,0.55)", 1.3);
    const scaleInk = vertical(0,690,[[0,"#ffad27"],[.56,"#ff9b37"],[1,"#ffb898"]]);
    ctx.beginPath();
    for (let i = -16; i <= 16; i++) {
        const y = 370 - i * 22.64;
        segment(89,y,i % 2 ? 99 : 110,y);
    }
    segment(132,370,159,370);
    segment(818,370,847,370);
    segment(486,15,486,39);
    segment(486,696,486,740);
    paint(scaleInk, 3);
    halo(null);
    for (let i = -7; i <= 8; i++) {
        const y = 370 - i * 45.28;
        label(String(i), i < 0 ? 106 : i ? 112 : 70, y - 7, i < 0 ? 22 : 13, 14,
              i > 0 ? "#ffa636" : i < -3 ? "#ffb696" : "#ff993d");
    }
    label("0", 857, 363, 12, 14, "#ff9955");
    const surroundLight = "#adeeea";
    halo("#77ffff", 38);
    box(170,52,633,635,surroundLight,8,0,"#000844");
    halo(null);
    // Soft blue spill along the inside edge of the recessed square.
    for (let i = 0; i < 4; i++) {
        place(486,370,90*i);
        const g = vertical(-314, -249, [[0,"#051c65"],[.32,"#01072b"],[1,"#010212"]]);
        path([-314,-314,314,-314,249,-249,-249,-249], null, 0, g);
        path([-322,-322,-314,-314], "#1d4253", 3);
        ctx.restore();
    }
    rect(236,120,501,501,"#010212");
    place(486,370);
    const cool = gradient(ctx.createRadialGradient(0,0,158,0,0,298),
        [[0,"#020445"], [.6,"#00054d"], [.9,"#1d0a48"], [1,"#300c43"]]);
    const hot = gradient(ctx.createRadialGradient(0,0,158,0,0,298),
        [[0,"#4a0217"], [.27,"#6b081c"], [.62,"#844728"], [1,"#9f862d"]]);
    ring(0,0,298,null,0,cool);
    ctx.globalAlpha = power;
    ring(0,0,298,null,0,hot);
    ctx.globalAlpha = 0.17 + power * .83;
    ring(0,0,250,"#240402",2);
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
        const a = i * TAU / 24 + frame * .59;
        segment(217*cos(a),217*sin(a),250*cos(a),250*sin(a));
    }
    paint("#210600",2);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const a = i * PI / 4 - frame * 1.15 + .28;
        segment(252*cos(a),252*sin(a),293*cos(a),293*sin(a));
    }
    paint("#170101",8);
    ctx.globalAlpha = 1;
    ring(0,0,164,"#090109",2,black);
    halo("#ff3716", 6);
    ctx.beginPath();
    for (let i = 0; i < 360; i++) {
        const a = DEG * i, r = i % 6 ? 292 : 285;
        segment(r*cos(a),r*sin(a),298*cos(a),298*sin(a));
    }
    paint(power > .55 ? "#ffa846" : "#ff6146",2.2);
    ctx.beginPath();
    for (const i of [-1,1]) {
        for (const j of [-1,1]) cross(179*i,285*j,22);
    }
    paint("#ff7452",1.9);
    ctx.beginPath();
    for (const i of [-1,1]) {
        for (const [u,v] of [[155,162],[280,297]]) {
            segment(i*u,0,i*v,0);
            segment(0,i*u,0,i*v);
        }
    }
    segment(-27,22,155,22);
    segment(92,44,152,44);
    paint("#ffa133",3.5);
    label("INNER TORUS REACTOR", -25,5,175,12);
    label("active", 94,27,56,14);
    ctx.restore();
    halo("#ff6109", 9);
    box(723,30,231,128,orange,3.4,6,"#080307");
    label("5th ANGEL:", 735,42,174,25);
    label("A.T.Field; extended", 735,81,211,19);
    ctx.restore();
}

// 01:09–01:20 • a 271-element hexagonal lattice. Partition each frame into
// two paths so the interstices and red spill are drawn only once per state.
const rods = [];
for (let column = -9; column <= 9; column++) {
    const count = 19 - abs(column);
    for (let row = 0; row < count; row++) {
        const x = 477 + column * 30.8, y = 370 + (row - (count - 1) / 2) * 35.6;
        const corners = [];
        for (let n = 0; n < 6; n++) corners.push(x + 20.5*cos(n * PI / 3), y + 20.5*sin(n * PI / 3));
        const threshold = 735 - y + 71 * (randomAt(rods.length) - .5) + 16 * sin(column * 1.7);
        rods.push({ corners, threshold });
    }
}

function fuelFront(t) {
    return 740 * ramp(.25, 4.12, t) * ramp(4.90, 4.52, t);
}

function fuelBundle(t) {
    const fuel = "#ff9533", grid = "#ff8950";
    const advance = floor(t * 12) / 12;
    const front = fuelFront(advance);
    place(3,-2);
    ctx.rotate(.006);
    rect(-10,-5,985,740,vertical(0,720,[
        [0,"#480804"], [.055,"#530d3d"], [.145,"#010939"], [.23,"#374572"],
        [.36,"#354a15"], [.47,"#53480a"], [.58,"#8c4620"], [.74,"#460200"], [1,"#540809"]
    ]));
    halo("#ff3d23", 7);
    ctx.beginPath();
    for (let i = 1; i <= 19; i++) {
        const y = 736 - i * 35.7;
        segment(64,y, min(738, 465 + 1.75*min(y - 38, 700-y)),y);
        label(pad(i * 2),36,y-7,24,15,grid);
        const x = 168 + i * 30.8;
        segment(x,41 + max(i-9,0)*18,x,710);
        if (i < 9) label(pad(i * 2 - 1),x-11,22,24,15,grid);
    }
    segment(168,370,168,710);
    segment(787,370,787,711);
    paint(grid,2.5);
    rect(160,357,16,25,fuel);
    rect(779,357,16,25,fuel);
    halo("#fff2b6", 6);
    ctx.beginPath();
    for (const r of [356,427,497]) {
        ctx.moveTo(477 + r,370);
        ctx.arc(477,370,r,0,TAU);
    }
    for (let i = 0; i < 32; i++) {
        const x = cos(i * TAU/32), y = sin(i * TAU/32);
        segment(477+356*x,370+356*y,477+497*x,370+497*y);
    }
    paint("#ffefbf",3.1);
    halo(null);
    for (const alarm of [false, true]) {
        ctx.beginPath();
        for (const rod of rods) {
            if ((rod.threshold <= front) !== alarm) continue;
            const p = rod.corners;
            ctx.moveTo(p[0],p[1]);
            for (let j = 2; j < 12; j += 2) ctx.lineTo(p[j], p[j+1]);
            ctx.closePath();
        }
        paint(alarm ? "#4f0704" : "#020c08", 3.5, alarm ? "#990b07" : "#5bc583");
    }
    halo("#ff5215", 7);
    const ink = "#350603";
    legend("J.A.FUEL BUNDLE", 694,53,231,53,fuel,ink,10);
    for (const [i, s, w] of [[0,"SPACER",114], [1,"FUEL PELLET",179], [2,"PENCIL",101], [3,"PRESSURE",148]])
        legend(s,821,114+i*40,w,33,fuel,ink);
    box(821,295,239,290,fuel,3,5,ink);
    for (let i = 0; i < 9; i++) label("CONTROL ROD " + pad(i + 1),830,305+i*31.6,200,21,fuel);
    legend("END CAP",821,613,117,33,fuel,ink);
    legend("END PLATE",821,653,145,33,fuel,ink);
    ctx.restore();
}

// 02:38 • MAGI network. Keep numerals vertical even in the rotated stations.
function station(x, y, rotation, id, pulse) {
    const local = id === 1;
    const edge = local ? "#ffe9ba" : "#ff8354";
    place(x,y,rotation);
    halo(local ? "#66ffff" : "#f72618", 8);
    path([-112,-93,112,-93,112,22,40,22,40,92,-40,92,-40,22,-112,22],
         edge, 3, local ? "#a3f4ff" : "#db2e23");
    halo(null);
    for (let i = -1; i <= 1; i++) {
        const a = 72 * i, b = i ? -36 : 34;
        box(a-28,b-49,56,98,edge,2.7,10,"#080101");
        place(a,b,-rotation);
        label(String(i+2),-18, local ? -20 : rotation ? -34 : -41, 36,41,"#ffa523");
        ctx.restore();
        if (pulse && !local) {
            const end = b + 45;
            halo("#158aff",10);
            ring(a,end,4,null,0,"#4689ff");
            ctx.beginPath();
            for (let j = 0; j < 16; j++) {
                const r = randomAt(87 + j + i * 103);
                segment(a,end,a + (r - .5)*190, end + 30 + 156*randomAt(j*1007));
            }
            paint("rgba(80,130,255,0.34)",1.1);
            halo(null);
        }
    }
    ctx.rotate(-rotation*DEG);
    if (rotation && !local) ctx.translate(rotation < 0 ? -42 : 42, -37);
    const offset = local ? 27 : rotation ? -22 : -82;
    const c = local ? "#00502e" : "#930d0d";
    label("MAGI",-32,offset,60,19,c);
    label(pad(id),-26,offset+27,48,27,c);
    ctx.restore();
}

function barrier(t) {
    const tick = floor(t * 12);
    const phase = tick % 12, pulse = phase < 3;
    const c = "#ff952b";
    rect(0,0,W,H,gradient(ctx.createLinearGradient(0,0,960,500),
        [[0,"#010101"],[.61,"#010a04"],[1,"#110302"]]));
    place(-1, 2 - t * 9);
    ctx.rotate(-.002);
    const wall = vertical(-10,703, [[0,"#217447"],[.23,"#4b9428"],[.49,"#9ab634"],
        [.65,"#bfaa4c"],[.84,"#bb5b31"],[1,"#bd1511"]]);
    for (let mirror of [false, true]) {
        ctx.save();
        if (mirror) ctx.transform(-1,0,0,1,974,0);

        // Bundles of short blue vectors meet at three contact strips.
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = .64 * [1,.9,.67,.42,.24,.13,.045,.05,.14,.25,.4,.74][phase];
        const seed = tick * 419 + (mirror ? 9371 : 0);
        for (let pass = 0; pass < 4; pass++) {
            ctx.beginPath();
            for (let j = 0; j < 55; j++) {
                const n = seed + 4*j + 591*pass;
                const r = randomAt(n);
                const x = 50 + 244*r;
                const bottom = 719 - 276*r;
                const y = 180 + (bottom - 180)*randomAt(n+1);
                const v = (randomAt(n+2) - .5);
                if (pass < 2) segment(x, y, x + v*157, y + 217*(randomAt(n+3)-.29));
                else segment(x, y, x - 180*randomAt(n+3), y + v*80);
            }
            paint("#204fae", pass % 2 ? .9 : 1.8);
        }
        ctx.restore();
        ctx.lineCap = "butt";
        ctx.lineJoin = "miter";
        path([-6,188,88,-3,311,-3], wall, 14);
        path([310,-62,314,406,184,580,184,683,159,706,-20,706],wall,29);
        path([301,772,301,594,398,471,493,471],wall,29);
        path([182,592,301,592],wall,12);
        path([313,399,398,468],wall,11);
        box(-105,499,168,83,"#ff7e43",3,1,"#d32717");
        box(-91,513,143,55,"#ff8354",3,7,black);
        ctx.restore();
    }
    rect(312,314,345,29,wall);
    station(484,201,0,2,pulse);
    station(104,277,-45,6,pulse);
    station(868,277,45,3,pulse);
    station(485,625,180,1,false);

    halo("#bf2d10",6);
    for (const x of [94,685]) legend("SUPPORT LINE", x,14,188,32,c);
    legend("MATSUSHIRO",402,63,163,34,c);
    label("CHINA",141,96,76,17,c);
    legend("BEIJING",147,117,107,35,c);
    label("GERMANY",703,106,121,17,c);
    legend("BERLIN",707,128,100,34,c);
    legend("MASSACHUSETTS",-119,389,208,35,c);
    legend("1st. DEFENSE LINE",382,350,213,29,c);
    label("MAIN BARRIER",358,388,261,24,c);
    legend("2nd. DEFENSE LINE",385,420,207,28,c);
    legend("TOKYO-3",405,493,164,32,c);
    for (const sign of [-1,1]) {
        const left = sign < 0;
        place(489 + sign * 210,507,sign * 53);
        legend("3rd. DEFENSE LINE",-78,-11,156,23,c);
        ctx.restore();
        place(487 + sign*156,669,sign*90);
        legend((left ? "LEFT" : "RIGHT") + " SIDE BARRIER",-68,-10,136,20,c);
        ctx.restore();
        const x = left ? 240 : 736;
        box(x-39,616,78,58,c,2.6,7,"#180305");
        label(left ? "LEFT" : "RIGHT",x-34,624,67,19,c);
        label("FLANK",x-34,647,67,19,c);
        const u = left ? 440 : 534;
        path([u,532,u+sign*64,532,u+sign*92,570,u+sign*92,596,u,596],
             "#c66127",2,"#160205");
        for (const [i,word] of ["FINAL","DEFENSE","ZONE"].entries()) {
            const w = [55,78,49][i];
            label(word,left ? u-w-2 : u+2,537+i*19,w,16,c);
        }
        ctx.save();
        const flash = phase === 6 || phase === 7;
        ctx.globalAlpha = flash ? 1 : .2;
        legend("COLLAPSING",left ? 121 : 713,389,144,44,flash ? "#ff3936" : "#4d1828","#520306");
        ctx.restore();
    }
    ctx.restore();
}

// 02:43 • protection No. 666. Trace the flat, curled '6' once. The
// projected digits are wider than they are high, including at the poles.
function six(x,y,a) {
    const u = cos(a), v = sin(a);
    const px = (i,j) => x + u*i - v*j, py = (i,j) => y + i*v + u*j;
    ctx.moveTo(px(10,-6),py(10,-6));
    for (const [x1,y1,x2,y2,x3,y3] of [
        [4,-10,-12,-9,-12,1], [-12,7,-7,8,0,8],
        [16,8,15,0,3,0], [-1,0,-7,1,-11,3]
    ]) ctx.bezierCurveTo(px(x1,y1),py(x1,y1),px(x2,y2),py(x2,y2),px(x3,y3),py(x3,y3));
}

function shieldTracks(t) {
    const rails = vertical(-370,370,[[0,"#17513c"],[.32,"#526831"],[.53,"#706632"],
                              [.72,"#735039"],[1,"#6c0914"]]);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const radius = 113 + i*27.5;
        for (let j = 0; j < 4; j++) {
            const a = j*PI/2;
            const start = a + (j === 3 ? .47 : .036);
            ctx.moveTo(radius*cos(start),radius*sin(start));
            ctx.arc(0,0,radius,start,a+PI/2-.032);
        }
    }
    for (let i = 0; i < 6; i++) {
        const r = 366 + i*49;
        for (let j = 0; j < 4; j++) {
            const a = j * PI/2 + 44/r;
            ctx.moveTo(r*cos(a),r*sin(a));
            ctx.arc(0,0,r,a,(j+1)*PI/2-44/r);
        }
    }
    paint(rails,8);
    // Return bends where the four quadrants meet.
    for (let j = 0; j < 4; j++) {
        place(0,0,j*90);
        const tone = ["#696432","#690c16","#636538","#245139"][j];
        for (const side of [-1,1]) {
            ctx.save();
            ctx.scale(1,side);
            for (let k = 0; k < 2; k++) {
                const offset = k*98;
                place(offset,0);
                ctx.beginPath();
                ctx.moveTo(363,42);
                ctx.bezierCurveTo(362,25,320,47,320,25);
                ctx.bezierCurveTo(320,5,416,23,416,11);
                ctx.moveTo(413,44);
                ctx.bezierCurveTo(414,32,385,52,382,33);
                ctx.bezierCurveTo(379,10,446,41,441,16);
                paint(tone,7);
                ctx.restore();
            }
            ctx.restore();
        }
        ctx.restore();
    }
    for (let i = 0; i < 8; i++) {
        const r = 113 + i*27.5;
        const color = i > 3 ? "#405130" : "#655336";
        for (let j = 0; j < 3; j++) {
            place(0,0,j*90);
            label(String(i+1),r-6,-6,12,10,color);
            ctx.restore();
        }
        for (let k = 0; k < 8; k++) {
            place(0,0, (k+.6)*3.03);
            label("PROT.NO."[k],-r*.024,-r-5,r*.044,10,color);
            ctx.restore();
        }
    }
    const tick = floor(t * 24);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const r = 344 + 49*i;
        const span = PI/2 - 102/r;
        const count = floor(span*r/114);
        const stride = span/count;
        const phase = (tick % 48) / 48 * stride * (i % 2 ? 1 : -1);
        for (let quadrant = 0; quadrant < 4; quadrant++) {
            const start = quadrant * PI/2 + 51/r;
            const end = start + span;
            for (let j = 0; j < count; j++) {
                for (let k = 0; k < 3; k++) {
                    const a = start + wrap((j+.5) * stride + (k-1)*30/r + phase,span);
                    if (a < start+8/r || a > end-8/r) continue;
                    if (wrap(tick/48 + (i%2 ? a : -a)/TAU + i*.052,1) > .81) continue;
                    six(r*cos(a),r*sin(a),a + PI/2);
                }
            }
        }
    }
    halo("#269156",6);
    paint("#68d7a0",3.8);
    halo(null);
}

function typeB(t) {
    rect(0,0,W,H,vertical(0,H,[[0,"#010807"],[.6,"#0c0304"],[1,"#180104"]]));
    place(479,357);
    shieldTracks(t);
    ctx.restore();
    const c = "#f58825", key = "#c65819", bg = "#260303";
    const labels = ["CELEBRUM","CELEBELLUM","CALLOSUM","OBLONGATE"];
    place(479,349);
    halo("#762008",6);
    path([-62,-36,62,-36,0,73],key,4,bg);
    label("MAGI",-41,-29,83,20,c);
    label("01",-19,-4,38,21,c);
    label("ORIGINAL",-22,22,44,9,c);
    for (let side = 0; side < 3; side++) {
        place(0,0,-120*side);
        path([66,-36,268,-36,206,73,4,73],key,3.6,bg);
        path([99,-36,37,73],key,3.6);
        for (let row = 0; row < 4; row++) {
            const x = 98-15.5*row, y = -36 + row*27.25;
            if (row) path([x,y,x+169,y],key,3.4);
            const w = [108,131,110,126][row];
            label(labels[row],x+(169-w)*.28,y+5,w,18,c);
        }
        place(50,18,120);
        label(["BALTHASAR·2","MELCHIOR·1","CASPER·3"][side],-53,-9,106,18,c);
        ctx.restore();
        ctx.restore();
    }
    ctx.restore();
    // Both mechanical counters share the same time base.
    const elapsed = floor(t*1000);
    const digits = n => pad(floor(n / 1000),3) + "," + pad(n%1000,3);
    halo("#9a2303",9);
    for (const y of [24,593]) {
        for (const x of [246,710]) box(x,y,18,96,null,0,8,c);
        box(-145,y,375,96,key,4,10,bg);
        box(743,y,345,96,key,4,10,bg);
        path([-50,y+64,221,y+64],c,2.4);
        path([753,y+35,1030,y+35],c,2.4);
        label("on MAGI-01 ORIGINAL",13,y+71,208,19,c);
        const top = y === 24;
        label(top ? "TIME REMAINING TO COLLAPSE" : "TIME SINCE SCREEN RAISED",755,y+8,308,20,c);
        label(digits(top ? 223231-elapsed : elapsed),758,y+43,238,42,c);
    }
    label("JAMMING TYPE-B DEFENSE SCREEN",-94,34,318,46,c);
    label("PROTECT NO. 666",-78,603,300,45,c);
    halo(null);
}

// 02:45–02:49 • energy observation, genetic comparison, identification.
function energy(t) {
    const c = "#f6a416";
    rect(0,0,W,H,"#040306");
    place(0,2);
    ctx.rotate(-.004);
    const gain = .1 + .9 * ramp(.05,2.5,t);
    const step = floor(t * 18);
    const field = vertical(118,633,[[0,"#903f1a"],[.25,"#a6dc3b"],[.5,"#35ad1b"],
        [.69,"#239733"],[1,"#34aaa8"]]);
    ctx.save();
    ctx.transform(1,0,-.615,1,.615*632,0);
    for (let i = -13; i < 10; i++) {
        const x = 382 + 65.5*i, column = wrap(i,10);
        if (column === 0 || column === 1) continue;
        const noise = randomAt(i + 71*step), v = .65 + .33 * noise;
        const h = floor((gain * v) * 102) * 5;
        rect(x,632-h,66.2,h,field);
    }
    ctx.beginPath();
    for (let i = -16; i <= 10; i++) {
        for (let j = 1; j <= 16; j++) {
            const x = 381+131*i, y = 632-30.65*j;
            segment(x-4,y,x+5,y);
        }
    }
    paint("rgba(255,201,107,.84)",1.6);
    halo("#eb7306",5);
    for (let i = -2; i <= 0; i++) {
        ctx.beginPath();
        for (let j = 0; j < floor(15 * gain + .8*cos(t*6+i)); j++)
            ctx.roundRect(399+655*i,602-30.65*j,102,26,5);
        paint(null,0,"#ffae09");
    }
    halo(null);
    for (let i = -40; i < 33; i++) {
        const x = 380+i*131/6;
        const len = i % 6 === 0 ? 23 : i % 3 === 0 ? 18 : 9;
        const w = i % 6 === 0 ? 7 : i % 3 === 0 ? 3 : 1.5;
        rect(x,627-len,w,len,"#ffd392");
        if (wrap(i,30)>5 || i % 6 === 0) rect(x,104,w,len,"#d59412");
    }
    ctx.restore();
    halo("#994203",6);
    path([0,636,965,636],c,2.5);
    ctx.beginPath();
    for (let i = -36; i < 54; i++) {
        const h = i % 12 === 0 ? 10 : i % 3 === 0 ? 6 : 2;
        segment(381+i*10.92,652-h,381+i*10.92,652+h);
    }
    paint("#43e79c",3);
    legend("ENERGY OBSERVATIONAL DATA",-157,28,416,64,c,"#080309",12);
    legend("BLOOD TYPE : ANALYZING",854,28,315,64,c,"#080309",12);
    legend("RADIOACTIVITY : NEGATIVE",945,139,235,47,c);
    legend("RADIANT HEAT : NEGATIVE",945,195,235,47,c);
    legend("HIGH EXTRA ENERGY FIELD APPROACHING",-201,666,472,60,c);
    box(292,666,513,60,c,2.5,8,"#0c0307");
    label("GENERATING POINT:",299,694,145,27,c);
    label("TERMINAL DOGMA : POINT 00",451,675,347,46,c);
    legend("OBSERVED BY MAGI",886,666,247,60,c);
    ctx.restore();
}

function genetic(t) {
    const tick = floor(t*16);
    rect(0,0,W,H,"#020a0d");
    place(0,2);
    ctx.rotate(-.009);
    const spectrum = vertical(0,H,[[0,"#308978"],[.19,"#082c69"],[.29,"#231340"],
        [.35,"#762446"],[.45,"#971815"],[.51,"#967825"],[.61,"#4b9212"],
        [.72,"#165434"],[.83,"#2b7184"],[.94,"#082251"],[1,"#0c0b20"]]);
    const offset = tick*3.5;
    ctx.save();
    ctx.globalAlpha = .68;
    for (let column = -1; column < 14; column++) {
        const x = 86*column-57 + offset%86;
        for (let row = 0; row < 4; row++) {
            const n = (column-floor(offset/86))*473+row*131;
            const y = [2,256,425,562][row] + 42 * randomAt(n);
            const count = [13,10,6,8][row];
            ctx.beginPath();
            for (let i = 0; i < count; i++) {
                const h = 6+6*randomAt(n+i+3);
                ctx.rect(x+54,y+i*14,20,h);
            }
            paint(null,0,spectrum);
            ctx.beginPath();
            ctx.rect(x+19,y,55,14*count);
            for (let i = 0; i < count; i += 2) {
                segment(x+9,y+i*14,x+57,y+i*14);
                segment(x+32,y+i*14,x+32,y+i*14+22);
                if (randomAt(i+n) > .33) ctx.rect(x+42,y+i*14+5,4,5);
            }
            paint(spectrum,1.2);
        }
    }
    ctx.restore();
    halo("#e53401",7);
    ctx.beginPath();
    segment(61,359,965,359);
    for (let j = 0; j < 12; j++) {
        const x = 62+81*j;
        segment(x,0,x,j%2 ? 8 : 19);
        segment(x,720,x,j%2 ? 712 : 701);
        segment(x,359,x,359 + (j%2 ? 18 : -18));
    }
    paint(orange,3);
    box(867,27,290,92,amber,4,10,"#380707");
    label("GENETIC PATTERN",875,35,260,40,amber);
    path([874,79,1150,79],amber);
    label("COMPARED WITH KNOWN DATA",876,85,246,27,amber);
    legend("BLOOD TYPE",866,600,152,50,amber);
    label("001001011011101001",869,654,201,23,amber);
    ctx.restore();
}

function patternBlue(t) {
    if (t < compareAt) return energy(t);
    if (t < resultAt) return genetic(t-compareAt);
    const c = "#ffa200", green = "#46edac";
    place(0,303,-17.5);
    halo("#1da35e",10);
    rect(-260,-9,1500,18,green);
    rect(-260,392,1500,18,green);
    halo("#ac3604",12);
    for (let i = 0; i < 4; i++) {
        const bits = "0101101010000011010010101100000111011000100110101101";
        label((bits+bits).slice(i+3,i+72),-134,-303+47*i,1375,39,c);
    }
    label("PATTERN ANALYSIS : BACKGROUND",-230,-123,1387,98,c);
    if (t >= blueAt && (t < 4.17 || t > blueAgain)) {
        label("BLOOD TYPE :", -206,200,541,151,c);
        label("BLUE",339,30,703,338,c);
    }
    box(294,424,838,216,c,10,19,"#040102");
    label("IDENTIFIED",311,445,791,169,c);
    label("MAGI - 1·2·3",-102,438,371,53,c);
    label("PATTERN",42,510,235,46,c);
    ctx.restore();
}

// Simulate a film transfer. Keep the gate weave below one pixel,
// hold each grain pattern for one exposure and leave black areas quiet.
const emulsion = new RuntimeShader(`
    uniform float exposure;
    uniform float amount;
    float grain(float2 p) {
        float3 a = fract(float3(p.xyx) * float3(.1031,.1030,.0973));
        a += dot(a, a.yzx + 33.33);
        return fract((a.x + a.y) * a.z);
    }
    half4 main(float2 p) {
        float2 q = (p - float2(480,360)) / float2(480,360);
        float2 offset = float2(137,53) * mod(exposure, 97.);
        float g = grain(floor(p * .82) + offset) - .5;
        float dust = grain(floor(p * .34) + offset.yx) - .5;
        float density = .016 * sin(2.0944 * p.y) + .046*g + .015*dust;
        float shade = .012 + .022 * dot(q,q) + density;
        return half4(half3(max(-shade,0.) * .7), half(abs(shade))) * amount;
    }
`);
if (typeof postprocess !== "undefined") {
    postprocess.addEffect("bloom", { threshold: 0.19, intensity: 0.36, blurPasses: 2 });
    postprocess.addEffect("chromatic", { amount: 0.00067, angle: 0 });
}


// Sound design -------------------------------------------------------------
// A short mono sample bank, in file order. All cues below are in display
// seconds. The worklet reads by position, so a seek can land inside a sound.
const bankRate = 24000;
const bankSeconds = {
    room: 5, key: .30, tick: .15, advance: .20, switch: .70, seek: .90,
    motor: 2.20, slam: .90, sense: .45, ack: .60, zap: .55, burst: 1.40,
    chatter: 1.30, pip: .23, reject: .74, sweep: 2.70, read: 1.20,
    field: 2.40, lock: .65
};

function soundCues() {
    let start = 0;
    const clips = {};
    for (const [name, seconds] of Object.entries(bankSeconds)) {
        const length = Math.round(seconds * bankRate);
        clips[name] = { start, length };
        start += length;
    }

    const tracks = screens.map(() => []);
    // Negative pan is left. Transposition and stereo position distinguish
    // the two sides of a circuit, even when they fire on the same frame.
    function cue(track, at, name, gain, pitch = 1, pan = 0) {
        const { start, length } = clips[name];
        const begin = Math.round(at * bankRate);
        // Leave the last sample for the interpolation read at k+1.
        const end = min(dwell * bankRate, begin + (length-1) / pitch);
        tracks[track-1].push({ begin, end, start, pitch,
            left: gain * Math.sqrt(1 - pan), right: gain * Math.sqrt(1 + pan) });
    }

    // MAGI: one click per change of the voting bit mask.
    cue(1, .015, "switch", .50, 1.19);
    cue(1, .04, "ack", .13, .82);
    for (let i = 1; i < votes.length; i++) {
        const change = votes[i] ^ votes[i-1];
        if (!change) continue;
        const at = i * ballotCut / votes.length;
        const pan = change & 4 ? -.44 : change & 1 ? .44 : 0;
        cue(1, at, "key", .29, .84 + randomAt(i) * .36, pan);
        if (votes[i] & change) cue(1, at, "pip", .090, 1.3 - pan*.52, pan);
    }
    cue(1, ballotCut, "seek", .47, 1.31, -.18);
    cue(1, ballotCut+.22, "advance", .33, .8, .36);
    cue(1, ballotCut+.44, "tick", .33, .83, .36);
    cue(1, ballotCut+.84, "key", .32, .69);
    cue(1, ballotCut+1.27, "slam", .55, 1.30, .27);
    cue(1, ballotCut+denial, "reject", .21, .95);
    cue(1, ballotCut+denial, "switch", .37, 1.12);

    // Two beating sweeps approach lock, then disappear into a single tone.
    cue(2, .01, "zap", .12, .74);
    cue(2, .19, "read", .105, .73, -.28);
    cue(2, 1.05, "sweep", .116, 1.05, -.5);
    cue(2, 1.15, "sweep", .104, 1.073, .5);
    cue(2, 2.1, "tick", .26, 1.13);
    cue(2, traceLock, "lock", .23);
    cue(2, traceLock+.18, "sense", .09, 1.22);

    // The paper feed keeps running as the trace changes color.
    for (let i = 0; i < 80; i++) {
        if (i % 4 === 0 || randomAt(i+87) > .62)
            cue(3, i / 16, "tick", .056 + .11*randomAt(i), 1.4+randomAt(i), -.24);
    }
    for (const at of [.23, 1.14, 2.05, 2.77, 3.35, 3.93, 4.51])
        cue(3, at, "sense", .146, at < neuralAlert ? 1.03 : 1.39, .08);
    cue(3, neuralAlert, "switch", .39, 1.65);
    cue(3, neuralAlert, "zap", .14, 1.54);

    // D24 chatters in place until the central interlock releases.
    function relay(at, i, pan) {
        const frame = Math.ceil(at * 24) / 24;
        cue(4, frame, i % 2 ? "advance" : "tick", .42, .87+.08*i, pan);
        cue(4, frame+.006, "pip", .062, 1.08+.08*i, pan);
    }
    for (let i = -1; i <= 5; i++) relay(.33 + i * .10, i, -.55);
    for (let i = -1; i <= 0; i++) relay(1.33 + i * .12, i, 0);
    cue(4, 1.33, "burst", .117, .92);
    for (let i = 0; i < 3; i++) cue(4, 1.36 + i*TAU/14, "key", .24, .58);
    cue(4, Math.ceil(gateOpen*24)/24, "slam", .71, .87);
    for (let i = 3; i <= 5; i++) relay(gateOpen + (i-3)*.12, i, 0);
    for (let i = -1; i <= 4; i++) relay(3.36 + i*.13, i, .55);
    cue(4, 4.13, "ack", .12, .86, .45);

    // The torus brightens as its motor runs up.
    cue(5, .12, "switch", .38, 1.12);
    cue(5, .42, "field", .25, .53);
    cue(5, .42, "motor", .17, 1.21, -.23);
    cue(5, 1.56, "lock", .14, .67);
    cue(5, 3.58, "burst", .089, 1.04);
    cue(5, 4.74, "key", .33, .64);

    // The actual number of cells that switch on a 12 Hz update determines
    // the size of the discharge and its position across the reactor.
    let before = 0;
    for (let i = 1; i < dwell*12; i++) {
        const front = fuelFront(i/12);
        let count = 0, sum = 0;
        for (const rod of rods) {
            if ((rod.threshold <= front) !== (rod.threshold <= before)) {
                count++;
                sum += rod.corners[0] - 498;
            }
        }
        if (count) {
            const pan = sum / (count * 390);
            cue(6, i/12, "advance", min(.48,.12+.035*count), .68+randomAt(i)*.6, pan);
            cue(6, i/12, "pip", min(.096,.024+.005*count), .71+front/982, pan);
        }
        before = front;
    }
    cue(6, 4.12, "reject", .16, 1.32);
    cue(6, 4.58, "zap", .2, 1.62);

    // The blue network surges once a second, then COLLAPSING lights up.
    for (let i = 0; i < dwell; i++) {
        const pan = (i % 2 ? -.38 : .38);
        cue(7, i, "zap", .25, .7 + randomAt(i+3)*.32, pan);
        cue(7, i+.02, "seek", .33, 1.73, -pan);
        cue(7, i+.50, "reject", .125, 1.54);
    }
    cue(8, .005, "slam", .57, .84);
    for (let i = 0; i < dwell; i++) {
        cue(8, i, "chatter", .089, 1.19, (i%2 ? -.42 : .42));
        cue(8, i, "key", .27, .69);
        for (let j = 1; j < 8; j++)
            cue(8, i+j/8, "tick", j % 2 ? .10 : .17, 1.32, .56*sin(j*PI/4));
    }

    // Histogram, comparison and the two exposures of BLUE.
    cue(9, .06, "motor", .23, .78);
    for (let i = 0; i < 47; i += 3)
        cue(9, i / 18, "pip", .068, .39 + i*.023, (i/47-.5)*.85);
    cue(9, compareAt, "seek", .51, .97);
    cue(9, compareAt, "read", .132, 1.19);
    cue(9, resultAt, "slam", .61, .85);
    cue(9, blueAt, "ack", .19, .76);
    cue(9, blueAgain, "lock", .19, .94);
    return tracks;
}

// Mix only the cues that intersect this render quantum. Positions are in
// source samples. A new monitor or a seek replaces the playhead, never
// replays the events skipped by a drag or a suspended browser context.
const terminalProcessor = `
class Terminal extends AudioWorkletProcessor {
    constructor({processorOptions: {samples, tracks, rate, length}}) {
        super();
        this.pcm = new Int16Array(samples);
        this.tracks = tracks;
        this.pos = 0;
        this.rate = 0;
        this.gain = this.target = 0;
        this.lastL = this.lastR = 0;
        this.length = length;
        this.port.onmessage = ({data: [index, t, speed, level]}) => {
            const at = t * rate;
            const transportChanged = (speed === 0) !== (this.rate === 0);
            if (index !== this.index || transportChanged || Math.abs(at-this.pos) > rate*.036) {
                this.index = index;
                this.pos = at;
                this.splice = true;
                this.gain = 0;
            }
            this.rate = speed * rate / sampleRate;
            this.target = level / 32768;
        };
    }

    process(inputs, outputs) {
        const [l, r] = outputs[0];
        const {pcm, pos, rate, length} = this;
        const n = rate && pos < length ? Math.min(l.length, Math.ceil((length-pos)/rate)) : 0;
        this.pos += n*rate;
        if (!this.splice && (!n || (!this.target && this.gain < 1e-9))) {
            this.lastL = this.lastR = 0;
            return true;
        }
        for (let i = 0; i < n; i++) {
            const x = pos + i*rate;
            const k = Math.floor(x);
            l[i] = r[i] = .082 * (pcm[k] + (x-k)*(pcm[k+1]-pcm[k]));
        }
        const track = this.tracks[this.index];
        for (let j = 0; n && j < track.length; j++) {
            const c = track[j];
            if (c.end <= pos || c.begin >= pos+n*rate) continue;
            const first = Math.max(0, Math.ceil((c.begin-pos)/rate));
            const last = Math.min(n, Math.ceil((c.end-pos)/rate));
            for (let i = first; i < last; i++) {
                const x = c.start + (pos + i*rate - c.begin)*c.pitch;
                const k = Math.floor(x);
                const v = pcm[k] + (x-k)*(pcm[k+1]-pcm[k]);
                l[i] += v*c.left;
                r[i] += v*c.right;
            }
        }
        for (let i = 0; i < n; i++) {
            this.gain += .012*(this.target-this.gain);
            const gain = this.gain*Math.min(1, (length-pos-i*rate)/192);
            l[i] *= gain;
            r[i] *= gain;
        }
        // On a cut or pause, ramp out the previous sample over 2 ms.
        // The normal gain envelope brings up the new sound.
        if (this.splice) {
            const count = Math.min(l.length, Math.round(.002*sampleRate));
            for (let i = 0; i < count; i++) {
                l[i] += this.lastL * (1-i/count);
                r[i] += this.lastR * (1-i/count);
            }
            this.splice = false;
        }
        this.lastL = l[l.length-1];
        this.lastR = r[r.length-1];
        return true;
    }
}
registerProcessor("terminal", Terminal);
`;

function soundBank(wav) {
    // This bank is mono 16-bit PCM with a 44-byte WAV header. Keep its
    // original sample rate. MGFX serializes worklet options as JSON.
    const samples = new Int16Array(wav, 44);
    const expected = Object.values(bankSeconds).reduce((n,s) => n + Math.round(s*bankRate), 0);
    if (samples.length !== expected) throw Error("Unexpected sound bank length");
    return { samples: Array.from(samples), tracks: soundCues(),
             rate: bankRate, length: bankRate*dwell };
}

let terminal, muted = false;
async function openAudio() {
    if (typeof AudioContext === "undefined" || typeof AudioWorkletNode === "undefined") return;
    const ac = new AudioContext();
    try {
        await ac.resume();
    } catch {
        return; // Offline MGFX renders have no output device.
    }
    const url = URL.createObjectURL(new Blob([terminalProcessor], {type: "application/javascript"}));
    try {
        await ac.audioWorklet.addModule(url);
    } finally {
        URL.revokeObjectURL(url);
    }
    const wav = await (await fetch("../sounds/evangelion.wav")).arrayBuffer();
    terminal = new AudioWorkletNode(ac, "terminal", {
        numberOfInputs: 0, outputChannelCount: [2],
        processorOptions: soundBank(wav)
    });
    terminal.connect(ac.destination);
}

function syncSound() {
    if (!terminal) return;
    const rate = paused || drag ? 0 : speed.value;
    terminal.port.postMessage([current(), time % dwell, rate, muted ? 0 : volume.value]);
}


const screens = [magi, syncScope, neurograph, borderLine, torus, fuelBundle, barrier, typeB, patternBlue];
const dwell = 5;
let time = 0, previous, paused = false, selected = 0, drag = null;
let lastAnalog;
const current = () => selected ? selected - 1 : floor(time / dwell) % screens.length;
function select(n) {
    monitor.value = selected = n;
    time = 0;
}
function step(direction) {
    select(1 + wrap(current() + direction, screens.length));
}
canvas.addEventListener("keydown", e => {
    const key = e.key.toLowerCase();
    if (/^[0-9]$/.test(key)) select(Number(key));
    else if (key === "arrowleft") step(-1);
    else if (key === "arrowright") step(1);
    else if (key === " " || key === "space") paused = !paused;
    else if (key === "r") time = 0;
    else if (key === "m") muted = !muted;
    else if (key === "tab") mgfx.params.visible = !mgfx.params.visible;
});
canvas.addEventListener("mousedown", e => {
    drag = { x: e.clientX, at: time, moved: false };
});
canvas.addEventListener("mousemove", e => {
    if (!drag) return;
    const delta = e.clientX - drag.x;
    if (abs(delta) > 3) drag.moved = true;
    if (drag.moved) time = wrap(drag.at + dwell * delta / canvas.width, selected ? dwell : screens.length * dwell);
});
canvas.addEventListener("mouseup", () => {
    if (drag && !drag.moved) step(1);
    drag = null;
});
canvas.addEventListener("blur", () => { drag = null; });

function draw(ms) {
    const dt = previous === undefined ? 0 : (ms - previous) * 0.001;
    previous = ms;
    if (selected !== Math.round(monitor.value)) select(Math.round(monitor.value));
    if (!paused && !drag) time = wrap(time + speed.value * dt, dwell * (selected ? 1 : screens.length));

    syncSound();
    const { width, height } = canvas;
    const scale = min(width / W, height / H);
    rect(0, 0, width, height, "#000000");
    place((width - W * scale) / 2, (height - H * scale) / 2);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    rect(0, 0, W, H, black);
    const exposure = floor(time * 24 + 0.00001);
    ctx.save();
    ctx.translate(analog.value * (randomAt(exposure) - 0.5) * 0.65,
                  analog.value * (randomAt(exposure + 759) - 0.5) * 0.45);
    screens[current()](time % dwell);
    ctx.restore();
    if (analog.value) {
        emulsion.setUniform("exposure", exposure).setUniform("amount", analog.value);
        ctx.fillRectWithShader(emulsion, 0, 0, W, H);
    }
    if (typeof postprocess !== "undefined" && analog.value !== lastAnalog) {
        lastAnalog = analog.value;
        postprocess.enabled = analog.value > 0;
        postprocess.setEffectParam("bloom", "intensity", 0.36 * analog.value);
        postprocess.setEffectParam("chromatic", "amount", 0.00067 * analog.value);
    }
    ctx.restore();
    requestAnimationFrame(draw);
}
openAudio().catch(e => console.warn("Terminal audio: " + e.message));
requestAnimationFrame(draw);
