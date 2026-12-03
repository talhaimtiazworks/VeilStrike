/**
 * story.js — persistent main story for the connected country.
 *
 * The campaign uses the 100 authored operations as geography, not as separate
 * arenas. A ten-site spine gives the open world a beginning and an end while
 * every other site remains a meaningful optional location.
 */

import * as THREE from 'three';

const SPINE_STEPS = [0, 11, 22, 33, 44, 55, 66, 77, 88, 99];

export class StorySystem {
  constructor(game, registry, state) {
    this.game = game;
    this.registry = registry;
    this.state = state;
    this.spine = SPINE_STEPS.map(i => registry.sites[i]).filter(Boolean);
    this.sites = new Map();
    this._announced = new Set();
    this.refresh();
  }

  get completedIds() { return this.state.data.story.completed || []; }
  get index() { return Math.min(this.completedIds.length, this.spine.length); }
  get current() { return this.spine[this.index] || null; }
  get finished() { return this.index >= this.spine.length; }

  refresh() {
    this.sites.clear();
    if (this.current) {
      const site = this.current;
      this.sites.set(site.id, [{
        id: `v20.story.${site.id}`,
        prompt: `PLANT SIGNAL BEACON — ${site.code}`,
        consequence: 'story progress, site control and hostile reinforcement response',
        pos: { x: site.world.x + 3.6, y: 6, z: site.world.z + 3.6 },
        hold: 1.4,
        radius: 1.1,
        persistenceKey: `v20.story.${site.id}`,
        canInteract: () => !this.completedIds.includes(site.id),
        getPrompt: () => `HOLD [F] — PLANT BEACON: ${site.title.toUpperCase()}`,
        action: (game, prior) => {
          if (this.completedIds.includes(site.id)) return false;
          this.complete(site);
          return { beacons: (prior.beacons || 0) + 1, complete: true };
        },
      }]);
    }
    return this.sites;
  }

  complete(site) {
    const list = this.state.data.story.completed || (this.state.data.story.completed = []);
    if (!list.includes(site.id)) list.push(site.id);
    this.state.data.story.missionIndex = list.length;
    this.state.markSite(site.id, { storyComplete: true, controlled: true });
    this.state.save();
    this.refresh();
    if (this.game.ui && this.game.ui.toast) {
      this.game.ui.toast('VAELORIA LIBERATED',
        this.finished ? 'ALL PRIMARY BEACONS ACTIVE — COUNTRY SECURE' :
          `SITE ${site.code} SECURE — NEXT: ${this.current ? this.current.title.toUpperCase() : 'NONE'}`);
    }
    if (this.game.audio && this.game.audio.objectiveComplete) this.game.audio.objectiveComplete();
    if (this.game.enemies && typeof this.game.enemies.shareLastKnown === 'function') {
      const pos = new THREE.Vector3(site.world.x, 0, site.world.z);
      this.game.enemies.shareLastKnown(pos, null);
    }
    return true;
  }

  onCellLoaded(site) {
    if (site.id !== (this.current && this.current.id)) return;
    if (this._announced.has(site.id + this.index)) return;
    this._announced.add(site.id + this.index);
    if (this.game.ui && this.game.ui.toast) {
      this.game.ui.toast('STORY OBJECTIVE', `${site.code} — ${site.title}: PLANT SIGNAL BEACON`);
    }
  }

  update() {
    const p = this.game.player && this.game.player.pos;
    if (!p) return;
    for (const site of this.registry.sites) {
      const dx = p.x - site.world.x, dz = p.z - site.world.z;
      if (dx * dx + dz * dz < 3600) this.state.markSite(site.id, { discovered: true });
    }
  }

  serialize() { return { completed: this.completedIds, index: this.index, finished: this.finished }; }

  restore() { this.refresh(); }

  reset() {
    this.state.data.story = { act: 1, completed: [], missionIndex: 0 };
    this._announced.clear();
    this.refresh();
  }
}

export default StorySystem;
