// In Bloom · a kinetic specimen for MGFX SkParagraph
// Space pauses, drag to scrub, 1–5 visit the plates.
{
    const tau = Math.PI * 2;
    const pine = "#073b32", ivory = "#fff2d6", gold = "#ffc353", rose = "#ff96a1";
    const poppy = "#ff5538", wine = "#581332", mint = "#a9cf91", jade = "#408974";
    const families = new Set(FontManager.enumerateFamilies());
    function face(...choices: string[]) {
        return choices.find(f => families.has(f)) ?? "sans-serif";
    }
    const didot = face("Didot", "Bodoni MT", "Times New Roman", "Liberation Serif", "DejaVu Serif");
    const book = face("Baskerville", "Georgia", "Cambria", didot);
    const script = face("Snell Roundhand", "Edwardian Script ITC", "URW Chancery L", book);
    const roman = face("Hoefler Text", "Palatino Linotype", "Palatino", book);
    const sans = face("Helvetica Neue", "Arial", "Liberation Sans", "DejaVu Sans");
    const geometric = face("Futura", "Century Gothic", sans);
    const speed = mgfx.param("speed", { default: 1, min: 0, max: 3 });

    type Run = Partial<TextStyle> & { text: string };
    function run(text: string, fontFamily: string, fontSize: number, color: string,
                 options: Partial<TextStyle> = {}): Run {
        return { text, fontFamily, fontSize, color, ...options };
    }
    function typeset(runs: Run[], width = 8192, options?: ConstructorParameters<typeof ParagraphBuilder>[0]) {
        const builder = new ParagraphBuilder(options);
        for (const span of runs) {
            builder.pushStyle(span);
            builder.addText(span.text);
            builder.pop();
        }
        const paragraph = builder.build();
        builder.dispose();
        paragraph.layout(width);
        return paragraph;
    }
    // Cache static type, then animate placement relative to the measured baseline.
    function line(...args: Parameters<typeof run>) {
        return typeset([run(...args)]);
    }
    function center(p: Paragraph, x: number, baseline: number, maxWidth = Infinity) {
        const s = Math.min(1, maxWidth / p.longestLine);
        ctx.save();
        ctx.translate(x, baseline);
        ctx.scale(s, s);
        p.paint(-p.longestLine / 2, -p.alphabeticBaseline);
        ctx.restore();
    }
    function caption(text: string, color: string) {
        return line(text.toUpperCase(), sans, 18, color, { bold: true, letterSpacing: 5, wordSpacing: 2 });
    }

    function ease(t: number) {
        const u = Math.max(0, Math.min(1, t));
        return u * u * (3 - 2 * u);
    }
    function disk(x: number, y: number, r: number, color: string) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, tau);
        ctx.fill();
    }
    function clip(x: number, y: number, w: number, h: number) {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
    }

    // A comma's bowl is the petal tip. Its tail curls back towards the seed head.
    const commas = new Map([poppy, rose, gold, ivory].map(
        color => [color, line(",", didot, 100, color)] as const));
    function petals(color: string, count: number, angle: number, spread: number) {
        const glyph = commas.get(color)!;
        ctx.save();
        ctx.rotate(angle);
        for (let i = 0; i < count; ++i) {
            ctx.save();
            ctx.translate(0, -72 * spread);
            ctx.rotate(.4 + .32 * spread);
            ctx.scale(31 / count, 3.7);
            glyph.paint(-glyph.longestLine / 2, 4 - glyph.alphabeticBaseline);
            ctx.restore();
            ctx.rotate(tau / count);
        }
        ctx.restore();
    }
    function flower(x: number, y: number, r: number, t: number, outer: string, inner: string,
                    count = 11) {
        const pulse = .945 + .055 * Math.sin(t * 2);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(r / 100, r / 100);
        petals(outer, count, t * .24, pulse);
        ctx.scale(.68, .68);
        petals(inner, count, -t * .32, 1.94 - pulse);
        disk(0, 0, 45, wine);
        ctx.rotate(t * .5);
        for (let i = 0; i < 16; ++i) {
            disk(0, 35, 3.3, gold);
            ctx.rotate(tau / 16);
        }
        disk(0, 0, 23, gold);
        ctx.restore();
    }
    // Trace leaves in local stem coordinates, from the base to the tip.
    function leaf(x: number, y: number, length: number, angle: number, color: string) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(length, length);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(.26, -.25, .6, -.22, 1, 0);
        ctx.bezierCurveTo(.58, .03, .4, .32, 0, 0);
        ctx.fill();
        ctx.restore();
    }
    function stem(x: number, y: number, a: number, b: number, c: number, d: number,
                  u: number, v: number) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(a, b, c, d, u, v);
        ctx.strokeStyle = mint;
        ctx.lineWidth = 3;
        ctx.stroke();
        // Keep the leaves attached as the end of the stalk sways.
        return (t: number): [number, number] => {
            const h = 1 - t;
            return [
                h ** 3 * x + 3 * h * t * (h * a + t * c) + t ** 3 * u,
                h ** 3 * y + 3 * h * t * (h * b + t * d) + t ** 3 * v,
            ];
        };
    }
    const star = line("*", book, 100, gold);
    function asterisk(x: number, y: number, size: number, angle: number) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(size / 38, size / 38);
        center(star, 0, 48);
        ctx.restore();
    }
    function sprig(t: number) {
        const sway = Math.sin(t * 1.55);
        const x = 126 + 10 * sway, y = 174 + 9 * Math.cos(t);
        stem(-2600, 1660, -1800, 650, -575, 1131, -50, 755);
        const main = stem(-50, 755, 208, 570, -20, 408, x, y);
        const branch = stem(...main(.29), 175, 479, 107, 301, 370, 215);
        leaf(...main(.3), 206, -1.94 + sway * .07, jade);
        leaf(...branch(.28), 135, -.55 + sway * .11, mint);
        leaf(...branch(.53), 96, -.2 + sway * .1, jade);
        leaf(...main(.54), 159, -2.35 + sway * .08, mint);
        const arch = stem(x, y, 294, 80, 398, 196, 515, 86);
        leaf(...arch(.47), 128, -1.12 + sway * .12, mint);
        leaf(...arch(.76), 116, .48 + sway * .08, jade);
        flower(x, y, 176, t, poppy, rose);
        flower(370, 215, 54, -t, gold, ivory, 8);
        flower(515, 86, 53, t + 2, rose, poppy, 7);
        asterisk(510, 248, 30, t * .6);
        asterisk(604, 179, 17, -t);
        asterisk(163, 707, 62 + 5 * sway, t * .5);
        asterisk(308, 790, 26, -t);
        disk(243, 723, 5, rose);
        disk(194, 793, 8, mint);
    }

    const title = line("Bloom", didot, 382, ivory, { letterSpacing: -15 });
    const inWord = line("In", script, 197, gold, { italic: true });
    const imprint = caption("MGFX   /   SKIA PARAGRAPH", mint);
    function cover(t: number) {
        sprig(t + .2);
        ctx.save();
        ctx.translate(1600, 900);
        ctx.rotate(Math.PI);
        sprig(2.6 - t);
        ctx.restore();
        const rise = 1 - ease((t + .7) / 1.25);
        center(inWord, 777, 268 - rise * 80 + 6 * Math.sin(t * 1.8), 316);
        center(title, 790, 594 + rise * 9, 1030 - 36 * Math.cos(t));
        // Tracking changes the advances, so this one line needs fresh layout.
        const tracking = 5 + 8 * (1 - ease((t + .45) / 2)) + 2 * ease((t - 2) / 2);
        const subtitle = line("A TYPOGRAPHIC STUDY", sans, 18, ivory, {
            bold: true, letterSpacing: tracking, wordSpacing: 2,
        });
        center(subtitle, 800, 702);
        subtitle.dispose();
        center(imprint, 800, 844, 430);
    }

    const grain = new RuntimeShader(`
        half4 main(float2 p) {
            float3 q = fract(floor(p).xyx * float3(.1031, .1030, .0973));
            q += dot(q, q.yzx + 33.33);
            float n = fract((q.x + q.y) * q.z) - .5;
            half a = half(abs(n) * .09);
            return half4(half3(n > 0. ? a : 0.), a);
        }`);

    // Keep 'fl' together in a single run to retain the face's own ligature.
    // These are normal letters, not the precomposed U+FB02 glyph.
    const blue = "#203888", lilac = "#c5b6ff";
    function specimen(family: string, italic: boolean, bold: boolean, ink: string, paper: string) {
        const name = family + (bold ? " Bold" : "") + (italic ? " Italic" : "");
        return {
            name: caption(name, ink), paper,
            word: line("flora", family, 555, ink, { italic, bold }),
        };
    }
    const specimens = [
        specimen(book, false, false, wine, rose),
        specimen(geometric, false, true, blue, ivory),
        specimen(didot, true, false, pine, mint),
        specimen(roman, true, false, ivory, poppy),
    ];
    function flora(t: number, w: number, h: number) {
        specimens.forEach(({ word, name, paper }, i) => {
            const age = t - i * 1.22;
            if ((i && age < -.48) || (i < specimens.length - 1 && age > 1.4)) return;
            ctx.save();
            if (i) {
                const edge = 800 + w * (.5 - ease((age + .48) / .66));
                clip(edge, 450 - h / 2, w, h);
            }
            ctx.fillStyle = paper;
            ctx.fillRect(800 - w / 2, 450 - h / 2, w, h);
            center(word, 800, 590 - 19 * age, 1140 + age * 75);
            center(name, 800, 818, 920);
            flower(800, 111, 58, t * 2, i % 2 ? rose : poppy, gold, 8);
            ctx.restore();
        });
    }

    // A rotating relief, printed back to front in bands of ink.
    const colors = [poppy, rose, gold, pine, ivory];
    const amp = colors.map(color => line("&", book, 810, color, { italic: true }));
    const satellites = [didot, geometric, script, roman, book, sans].map((family, i) =>
        line("&", family, 102, i % 2 ? rose : ivory, { italic: i % 2 === 0 }));
    function ampersand(t: number) {
        const phase = t * 1.55, spin = .20 * Math.sin(phase);
        for (let i = 0; i < 24; ++i) {
            const a = i * tau / 24 + .33 * t;
            const x = 800 + 658 * Math.cos(a), y = 450 + 373 * Math.sin(a);
            if (i % 2) {
                asterisk(x, y, 34, a + t);
            } else {
                center(satellites[(i / 2) % satellites.length], x, y + 34, 96);
            }
        }
        ctx.save();
        ctx.translate(800, 450);
        ctx.rotate(spin);
        ctx.scale(.9, .9);
        for (let i = 40; i >= 0; --i) {
            const z = i / 40 - .5;
            const x = 163 * z * Math.cos(phase), y = 125 * z * Math.sin(phase);
            center(amp[4 - Math.ceil(i / 10)], x, y + 275, 656);
        }
        ctx.restore();
    }

    // Shape each word before moving it. In particular, keep the Arabic
    // joining forms and the right-to-left run intact throughout the scroll.
    const mincho = face("Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "Songti SC");
    const arabic = face("Geeza Pro", "Traditional Arabic", "Noto Naskh Arabic", sans);
    const words = [
        line("flower", didot, 206, ivory),
        line("花", mincho, 166, gold),
        line("fiore", book, 219, rose, { italic: true }),
        typeset([run("زهرة", arabic, 192, ivory)], 900, { textDirection: "rtl", textAlign: "left" }),
        line("FLEUR", geometric, 170, mint, { bold: true, letterSpacing: 4 }),
        line("άνθος", book, 190, lilac),
        line("flor", roman, 218, gold, { italic: true }),
    ];
    const repeat = words.reduce((width, p) => width + p.longestLine + 176, 0);
    function languages(t: number, w: number, h: number) {
        ctx.save();
        ctx.translate(800, 450);
        ctx.rotate(-.135 + .045 * Math.cos(t));
        const rows = Math.ceil((h + .18 * w) / 450);
        const limit = w / 2 + h * .09 + 200;
        for (let row = -rows; row <= rows; ++row) {
            const direction = row % 2 ? 1 : -1;
            const offset = 673 * row + t * 288 * direction;
            let x = offset - repeat * Math.ceil((offset + limit) / repeat);
            const y = row * 225;
            while (x < limit) {
                for (const p of words) {
                    const width = p.longestLine;
                    if (x + width + 176 > -limit && x < limit) {
                        center(p, x + width / 2, y + 58);
                        asterisk(x + width + 88, y, 88, t * direction);
                    }
                    x += width + 176;
                }
            }
        }
        ctx.restore();
    }

    // One rich paragraph. Use its measured line boxes as independent shutters.
    const verse = typeset([
        run("A ", book, 106, pine),
        run("comma", book, 106, poppy, { italic: true }),
        run(" falls\ninto the grass.\n", book, 106, pine),
        run("By morning,\n", book, 106, pine, { italic: true }),
        run("it has ", book, 106, pine),
        run("roots.", book, 106, pine, { bold: true }),
    ], 765);
    const lines = verse.getLineMetrics();
    const colophon = caption("In Bloom   /   MGFX", pine);
    function poem(t: number) {
        const open = ease((t + .34) / 2.2);
        const x = 413 + 26 * Math.sin(t * 1.5);
        const y = 266 + 156 * (1 - open);
        stem(401, 914, 495, 1080, 287, 1550, 365, 2600);
        const stalk = stem(401, 914, 242, 635, 577, 532, x, y);
        leaf(...stalk(.25), 258 * open, -2.54 + .08 * Math.cos(t * 2), pine);
        leaf(...stalk(.36), 283 * open, -.55 + .07 * Math.cos(t * 2), jade);
        leaf(...stalk(.56), 207 * open, -2.68 + .11 * Math.sin(t), mint);
        flower(x, y, 42 + 189 * open, t, poppy, rose, 13);
        asterisk(143, 412, 57, t);
        asterisk(643, 130, 42, -t);
        asterisk(580, 774, 35, t);
        let top = 0;
        const scale = Math.min(1, 675 / verse.height, 696 / verse.longestLine);
        ctx.save();
        ctx.translate(793, 434 - verse.height * scale / 2);
        ctx.scale(scale, scale);
        lines.forEach((metrics, i) => {
            const reveal = ease((t + .28 - i * .56) / .86);
            if (reveal > 0) {
                const shift = metrics.height * (1 - reveal);
                ctx.save();
                clip(-24, top + shift, metrics.width + 62, metrics.height - shift);
                verse.paint(0, shift);
                ctx.restore();
            }
            top += metrics.height;
        });
        ctx.restore();
        center(colophon, 1130, 808);
    }

    const plates = [
        { paint: cover, paper: pine }, { paint: flora, paper: rose },
        { paint: ampersand, paper: wine }, { paint: languages, paper: blue },
        { paint: poem, paper: ivory },
    ];
    const duration = 5, cycle = plates.length * duration;
    let time = 0, last: number | undefined, paused = false;
    let drag: { x: number, start: number } | undefined;
    window.addEventListener("keydown", e => {
        if (e.repeat) return;
        if (e.key === " ") paused = !paused;
        if (/^[1-5]$/.test(e.key)) time = (Number(e.key) - 1) * duration;
    });
    canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, start: time }; });
    canvas.addEventListener("pointermove", e => {
        if (drag) time = drag.start + cycle * (e.clientX - drag.x) / canvas.width;
    });
    canvas.addEventListener("pointerup", () => { drag = undefined; });
    window.addEventListener("blur", () => { drag = undefined; });

    function draw(ms: number) {
        if (!paused && !drag && last !== undefined) time += (ms - last) * .001 * speed.value;
        last = ms;
        const { width, height } = canvas;
        const scale = Math.min(width / 1600, height / 900);
        if (scale > 0) {
            const position = (time % cycle + cycle) % cycle;
            const index = Math.floor(position / duration), t = position % duration;
            const w = width / scale, h = height / scale;
            ctx.save();
            ctx.translate(width / 2, height / 2);
            ctx.scale(scale, scale);
            ctx.translate(-800, -450);
            function paint(i: number, age: number) {
                ctx.fillStyle = plates[i].paper;
                ctx.fillRect(800 - w / 2, 450 - h / 2, w, h);
                plates[i].paint(age, w, h);
            }
            paint(index, t);
            // Start the next plate early, beneath the moving mask. The
            // incoming clock reaches zero exactly at the cut, even on wrap.
            const u = ease((t - duration + .9) / .9);
            if (u > 0) {
                if (index === 1) {
                    // Carry the specimen wipe across into the ampersand.
                    clip(800 + w * (.5 - u), 450 - h / 2, w, h);
                } else if (index === 2 || index === 3) {
                    // A set of shutters travelling with the lines of type.
                    const bands = Math.ceil(h / 225);
                    ctx.beginPath();
                    for (let i = 0; i < bands; ++i) {
                        const fromLeft = (i + index) % 2 === 0;
                        const x = fromLeft ? 800 - w / 2 : 800 + w / 2 - u * w;
                        ctx.rect(x, 450 - h / 2 + i * h / bands, u * w, h / bands + .5);
                    }
                    ctx.clip();
                } else {
                    const x = index === 0 ? 800 : 413 + 26 * Math.sin(t * 1.5);
                    const y = index === 0 ? 450 : 266;
                    const far = Math.hypot(w / 2 + 800 - x, h / 2 + 450 - y);
                    const r = u * (far + 1);
                    disk(x, y, r + 36 * Math.sin(Math.PI * u), gold);
                    ctx.beginPath();
                    ctx.arc(x, y, r, 0, tau);
                    ctx.clip();
                }
                paint((index + 1) % plates.length, t - duration);
            }
            ctx.restore();
            ctx.fillRectWithShader(grain, 0, 0, width, height);
        }
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
}
