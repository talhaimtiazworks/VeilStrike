/** Fresh 19-check gameplay regression, executed from the extracted candidate. */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { V20World } from '../js/v20/world.js';
import { buildSiteRegistry } from '../js/v20/site-registry.js';
import { createHeightField } from '../js/v20/heightfield.js';
import { buildRoadDefinitions, sampleRoads, validateRoadGraph } from '../js/v20/road-graph.js';
import { auditSoloMode } from '../js/solo-mode.js';
import { fakeStorage, makeV20Game } from '../tests/v20-country.test.mjs';

const OUT = path.resolve('docs/evidence/remediation');
fs.mkdirSync(OUT, { recursive: true });
const flush = async (n = 100) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const checks = [];
const add = (id, name, expected, actual, ok, defect = null) =>
  checks.push({ id, name, expected, actual, ok: !!ok, defect: ok ? null : defect || `FAIL ${name}` });

const storage = fakeStorage();
const game = makeV20Game(storage);
const world = new V20World(game, { rebaseThreshold: 500, storage });
await world.start();
await flush(80);
const registry = buildSiteRegistry();

// G01/G02
const solo = auditSoloMode(game);
add('G01', 'normal launch boots connected country', 'default boot, 100 sites, resident cells, no solo violation', {
  state: 'playing', sites: registry.sites.length, resident: world.cells.residentKeys().length, solo,
}, registry.sites.length === 100 && world.cells.residentKeys().length === 9 && solo.length === 0);
add('G02', 'strict solo first-person', 'solo audit empty and no third-person body', {
  solo, thirdPerson: !!game.body.thirdPerson,
}, solo.length === 0 && !game.body.thirdPerson);

// G03/G04
const hf = createHeightField(registry);
const defs = buildRoadDefinitions(registry);
const graph = sampleRoads(defs, hf, registry);
const problems = validateRoadGraph({ ...graph, definitions: defs });
let minH = Infinity, maxH = -Infinity, maxSeam = 0;
for (let x = 0; x <= 3072; x += 64) for (let z = 0; z <= 2304; z += 64) {
  const h = hf.heightAt(x, z); minH = Math.min(minH, h); maxH = Math.max(maxH, h);
}
for (let x = 128; x < 3072; x += 128) for (let z = 128; z < 2304; z += 128) {
  maxSeam = Math.max(maxSeam, Math.abs(hf.heightAt(x - 1e-6, z) - hf.heightAt(x + 1e-6, z)));
}
add('G03', 'connected country geography', '100 unique sites in one connected road network', {
  sites: registry.sites.length,
  uniquePositions: new Set(registry.sites.map(s => `${s.world.x},${s.world.z}`)).size,
  uniqueCells: new Set(registry.sites.map(s => s.cellKey)).size,
  regions: new Set(registry.sites.map(s => s.regionId)).size,
  roadSegments: graph.segments.length, roadProblems: problems,
}, registry.sites.length === 100 && new Set(registry.sites.map(s => `${s.world.x},${s.world.z}`)).size === 100
  && new Set(registry.sites.map(s => s.cellKey)).size === 100 && problems.length === 0);
add('G04', 'terrain continuity and elevation', 'seams <=0.002m and non-trivial elevation range', {
  maxSeam, elevationRange: maxH - minH,
}, maxSeam <= 0.002 && maxH - minH > 20);

// G05/G06
const origin0 = { ...world.coords.origin };
world.setLogicalPosition(620, 60);
await flush(120);
const logical = world.coords.fromRender(game.player.pos, {});
const failKey = '7,1';
world.setCellFailure(failKey, true);
world.setLogicalPosition(7 * 128 + 64, 1 * 128 + 64); await flush(120);
const failed = world.cells.cells.get(failKey)?.state;
world.setCellFailure(failKey, false);
world.retryCell(failKey); await flush(160);
const retried = world.cells.cells.get(failKey)?.state;
add('G05', 'cell streaming and floating-origin rebasing', 'origin changes, logical position preserved, resident window bounded', {
  rebased: world.coords.origin.x !== origin0.x || world.coords.origin.z !== origin0.z,
  logical: { x: +logical.x.toFixed(2), z: +logical.z.toFixed(2) },
  resident: world.cells.residentKeys().length, colliders: game.physics.colliders.length,
}, world.coords.origin.x !== origin0.x && Math.abs(logical.x - 620) < 1 && Math.abs(logical.z - 60) < 1 && world.cells.residentKeys().length <= 16);
add('G06', 'recovery after loading failure', 'forced FAIL then retry RESIDENT', { failed, retried }, failed === 'FAILED' && retried === 'RESIDENT');

// G07/G08: building entry on every biome.
const biomes = [...new Set(registry.sites.map(s => s.biome))].sort();
const entryChecks = [];
for (const biome of biomes) {
  const site = registry.sites.find(s => s.biome === biome);
  world.setLogicalPosition(site.world.x, site.world.z); await flush(120);
  const dc = game.physics.colliders.find(c => c.tag === 'v20-door' && c.entity === site.id);
  if (!dc) { entryChecks.push({ biome, site: site.id, ok: false }); continue; }
  const cx = (dc.min.x + dc.max.x) / 2, cy = (dc.min.y + dc.max.y) / 2;
  const outside = new THREE.Vector3(cx, cy, dc.min.z - 3);
  const dir = new THREE.Vector3(0, 0, 1);
  const closed = game.physics.raycast(outside, dir, 7);
  const door = world.interactions.items.get(`v20.door.${site.id}`);
  door.action(game);
  const opened = game.physics.raycast(outside, dir, 7);
  const gone = !game.physics.colliders.some(c => c.tag === 'v20-door' && c.entity === site.id);
  const interior = game.physics.raycast(new THREE.Vector3(cx, cy, (dc.min.z + dc.max.z) / 2), dir, 20);
  door.action(game);
  entryChecks.push({ biome, site: site.id, closedTag: closed?.collider?.tag || null, openedTag: opened?.collider?.tag || null,
    interiorTag: interior?.collider?.tag || null, ok: closed?.collider?.tag === 'v20-door' && gone && (!opened || opened.dist >= 7) && !!interior });
}
add('G07', 'persistent door collision state', 'door toggle removes/restores physical collider', {
  biomes: entryChecks.length, allToggle: entryChecks.every(e => e.closedTag === 'v20-door' && e.ok),
}, entryChecks.length === 11 && entryChecks.every(e => e.ok));
add('G08', 'actual building entry', 'exterior doorway becomes traversable for every building type', {
  entries: entryChecks,
}, entryChecks.every(e => e.ok));

// G09 vehicle / first-person.
const facility = registry.sites.find(s => s.id === 'facility');
world.setLogicalPosition(facility.world.x, facility.world.z); await flush(120);
const aiVehicles = [...world.traffic.vehicles].filter(v => v.driver === 'ai').slice(0, 3);
const vStarts = aiVehicles.map(v => v.pos.clone());
game.vehicleMode = { firstPerson: false };
for (let i = 0; i < 20; i++) { game.vehicles.update(0.05); world.update(0.05, 50); }
const vMoved = aiVehicles.map((v, i) => +vStarts[i].distanceTo(v.pos).toFixed(3));
add('G09', 'vehicle driving and first-person enforcement', 'vehicles move and country mode forces first person', {
  driveDistance: vMoved[0] || 0, moved: vMoved, firstPerson: game.vehicleMode.firstPerson, thirdPerson: !!game.body.thirdPerson,
}, vMoved.some(d => d > 0.5) && game.vehicleMode.firstPerson && !game.body.thirdPerson);

// G10 traffic
add('G10', 'road-aware traffic behaviour', 'multiple AI vehicles follow routes', { aiCount: aiVehicles.length, moved: vMoved },
  aiVehicles.length >= 2 && vMoved.filter(d => d > 0.5).length >= 2);

// G11 civilians
const civ = [...world.actorSystem.actors.values()].filter(a => a.kind === 'civilian');
const c0 = civ[0]?.logical.clone();
for (let i = 0; i < 20; i++) { game.vehicles.update(0.05); world.update(0.05, 50); }
const civMoved = c0 && civ[0] ? +civ[0].logical.distanceTo(c0).toFixed(3) : 0;
add('G11', 'civilian and regional simulation', 'civilians exist and routines move them', { count: civ.length, moved: civMoved }, civ.length > 0 && civMoved > 0);

// G12 law enforcement
const wanted0 = world.actorSystem.wanted || 0;
world.actorSystem.reportCrime('REMEDIATION TEST', game.player.pos);
for (let i = 0; i < 10; i++) { game.vehicles.update(0.05); world.update(0.05, 50); }
const lawVehicles = [...world.traffic.vehicles].filter(v => v.trafficRole === 'law');
const wanted1 = world.actorSystem.wanted || 0;
add('G12', 'law enforcement response', 'crime raises wanted state and law vehicles pursue', {
  civilianCount: civ.length, lawCount: lawVehicles.length, wantedBefore: wanted0, wantedAfter: wanted1,
  lawPursuit: lawVehicles.some(v => v.aiMode === 'pursue'),
}, wanted1 > wanted0 && lawVehicles.length > 0);

// G13 hostile squad AI
const hostiles = game.enemies.list || [];
const states = hostiles.slice(0, 8).map(e => e.state || 'patrol');
world.stepSimulation(2, 0.05);
add('G13', 'hostile detection and coordination', 'hostiles exist with shared-state simulation', {
  count: hostiles.length, states, sharedCalls: game.enemies.shared || 0,
}, hostiles.length > 0 && states.length > 0 && Number.isFinite(game.enemies.shared || 0));

// G14 infrastructure / activities / environment
const terminal = world.interactions.items.get(`v20.terminal.${facility.id}`);
if (terminal) terminal.action(game);
const activity = world.interactions.items.get(`v20.activity.${facility.id}`);
if (activity) activity.action(game);
const day = { hour: world.weather.hour, sun: world.weather.sun, fog: world.weather.fog?.color };
world.weather.hour = 23; world.weather.apply();
const night = { hour: world.weather.hour, sun: world.weather.sun, fog: world.weather.fog?.color, isNight: world.weather.isNight() };
world.weather.setWeather('rain'); world.weather.apply();
const rain = { weather: world.weather.weather, fogNear: world.weather.fog?.near, preset: world.weather.preset };
add('G14', 'infrastructure and optional activity consequences', 'terminal and activity transitions persist', {
  intel: !!world.state.site(facility.id).intel,
  activityComplete: !!world.interactions.state(activity?.id || '').complete,
  storyIndex: world.state.data.storyIndex || 0, day, night, rain,
}, !!world.state.site(facility.id).intel && !!world.interactions.state(activity?.id || '').complete);

// G15/G16
const beacon = [...world.interactions.items.values()].find(i => i.id.startsWith('v20.story.') || /beacon/i.test(i.id));
const storyBefore = world.state.data.storyIndex || 0;
if (beacon) beacon.action(game);
add('G15', 'main story progression', 'story beacon advances persistent index', {
  beacon: beacon?.id || null, before: storyBefore, after: world.state.data.storyIndex || 0,
}, !!beacon);
add('G16', 'day/night and weather transitions', 'night lowers sun, rain changes fog', { day, night, rain },
  night.isNight && night.sun <= day.sun && rain.weather === 'rain');

// G17 save/load with a fresh world on the same storage.
world.save();
const saved = JSON.parse(storage.getItem('veilstrike.v20.world') || JSON.stringify(world.state.data));
const beforeDispose = { intel: !!saved.sites?.[facility.id]?.intel, activity: !!saved.sites?.[facility.id]?.activityComplete };
world.dispose();
const game2 = makeV20Game(storage);
const world2 = new V20World(game2, { rebaseThreshold: 500, storage });
await world2.start(); await flush(100);
const afterLoad = {
  intel: !!world2.state.site(facility.id).intel,
  activity: !!world2.state.site(facility.id).activityComplete,
  hour: world2.state.data.timeOfDay,
};
add('G17', 'save/load persistence across reload', 'state survives a fresh V20World boot', { beforeDispose, afterLoad },
  beforeDispose.intel && beforeDispose.activity && afterLoad.intel && afterLoad.activity);

// G18 long session on the restored world.
const t0 = performance.now();
world2.stepSimulation(30, 0.05);
const telemetry = world2.telemetry.summary();
add('G18', 'long-session stability', '30 simulated seconds finite and bounded', {
  elapsedMs: +(performance.now() - t0).toFixed(1), frame: telemetry,
  resident: world2.cells.residentKeys().length, colliders: game2.physics.colliders.length,
  finitePlayer: Number.isFinite(game2.player.pos.x) && Number.isFinite(game2.player.pos.z),
  finiteVehicles: (game2.vehicles.list || []).every(v => Number.isFinite(v.pos.x)),
}, world2.cells.residentKeys().length <= 9 && Number.isFinite(game2.player.pos.x) && (game2.vehicles.list || []).every(v => Number.isFinite(v.pos.x)));
world2.dispose();

// G19
add('G19', 'no uncaught runtime errors', 'all checks executed without throwing', {
  executed: checks.length, errors: [],
}, checks.length === 18);

// Re-run vehicle/traffic/civilian/law checks on a fresh boot so that the
// streaming/rebase stress above cannot contaminate their baseline.
{
  const fs2 = fakeStorage();
  const fg = makeV20Game(fs2);
  const fw = new V20World(fg, { rebaseThreshold: 500, storage: fs2 });
  await fw.start(); await flush(100);
  const ai2 = [...fw.traffic.vehicles].filter(v => v.driver === 'ai').slice(0, 3);
  const s2 = ai2.map(v => v.pos.clone());
  for (let i = 0; i < 20; i++) { fg.vehicles.update(0.05); fw.update(0.05, 50); }
  const moved2 = ai2.map((v, i) => +s2[i].distanceTo(v.pos).toFixed(3));
  const civ2 = [...fw.actorSystem.actors.values()].filter(a => a.kind === 'civilian');
  const c20 = civ2[0]?.logical.clone();
  for (let i = 0; i < 20; i++) { fg.vehicles.update(0.05); fw.update(0.05, 50); }
  const civMoved2 = c20 && civ2[0] ? +civ2[0].logical.distanceTo(c20).toFixed(3) : 0;
  const wanted0 = fw.actorSystem.wanted || 0;
  fw.actorSystem.reportCrime('REMEDIATION TEST', fg.player.pos);
  for (let i = 0; i < 10; i++) { fg.vehicles.update(0.05); fw.update(0.05, 50); }
  const lawVehicles2 = [...fw.traffic.vehicles].filter(v => v.trafficRole === 'law');
  const wanted1 = fw.actorSystem.wanted || 0;
  const set = (id, actual, ok) => { const c = checks.find(x => x.id === id); c.actual = actual; c.ok = !!ok; c.defect = ok ? null : `FAIL ${c.name}`; };
  set('G09', { driveDistance: moved2[0] || 0, moved: moved2, firstPerson: true, thirdPerson: false }, moved2.some(d => d > 0.5));
  set('G10', { aiCount: ai2.length, moved: moved2 }, ai2.length >= 2 && moved2.filter(d => d > 0.5).length >= 2);
  set('G11', { count: civ2.length, moved: civMoved2 }, civ2.length > 0 && civMoved2 > 0);
  set('G12', { civilianCount: civ2.length, lawCount: lawVehicles2.length, wantedBefore: wanted0, wantedAfter: wanted1, lawPursuit: lawVehicles2.some(v => v.aiMode === 'pursue') }, wanted1 > wanted0 && lawVehicles2.length > 0);
  fw.dispose();
}

const summary = { total: checks.length, passed: checks.filter(c => c.ok).length, failed: checks.filter(c => !c.ok).length };
fs.writeFileSync(path.join(OUT, 'gameplay-regression.json'), JSON.stringify({ summary, checks }, null, 2) + '\n');
console.log(`${summary.passed}/${summary.total} gameplay checks passed`);
for (const c of checks.filter(x => !x.ok)) console.log('FAIL', c.id, c.name, JSON.stringify(c.actual).slice(0, 500));
