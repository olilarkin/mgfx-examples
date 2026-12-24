// WebGPU JavaScript Triangle Demo
// Demonstrates MGFX WebGPU JS bindings

// Initialize WebGPU - MGFX provides synchronous adapter/device (already initialized)
const adapter = { requestDevice: () => new GPUDevice() };
const device = adapter.requestDevice();

// Configure canvas context
const context = canvas.getContext('webgpu');
const format = navigator.gpu.getPreferredCanvasFormat();
context.configure({ device, format });

// Create shader module with vertex and fragment shaders
const shader = device.createShaderModule({
    code: `
        @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
            var pos = array<vec2f, 3>(
                vec2f( 0.0,  0.5),   // top
                vec2f(-0.5, -0.5),   // bottom left
                vec2f( 0.5, -0.5)    // bottom right
            );
            return vec4f(pos[i], 0.0, 1.0);
        }

        @fragment fn fs() -> @location(0) vec4f {
            return vec4f(1.0, 0.0, 0.0, 1.0);  // Red
        }
    `
});

// Create render pipeline
const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
        module: shader,
        entryPoint: 'vs'
    },
    fragment: {
        module: shader,
        entryPoint: 'fs',
        targets: [{ format }]
    }
});

// Render loop
function frame() {
    const encoder = device.createCommandEncoder();

    const pass = encoder.beginRenderPass({
        colorAttachments: [{
            view: context.getCurrentTexture().createView(),
            clearValue: { r: 0.0, g: 0.0, b: 0.4, a: 1.0 },  // Dark blue background
            loadOp: 'clear',
            storeOp: 'store'
        }]
    });

    pass.setPipeline(pipeline);
    pass.draw(3);  // 3 vertices
    pass.end();

    device.queue.submit([encoder.finish()]);

    requestAnimationFrame(frame);
}

frame();
