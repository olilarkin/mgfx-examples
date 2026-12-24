// Mycelium. Two million agents follow the trails they leave, in WebGPU compute.
//
//   type a word   the colony grows into it (Backspace edits, Escape clears)
//   drag          gather and stir
//   1 - 5         choose a scene, otherwise they take turns
//   Tab           show the sliders
import { layoutWord, maxLetters, maxSegments } from "./glyphs";
import { scenes, type Behaviour, type RGB } from "./scenes";
import { Score, type Strike } from "./score";
import { bloomScale, display, pulseCount, simulation } from "./shaders";

const agentCount = 2 ** 21;
const sceneSeconds = 18;
const stepsPerSecond = 60;

const speed = mgfx.param("speed", { default: 1, min: 0, max: 2 });
const glow = mgfx.param("glow", { default: 1, min: 0, max: 3 });
const shock = mgfx.param("shock", { default: 1, min: 0, max: 3 });
const volume = mgfx.param("volume", { default: .7, min: 0, max: 1 });
// Set to 1 when recording: every frame then advances 1/60 s, however long it took to draw.
const offline = mgfx.param("offline", { default: 0, min: 0, max: 1 });
mgfx.params.visible = false;

function must<T>(value: T | null | undefined, what: string): T {
    if (value == null) throw new Error(`Mycelium needs ${what}`);
    return value;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

async function main() {
    const adapter = await must(navigator.gpu, "WebGPU").requestAdapter();
    const device = await adapter.requestDevice();
    const surface = must(canvas.getContext("webgpu"), "a WebGPU canvas");
    const format = must(navigator.gpu, "WebGPU").getPreferredCanvasFormat();
    surface.configure({ device, format });

    // The field keeps the shape the window starts with. Later sizes crop it.
    const aspect = Math.max(.5, Math.min(2.5, canvas.width / canvas.height));
    const snap = (v: number) => Math.round(v / 8) * 8;
    const field: MGFX.Size = { width: snap(Math.sqrt(1.6e6 * aspect)), height: snap(Math.sqrt(1.6e6 / aspect)) };
    const cells = field.width * field.height;

    const buffer = (label: string, size: number, usage = GPUBufferUsage.STORAGE) =>
        must(device.createBuffer({ label, size, usage: usage | GPUBufferUsage.COPY_DST }), `the ${label} buffer`);
    const uniformData = new Float32Array(72);
    const uniforms = buffer("uniforms", uniformData.byteLength, GPUBufferUsage.UNIFORM);
    const agents = buffer("agents", agentCount * 16);
    const deposits = buffer("deposits", cells * 12);
    const trails = [buffer("trail 0", cells * 16), buffer("trail 1", cells * 16)] as const;
    const food = buffer("food", cells * 4);
    const segments = buffer("segments", maxSegments * 16);
    const bloomBytes = cells / bloomScale ** 2 * 16;
    const bloom = buffer("bloom", bloomBytes), bloomTemp = buffer("bloom temp", bloomBytes);

    type Access = "uniform" | "storage" | "read-only-storage";
    const layout = (visibility: number, types: Access[]) => device.createBindGroupLayout({
        entries: types.map((type, binding) => ({ binding, visibility, buffer: { type } })),
    });
    const group = (bindLayout: GPUBindGroupLayout, buffers: GPUBuffer[]) => device.createBindGroup({
        layout: bindLayout, entries: buffers.map((b, binding) => ({ binding, resource: { buffer: b } })),
    });

    const computeLayout = layout(GPUShaderStage.COMPUTE, ["uniform", "storage", "storage", "read-only-storage",
        "storage", "storage", "read-only-storage", "storage", "storage"]);
    const computeModule = device.createShaderModule({ label: "simulation", code: simulation });
    const kernel = (entryPoint: string) => device.createComputePipeline({
        label: entryPoint,
        layout: device.createPipelineLayout({ bindGroupLayouts: [computeLayout] }),
        compute: { module: computeModule, entryPoint },
    });
    const kernels = {
        seed: kernel("seed"), wander: kernel("wander"), spread: kernel("spread"), inscribe: kernel("inscribe"),
        shrink: kernel("shrink"), blurX: kernel("blurX"), blurY: kernel("blurY"),
    };
    const computeGroups = [0, 1].map(i => group(computeLayout,
        [uniforms, agents, deposits, trails[i]!, trails[1 - i]!, food, segments, bloom, bloomTemp]));

    const displayLayout = layout(GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        ["uniform", "read-only-storage", "read-only-storage"]);
    const displayModule = device.createShaderModule({ label: "display", code: display });
    const displayPipeline = device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [displayLayout] }),
        vertex: { module: displayModule, entryPoint: "vertex" },
        fragment: { module: displayModule, entryPoint: "fragment", targets: [{ format }] },
        primitive: { topology: "triangle-list" },
    });
    const displayGroups = trails.map(trail => group(displayLayout, [uniforms, trail, bloom]));

    const score = new Score();
    const pointer = { x: 0, y: 0, down: false, pull: 0 };
    const pulses = Array.from({ length: pulseCount }, () => ({ x: 0, y: 0, start: -100, strength: 0 }));
    let strikes: Strike[] = [];
    let nextPulse = 0;
    let time = 0, pending = 0, frame = 0, current = 0;
    let last: number | undefined;
    let sceneIndex = 0, sceneStart = 0, held = false;
    // undefined uses the scene word. An empty string clears it for this scene.
    let typed: string | undefined;
    let shownWord = "", foodGain = 0;
    let strokeCount = 0, strokeRadius = 0;
    let framesPerSecond = 60;

    // What is on screen. It eases towards the scene, so scenes melt together.
    const live: { behaviour: Behaviour; palette: [RGB, RGB, RGB]; background: RGB } = {
        behaviour: { ...scenes[0]!.behaviour },
        palette: [...scenes[0]!.palette],
        background: scenes[0]!.background,
    };

    const choose = (index: number) => {
        if (index !== sceneIndex && typed === "") typed = undefined;
        sceneIndex = index;
        sceneStart = time;
    };
    const view = (): [number, number] => {
        const ratio = (canvas.width / canvas.height) / (field.width / field.height);
        return ratio > 1 ? [1, 1 / ratio] : [ratio, 1];
    };
    const follow = (e: MGFX.Mouse) => {
        const [vx, vy] = view();
        pointer.x = (.5 + (e.clientX / canvas.width - .5) * vx) * field.width;
        pointer.y = (.5 + (e.clientY / canvas.height - .5) * vy) * field.height;
    };
    const pulse = (x: number, y: number, strength: number) => {
        pulses[nextPulse++ % pulseCount] = { x, y, start: time, strength };
    };

    canvas.addEventListener("pointerdown", e => { follow(e); pointer.down = true; pulse(pointer.x, pointer.y, 1.4); });
    canvas.addEventListener("pointermove", follow);
    canvas.addEventListener("pointerup", () => { pointer.down = false; });
    window.addEventListener("blur", () => { pointer.down = false; });
    window.addEventListener("keydown", e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const digit = Number(e.key);
        if (e.key === "Tab") mgfx.params.visible = !mgfx.params.visible;
        else if (e.key === "Escape") typed = "";
        else if (e.key === "Backspace") typed = typed?.slice(0, -1);
        else if (/^[a-z]$/i.test(e.key) || (e.key === " " && typed)) typed = ((typed ?? "") + e.key).toUpperCase().slice(0, maxLetters);
        else if (digit >= 1 && digit <= scenes.length) { choose(digit - 1); held = true; }
    });

    function ease(dt: number, word: string) {
        const scene = scenes[sceneIndex]!;
        const t = 1 - Math.exp(-dt * 1.1);
        for (const key of Object.keys(live.behaviour) as (keyof Behaviour)[]) {
            live.behaviour[key] = mix(live.behaviour[key], scene.behaviour[key], t);
        }
        live.palette = [0, 1, 2].map(i => mixRGB(live.palette[i]!, scene.palette[i]!, t)) as [RGB, RGB, RGB];
        live.background = mixRGB(live.background, scene.background, t);
        pointer.pull = mix(pointer.pull, pointer.down ? 1 : 0, 1 - Math.exp(-dt * 9));
        foodGain = mix(foodGain, word ? 5 : 0, 1 - Math.exp(-dt * 1.6));
    }

    function writeUniforms() {
        const b = live.behaviour;
        uniformData.set([
            field.width, field.height, time, frame,
            ...view(), glow.value, foodGain,
            pointer.x, pointer.y, pointer.pull * 1.5, pointer.pull * 2.6,
            b.sensorAngle, b.sensorDistance, b.turn, b.speed,
            b.decay, b.diffuse, b.next, b.previous,
            ...live.palette.flatMap(c => [...c, 1]),
            ...live.background, 1,
            ...pulses.flatMap(p => [p.x, p.y, time - p.start, time - p.start < 4 ? p.strength : 0]),
            strokeCount, strokeRadius, 0, 0,
        ]);
        device.queue.writeBuffer(uniforms, 0, uniformData);
    }

    function compute(...passes: [pipeline: GPUComputePipeline, x: number, y?: number][]) {
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setBindGroup(0, computeGroups[current]!);
        for (const [pipeline, x, y] of passes) {
            pass.setPipeline(pipeline);
            pass.dispatchWorkgroups(x, y ?? 1);
        }
        pass.end();
        device.queue.submit([encoder.finish()]);
    }
    const tiles = (size: number) => Math.ceil(size / 8);

    function updateWord(word: string) {
        // With no word the old one stays in the food map while its pull fades.
        if (!word || word === shownWord) return;
        shownWord = word;
        const strokes = layoutWord(word, field);
        strokeCount = strokes.length / 4;
        strokeRadius = Math.max(3, Math.min(13, 60 / word.length));
        device.queue.writeBuffer(segments, 0, strokes);
        writeUniforms();
        compute([kernels.inscribe, tiles(field.width), tiles(field.height)]);
    }

    function simulate() {
        const dt = 1 / stepsPerSecond;
        time += dt;
        frame++;
        if (!held && time - sceneStart > sceneSeconds) choose((sceneIndex + 1) % scenes.length);
        const word = typed?.trim() ?? scenes[sceneIndex]!.word ?? "";
        ease(dt, word);
        strikes.push(...score.advance(time, scenes[sceneIndex]!, volume.value));
        for (const s of strikes.filter(s => s.time <= time)) {
            pulse((.5 + s.pan * .42) * field.width, (.12 + s.height * .76) * field.height, s.strength * shock.value);
        }
        strikes = strikes.filter(s => s.time > time);
        updateWord(word);
        writeUniforms();
        compute([kernels.wander, agentCount / 256], [kernels.spread, tiles(field.width), tiles(field.height)]);
        current = 1 - current;
    }

    function draw(now: number) {
        const elapsed = last === undefined || offline.value >= .5 ? 1 / stepsPerSecond : Math.max(0, (now - last) / 1000);
        last = now;
        if (elapsed > 0) framesPerSecond = mix(framesPerSecond, 1 / elapsed, .04);
        // Fixed steps keep the motion the same at any refresh rate.
        pending = Math.min(3, pending + elapsed * stepsPerSecond * speed.value);
        for (; pending > .999; pending--) simulate();

        writeUniforms();
        const width = tiles(field.width / bloomScale), height = tiles(field.height / bloomScale);
        compute([kernels.shrink, width, height], [kernels.blurX, width, height], [kernels.blurY, width, height]);

        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({ colorAttachments: [{
            view: surface.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store",
        }] });
        pass.setPipeline(displayPipeline);
        pass.setBindGroup(0, displayGroups[current]!);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(draw);
    }

    const label = (text: string, x: number, y: number, alpha: number) => {
        overlayCtx.fillStyle = `rgba(0,0,0,${alpha * .8})`;
        overlayCtx.fillText(text, x + 1.5, y + 1.5);
        overlayCtx.fillStyle = `rgba(255,255,255,${alpha})`;
        overlayCtx.fillText(text, x, y);
    };
    setOverlayRender(() => {
        const { width, height } = overlay;
        const unit = Math.max(11, Math.min(width, height) / 52);
        const age = time - sceneStart;
        overlayCtx.textBaseline = "alphabetic";
        overlayCtx.font = `${unit * 1.5}px sans-serif`;
        overlayCtx.textAlign = "left";
        label(scenes[sceneIndex]!.name, unit * 2, height - unit * 2, .7 + .3 * Math.exp(-age * .5));
        overlayCtx.font = `${unit}px sans-serif`;
        overlayCtx.textAlign = "right";
        label(`${(agentCount / 1e6).toFixed(1)}M agents   ${Math.round(framesPerSecond)} fps`, width - unit * 2, height - unit * 2, .75);
        const hint = Math.min(1, Math.max(0, (12 - time) / 3));
        if (hint > 0) {
            overlayCtx.textAlign = "center";
            label("Type a word   ·   Drag to stir   ·   1–5 scenes   ·   Tab sliders", width / 2, unit * 3, .9 * hint);
        }
    });

    writeUniforms();
    compute([kernels.seed, agentCount / 256]);
    console.log(`Mycelium: ${agentCount.toLocaleString()} agents on a ${field.width} x ${field.height} field`);
    requestAnimationFrame(draw);
}

main().catch((error: unknown) => console.error(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : error));
