/**
 * cell-manager.js — v19.0.0-A cell lifecycle and streaming queue.
 *
 * A loader must be atomic: it returns a fully constructed cell resource or
 * rejects. The manager only publishes RESIDENT state after a successful,
 * still-current load. Obsolete requests are invalidated by generation so a
 * late-arriving promise can never register a cell the player has left.
 */

export const CellState = Object.freeze({
  UNLOADED: 'UNLOADED',
  QUEUED: 'QUEUED',
  LOADING: 'LOADING',
  RESIDENT: 'RESIDENT',
  UNLOADING: 'UNLOADING',
  FAILED: 'FAILED',
});

const ACTIVE = new Set([CellState.QUEUED, CellState.LOADING, CellState.RESIDENT, CellState.UNLOADING]);

export class CellManager {
  constructor(options = {}) {
    this.cellSize = options.cellSize || 128;
    this.radiusX = Number.isInteger(options.radiusX) ? options.radiusX : 1;
    this.radiusZ = Number.isInteger(options.radiusZ) ? options.radiusZ : 1;
    this.maxConcurrentLoads = Math.max(1, options.maxConcurrentLoads || 2);
    this.loader = options.loader;
    this.unloader = options.unloader || (() => {});
    this.now = options.now || (() => Date.now());
    this.queueOrder = options.queueOrder || ((a, b) => a.priority - b.priority || a.sequence - b.sequence);
    this.onLoaded = options.onLoaded || (() => {});
    this.onUnloaded = options.onUnloaded || (() => {});
    this.onFailed = options.onFailed || (() => {});
    this.onQueued = options.onQueued || (() => {});

    this.cells = new Map();
    this.pins = new Map();
    this._sequence = 0;
    this._generation = 0;
    this._activeLoads = 0;
    this._desired = new Set();
    this._lastPlayer = null;
    this._lastDirection = null;
    this._forcedFailures = new Set();
    this._disposed = false;

    if (typeof this.loader !== 'function') throw new Error('CellManager requires a loader function');
  }

  _record(key, cx, cz) {
    let rec = this.cells.get(key);
    if (!rec) {
      rec = {
        key, cx, cz, state: CellState.UNLOADED, generation: 0,
        resource: null, queuedAt: 0, loadStartedAt: 0, loadMs: 0,
        unloadMs: 0, failures: 0, retryAt: 0, priority: 0, sequence: ++this._sequence,
      };
      this.cells.set(key, rec);
    }
    return rec;
  }

  stateOf(key) {
    return this.cells.get(key)?.state || CellState.UNLOADED;
  }

  resourceOf(key) {
    return this.cells.get(key)?.resource || null;
  }

  isResident(key) {
    return this.stateOf(key) === CellState.RESIDENT;
  }

  residentKeys() {
    return [...this.cells.values()]
      .filter(rec => rec.state === CellState.RESIDENT)
      .map(rec => rec.key);
  }

  queueLength() {
    let n = 0;
    for (const rec of this.cells.values()) if (rec.state === CellState.QUEUED) n++;
    return n;
  }

  pin(key, reason = 'dependency') {
    const set = this.pins.get(key) || new Set();
    set.add(reason);
    this.pins.set(key, set);
  }

  unpin(key, reason = 'dependency') {
    const set = this.pins.get(key);
    if (!set) return;
    set.delete(reason);
    if (!set.size) this.pins.delete(key);
  }

  isPinned(key) {
    return !!this.pins.get(key)?.size;
  }

  forceFailure(key, enabled = true) {
    if (enabled) this._forcedFailures.add(key);
    else this._forcedFailures.delete(key);
  }

  /** Compute prioritised desired cells and start/unload work. */
  update(player, direction = null, residentCells = null) {
    if (this._disposed || !player) return;
    this._lastPlayer = { x: player.x, z: player.z };
    this._lastDirection = direction ? { x: direction.x, z: direction.z } : null;
    const list = residentCells || this._defaultResidentCells(player, direction);
    this._desired = new Set(list.map(c => c.key));

    for (const entry of list) {
      const state = this.stateOf(entry.key);
      if (state === CellState.UNLOADED
        || (state === CellState.FAILED && this.now() >= (this.cells.get(entry.key)?.retryAt || 0))) {
        const rec = this._record(entry.key, entry.cx, entry.cz);
        rec.priority = entry.priority;
        if (rec.state !== CellState.QUEUED) {
          rec.state = CellState.QUEUED;
          rec.queuedAt = this.now();
          rec.sequence = ++this._sequence;
          this.onQueued(rec);
        }
      } else if (state === CellState.QUEUED || state === CellState.LOADING) {
        const rec = this.cells.get(entry.key);
        rec.priority = Math.min(rec.priority, entry.priority);
      }
    }

    for (const rec of this.cells.values()) {
      if (rec.state !== CellState.RESIDENT || this._desired.has(rec.key)) continue;
      if (this.isPinned(rec.key)) continue;
      this.unloadCell(rec.key);
    }
    this.pump();
  }

  _defaultResidentCells(player, direction) {
    const base = (cx, cz, dx, dz, distance) => ({
      key: `${cx},${cz}`, cx, cz,
      distance,
      priority: distance * 4 + this._directionCost(dx, dz, direction),
    });
    const pcx = Math.floor(player.x / this.cellSize);
    const pcz = Math.floor(player.z / this.cellSize);
    const out = [];
    for (let dz = -this.radiusZ; dz <= this.radiusZ; dz++) {
      for (let dx = -this.radiusX; dx <= this.radiusX; dx++) {
        const distance = dx * dx + dz * dz;
        out.push(base(pcx + dx, pcz + dz, dx, dz, distance));
      }
    }
    out.sort((a, b) => this.queueOrder(a, b));
    return out;
  }

  _directionCost(dx, dz, direction) {
    if (!direction) return 0;
    const len = Math.hypot(direction.x || 0, direction.z || 0);
    if (len < 0.001) return 0;
    const dot = (dx * direction.x + dz * direction.z) / len;
    return dot > 0.2 ? -1 : 0;
  }

  /** Start queued loads up to the configured concurrency limit. */
  pump() {
    if (this._disposed) return;
    const queued = [...this.cells.values()]
      .filter(rec => rec.state === CellState.QUEUED)
      .sort(this.queueOrder);
    for (const rec of queued) {
      if (this._activeLoads >= this.maxConcurrentLoads) break;
      this._beginLoad(rec);
    }
  }

  _beginLoad(rec) {
    if (rec.state !== CellState.QUEUED) return;
    rec.generation = ++this._generation;
    rec.state = CellState.LOADING;
    rec.loadStartedAt = this.now();
    this._activeLoads++;
    const generation = rec.generation;
    let result;
    try {
      if (this._forcedFailures.has(rec.key)) throw new Error(`forced load failure ${rec.key}`);
      result = this.loader(rec, generation);
    } catch (error) {
      this._activeLoads--;
      this._fail(rec, error, generation);
      this.pump();
      return;
    }
    Promise.resolve(result).then((resource) => {
      this._activeLoads--;
      const current = this.cells.get(rec.key);
      if (!current || current.generation !== generation
        || current.state !== CellState.LOADING || this._disposed) {
        // Stale result: dispose it without ever publishing it to the world.
        try { this.unloader(resource, current || rec, { stale: true }); } catch (e) { /* isolated */ }
        return;
      }
      if (!resource || typeof resource !== 'object') {
        this._fail(current, new Error('loader returned no resource'), generation);
        return;
      }
      current.resource = resource;
      current.state = CellState.RESIDENT;
      current.loadMs = this.now() - current.loadStartedAt;
      current.failures = 0;
      this.onLoaded(current);
      this.pump();
    }).catch((error) => {
      this._activeLoads--;
      this._fail(rec, error, generation);
      this.pump();
    });
  }

  _fail(rec, error, generation) {
    const current = this.cells.get(rec.key) || rec;
    if (current.generation !== generation || current.state !== CellState.LOADING) return;
    try { this.unloader(null, current, { failed: true, error }); } catch (e) { /* isolated */ }
    current.state = CellState.FAILED;
    current.failures++;
    current.retryAt = this.now() + 1000;
    current.error = error && error.message ? error.message : String(error);
    current.resource = null;
    this.onFailed(current);
  }

  /** Retry a failed cell. Safe no-op while resident/loading/unloading. */
  retry(key) {
    const rec = this.cells.get(key);
    if (!rec || rec.state !== CellState.FAILED) return false;
    rec.state = CellState.QUEUED;
    rec.queuedAt = this.now();
    rec.sequence = ++this._sequence;
    this.pump();
    return true;
  }

  /** Invalidate a request so a late load cannot be registered. */
  invalidate(key) {
    const rec = this.cells.get(key);
    if (!rec) return false;
    rec.generation = ++this._generation;
    if (rec.state === CellState.QUEUED) {
      rec.state = CellState.UNLOADED;
      rec.resource = null;
      return true;
    }
    if (rec.state === CellState.LOADING) {
      rec.state = CellState.QUEUED;
      rec.queuedAt = this.now();
      return true;
    }
    return false;
  }

  unloadCell(key, options = {}) {
    const rec = this.cells.get(key);
    if (!rec) return false;
    if (rec.state === CellState.UNLOADING || rec.state === CellState.UNLOADED) return false;
    if (!options.force && this.isPinned(key)) return false;
    if (rec.state === CellState.LOADING || rec.state === CellState.QUEUED) {
      rec.generation = ++this._generation;
      rec.state = CellState.UNLOADED;
      rec.resource = null;
      return true;
    }
    if (rec.state !== CellState.RESIDENT && rec.state !== CellState.FAILED) return false;
    const resource = rec.resource;
    const started = this.now();
    rec.state = CellState.UNLOADING;
    try {
      this.unloader(resource, rec, { stale: false, failed: false });
      rec.state = CellState.UNLOADED;
      rec.resource = null;
      rec.unloadMs = this.now() - started;
      this.onUnloaded(rec);
      return true;
    } catch (error) {
      rec.state = CellState.FAILED;
      rec.error = error && error.message ? error.message : String(error);
      this.onFailed(rec);
      return false;
    }
  }

  unloadAll(force = true) {
    for (const key of [...this.cells.keys()]) this.unloadCell(key, { force });
  }

  dispose() {
    this._disposed = true;
    this.unloadAll(true);
    this.cells.clear();
    this.pins.clear();
  }

  stats() {
    const byState = {};
    for (const state of Object.values(CellState)) byState[state] = 0;
    for (const rec of this.cells.values()) byState[rec.state]++;
    return {
      byState,
      resident: byState[CellState.RESIDENT],
      queued: byState[CellState.QUEUED],
      loading: byState[CellState.LOADING],
      failed: byState[CellState.FAILED],
      activeLoads: this._activeLoads,
      generation: this._generation,
      desired: this._desired.size,
      activeStates: ACTIVE.size,
    };
  }
}

export default CellManager;
