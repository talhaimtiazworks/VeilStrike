/**
 * actors.js — non-combatant civilians and law enforcement observers.
 *
 * These are world simulatees, never player squad members: no shooting, no
 * commands, no revives, no roster. Law enforcement reports crimes and can
 * cause a wanted response; it does not join the player.
 */

import * as THREE from 'three';


const CIV_COLORS = [0xb6a284, 0x8c9ea4, 0xa9a292, 0x778a8f, 0xc0b29a];
const OFFICER_COLOR = 0x293d55;

function makeHumanoid(color, hat) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.86 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.78, 0.3), mat);
  torso.position.y = 1.16;
  group.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), mat);
  head.position.y = 1.72;
  group.add(head);
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.78, 0.28), mat);
  legs.position.y = 0.44;
  group.add(legs);
  if (hat) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 10),
      new THREE.MeshStandardMaterial({ color: 0x182638, roughness: 0.9 }));
    cap.position.y = 1.87;
    group.add(cap);
  }
  return group;
}

export class CivilianActor {
  constructor(system, site, position, options = {}) {
    this.system = system;
    this.id = `v20.civ.${site.id}.${options.index || 0}`;
    this.siteId = site.id;
    this.cellKey = options.cellKey;
    this.kind = 'civilian';
    this.logical = position.clone();
    this.render = position.clone();
    this.heading = options.heading || 0;
    this.speed = options.speed || 0.85;
    this.waypoints = options.waypoints || [position.clone()];
    this.waypoint = 0;
    this.pause = 0;
    this.alerted = false;
    this.model = makeHumanoid(CIV_COLORS[Math.abs(site.seed || 1) % CIV_COLORS.length], false);
    this.model.name = this.id;
    this._body = null;
  }

  attach(physics, scene) {
    scene.add(this.model);
    const min = this.render.clone().add(new THREE.Vector3(-0.32, 0, -0.32));
    const max = this.render.clone().add(new THREE.Vector3(0.32, 1.78, 0.32));
    this._body = physics.addActorBody(min, max, { tag: 'v20-civilian', actor: this });
  }

  update(dt, coords) {
    if (this.pause > 0) this.pause -= dt;
    else {
      const target = this.waypoints[this.waypoint % this.waypoints.length];
      const dx = target.x - this.logical.x, dz = target.z - this.logical.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.2) {
        this.waypoint = (this.waypoint + 1) % this.waypoints.length;
        this.pause = 1.2 + (Math.abs(this.siteId.length * 7) % 4) * 0.4;
      } else {
        const step = Math.min(d, this.speed * dt);
        this.logical.x += dx / d * step;
        this.logical.z += dz / d * step;
        this.heading = Math.atan2(-dx, -dz);
      }
    }
    const r = coords.toRender(this.logical, this.render);
    this.model.position.set(r.x, r.y, r.z);
    this.model.rotation.y = this.heading;
    if (this._body) {
      this.system.physics.syncActorBody(this._body,
        new THREE.Vector3(r.x - 0.32, r.y, r.z - 0.32),
        new THREE.Vector3(r.x + 0.32, r.y + 1.78, r.z + 0.32));
    }
  }

  translate(delta) {
    this.render.x += delta.x; this.render.y += delta.y; this.render.z += delta.z;
    this.model.position.copy(this.render);
    if (this._body) {
      this.system.physics.syncActorBody(this._body,
        this.render.clone().add(new THREE.Vector3(-0.32, 0, -0.32)),
        this.render.clone().add(new THREE.Vector3(0.32, 1.78, 0.32)));
    }
  }

  detach(physics, scene) {
    if (this._body) { physics.removeActorBody(this._body); this._body = null; }
    scene.remove(this.model);
  }

  dispose() {
    this.model.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
}

export class LawEnforcementActor {
  constructor(system, site, position, options = {}) {
    this.system = system;
    this.id = `v20.police.${site.id}.${options.index || 0}`;
    this.siteId = site.id;
    this.cellKey = options.cellKey;
    this.kind = 'law_enforcement';
    this.logical = position.clone();
    this.render = position.clone();
    this.heading = options.heading || 0;
    this.waypoints = options.waypoints || [position.clone()];
    this.waypoint = 0;
    this.reportCooldown = 0;
    this.model = makeHumanoid(OFFICER_COLOR, true);
    this.model.name = this.id;
    this._body = null;
  }

  attach(physics, scene) {
    scene.add(this.model);
    const min = this.render.clone().add(new THREE.Vector3(-0.34, 0, -0.34));
    const max = this.render.clone().add(new THREE.Vector3(0.34, 1.82, 0.34));
    this._body = physics.addActorBody(min, max, { tag: 'v20-law', actor: this });
  }

  update(dt, coords) {
    this.reportCooldown = Math.max(0, this.reportCooldown - dt);
    const target = this.waypoints[this.waypoint % this.waypoints.length];
    const dx = target.x - this.logical.x, dz = target.z - this.logical.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.1) this.waypoint = (this.waypoint + 1) % this.waypoints.length;
    else {
      const step = Math.min(d, 1.35 * dt);
      this.logical.x += dx / d * step;
      this.logical.z += dz / d * step;
      this.heading = Math.atan2(-dx, -dz);
    }
    const r = coords.toRender(this.logical, this.render);
    this.model.position.set(r.x, r.y, r.z);
    this.model.rotation.y = this.heading;
    if (this._body) {
      this.system.physics.syncActorBody(this._body,
        new THREE.Vector3(r.x - 0.34, r.y, r.z - 0.34),
        new THREE.Vector3(r.x + 0.34, r.y + 1.82, r.z + 0.34));
    }
  }

  translate(delta) {
    this.render.x += delta.x; this.render.y += delta.y; this.render.z += delta.z;
    this.model.position.copy(this.render);
    if (this._body) {
      this.system.physics.syncActorBody(this._body,
        this.render.clone().add(new THREE.Vector3(-0.34, 0, -0.34)),
        this.render.clone().add(new THREE.Vector3(0.34, 1.82, 0.34)));
    }
  }

  detach(physics, scene) {
    if (this._body) { physics.removeActorBody(this._body); this._body = null; }
    scene.remove(this.model);
  }

  dispose() {
    this.model.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
}

export class ActorSystem {
  constructor(game, world, coords) {
    this.game = game;
    this.world = world;
    this.coords = coords;
    this.physics = game.physics;
    this.scene = game.scene;
    this.actors = new Map();
    this.wanted = 0;
    this.reports = [];
  }

  spawnForCell(cellKey, sites, heightField, offset) {
    for (const site of sites) {
      const base = new THREE.Vector3(site.world.x, heightField.heightAt(site.world.x, site.world.z), site.world.z);
      const count = 2 + (Math.abs(site.seed) % 2);
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + site.seed * 0.01;
        const p = base.clone().add(new THREE.Vector3(Math.cos(angle) * 5, 0, Math.sin(angle) * 5));
        const wp = [p.clone(), base.clone().add(new THREE.Vector3(Math.cos(angle + 1.8) * 9, 0, Math.sin(angle + 1.8) * 9))];
        const actor = new CivilianActor(this, site, p, { index: i, cellKey, waypoints: wp, heading: angle });
        actor.attach(this.physics, this.scene);
        actor.translate(offset);
        this.actors.set(actor.id, actor);
      }
    }
  }

  spawnPoliceForCell(cellKey, sites, heightField, offset) {
    for (const site of sites) {
      if (!/BORDER|CHECKPOINT|MILITARY|HARBOR|\bPORT\b|TRANSPORTATION/i.test(site.category || '')) continue;
      const base = new THREE.Vector3(site.world.x + 7, heightField.heightAt(site.world.x, site.world.z), site.world.z + 7);
      const wp = [base.clone(), base.clone().add(new THREE.Vector3(-12, 0, 4))];
      const actor = new LawEnforcementActor(this, site, base, { index: 0, cellKey, waypoints: wp });
      actor.attach(this.physics, this.scene);
      actor.translate(offset);
      this.actors.set(actor.id, actor);
    }
  }

  removeCell(cellKey) {
    for (const [id, actor] of [...this.actors]) {
      if (actor.cellKey !== cellKey) continue;
      actor.detach(this.physics, this.scene);
      actor.dispose();
      this.actors.delete(id);
    }
  }

  translate(delta) {
    for (const actor of this.actors.values()) actor.translate(delta);
  }

  update(dt) {
    for (const actor of this.actors.values()) actor.update(dt, this.coords);
    this.wanted = Math.max(0, this.wanted - dt * 0.006);
  }

  reportCrime(reason, position) {
    if (!position) return false;
    this.wanted = Math.min(1, this.wanted + 0.35);
    const report = { reason, x: position.x, z: position.z, at: Date.now() };
    this.reports.push(report);
    if (this.reports.length > 40) this.reports.shift();
    if (this.game.ui && this.game.ui.toast) this.game.ui.toast('LAW ENFORCEMENT', `${reason} — SUSPICIOUS ACTIVITY REPORTED`);
    if (this.game.audio && this.game.audio.radio) this.game.audio.radio(position);
    return true;
  }

  serialize() { return { wanted: this.wanted, reports: this.reports.slice(-20) }; }

  restore(data) {
    if (!data) return;
    this.wanted = Number.isFinite(data.wanted) ? data.wanted : 0;
    this.reports = Array.isArray(data.reports) ? data.reports.slice(-20) : [];
  }

  dispose() {
    for (const actor of this.actors.values()) { actor.detach(this.physics, this.scene); actor.dispose(); }
    this.actors.clear();
  }
}

export default ActorSystem;
