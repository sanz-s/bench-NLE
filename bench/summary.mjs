/**
 * Pure result-summary logic for bench/run.mjs (unit-tested in bench/summary.test.mjs):
 *  - the median row is the real median run, chosen ONLY from runs that finished (status 'done'), passed output
 *    verification, ran in a visible tab and didn't overlap another job
 *  - a run "fails" when it errored, was canceled, failed verification, ran hidden, slept or overlapped another job
 *  - the process exit code is non-zero when any run failed (skipped scenarios are listed, not failures)
 */
import { homedir } from 'node:os'

export const median = (xs) => {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

/**
 * The median RUN: the real run whose conversion time is the median (lower middle for an even count), with all of
 * its own columns. A column-wise median would mix columns from different runs into a row that never happened.
 */
export function medianRow(rows, key = 'conversionMs') {
  const sorted = [...rows].sort((a, b) => (a[key] ?? Infinity) - (b[key] ?? Infinity))
  const pick = sorted[Math.floor((sorted.length - 1) / 2)]
  return { ...pick, runs: rows.length, medianOfRun: pick.run ?? null }
}

/**
 * Why a run can't be used for a median, or null if it can. Besides errors and failed verification, a run whose tab
 * was hidden (throttled timers / rAF) or that overlapped another job (shared CPU/GPU) isn't a clean measurement.
 */
export function failureReason(r) {
  if (r.status !== 'done') return `${r.status}${r.error ? `: ${r.error}` : ''}`
  if (r.verified !== true) return `verify failed${(r.verifyProblems ?? r.problems) ? `: ${r.verifyProblems ?? r.problems}` : ''}`
  if (r.tabHiddenMs > 0) return `tab hidden for ${Math.round(r.tabHiddenMs)} ms during the job`
  // a sleeping laptop pauses the job: its time and load numbers are not a measurement
  if (r.suspendedMs > 0) return `the machine slept (or the runner stalled) for ${Math.round(r.suspendedMs / 1000)} s during the job`
  if (r.overlappingJobs > 0) return `overlapped ${r.overlappingJobs} other job(s)${r.overlapWith ? `: ${r.overlapWith}` : ''}`
  return null
}

export const runPassed = (row) => failureReason(row) === null

/** One scenario's runs → { median run from passing runs only (or null), counts, first failure } */
export function summarizeScenario(rows) {
  const passed = rows.filter(runPassed)
  const failed = rows.filter((r) => !runPassed(r))
  let med = null
  if (passed.length) {
    med = { ...medianRow(passed), run: 'median' }
    const times = passed.map((r) => r.conversionMs).filter((x) => typeof x === 'number' && Number.isFinite(x))
    if (times.length > 1 && med.conversionMs > 0) {
      med.minMs = Math.min(...times)
      med.maxMs = Math.max(...times)
      med.spreadPct = Math.round(((med.maxMs - med.minMs) / med.conversionMs) * 100)
    } else {
      med.spreadPct = null
    }
  }
  return {
    median: med,
    runs: rows.length,
    passed: passed.length,
    failed: failed.length,
    firstFailure: failed[0] ? failureReason(failed[0]) : null,
  }
}

/**
 * Worst-case power and thermal conditions across all runs in a suite (not just the first run, so mid-suite
 * throttling or unplugging AC is never hidden in the Setup table).
 */
export function aggregateConditions(reports) {
  const conds = reports.map((r) => r?.system?.conditions).filter(Boolean)
  if (!conds.length) return null
  const sources = [...new Set(conds.map((c) => c.powerSource).filter(Boolean))]
  const powerSource = sources.length > 1 ? sources.join(' → ') : (sources[0] ?? null)
  const nums = (k) => conds.map((c) => c[k]).filter((v) => typeof v === 'number' && Number.isFinite(v))
  const warn = (k) => {
    const levels = conds.map((c) => c[k]).filter((v) => typeof v === 'number' && Number.isFinite(v))
    if (levels.length) return Math.max(...levels)
    return conds.some((c) => c[k] === 'none') ? 'none' : null
  }
  const batts = nums('batteryPct')
  const limits = nums('cpuSpeedLimitPct')
  const temps = nums('maxTempC')
  return {
    powerSource,
    batteryPct: batts.length ? Math.min(...batts) : null,
    lowPowerMode: conds.some((c) => c.lowPowerMode === true) ? true : conds.some((c) => c.lowPowerMode === false) ? false : null,
    thermalWarning: warn('thermalWarning'),
    performanceWarning: warn('performanceWarning'),
    cpuSpeedLimitPct: limits.length ? Math.min(...limits) : null,
    maxTempC: temps.length ? Math.max(...temps) : null,
  }
}

/** Exit code for the whole run: 1 if any run failed. `skipped` is reported but doesn't fail the run. */
export function exitCode(rows, { failOnSkip = false, skipped = 0 } = {}) {
  if (rows.some((r) => !runPassed(r))) return 1
  if (failOnSkip && skipped > 0) return 1
  return 0
}

/**
 * The report and raw files get shared, so they must not carry the user's name: every path under the home
 * folder (browser binaries, the results file in a machine check …) is written as ~ instead. In JSON a Windows
 * home is escaped (C:\\Users\\name), so that spelling is replaced too.
 */
export function withoutHome(text, home = homedir()) {
  if (!home || home.length < 2) return text
  const escaped = JSON.stringify(home).slice(1, -1)
  return text.split(escaped).join('~').split(home).join('~')
}
