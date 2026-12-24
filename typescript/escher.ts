// The Long Way Up - an Escher-inspired staircase for MGFX Canvas2D
// Space pauses, R reverses time, drag horizontally to scrub one revolution.
// All geometry is in print coordinates. No fonts, bitmaps or imports.
{
    const pi = Math.PI, turn = 2 * pi;
    const black = "#191d1b", ivory = "#f8eed5", stone = "#e3d6b7";
    const shade = "#a79f88", red = "#bd3823";
    const speed = mgfx.param("speed", { default: 1, min: 0, max: 3 });
    const cycle = 24;
    let seed = 1;
    function random() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    }

    function trace(p: number[]) {
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    }
    function stroke(c = black, w = 1) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.stroke();
    }
    function fill(c: string, w = 0) {
        ctx.fillStyle = c;
        ctx.fill();
        if (w) stroke(black, w);
    }
    function poly(c: string, ...p: number[]) {
        trace(p);
        ctx.closePath();
        fill(c, 1.2);
    }
    function line(c: string, w: number, ...p: number[]) {
        trace(p);
        stroke(c, w);
    }
    function rect(c: string, x: number, y: number, w: number, h: number) {
        ctx.fillStyle = c;
        ctx.fillRect(x, y, w, h);
    }
    function oval(c: string, x: number, y: number, rx: number, ry: number) {
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, turn);
        fill(c);
    }

    // Fixed screen-space flecks, like uneven ink transfer on uncoated stock.
    // SkSL returns premultiplied color, so the white flecks carry their alpha.
    const paper = new RuntimeShader(`
    float grain(float2 p) {
        float3 v = fract(p.xyx * float3(.1031, .1030, .0973));
        v += dot(v, v.yzx + 33.33);
        return fract((v.x + v.y) * v.z);
    }
    half4 main(float2 p) {
        float v = grain(floor(p)) + .34 * grain(floor(p / float2(3., 2.))) - .67;
        half a = half(abs(v) * .135);
        return half4(half3(v > 0. ? a : 0.), a);
    }
`);

    // Cut a ragged silhouette and a few thin highlights for each cypress.
    function cypress(x: number, y: number, w: number, h: number, color: string) {
        ctx.save();
        ctx.translate(x, y);
        const branch = (t: number) => w * (.14 + .86 * Math.sin(pi * t * .68));
        ctx.beginPath();
        for (const sign of [-1, 1]) {
            for (let i = 0; i <= 170; ++i) {
                const t = sign < 0 ? i / 170 : 1 - i / 170;
                const px = sign * branch(t) * (.68 + .32 * random()) * Math.min(1, t * 8);
                ctx.lineTo(px + Math.sin(17 * t) * 2, t * h);
            }
        }
        fill(color);
        ctx.beginPath();
        for (let i = 0; i < 270; ++i) {
            const t = .08 + .92 * random(), r = branch(t), u = random() - .74;
            ctx.moveTo(u * r, t * h);
            ctx.lineTo(u * r - 2 - random() * 3, t * h - 3 - random() * 12);
        }
        stroke("#f7ecc93c", .75);
        ctx.restore();
    }

    // A small flock crosses the disc, with each bird on its own wing beat.
    function sky(t: number, span: number, edge: number) {
        rect("#f1e7ce", -span, -edge, 1200 + 2 * span, 900 + 2 * edge);
        oval(red, 803, 145, 96, 96);
        for (let i = 0; i < 53; ++i) {
            const x = random() * 1600 - 200, y = 33 + random() * 260;
            const w = 45 + random() * 210;
            line("#51443230", .6, x - w, y, x + w, y);
            if (i % 4 === 0) line("#f6ecd4", 2, x - w, y + 3, x + w * .4, y + 3);
        }
        for (let i = 0; i < 10; ++i) {
            const x = 600 + Math.max(850, span + 640) * (1 - 2 * ((t + .345 + i * .019) % 1));
            const y = 104 + Math.sin(i * 28.3) * 37 + 31 * Math.sin(turn * t * 2 + i * .4);
            const s = .48 + .27 * (1 + Math.cos(i * 13.8));
            const wing = -7 + 7 * Math.cos(turn * t * 48 + i * 2.7);
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(s, s);
            ctx.beginPath();
            ctx.moveTo(-7, 1);
            ctx.quadraticCurveTo(-3, -1, -14, wing - 2);
            ctx.quadraticCurveTo(-6, wing - 2, 0, -1);
            ctx.quadraticCurveTo(6, wing - 5, 16, wing - 3);
            ctx.quadraticCurveTo(5, wing, 2, 1);
            ctx.lineTo(7, 4);
            ctx.lineTo(0, 2);
            fill(black);
            ctx.restore();
        }
    }

    // Distant bell towers. Reset the random seed on every print so the ink
    // marks stay on the paper while the procession moves.
    function skyline(span: number) {
        for (let layer = 0; layer < 3; layer++) {
            const color = ["#d9cfb6", "#c0b9a2", "#999782"][layer];
            for (let x = -Math.max(800, span + 120); x < 1200 + Math.max(800, span + 120);) {
                const w = 18 + random() * 55;
                const y = 305 + layer * 142 + random() * 185;
                const high = random() < .26;
                const roof = w * (high ? 1.8 : .42);
                if (x < 165 || x > 994) {
                    rect(color, x, y, w, 2000);
                    trace([x - 3, y + 1, x + w * .53, y - roof, x + w + 3, y + 1]);
                    fill(color);
                    rect("#262a2420", x + w * .57, y, w * .43, 1800);
                    rect(color, x - 3, y - 1, w + 6, 5);
                    if (high) {
                        line(color, 1, x + w * .53, y - roof - 15, x + w * .53, y);
                        rect("#27242030", x, y + 34, w, 3);
                    }
                    for (let j = 0; j < 5; j++) for (let k = 1; k < 4; k++)
                        rect("#332c2438", x + w * k / 4 - 2, y + 12 + j * 34, 3, high ? 13 : 7);
                }
                x += w * .88;
            }
        }
    }

    // A wall is drawn flat, then sheared into projection. The joint lines,
    // arches and column capitals therefore share the same vanishing direction.
    function arch(x: number, y: number, r: number, bottom: number, color: string) {
        ctx.beginPath();
        ctx.moveTo(x - r, bottom);
        ctx.arc(x, y, r, pi, turn);
        ctx.lineTo(x + r, bottom);
        ctx.closePath();
        fill(color, 1.3);
    }
    function gallery(width: number, count: number, light: boolean, inside: boolean) {
        const bay = width / count;
        const floor = inside ? 154 : 218;
        const wall = light ? stone : shade;
        rect(wall, 0, 0, width, floor);
        rect(black, 0, 0, width, 10);
        rect(light ? shade : "#696b5d", 0, 10, width, 5);
        for (let y = 21; y < floor; y += 15) {
            line("#24281e80", .7, 0, y, width, y);
            for (let x = 10 + random() * 32; x < width; x += 46)
                line("#24281e80", .65, x, y, x, y - 14);
        }
        ctx.beginPath();
        for (let x = 0; x < width; x += light ? 4 : 2.4) {
            ctx.moveTo(x, 10);
            ctx.lineTo(x, light ? 19 + random() * 22 : floor);
        }
        stroke("#26251ed0", .85);
        for (let i = 0; i < count; i++) {
            const x = (i + .5) * bay, r = bay * .355, y = 39 + r;
            arch(x, y, r + 9, floor, wall);
            for (let n = 0; n <= 13; n++) {
                const a = pi + pi * n / 13;
                line(black, 1, x + r * Math.cos(a), y + r * Math.sin(a),
                    x + (r + 9) * Math.cos(a), y + (r + 9) * Math.sin(a));
            }
            arch(x, y, r, floor, black);
            // Recessed inner arch with a slit of distant light.
            const side = light ? 1 : -1;
            const cx = x - side * 6;
            arch(cx, y + 10, r - 7, floor, light ? "#4b5047" : "#333832");
            arch(cx, y + 13, r - 11, floor, black);
            const slit = r * .31;
            arch(cx, y + 35, slit, floor - 7, inside ? "#878573" : "#eee3c5");
            rect("#9e9885", cx - slit, y + 62, 2 * slit, floor - y - 69);
            if (!inside) {
                rect(black, cx - 1.6, y + 34, 3.2, 110);
                line(black, 2, cx - slit, y + 52, cx + slit, y + 52);
            }
            for (const dir of [-1, 1]) {
                const u = x + dir * r;
                rect(black, u - 6, y - 2, 12, 6);
                rect(stone, u - 5, y - 2, 10, 2);
                rect(light ? "#fff3d4" : "#aaa48e", u + (dir < 0 ? -5 : 1), y + 5, 3, floor - y - 8);
                rect(black, u - 6, floor - 11, 12, 11);
            }
            if (!inside) {
                rect(black, x - r, floor - 39, r * 2, 4);
                for (let j = -4; j <= 4; j++) {
                    const px = x + r * j / 5;
                    rect(black, px - 1.5, floor - 35, 3, 35);
                    oval(black, px, floor - 17, 3.2, 9);
                }
            }
        }
        rect(black, 0, floor - 6, width, 6);
        rect(ivory, 0, floor - 5, width, 2.4);
    }
    let bottom = 0;
    function facade(x: number, y: number, w: number, slope: number, bays: number,
        light: boolean, inside: boolean) {
        ctx.save();
        ctx.transform(1, slope, 0, 1, x, y);
        rect(light ? stone : shade, 0, -12, w, 2300);
        // Stagger the stone courses below the stair stringer.
        for (let j = 0; j < 3; j++) {
            line(black, .85, 0, 11 + j * 11, w, 11 + j * 11);
            for (let i = j % 2 * 20; i < w; i += 40) line(black, .7, i, 11 + j * 11, i, j * 11);
        }
        ctx.translate(0, 33);
        const floors = inside ? 2 : Math.max(1, Math.ceil((bottom - y - Math.min(0, slope * w)) / 218));
        for (let j = 0; j < floors; j++) {
            gallery(w, bays, light, inside);
            ctx.translate(0, inside ? 154 : 218);
        }
        ctx.restore();
    }

    // A step projects to (+/-run, +/-pitch*run - rise). Choosing rise to cancel
    // the excess travel towards the viewer makes the last step meet the first.
    const run = 20, pitch = .6, half = 40;
    const long = 22, short = 7;
    const rise = run * pitch * (long - short) / (long + short);
    const drop = long * (run * pitch - rise) + 2 * half * pitch;
    const ax = 450, ay = 160, bx = ax + long * run + 2 * half, by = ay + drop;
    const cx = ax, cy = by + drop, dx = ax - short * run - 2 * half, dy = by;
    const flights = [
        { x: ax, y: ay, sx: 1, sy: 1, n: long },
        { x: bx, y: by, sx: -1, sy: 1, n: long },
        { x: cx, y: cy, sx: -1, sy: -1, n: short },
        { x: dx, y: dy, sx: 1, sy: -1, n: short },
    ];
    const lap = 2 * (long + short) * run + 8 * half;
    function landing(x: number, y: number) {
        poly(ivory, x - 80, y, x, y - 48, x + 80, y, x, y + 48);
        line(black, .8, x - 65, y, x, y - 39, x + 65, y, x, y + 39, x - 65, y);
        line(black, .85, x - 40, y - 24, x + 40, y + 24);
        line(black, .85, x - 40, y + 24, x + 40, y - 24);
        poly(black, x - 10, y, x, y - 6, x + 10, y, x, y + 6);
    }
    function stair(f: typeof flights[number]) {
        const { x, y, sx, sy, n } = f;
        const h = -sx * sy * half * pitch;
        for (let j = 0; j < n; j++) {
            const i = sy === 1 ? j : n - 1 - j;
            const u = x + sx * (half + i * run), v = y + sy * pitch * (half + i * run) - i * rise;
            const a = u + sx * run, b = v + sy * run * pitch;
            const near = h > 0 ? half : -half;
            // The small side of every slab casts a dark tooth onto the wall.
            poly(sx * sy < 0 ? shade : "#696b60", u + near, v + 24, a + near, b + 24,
                a + near, b + 35, u + near, v + 35);
            if (sy < 0) {
                poly("#686a5e", a - half, b - h - rise, a + half, b + h - rise, a + half, b + h, a - half, b - h);
            }
            poly(ivory, u - half, v - h, u + half, v + h, a + half, b + h, a - half, b - h);
            line(black, .65, u - half + sx * 3, v - h + sy * 1.8, u + half + sx * 3, v + h + sy * 1.8);
            for (const d of [-1, 1]) {
                const p = u + d * 32, q = v + d * h * .8;
                line(black, .8, p, q, p + sx * run, q + sy * run * pitch);
            }
        }
    }

    // Sample the closed path by projected run. The torso rides a smooth
    // incline while each planted foot rests on an actual horizontal tread.
    function position(distance: number, onTread = false) {
        let d = (distance % lap + lap) % lap;
        for (const f of flights) {
            const length = f.n * run + 2 * half;
            if (d >= length) { d -= length; continue; }
            const climbed = Math.min(f.n, Math.max(0, (d - half) / run));
            const x = f.x + f.sx * d;
            const y = f.y + f.sy * pitch * d - rise * (onTread ? Math.floor(climbed) : climbed);
            return { x, y, facing: f.sx };
        }
        return { x: ax, y: ay, facing: 1 };
    }

    function walker(distance: number, special: boolean) {
        const { x, y, facing } = position(distance);
        const beat = distance / run;
        const stride = Math.floor(beat);
        const phase = beat - stride;
        const gait = beat * pi;
        ctx.save();
        ctx.translate(x, y);
        oval("#1b1b1a50", 9, 3, 18, 4);
        ctx.scale(facing, 1);
        // Transfer weight every riser. Swing the trailing foot past the
        // planted one along a smooth arc, including at the four turns.
        for (let leg = 0; leg < 2; leg++) {
            const anchor = (stride + .5) * run;
            const a = position(anchor - leg * run, true);
            const b = position(anchor + leg * run, true);
            const blend = phase * phase * (3 - 2 * phase);
            const ankle = facing * (a.x + (b.x - a.x) * blend - x);
            const lift = leg * Math.sin(phase * pi);
            const foot = a.y + (b.y - a.y) * blend - y - 7 * lift;
            line(black, 3.8, 0, -18, ankle * .6 + 4 * lift, (foot - 18) * .5 - 2 * lift, ankle, foot - 1, ankle + 3, foot);
        }
        ctx.translate(0, 1.3 * Math.cos(2 * gait));
        const cloth = special ? red : black;
        ctx.beginPath();
        ctx.moveTo(-2, -45);
        ctx.quadraticCurveTo(-10, -40, -10, -27);
        ctx.lineTo(-14 - 2 * Math.sin(gait), -13);
        ctx.quadraticCurveTo(-4, -9, 10, -13);
        ctx.lineTo(5, -41);
        ctx.closePath();
        fill(cloth, 1.3);
        line("#f6e8c586", 1, -5, -37, -6, -27, -10, -15);
        line(special ? "#76251b" : "#767562", 1.3, 1, -35, 7, -24, 8, -17);
        oval(black, 2, -48, 5.7, 7);
        oval(stone, 5, -48, 3.5, 5);
        ctx.beginPath();
        ctx.moveTo(-6, -41);
        ctx.quadraticCurveTo(-5, -60, 7, -54);
        ctx.lineTo(9, -51);
        ctx.quadraticCurveTo(1, -50, 5, -43);
        ctx.lineTo(9, -40);
        ctx.closePath();
        fill(cloth, 1.1);
        line(ivory, .85, -4, -45, -2, -51, 2, -53);
        ctx.restore();
    }

    function cloister(t: number) {
        // Paint the courtyard first, then hide its lower storeys behind
        // the two street-facing walls. Each wall joins two landing tips.
        const shortRun = short * run, longRun = long * run;
        const inset = 2 * half * pitch;
        const left = shortRun + 4 * half, right = longRun + 4 * half;
        facade(dx + 2 * half, dy, shortRun, -(drop - inset) / shortRun, 2, false, true);
        facade(ax, ay + inset, longRun, (drop - inset) / longRun, 6, true, true);
        landing(ax, ay);
        stair(flights[3]);
        stair(flights[0]);
        facade(dx - 2 * half, dy, left, (drop + inset) / left, 3, true, false);
        facade(cx, cy + inset, right, -(drop + inset) / right, 6, false, false);
        line(black, 2, cx, cy + inset, cx, bottom);
        line(black, 2, dx - 2 * half, dy, dx - 2 * half, bottom);
        line(black, 2, bx + 2 * half, by, bx + 2 * half, bottom);
        landing(bx, by);
        landing(dx, dy);
        stair(flights[1]);
        stair(flights[2]);
        landing(cx, cy);
        for (let i = 0; i < 10; i++) walker(lap * (t + .513 + i / 10), i === 0);
    }

    let time = 0, last = 0, direction = 1, paused = false;
    let drag: { x: number, start: number } | undefined;
    window.addEventListener("keydown", e => {
        if (e.repeat) return;
        if (e.key === " ") paused = !paused;
        if (e.key.toLowerCase() === "r") direction *= -1;
    });
    canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, start: time }; });
    canvas.addEventListener("pointermove", e => {
        if (drag) time = drag.start + (e.clientX - drag.x) * cycle / canvas.width;
    });
    canvas.addEventListener("pointerup", () => { drag = undefined; });
    window.addEventListener("blur", () => { drag = undefined; });
    function draw(now: number) {
        if (!paused && !drag) time += (now - last) * .001 * direction * speed.value;
        last = now;
        const t = (time / cycle % 1 + 1) % 1;
        const { width, height } = canvas;
        if (!width || !height) { requestAnimationFrame(draw); return; }
        const scale = Math.min(width / 1140, height / 775);
        const middle = Math.max(400, height / scale * .34);
        bottom = middle + height / (2 * scale);
        const span = Math.max(0, width / scale / 2 - 600) + 2;
        const edge = Math.max(0, height / scale / 2 - 450) + 2;
        seed = 392;
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.scale(scale, scale);
        ctx.translate(-600, -middle);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        sky(t, span, edge + Math.abs(middle - 450) + 2);
        skyline(span);
        cypress(82, 504, 24, Math.max(570, bottom - 490), "#50554b");
        cypress(1135, 463, 24, Math.max(700, bottom - 450), "#626555");
        cypress(1182, 561, 19, Math.max(650, bottom - 550), "#50554b");
        cloister(t);
        cypress(24, 584, 44, Math.max(500, bottom - 570), black);
        cypress(1121, 678, 38, Math.max(450, bottom - 660), black);
        ctx.restore();
        ctx.fillRectWithShader(paper, 0, 0, width, height);
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
}
