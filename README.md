# Bunny NLE — Browser Video Editor & Mediabunny Export Benchmarks

A fully client-side non-linear video editor (NLE) built to **benchmark [Mediabunny](https://mediabunny.dev) exports and conversions** across browser engines and operating systems. Every import, decode, conversion, and export runs through Mediabunny and its official extensions — no `ffmpeg.wasm` or server-side media processing.

## Documentation

| Page | What it covers |
|---|---|
| **[What Benchmarks It Runs](./docs/benchmarks.md)** | All 22 scenarios, pinned-bitrate synthetic & real fixtures, `--matrix` / `--matrix-all`, effects catalog (`bench:fx`), regression/UI suites, browser engines, and CLI flags |
| **[How Benchmarking Is Done](./docs/how-it-works.md)** | End-to-end runner architecture, stage timers, main-thread & CDP probes, macOS/Linux/Windows CPU/GPU/RAM/power sampling, output verification, and validity guards |
| **[How to Read Benchmark Results](./docs/reading-results.md)** | Report anatomy, every Speed and Load column (`Spread %`, `Encode wait ms`, `Media Enc CPU %`, `Browser Mem MB`, etc.), cross-engine & cross-OS comparison rules, and dashboard/CSV analysis |
| **[Real-Machine Findings](./FINDINGS.md)** | Verified benchmark results from real macOS (M3 Pro), Linux, and Windows laptops (F1–F18) |

---

## Quick Start

```bash
npm install
npx playwright install --with-deps   # installs Chromium, Firefox, WebKit (+ Linux system libs via sudo)
```

### Run the Editor
```bash
npm run dev                  # http://127.0.0.1:5173 (works completely standalone)
npm run bench:server         # optional 2nd terminal: CPU/GPU/RAM sampler + Export Monitor at :5199
```
Drop media into the Media panel (or click ✨ to generate a 1080p clip), edit on the timeline, and press **Export** (⌘E). Results appear in the **Bench** tab (JSON/CSV export) and in the **Export Monitor** dashboard at `http://127.0.0.1:5199/`.

### Run Automated Benchmarks (One Command per OS)
Checks the machine, starts `bench-server`, builds `dist/`, runs all 22 scenarios across every major browser engine (Chrome/Blink, Firefox/Gecko, and WebKit on macOS), writes a Markdown report + raw JSON/CSV, and stops the server:

```bash
npm run bench:mac                      # macOS   (add -- --power for watts via sudo powermetrics)
npm run bench:linux                    # Linux   (add -- --power for RAPL watts via sudo)
npm run bench:win                      # Windows (CPU/GPU per-process counters)
npm run bench:mac -- --check           # pre-flight machine checks only
npm run bench:mac -- --scenario export-h264-worker --runs 5 --browsers chrome
```

### Other Commands
```bash
npm run bench:matrix                   # round-trip every encodable codec (full-file decode check)
npm run bench -- --matrix-all          # every container × video × audio pairing
npm run bench:fx                       # export & measure Canvas2D cost of every effect and transition
npm run test:bench-server              # OS parser, stats, and session integration tests
npm run test:regress                   # export, measurement, editor, and report regression tests
npm run test:ui                        # UI smoke tests with screenshots
npm run lint                           # oxlint
```

---

## Export Monitor Dashboard (`http://127.0.0.1:5199/`)
With `npm run bench:server` running, open **http://127.0.0.1:5199/** (or click **Dashboard** in the top bar):
- **Live:** Progress, ETA, system CPU, browser CPU, GPU %, main-thread blocking (500 ms buckets), memory footprint, and watts (`--powermetrics`).
- **Results & Compare:** Every job persists in `bench-results/exports.jsonl`. Inspect stage breakdowns and full time-series charts (drag to zoom X-axis, double-click to reset), or tick 2–4 runs to compare side by side. Playwright runs are tagged `automated` and hidden until you tick *Include automated runs*.

---

## Editor Capabilities & Formats

### Effects (Pure Canvas2D — Preview Matches Export)
- **Text:** 10 presets, full typography/outline/shadow/box controls, typewriter/word reveals, and 8 text effects (kinetic, tracking, neon flicker, pop, 3D flip, glitch, animated gradient, motion trail).
- **Stickers:** Vector shapes, arrows, badges, and emoji with editable colors.
- **Transitions (49):** Basic, Smooth & Cinematic, Glitch & Trendy, and Creative; animated hover previews and linked audio equal-power dips.
- **Video effects (28, stackable):** Cinematic (color grade, grain, vignette, bloom, lens flare, soft glow, anamorphic, depth of field, motion blur, bars), Motion (Ken Burns, camera shake, handheld, bounce, elastic scale, wave, motion trail), and Social (RGB split, glitch, pixelate, duotone, invert, scanlines, halftone, noise, neon glow, outline glow, chromatic aberration).
- **Filters & Adjustments:** 12 filter presets, manual color/blur/vignette/grain sliders, and adjustment layers.
- **Editing:** Multi-track non-overlapping placement, track locks, undo/redo, ⌘C/X/V/D, ⌥⌘V paste attributes, marquee box-select, and on-canvas transform handles.

### Supported Formats
- **Import:** MP4/M4V/M4A, MOV, MKV, WebM, Ogg, MPEG-TS, MP3, WAV, AAC, FLAC, plus ProRes, AC-3/E-AC-3, DTS, and TrueHD via Mediabunny extensions; PNG/JPG/WebP/AVIF/GIF stills via `createImageBitmap`.
- **Export:** MP4, MOV, WebM, MKV, MPEG-TS, Ogg, MP3, WAV, AAC, FLAC (filtered dynamically to codecs the current browser can encode; HLS is disabled in this MVP).

