/**
 * Remediation evidence generator. Runs strict, fresh checks against the
 * remediation tree; no results are inherited from earlier verification.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { V20World } from '../js/v20/world.js';
import { buildSiteRegistry, regionCellList, REGION_BLOCKS } from '../js/v20/site-registry.js';
import { createHeightField } from '../js/v20/heightfield.js';
import { buildRoadDefinitions, sampleRoads, validateRoadGraph } from '../js/v20/road-graph.js';
import { fakeStorage, makeV20Game } from '../tests/v20-country.test.mjs';

const OUT = path.resolve('docs/evidence/remediation');
fs.mkdirSync(OUT, { recursive: true });
const flush = async (n = 120) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const key = p => `${p.x.toFixed(4)},${p.z.toFixed(4)}`;

const registry = buildSiteRegistry();
const heightField = createHeightField(registry);
const roadDefs = buildRoadDefinitions(registry);
const roads = sampleRoads(roadDefs, heightField, registry);
const roadProblems = validateRoadGraph({ ...roads, definitions: roadDefs });

// One connected component from the first site spur.
const startDef = roadDefs.find(d => d.id.startsWith('SPUR-'));
const start = roads.byCoord.get(key(startDef.points[0]));
const connected = new Set(start ? [start.id] : []);
const queue = [...connected];
while (queue.length) {
  const n = roads.byId.get(queue.shift());
  for (const id of n.links) if (!connected.has(id)) { connected.add(id); queue.push(id); }
}
const spurConnected = roadDefs.filter(d => d.id.startsWith('SPUR-'))
  .every(d => { const n = roads.byCoord.get(key(d.points[0])); return n && connected.has(n.id); });
const siteSpurConnected = new Set(registry.sites.map(s => {
  const d = roadDefs.find(x => x.id === `SPUR-${s.id}`);
  const n = d && roads.byCoord.get(key(d.points[0]));
  return n && connected.has(n.id) ? s.id : null;
}).filter(Boolean));

const regionTerritories = {};
for (const id of Object.keys(REGION_BLOCKS)) regionTerritories[id] = regionCellList(id).length;

// Terrain seam sample: shared cell-corner heights must match exactly.
let maxSeam = 0;
for (let x = 1; x < 24; x++) for (let z = 1; z < 18; z++) {
  const wx = x * 128, wz = z * 128;
  const a = heightField.heightAt(wx - 1e-6, wz - 1e-6);
  const b = heightField.heightAt(wx + 1e-6, wz + 1e-6);
  maxSeam = Math.max(maxSeam, Math.abs(a - b));
}
let minH = Infinity, maxH = -Infinity;
for (let x = 0; x <= 24 * 128; x += 64) for (let z = 0; z <= 18 * 128; z += 64) {
  const h = heightField.heightAt(x, z); minH = Math.min(minH, h); maxH = Math.max(maxH, h);
}

const storage = fakeStorage();
const game = makeV20Game(storage);
const world = new V20World(game, { rebaseThreshold: 500, storage });
await world.start();

const records = [];
for (const site of registry.sites) {
  world.setLogicalPosition(site.world.x, site.world.z);
  await flush(140);
  const cellKey = `${site.cell.cx},${site.cell.cz}`;
  const rec = world.cells.cells.get(cellKey);
  const resource = rec && rec.resource;
  const buildings = resource ? resource.buildings.filter(b => b.siteId === site.id) : [];
  const b = buildings[0];
  const checks = {};
  const actual = {};

  checks.uniqueWorldPosition = registry.sites.filter(s => s.world.x === site.world.x && s.world.z === site.world.z).length === 1;
  checks.resident = !!resource && rec.state === 'RESIDENT';
  checks.terrainCollision = game.physics.colliders.some(c => c.tag === 'v20-terrain');
  checks.buildingShell = !!b && b.shell.children.length > 0 && game.physics.colliders.filter(c => c.tag === 'v20-wall').length >= 6;
  checks.infrastructure = !!resource && resource.infra.length > 0;
  checks.infrastructureInteractions = [...world.interactions.items.keys()].some(id => id.startsWith('v20.gate.') || id.startsWith('v20.power.') || id.startsWith('v20.activity.'));
  checks.roadConnected = siteSpurConnected.has(site.id);
  checks.navigation = !!resource && Number.isFinite(resource.navFragment.bounds.minX);
  const interactionIds = [...world.interactions.items.keys()];
  checks.interactionsPresent = interactionIds.includes(`v20.terminal.${site.id}`) && interactionIds.includes(`v20.door.${site.id}`) && interactionIds.includes(`v20.activity.${site.id}`);

  const dCol = game.physics.colliders.find(c => c.tag === 'v20-door' && c.entity === site.id);
  checks.doorCollisionChanges = !!dCol && !!world.interactions.items.get(`v20.door.${site.id}`);
  if (dCol && checks.doorCollisionChanges) {
    const V = THREE.Vector3;
    const cx = (dCol.min.x + dCol.max.x) / 2;
    const cy = (dCol.min.y + dCol.max.y) / 2;
    const cz = (dCol.min.z + dCol.max.z) / 2;
    const outside = new V(cx, cy, dCol.min.z - 3);
    const dir = new V(0, 0, 1);
    const closed = game.physics.raycast(outside, dir, 7);
    const doorInteraction = world.interactions.items.get(`v20.door.${site.id}`);
    doorInteraction.action(game);
    const opened = game.physics.raycast(outside, dir, 7);
    const openColliderGone = !game.physics.colliders.some(c => c.tag === 'v20-door' && c.entity === site.id);
    const interior = game.physics.raycast(new V(cx, cy, cz), dir, 20);
    checks.actualEntryPathClear = !!closed && closed.collider.tag === 'v20-door' && openColliderGone && (!opened || opened.dist >= 7);
    checks.interiorCollision = !!interior && interior.dist < 20 && interior.collider.tag !== 'v20-door';
    actual.exteriorRayTag = closed ? closed.collider.tag : null;
    actual.openedRayTag = opened ? opened.collider.tag : null;
    actual.interiorRayTag = interior ? interior.collider.tag : null;
    actual.interiorRayDistance = interior ? Number(interior.dist.toFixed(3)) : null;
    doorInteraction.action(game); // restore closed state
  } else {
    checks.actualEntryPathClear = false;
    checks.interiorCollision = false;
  }

  const terminal = world.interactions.items.get(`v20.terminal.${site.id}`);
  if (terminal) terminal.action(game);
  checks.terminalPersisted = !!terminal && !!world.state.site(site.id).intel && !!world.interactions.state(terminal.id).visited;
  const activity = world.interactions.items.get(`v20.activity.${site.id}`);
  if (activity) activity.action(game);
  checks.activityPersisted = !!activity && !!world.interactions.state(activity.id).complete && !!world.state.site(site.id).activityComplete;

  const near = (obj) => {
    const p = obj.logical || obj.pos || obj.position;
    if (!p) return false;
    const logical = obj.logical || world.coords.fromRender(p, {});
    return Math.hypot(logical.x - site.world.x, logical.z - site.world.z) < 240;
  };
  const allActors = [...(world.actorSystem.actors?.values() || [])];
  const civilians = allActors.filter(a => near(a));
  const vehicles = (game.vehicles.list || []).filter(near);
  checks.civiliansPresent = civilians.length > 0;
  checks.vehiclePresent = vehicles.length > 0;
  actual.civilians = civilians.length;
  actual.vehicles = vehicles.length;
  actual.colliders = game.physics.colliders.length;
  actual.buildings = buildings.length;
  actual.interactions = interactionIds.length;
  actual.regionCells = regionTerritories[site.regionId] || 0;

  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  records.push({
    id: site.id, code: site.code, title: site.title, legacyMap: site.legacyMap,
    region: site.regionName || site.regionId, regionId: site.regionId,
    terrain: site.terrain, cell: `${site.cell.cx},${site.cell.cz}`,
    world: { x: site.world.x, z: site.world.z }, checks, actual, failed,
    status: failed.length ? 'BLOCKED' : 'VERIFIED',
    evidence: `environments.json#${site.id}`,
  });
}
world.dispose();

const summary = {
  generatedAt: new Date().toISOString(),
  source: 'fresh extraction of v20.0.1 remediation candidate; no prior VERIFIED labels reused',
  environments: records.length,
  verified: records.filter(r => r.status === 'VERIFIED').length,
  blocked: records.filter(r => r.status === 'BLOCKED').length,
  uniqueWorldPositions: new Set(records.map(r => `${r.world.x},${r.world.z}`)).size,
  uniqueCells: new Set(records.map(r => r.cell)).size,
  regions: new Set(records.map(r => r.regionId)).size,
  regionTerritories,
  roads: {
    definitions: roadDefs.length, nodes: roads.nodes.length, segments: roads.segments.length,
    structuralProblems: roadProblems, connectedComponentNodes: connected.size,
    allSpurAccessConnected: spurConnected, sitesWithConnectedSpur: siteSpurConnected.size,
  },
  terrain: { maxSeam: Number(maxSeam.toFixed(6)), minElevation: minH, maxElevation: maxH },
  criteria: Object.keys(records[0].checks),
};
fs.writeFileSync(path.join(OUT, 'environments.json'), JSON.stringify({ summary, records }, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
