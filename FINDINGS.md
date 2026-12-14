# Benchmark findings

What the benchmark runs on real machines showed, 2026-11-20 to 2026-12-09.

- Every measured number below is copied from a benchmark report, and each finding names its report.
- Ratios, differences and energies (watts × time) are **computed** from those numbers, and are marked so (×, ≈, "computed").
- The "Earlier findings" section comes from `CLAUDE.md`, not from these reports.
- Times are the **median run** (Total ms) unless a row says otherwise.
- **Status** says how sure each finding is:
  - **Confirmed**: measured directly, and repeated across runs or machines.
  - **Likely**: the data points one way, but one factor isn't separated.
  - **Open**: seen, cause not known.

## Machines and reports

| Label | Machine | Browsers |
|---|---|---|
| **Mac** | Apple M3 Pro, 11 threads, 18 GB, macOS 27.2.0 | Chrome 158.0.8127.108, Firefox 159.0 (Playwright), WebKit 27.2 (Playwright) |
| **Linux A** | Intel i7-11850H, 16 threads, 15 GB, Linux 7.0.0-43 | Chrome 148.0.7778.96, Firefox 159.0 |
| **Linux B** | Intel i7-11850H, 16 threads, 15 GB, Linux 7.0.0-43 (a different laptop from Linux A) | Chrome 158.0.8127.107, Firefox 159.0 |
| **Windows** | Intel i7-11850H, 16 threads, 16 GB, Windows 10.0.26200 | Chrome 158.0.8127.108, Firefox 159.0 |

Linux A, Linux B and Windows are three different laptops with the same CPU model. The user who ran them confirmed this; the reports alone don't show it (2026-12-09).

| Report | Machine | Code | Scope | Result |
|---|---|---|---|---|
| `bench-report-linux-2026-12-07T12-46-43.md` | Linux A | 55c918c | all scenarios, Chrome + Firefox | PASSED 120/120 |
| `bench-report-win-2026-12-08T07-59-52.md` | Windows | 55c918c | all scenarios, Chrome + Firefox | FAILED 1/126 (sleep, see F14) |
| `bench-report-mac-2026-12-08T10-53-04.md` | Mac | 55c918c, "with uncommitted changes" | all scenarios, Chrome + Firefox + WebKit | PASSED 195/195 |
| `bench-report-mac-2026-12-08T13-26-36.md` | Mac | 55c918c, "with uncommitted changes" | `export-h264-worker`, `--power` | PASSED 9/9 |
| `bench-report-linux-2026-12-09T06-31-56.md` | Linux B | 55c918c | `export-h264-worker`, `--power` | PASSED 6/6 |
| `bench-report-linux-2026-12-09T06-47-55.md` | Linux B | 55c918c | meant 3 scenarios, ran 1 (see F16) | PASSED 6/6 |
| `bench-report-linux-2026-12-09T07-14-00.md` | Linux B | 9fd0626 | `export-h264-worker`, `-sw`, `-hw` | PASSED 12/12, hw skipped |
| `bench-report-linux-2026-12-09T07-30-39.md` | Linux B | 9fd0626 | Chrome only: `conv-h264-h264-mp4`, `pipe-h264-h264-mp4` | PASSED 6/6 |

**Where the reports are:**
- The reports are git-ignored (`bench-report-*.md`), so they aren't committed. For verification they're collected in `findings-reports/` in this folder (git-ignored too).
- Present there:
  - `bench-report-mac-2026-12-08T10-53-04.md`
  - `bench-report-mac-2026-12-08T13-26-36.md`
  - `bench-report-linux-2026-12-09T07-30-39.md`
- The other five are on the laptops that ran them, in the project folder (the report is written where the command was run). Each also has raw data in `bench-results/run-<same timestamp>.json|csv` there.

Findings from the November runs are recorded where they were fixed, in `CLAUDE.md`. They are summarised at the end of this file.

---

## Browser and encoder behaviour

### F1. Chrome 158 on Linux and Windows: H.264 export through a canvas takes about 2.9–3.3× as long as the no-canvas conversion. Status: Likely

The same H.264 encode, measured three ways:

| Chrome, H.264 1080p | Linux A, Chrome 148 | Linux B, Chrome 158 | Windows, Chrome 158 | Mac, Chrome 158 |
|---|---:|---:|---:|---:|
| `conv-h264-h264-mp4` (Mediabunny `Conversion`, no canvas) | 5063 | **2435** | 2154 | 1939 |
| `pipe-h264-h264-mp4` (manual pipeline, frames drawn on a canvas) | 2669 | 4501 | 5916 | 1757 |
| `export-h264-worker` (timeline drawn on a canvas) | 2599 | **6981** | 7088 | 1775 |

- **On Linux B, the canvas path is the slow part.**
  - Without a canvas the job takes 2435 ms, with GPU at 11.7%.
  - Through a canvas it takes 4501 ms, with GPU at 78.2%.
  - Source: `bench-report-linux-2026-12-09T07-30-39.md`.
- **The no-canvas job didn't get slower.** It does decode + encode with no canvas, and it is about 2.1× faster (computed) on Linux B (2435 ms) than on Linux A (5063 ms).
  - Both laptops encode in software (F2).
  - Its GPU use differs, 59.7% on Linux A against 11.7% on Linux B, so the decode path may differ too. This shows the encoder isn't the bottleneck. It doesn't isolate encoder speed.
- **Computed ratios:**
  - Linux B: export / conversion = 6981 / 2435 ≈ 2.9×; pipeline / conversion = 4501 / 2435 ≈ 1.8×.
  - Windows: 7088 / 2154 ≈ 3.3×.
  - Linux B export against Linux A export: 6981 / 2599 ≈ 2.7×.
- **Encode wait includes the canvas cost.** On Linux B it is 5997 of 6981 ms (`bench-report-linux-2026-12-09T07-14-00.md`).
  - Encode wait counts canvas raster and the canvas → VideoFrame readback, which happen inside `CanvasSource.add()` (README, *Measurement caveats*).
- **Windows Chrome 158 shows the same pattern:** conversion 2154 ms against export 7088 ms.
  - This is weaker evidence: Windows Chrome may use a hardware encoder by default.
- **Mac Chrome 158 is not affected.**
- **Why it is only Likely:** Chrome 148 and 158 were measured on different laptops, so Chrome version and machine are not separated.
  - Proof needs Linux A re-run once its Chrome updates to 158.
  - If its `export-h264-worker` goes from 2599 ms to about 7000 ms, the Chrome version is the cause.
- **Consequence for H.264:**
  - On Linux A (Chrome 148), `Conversion` was slower than the manual pipeline: 5063 against 2669 ms. VP9 was the same: 5178 against 2468 ms.
  - On Linux B and Windows (Chrome 158), H.264 `Conversion` is faster: 2435 against 4501 ms, and 2154 against 5916 ms.
  - On Windows, VP9 `Conversion` is still slower: 10833 against 5360 ms. Linux B has no VP9 data.
  - Which engine is faster depends on browser version and codec.

### F2. Chrome and Firefox on Linux have no hardware H.264 encoder; the default export is software. Status: Confirmed

- On both Linux laptops, `export-h264-hw` is skipped in both browsers: "no hardware avc encoder at 1920×1080 in this browser".
  - The check is `canEncodeVideoAs` in `src/bench/harness.js`, which calls Mediabunny `canEncodeVideo` with `hardwareAcceleration: 'prefer-hardware'`.
  - Sources: `bench-report-linux-2026-12-07T12-46-43.md`, `bench-report-linux-2026-12-09T07-14-00.md`.
- The default export and the software-only export take the same time on Linux B:

  | | `export-h264-worker` (default) | `export-h264-sw` (software requested) |
  |---|---:|---:|
  | Chrome | 6981 ms | 6982 ms |
  | Firefox | 8129 ms | 8177 ms |

- Chrome on Linux only encodes on the GPU through VA-API, which is off by default. That is general knowledge about Chrome, not something these runs measured.
- `export-h264-hw` does run in Chrome on Windows and Mac, and in Firefox on Mac.

### F3. Firefox's VP9 and AV1 jobs take about 4.9–25.6× as long as Chrome's (computed). Status: Confirmed

| Scenario | Mac Chrome / Firefox | Linux A Chrome / Firefox | Windows Chrome / Firefox |
|---|---|---|---|
| `conv-h264-vp9-webm` | 1572 / 15936 | 5178 / 25472 | 10833 / 55643 |
| `conv-h264-av1-mp4` | 2306 / 29966 | 5778 / 47157 | 10109 / 103000 |
| `export-vp9-worker` | 1785 / 15676 | 2701 / 25879 | 10590 / 114767 |
| `conv-camera-vp9-webm` | 3577 / 88777 | 4723 / 52652 | 11853 / 303417 |

- Every run in this table verified.
- Firefox's H.264 encodes are much closer to Chrome's:
  - `conv-h264-h264-mp4`: Mac 1939 / 2957, Linux A 5063 / 5939.
  - Windows 2154 / 15460 is the exception.

### F4. Firefox's effects-timeline export is slow on every OS. Status: Confirmed (timing); cause Likely

| | `export-h264-worker` | `export-effects-worker` | Effects cost |
|---|---:|---:|---:|
| Mac Firefox | 3436 | 12968 | +9532 |
| Linux A Firefox | 9494 | 18955 | +9461 |
| Windows Firefox | 26989 | 73626 | +46637 |
| Mac Chrome | 1775 | 1754 | ≈ 0 |
| Linux A Chrome | 2599 | 3242 | +643 |

- Firefox's encode wait stays small (Mac: 516 ms, then 480 ms with effects). So the extra time is outside encoding, most likely in drawing the effects.
- The effects timeline uses five effects: a vintage filter, a cross dissolve, an animated sticker, a lower third and a cinematic adjustment layer (`bench/scenarios.mjs`).
  - These runs don't show which one costs the time.
  - `npm run bench:fx` measures each effect on its own, but it hasn't been run in Firefox.

### F5. On Linux and Windows, Firefox's main-thread mode makes the UI stutter; worker mode doesn't. Status: Confirmed

The table shows frames > 50 ms in the median run, worker against main-thread mode:

| | export-h264 worker / main | export-effects worker / main | export-camera worker / main |
|---|---|---|---|
| Firefox Linux A | 0 / 79 | 0 / 229 | 0 / 109 |
| Firefox Windows | 2 / 205 | 2 / 135 | 2 / 239 |
| Firefox Mac | 0 / 0 | 0 / 40 | 0 / 0 |
| Chrome Linux A | 0 / 0 | 0 / 0 | 0 / 0 |
| Chrome Windows | 0 / 0 | 7 / 4 | 4 / 3 |
| Chrome Mac | 0 / 0 | 0 / 0 | 0 / 0 |

- On the Mac, Firefox stutters much less: 0, 40 and 0 frames in main-thread mode.
- Firefox reports no TBT, because it has no Long Tasks API. Frames > 50 ms is the cross-engine measure.

### F6. WebKit on macOS: fast conversions, slower exports, very slow HEVC. Status: Confirmed (observation)

Source: `bench-report-mac-2026-12-08T10-53-04.md`.

| Scenario | Chrome | WebKit |
|---|---:|---:|
| `conv-camera-vp9-webm` | 3577 | **1717** |
| `conv-h264-h264-mp4` | 1939 | **1645** |
| `export-h264-worker` | **1775** | 3608 |
| `conv-h264-hevc-mp4` | **2093** | 44263 |

- **Slower exports:** WebKit's export time is mostly encode wait (3361 of 3608 ms). That is consistent with a canvas cost like F1, but not proven.
- **Very slow HEVC:** during WebKit's HEVC conversion, WebKit itself used only 6.7% CPU while the whole machine was at 59.5%. Checking `mediaEncoderCpuPct` in the raw JSON (`bench-results/run-2026-12-08T10-53-04.json`) confirmed that macOS's `VTEncoderXPCService` averaged **591.5% CPU** (max 650%, ~6 cores) — i.e., software HEVC encoding inside VideoToolbox. `Media Enc CPU %` is now shown directly in the Markdown report.

### F7. The same Quality setting gives very different file sizes. Status: Confirmed

| Output, MB | Chrome Mac | Chrome Windows | Chrome Linux A | Firefox Mac |
|---|---:|---:|---:|---:|
| `export-camera-worker` | 94.32 | 117.59 | 7.37 | 24.91 |
| `conv-camera-h264-mp4` | 97.39 | 123.48 | 7.34 | 24.37 |
| `export-h264-worker` | 4.38 | 5.66 | 7.46 | 12.2 |

- Mediabunny tries constant-quantizer rate control first and falls back to bitrate.
- Encoders that accept a quantizer write sizes that depend on content, so the noisy camera clip grows a lot (`CLAUDE.md`, *Output sizes differ across machines*).
- Compare speed with file size in mind.

### F8. AV1 files fail the default decoder on Linux A; the software decoder reads them. Status: Confirmed

- In `bench-report-linux-2026-12-07T12-46-43.md`, every `conv-h264-av1-mp4` run in Chrome and Firefox is "yes (software decode)".
- The browser's default (often hardware) decoder failed, and the retry with `hardwareAcceleration: 'prefer-software'` read the file.
- The files are good; the default decoder on that laptop is the problem.
- This was first seen 2026-11-20 as outright failures, before the retry existed.

## Machine behaviour

### F9. On Windows, Firefox takes about 2.2–3.4× as long as on the Linux laptops (computed), on the same CPU model. Status: Open

| Firefox | Linux A | Linux B | Windows |
|---|---:|---:|---:|
| `conv-h264-av1-mp4` (browser CPU %) | 47157 (442.8) | — | 103000 (446.3) |
| `export-h264-worker` | 9494 | 8129 | 26989 |
| `conv-audio-wav` | 101 | — | 341 |

- For AV1, Firefox used the same CPU share on both machines and took 2.2× as long on Windows. That fits a lower CPU clock: Windows power mode, a power limit, or heat. But the clock isn't measured, so the cause is open.
- The report's "Thermal: no warnings" on Windows means only that Windows reported no thermal warning; it doesn't read temperature.
- **Windows Chrome is slower too.** On its canvas jobs, F1 may explain it. But its no-canvas jobs are also slower than on Linux A: VP9 conversion 10833 against 5178 ms, and AV1 10109 against 5778 ms. So F1 doesn't explain all of it.
- To test: re-run Windows with Settings → System → Power & battery → Power mode → Best performance, on AC.

### F10. Long Firefox runs on Windows slow down from run to run, and Chrome on Windows jumps between two speeds. Status: Open

- Firefox `export-vp9-worker` runs:
  - total: 53441, 114767, 137407 ms;
  - browser CPU: 394.7, 374.7, 367.4%;
  - encode wait: 23698, 82160, 103544 ms.
- Same CPU use but up to 2.6× the time fits a CPU slowing itself down under sustained load. Not proven.
- Chrome on Windows has a fast mode and a slow mode:
  - `conv-h264-vp9-webm`: 11789, 5929, 10833 ms;
  - `export-vp9-worker`: 10590, 6537, 10835 ms;
  - `export-h264-sw`: 6528, 10172, 10090 ms.
- Source: `bench-report-win-2026-12-08T07-59-52.md`.

### F11. Memory and stutter during 4K exports. Status: Confirmed (observation)

- **Windows Chrome:**
  - Browser memory was 7232 MB during `export-h264-4k-worker` and stayed at 7821–7944 MB through the next three scenarios.
  - It dropped to 2306 MB at `export-camera-main`.
  - The 4K worker export had 117, 124 and 130 frames > 50 ms, so the UI stuttered even though the job ran in a worker.
- **Linux A Firefox:** memory rose from 1338 MB (first scenario) to 5446 MB (4K export), then stayed at 2842–3223 MB.
- **Linux A Chrome:** 1129–1584 MB throughout.
- The column is the job's peak `browserRssMB`, from `bench/report-md.mjs`. How that is measured differs per OS (`bench-server/server.mjs`).

### F12. Energy per export. Status: Confirmed (numbers); compare across OSes with care

Energy = average watts × median time, for `export-h264-worker`:

| | Time | CPU W | GPU W | Energy |
|---|---:|---:|---:|---:|
| Mac Chrome | 1784 ms | 9.89 | 2.2 | ≈ 21.6 J |
| Mac WebKit | 3665 ms | 6.26 | 0.31 | ≈ 24.1 J |
| Mac Firefox | 4672 ms | 18.11 | 0.22 | ≈ 85.6 J |
| Linux B Chrome | 7032 ms | 17.99 | — | ≈ 126.5 J (CPU package only) |
| Linux B Firefox | 8316 ms | 41.33 | — | ≈ 343.7 J (CPU package only) |

- Sources: `bench-report-mac-2026-12-08T13-26-36.md`, `bench-report-linux-2026-12-09T06-31-56.md`.
- **What these energies are:**
  - Average power of the whole CPU (and GPU on the Mac) during the job, times job time.
  - It includes everything else running on the machine. It is not the browser's own energy.
- **Different meters:**
  - macOS: `powermetrics` "CPU Power" and "GPU Power".
  - Linux: RAPL `intel-rapl:0`, the whole CPU package. On Intel laptop chips the package includes the integrated GPU.
  - So compare browsers on one machine, not one OS against another.
- **Overhead:** `powermetrics` adds load of its own. Mac Chrome's whole-machine CPU was 58.6% with `--power`, against 39.4% for the same scenario without it. Use runs without `--power` for speed comparisons.
- **Windows:** no power reading. `--power` has no effect on Windows, because only NVIDIA `power.draw` is read there. In the Windows report, CPU W and GPU W are empty for every run.

## Benchmark tooling (verified or fixed)

### F13. The measurement sources work on real hardware. Status: Confirmed

| Source | Seen working in |
|---|---|
| Linux GPU: Intel RC6 residency (whole GPU) + DRM fdinfo per process (i915) | Linux A 2026-12-07 (copy job 10.7% GPU; Chrome export scenarios 81.4–86.6%) and Linux B (Chrome `export-h264-worker` 80.0–82.0% in every run) |
| Windows GPU: `Get-Counter` GPU Engine counters, per process | Windows 2026-12-08: 403 instances, about 1164 ms per read |
| macOS GPU: `ioreg` (whole GPU) | Mac 2026-12-08 |
| Linux CPU power: RAPL with `--power` (sudo) | Linux B 2026-12-09 |
| macOS power: `powermetrics` with `--power` (sudo) | Mac 2026-12-08 |

Not yet seen on real hardware:
- Linux GPU readers for NVIDIA, AMD and Intel `xe`;
- the Windows CIM fallback (used when `Get-Counter` returns nothing).

### F14. Runs the machine slept through are caught. Status: Confirmed

- In `bench-report-win-2026-12-08T07-59-52.md`, Firefox `conv-camera-vp9-webm` run 2 took 860513 ms. It was failed with "the machine slept (or the runner stalled) for 564 s during the job".
- 860513 − 564000 ≈ 296.5 s, close to the other two runs (303417 and 307019 ms). So the job was paused, not slow.
- It was left out of the median (2/3 passed), and the report's Result is FAILED (1 of 126 runs). A FAILED result is what makes the runner exit 1 (`exitCode` in `bench/summary.mjs`).
- Before this check (2026-11-24), a sleep like this became a 1838 s "result".

### F15. No overlapping jobs in the Windows run on the fixed code. Status: Likely fixed

- On 2026-11-24, 19 Windows Chrome runs in a row were flagged "overlapped" for about 180 s (the session timeout), with the other job unknown.
- On 2026-12-08, code 55c918c, which stops leftover sessions before each run (`clearStaleSessions` in `bench/run.mjs`), shows 0 overlapped runs in 126.
- It's not proven that the cleanup did it: the leftover session may simply not have happened again.
- The runner logs `stopping a session left open on the bench-server` when it stops one. Search the run's terminal output for that line.

### F16. A mistyped `--scenario` name was dropped silently. Status: Fixed in 9fd0626

- `bench-report-linux-2026-12-09T06-47-55.md` was run with `--scenario export-h264-worker,export-h264-worker-sw,export-h264-worker-hw`.
- The last two names don't exist; the right ones are `export-h264-sw` and `export-h264-hw`. They were ignored without a message, so only 1 of 3 scenarios ran.
- `bench/run.mjs` now stops before starting anything, lists the valid names, and exits 2.

### F17. `--power` was ignored when a bench-server without power was already running. Status: Fixed

- On the Mac, a plain `bench-server` was already running. `npm run bench:mac -- --power` printed `⚠ --power ignored: the running server has no powermetrics` and went on without watts.
- Now `bench/bench-os.mjs` fails fast when `--power` is requested against a running server without `powermetrics` (macOS) or root/RAPL (Linux), telling you to stop it first or run without `--power`.

### F18. Machine setup problems the checks catch. Status: Confirmed

- **`bench-results/exports.jsonl` owned by root** after an older sudo run. The server couldn't save records (EACCES), so the jobs from `bench-report-mac-2026-12-08T10-53-04.md` are not in the dashboard history.
  - The machine check warns about it.
  - Fixed on the Mac by replacing it with an identical copy owned by the user.
  - In the later Mac `--power` run, which ran the server as root, the file stayed user-owned and grew from 698 KB to 853 KB, so records were saved. These sizes come from `ls -l` on the Mac, not from a report.
  - The server is meant to give files it *creates* back to the user (`CLAUDE.md`, `--power`). That wasn't tested here, because the file already existed.
- **On Linux A, `localhost` resolved to public addresses** (202.0.112.248, 121.244.182.230).
  - The scripts use 127.0.0.1, so runs work; the check warns.
  - Linux B resolves it correctly.

---

## Earlier findings (2026-11-18 to 2026-11-24, fixed; details in `CLAUDE.md`)

- **Phantom sessions (2026-11-20, Windows):** a late session start flagged every run for 180 s as "overlapped". Fixed by ignoring sessions the page never used, and waiting 15 s for the start.
- **`export-h264-hw` failed where no hardware encoder exists (2026-11-20).** Now it's skipped after a capability check with the hardware preference (commit 9007496).
- **Lost page (2026-11-24, Windows Firefox):** "Execution context was destroyed" during `export-h264-worker` failed the whole browser. The runner now records one failed run and reopens the app, at most 2 times per browser.
  - Cause unknown, and not seen since.
  - The recovery has only been tested with an injected fault.
- **The laptop slept during a run (2026-11-24, Windows Firefox):** 1838 s instead of about 57 s. Now caught (F14).
- **Native AAC vs WASM AAC (2026-11-18, macOS Chrome):** about 47 kb/s against about 194 kb/s for the same requested quality.
- **WebKit worker jobs:** every second worker job failed because a 304 response had no COOP/COEP headers. Fixed (`isolationOnEveryResponse` in `vite.config.js`). All WebKit worker jobs passed in `bench-report-mac-2026-12-08T10-53-04.md`.

## Open questions

1. **F1:** Chrome version or laptop? Re-run Linux A after its Chrome updates to 158.
2. **F9, F10:** Windows CPU clock? Re-run with Power mode set to Best performance, or add a CPU clock reading to the bench-server (not built).
3. **F11:** why Windows Chrome stutters during a 4K export even in worker mode.
4. Cause of the 2026-11-24 lost page.
