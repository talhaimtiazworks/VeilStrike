/**
 * cell-physics.js — cell-owned collider registration over the existing
 * PhysicsWorld. No physics algorithm is replaced: colliders are added/removed
 * through the public API, so raycasts, sweeps and LOS keep using the same
 * active collision set.
 */

import * as THREE from 'three';

export class CellPhysicsRegistry {
  constructor(physics) {
    if (!physics || typeof physics.add !== 'function' || typeof physics.remove !== 'function') {
      throw new Error('CellPhysicsRegistry requires a PhysicsWorld');
    }
    this.physics = physics;
    this.byCell = new Map();
    this.offset = { x: 0, y: 0, z: 0 };
  }

  register(cellKey, descriptors, renderOffset = { x: 0, y: 0, z: 0 }) {
    if (this.byCell.has(cellKey)) {
      throw new Error(`duplicate collider registration for ${cellKey}`);
    }
    const list = [];
    const offset = {
      x: renderOffset.x || 0,
      y: renderOffset.y || 0,
      z: renderOffset.z || 0,
    };
    for (const d of descriptors || []) {
      const min = new THREE.Vector3(d.min.x + offset.x, d.min.y + offset.y, d.min.z + offset.z);
      const max = new THREE.Vector3(d.max.x + offset.x, d.max.y + offset.y, d.max.z + offset.z);
      const collider = this.physics.add(min, max, d.material, d.opts || {});
      list.push({ collider, descriptor: d, offset });
    }
    this.byCell.set(cellKey, list);
    return list.length;
  }

  unregister(cellKey) {
    const list = this.byCell.get(cellKey);
    if (!list) return 0;
    for (const item of list) this.physics.remove(item.collider);
    this.byCell.delete(cellKey);
    return list.length;
  }

  has(cellKey) {
    return this.byCell.has(cellKey);
  }

  count(cellKey) {
    return this.byCell.get(cellKey)?.length || 0;
  }

  get total() {
    let n = 0;
    for (const list of this.byCell.values()) n += list.length;
    return n;
  }

  /** Rebuild every registered collider at shifted render coordinates. */
  translate(delta) {
    this.offset.x += delta.x || 0;
    this.offset.y += delta.y || 0;
    this.offset.z += delta.z || 0;
    for (const [cellKey, list] of this.byCell) {
      const rebuilt = [];
      for (const item of list) {
        this.physics.remove(item.collider);
        const d = item.descriptor;
        const min = new THREE.Vector3(d.min.x + this.offset.x, d.min.y + this.offset.y, d.min.z + this.offset.z);
        const max = new THREE.Vector3(d.max.x + this.offset.x, d.max.y + this.offset.y, d.max.z + this.offset.z);
        const collider = this.physics.add(min, max, d.material, d.opts || {});
        rebuilt.push({ collider, descriptor: d, offset: this.offset });
      }
      this.byCell.set(cellKey, rebuilt);
    }
  }

  dispose() {
    for (const key of [...this.byCell.keys()]) this.unregister(key);
  }
}

export default CellPhysicsRegistry;
