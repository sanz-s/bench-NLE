# How Benchmarking Is Done

> **Docs:** [Overview](../README.md) · [What Benchmarks It Runs](./benchmarks.md) · **How Benchmarking Is Done** · [How to Read Results](./reading-results.md) · [Real-Machine Findings](../FINDINGS.md)

This page explains the architecture, measurement boundaries, OS-level probes, and validity guards that make the benchmark reproducible and trustworthy.

---

## 1. End-to-End Execution Flow

```text
npm run bench:<mac|linux|win>   (bench/bench-os.mjs)
  1. Runs machine checks (OS, localhost DNS, Node, browsers, display, AC/battery, GPU/power probes)
  2. Starts bench-server on 127.0.0.1:5199 (or reuses a compatible one; fails fast on --power mismatch)
  3. Builds production bundle (`vite build`)
  4. Launches bench/run.mjs
       ├── Serves dist/ via `vite preview --host 127.0.0.1` (COOP/COEP on every response incl. 304)
       ├── Launches each browser via Playwright (`host: '127.0.0.1'`)
       ├── Opens /?bench=1, verifies crossOriginIsolated, passes browser PID to bench-server
       ├── Runs main-thread probe self-test (3 × 120 ms injected busy loops)
       ├── Generates each fixture once in the first browser → imports identical bytes into others
       └── For each scenario:
             ├── Capability check at scenario's exact output resolution + hardwareAcceleration
             ├── Cooldown (3 s + wait until system CPU < 25%)
             ├── Warm-up run(s) (unrecorded)
             └── N measured runs:
                   clearStaleSessions() → page.evaluate() → jobRunner.runAndReport()
                     ├── POST /sessions (closes idle baseline BEFORE job starts)
                     ├── __nleBenchGate('job-start') → CDP Performance.getMetrics snapshot #1
                     ├── startMainThreadWindow() + startVisibilityWatch() + startPageMemoryProbe()
                     ├── executeJob() in fresh Web Worker (or main thread)
                     ├── Freeze main-thread window (drain 150 ms for trailing PerformanceObserver entries)
                     ├── POST /sessions/:id/mark { name: 'job-end' } → final forced OS sample, freeze sampling
                     ├── __nleBenchGate('job-end') → CDP Performance.getMetrics snapshot #2
                     ├── Stop memory probe & session (BEFORE verification so verification never pollutes load)
                     ├── verifyOutput() (re-probe + decode head/tail or full file)
                     └── POST /sessions/:id/report (persists record + time series to exports.jsonl)
  5. Writes Markdown report + raw JSON & CSV (stripping home directory paths via withoutHome)
  6. Stops the bench-server it started; exits 1 if any run failed
```

---

## 2. In-App Timing & Stage Instrumentation

All media work runs through `src/media/jobs.js` (either in a fresh per-job Web Worker `src/workers/media.worker.js` or on the main thread):

- **Worker spawn (`workerSpawnMs`):** Measured in `jobRunner.js` from `new Worker(...)` until the worker posts `{ type: 'ready' }`. Tracked separately from `conversionMs` (`timings.total`) and included in `wallMs`.
- **Stage timers (`exportProject` & manual `pipeline`):**
  - `setup`: Output format + canvas/source creation + `output.start()`.
  - `decodeWait`: Time awaiting video frames from `VideoReader` (`CanvasSink`).
  - `composite`: Time submitting 2D canvas draw commands in `drawFrame()`.
  - `videoEncodeWait` / `audioEncodeWait`: Time awaiting `CanvasSource.add()` / `AudioSampleSource.add()` (encoder queue back-pressure + canvas raster/readback).
  - `audioDecodeMix`: Audio decoding, linear resampling, gain/fade mixing, and planar packing.
  - `finalize`: `output.finalize()` flush.
- **Encoder probe (`EncoderProbe`):** Hooks Mediabunny's `onEncodedPacket` and `onEncoderConfig` callbacks to measure per-frame submit-to-packet latency (`avg`, `p95`, `max`) and `encoderSpan` (first video submit → last video packet).
- **Mediabunny `Conversion` jobs:** Decode and encode are pipelined internally, so only `setup`, `timeToFirstProgress`, and `total` are recorded (`encodeWaitMs` is `null` / `"pipelined"`).
- **AAC encoder selection (`src/media/extensions.js`):** Mediabunny tries custom encoders before native WebCodecs, so `@mediabunny/aac-encoder` is **not** registered globally. `prepareAacEncoder(mode, config)` checks `AudioEncoder.isConfigSupported` for the job's exact sample rate and channel count, registering WASM only when `mode === 'wasm'` or `mode === 'auto'` with no native support. Each report records `audioEncoder.impl`.

---

## 3. Main-Thread Blocking & UI Jank Probes

Three complementary probes run during each job:

1. **Cross-engine rAF frame gaps (`src/bench/mainThread.js`):** Runs a `requestAnimationFrame` loop over `[start, end]` and counts frames exceeding 50 ms (`rafGapsOver50ms`, including any trailing stall `end - last > 50 ms`). Works identically in Chrome, Firefox, and WebKit.
2. **Long Tasks & LoAF (`PerformanceObserver`, Chromium-only):** Records `longtask` and `long-animation-frame` entries. At job end, the `[start, end]` window is frozen and drained for 150 ms so trailing observer entries arrive. Tasks straddling `start` or `end` are clamped to `[start, end]`. On Firefox/WebKit (no Long Tasks API), values are reported as `null` (`—`), never `0`.
3. **CDP `Performance.getMetrics` deltas (Chromium-only):** Snapshotted via `__nleBenchGate('job-start')` and `__nleBenchGate('job-end')`, giving `TaskDuration`, `ScriptDuration`, `LayoutDuration`, and `RecalcStyleDuration` strictly over the job window (excluding session setup and output verification).

At startup, `bench/run.mjs` runs `selfTestMainThread()` (3 × 120 ms busy loops) to verify the probe reports ~3 long tasks and ~210 ms TBT.

---

## 4. Machine Resource Sampling (`bench-server/`)

The NLE itself is 100% client-side. `bench-server/server.mjs` is an optional local-only HTTP server (`127.0.0.1:5199`) that samples system and browser-process resources every 500 ms.

### Process Attribution (Which Processes Count as "the Browser")
1. **`playwright-pid`:** Playwright passes the launched browser PID; its full process tree is tracked. On macOS, Playwright WebKit's launchd-parented `com.apple.WebKit.*.Development` XPC services are automatically added (`tree+playwright-webkit`). On Linux, Firefox's renamed children (`Web Content`, etc.) are preserved while extension native-messaging hosts and `crashpad` are dropped.
2. **`socket` (editor exports):** The Vite `/bench-api` bridge forwards the browser socket's peer port (`x-bench-peer-port`), and the server resolves its owning process (`lsof` on macOS, `/proc/net/tcp` + fd scan on Linux, `Get-NetTCPConnection` on Windows) and walks up to the browser root.
3. **`name-match`:** Fallback matching executable basenames (`BROWSER_EXE_RE`), never full command lines.

### Per-OS Probes

| Metric | macOS | Linux | Windows |
|---|---|---|---|
| **System CPU %** | `os.cpus()` tick deltas | `os.cpus()` tick deltas | `os.cpus()` tick deltas |
| **Browser CPU %** | Native C helper `bench-server/native/procstat.c` (`proc_pid_rusage`, ns precision, ~2–3% of 1 core; `ps` fallback) | `/proc/<pid>/stat` (`utime + stime`, clock-tick precision) | Long-lived PowerShell `Win32_Process` loop (`KernelModeTime + UserModeTime`); forced `job-end` waits for a fresh reading so `dt > 0` |
| **Browser Memory** | `phys_footprint` via `procstat` (real footprint incl. IOSurface) + RSS | `/proc/<pid>/smaps_rollup` PSS (every 4th sample + awaited on `job-end`) + RSS | `PrivatePageCount` + GPU process memory + WorkingSet |
| **Whole-Machine GPU %** | `ioreg -c IOAccelerator` (busiest GPU; excludes Media Engine) | First working: `nvidia-smi` → AMD `gpu_busy_percent` → Intel RC6 / xe `gtidle` residency → DRM fdinfo sum | Long-lived PowerShell `\GPU Engine(*)` `Get-Counter` (auto-switches to language-independent CIM after 2 empty reads); pre-job readings (`gpuAt < sess.start`) are masked |
| **Browser GPU %** | Unavailable (macOS 26 reports `0` in `powermetrics --show-process-gpu`) | `/proc/<pid>/fdinfo` DRM client usage stats (deduped by `drm-pdev` + `drm-client-id`) | Per-PID `\GPU Engine(*)` counters |
| **Out-of-process Media CPU** | `VTEncoderXPCService` / `VTDecoderXPCService` tracked separately (`mediaEncoderCpuPct`) | — | — |
| **Power (W)** | `sudo … --powermetrics` (CPU W, GPU W, GPU MHz, E/P CPU clusters) | `sudo` RAPL `/sys/class/powercap/intel-rapl:0/energy_uj` (CPU package W) | NVIDIA `power.draw` only (background refresh) |

### Sampling Window & Time-Weighted Averaging
- Opening a session runs `await sample()` **before** registering the session, so pre-job CPU deltas close the ~2 s idle `baseline` and never leak into the job.
- `job-end` triggers one final forced sample (`sample(true)`) and closes sampling immediately, so verification and reporting never dilute job averages.
- Every sample records its exact interval `dtMs`, and summary averages are **time-weighted** (`Σ(v × dtMs) / Σ(dtMs)`), so a short 40 ms tail sample is never weighted equally with a 500 ms tick.

---

## 5. Output Verification & Run Validity Guards

### Output Verification (`verifyOutput` + `decodeCheck`)
Every completed output is re-opened with Mediabunny and checked for:
- Expected video/audio tracks present, matching container MIME, video/audio codecs, width × height, frame rate (±2%), sample rate (respecting codec-forced rates like Opus 48 kHz), and channel count.
- **Per-track duration:** Video within ±1 frame; audio within codec-specific priming + padding slack (`AUDIO_SLACK`, e.g., AAC 2112 + 2048 samples).
- **Real decoding:** By default (`head+tail`), decodes the first 3 video frames, the **last video frame**, the first 3 audio samples, and the **final 0.25 s of audio** (catching truncated files). `--matrix` and `--full-verify` decode every frame and sample.
- **Hardware-decoder fallback:** If the browser's default video decoder throws, verification retries with `hardwareAcceleration: 'prefer-software'` and records `yes (software decode)`.

### Disqualification & Median Selection (`bench/summary.mjs`)
A run is **failed** (excluded from the median, and causes the runner to exit `1`) if any of the following occurred:
- `status !== 'done'` (error or cancel)
- `verified !== true`
- `tabHiddenMs > 0` (tab was backgrounded/throttled during the job)
- `suspendedMs > 0` (a 1 s wall-clock heartbeat detected a >10 s machine sleep or runner stall)
- `overlappingJobs > 0` (another claimed session ran concurrently; phantom sessions never claimed by a page are ignored and dropped)

From the remaining passing runs, `medianRow()` selects **one real run** (the run with the median `conversionMs`), never a synthetic column-by-column mix, and computes `spreadPct = (max − min) / median × 100`.

### Cross-Origin Isolation & Local Security
- `vite.config.js` attaches `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` to **every** response including `304 Not Modified` (required for SharedArrayBuffer WASM threads and WebKit worker revalidation).
- `bench-server` binds strictly to `127.0.0.1`, enforces localhost `Host`/`Origin` headers (403 otherwise), caps request bodies at 16 MB (413), and strips user home directory paths from all JSON/CSV/Markdown outputs via `withoutHome()`.
