import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { V20World } from '../js/v20/world.js';
import { buildSiteRegistry, REGION_BLOCKS, regionCellList } from '../js/v20/site-registry.js';
import { createHeightField } from '../js/v20/heightfield.js';
import { buildRoadDefinitions, sampleRoads, validateRoadGraph } from '../js/v20/road-graph.js';
import { fakeStorage, makeV20Game } from './v20-country.test.mjs';

const flush = async (n = 80) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

test('R01: all 100 environments have distinct geographically valid locations', () => {
  const r = buildSiteRegistry();
  assert.equal(r.sites.length, 100);
  const positions = new Set(r.sites.map(s => `${s.world.x},${s.world.z}`));
  const cells = new Set(r.sites.map(s => s.cellKey));
  assert.equal(positions.size, 100, 'no exact coordinate overlaps');
  assert.equal(cells.size, 100, 'one environment per cell');
  for (const s of r.sites) {
    assert.ok(s.cell.cx >= 0 && s.cell.cx < 24 && s.cell.cz >= 0 && s.cell.cz < 18, `${s.id} inside Vaeloria`);
    assert.ok(s.world.x === (s.cell.cx + 0.5) * 128 && s.world.z === (s.cell.cz + 0.5) * 128);
  }
  // Region territories are disjoint.
  const seen = new Map();
  for (const [id, block] of Object.entries(REGION_BLOCKS)) {
    for (const c of regionCellList(id)) {
      const k = `${c.cx},${c.cz}`;
      assert.ok(!seen.has(k), `${k} claimed by ${seen.get(k)} and ${id}`);
      seen.set(k, id);
    }
  }
});

test('R02: road graph connects every site access road into one network', () => {
  const r = buildSiteRegistry();
  const hf = createHeightField(r);
  const defs = buildRoadDefinitions(r);
  const graph = sampleRoads(defs, hf, r);
  assert.deepEqual(validateRoadGraph({ ...graph, definitions: defs }), []);
  const key = p => `${p.x.toFixed(4)},${p.z.toFixed(4)}`;
  const start = graph.byCoord.get(key(defs.find(d => d.id.startsWith('SPUR-')).points[0]));
  assert.ok(start, 'first site access node exists');
  const visited = new Set([start.id]);
  const queue = [start.id];
  while (queue.length) {
    const node = graph.byId.get(queue.shift());
    for (const id of node.links) if (!visited.has(id)) { visited.add(id); queue.push(id); }
  }
  for (const d of defs.filter(d => d.id.startsWith('SPUR-'))) {
    const access = graph.byCoord.get(key(d.points[0]));
    assert.ok(access && visited.has(access.id), `${d.id} connected to the network`);
  }
  assert.equal(visited.size, graph.nodes.length, 'all road nodes are in one connected component');

  // Access roads start outside each building footprint.
  for (const site of r.sites) {
    const d = defs.find(x => x.id === `SPUR-${site.id}`);
    const dist = Math.hypot(d.points[0].x - site.world.x, d.points[0].z - site.world.z);
    assert.ok(dist >= 14, `${site.id} access road clears the building footprint`);
  }
});

test('R03/R04: exterior entry, interior collision and door persistence across streaming', async () => {
  const storage = fakeStorage();
  const game = makeV20Game(storage);
  const world = new V20World(game, { rebaseThreshold: 500, storage });
  await world.start();
  const r = buildSiteRegistry();
  const picks = [r.sites.find(s => s.regionId === 'halvard'), r.sites.find(s => s.regionId === 'morrow'), r.sites.find(s => s.regionId === 'kessren')];
  for (const site of picks) {
    world.setLogicalPosition(site.world.x, site.world.z);
    await flush();
    const key = `${site.cell.cx},${site.cell.cz}`;
    const rec = world.cells.cells.get(key);
    const b = rec.resource.buildings.find(x => x.siteId === site.id);
    const V = game.player.pos.constructor;
    const doorCollider = game.physics.colliders.find(c => c.tag === 'v20-door' && c.entity === site.id);
    assert.ok(doorCollider, `${site.id} closed door collider registered`);
    const cx = (doorCollider.min.x + doorCollider.max.x) / 2;
    const cy = (doorCollider.min.y + doorCollider.max.y) / 2;
    const cz = (doorCollider.min.z + doorCollider.max.z) / 2;
    const outside = new V(cx, cy, doorCollider.min.z - 3);
    const dir = new V(0, 0, 1);
    const closed = game.physics.raycast(outside, dir, 7);
    assert.ok(closed && closed.dist < 4 && closed.collider.tag === 'v20-door', `${site.id} closed door blocks entry`);

    const door = world.interactions.items.get(`v20.door.${site.id}`);
    assert.ok(door);
    assert.equal(door.action(game, world.interactions.state(door.id)), true);
    const opened = game.physics.raycast(outside, dir, 7);
    assert.ok(!opened || opened.dist >= 7, `${site.id} opening the door clears the entrance`);

    const inside = new V(cx, cy, cz);
    const interior = game.physics.raycast(inside, dir, 20);
    assert.ok(interior && interior.dist < 20, `${site.id} interior collision remains functional`);

    // Stream away and back; the open state and physical passage persist.
    world.setLogicalPosition(site.world.x, site.world.z + 512);
    await flush(120);
    world.setLogicalPosition(site.world.x, site.world.z);
    await flush(120);
    assert.equal(world.interactions.state(`v20.door.${site.id}`).open, true);
    const restoredDoor = game.physics.colliders.find(c => c.tag === 'v20-door' && c.entity === site.id);
    assert.ok(!restoredDoor, `${site.id} open door collider stays absent after streaming`);
    door.action(game, world.interactions.state(door.id));
  }
  assert.deepEqual([], world.audit());
  world.dispose();
});

test('R05: batched shell geometry reduces static draw calls without losing walls', () => {
  const r = buildSiteRegistry();
  const hf = createHeightField(r);
  const site = r.sites[0];
  // Import lazily to keep the test surface explicit.
  return import('../js/v20/buildings.js').then(({ buildBuilding }) => {
    const b = buildBuilding(site, hf);
    assert.ok(b.shell.userData.batchCount <= 3, 'shell wall/floor/roof are batched');
    assert.ok(b.shell.children.length <= 4, 'one panel plus batched materials');
    assert.equal(b.colliders.filter(c => c.opts.tag === 'v20-wall').length, 6, 'four walls with a doorway gap');
    assert.ok(b.doors.length === 1 && b.doors[0].descriptor.opts.tag === 'v20-door', 'door collider descriptor present');
    b.dispose();
  });
});

test('R06: every building type has a traversable entrance and stable coordinates across rebasing', async () => {
  const storage = fakeStorage();
  const game = makeV20Game(storage);
  const world = new V20World(game, { rebaseThreshold: 500, storage });
  await world.start();
  const registry = buildSiteRegistry();
  const biomes = [...new Set(registry.sites.map(s => s.biome))].sort();
  assert.equal(biomes.length, 11, 'all 11 building biomes are represented');
  const original = new Map(registry.sites.map(s => [s.id, { ...s.world }]));
  for (const biome of biomes) {
    const site = registry.sites.find(s => s.biome === biome);
    world.setLogicalPosition(site.world.x, site.world.z);
    await flush(120);
    assert.deepEqual(site.world, original.get(site.id), `${biome} logical coordinates survive rebase`);
    const collider = game.physics.colliders.find(c => c.tag === 'v20-door' && c.entity === site.id);
    assert.ok(collider, `${biome} door collider present`);
    const V = game.player.pos.constructor;
    const cx = (collider.min.x + collider.max.x) / 2;
    const cy = (collider.min.y + collider.max.y) / 2;
    const outside = new V(cx, cy, collider.min.z - 3);
    const dir = new V(0, 0, 1);
    const closed = game.physics.raycast(outside, dir, 7);
    assert.ok(closed && closed.collider.tag === 'v20-door', `${biome} closed door blocks the entrance`);
    const door = world.interactions.items.get(`v20.door.${site.id}`);
    door.action(game);
    const opened = game.physics.raycast(outside, dir, 7);
    assert.ok(!opened || opened.dist >= 7, `${biome} opening the door clears the entrance`);
    door.action(game);
  }
  assert.deepEqual([], world.audit());
  world.dispose();
});
