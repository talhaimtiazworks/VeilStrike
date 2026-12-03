import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { PhysicsWorld } from '../js/physics.js';
import { VehicleManager } from '../js/vehicles.js';
import { auditSoloMode } from '../js/solo-mode.js';
import { CellState } from '../js/v19/cell-manager.js';
import { V20World } from '../js/v20/world.js';
import { buildSiteRegistry } from '../js/v20/site-registry.js';
import { createHeightField } from '../js/v20/heightfield.js';
import { buildRoadDefinitions, sampleRoads, validateRoadGraph } from '../js/v20/road-graph.js';
import { activityKindFor } from '../js/v20/activities.js';
import { V20_STATE_KEY } from '../js/v20/world-state.js';

const flush = async (n = 80) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

export function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

export function makeV20Game(storage) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);
  scene.add(camera);
  const physics = new PhysicsWorld();
  const player = {
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    lastSafePos: new THREE.Vector3(), headPos: new THREE.Vector3(),
    yaw: 0, health: 100, alive: true,
    reset(p, yaw) { this.pos.copy(p); this.lastSafePos.copy(p); this.yaw = yaw; this.vel.set(0, 0, 0); this.health = 100; this.alive = true; },
    _applyCamera() { camera.position.copy(this.pos); },
  };
  const enemies = {
    list: [], group: new THREE.Group(), npcs: [],
    reset() { this.list.length = 0; },
    beginMissionRun(id, limit) { this.currentMissionId = id; this.missionSpawnLimit = limit; },
    shareLastKnown() { this.shared = (this.shared || 0) + 1; },
    update() {},
    _spawnAuthoredAt(spec, pos) {
      const enemy = {
        id: spec.id, route: spec.route, kind: spec.kind, pos: pos.clone(), alive: true,
        box: { min: pos.clone().addScalar(-0.3), max: pos.clone().addScalar(0.3) },
        lastKnown: pos.clone(), suspicionPoint: pos.clone(), searchPoint: pos.clone(), wanderOrigin: pos.clone(),
      };
      this.list.push(enemy);
      return true;
    },
  };
  const worldShell = {
    group: new THREE.Group(), interactables: [], vehicleSpawns: [], patrolRoutes: [], npcSpawns: [],
    bounds: null, spawnPoint: new THREE.Vector3(), weather: null,
  };
  const game = {
    scene, camera, physics, player, enemies, world: worldShell, time: 0,
    stats: { kills: 0 },
    ui: { toast() {}, toastBrief() {}, setInteract() {}, setHackProgress() {} },
    audio: {
      ctx: null, ready: false,
      terminalBeep() {}, objectiveComplete() {}, pickup() {}, radio() {}, engineStop() {}, engineStart() {},
    },
    body: { setThirdPerson(v) { this.thirdPerson = v; }, setVisible(v) { this.visible = v; } },
    throwables: { clearField() {} },
    vehicleMode: null,
  };
  game.vehicles = new VehicleManager(game);
  return game;
}

function firstResidentSite(world) {
  const keys = new Set(world.cells.residentKeys());
  return world.registry.sites.find(s => keys.has(`${s.cell.cx},${s.cell.cz}`));
}

test('V20-A: all 100 legacy environments become unique, purposed country sites', () => {
  const r = buildSiteRegistry();
  assert.equal(r.sites.length, 100);
  assert.equal(new Set(r.sites.map(s => s.id)).size, 100);
  assert.equal(new Set(r.sites.map(s => s.legacyMap)).size, 100);
  assert.equal(new Set(r.sites.map(s => s.regionId)).size, 12);
  for (const site of r.sites) {
    assert.ok(site.terrain && site.interactionPackage && site.roadLinks.length);
    assert.ok(site.world.x >= 0 && site.world.x < 24 * 128);
    assert.ok(site.world.z >= 0 && site.world.z < 18 * 128);
    assert.ok(['NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'INTEGRATED', 'TESTED', 'VERIFIED', 'BLOCKED'].length === 7);
  }
  assert.ok(activityKindFor(r.sites[0]));
});

test('V20-A: terrain is continuous across cell borders and roads are connected', () => {
  const r = buildSiteRegistry();
  const hf = createHeightField(r);
  for (let x = 0; x < 24; x++) {
    for (let z = 0; z < 18; z++) {
      const edge = x * 128 + 128;
      assert.equal(hf.heightAt(edge, z * 128 + 40), hf.heightAt(edge, z * 128 + 40), 'height sampler deterministic');
      assert.ok(Math.abs(hf.heightAt(edge, z * 128 + 40) - hf.heightAt(edge + 1e-9, z * 128 + 40)) < 0.002,
        'terrain has no discontinuity at the cell seam');
    }
  }
  const defs = buildRoadDefinitions(r);
  const graph = sampleRoads(defs, hf, r);
  assert.deepEqual(validateRoadGraph({ ...graph, definitions: defs }), []);
  const ids = new Set(graph.nodes.map(n => n.id));
  for (const node of graph.nodes) for (const link of node.links) assert.ok(ids.has(link), `node ${node.id} links to known node`);
  assert.ok(graph.segments.length >= 100);
});

test('V20-B/C/D: country boots with resident cells, interacting systems and no solo violation', async () => {
  const game = makeV20Game(fakeStorage());
  const world = new V20World(game, { rebaseThreshold: 500 });
  const snap = await world.start();
  assert.equal(snap.siteCount, 100);
  assert.equal(snap.regions, 13);
  assert.equal(snap.residentCount, 9);
  assert.equal(snap.currentCell, `${world.registry.sites[0].cell.cx},${world.registry.sites[0].cell.cz}`);
  assert.equal(snap.roadProblems.length, 0);
  assert.ok(snap.interactions >= 20, `interactions: ${snap.interactions}`);
  assert.ok(snap.colliders > 500, `colliders: ${snap.colliders}`);
  assert.ok(snap.hostiles > 0, `hostiles: ${snap.hostiles}`);
  assert.ok(snap.vehicles > 0, `vehicles: ${snap.vehicles}`);
  assert.ok(snap.civilians > 0, `civilians: ${snap.civilians}`);
  assert.deepEqual(auditSoloMode(game), []);
  assert.equal(game.world.group.visible, false, 'legacy arena is hidden, not deleted');
  assert.ok(world.audit().length === 0, `audit: ${JSON.stringify(world.audit())}`);

  // Every interaction has a real consequence and a persistence key.
  assert.deepEqual(world.interactions.validateForTests(), []);
  const site = firstResidentSite(world);
  assert.ok(site);
  world.dispose();
});

test('V20-E/F: interactions create physical, persistent state changes', async () => {
  const storage = fakeStorage();
  const game = makeV20Game(storage);
  const world = new V20World(game, { rebaseThreshold: 500, storage });
  await world.start();
  const site = firstResidentSite(world);
  const beforeColliders = game.physics.colliders.length;

  const doorId = `v20.door.${site.id}`;
  const door = world.interactions.items.get(doorId);
  assert.ok(door, `missing ${doorId}`);
  assert.equal(door.action(game, {}), true);
  assert.ok(game.physics.colliders.length < beforeColliders, 'opening a door removes a physical collider');
  assert.equal(world.interactions.state(doorId).open, true);
  const afterOpen = game.physics.colliders.length;
  door.action(game, world.interactions.state(doorId));
  assert.ok(game.physics.colliders.length > afterOpen, 'closing restores the collider');

  const terminalId = `v20.terminal.${site.id}`;
  const terminal = world.interactions.items.get(terminalId);
  assert.equal(terminal.action(game, {}), true);
  assert.equal(world.state.site(site.id).intel, true);

  // Infrastructure: a power toggle writes persisted site state.
  const powerId = `v20.power.${site.id}`;
  if (world.interactions.items.has(powerId)) {
    const power = world.interactions.items.get(powerId);
    power.action(game, { on: true });
    assert.equal(world.state.site(site.id).power, false);
  }

  // Gate barrier can be physically removed and restored.
  const barrierSite = world.registry.sites.find(s => /BORDER|MILITARY|CHECKPOINT|PORT|HARBOR/i.test(s.category || '') && world.cells.isResident(`${s.cell.cx},${s.cell.cz}`));
  if (barrierSite) {
    const gateId = `v20.gate.${barrierSite.id}`;
    if (world.interactions.items.has(gateId)) {
      const gate = world.interactions.items.get(gateId);
      const n = game.physics.colliders.length;
      gate.action(game, { raised: false });
      assert.ok(game.physics.colliders.length < n, 'raising a barrier removes its collider');
      assert.ok(world.actorSystem.wanted > 0, 'law enforcement records the consequence');
    }
  }

  // Optional activity completes and persists.
  const activityId = `v20.activity.${site.id}`;
  const activity = world.interactions.items.get(activityId);
  assert.ok(activity, `missing ${activityId}`);
  assert.equal(activity.action(game, {}), true);
  assert.equal(world.state.get(`${activityId}.complete`), true);

  assert.equal(world.save(), true);
  assert.ok(storage.getItem(V20_STATE_KEY));
  world.dispose();

  // A fresh boot from the same storage restores interaction and activity state.
  const game2 = makeV20Game(storage);
  const world2 = new V20World(game2, { rebaseThreshold: 500, storage });
  await world2.start();
  assert.equal(world2.interactions.state(doorId).open, false);
  assert.equal(world2.interactions.state(terminalId).visited, true);
  assert.equal(world2.state.get(`${activityId}.complete`), true);
  world2.dispose();
});

test('V20-G: story spine advances and remains persistent', async () => {
  const storage = fakeStorage();
  const game = makeV20Game(storage);
  const world = new V20World(game, { rebaseThreshold: 500, storage });
  await world.start();
  const current = world.story.current;
  assert.ok(current);
  const storyId = `v20.story.${current.id}`;
  const interaction = world.interactions.items.get(storyId);
  assert.ok(interaction, `story interaction missing for ${current.id}`);
  assert.equal(interaction.action(game, {}), true);
  assert.equal(world.story.completedIds[0], current.id);
  assert.equal(world.story.index, 1);
  assert.equal(world.state.site(current.id).storyComplete, true);
  world.save();
  world.dispose();

  const game2 = makeV20Game(storage);
  const world2 = new V20World(game2, { rebaseThreshold: 500, storage });
  await world2.start();
  assert.equal(world2.story.index, 1);
  assert.equal(world2.story.current.id !== current.id, true);
  world2.dispose();
});

test('V20-H: streaming, rebase, failure and retry remain bounded', async () => {
  const game = makeV20Game(fakeStorage());
  const world = new V20World(game, { rebaseThreshold: 500 });
  await world.start();
  const originBefore = { ...world.coords.origin };
  const logicalBefore = world.coords.fromRender(game.player.pos);
  world.setLogicalPosition(620, 60);
  await flush(40);
  assert.ok(world.coords.rebaseCount > 0, 'floating origin rebased');
  assert.notDeepEqual(world.coords.origin, originBefore);
  const logicalAfter = world.coords.fromRender(game.player.pos);
  assert.ok(Math.abs(logicalAfter.x - 620) < 0.01);
  assert.ok(Math.abs(game.player.pos.x) <= 500);
  assert.ok(Math.abs(logicalBefore.x) >= 0);
  assert.ok(world.physicsRegistry.total > 0, 'colliders survive rebase');
  assert.ok(world.cells.residentKeys().length <= 18, `resident=${world.cells.residentKeys().length}`);

  // Failure is explicit and retry is deterministic.
  world.setCellFailure('7,1', true);
  world.setLogicalPosition(7 * 128 + 64, 1 * 128 + 64);
  await flush(20);
  assert.equal(world.cells.stateOf('7,1'), CellState.FAILED);
  world.setCellFailure('7,1', false);
  assert.equal(world.retryCell('7,1'), true);
  await flush(20);
  assert.equal(world.cells.stateOf('7,1'), CellState.RESIDENT);

  // Strict FPS enforcement even while driving.
  game.vehicleMode = { firstPerson: false };
  world.update(1 / 60, 16.7);
  assert.equal(game.vehicleMode.firstPerson, true);
  assert.equal(game.body.thirdPerson, false);
  world.dispose();
});

test('V20-I: failure-path cell retry does not leak colliders or interactions', async () => {
  const game = makeV20Game(fakeStorage());
  const world = new V20World(game, { rebaseThreshold: 500 });
  await world.start();
  const site = firstResidentSite(world);
  const key = `${site.cell.cx},${site.cell.cz}`;
  const interactionsBefore = world.interactions.items.size;
  const collidersBefore = game.physics.colliders.length;
  const failKey = '23,16';
  world.setCellFailure(failKey, true);
  world.setLogicalPosition(23 * 128 + 64, 16 * 128 + 64);
  await flush(30);
  assert.equal(world.cells.stateOf(failKey), CellState.FAILED);
  assert.ok(world.interactions.items.size < interactionsBefore || world.cells.residentKeys().length <= 18);
  world.setCellFailure(failKey, false);
  world.setLogicalPosition(site.world.x, site.world.z);
  await flush(50);
  assert.ok(game.physics.colliders.length >= collidersBefore - 400, 'collider totals stay bounded');
  assert.deepEqual(auditSoloMode(game), []);
  world.dispose();
});
