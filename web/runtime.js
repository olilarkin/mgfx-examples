// GitHub Pages doesn't let us set compression or long-lived cache headers.
// The URL changes whenever the runtime changes, so reuse even a stale response.
export default async function start() {
  const url = new URL("mgfx.wasm.gz", import.meta.url);
  const response = await fetch(url, { cache: "force-cache" });
  if (!response.ok) throw new Error(`MGFX runtime: HTTP ${response.status}`);

  // Decompress and compile as the bytes arrive. Some servers unpack .gz for us.
  const stream = response.headers.get("Content-Encoding") === "gzip"
    ? response.body
    : response.body.pipeThrough(new DecompressionStream("gzip"));
  const wasm = new Response(stream, { headers: { "Content-Type": "application/wasm" } });
  // Emscripten's async hook only has a success callback. Route streaming
  // errors to the page as well so a failed download never hangs on Loading.
  return new Promise((resolve, reject) => {
    MgfxModule({
      instantiateWasm(imports, ready) {
        WebAssembly.instantiateStreaming(wasm, imports)
          .then(({ instance, module }) => ready(instance, module))
          .catch(reject);
        return {};
      }
    }).then(resolve, reject);
  });
}
