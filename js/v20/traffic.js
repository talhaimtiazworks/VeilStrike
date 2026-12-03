/**
 * traffic.js — road-aware civilian and law-enforcement vehicle traffic.
 * Vehicles use the unchanged VehicleManager physics/AI and follow real road
 * graph waypoints. Traffic is cell-owned and unloads deterministically.
 */

import * as THREE from 'three';
import { Vehicle } from '../vehicles.js';
import { unregisterActorBody } from '../impacts.js';

const CIV_TYPES = ['sedan', 'hatchback', 'suv', 'van', 'pickup', 'utility'];
const AUTHORITY_TYPES = ['armored_suv', 'apc', 'truck'];

export class TrafficSystem {
  constructor(game, world, roadGraph, heightField) {
    this.game = game;
    this.world = world;
    this.graph = roadGraph;
    this.heightField = heightField;
    this.byCell = new Map();
    this.parkedByCell = new Set();
    this.vehicles = new Set();
    this.signalsRed = new Set();
    this.nextId = 0;
  }

  _routeFor(segment, direction, offset) {
    const a = this.graph.byId.get(segment.from);
    const b = this.graph.byId.get(segment.to);
    if (!a || !b) return null;
    const points = direction >= 0 ? [a, b] : [b, a];
    return points.map(p => new THREE.Vector3(p.x + offset.x, p.y + offset.y, p.z + offset.z));
  }

  spawnForCell(cellKey, segments, sites, offset) {
    if (this.byCell.has(cellKey)) return 0;
    const list = [];
    const roads = segments.filter(s => s.width >= 7);
    const count = Math.min(3, Math.max(1, roads.length));
    for (let i = 0; i < count; i++) {
      const seg = roads[(i * 3 + Math.abs(this.nextId)) % roads.length];
      if (!seg) continue;
      const dir = (i + this.nextId) % 2 ? -1 : 1;
      const route = this._routeFor(seg, dir, offset);
      if (!route || route.length < 2) continue;
      const authority = sites.some(s => /BORDER|CHECKPOINT|MILITARY|HARBOR|\bPORT\b/i.test(s.category || '')) && i === 0;
      const type = authority ? AUTHORITY_TYPES[i % AUTHORITY_TYPES.length] : CIV_TYPES[(this.nextId + i * 2) % CIV_TYPES.length];
      const pos = route[0].clone();
      const to = route[1];
      const yaw = Math.atan2(-(to.x - pos.x), -(to.z - pos.z));
      const spawn = {
        pos,
        type,
        yaw,
        hpFrac: 1,
        ai: true,
        route,
        crewCount: authority ? 2 : 1,
        hostileCrew: false,
        tag: `v20traffic-${cellKey}-${i}`,
      };
      try {
        const v = new Vehicle(this.game.vehicles, spawn);
        v.idTag = `v20t${this.nextId++}`;
        v._engineId = `vehicle-${v.idTag}`;
        v.cellKey = cellKey;
        v.trafficRole = authority ? 'law' : 'civilian';
        v.route = route;
        this.game.vehicles.list.push(v);
        this.game.vehicles.group.add(v.model);
        this.vehicles.add(v);
        list.push(v);
      } catch (error) {
        console.warn('[v20] traffic spawn failed', cellKey, error);
      }
    }
    this.byCell.set(cellKey, list);
    return list.length;
  }

  /** Every site has a drivable vehicle parked at its access road. */
  spawnParkedForCell(cellKey, sites, offset) {
    if (this.parkedByCell.has(cellKey)) return 0;
    const spawns = sites.map((site, i) => {
      const y = this.heightField.heightAt(site.world.x, site.world.z);
      const military = /MILITARY|BASE|COMPOUND|CHECKPOINT|BORDER|ARSENAL/i.test(site.category || '');
      const type = military ? (site.seed % 3 === 0 ? 'apc' : 'utility') : CIV_TYPES[site.seed % CIV_TYPES.length];
      return {
        pos: new THREE.Vector3(site.world.x + 7 + offset.x, y + offset.y, site.world.z + 4 + offset.z),
        type,
        yaw: (site.seed % 8) * 0.35,
        hpFrac: 1,
        ai: false,
        tag: `v20site-${site.id}`,
      };
    });
    if (!spawns.length) return 0;
    const before = this.game.vehicles.list.length;
    this.game.world.vehicleSpawns = spawns;
    try { this.game.vehicles.spawnFromWorld(); }
    finally { this.game.world.vehicleSpawns = []; }
    const created = this.game.vehicles.list.slice(before);
    this.parkedByCell.add(cellKey);
    for (const v of created) {
      v.cellKey = cellKey;
      v.trafficRole = 'parked';
      this.vehicles.add(v);
    }
    return created.length;
  }

  removeCell(cellKey) {
    const list = this.byCell.get(cellKey);
    if (!list) return 0;
    for (const v of list) this._disposeVehicle(v);
    this.byCell.delete(cellKey);
    this.parkedByCell.delete(cellKey);
    return list.length;
  }

  _disposeVehicle(v) {
    if (this.game.vehicleMode === v) {
      if (this.game.exitVehicle) this.game.exitVehicle();
      else this.game.vehicleMode = null;
    }
    if (v._engineActive && this.game.audio && this.game.audio.engineStop) this.game.audio.engineStop(v._engineId);
    unregisterActorBody(this.game.physics, v);
    this.game.vehicles.group.remove(v.model);
    for (const g of (v.model.userData._staticBatchGeometries || [])) g.dispose();
    v.model.userData._staticBatchGeometries = [];
    const idx = this.game.vehicles.list.indexOf(v);
    if (idx >= 0) this.game.vehicles.list.splice(idx, 1);
    const interactables = this.game.world.interactables;
    for (let i = interactables.length - 1; i >= 0; i--) {
      if (interactables[i] && interactables[i].vehicle === v) interactables.splice(i, 1);
    }
    this.vehicles.delete(v);
  }

  translate(delta) {
    for (const v of this.vehicles) {
      v.pos.x += delta.x; v.pos.y += delta.y; v.pos.z += delta.z;
      if (v.lastSafeExit) { v.lastSafeExit.x += delta.x; v.lastSafeExit.y += delta.y; v.lastSafeExit.z += delta.z; }
      for (const p of v.route || []) { p.x += delta.x; p.y += delta.y; p.z += delta.z; }
      v.model.position.copy(v.pos);
      if (v.box) {
        v.box.min.x += delta.x; v.box.min.y += delta.y; v.box.min.z += delta.z;
        v.box.max.x += delta.x; v.box.max.y += delta.y; v.box.max.z += delta.z;
      }
    }
  }

  setSignal(siteId, red) {
    if (red) this.signalsRed.add(siteId); else this.signalsRed.delete(siteId);
    return this.signalsRed.size;
  }

  update(dt) {
    for (const v of this.vehicles) {
      if (v.trafficRole !== 'law' || v.driver !== 'ai') continue;
      if (this.world.actorSystem && this.world.actorSystem.wanted > 0.25 && v.aiMode !== 'pursue') {
        v.aiMode = 'pursue';
        v._aiLastSeenAt = this.game.time;
      } else if ((!this.world.actorSystem || this.world.actorSystem.wanted <= 0.05) && v.aiMode === 'pursue') {
        v.aiMode = 'patrol';
      }
      if (this.signalsRed.size && v.aiMode === 'patrol') {
        v._aiPauseT = Math.max(v._aiPauseT || 0, 0.12);
      }
    }
  }

  serialize() {
    return {
      signals: [...this.signalsRed],
      vehicles: [...this.vehicles].slice(0, 40).map(v => ({
        id: v.idTag, x: v.pos.x, z: v.pos.z, heading: v.heading, hp: v.hp, role: v.trafficRole,
      })),
    };
  }

  dispose() {
    for (const key of [...this.byCell.keys()]) this.removeCell(key);
    this.byCell.clear();
    this.parkedByCell.clear();
    this.vehicles.clear();
  }
}

export default TrafficSystem;
