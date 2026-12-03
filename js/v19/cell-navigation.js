/**
 * cell-navigation.js — v19 cell-owned navigation fragments and regional
 * routing interface. Existing hostile A* and squad coordination in enemies.js
 * are intentionally unchanged; this module adds region-aware route metadata,
 * protects cross-cell links, and refuses unsafe destinations whose cell is not
 * resident.
 */

const mid = (a, b) => (a + b) * 0.5;

export class CellNavigation {
  constructor(options = {}) {
    this.fragments = new Map();
    this.scheduler = options.scheduler || null;
  }

  register(cellKey, fragment) {
    if (!fragment || !fragment.bounds) throw new Error('navigation fragment requires bounds');
    if (this.fragments.has(cellKey)) throw new Error(`duplicate nav fragment ${cellKey}`);
    this.fragments.set(cellKey, {
      ...fragment,
      cellKey,
      links: [],
    });
    this._rebuildLinks();
    return this.fragments.get(cellKey);
  }

  unregister(cellKey) {
    if (!this.fragments.delete(cellKey)) return false;
    this._rebuildLinks();
    return true;
  }

  _rebuildLinks() {
    for (const f of this.fragments.values()) f.links.length = 0;
    for (const [key, f] of this.fragments) {
      const [cx, cz] = key.split(',').map(Number);
      const neighbours = [
        { key: `${cx + 1},${cz}`, side: 'east' },
        { key: `${cx - 1},${cz}`, side: 'west' },
        { key: `${cx},${cz + 1}`, side: 'south' },
        { key: `${cx},${cz - 1}`, side: 'north' },
      ];
      for (const n of neighbours) {
        const other = this.fragments.get(n.key);
        if (!other) continue;
        const b = f.bounds;
        const portal = n.side === 'east' || n.side === 'west'
          ? { x: n.side === 'east' ? b.maxX : b.minX, z: mid(b.minZ, b.maxZ) }
          : { x: mid(b.minX, b.maxX), z: n.side === 'south' ? b.maxZ : b.minZ };
        f.links.push({ to: n.key, side: n.side, portal });
      }
    }
  }

  has(cellKey) {
    return this.fragments.has(cellKey);
  }

  get size() {
    return this.fragments.size;
  }

  /** Route request with explicit protection against unloaded destinations. */
  requestRoute(from, to, options = {}) {
    const cellKeyOf = options.cellKeyOf || ((p) => `${Math.floor(p.x / 128)},${Math.floor(p.z / 128)}`);
    const fromKey = options.fromCell || cellKeyOf(from);
    const toKey = options.toCell || cellKeyOf(to);
    const missing = [];
    if (!this.fragments.has(fromKey)) missing.push(fromKey);
    if (!this.fragments.has(toKey)) missing.push(toKey);
    if (missing.length) {
      if (this.scheduler && typeof this.scheduler.requestRegion === 'function') {
        this.scheduler.requestRegion({ keys: missing, priority: options.priority || 0, reason: 'route' });
      }
      return { status: 'BLOCKED_UNLOADED', waypoints: [], missingCells: [...new Set(missing)] };
    }
    if (fromKey === toKey) {
      return { status: 'READY', waypoints: [{ x: to.x, z: to.z, cellKey: toKey }], missingCells: [] };
    }
    // Breadth-first over resident cross-cell links. Links are rebuilt on every
    // registration change, so no stale portal can survive an unload.
    const queue = [fromKey];
    const parent = new Map([[fromKey, null]]);
    let found = false;
    while (queue.length) {
      const key = queue.shift();
      if (key === toKey) { found = true; break; }
      const f = this.fragments.get(key);
      for (const link of f.links) {
        if (parent.has(link.to)) continue;
        parent.set(link.to, { key, portal: link.portal });
        queue.push(link.to);
      }
    }
    if (!found) return { status: 'NO_LINK', waypoints: [], missingCells: [] };
    const waypoints = [];
    let cursor = toKey;
    while (cursor && cursor !== fromKey) {
      const edge = parent.get(cursor);
      waypoints.unshift({ x: edge.portal.x, z: edge.portal.z, cellKey: cursor });
      cursor = edge.key;
    }
    waypoints.push({ x: to.x, z: to.z, cellKey: toKey });
    return { status: 'READY', waypoints, missingCells: [] };
  }
}

/**
 * Seam for a future regional scheduler. It records requests without changing
 * gameplay in v19-A; no region pack is assumed to exist.
 */
export class RegionalScheduler {
  constructor() {
    this.requests = [];
  }

  requestRegion(request) {
    this.requests.push({ ...request, at: Date.now() });
    if (this.requests.length > 64) this.requests.shift();
    return this.requests.length;
  }

  drain() {
    return this.requests.splice(0);
  }
}

export default CellNavigation;
