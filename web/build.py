"""Build the GitHub Pages site from the tracked MGFX sketches."""

import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from html import escape
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
OWNER, REPOSITORY = os.getenv("GITHUB_REPOSITORY", "olilarkin/mgfx-examples").split("/")
REPO = f"https://github.com/{OWNER}/{REPOSITORY}"
SITE = f"https://{OWNER.lower()}.github.io/{REPOSITORY}/"
TITLES = {
    "alpaca_tunnel": "Alpacalypse",
    "bloom": "In Bloom",
    "crt_clock": "CRT Clock",
    "escher": "The Long Way Up",
    "helio_6": "Helio-6",
    "image_cube": "Image cube",
    "koi": "Koi pond",
    "led_wall": "LED Wall",
    "mycelium_ball": "Mycelium ball",
    "opart_demo": "Op Art",
    "oscilloscope": "OS-72 oscilloscope",
    "rim_to_rim": "Rim to Rim",
    "van_de_graaff": "Van de Graaff",
}
FEATURED = ["lantern", "turnstone", "pelagia", "wet_show", "pinboard", "mycelium_ball"]


def share_tags(title, description, path="", has_preview=False):
    # Link crawlers read the initial HTML without running the MGFX player.
    if has_preview:
        image = f"{SITE}{path}preview.jpg"
        alt = f"Screenshot of {title}"
        width, height = 960, 640
    else:
        image = SITE + "social.jpg"
        alt = "MGFX Examples with Lantern, Turnstone, Pelagia, Wet Show, the OS-72 oscilloscope and Pinboard"
        width, height = 1200, 630
    return f'''<link rel="canonical" href="{SITE}{path}">
  <meta name="description" content="{description}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="MGFX Examples">
  <meta property="og:url" content="{SITE}{path}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{description}">
  <meta property="og:image" content="{image}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="{width}">
  <meta property="og:image:height" content="{height}">
  <meta property="og:image:alt" content="{alt}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title}">
  <meta name="twitter:description" content="{description}">
  <meta name="twitter:image" content="{image}">
  <meta name="twitter:image:alt" content="{alt}">'''


def examples():
    paths = subprocess.check_output([
        "git", "ls-files", "-z", "--", ":(glob)javascript/*.js", ":(glob)typescript/*.ts",
        ":(glob)typescript/*/main.ts", ":(exclude)*.d.ts",
    ], text=True)
    entries = {}
    for name in paths.rstrip("\0").split("\0"):
        path = Path(name)
        slug = path.parent.name if path.name == "main.ts" else path.stem
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", slug) or slug in entries:
            raise ValueError(f"Invalid or duplicate demo name for {name}")
        entries[slug] = path
    return entries


def export(entry, output):
    # Sketches load assets relative to the entry file. --include uses the repository root.
    source = entry.read_text(encoding="utf-8")
    assets = re.findall(r"""["'](?:res://)?((?:\.\./)*(?:images|sounds)/[^"'\n]+)["']""", source)
    command = ["mgfx", "compile", entry, "--web", "-o", output]
    for asset in sorted(set(assets)):
        command.extend(["--include", os.path.normpath(entry.parent / asset)])
    print(f"Exporting {entry}", flush=True)
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
    if "ResonanceAudio" in source and not (output / "resonance_audio.wasm").is_file():
        raise RuntimeError(f"{entry} requires MGFX 0.0.6 or newer for spatial audio")

    page = (output / "index.html").read_text(encoding="utf-8")
    manifest = re.search(r'id="project">(.*?)</script>', page)
    if not manifest:
        raise ValueError(f"Unexpected MGFX web export for {entry}")
    project = json.loads(manifest.group(1))
    if project["entry"] not in project["files"]:
        raise ValueError(f"Missing entry for {entry}")
    for path in project["files"]:
        if not (output / "project" / path).is_file():
            raise FileNotFoundError(path)
    # The CLI normally waits for WebAssembly and WebGPU before fetching files.
    # Start those requests in parallel as soon as the demo page opens.
    preloads = "\n".join(
        f'  <link rel="preload" as="fetch" crossorigin href="project/{quote(path)}">'
        for path in project["files"]
    )
    return page.replace("</head>", preloads + "\n</head>")


def shared_runtime(output, site):
    # Version the loader and binary together, independently of the sketches.
    wasm = (output / "mgfx.wasm").read_bytes()
    digest = hashlib.sha256(wasm)
    digest.update((output / "mgfx.js").read_bytes())
    digest.update(Path("web/runtime.js").read_bytes())
    runtime = site / ("runtime-" + digest.hexdigest()[:16])
    if not runtime.exists():
        runtime.mkdir()
        shutil.copyfile(output / "mgfx.js", runtime / "mgfx.js")
        shutil.copyfile("web/runtime.js", runtime / "runtime.js")
        (runtime / "mgfx.wasm.gz").write_bytes(gzip.compress(wasm, compresslevel=9, mtime=0))
    # Only spatial sketches export the decoder, filter banks and notices.
    # Keep them beside mgfx.js even if a different demo created the runtime.
    for asset in output.glob("resonance_*"):
        if not (runtime / asset.name).exists():
            shutil.copyfile(asset, runtime / asset.name)
    return runtime.name


def demo_page(page, runtime, title, nav, tags):
    # Keep the CLI's WebGPU checks, file loading, resizing and input logic.
    # Fail the build if a CLI upgrade changes the loader we depend on.
    scripts = f'''<script defer src="../{runtime}/mgfx.js"></script>
  <script type="module">
    import start from "../{runtime}/runtime.js";'''
    page, loaders = re.subn(r'<script src="mgfx\.js"></script>\s*<script type="module">', scripts, page)
    page, calls = re.subn(r'const mgfx = await MgfxModule\(.*\);', 'const mgfx = await start();', page)
    if loaders != 1 or calls != 1:
        raise ValueError("The MGFX page template changed. Check web/runtime.js.")
    page = re.sub(r"<title>.*?</title>", f"<title>{title} · MGFX</title>\n  {tags}", page)
    page = page.replace('href="data:,"', 'href="../wave.svg"')
    return page.replace("<body>", "<body>\n" + nav)


def build(site, output):
    entries = examples()
    order = [key for key in FEATURED if key in entries] + sorted(entries.keys() - set(FEATURED))
    gallery = Path("web/index.html").read_text(encoding="utf-8")
    bar = Path("web/bar.html").read_text(encoding="utf-8")
    shutil.copyfile("web/wave.svg", site / "wave.svg")
    shutil.copyfile("web/social.jpg", site / "social.jpg")
    shutil.copyfile("LICENSE", site / "LICENSE.txt")
    cards = []
    for slug in order:
        entry = entries[slug]
        title = escape(TITLES.get(slug, slug.replace("_", " ").title()))
        source = f"{REPO}/blob/main/{entry.as_posix()}"
        page = export(entry, output)
        runtime = shared_runtime(output, site)
        demo = site / slug
        shutil.copytree(output / "project", demo / "project")
        nav = bar.replace("@TITLE@", title).replace("@SOURCE@", source)
        screenshot = Path(f"screenshots/{slug}.jpg")
        language = "TypeScript" if entry.suffix == ".ts" else "JavaScript"
        description = f"Run {title} in your browser with WebGPU and explore the {language} source."
        tags = share_tags(f"{title} · MGFX", description, f"{slug}/", screenshot.is_file())
        (demo / "index.html").write_text(demo_page(page, runtime, title, nav, tags), encoding="utf-8")

        preview = '<span class="placeholder"></span>'
        if screenshot.is_file():
            shutil.copyfile(screenshot, demo / "preview.jpg")
            preview = f'<img loading="lazy" width="960" height="640" alt="" src="{slug}/preview.jpg">'
        extension = entry.suffix[1:].upper()
        cards.append(f"""<article>
      <a class="demo" href="{slug}/">{preview}<span class="title">{title}</span></a>
      <a class="source" href="{source}" aria-label="{title} source code">&lt;/&gt; {extension}</a>
    </article>""")

    if len(list(site.rglob("mgfx.wasm*"))) != 1:
        raise ValueError("Expected a single shared MGFX runtime")
    description = ("Run interactive WebGPU demos built with MGFX. "
                   "Explore the JavaScript and TypeScript source for real-time graphics, "
                   "audio synthesis and user interfaces.")
    gallery = gallery.replace("@SHARE@", share_tags("MGFX Examples · Interactive graphics and sound", description))
    gallery = gallery.replace("@REPO@", REPO).replace("@COUNT@", str(len(cards)))
    (site / "index.html").write_text(gallery.replace("@CARDS@", "\n    ".join(cards)), encoding="utf-8")
    print(f"Built {len(cards)} demos sharing {runtime}/mgfx.wasm.gz")


if __name__ == "__main__":
    os.chdir(ROOT)
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        site = Path(temp) / "site"
        site.mkdir()
        build(site, Path(temp) / "export")
        if Path("_site").exists():
            shutil.rmtree("_site")
        site.rename("_site")
