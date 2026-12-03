/**
 * world-coordinates.js — v19.0.0-A logical world space.
 *
 * Gameplay truth is stored in doubles as logical world coordinates. Rendering
 * and the existing AABB physics system use camera-relative render coordinates:
 * render = logical - origin. Rebasing changes only `origin` and translates all
 * registered render objects/colliders by the inverse delta, never the logical
 * position of the player, an enemy, a vehicle or a cell-owned entity.
 */

export const DEFAULT_CELL_SIZE = 128;
export const DEFAULT_REBASE_THRESHOLD = 512;

export function cellKey(cx, cz) {
  return `${cx},${cz}`;
}

export function parseCellKey(key) {
  if (typeof key !== 'string') return null;
  const parts = key.split(',');
  if (parts.length !== 2) return null;
  const cx = Number(parts[0]);
  const cz = Number(parts[1]);
  if (!Number.isInteger(cx) || !Number.isInteger(cz)) return null;
  return { cx, cz };
}

function addVec(v, dx, dy, dz) {
  if (!v) return;
  if (typeof v.add === 'function') {
    v.x += dx; v.y += dy; v.z += dz;
    return;
  }
  v.x = (v.x || 0) + dx;
  v.y = (v.y || 0) + dy;
  v.z = (v.z || 0) + dz;
}

export class WorldCoordinates {
  constructor(options = {}) {
    this.cellSize = Number.isFinite(options.cellSize) && options.cellSize > 0
      ? options.cellSize : DEFAULT_CELL_SIZE;
    this.rebaseThreshold = Number.isFinite(options.rebaseThreshold) && options.rebaseThreshold > 0
      ? options.rebaseThreshold : DEFAULT_REBASE_THRESHOLD;
    this.origin = {
      x: options.origin && Number.isFinite(options.origin.x) ? options.origin.x : 0,
      y: options.origin && Number.isFinite(options.origin.y) ? options.origin.y : 0,
      z: options.origin && Number.isFinite(options.origin.z) ? options.origin.z : 0,
    };
    this.rebaseCount = 0;
  }

  /** Floor division that is correct for negative world coordinates. */
  cellOf(x, z) {
    return {
      cx: Math.floor(x / this.cellSize),
      cz: Math.floor(z / this.cellSize),
    };
  }

  cellKeyOf(x, z) {
    const c = this.cellOf(x, z);
    return cellKey(c.cx, c.cz);
  }

  localOf(x, z) {
    const c = this.cellOf(x, z);
    return {
      cx: c.cx,
      cz: c.cz,
      x: x - c.cx * this.cellSize,
      z: z - c.cz * this.cellSize,
    };
  }

  worldOf(cx, cz, localX, localZ) {
    return {
      x: cx * this.cellSize + localX,
      z: cz * this.cellSize + localZ,
    };
  }

  cellBounds(cx, cz) {
    return {
      minX: cx * this.cellSize,
      maxX: (cx + 1) * this.cellSize,
      minZ: cz * this.cellSize,
      maxZ: (cz + 1) * this.cellSize,
    };
  }

  cellCenter(cx, cz) {
    return {
      x: (cx + 0.5) * this.cellSize,
      z: (cz + 0.5) * this.cellSize,
    };
  }

  toRender(logical, out = {}) {
    out.x = logical.x - this.origin.x;
    out.y = (logical.y || 0) - this.origin.y;
    out.z = logical.z - this.origin.z;
    return out;
  }

  fromRender(render, out = {}) {
    out.x = render.x + this.origin.x;
    out.y = (render.y || 0) + this.origin.y;
    out.z = render.z + this.origin.z;
    return out;
  }

  /** Cells in a rectangular resident window, centre first. */
  residentCells(center, radiusX = 1, radiusZ = radiusX) {
    const out = [];
    const c = this.cellOf(center.x, center.z);
    for (let dz = -radiusZ; dz <= radiusZ; dz++) {
      for (let dx = -radiusX; dx <= radiusX; dx++) {
        out.push({
          cx: c.cx + dx,
          cz: c.cz + dz,
          dx,
          dz,
          distance: dx * dx + dz * dz,
        });
      }
    }
    out.sort((a, b) => a.distance - b.distance || a.dz - b.dz || a.dx - b.dx);
    return out;
  }

  shouldRebase(renderPos) {
    return Math.abs(renderPos.x) > this.rebaseThreshold
      || Math.abs(renderPos.z) > this.rebaseThreshold;
  }

  /**
   * Change render origin. All logical positions remain authoritative.
   *
   * refs.vectors — plain/THREE vectors to translate in-place.
   * refs.objects — objects with `position`, `pos`, or AABB `min`/`max`.
   * refs.worldGroup — optional THREE.Object3D whose `position` is translated.
   * refs.translate — optional callbacks receiving the delta.
   */
  rebaseTo(newOrigin, refs = {}) {
    const previous = { ...this.origin };
    const next = {
      x: Number.isFinite(newOrigin.x) ? newOrigin.x : previous.x,
      y: Number.isFinite(newOrigin.y) ? newOrigin.y : previous.y,
      z: Number.isFinite(newOrigin.z) ? newOrigin.z : previous.z,
    };
    const delta = {
      x: previous.x - next.x,
      y: previous.y - next.y,
      z: previous.z - next.z,
    };
    for (const v of refs.vectors || []) addVec(v, delta.x, delta.y, delta.z);
    for (const o of refs.objects || []) {
      if (!o) continue;
      if (o.position) addVec(o.position, delta.x, delta.y, delta.z);
      if (o.pos) addVec(o.pos, delta.x, delta.y, delta.z);
      if (o.min) addVec(o.min, delta.x, delta.y, delta.z);
      if (o.max) addVec(o.max, delta.x, delta.y, delta.z);
    }
    if (refs.worldGroup && refs.worldGroup.position) {
      addVec(refs.worldGroup.position, delta.x, delta.y, delta.z);
    }
    for (const fn of refs.translate || []) {
      if (typeof fn === 'function') fn(delta);
    }
    this.origin = next;
    this.rebaseCount++;
    return { previous, origin: next, delta, count: this.rebaseCount };
  }

  snapshot() {
    return {
      cellSize: this.cellSize,
      origin: { ...this.origin },
      rebaseThreshold: this.rebaseThreshold,
      rebaseCount: this.rebaseCount,
    };
  }
}

export default WorldCoordinates;
