# How to Read Benchmark Results

> **Docs:** [Overview](../README.md) · [What Benchmarks It Runs](./benchmarks.md) · [How Benchmarking Is Done](./how-it-works.md) · **How to Read Results** · [Real-Machine Findings](../FINDINGS.md)

Every automated run writes three outputs:
1. **Markdown report** (`bench-report-<mac|linux|win>-<timestamp>.md` in the folder you ran the command from) — the primary human-readable summary.
2. **Raw JSON & CSV** (`bench-results/run-<timestamp>.json|csv`) — every individual run plus median rows and full stage/encoder/system metadata.
3. **Export Monitor Dashboard** (`http://127.0.0.1:5199/`, backed by `bench-results/exports.jsonl`) — interactive time-series charts (CPU, GPU, memory, main-thread blocking, watts) with X-axis zoom/pan and side-by-side comparison.

---

## 1. Anatomy of a Markdown Report

1. **Verdict line:** `PASSED (N of N runs verified)` or `FAILED (…)` with browser, scenario, and skip counts. Any single failed, unverified, hidden-tab, slept, or overlapped run marks the report `FAILED` and exits with code `1`.
2. **Setup table:** OS, CPU, RAM, git commit/branch/dirty flag (`Code`), headed vs headless mode, GPU & Browser GPU probe sources (or why GPU is missing), **worst-case** Power & Thermal conditions across the whole suite, test clip sizes (MB + which browser generated them), AAC mode, and verification depth.
3. **Browsers table:** Exact version, engine, status (`ran` / `skipped` / `failed`), and `Cross-origin isolated` (`yes` is required for full WASM threading).
4. **Engines side by side:** Median `Total ms` across all browsers that ran (lower is faster).
5. **Per-browser sections:**
   - **Speed (median run per scenario)**
   - **Main thread and machine load (same median runs)**
   - **Scenarios with no passing run** & **Skipped** (with exact reasons)
6. **Every run:** Every individual repetition with its `Problem` column if anything disqualified it.
7. **Machine checks:** Pre-flight checks from `bench:mac|linux|win` (battery, Low Power Mode, localhost DNS, GPU probe check, file permissions).

---

## 2. Speed Table Columns

| Column | Meaning | How to interpret it |
|---|---|---|
| **Passed** | `passing / total` runs | Look for `3/3`. If `2/3`, check **Every run → Problem** to see why one run was dropped. |
| **Run in** | `worker` or `main` | Compare `export-*-worker` against `export-*-main` to measure worker benefit. |
| **Audio encoder** | `native-webcodecs`, `wasm-extension`, `mediabunny-pcm`, or `copy` | Critical for fair comparisons: Firefox (all OSes) and Linux Chrome use `wasm-extension` for AAC under `--aac auto`. |
| **Total ms** | Whole job time (`conversionMs`) of the **median run** | Lower is faster. Note: excludes `workerSpawnMs` (~50–70 ms), which is recorded separately in CSV/JSON (`wallMs`). |
| **Spread %** | `(max − min) ÷ median × 100` across passing runs | **< 5–10%:** stable measurement. **> 15–20%:** thermal throttling, power-plan shifting, or bimodal encoder behavior (check **Every run**). |
| **Encode wait ms** | Time awaiting `source.add()` + `finalize()` | `"pipelined"` for `Conversion` jobs. **Warning:** this is encoder back-pressure + Canvas2D raster/readback, *not* pure encoder busy time. A decode-bound job can show low `Encode wait ms` while the encoder is busy. |
| **× realtime** | `mediaDuration ÷ (Total ms / 1000)` | `> 1.0` means faster than real-time playback (`5.0×` = a 10 s clip finishes in 2 s). |
| **fps** | `outputFrames ÷ (Total ms / 1000)` | End-to-end pipeline throughput (not raw encoder fps). Empty (`—`) for audio-only jobs. |
| **Size MB** | Output file size | **Always read alongside Total ms.** Constant-QP encoders can write 10–15× larger files on noisy content than bitrate-targeted encoders (`FINDINGS.md` F7). |
| **Verified** | `yes`, `yes (software decode)`, or `no` | `yes (software decode)` means the output file is valid, but the browser's default (hardware) decoder failed on it and the software decoder succeeded. |

---

## 3. Main Thread & Machine Load Columns

All values come from the **same median run** shown in the Speed table (never mixed across runs).

| Column | Meaning | How to interpret it |
|---|---|---|
| **TBT ms** | Total Blocking Time (Chromium-only; `—` on Firefox/WebKit) | Often `0` even in main-thread mode because Mediabunny yields every frame. Non-zero TBT means genuine >50 ms freezes. |
| **Longest task ms** | Longest single main-thread task (Chromium-only) | Shows worst-case single UI stall during the job. |
| **Main-thread ms** | Chrome CDP `TaskDuration` over the job window (Chromium-only) | **Best metric for worker vs main-thread comparison in Chrome**, even when TBT is `0`. |
| **Frames > 50 ms** | Animation frames slower than 50 ms (visible UI jank) | **Best cross-engine jank metric** — works identically in Chrome, Firefox, and WebKit. |
| **CPU %** | Whole-machine CPU %, time-weighted (`0–100%`) | Includes the browser, OS, encoder services, and background apps. |
| **Browser CPU %** | Benchmark browser's process tree (`100%` = 1 full core) | Can exceed 100% (e.g., `450%` = 4.5 cores). Useful for spotting multi-threaded software encodes (VP9/AV1). |
| **Media Enc CPU %** | macOS `VTEncoderXPCService` CPU % (`100%` = 1 core) | Catches out-of-process macOS VideoToolbox work. E.g., `~10%` = hardware Media Engine; `~590%` = software fallback (seen on WebKit HEVC). |
| **GPU %** | Whole-machine GPU utilization (busiest engine) | Check Setup → **GPU source** to see which probe produced it. |
| **Browser GPU %** | This browser's own GPU share (Linux DRM fdinfo, Windows per-PID counters) | `—` on macOS (not exposed by the OS). High Browser GPU % on `pipe-*` / `export-*` vs low on `conv-*` signals heavy Canvas2D / readback work. |
| **CPU W / GPU W** | Average machine power (only with `--power`) | Multiply `(CPU W + GPU W) × (Total ms / 1000)` for rough energy in Joules. Compare only across browsers **on the same machine**. |
| **Browser Mem MB** | Peak real memory footprint (`phys_footprint` / PSS / Private bytes; RSS fallback) | Avoids RSS shared-memory over-counting. Watch for memory sticking high across subsequent scenarios (e.g., after 4K). |

---

## 4. Rules for Fair Comparisons

### Comparing Browsers on the Same Machine (Most Reliable)
- Every browser converts **byte-identical fixtures** generated in the same run.
- Check **Audio encoder**: if one browser used `native-webcodecs` and another used `wasm-extension` on an AAC scenario, factor that in (or re-run with `--aac wasm`).
- Check **Size MB**: a browser writing a 95 MB constant-QP file is doing very different work from one writing a 7 MB bitrate-capped file.
- Use **Frames > 50 ms** (not TBT) to compare UI jank across Chrome, Firefox, and WebKit.

### Comparing Across Operating Systems (Mac vs Linux vs Windows)
- **Check Setup → Test clips:** Verify the generated fixture sizes (MB) are comparable across reports. (Runs before the pinned-bitrate fix had ~110 MB `camera_1080p30` on Mac/Windows vs ~7 MB on Linux.)
- **Check Setup → Power source & Thermal:** Any battery run, Low Power Mode, thermal warning, or high `Spread %` indicates throttling.
- **Do not compare watts across OSes:** macOS `powermetrics` reports CPU + GPU separately, while Linux RAPL `intel-rapl:0` reports the whole Intel CPU package (which includes the integrated GPU). Also note `powermetrics` itself adds ~15–20% whole-machine CPU load — use runs **without `--power`** for pure speed comparisons.
- **Short jobs (< 1 s):** Audio-only (`conv-audio-wav`, `conv-audio-flac`) and remux (`conv-mp4-mkv-copy`) jobs finish in 40–300 ms and capture only 1–2 OS samples (`sysSamples` in CSV). Trust their `Total ms`, not their `CPU %` / `GPU %`.

---

## 5. Digging Deeper (CSV, JSON & Dashboard)

When a summary table raises a question:
- **Stage breakdown (CSV/JSON):** Inspect `setupMs`, `decodeWaitMs`, `compositeMs`, `videoEncodeWaitMs`, `audioDecodeMixMs`, `audioEncodeWaitMs`, `finalizeMs`, `workerSpawnMs`, `wallMs`, `encLatencyAvgMs`, `encLatencyP95Ms`, and `encoderSpanMs`.
- **Sample quality (CSV/JSON):** Check `sysSamples`, `sysWindowMs`, `tabHiddenMs`, `suspendedMs`, `overlappingJobs`, and `overlapWith`.
- **Live & historical charts (Dashboard):** Start `npm run bench:server`, open `http://127.0.0.1:5199/`, tick **Include automated runs**, click any run for full time-series charts, or select 2–4 runs and click **Compare**. Drag across any chart to zoom in on a time slice; double-click to reset.
