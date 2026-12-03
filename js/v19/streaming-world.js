/**
 * streaming-world.js — opt-in v19.0.0-A streaming foundation.
 *
 * It wraps the unchanged v18.2.0 systems: PhysicsWorld, Player, EnemyManager,
 * WeaponSystem and the first-person camera are reused. Default boot and every
 * campaign mission remain untouched; this class is only instantiated for the
 * explicit `?v19=stream` proof mode.
 */

import * as THREE from 'three';
import { enforceSoloMode } from '../solo-mode.js';
import { WorldCoordinates, cellKey } from './world-coordinates.js';
import { CellManager, CellState } from './cell-manager.js';
import { buildTerrainCell } from './terrain-cell.js';
import { CellPhysicsRegistry } from './cell-physics.js';
import { CellNavigation, RegionalScheduler } from './cell-navigation.js';
import { StreamingTelemetry } from './streaming-telemetry.js';
import {
  createWorldSnapshot, loadWorldState, saveWorldState, emptyWorldState,
} from './world-state.js';

const START_LOGICAL = { x: 0, y: 0, z: 0 };

function vecOf(p) { return new THREE.Vector3(p.x, p.y || 0, p.z); }

export class StreamingWorld {
  constructor(game, options = {}) {
    this.game = game;
    this.options = options;
    this.cellSize = options.cellSize || 128;
    this.radiusX = Number.isInteger(options.radiusX) ? options.radiusX : 1;
    this.radiusZ = Number.isInteger(options.radiusZ) ? options.radiusZ : 1;
    this.rebaseThreshold = options.rebaseThreshold || 512;
    this.coords = new WorldCoordinates({
      cellSize: this.cellSize,
      rebaseThreshold: this.rebaseThreshold,
    });
    this.telemetry = new StreamingTelemetry({ budgets: options.budgets });
    this.scheduler = new RegionalScheduler();
    this.navigation = new CellNavigation({ scheduler: this.scheduler });
    this.physicsRegistry = new CellPhysicsRegistry(game.physics);
    this.group = new THREE.Group();
    this.group.name = 'v19-streaming-world';
    game.scene.add(this.group);
    this.entities = new Map();
    this.pendingEntityStates = {};
    this.currentCell = null;
    this.active = false;
    this.swCacheEnabled = options.swCache !== false;
    this.started = false;
    this.lastPosition = null;
    this.hostiles = [];
    this._lastRebaseCount = 0;
    this._logicalPlayer = { ...START_LOGICAL };

    this.cells = new CellManager({
      cellSize: this.cellSize,
      radiusX: this.radiusX,
      radiusZ: this.radiusZ,
      maxConcurrentLoads: options.maxConcurrentLoads || 2,
      now: options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now())),
      loader: (rec) => this._loadCell(rec),
      unloader: (resource, rec, meta) => this._unloadCell(resource, rec, meta),
      onLoaded: (rec) => this._onLoaded(rec),
      onUnloaded: (rec) => this._onUnloaded(rec),
      onFailed: (rec) => this._onFailed(rec),
      onQueued: (rec) => { rec.queuedAt = rec.queuedAt || 0; },
    });
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------
  async start() {
    if (this.started) return;
    this.started = true;
    this.active = true;
    const g = this.game;

    // The mission shell supplies systems, input, camera and loop. Its authored
    // geometry is hidden; no campaign source or asset is modified.
    if (g.world && g.world.group) g.world.group.visible = false;
    g.physics.clear();
    g.enemies.reset();
    g.enemies.group.clear();
    g.vehicles.reset();
    g.vehicleMode = null;
    g.throwables.clearField();
    g.world.bounds = {
      minX: -this.cellSize * 4, maxX: this.cellSize * 4,
      minZ: -this.cellSize * 4, maxZ: this.cellSize * 4,
    };
    g.world.spawnPoint = vecOf(START_LOGICAL);
    g.world.patrolRoutes = [
      [new THREE.Vector3(-72, 0, -72), new THREE.Vector3(0, 0, -72),
        new THREE.Vector3(96, 0, -72), new THREE.Vector3(176, 0, -72)],
      [new THREE.Vector3(-72, 0, -79), new THREE.Vector3(8, 0, -79),
        new THREE.Vector3(100, 0, -79), new THREE.Vector3(176, 0, -79)],
    ];

    this.coords.origin = { x: 0, y: 0, z: 0 };
    g.player.reset(vecOf(START_LOGICAL), 0);
    if (g.player._applyCamera) g.player._applyCamera();
    this._logicalPlayer = { ...START_LOGICAL };

    // Load the 3x3 window before control is handed to the proof.
    this.cells.update(this._logicalPlayer, { x: 1, z: 0 });
    await this._settle();
    this._spawnProofHostiles();
    const issues = enforceSoloMode(g, 'v19-stream-start');
    if (issues.length) console.warn('v19 solo audit', issues);
    this._syncCounts();
    this.currentCell = this.coords.cellKeyOf(this._logicalPlayer.x, this._logicalPlayer.z);
    this.lastPosition = { ...this._logicalPlayer };
    return this.telemetrySnapshot();
  }

  async _settle(rounds = 48) {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
  }

  _spawnProofHostiles() {
    const g = this.game;
    g.enemies.beginMissionRun('v19-stream', 4);
    this.hostiles.length = 0;
    const positions = [
      { x: -72, z: -72, route: 0, id: 'v19-hostile-a', kind: 'rifleman' },
      { x: -72, z: -79, route: 1, id: 'v19-hostile-b', kind: 'patrol' },
    ];
    for (let i = 0; i < positions.length; i++) {
      const spec = positions[i];
      const pos = new THREE.Vector3(spec.x, 0, spec.z);
      const ok = g.enemies._spawnAuthoredAt(
        { pos, route: spec.route, kind: spec.kind, id: spec.id },
        pos, 'v19-region-proof', spec.id, 'v19-region-proof', 4100 + i,
      );
      if (ok) this.hostiles.push(g.enemies.list[g.enemies.list.length - 1]);
    }
    // Existing hostile squad coordination: one actor's contact is shared via
    // the unchanged EnemyManager radio path; this adds no friendly AI.
    if (this.hostiles.length > 1) {
      this.game.enemies.shareLastKnown(new THREE.Vector3(96, 0, -72), this.hostiles[0]);
    }
  }

  /** Called once per rendered frame from Game._loop (additive hook). */
  update(dt, rawMs) {
    if (!this.active) return;
    this.telemetry.recordFrame(rawMs == null ? dt * 1000 : rawMs);
    const p = this.game.player.pos;
    const logical = this.coords.fromRender(p, this._logicalPlayer);
    const velocity = this.game.player.vel || { x: 0, z: 0 };
    this.cells.update(logical, { x: velocity.x || 0, z: velocity.z || 0 });
    this._syncDependencyPins();
    this._maybeRebase(logical);
    const key = this.coords.cellKeyOf(logical.x, logical.z);
    if (key !== this.currentCell) {
      this.currentCell = key;
      // Cell transitions intentionally do not reload the mission shell.
    }
    this.lastPosition = { x: logical.x, y: logical.y || 0, z: logical.z };
    this._syncCounts();
  }

  _syncDependencyPins() {
    for (const key of [...this.cells.pins.keys()]) {
      let used = false;
      for (const enemy of this.game.enemies.list || []) {
        if (!enemy || enemy.alive === false) continue;
        const k = this.coords.cellKeyOf(enemy.pos.x, enemy.pos.z);
        if (k === key) { used = true; break; }
      }
      if (!used) this.cells.unpin(key, 'hostile');
    }
    for (const enemy of this.game.enemies.list || []) {
      if (!enemy || enemy.alive === false) continue;
      this.cells.pin(this.coords.cellKeyOf(enemy.pos.x, enemy.pos.z), 'hostile');
    }
  }

  _maybeRebase(logical) {
    const render = this.game.player.pos;
    if (!this.coords.shouldRebase(render)) return;
    const newOrigin = { x: logical.x, y: 0, z: logical.z };
    this.rebase(newOrigin);
  }

  /**
   * Translate all render-side references while preserving logical positions.
   * Direction vectors (viewDir, velocity) are intentionally not translated.
   */
  rebase(newOrigin) {
    const g = this.game;
    const vectors = [];
    const objects = [];
    const translate = [];

    vectors.push(g.player.pos, g.player.lastSafePos, g.player.headPos);
    for (const enemy of g.enemies.list || []) {
      if (!enemy) continue;
      vectors.push(enemy.pos);
      if (enemy.box) { objects.push(enemy.box); }
      vectors.push(enemy.lastKnown, enemy.suspicionPoint, enemy.searchPoint, enemy.wanderOrigin);
      const route = Array.isArray(enemy.route)
        ? enemy.route
        : (Array.isArray(g.world.patrolRoutes?.[enemy.route]) ? g.world.patrolRoutes[enemy.route] : []);
      for (const v of route) vectors.push(v);
      for (const v of Array.isArray(enemy.navPath) ? enemy.navPath : []) {
        if (v && typeof v === 'object') vectors.push(v);
      }
    }
    for (const vehicle of g.vehicles.list || []) {
      if (!vehicle) continue;
      objects.push(vehicle);
      if (vehicle.box) objects.push(vehicle.box);
    }
    for (const grenade of g.grenades || []) {
      if (grenade && grenade.pos) vectors.push(grenade.pos);
    }
    for (const route of Object.values(g.world.patrolRoutes || {})) {
      for (const v of route || []) vectors.push(v);
    }
    if (g.world.spawnPoint) vectors.push(g.world.spawnPoint);
    for (const rec of this.cells.cells.values()) {
      if (rec.state !== CellState.RESIDENT || !rec.resource) continue;
      objects.push(rec.resource.group);
    }
    translate.push((delta) => this.physicsRegistry.translate(delta));

    const result = this.coords.rebaseTo(newOrigin, { vectors: vectors.filter(Boolean), objects, translate });
    if (g.player._applyCamera) g.player._applyCamera();
    this.telemetry.recordRebase(result.count);
    this._syncCounts();
    return {
      ...result,
      logical: { ...this._logicalPlayer },
      render: { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z },
    };
  }

  // -------------------------------------------------------------------------
  // Cell resource registration
  // -------------------------------------------------------------------------
  _loadCell(rec) {
    const key = cellKey(rec.cx, rec.cz);
    const existing = this.cells.resourceOf(key);
    if (existing) {
      this.telemetry.recordDuplicateRejected();
      throw new Error(`duplicate load refused for ${key}`);
    }
    return buildTerrainCell(key, {
      cellSize: this.cellSize,
      heightAt: this.options.heightAt,
      biomeAt: this.options.biomeAt,
    });
  }

  _onLoaded(rec) {
    const resource = rec.resource;
    const offset = { x: -this.coords.origin.x, y: -this.coords.origin.y, z: -this.coords.origin.z };
    resource.group.position.set(offset.x, offset.y, offset.z);
    if (resource.group.parent !== this.group) this.group.add(resource.group);
    this.physicsRegistry.register(rec.key, resource.colliders, offset);
    this.navigation.register(rec.key, resource.navFragment);
    for (const entity of resource.entities) {
      if (this.entities.has(entity.id)) {
        this.telemetry.recordDuplicateRejected();
        continue;
      }
      this.entities.set(entity.id, { ...entity, cellKey: rec.key });
      if (this.pendingEntityStates[entity.id]) {
        entity.applyState(this.pendingEntityStates[entity.id]);
        delete this.pendingEntityStates[entity.id];
      }
    }
    this.telemetry.recordLoad(rec.loadMs, rec.key);
    this._cacheCellMetadata(rec, resource);
    this._syncCounts();
  }

  /** Non-blocking, on-demand world-content cache write. Never gates gameplay. */
  _cacheCellMetadata(rec, resource) {
    if (!this.swCacheEnabled || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
    const data = {
      biome: resource.biome,
      bounds: resource.bounds,
      entityIds: resource.entities.map(e => e.id),
      height: 0,
    };
    const send = (sw) => {
      if (!sw || typeof sw.postMessage !== 'function') return;
      try {
        sw.postMessage({ type: 'V19_CACHE_CELL', cellKey: rec.key, schema: 'v19-A', data });
      } catch (e) { /* offline cache is best-effort; never fail a cell load */ }
    };
    if (navigator.serviceWorker.controller) send(navigator.serviceWorker.controller);
    else navigator.serviceWorker.ready.then(reg => send(reg.active)).catch(() => {});
  }

  _unloadCell(resource, rec, meta) {
    if (!resource) return;
    if (meta && (meta.stale || meta.failed)) {
      try { resource.dispose(); } catch (e) { console.warn('v19 stale cell disposal', e); }
      return;
    }
    this.physicsRegistry.unregister(rec.key);
    this.navigation.unregister(rec.key);
    for (const [id, entry] of this.entities) {
      if (entry.cellKey !== rec.key) continue;
      // Preserve mutable test-entity state across unload/reload, not just save.
      this.pendingEntityStates[id] = { cellKey: rec.key, active: !!entry.object?.userData?.active };
      this.entities.delete(id);
    }
    resource.dispose();
    this._syncCounts();
  }

  _onUnloaded(rec) {
    this.telemetry.recordUnload(rec.unloadMs || 0, rec.key);
    this._syncCounts();
  }

  _onFailed(rec) {
    this.telemetry.recordFailure(rec.key, rec.error);
    this._syncCounts();
  }

  _syncCounts() {
    let geometries = 0;
    let geometryBytes = 0;
    const textures = new Set();
    this.group.traverse((o) => {
      if (o.geometry) {
        geometries++;
        for (const attr of Object.values(o.geometry.attributes || {})) {
          if (attr && attr.array && attr.array.byteLength) geometryBytes += attr.array.byteLength;
        }
        if (o.geometry.index && o.geometry.index.array) geometryBytes += o.geometry.index.array.byteLength;
      }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) if (m && m.map) textures.add(m.map.uuid);
    });
    this.telemetry.setCounts({
      terrain: this.cells.residentKeys().length,
      colliders: this.physicsRegistry.total,
      nav: this.navigation.size,
      entities: this.entities.size,
      geometries,
      textures: textures.size,
      geometryBytes,
    });
  }

  // -------------------------------------------------------------------------
  // Deterministic test hooks (used by browser evidence, not exposed in UI)
  // -------------------------------------------------------------------------
  setLogicalPosition(x, z) {
    const render = this.coords.toRender({ x, y: 0, z });
    this.game.player.pos.set(render.x, render.y, render.z);
    if (this.game.player.vel) this.game.player.vel.set(0, 0, 0);
    if (this.game.player.lastSafePos) this.game.player.lastSafePos.copy(this.game.player.pos);
    if (this.game.player._applyCamera) this.game.player._applyCamera();
    this.update(1 / 60, 16.7);
    return this.telemetrySnapshot();
  }

  stepSimulation(seconds, dt = 0.05) {
    const steps = Math.max(1, Math.ceil(seconds / dt));
    for (let i = 0; i < steps; i++) {
      this.game.enemies.update(dt);
      this.update(dt, dt * 1000);
    }
    return this.telemetrySnapshot();
  }

  setCellFailure(key, enabled) {
    this.cells.forceFailure(key, enabled);
  }

  retryCell(key) {
    return this.cells.retry(key);
  }

  telemetrySnapshot() {
    return this.telemetry.snapshot({
      currentCell: this.currentCell,
      residentCount: this.cells.residentKeys().length,
      queueLength: this.cells.queueLength(),
      cellStates: Object.fromEntries([...this.cells.cells.values()].map(r => [r.key, r.state])),
    });
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------
  save(storage = globalThis.localStorage) {
    const logical = this.coords.fromRender(this.game.player.pos);
    const entities = {};
    for (const [id, entry] of this.entities) entities[id] = { cellKey: entry.cellKey, active: !!entry.object?.userData?.active };
    const state = createWorldSnapshot({
      player: { logical },
      origin: this.coords.origin,
      yaw: this.game.player.yaw,
      health: this.game.player.health,
      entities,
      cells: this.cells.residentKeys(),
      savedAt: Date.now(),
    });
    return saveWorldState(storage, state);
  }

  restore(storage = globalThis.localStorage) {
    const loaded = loadWorldState(storage);
    const state = loaded.recovered ? emptyWorldState() : loaded.state;
    this.coords.origin = { ...state.origin };
    const r = this.coords.toRender(state.player.logical);
    this.game.player.pos.set(r.x, r.y, r.z);
    if (this.game.player.lastSafePos) this.game.player.lastSafePos.copy(this.game.player.pos);
    this.game.player.yaw = state.player.yaw;
    this.game.player.health = state.player.health;
    if (this.game.player._applyCamera) this.game.player._applyCamera();
    this.pendingEntityStates = { ...state.entities };
    for (const [id, wanted] of Object.entries(this.pendingEntityStates)) {
      const entry = this.entities.get(id);
      if (entry && entry.applyState) {
        entry.applyState(wanted);
        delete this.pendingEntityStates[id];
      }
    }
    this.cells.update(this.coords.fromRender(this.game.player.pos));
    this._logicalPlayer = { ...state.player.logical };
    return { ...loaded, state };
  }

  /** Stop streaming resources without tearing down campaign systems. */
  dispose() {
    this.active = false;
    this.cells.dispose();
    this.physicsRegistry.dispose();
    this.navigation.fragments.clear();
    this.entities.clear();
    if (this.group.parent) this.group.parent.remove(this.group);
    this.group.clear();
  }
}

export default StreamingWorld;
