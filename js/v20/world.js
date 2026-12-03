/**
 * world.js — VEILSTRIKE v20 country-scale open-world orchestrator.
 *
 * Additive over the preserved v18.2 game systems and v19 cell lifecycle:
 * 100 legacy environments become persistent sites in one connected country.
 * Only resident cells own geometry, colliders, navigation, traffic and actors.
 */

import * as THREE from 'three';
import { Material } from '../physics.js';
import { WorldCoordinates, cellKey as makeCellKey } from '../v19/world-coordinates.js';
import { CellManager, CellState } from '../v19/cell-manager.js';
import { CellPhysicsRegistry } from '../v19/cell-physics.js';
import { CellNavigation } from '../v19/cell-navigation.js';
import { enforceSoloMode } from '../solo-mode.js';
import { buildSiteRegistry, WORLD_VERSION } from './site-registry.js';
import { createHeightField, buildTerrainCell } from './heightfield.js';
import { buildRoadDefinitions, sampleRoads, roadFlatteners, buildRoadCell, validateRoadGraph } from './road-graph.js';
import { InteractionRegistry } from './interaction.js';
import { buildBuilding } from './buildings.js';
import { makeInfrastructure } from './infrastructure.js';
import { WorldState } from './world-state.js';
import { Telemetry } from './telemetry.js';
import { TimeWeather } from './time-weather.js';
import { ActorSystem } from './actors.js';
import { TrafficSystem } from './traffic.js';
import { StorySystem } from './story.js';
import { ActivitySystem } from './activities.js';
import { SpatialAudioSystem } from './spatial-audio.js';
import { VISUAL_POLISH, polishCell, polishWorld } from './visual-polish.js';
import { CC0WorldPropBatcher } from '../cc0-assets.js';
import { biomeLook } from './biome-look.js';
import { buildSiteDressing } from './site-dressing.js';
import { V20Atmosphere } from './atmosphere.js';

const START_INDEX = 0;
const RESIDENT_RADIUS = 1;

function shiftDescriptor(d, ox, oy, oz) {
  return {
    min: { x: d.min.x + ox, y: d.min.y + oy, z: d.min.z + oz },
    max: { x: d.max.x + ox, y: d.max.y + oy, z: d.max.z + oz },
    material: d.material || Material.CONCRETE,
    opts: { ...(d.opts || {}), dedupe: false },
  };
}

export class V20World {
  constructor(game, options = {}) {
    this.game = game;
    this.options = options;
    this.registry = buildSiteRegistry();
    this.roadDefs = buildRoadDefinitions(this.registry);
    this.baseHeightField = createHeightField(this.registry);
    this.flatteners = roadFlatteners(this.roadDefs, this.baseHeightField, this.registry);
    for (const site of this.registry.sites) {
      this.flatteners.push({ x: site.world.x, z: site.world.z, radius: 16, height: this.baseHeightField.rawHeight(site.world.x, site.world.z) });
    }
    this.heightField = createHeightField(this.registry, { flatteners: this.flatteners });
    this.roadGraph = sampleRoads(this.roadDefs, this.heightField, this.registry);
    this.roadProblems = validateRoadGraph({ ...this.roadGraph, definitions: this.roadDefs });

    this.cellSize = this.registry.cellSize;
    this.coords = new WorldCoordinates({ cellSize: this.cellSize, rebaseThreshold: options.rebaseThreshold || 512 });
    this.telemetry = new Telemetry();
    this.state = new WorldState(options.storage);
    this.state.load();
    this.interactions = new InteractionRegistry(game, {
      onChange: (id, data) => {
        this.state.set(`interactions.${id}`, data);
        if (id.startsWith('v20.door.')) this.setDoorOpen(id.slice('v20.door.'.length), !!data.open);
        if (id.startsWith('v20.gate.')) this.setGateRaised(id.slice('v20.gate.'.length), !!data.raised);
        const signal = id.match(/^v20\.signals\.([^.]+)$/);
        if (signal) this.traffic && this.traffic.setSignal(signal[1], !!data.red);
        if (this.audio) this.audio.cue('terminal', game.player && game.player.pos);
        this.telemetry.event('interaction', { id, data });
      },
    });
    this.story = new StorySystem(game, this.registry, this.state);
    this.activities = new ActivitySystem(game, this.registry, this.state, this.state);
    this.actorSystem = new ActorSystem(game, this, this.coords);
    this.actorSystem.restore(this.state.data.actors);
    this.traffic = new TrafficSystem(game, this, this.roadGraph, this.heightField);
    this.audio = new SpatialAudioSystem(game);

    this.physicsRegistry = new CellPhysicsRegistry(game.physics);
    this.navigation = new CellNavigation();
    this.group = new THREE.Group();
    this.group.name = 'v20-vaeloria';
    game.scene.add(this.group);
    this.started = false;
    this.active = false;
    this.currentCell = null;
    this.logicalPlayer = { x: 0, y: 0, z: 0 };
    this.cellsBySite = new Map();
    this._saveT = 0;
    this._lastRebaseCount = 0;
    this.weather = null;
    this.lighting = new THREE.Group();
    this.lighting.name = 'v20-lighting';
    game.scene.add(this.lighting);
    this.sun = new THREE.DirectionalLight(0xfff0d2, 1.1);
    this.sun.position.set(80, 120, 40);
    this.lighting.add(this.sun);
    this.hemisphere = new THREE.HemisphereLight(0x9fb9c8, 0x44403a, 0.65);
    this.lighting.add(this.hemisphere);
    // Phase 2: ACES tone mapping crushes unlit elevations to near-black (10/255
    // measured on a north-facing wall), which read as a hole in the world. A
    // stronger, cooler sky fill plus a warm ground bounce keeps shadowed faces
    // readable without flattening the sunlit side.
    const fill = polishWorld()
      ? { day: 1.85, night: 0.85 }
      : { day: 0.65, night: 0.22 };
    if (polishWorld()) this.hemisphere.groundColor.setHex(0x8a8272);
    if (!game.scene.fog) game.scene.fog = new THREE.Fog(0x9bb3be, 80, 650);
    this.weather = new TimeWeather({
      scene: game.scene, fog: game.scene.fog, sun: this.sun, hemisphere: this.hemisphere,
      hour: this.state.data.timeOfDay, weather: this.state.data.weather,
      fill,
    });
    this.weather.apply();

    // Phase 2 atmosphere: sky gradient dome + sun shadow rig, driven by the same
    // time/weather instance so lighting can never drift from the weather preset.
    this.atmosphere = null;
    if (polishWorld()) {
      this.atmosphere = new V20Atmosphere({
        scene: game.scene,
        camera: game.camera,
        weather: this.weather,
        sun: this.sun,
        shadows: true,
        // 1024² is the default tier: 2048² is unprofiled on real hardware, so it
        // is opt-in via ?shadowMap=2048 rather than being the shipped default.
        mapSize: VISUAL_POLISH.shadowMapSize || 1024,
      });
    }

    // Phase 2 consolidated prop instancing: one batch per prop type for the
    // whole world, distance filtered, instead of one batch per type per cell.
    this.propWorld = null;
    if (VISUAL_POLISH.enabled && VISUAL_POLISH.dressing) {
      this.propWorld = new CC0WorldPropBatcher({
        nearRadius: VISUAL_POLISH.propNearRadius,
        fadeStart: VISUAL_POLISH.propFadeStart,
        minFadeScale: VISUAL_POLISH.propMinFadeScale,
        rebuildStep: VISUAL_POLISH.propRebuildStep,
      });
      this.propWorld.container.position.set(0, 0, 0);
      this.group.add(this.propWorld.container);
    }

    this.cells = new CellManager({
      cellSize: this.cellSize,
      radiusX: RESIDENT_RADIUS,
      radiusZ: RESIDENT_RADIUS,
      maxConcurrentLoads: options.maxConcurrentLoads || 2,
      loader: (rec) => this._loadCell(rec),
      unloader: (resource, rec, meta) => this._unloadCell(resource, rec, meta),
      onLoaded: (rec) => this._onLoaded(rec),
      onUnloaded: (rec) => this.telemetry.event('cell-unloaded', { key: rec.key }),
      onFailed: (rec) => this.telemetry.event('cell-failed', { key: rec.key, error: rec.error }),
    });
  }

  get siteById() { return this.registry.byId; }

  async start() {
    if (this.started) return this.snapshot();
    this.started = true;
    this.active = true;
    const g = this.game;

    // The mission shell supplies weapons, physics, camera and the game loop.
    // Its authored arena is hidden; campaign sources stay untouched.
    if (g.world && g.world.group) g.world.group.visible = false;
    g.physics.clear();
    g.enemies.reset();
    g.enemies.group.clear();
    g.vehicles.reset();
    g.throwables.clearField();
    g.vehicleMode = null;
    g.world.interactables.length = 0;
    g.world.vehicleSpawns = [];
    g.world.patrolRoutes = [];
    g.world.bounds = { minX: -400000, maxX: 400000, minZ: -400000, maxZ: 400000 };
    g.enemies.beginMissionRun('v20-open-world', 600);

    const startSite = this.registry.sites[START_INDEX];
    const startY = this.heightField.heightAt(startSite.world.x, startSite.world.z);
    const saved = this.state.data.player;
    const logical = Number.isFinite(saved.x) && Number.isFinite(saved.z) && (saved.x || saved.z)
      ? { x: saved.x, y: saved.y || 0, z: saved.z }
      : { x: startSite.world.x, y: startY, z: startSite.world.z };
    this.coords.origin = { x: 0, y: 0, z: 0 };
    const render = this.coords.toRender(logical);
    g.player.reset(new THREE.Vector3(render.x, render.y + 1.75, render.z), saved.yaw || 0);
    if (g.player._applyCamera) g.player._applyCamera();
    this.logicalPlayer = { ...logical };
    g.world.spawnPoint = new THREE.Vector3(render.x, render.y, render.z);
    if (g.world.terminalPos) g.world.terminalPos.set(render.x + 10000, render.y, render.z + 10000);
    if (g.world.extractionPoint) g.world.extractionPoint.set(render.x + 10000, render.y, render.z + 10000);

    this.audio.enable();
    this.interactions.restore(this.state.data.interactions);
    this.cells.update(logical, { x: 0, z: 1 });
    await this._settle();
    this.currentCell = this.coords.cellKeyOf(logical.x, logical.z);
    const issues = enforceSoloMode(g, 'v20-open-world-start');
    if (issues.length) throw new Error(`solo audit failed: ${issues.join('; ')}`);
    if (g.ui && g.ui.toast) {
      g.ui.toast('REPUBLIC OF VAELORIA', 'OPEN WORLD ONLINE — 100 SITES CONNECTED · SOLO FIRST-PERSON');
    }
    this._syncCounts();
    return this.snapshot();
  }

  async _settle(rounds = 64) {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
  }

  // -------------------------------------------------------------------------
  // Cell lifecycle
  // -------------------------------------------------------------------------
  _loadCell(rec) {
    const key = `${rec.cx},${rec.cz}`;
    const sites = this.registry.byCell.get(key) || [];
    const polish = polishCell(key);
    const terrain = buildTerrainCell(key, this.heightField, {
      cellSize: this.cellSize, segments: 32, patchSegments: 8,
      polish: polish && VISUAL_POLISH.ground,
    });
    const roads = buildRoadCell(key, this.roadGraph, this.registry);
    const root = new THREE.Group();
    root.name = `v20-cell-root:${key}`;
    root.add(terrain.group);
    root.add(roads.group);
    const colliders = [...terrain.colliders, ...roads.colliders];
    const buildings = [];
    const infra = [];
    const barriers = [];
    const dressing = [];
    const interactionDefs = [];

    for (const site of sites) {
      const facadeOn = polish && VISUAL_POLISH.facade;
      const building = buildBuilding(site, this.heightField, { polish: facadeOn, look: facadeOn ? biomeLook(site.biome) : undefined });
      building.group.position.set(site.world.x, building.baseY, site.world.z);
      root.add(building.group);
      buildings.push(building);
      for (const d of building.colliders) colliders.push(shiftDescriptor(d, site.world.x, building.baseY, site.world.z));

      // Phase 2 site staging: deterministic CC0 prop dressing (instanced), with
      // its colliders pushed through the same cell collider list as everything
      // else so unload/rebase behaviour is unchanged.
      if (polish && VISUAL_POLISH.dressing) {
        const staged = buildSiteDressing({
          site,
          building,
          heightAt: (x, z) => this.heightField.heightAt(x, z),
          addCollider: (d) => colliders.push(d),
        });
        if (staged.count) dressing.push(staged);
      }

      const item = makeInfrastructure(site, this.heightField);
      item.group.position.set(site.world.x, item.worldPos.y, site.world.z);
      root.add(item.group);
      infra.push(item);

      // Site terminal: inspecting it records a real visited/intel state change.
      interactionDefs.push({
        id: `v20.terminal.${site.id}`,
        pos: { x: site.world.x - 3.4, y: this.heightField.heightAt(site.world.x, site.world.z) + 1.3, z: site.world.z - 3.4 },
        logicalPos: { x: site.world.x - 3.4, y: this.heightField.heightAt(site.world.x, site.world.z) + 1.3, z: site.world.z - 3.4 },
        radius: 1.1,
        hold: 0.7,
        prompt: 'ACCESS SITE TERMINAL',
        consequence: 'site intelligence, visited record and persisted discovery state',
        cellKey: key,
        persistenceKey: `v20.terminal.${site.id}`,
        getPrompt: (st) => st.visited ? 'SITE TERMINAL — INTEL DOWNLOADED' : 'ACCESS SITE TERMINAL',
        canInteract: (st) => !st.visited,
        action: (_game, prior) => {
          this.state.markSite(site.id, { intel: true, visited: true });
          this.state.save();
          this.audio.cue('terminal', site.world);
          return { visited: true, intel: (prior.intel || 0) + 1 };
        },
      });

      // Door: physically changes collision and remains open across saves.
      const entry = building.entryPoint;
      interactionDefs.push({
        id: `v20.door.${site.id}`,
        pos: { x: entry.x, y: entry.y, z: entry.z },
        logicalPos: { x: entry.x, y: entry.y, z: entry.z },
        radius: 1.6,
        prompt: 'OPEN BUILDING DOOR',
        consequence: 'physical doorway collision and persistent interior access',
        cellKey: key,
        persistenceKey: `v20.door.${site.id}`,
        getPrompt: (st) => st.open ? 'CLOSE BUILDING DOOR' : 'OPEN BUILDING DOOR',
        action: (_game, prior) => ({ open: !prior.open }),
      });

      for (const def of this.story.sites.get(site.id) || []) interactionDefs.push({ ...def, cellKey: key });
      for (const def of this.activities.forSite(site.id)) interactionDefs.push({ ...def, cellKey: key });

      // Physical barrier at access-controlled sites.
      if (/MILITARY|BORDER|CHECKPOINT|COMPOUND|PORT|HARBOR/i.test(site.category || '')) {
        const bY = this.heightField.heightAt(site.world.x + 4, site.world.z + 4);
        const geometry = new THREE.BoxGeometry(6, 0.6, 0.35);
        const material = new THREE.MeshStandardMaterial({ color: 0x7a7158, metalness: 0.4, roughness: 0.7 });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(site.world.x + 4, bY + 0.75, site.world.z + 4);
        mesh.name = `v20-barrier:${site.id}`;
        root.add(mesh);
        const descriptor = shiftDescriptor({
          min: { x: -3, y: 0, z: -0.2 }, max: { x: 3, y: 1.5, z: 0.2 },
          material: Material.METAL, opts: { tag: 'v20-barrier' },
        }, site.world.x + 4, bY, site.world.z + 4);
        barriers.push({ siteId: site.id, mesh, descriptor, collider: null, raised: false });
      }
    }

    return {
      key, root, sites, terrain, roads, colliders, buildings, infra, barriers, dressing,
      interactionDefs, segments: roads.segments,
      navFragment: {
        bounds: {
          minX: rec.cx * this.cellSize, maxX: (rec.cx + 1) * this.cellSize,
          minZ: rec.cz * this.cellSize, maxZ: (rec.cz + 1) * this.cellSize,
        },
        siteIds: sites.map(s => s.id),
      },
      doorColliders: new Map(),
      vehicles: [],
      dispose() {
        for (const b of buildings) b.dispose();
        for (const i of infra) i.dispose();
        for (const barrier of barriers) { barrier.mesh.geometry.dispose(); barrier.mesh.material.dispose(); }
        terrain.dispose();
        roads.dispose();
        if (root.parent) root.parent.remove(root);
        root.clear();
      },
    };
  }

  _onLoaded(rec) {
    const r = rec.resource;
    const offset = { x: -this.coords.origin.x, y: -this.coords.origin.y, z: -this.coords.origin.z };
    r.root.position.set(offset.x, offset.y, offset.z);
    if (r.root.parent !== this.group) this.group.add(r.root);
    this.physicsRegistry.register(rec.key, r.colliders, offset);
    if (this.propWorld && r.dressing && r.dressing.length) {
      const entries = [];
      for (const d of r.dressing) for (const e of d.entries) entries.push(e);
      this.propWorld.addCell(rec.key, entries);
    }
    this.navigation.register(rec.key, r.navFragment);
    for (const site of r.sites) this.cellsBySite.set(site.id, rec.key);
    const storySite = r.sites.find(s => this.story.current && s.id === this.story.current.id);
    if (storySite) this.story.onCellLoaded(storySite);

    for (const def of r.interactionDefs) {
      const logical = def.logicalPos || def.pos;
      const pos = new THREE.Vector3(logical.x + offset.x, (logical.y || 0) + offset.y, logical.z + offset.z);
      this.interactions.register({ ...def, pos, logicalPos: logical });
    }
    for (const infra of r.infra) {
      const site = r.sites.find(s => s.id === infra.siteId);
      if (!site) continue;
      infra.position(offset);
      infra.applyState(this.state.site(site.id));
      const siteInteractionStates = this.state.data.interactions || {};
      infra.applyState({
        ...this.state.site(site.id),
        gateRaised: !!siteInteractionStates[`v20.gate.${site.id}`]?.raised,
      });
      infra.registerInteractions(this.interactions, rec.key, offset);
    }

    // Door colliders are separately toggleable; saved state is authoritative.
    for (const building of r.buildings) {
      const saved = this.interactions.state(`v20.door.${building.siteId}`);
      for (const door of building.doors) {
        const d = door.descriptor;
        const min = new THREE.Vector3(d.min.x + building.group.position.x + offset.x, d.min.y + building.group.position.y + offset.y, d.min.z + building.group.position.z + offset.z);
        const max = new THREE.Vector3(d.max.x + building.group.position.x + offset.x, d.max.y + building.group.position.y + offset.y, d.max.z + building.group.position.z + offset.z);
        if (!saved.open) door.collider = this.game.physics.add(min, max, d.material, d.opts);
        r.doorColliders.set(building.siteId, door);
        building.setDoor(!!saved.open, null);
      }
    }

    for (const barrier of r.barriers) {
      const saved = this.interactions.state(`v20.gate.${barrier.siteId}`);
      barrier.raised = !!saved.raised;
      barrier.mesh.visible = !barrier.raised;
      if (!barrier.raised) {
        const min = new THREE.Vector3(barrier.descriptor.min.x + offset.x, barrier.descriptor.min.y + offset.y, barrier.descriptor.min.z + offset.z);
        const max = new THREE.Vector3(barrier.descriptor.max.x + offset.x, barrier.descriptor.max.y + offset.y, barrier.descriptor.max.z + offset.z);
        barrier.collider = this.game.physics.add(min, max, barrier.descriptor.material, barrier.descriptor.opts);
      }
    }

    this.traffic.spawnForCell(rec.key, r.segments, r.sites, offset);
    this.traffic.spawnParkedForCell(rec.key, r.sites, offset);
    this.actorSystem.spawnForCell(rec.key, r.sites, this.heightField, offset);
    this.actorSystem.spawnPoliceForCell(rec.key, r.sites, this.heightField, offset);
    this._spawnHostiles(r, offset);

    for (const site of r.sites) this.state.markSite(site.id, { discovered: true });
    this.telemetry.event('cell-loaded', { key: rec.key, sites: r.sites.map(s => s.code) });
    this._syncCounts();
  }

  _spawnHostiles(resource, offset) {
    const g = this.game;
    let spawned = 0;
    for (const site of resource.sites) {
      if (spawned >= 3) break;
      const hostileCategory = /MILITARY|BASE|COMPOUND|CHECKPOINT|BORDER|ARSENAL|INSURGENT|ASSAULT/i.test(site.category || '');
      if (!hostileCategory && (site.seed % 3) !== 0) continue;
      const y = this.heightField.heightAt(site.world.x, site.world.z);
      const pos = new THREE.Vector3(site.world.x - 5 + offset.x, y + offset.y, site.world.z - 5 + offset.z);
      const route = [
        pos.clone(),
        new THREE.Vector3(site.world.x + 7 + offset.x, y + offset.y, site.world.z - 5 + offset.z),
        new THREE.Vector3(site.world.x + 7 + offset.x, y + offset.y, site.world.z + 7 + offset.z),
      ];
      const routeIndex = g.world.patrolRoutes.length;
      g.world.patrolRoutes.push(route);
      const kind = site.seed % 5 === 0 ? 'assault' : site.seed % 3 === 0 ? 'patrol' : 'rifleman';
      if (g.enemies._spawnAuthoredAt(
        { pos, route: routeIndex, kind, id: `v20-hostile-${site.id}` },
        pos, 'v20-country-patrol', `v20-${site.id}`, `v20-cell-${resource.key}`, site.seed,
      )) {
        spawned++;
        this.cells.pin(resource.key, 'hostile');
      }
    }
    if (spawned > 0 && g.enemies.shareLastKnown && !this._sharedOnce) {
      this._sharedOnce = true;
      const first = g.enemies.list[g.enemies.list.length - 1];
      if (first) g.enemies.shareLastKnown(first.lastKnown || first.pos, first);
    }
    return spawned;
  }

  _unloadCell(resource, rec, meta) {
    if (!resource) return;
    if (this.propWorld) this.propWorld.removeCell(rec.key);
    if (meta && (meta.stale || meta.failed)) { resource.dispose(); return; }
    this.physicsRegistry.unregister(rec.key);
    this.navigation.unregister(rec.key);
    this.interactions.unregisterCell(rec.key);
    this.traffic.removeCell(rec.key);
    this.actorSystem.removeCell(rec.key);
    for (const building of resource.buildings) {
      const door = resource.doorColliders.get(building.siteId);
      if (door && door.collider) { this.game.physics.remove(door.collider); door.collider = null; }
    }
    for (const barrier of resource.barriers) {
      if (barrier.collider) { this.game.physics.remove(barrier.collider); barrier.collider = null; }
    }
    // Pins are hostiles' responsibility; release ours when a cell is unloaded.
    if (this.cells.isPinned(rec.key)) {
      for (const [key, reasons] of [...this.cells.pins]) {
        if (key !== rec.key) continue;
        for (const reason of [...reasons]) if (reason === 'hostile') this.cells.unpin(key, reason);
      }
    }
    for (const site of resource.sites) if (this.cellsBySite.get(site.id) === rec.key) this.cellsBySite.delete(site.id);
    resource.dispose();
    this._syncCounts();
  }

  // -------------------------------------------------------------------------
  // Frame / persistence
  // -------------------------------------------------------------------------
  update(dt, rawMs) {
    if (!this.active) return;
    this.telemetry.frame(rawMs == null ? dt * 1000 : rawMs);
    const p = this.game.player.pos;
    const logical = this.coords.fromRender(p, this.logicalPlayer);
    const v = this.game.player.vel || { x: 0, z: 0 };
    this.cells.update(logical, { x: v.x || 0, z: v.z || 0 });
    this._updateLOD(logical);
    this._syncHostilePins();
    this._maybeRebase(logical);
    const key = this.coords.cellKeyOf(logical.x, logical.z);
    if (key !== this.currentCell) {
      this.currentCell = key;
      this.telemetry.event('cell-enter', { key });
    }
    this.weather.update(dt);
    if (this.atmosphere) this.atmosphere.update(dt);
    if (this.propWorld && this.propWorld.shouldRebuild(logical)) this.propWorld.sync(logical);
    this.actorSystem.update(dt);
    this.traffic.update(dt);
    this.story.update(dt);
    this.audio.update();
    // Strict first-person: no chase camera/hybrid path in the country mode.
    if (this.game.vehicleMode) {
      this.game.vehicleMode.firstPerson = true;
      if (this.game.body) {
        this.game.body.setThirdPerson(false);
        this.game.body.setVisible(false);
      }
    }
    this.state.data.timeOfDay = this.weather.hour;
    this.state.data.weather = this.weather.weather;
    this.state.data.player = { x: logical.x, y: logical.y || 0, z: logical.z, yaw: this.game.player.yaw || 0 };
    this._saveT += dt;
    if (this._saveT > 12) { this._saveT = 0; this.save(); }
    this._syncCounts();
  }

  _updateLOD(logical) {
    for (const rec of this.cells.cells.values()) {
      if (rec.state !== CellState.RESIDENT || !rec.resource) continue;
      const cx = (rec.cx + 0.5) * this.cellSize;
      const cz = (rec.cz + 0.5) * this.cellSize;
      const distance = Math.hypot(logical.x - cx, logical.z - cz);
      const level = distance < 128 ? 2 : distance < 256 ? 1 : 0;
      for (const building of rec.resource.buildings) {
        if (building.lod === level) continue;
        building.setLOD(level);
        this.telemetry.event('lod', { key: rec.key, siteId: building.siteId, level });
      }
    }
  }

  _syncHostilePins() {
    const needed = new Set();
    for (const enemy of this.game.enemies.list || []) {
      if (!enemy || enemy.alive === false) continue;
      needed.add(this.coords.cellKeyOf(enemy.pos.x, enemy.pos.z));
    }
    for (const [key, reasons] of [...this.cells.pins]) {
      if (!reasons.has('hostile')) continue;
      if (!needed.has(key)) this.cells.unpin(key, 'hostile');
    }
    for (const key of needed) {
      if (this.cells.stateOf(key) !== CellState.UNLOADED || this.cells.isPinned(key)) this.cells.pin(key, 'hostile');
    }
  }

  _maybeRebase(logical) {
    const render = this.game.player.pos;
    if (!this.coords.shouldRebase(render)) return;
    this.rebase({ x: logical.x, y: 0, z: logical.z });
  }

  rebase(newOrigin) {
    const g = this.game;
    const vectors = [];
    const objects = [];
    const translate = [];
    vectors.push(g.player.pos, g.player.lastSafePos, g.player.headPos, g.world.spawnPoint);
    for (const enemy of g.enemies.list || []) {
      if (!enemy) continue;
      vectors.push(enemy.pos, enemy.lastKnown, enemy.suspicionPoint, enemy.searchPoint, enemy.wanderOrigin);
      for (const route of Array.isArray(enemy.route)
        ? [enemy.route]
        : (Array.isArray(g.world.patrolRoutes?.[enemy.route]) ? [g.world.patrolRoutes[enemy.route]] : [])) {
        for (const v of route) vectors.push(v);
      }
      for (const v of Array.isArray(enemy.navPath) ? enemy.navPath : []) if (v && typeof v === 'object') vectors.push(v);
    }
    for (const route of Object.values(g.world.patrolRoutes || {})) for (const v of route || []) vectors.push(v);
    for (const item of this.interactions.items.values()) vectors.push(item.pos);
    const toggleableColliders = [];
    for (const rec of this.cells.cells.values()) {
      if (rec.state !== CellState.RESIDENT || !rec.resource) continue;
      objects.push(rec.resource.root);
      for (const building of rec.resource.buildings) {
        for (const door of building.doors) if (door.collider) toggleableColliders.push({ owner: door, building });
      }
      for (const barrier of rec.resource.barriers) if (barrier.collider) toggleableColliders.push({ owner: barrier, building: null });
    }
    translate.push(delta => this.physicsRegistry.translate(delta));
    // Toggleable colliders are not owned by the cell registry. Re-registering
    // them is mandatory: mutating their AABB in place leaves the broad-phase
    // grid pointing at the old cells, which makes opened/closed doors invisible
    // to raycasts after a rebase.
    translate.push(delta => {
      for (const { owner, building } of toggleableColliders) {
        if (!owner.collider) continue;
        this.game.physics.remove(owner.collider);
        const d = owner.descriptor;
        // The cell root is shifted by rebaseTo's object pass; building groups
        // keep their logical site coordinates, so add the new render offset.
        const offset = {
          x: -this.coords.origin.x + delta.x,
          y: -this.coords.origin.y + delta.y,
          z: -this.coords.origin.z + delta.z,
        };
        const base = building
          ? { x: building.group.position.x + offset.x, y: building.group.position.y + offset.y, z: building.group.position.z + offset.z }
          : offset;
        const min = new THREE.Vector3(d.min.x + base.x, d.min.y + base.y, d.min.z + base.z);
        const max = new THREE.Vector3(d.max.x + base.x, d.max.y + base.y, d.max.z + base.z);
        owner.collider = this.game.physics.add(min, max, d.material, d.opts);
      }
    });
    translate.push(delta => this.traffic.translate(delta));
    if (this.propWorld) translate.push(delta => this.propWorld.translate(delta));
    translate.push(delta => this.actorSystem.translate(delta));
    const result = this.coords.rebaseTo(newOrigin, { vectors: vectors.filter(Boolean), objects, translate });
    if (g.player._applyCamera) g.player._applyCamera();
    this.telemetry.event('rebase', { origin: result.origin });
    this._syncCounts();
    return { ...result, logical: { ...this.logicalPlayer }, render: { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z } };
  }

  // -------------------------------------------------------------------------
  // Real consequences
  // -------------------------------------------------------------------------
  setDoorOpen(siteId, open) {
    const key = this.cellsBySite.get(siteId);
    const rec = key && this.cells.cells.get(key);
    if (!rec || !rec.resource) return false;
    const door = rec.resource.doorColliders.get(siteId);
    if (!door) return false;
    const building = rec.resource.buildings.find(b => b.siteId === siteId);
    if (building) building.setDoor(open, null);
    if (open && door.collider) { this.game.physics.remove(door.collider); door.collider = null; }
    if (!open && !door.collider) {
      const offset = { x: -this.coords.origin.x, y: -this.coords.origin.y, z: -this.coords.origin.z };
      const d = door.descriptor;
      const min = new THREE.Vector3(d.min.x + building.group.position.x + offset.x, d.min.y + building.group.position.y + offset.y, d.min.z + building.group.position.z + offset.z);
      const max = new THREE.Vector3(d.max.x + building.group.position.x + offset.x, d.max.y + building.group.position.y + offset.y, d.max.z + building.group.position.z + offset.z);
      door.collider = this.game.physics.add(min, max, d.material, d.opts);
    }
    this.state.save();
    return true;
  }

  setSitePower(siteId, on) {
    const state = this.state.site(siteId);
    this.state.set(`sites.${siteId}.power`, !!on);
    const key = this.cellsBySite.get(siteId);
    const rec = key && this.cells.cells.get(key);
    if (rec && rec.resource) {
      const infra = rec.resource.infra.find(i => i.siteId === siteId);
      if (infra) infra.applyState(this.state.site(siteId));
      for (const building of rec.resource.buildings) {
        if (building.siteId !== siteId) continue;
        for (const light of building.lights) light.intensity = on ? 0.7 : 0;
      }
    }
    this.state.save();
    this.telemetry.event('site-power', { siteId, on: !!on });
    if (on === false && this.game.ui && this.game.ui.toast) this.game.ui.toast('POWER GRID', 'LOCAL LIGHTING AND SECURITY OFFLINE');
    return true;
  }

  setGateRaised(siteId, raised) {
    const key = this.cellsBySite.get(siteId);
    const rec = key && this.cells.cells.get(key);
    if (rec && rec.resource) {
      const barrier = rec.resource.barriers.find(b => b.siteId === siteId);
      if (barrier) {
        barrier.raised = !!raised;
        barrier.mesh.visible = !raised;
        if (raised && barrier.collider) { this.game.physics.remove(barrier.collider); barrier.collider = null; }
        if (!raised && !barrier.collider) {
          const offset = { x: -this.coords.origin.x, y: -this.coords.origin.y, z: -this.coords.origin.z };
          const min = new THREE.Vector3(barrier.descriptor.min.x + offset.x, barrier.descriptor.min.y + offset.y, barrier.descriptor.min.z + offset.z);
          const max = new THREE.Vector3(barrier.descriptor.max.x + offset.x, barrier.descriptor.max.y + offset.y, barrier.descriptor.max.z + offset.z);
          barrier.collider = this.game.physics.add(min, max, barrier.descriptor.material, barrier.descriptor.opts);
        }
      }
    }
    if (raised && this.actorSystem) this.actorSystem.reportCrime('ACCESS BARRIER RELEASED', this.game.player.pos);
    this.state.save();
    return true;
  }

  // -------------------------------------------------------------------------
  // Test/evidence hooks and persistence
  // -------------------------------------------------------------------------
  setLogicalPosition(x, z) {
    const y = this.heightField.heightAt(x, z);
    const r = this.coords.toRender({ x, y, z });
    this.game.player.pos.set(r.x, r.y + 1.75, r.z);
    if (this.game.player.vel) this.game.player.vel.set(0, 0, 0);
    if (this.game.player.lastSafePos) this.game.player.lastSafePos.copy(this.game.player.pos);
    if (this.game.player._applyCamera) this.game.player._applyCamera();
    this.update(1 / 60, 16.7);
    return this.snapshot();
  }

  stepSimulation(seconds, dt = 0.05) {
    const steps = Math.max(1, Math.ceil(seconds / dt));
    for (let i = 0; i < steps; i++) {
      this.game.enemies.update(dt);
      this.update(dt, dt * 1000);
    }
    return this.snapshot();
  }

  setCellFailure(key, enabled) { this.cells.forceFailure(key, enabled); return true; }
  retryCell(key) { return this.cells.retry(key); }

  save() {
    this.state.data.interactions = this.interactions.serialize();
    this.state.data.actors = this.actorSystem.serialize();
    this.state.data.traffic = this.traffic.serialize();
    this.state.data.origin = { ...this.coords.origin };
    return this.state.save();
  }

  restore() {
    this.state.load();
    this.interactions.restore(this.state.data.interactions);
    this.actorSystem.restore(this.state.data.actors);
    this.story.restore();
    const p = this.state.data.player;
    if (Number.isFinite(p.x) && Number.isFinite(p.z)) this.setLogicalPosition(p.x, p.z);
    return true;
  }

  snapshot() {
    let geometries = 0, triangles = 0, colliders = 0;
    this.group.traverse(o => {
      if (!o.geometry) return;
      geometries++;
      const count = o.geometry.index ? o.geometry.index.count : (o.geometry.attributes.position?.count || 0);
      triangles += Math.floor(count / 3);
    });
    colliders = this.physicsRegistry.total;
    return {
      version: WORLD_VERSION,
      active: this.active,
      started: this.started,
      currentCell: this.currentCell,
      residentCount: this.cells.residentKeys().length,
      residentCells: this.cells.residentKeys(),
      siteCount: this.registry.sites.length,
      regions: Object.keys(this.registry.regions).length,
      roadSegments: this.roadGraph.segments.length,
      roadProblems: this.roadProblems,
      interactions: this.interactions.items.size,
      colliders,
      geometries,
      triangles,
      hostiles: (this.game.enemies.list || []).length,
      vehicles: this.vehiclesCount(),
      civilians: [...this.actorSystem.actors.values()].filter(a => a.kind === 'civilian').length,
      lawEnforcement: [...this.actorSystem.actors.values()].filter(a => a.kind === 'law_enforcement').length,
      story: this.story.serialize(),
      activities: this.activities.status(),
      time: this.weather.serialize(),
      frame: this.telemetry.summary(),
      origin: { ...this.coords.origin },
      rebaseCount: this.coords.rebaseCount,
      logical: { ...this.logicalPlayer },
      telemetry: {
        ...this.telemetry.summary(),
        currentCell: this.currentCell,
        cellStates: Object.fromEntries([...this.cells.cells.values()].map(r => [r.key, r.state])),
      },
    };
  }

  vehiclesCount() { return (this.game.vehicles.list || []).length; }

  _syncCounts() {
    this.telemetry.event('counts', {
      cells: this.cells.residentKeys().length,
      interactions: this.interactions.items.size,
      vehicles: this.vehiclesCount(),
      hostiles: (this.game.enemies.list || []).length,
    });
  }

  audit() {
    const problems = [];
    if (this.registry.sites.length !== 100) problems.push(`site count ${this.registry.sites.length}`);
    if (new Set(this.registry.sites.map(s => s.legacyMap)).size !== 100) problems.push('duplicate legacy maps');
    if (this.roadProblems.length) problems.push(...this.roadProblems);
    problems.push(...this.interactions.validateForTests());
    const missing = this.registry.sites.filter(s => !this.activities.forSite(s.id).length);
    if (missing.length) problems.push(`${missing.length} sites without activities`);
    return problems;
  }

  dispose() {
    this.active = false;
    this.save();
    for (const key of [...this.cells.cells.keys()]) {
      const rec = this.cells.cells.get(key);
      if (rec.resource) this._unloadCell(rec.resource, rec, { stale: true });
    }
    this.cells.dispose();
    if (this.atmosphere) { this.atmosphere.dispose(); this.atmosphere = null; }
    if (this.propWorld) { this.propWorld.dispose(); this.propWorld = null; }
    this.physicsRegistry.dispose();
    this.navigation.fragments.clear();
    this.traffic.dispose();
    this.actorSystem.dispose();
    this.audio.dispose();
    this.interactions.items.clear();
    this.group.clear();
    if (this.group.parent) this.group.parent.remove(this.group);
    this.lighting.clear();
    if (this.lighting.parent) this.lighting.parent.remove(this.lighting);
  }
}

export default V20World;
