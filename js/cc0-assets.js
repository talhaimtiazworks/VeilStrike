/**
 * cc0-assets.js — Verified CC0 1.0 Poly Haven 3D Tactical Prop Kit (InstancedMesh Batcher)
 *
 * Loads `assets/environments/cc0/vs_tactical_props.glb` once offline and emits
 * GPU-instanced (`THREE.InstancedMesh`) prop batches per mission so hundreds of
 * realistic military crates, Jersey barriers, covered cars, barrels, jerrycans,
 * office desks, streetlamps, searchlights, ammo boxes, and utility cabinets add
 * rich combat-zone density in <= 10 draw calls total.
 *
 * License: Creative Commons CC0 1.0 Universal (see assets/environments/cc0/LICENSES.md).
 */
import * as THREE from 'three';
import { GLTFLoader } from '../assets/vendor/jsm/loaders/GLTFLoader.js';
import { Material as Mat } from './physics.js';

const ASSET_URL = new URL('../assets/environments/cc0/vs_tactical_props.glb', import.meta.url).href;

export const CC0_PROP_SPECS = {
  ammo_box: {
    scale: [1.55, 1.55, 1.55],
    collider: null, // sits atop crates/desks/bunkers
    fallbackGeo: () => new THREE.BoxGeometry(0.16, 0.26, 0.38),
    fallbackColor: 0x434d36,
  },
  old_military_crate: {
    scale: [0.92, 2.15, 0.95], // ~1.67 x 0.65 x 0.93 m tactical weapons crate
    collider: [1.64, 0.66, 0.92, Mat.WOOD, true],
    fallbackGeo: () => new THREE.BoxGeometry(1.64, 0.66, 0.92),
    fallbackColor: 0x5d533d,
  },
  concrete_road_barrier_02: {
    scale: [1.45, 1.02, 1.15], // ~2.28 x 1.13 x 0.51 m Jersey barrier
    collider: [2.24, 1.12, 0.52, Mat.CONCRETE, true],
    fallbackGeo: () => new THREE.BoxGeometry(2.24, 1.12, 0.52),
    fallbackColor: 0x7d7d78,
  },
  barrel_03: {
    scale: [1.0, 1.02, 1.0], // ~0.63 x 0.95 x 0.64 m steel 55-gal drum
    collider: [0.64, 0.96, 0.64, Mat.METAL, true],
    fallbackGeo: () => new THREE.CylinderGeometry(0.31, 0.31, 0.95, 10),
    fallbackColor: 0x3f4c54,
  },
  metal_jerrycan_green: {
    scale: [1.12, 1.12, 1.12],
    collider: null,
    fallbackGeo: () => new THREE.BoxGeometry(0.40, 0.54, 0.20),
    fallbackColor: 0x3b4d34,
  },
  metal_office_desk: {
    scale: [0.85, 1.05, 0.90], // ~1.70 x 0.83 x 0.86 m steel field desk
    collider: [1.68, 0.84, 0.85, Mat.METAL, true],
    fallbackGeo: () => new THREE.BoxGeometry(1.68, 0.84, 0.85),
    fallbackColor: 0x52585c,
  },
  covered_car: {
    scale: [1.04, 1.04, 1.02], // ~1.86 x 1.47 x 4.46 m street sedan under tarp
    collider: [1.86, 1.42, 4.42, Mat.METAL, true],
    fallbackGeo: () => new THREE.BoxGeometry(1.86, 1.38, 4.42),
    fallbackColor: 0x5c6066,
  },
  street_lamp_02: {
    scale: [2.6, 3.35, 2.6], // ~5.6 m streetlamp post + arm
    collider: [0.36, 4.8, 0.36, Mat.METAL, false],
    fallbackGeo: () => new THREE.CylinderGeometry(0.09, 0.13, 5.4, 8),
    fallbackColor: 0x3c4146,
  },
  portable_searchlight: {
    scale: [2.6, 2.6, 2.6],
    collider: null,
    fallbackGeo: () => new THREE.BoxGeometry(0.42, 0.48, 0.55),
    fallbackColor: 0xc29b2b,
  },
  utility_box_01: {
    scale: [1.05, 1.15, 1.05], // ~0.55 x 1.29 x 0.45 m electrical junction box
    collider: [0.56, 1.28, 0.46, Mat.METAL, false],
    fallbackGeo: () => new THREE.BoxGeometry(0.55, 1.28, 0.45),
    fallbackColor: 0x5b6164,
  },
};

const _cache = {
  status: 'idle', // idle | loading | ready | fallback
  promise: null,
  templates: new Map(), // id -> { geometry, material }
  fallbacks: new Map(),
};

function getFallbackTemplate(id) {
  let tpl = _cache.fallbacks.get(id);
  if (tpl) return tpl;
  const spec = CC0_PROP_SPECS[id] || CC0_PROP_SPECS.old_military_crate;
  const geometry = spec.fallbackGeo();
  geometry.computeBoundingBox();
  if (geometry.boundingBox && geometry.boundingBox.min.y < -0.01) {
    geometry.translate(0, -geometry.boundingBox.min.y, 0);
  }
  const material = new THREE.MeshStandardMaterial({
    color: spec.fallbackColor,
    roughness: 0.78,
    metalness: 0.22,
  });
  tpl = { geometry, material, isFallback: true };
  _cache.fallbacks.set(id, tpl);
  return tpl;
}

export function ensureCC0PropsLoaded() {
  if (_cache.status === 'ready' || _cache.status === 'fallback') {
    return Promise.resolve(_cache.templates);
  }
  if (_cache.promise) return _cache.promise;

  // Headless Node test environments have no browser XHR/Image decoder; use synchronous fallback meshes cleanly.
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    _cache.status = 'fallback';
    for (const id of Object.keys(CC0_PROP_SPECS)) {
      _cache.templates.set(id, getFallbackTemplate(id));
    }
    _cache.promise = Promise.resolve(_cache.templates);
    return _cache.promise;
  }

  _cache.status = 'loading';
  const loader = new GLTFLoader();
  _cache.promise = new Promise((resolve) => {
    loader.load(
      ASSET_URL,
      (gltf) => {
        const root = gltf && gltf.scene;
        if (root) {
          root.traverse((obj) => {
            if (!obj.isMesh || !obj.geometry) return;
            const key = CC0_PROP_SPECS[obj.name] ? obj.name : (obj.parent && CC0_PROP_SPECS[obj.parent.name] ? obj.parent.name : null);
            if (!key || _cache.templates.has(key)) return;
            const geom = obj.geometry;
            geom.computeBoundingBox();
            geom.computeBoundingSphere();
            const mat = obj.material;
            if (mat) {
              mat.roughness = Math.min(0.92, Math.max(0.55, mat.roughness ?? 0.78));
              mat.metalness = Math.min(0.45, Math.max(0.08, mat.metalness ?? 0.2));
            }
            _cache.templates.set(key, { geometry: geom, material: mat, isFallback: false });
          });
        }
        for (const id of Object.keys(CC0_PROP_SPECS)) {
          if (!_cache.templates.has(id)) _cache.templates.set(id, getFallbackTemplate(id));
        }
        _cache.status = 'ready';
        resolve(_cache.templates);
      },
      undefined,
      () => {
        for (const id of Object.keys(CC0_PROP_SPECS)) {
          if (!_cache.templates.has(id)) _cache.templates.set(id, getFallbackTemplate(id));
        }
        _cache.status = 'fallback';
        resolve(_cache.templates);
      },
    );
  });
  return _cache.promise;
}

export function getCC0AssetStatus() {
  return {
    status: _cache.status,
    loadedCount: [..._cache.templates.values()].filter((t) => !t.isFallback).length,
    keys: [..._cache.templates.keys()],
  };
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _yAxis = new THREE.Vector3(0, 1, 0);

export class CC0PropBatcher {
  constructor(world) {
    this.world = world;
    this.entries = new Map(); // id -> Array<{ x, y, z, rotY, scaleMul }>
    this.instancedMeshes = [];
    this._flushed = false;
    this._disposed = false;
  }

  add(id, x, y, z, rotY = 0, opts = {}) {
    const spec = CC0_PROP_SPECS[id];
    if (!spec) return false;
    const scaleMul = opts.scale || 1;
    let list = this.entries.get(id);
    if (!list) {
      list = [];
      this.entries.set(id, list);
    }
    list.push({ x, y, z, rotY, scaleMul });

    // Register physics collider + AI cover node immediately so gameplay/spawn/pathing see exact geometry!
    if (spec.collider && opts.noCollider !== true && this.world && this.world.physics) {
      const [cw0, ch0, cd0, matType, addCover] = spec.collider;
      const cw = cw0 * scaleMul;
      const ch = ch0 * scaleMul;
      const cd = cd0 * scaleMul;
      // Axis-swap AABB footprint when rotated ~90 deg so angled cars/barriers collide accurately
      const cCos = Math.abs(Math.cos(rotY));
      const cSin = Math.abs(Math.sin(rotY));
      const effW = cw * cCos + cd * cSin;
      const effD = cw * cSin + cd * cCos;
      this.world.physics.addBox(
        new THREE.Vector3(x, y + ch * 0.5, z),
        new THREE.Vector3(effW, ch, effD),
        matType,
        { tag: `cc0_${id}` },
      );
      if (addCover && y <= 0.6 && this.world._coverBox) {
        this.world._coverBox(x, z, effW, effD);
      }
    }
    return true;
  }

  flush() {
    if (this._disposed || this._flushed || !this.world || !this.world.group) return;
    this._flushed = true;
    const targetGroup = this.world.group;
    const buildGen = this.world._buildGen || 0;

    const emitMeshes = () => {
      if (this._disposed || !this.world || this.world.group !== targetGroup) return;
      if ((this.world._buildGen || 0) !== buildGen) return;

      // Remove provisional fallback InstancedMeshes if upgrading to real GLB templates
      for (const old of this.instancedMeshes) {
        targetGroup.remove(old);
        old.dispose();
      }
      this.instancedMeshes.length = 0;

      for (const [id, list] of this.entries.entries()) {
        if (!list.length) continue;
        const spec = CC0_PROP_SPECS[id];
        const tpl = _cache.templates.get(id) || getFallbackTemplate(id);
        const [sx, sy, sz] = spec.scale;
        const inst = new THREE.InstancedMesh(tpl.geometry, tpl.material, list.length);
        inst.name = `cc0_inst_${id}`;
        inst.castShadow = list.length <= 36;
        inst.receiveShadow = true;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const m = item.scaleMul;
          _pos.set(item.x, item.y, item.z);
          _quat.setFromAxisAngle(_yAxis, item.rotY);
          if (tpl.isFallback) {
            _scl.set(m, m, m);
          } else {
            _scl.set(sx * m, sy * m, sz * m);
          }
          _mat4.compose(_pos, _quat, _scl);
          inst.setMatrixAt(i, _mat4);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        targetGroup.add(inst);
        this.instancedMeshes.push(inst);
      }
    };

    emitMeshes();
    if (_cache.status !== 'ready' && _cache.status !== 'fallback') {
      ensureCC0PropsLoaded().then(() => emitMeshes());
    }
  }

  dispose() {
    this._disposed = true;
    for (const m of this.instancedMeshes) {
      if (m.parent) m.parent.remove(m);
      m.dispose();
    }
    this.instancedMeshes.length = 0;
    this.entries.clear();
  }
}

/**
 * CC0WorldPropBatcher — world-scoped prop instancing (Phase 2 consolidation).
 *
 * `CC0PropBatcher` emits one InstancedMesh per prop type *per cell*, so with a
 * 3×3 resident cell grid the country pays roughly (prop types × resident sites)
 * draw calls — 63+ on a full rollout — for props that are all static scenery.
 *
 * This batcher owns a single InstancedMesh per prop type for the whole world and
 * rebuilds its instance list from the resident cells. Draw calls become
 * (prop types in range) regardless of how many cells are loaded.
 *
 * Two safety properties:
 *  - it never touches colliders; physics/AI-cover stay in the per-cell descriptor
 *    pipeline, so streaming, rebasing and unload semantics are unchanged;
 *  - instances are filtered by distance at rebuild time (rebuilds only happen
 *    after the player has moved a threshold distance), so far cells do not add
 *    triangles for props that are a few pixels tall.
 */
export class CC0WorldPropBatcher {
  constructor(options = {}) {
    this.container = new THREE.Group();
    this.container.name = 'cc0-props-world';
    this.entriesByCell = new Map();     // cellKey -> [{ id, x, y, z, rotY, scaleMul }]
    this.meshes = new Map();            // id -> { mesh, capacity }
    this.nearRadius = options.nearRadius || 175;
    this.rebuildStep = options.rebuildStep || 8;
    // Scale taper across the outer band of the radius. Instances reach
    // `minFadeScale` before they are dropped, so nothing vanishes at full size.
    this.fadeStart = options.fadeStart || 0.78;
    this.minFadeScale = options.minFadeScale === undefined ? 0.12 : options.minFadeScale;
    this._lastAnchor = { x: NaN, z: NaN };
    this._disposed = false;
    this._emittedCount = 0;
  }

  /** Registers one cell's props (logical world coordinates). */
  addCell(cellKey, entries) {
    if (!entries || !entries.length) return 0;
    this.entriesByCell.set(cellKey, entries);
    this.sync();
    return entries.length;
  }

  /** Drops a cell's props and re-emits. */
  removeCell(cellKey) {
    if (!this.entriesByCell.delete(cellKey)) return;
    this.sync();
  }

  /** True when the player has moved far enough that the instance set must be re-filtered. */
  shouldRebuild(anchor) {
    const dx = anchor.x - this._lastAnchor.x;
    const dz = anchor.z - this._lastAnchor.z;
    if (Number.isNaN(dx) || Number.isNaN(dz)) return true;
    return dx * dx + dz * dz >= this.rebuildStep * this.rebuildStep;
  }

  /**
   * Rebuilds every instanced batch from the resident entries.
   * @param {{x:number,z:number}} [anchor] logical player position for distance filtering
   */
  sync(anchor) {
    if (this._disposed) return;
    if (anchor) {
      this._lastAnchor = { x: anchor.x, z: anchor.z };
    }
    const anchorPos = this._lastAnchor;
    const filter = Number.isFinite(anchorPos.x) && Number.isFinite(anchorPos.z);
    const r2 = this.nearRadius * this.nearRadius;
    const fadeFrom = this.nearRadius * this.fadeStart;
    const fadeSpan = Math.max(0.001, this.nearRadius - fadeFrom);

    const byId = new Map();
    for (const entries of this.entriesByCell.values()) {
      for (const e of entries) {
        let fade = 1;
        if (filter) {
          const dx = e.x - anchorPos.x, dz = e.z - anchorPos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 > r2) continue;
          const d = Math.sqrt(d2);
          if (d > fadeFrom) {
            const t = Math.min(1, (d - fadeFrom) / fadeSpan);
            fade = 1 - t * (1 - this.minFadeScale);
          }
        }
        let list = byId.get(e.id);
        if (!list) { list = []; byId.set(e.id, list); }
        list.push({ ...e, fade });
      }
    }

    let emitted = 0;
    for (const [id, list] of byId.entries()) {
      const spec = CC0_PROP_SPECS[id];
      if (!spec || !list.length) continue;
      const tpl = _cache.templates.get(id) || getFallbackTemplate(id);
      if (!tpl) continue;
      let rec = this.meshes.get(id);
      if (!rec || rec.capacity < list.length) {
        const capacity = Math.max(8, 1 << Math.ceil(Math.log2(list.length + 4)));
        if (rec && rec.mesh) {
          this.container.remove(rec.mesh);
          rec.mesh.dispose();
        }
        const mesh = new THREE.InstancedMesh(tpl.geometry, tpl.material, capacity);
        mesh.name = `cc0_world_${id}`;
        mesh.count = 0;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.container.add(mesh);
        rec = { mesh, capacity };
        this.meshes.set(id, rec);
      }
      const [sx, sy, sz] = spec.scale;
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const m = (item.scaleMul || 1) * (item.fade === undefined ? 1 : item.fade);
        _pos.set(item.x, item.y, item.z);
        _quat.setFromAxisAngle(_yAxis, item.rotY || 0);
        if (tpl.isFallback) _scl.set(m, m, m);
        else _scl.set(sx * m, sy * m, sz * m);
        _mat4.compose(_pos, _quat, _scl);
        rec.mesh.setMatrixAt(i, _mat4);
      }
      rec.mesh.count = list.length;
      rec.mesh.castShadow = list.length <= 48;
      rec.mesh.instanceMatrix.needsUpdate = true;
      rec.mesh.computeBoundingSphere();
      emitted += list.length;
    }

    // Hide batches whose type has no instances in range.
    for (const [id, rec] of this.meshes.entries()) {
      if (!byId.has(id)) rec.mesh.count = 0;
    }
    this._emittedCount = emitted;

    // Upgrade fallback boxes to the real GLB once it decodes.
    if (_cache.status !== 'ready' && _cache.status !== 'fallback') {
      const token = ++this._upgradeToken || (this._upgradeToken = 1);
      ensureCC0PropsLoaded().then(() => {
        if (this._disposed || token !== this._upgradeToken) return;
        this.sync();
      });
    }
  }

  /** Re-anchors the container after a world rebase (container lives in render space). */
  translate(delta) {
    this.container.position.x += delta.x;
    this.container.position.y += delta.y;
    this.container.position.z += delta.z;
  }

  stats() {
    return {
      cells: this.entriesByCell.size,
      types: [...this.meshes.values()].filter(r => r.mesh.count > 0).length,
      instances: this._emittedCount,
      nearRadius: this.nearRadius,
      fadeStart: this.fadeStart,
      minFadeScale: this.minFadeScale,
    };
  }

  dispose() {
    this._disposed = true;
    for (const rec of this.meshes.values()) {
      if (rec.mesh) {
        if (rec.mesh.parent) rec.mesh.parent.remove(rec.mesh);
        rec.mesh.dispose();
      }
    }
    this.meshes.clear();
    this.entriesByCell.clear();
  }
}
