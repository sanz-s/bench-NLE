# What Benchmarks It Runs

> **Docs:** [Overview](../README.md) · **What Benchmarks It Runs** · [How Benchmarking Is Done](./how-it-works.md) · [How to Read Results](./reading-results.md) · [Real-Machine Findings](../FINDINGS.md)

Bunny NLE ships with **four benchmark & test suites** covering single-file conversions, full NLE timeline exports, codec/container round-trips, and per-effect Canvas2D rendering cost.

---

## 1. Browsers & Engines Tested

By default (`--browsers all`), the runner drives **one browser per major engine**, sequentially:

| Key | Browser | Engine | Platforms | Notes |
|---|---|---|---|---|
| `chrome` | Google Chrome (falls back to Playwright Chromium if missing) | Blink | macOS, Linux, Windows | Installed Chrome is preferred for real hardware encoders |
| `firefox` | Firefox (Playwright build) | Gecko | macOS, Linux, Windows | Playwright cannot drive stock Firefox |
| `webkit` | WebKit (Playwright build) | WebKit | **macOS only** | Stands for Safari; skipped by design on Linux & Windows |
| `edge` | Microsoft Edge (opt-in) | Blink | macOS, Linux, Windows | Select with `--browsers edge` |
| `chromium` | Chromium (Playwright build, opt-in) | Blink | macOS, Linux, Windows | Select with `--browsers chromium` or `--chromium` |

Install Playwright's browser builds (and Linux system libraries) once:
```bash
npx playwright install --with-deps
```

---

## 2. Test Fixtures (Input Media)

To avoid external downloads and keep runs self-contained, synthetic clips are generated inside the browser using Mediabunny (`bench/scenarios.mjs`). Each fixture is generated **once** in the first browser, written to a temp folder, and imported into every subsequent browser so all engines decode **byte-identical inputs**.

All synthetic fixtures use **explicit bitrates** so constant-QP vs bitrate fallback does not produce wildly different input files across OSes:

| Fixture ID | Resolution & FPS | Duration | GOP | Content | Pinned Bitrate |
|---|---|---:|---:|---|---|
| `h264_1080p30` | 1920×1080 @ 30 fps | 10 s | 1 s | Smooth synthetic gradients & shapes | 6 Mbps video / 128 kbps AAC |
| `h264_4k30` | 3840×2160 @ 30 fps | 5 s | 1 s | Smooth synthetic gradients & shapes | 16 Mbps video / 128 kbps AAC |
| `camera_1080p30` | 1920×1080 @ 30 fps | 10 s | 2 s | Panning fine detail + per-frame sensor noise (harder to compress) | 12 Mbps video / 128 kbps AAC |
| `matrix_small` | 640×360 @ 30 fps | 2 s | 1 s | Smooth synthetic (for `--matrix`) | 1.5 Mbps video / 128 kbps AAC |

**Using real camera footage:** Drop any supported video into `bench/fixtures/` and reference it in `bench/scenarios.mjs` as `fixture: 'file:<filename>'`.

---

## 3. Standard Benchmark Suite (22 Scenarios)

Run with `npm run bench:mac`, `npm run bench:linux`, `npm run bench:win`, or `npm run bench`.  
Each scenario runs **1 unrecorded warm-up** + **3 measured runs** by default (`--warmup N --runs N`), with cooldowns between runs and between scenarios.

### A. Single-File Conversions — Mediabunny `Conversion` API (8 scenarios)
Exercises Mediabunny's high-level pipelined `Conversion` API (`engine: 'conversion'`), without a 2D canvas.

| Scenario ID | Fixture | Output | What it tests |
|---|---|---|---|
| `conv-mp4-mkv-copy` | `h264_1080p30` | MKV (H.264 / AAC) | Remux / stream copy (`allowCopy: true`, no re-encode) |
| `conv-h264-vp9-webm` | `h264_1080p30` | WebM (VP9 / Opus) | Cross-codec video + audio transcode |
| `conv-h264-av1-mp4` | `h264_1080p30` | MP4 (AV1 / AAC) | Heavy software/hardware AV1 encode |
| `conv-h264-hevc-mp4` | `h264_1080p30` | MP4 (HEVC / AAC) | H.265/HEVC encode (skipped where unsupported) |
| `conv-h264-h264-mp4` | `h264_1080p30` | MP4 (H.264 / AAC) | Forced H.264 re-encode (`allowCopy: false`) |
| `conv-audio-mp3` | `h264_1080p30` | MP3 (192 kbps) | `@mediabunny/mp3-encoder` (LAME WASM) |
| `conv-audio-flac` | `h264_1080p30` | FLAC | `@mediabunny/flac-encoder` (libFLAC WASM) |
| `conv-audio-wav` | `h264_1080p30` | WAV (PCM s16) | Uncompressed PCM output (decode + mux floor) |

### B. Manual Pipeline Conversions (2 scenarios)
Same transcode through the NLE's manual `decode → Canvas2D draw → CanvasSource encode` pipeline (`engine: 'pipeline'`), giving per-stage timings and encoder latency.

| Scenario ID | Fixture | Output | What it tests |
|---|---|---|---|
| `pipe-h264-h264-mp4` | `h264_1080p30` | MP4 (H.264 / AAC) | Stage split vs `conv-h264-h264-mp4` (isolates canvas cost) |
| `pipe-h264-vp9-webm` | `h264_1080p30` | WebM (VP9 / Opus) | Stage split vs `conv-h264-vp9-webm` |

### C. Timeline Exports — Standard & Heavy Edits (8 scenarios)
Renders a multi-track NLE timeline through the shared `compositor.js` path (`OffscreenCanvas` + `CanvasSource` + `AudioSampleSource`).
- **Basic timeline:** Main video on V1 + linked audio on A1 (0.5 s fade in/out) + picture-in-picture on V2 + title overlay on V2.
- **Effects timeline:** Split V1 clip with Vintage filter + 1 s cross dissolve + animated Star sticker & Lower-Third text on V2 + Cinematic adjustment layer with vignette on V3.

| Scenario ID | Timeline / Fixture | Run In | Settings | What it tests |
|---|---|---|---|---|
| `export-h264-worker` | Basic / `h264_1080p30` | Worker | H.264 / AAC | Baseline NLE export |
| `export-h264-main` | Basic / `h264_1080p30` | Main thread | H.264 / AAC | Main-thread vs worker UI blocking |
| `export-h264-hw` | Basic / `h264_1080p30` | Worker | `prefer-hardware` | Hardware H.264 encoder (auto-skipped if none) |
| `export-h264-sw` | Basic / `h264_1080p30` | Worker | `prefer-software` | Software H.264 encoder baseline |
| `export-vp9-worker` | Basic / `h264_1080p30` | Worker | VP9 / Opus | VP9 timeline export |
| `export-effects-worker` | Effects / `h264_1080p30` | Worker | H.264 / AAC | Multi-effect Canvas2D compositing cost |
| `export-effects-main` | Effects / `h264_1080p30` | Main thread | H.264 / AAC | Heavy compositing jank on main thread |
| `export-h264-4k-worker` | Basic / `h264_4k30` | Worker | 3840×2160 H.264 / AAC | 4K throughput, memory footprint, and stutter |

### D. Camera-Like Content (4 scenarios)
Uses `camera_1080p30` (panning fine detail + per-frame noise + 2 s GOP) so encoders cannot trivially skip macroblocks.

| Scenario ID | Type | Run In | Output | What it tests |
|---|---|---|---|---|
| `conv-camera-h264-mp4` | Conversion | Worker | MP4 (H.264 / AAC) | High-entropy H.264 transcode |
| `conv-camera-vp9-webm` | Conversion | Worker | WebM (VP9 / Opus) | High-entropy VP9 transcode |
| `export-camera-worker` | Basic export | Worker | MP4 (H.264 / AAC) | High-entropy NLE timeline export |
| `export-camera-main` | Basic export | Main thread | MP4 (H.264 / AAC) | High-entropy export on main thread |

---

## 4. Other Benchmark & Verification Suites

### Format Matrix (`npm run bench:matrix` / `--matrix-all`)
Round-trip-tests every container × video × audio combination the browser reports as encodable, with **full-file decode verification** (every frame and audio sample checked):
- `--matrix`: representative pairings (each video codec with one audio codec + each audio codec with the first video codec).
- `--matrix-all`: full Cartesian product of every encodable container × video × audio pairing.

### Effects Catalog Benchmark (`npm run bench:fx`)
Exports every single **video effect** (28), **transition** (49), and **text effect** (8) individually through the export worker, verifies each output, and writes per-effect Canvas2D composite cost to CSV in `bench-results/fx-catalog-*.csv` plus visual contact sheets.

### Regression & UI Smoke Suites
- `npm run test:bench-server`: 40 unit + live session integration tests for OS probes, time-weighted stats, overlap/orphan/phantom handling, Windows stale-GPU masking, and localhost-only security.
- `npm run test:regress`: 66 tests across `bench/regress.mjs` (12 export/measurement tests), `bench/editor-regress.mjs` (33 editor/render tests), and `bench/summary.test.mjs` (21 median/report tests).
- `npm run test:ui`: End-to-end UI smoke tests (`bench/ui-smoke.mjs` + `bench/effects-smoke.mjs`) driving the real editor UI with screenshots.

---

## 5. Useful CLI Flags

All flags pass through `npm run bench:mac|linux|win -- <flags>`:

| Flag | Default | Purpose |
|---|---|---|
| `--check` | off | Run machine checks only (OS, browsers, GPU source, power, file permissions) |
| `--power` | off | Enable power watts via `sudo` (`powermetrics` on macOS, RAPL on Linux) |
| `--comments "<text>"` | none | Attach a note to the run (shown in Markdown Setup, JSON, and as the Playwright group title in the Export Monitor) |
| `--scenario <id>[,<id>…]` | all 22 | Run specific scenario(s); exits 2 with valid IDs if any name is mistyped |
| `--browsers <list>` | `all` | Comma-separated: `all`, `chrome`, `firefox`, `webkit`, `edge`, `chromium` |
| `--runs N` | `3` | Measured repetitions per scenario |
| `--warmup N` | `1` | Unrecorded warm-up runs per scenario |
| `--cooldown S` | `3` | Seconds to pause between runs/scenarios (plus wait for CPU `< --idle-cpu`) |
| `--aac auto\|native\|wasm` | `auto` | Force native WebCodecs AAC, `@mediabunny/aac-encoder` WASM, or auto |
| `--full-verify` | off (on for `--matrix`) | Decode every video frame and audio sample instead of head + tail |
| `--trace` | off | Save Chrome DevTools trace JSON files in `bench-results/traces/` |
| `--headless` | off | Run headless (GPU & hardware encoders may fall back to software) |
| `--report <path.md>` | `./bench-report-<os>-<time>.md` | Custom output path for the Markdown report |
| `--no-server` / `--no-build` | off | Skip `bench-server` or reuse existing `dist/` |
