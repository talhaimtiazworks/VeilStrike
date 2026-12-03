/**
 * streaming-telemetry.js — measured/estimated/unsupported separation.
 *
 * No metric is invented. Frame timings and queue/cell counters come from real
 * instrumentation; memory estimates are explicitly labelled. Unsupported
 * metrics are returned as null with a reason so consumers cannot mistake them
 * for measurements.
 */

export const DEFAULT_TELEMETRY_BUDGETS = Object.freeze({
  frameWarnMs: 33,
  loadWarnMs: 120,
  unloadWarnMs: 60,
  queueWarn: 6,
  stallWarnMs: 250,
  frameWindow: 600,
  maxEvents: 64,
});

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export class StreamingTelemetry {
  constructor(options = {}) {
    this.budgets = { ...DEFAULT_TELEMETRY_BUDGETS, ...(options.budgets || {}) };
    this.now = options.now || (() => performance.now ? performance.now() : Date.now());
    this.frameTimes = [];
    this.events = [];
    this.counters = {
      loads: 0, unloads: 0, failures: 0, stalls: 0,
      rebase: 0, invalidated: 0, duplicateRejected: 0,
    };
    this.durations = { load: [], unload: [] };
    this.counts = { terrain: 0, colliders: 0, nav: 0, entities: 0, geometries: 0, textures: 0 };
    this.warnings = [];
    this._supportedMemory = typeof globalThis.performance !== 'undefined'
      && !!performance.memory && Number.isFinite(performance.memory.usedJSHeapSize);
  }

  recordFrame(rawMs) {
    if (!Number.isFinite(rawMs) || rawMs <= 0) return;
    this.frameTimes.push(rawMs);
    if (this.frameTimes.length > this.budgets.frameWindow) this.frameTimes.shift();
    if (rawMs > this.budgets.stallWarnMs) {
      this.counters.stalls++;
      this._event('stall', { ms: rawMs });
    }
  }

  recordLoad(ms, key) {
    if (!Number.isFinite(ms)) return;
    this.counters.loads++;
    this.durations.load.push(ms);
    if (this.durations.load.length > 128) this.durations.load.shift();
    if (ms > this.budgets.loadWarnMs) this._event('slow-load', { key, ms });
  }

  recordUnload(ms, key) {
    if (!Number.isFinite(ms)) return;
    this.counters.unloads++;
    this.durations.unload.push(ms);
    if (this.durations.unload.length > 128) this.durations.unload.shift();
    if (ms > this.budgets.unloadWarnMs) this._event('slow-unload', { key, ms });
  }

  recordFailure(key, reason) { this.counters.failures++; this._event('failure', { key, reason }); }
  recordRebase(count) { this.counters.rebase = count; this._event('rebase', { count }); }
  recordInvalidated() { this.counters.invalidated++; }
  recordDuplicateRejected() { this.counters.duplicateRejected++; }
  setCounts(counts) { Object.assign(this.counts, counts); }

  _event(type, detail) {
    this.events.push({ type, at: this.now(), detail });
    if (this.events.length > this.budgets.maxEvents) this.events.shift();
  }

  _avg(list) {
    return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
  }

  _checkWarnings(snapshot) {
    const w = [];
    if (snapshot.frame.avgMs != null && snapshot.frame.avgMs > this.budgets.frameWarnMs) w.push('frame-average-above-budget');
    if (snapshot.queueLength > this.budgets.queueWarn) w.push('queue-above-budget');
    if (this.durations.load.some(ms => ms > this.budgets.loadWarnMs)) w.push('load-above-budget');
    if (this.durations.unload.some(ms => ms > this.budgets.unloadWarnMs)) w.push('unload-above-budget');
    if (this.counters.failures) w.push('cell-load-failures');
    this.warnings = w;
    return w;
  }

  snapshot(worldInfo = {}) {
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const heapBytes = this._supportedMemory ? performance.memory.usedJSHeapSize : null;
    const snapshot = {
      measurement: {
        cell: 'measured',
        frame: 'measured',
        counts: 'measured',
        memory: heapBytes != null ? 'measured-browser-heap' : 'unsupported',
        estimatedMemory: 'estimated-resident-geometry-attributes',
        gpuMemory: 'unsupported',
      },
      currentCell: worldInfo.currentCell || null,
      residentCount: worldInfo.residentCount != null ? worldInfo.residentCount : null,
      queueLength: worldInfo.queueLength != null ? worldInfo.queueLength : null,
      cellStates: worldInfo.cellStates || null,
      frame: {
        samples: sorted.length,
        avgMs: this._avg(this.frameTimes),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99),
      },
      durations: {
        load: {
          samples: this.durations.load.length,
          avgMs: this._avg(this.durations.load),
          maxMs: this.durations.load.length ? Math.max(...this.durations.load) : null,
        },
        unload: {
          samples: this.durations.unload.length,
          avgMs: this._avg(this.durations.unload),
          maxMs: this.durations.unload.length ? Math.max(...this.durations.unload) : null,
        },
      },
      counts: { ...this.counts },
      memory: {
        usedJSHeapMB: heapBytes != null ? +(heapBytes / 1048576).toFixed(2) : null,
        note: heapBytes != null
          ? 'Browser performance.memory usedJSHeapSize; process-wide, not world-specific.'
          : 'performance.memory unavailable in this browser; no memory value reported.',
        estimatedGeometryMB: this.counts.geometryBytes
          ? +(this.counts.geometryBytes / 1048576).toFixed(3) : null,
        estimateNote: 'Sum of resident cell geometry attribute/index byteLengths; excludes textures, GL driver overhead and GPU buffers.',
        gpuMemoryMB: null,
        gpuNote: 'No portable GPU-memory telemetry API is available in this runtime.',
      },
      counters: { ...this.counters },
      budgets: { ...this.budgets },
      warnings: [],
      recentEvents: this.events.slice(-12),
    };
    snapshot.warnings = this._checkWarnings(snapshot);
    return snapshot;
  }
}

export default StreamingTelemetry;
