import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { WorldCoordinates, cellKey, parseCellKey } from '../js/v19/world-coordinates.js';
import { CellManager, CellState } from '../js/v19/cell-manager.js';
import { buildTerrainCell, terrainHeight } from '../js/v19/terrain-cell.js';
import { CellPhysicsRegistry } from '../js/v19/cell-physics.js';
import { CellNavigation, RegionalScheduler } from '../js/v19/cell-navigation.js';
import {
  WORLD_STATE_KEY, LEGACY_PROGRESS_KEY, createWorldSnapshot,
  validateWorldState, saveWorldState, loadWorldState,
} from '../js/v19/world-state.js';
import { StreamingTelemetry } from '../js/v19/streaming-telemetry.js';
import { StreamingWorld } from '../js/v19/streaming-world.js';
import { PhysicsWorld } from '../js/physics.js';

const flush = async (n = 48) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

function cellsAround(player, radiusX = 1, radiusZ = radiusX) {
  const coords = new WorldCoordinates();
  return coords.residentCells(player, radiusX, radiusZ).map(c => ({ ...c, key: cellKey(c.cx, c.cz) }));
}

// ---------------------------------------------------------------------------
test('A: world coordinates handle negative, large and boundary positions', () => {
  const coords = new WorldCoordinates({ cellSize: 128 });
  assert.deepEqual(coords.cellOf(-0.01, -128.01), { cx: -1, cz: -2 });
  assert.deepEqual(coords.localOf(-1, -129), { cx: -1, cz: -2, x: 127, z: 127 });
  const world = coords.worldOf(-1000000, 2000000, 37.5, 91.25);
  assert.deepEqual(coords.cellOf(world.x, world.z), { cx: -1000000, cz: 2000000 });
  assert.deepEqual(coords.localOf(world.x, world.z), { cx: -1000000, cz: 2000000, x: 37.5, z: 91.25 });
  assert.deepEqual(parseCellKey('-12,7'), { cx: -12, cz: 7 });
  assert.equal(parseCellKey('bad'), null);
  assert.equal(coords.residentCells({ x: 0, z: 0 }).length, 9);
  assert.equal(coords.residentCells({ x: 0, z: 0 })[0].key, undefined); // entries carry cx/cz, not string keys
});

test('A: rebase translates render references without changing logical positions', () => {
  const coords = new WorldCoordinates({ cellSize: 128 });
  const player = new THREE.Vector3(600, 0, -400);
  const enemy = { pos: new THREE.Vector3(580, 0, -410), box: { min: new THREE.Vector3(579, 0, -411), max: new THREE.Vector3(581, 2, -409) } };
  const vehicle = { pos: new THREE.Vector3(590, 0, -400) };
  const group = new THREE.Object3D();
  group.position.set(0, 0, 0);
  let translated = null;
  const result = coords.rebaseTo({ x: 600, y: 0, z: -400 }, {
    vectors: [player, enemy.pos],
    objects: [enemy.box, vehicle, group],
    translate: [delta => { translated = delta; }],
  });
  assert.deepEqual(result.delta, { x: -600, y: 0, z: 400 });
  assert.deepEqual(player, new THREE.Vector3(0, 0, 0));
  assert.deepEqual(enemy.pos, new THREE.Vector3(-20, 0, -10));
  assert.deepEqual(vehicle.pos, new THREE.Vector3(-10, 0, 0));
  assert.deepEqual(group.position, new THREE.Vector3(-600, 0, 400));
  assert.deepEqual(translated, { x: -600, y: 0, z: 400 });
  assert.deepEqual(coords.fromRender(player), { x: 600, y: 0, z: -400 });
  assert.equal(coords.rebaseCount, 1);
});

// ---------------------------------------------------------------------------
test('B: cell states, atomic loads, cancellation, failure and retry are explicit', async () => {
  let resolver = null;
  const created = [];
  const disposed = [];
  let clock = 1000;
  const manager = new CellManager({
    cellSize: 128,
    maxConcurrentLoads: 1,
    now: () => clock,
    loader: (rec) => {
      if (rec.key === '9,9') throw new Error('failed cell');
      const r = { key: rec.key };
      created.push(r);
      return new Promise(resolve => { resolver = resolve; });
    },
    unloader: (resource) => { if (resource) disposed.push(resource.key); },
  });
  const desired = [{ key: '0,0', cx: 0, cz: 0, priority: 0 }];
  manager.update({ x: 0, z: 0 }, null, desired);
  assert.equal(manager.stateOf('0,0'), CellState.LOADING);
  manager.invalidate('0,0');
  let late = { key: '0,0' };
  resolver(late);
  await flush();
  assert.equal(manager.stateOf('0,0'), CellState.QUEUED, 'invalidated result must not become resident');
  assert.equal(manager.resourceOf('0,0'), null);
  assert.ok(disposed.includes('0,0'), 'stale resource disposed');

  // The invalidated request is reloaded and becomes resident exactly once.
  resolver = null;
  manager.pump();
  assert.equal(manager.stateOf('0,0'), CellState.LOADING);
  resolver({ key: '0,0' });
  await flush();
  assert.equal(manager.stateOf('0,0'), CellState.RESIDENT);
  assert.equal(manager.residentKeys().length, 1);
  assert.equal(manager.stats().duplicateLoads, undefined);

  manager.update({ x: 0, z: 0 }, null, [{ key: '9,9', cx: 9, cz: 9, priority: 0 }]);
  manager.unloadCell('0,0', { force: true });
  await flush();
  assert.equal(manager.stateOf('0,0'), CellState.UNLOADED);
  assert.equal(manager.stateOf('9,9'), CellState.FAILED);
  assert.equal(manager.cells.get('9,9').retryAt, 2000);
  manager.update({ x: 0, z: 0 }, null, [{ key: '9,9', cx: 9, cz: 9, priority: 0 }]);
  assert.equal(manager.stateOf('9,9'), CellState.FAILED, 'failed cells do not hot-loop');
  clock = 2001;
  assert.equal(manager.retry('9,9'), true);
  assert.equal(manager.stateOf('9,9'), CellState.FAILED, 'retry immediately fails again by design');
  manager.dispose();
});

test('B: resident-window prioritisation follows movement direction', () => {
  const started = [];
  const manager = new CellManager({
    loader: (rec) => { started.push(rec.key); return { key: rec.key }; },
    maxConcurrentLoads: 1,
  });
  manager.update({ x: 0, z: 0 }, { x: 1, z: 0 });
  assert.equal(started[0], '0,0', 'the player cell always loads first');
  assert.ok(
    manager.cells.get('1,0').priority < manager.cells.get('-1,0').priority,
    'ahead cell outranks the cell behind the movement direction',
  );
  assert.equal(manager.queueLength(), 8);
  assert.equal(manager.stats().desired, 9);
  manager.dispose();
});

test('B: dependency pins protect resident cells from off-window unload', async () => {
  const manager = new CellManager({ loader: rec => ({ key: rec.key }) });
  manager.update({ x: 0, z: 0 });
  await flush();
  manager.pin('-1,-1', 'hostile');
  manager.update({ x: 400, z: 0 });
  assert.equal(manager.stateOf('-1,-1'), CellState.RESIDENT);
  assert.equal(manager.stateOf('0,0'), CellState.UNLOADED);
  manager.unpin('-1,-1', 'hostile');
  manager.update({ x: 400, z: 0 });
  assert.equal(manager.stateOf('-1,-1'), CellState.UNLOADED);
  manager.dispose();
});

// ---------------------------------------------------------------------------
test('C: terrain cells are deterministic, edge-continuous and disposable', () => {
  const a = buildTerrainCell('-1,0', { cellSize: 128 });
  const b = buildTerrainCell('0,0', { cellSize: 128 });
  const aFloor = a.colliders.find(c => c.opts.tag === 'v19-terrain');
  const bFloor = b.colliders.find(c => c.opts.tag === 'v19-terrain');
  assert.equal(aFloor.max.x, bFloor.min.x, 'terrain colliders meet exactly at the cell edge');
  assert.equal(terrainHeight(1e7, -1e7), 0);
  assert.equal(a.biome, 'urban');
  assert.equal(b.biome, 'urban');
  assert.equal(buildTerrainCell('2,0').biome, 'rural');
  assert.equal(buildTerrainCell('1,0').biome, 'transition');
  const again = buildTerrainCell('0,0', { cellSize: 128 });
  assert.deepEqual(
    b.colliders.map(c => [c.min.x, c.min.z, c.max.y]),
    again.colliders.map(c => [c.min.x, c.min.z, c.max.y]),
    'same cell produces identical collider layout',
  );
  assert.equal(b.entities[0].id, 'beacon:0,0');
  again.dispose();
  const parent = new THREE.Group();
  parent.add(a.group);
  a.dispose();
  assert.equal(a.group.parent, null);
  assert.equal(a.group.children.length, 0);
  b.dispose();
});

test('D: cell colliders register, support boundary raycasts and unregister cleanly', () => {
  const physics = new PhysicsWorld();
  const registry = new CellPhysicsRegistry(physics);
  const left = buildTerrainCell('-1,0');
  const right = buildTerrainCell('0,0');
  registry.register('-1,0', left.colliders);
  registry.register('0,0', right.colliders);
  assert.equal(registry.total, left.colliders.length + right.colliders.length);
  const down = new THREE.Vector3(0, -1, 0);
  for (const x of [-0.6, 0, 0.6]) {
    const hit = physics.raycast(new THREE.Vector3(x, 4, 20), down, 10);
    assert.ok(hit, `floor raycast at x=${x}`);
    assert.ok(Math.abs(hit.point.y) < 1e-6);
  }
  assert.throws(() => registry.register('-1,0', left.colliders), /duplicate collider registration/);
  registry.unregister('0,0');
  assert.equal(registry.has('0,0'), false);
  const hit = physics.raycast(new THREE.Vector3(128.6, 4, 20), down, 10);
  assert.equal(hit, null, 'unloaded cell has no collision');
  registry.dispose();
  assert.equal(physics.colliders.length, 0);
  left.dispose(); right.dispose();
});

test('E: navigation has cross-cell links and refuses unloaded destinations', () => {
  const scheduler = new RegionalScheduler();
  const nav = new CellNavigation({ scheduler });
  nav.register('-1,0', buildTerrainCell('-1,0').navFragment);
  nav.register('0,0', buildTerrainCell('0,0').navFragment);
  const route = nav.requestRoute({ x: -60, z: 0 }, { x: 60, z: 0 }, {
    cellKeyOf: p => cellKey(Math.floor(p.x / 128), Math.floor(p.z / 128)),
  });
  assert.equal(route.status, 'READY');
  assert.ok(route.waypoints.some(w => w.x === 0), 'route contains the shared edge portal');
  assert.equal(route.waypoints.at(-1).cellKey, '0,0');
  nav.unregister('0,0');
  const blocked = nav.requestRoute({ x: -60, z: 0 }, { x: 60, z: 0 }, {
    cellKeyOf: p => cellKey(Math.floor(p.x / 128), Math.floor(p.z / 128)),
  });
  assert.equal(blocked.status, 'BLOCKED_UNLOADED');
  assert.ok(blocked.missingCells.includes('0,0'));
  assert.ok(scheduler.drain().some(r => r.keys.includes('0,0')));
});

// ---------------------------------------------------------------------------
test('F: world saves are versioned, validated and isolated from legacy progress', () => {
  const storage = fakeStorage();
  storage.setItem(LEGACY_PROGRESS_KEY, JSON.stringify({ completedCount: 17 }));
  const state = createWorldSnapshot({
    player: { logical: { x: -1234.5, y: 0, z: 987.25 } },
    origin: { x: -1200, y: 0, z: 1000 },
    entities: { 'beacon:0,0': { active: true }, 'bad id!': { active: true } },
    cells: ['-1,0', '0,0', 'bad-key'],
  });
  assert.equal(state.version, 1);
  assert.equal(state.entities['bad id!'], undefined);
  assert.deepEqual(state.cells, ['-1,0', '0,0']);
  assert.equal(saveWorldState(storage, state).ok, true);
  const loaded = loadWorldState(storage);
  assert.equal(loaded.recovered, false);
  assert.deepEqual(loaded.state.player.logical, { x: -1234.5, y: 0, z: 987.25 });
  assert.equal(storage.getItem(LEGACY_PROGRESS_KEY), JSON.stringify({ completedCount: 17 }));
  storage.setItem(WORLD_STATE_KEY, '{not json');
  const recovered = loadWorldState(storage);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.state.player.logical.x, 0);
  assert.equal(storage.getItem(WORLD_STATE_KEY), null);
  assert.equal(validateWorldState({ version: 99, player: {}, origin: {}, entities: {} }).ok, false);
  assert.equal(validateWorldState({ version: 1, player: { logical: { x: NaN, y: 0, z: 0 } }, origin: {}, entities: {} }).ok, false);
});

// ---------------------------------------------------------------------------
test('G: telemetry separates measured, estimated and unsupported values', () => {
  const t = new StreamingTelemetry({ now: () => 0 });
  for (const ms of [10, 20, 30, 40, 50]) t.recordFrame(ms);
  t.recordLoad(12, '0,0');
  t.recordUnload(4, '0,0');
  t.recordFailure('1,0', 'test');
  t.setCounts({ terrain: 9, colliders: 36, nav: 9 });
  const s = t.snapshot({ currentCell: '0,0', residentCount: 9, queueLength: 0 });
  assert.equal(s.frame.samples, 5);
  assert.equal(s.frame.avgMs, 30);
  assert.equal(s.frame.p95Ms, 50);
  assert.equal(s.frame.p99Ms, 50);
  assert.equal(s.measurement.frame, 'measured');
  assert.equal(s.measurement.gpuMemory, 'unsupported');
  assert.equal(s.memory.gpuMemoryMB, null);
  assert.equal(s.counters.failures, 1);
  assert.equal(s.counts.colliders, 36);
  assert.ok(Array.isArray(s.warnings));
});

// ---------------------------------------------------------------------------
function makeStreamingGame() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const player = {
    pos: new THREE.Vector3(0, 0, 0),
    vel: new THREE.Vector3(),
    lastSafePos: new THREE.Vector3(),
    headPos: new THREE.Vector3(),
    yaw: 0,
    health: 100,
    reset(p, yaw) { this.pos.copy(p); this.yaw = yaw; this.health = 100; },
    _applyCamera() { camera.position.copy(this.pos); },
  };
  const enemies = {
    list: [], group: new THREE.Group(), npcs: [],
    reset() { this.list.length = 0; },
    beginMissionRun() {},
    shareLastKnown() { this.shared = (this.shared || 0) + 1; },
    update(dt) { for (const e of this.list) if (e && e.update) e.update(dt); },
    _spawnAuthoredAt(spec, pos) {
      const enemy = {
        id: spec.id, route: spec.route, pos: pos.clone(),
        box: { min: new THREE.Vector3(pos.x - 0.3, 0, pos.z - 0.3), max: new THREE.Vector3(pos.x + 0.3, 2, pos.z + 0.3) },
        lastKnown: new THREE.Vector3(), suspicionPoint: new THREE.Vector3(),
        searchPoint: new THREE.Vector3(), wanderOrigin: pos.clone(),
        alive: true,
        update() {
          this.pos.x += 0.5;
          this.box.min.x = this.pos.x - 0.3;
          this.box.max.x = this.pos.x + 0.3;
        },
      };
      this.list.push(enemy);
      return true;
    },
  };
  const vehicle = {
    pos: new THREE.Vector3(590, 0, -400),
    box: { min: new THREE.Vector3(589, 0, -402), max: new THREE.Vector3(591, 2, -398) },
  };
  return {
    scene, camera, player, enemies,
    physics: new PhysicsWorld(),
    world: { group: new THREE.Group(), bounds: null, patrolRoutes: [], spawnPoint: new THREE.Vector3(), npcSpawns: [] },
    vehicles: { list: [vehicle], reset() {} },
    throwables: { clearField() {} },
  };
}

test('H/I: opt-in streaming proof loads, streams, rebases, persists and stays solo', async () => {
  const game = makeStreamingGame();
  const world = new StreamingWorld(game, { rebaseThreshold: 500 });
  await world.start();
  assert.equal(world.cells.residentKeys().length, 9);
  assert.equal(world.currentCell, '0,0');
  assert.equal(game.enemies.list.length, 2);
  assert.equal(game.enemies.shared, 1, 'hostile squad coordination path used');
  assert.equal(game.world.group.visible, false, 'campaign shell hidden without modifying source');
  assert.equal(world.entities.has('beacon:0,0'), true);

  // Re-entering the same window must not create duplicate resources/entities.
  world.setLogicalPosition(4, 4);
  assert.equal(world.cells.residentKeys().length, 9);
  assert.equal(world.entities.size, 9);
  assert.equal(world.telemetry.counters.duplicateRejected, 0);

  // Mutable entity state survives an unload/reload cycle with a stable ID.
  world.entities.get('beacon:0,0').applyState({ active: true });
  world.setLogicalPosition(400, 0);
  await flush();
  assert.equal(world.entities.has('beacon:0,0'), false);
  world.setLogicalPosition(0, 0);
  await flush();
  assert.equal(world.entities.get('beacon:0,0').object.userData.active, true);
  assert.equal(world.entities.size, 9);

  // Move to the adjacent cell: off-window cells unload except hostile pins.
  world.setLogicalPosition(140, 0);
  assert.equal(world.currentCell, '1,0');
  const states = world.cells.stats();
  assert.ok(states.byState.RESIDENT <= 9);
  assert.equal(world.physicsRegistry.has('-1,1'), false);
  assert.equal(world.navigation.has('-1,1'), false);

  // Hostile crosses a cell boundary using the unchanged simulation interface.
  const hostile = game.enemies.list[0];
  const startKey = world.coords.cellKeyOf(hostile.pos.x, hostile.pos.z);
  hostile.pos.set(126, 0, -72);
  hostile.box.min.x = 125.7; hostile.box.max.x = 126.3;
  world.stepSimulation(2, 0.5);
  const endKey = world.coords.cellKeyOf(hostile.pos.x, hostile.pos.z);
  assert.notEqual(startKey, endKey, 'hostile crossed into the next cell');
  assert.equal(endKey, '1,-1');

  // Rebase preserves logical position and translates physics/cell render refs.
  const before = { ...world.coords.fromRender(game.player.pos) };
  const vehicle = game.vehicles.list[0];
  const vehicleXBefore = vehicle.pos.x;
  world.setLogicalPosition(620, 0);
  assert.ok(world.coords.rebaseCount > 0);
  const after = world.coords.fromRender(game.player.pos);
  assert.ok(Math.abs(after.x - 620) < 1e-6);
  assert.ok(Math.hypot(before.x, before.z) > 0);
  assert.ok(Math.abs(game.player.pos.x) < world.coords.rebaseThreshold);
  assert.ok(world.physicsRegistry.total > 0, 'colliders survive rebasing');
  assert.ok(Math.abs(vehicle.pos.x - (vehicleXBefore - 620)) < 1e-6, 'vehicle render reference rebased safely');
  assert.equal(game.camera.position.x, game.player.pos.x, 'first-person camera follows rebased player');

  // Entity state survives unload/reload and save/reload.
  const storage = fakeStorage();
  const entity = world.entities.get('beacon:1,0') || world.entities.values().next().value;
  entity.applyState({ active: true });
  assert.equal(world.save(storage).ok, true);
  const loaded = world.restore(storage);
  assert.equal(loaded.recovered, false);
  assert.ok(Math.abs(world.coords.fromRender(game.player.pos).x - after.x) < 1e-6);

  const snap = world.telemetrySnapshot();
  assert.equal(snap.currentCell, world.currentCell);
  assert.ok(snap.frame.samples > 0);
  assert.equal(snap.measurement.cell, 'measured');
  world.dispose();
  assert.equal(world.physicsRegistry.total, 0);
  assert.equal(game.scene.children.includes(world.group), false);
});

test('H/I: forced cell failure does not corrupt resident state and can be retried', async () => {
  const game = makeStreamingGame();
  const world = new StreamingWorld(game, { rebaseThreshold: 500 });
  await world.start();
  world.setCellFailure('2,0', true);
  world.setLogicalPosition(256, 0); // cell 2,0 was not resident at startup
  await flush(20);
  assert.equal(world.cells.stateOf('2,0'), CellState.FAILED);
  assert.equal(world.physicsRegistry.has('2,0'), false);
  assert.equal(world.navigation.has('2,0'), false);
  assert.equal(world.telemetry.counters.failures, 1);
  world.setCellFailure('2,0', false);
  assert.equal(world.retryCell('2,0'), true);
  await flush(20);
  assert.equal(world.cells.stateOf('2,0'), CellState.RESIDENT);
  assert.equal(world.physicsRegistry.has('2,0'), true);
  world.dispose();
});
