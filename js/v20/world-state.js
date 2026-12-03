/**
 * world-state.js — persistent v20 country state, isolated from legacy saves.
 */

export const V20_STATE_KEY = 'veilstrike.v20.world.v1';

export class WorldState {
  constructor(storage) {
    this.storage = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.data = {
      version: 1,
      player: { x: 0, z: 0, yaw: 0, pitch: 0 },
      timeOfDay: 8.2,
      weather: 'clear',
      sites: {},
      interactions: {},
      vehicles: {},
      kills: 0,
      civilianHarm: 0,
      alert: 0,
      story: { act: 1, completed: [], missionIndex: 0 },
      activities: {},
      lastSave: null,
    };
  }

  get(path, fallback) {
    let v = this.data;
    for (const key of path.split('.')) {
      if (!v || typeof v !== 'object' || !(key in v)) return fallback;
      v = v[key];
    }
    return v;
  }

  set(path, value) {
    const keys = path.split('.');
    let node = this.data;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!node[keys[i]] || typeof node[keys[i]] !== 'object') node[keys[i]] = {};
      node = node[keys[i]];
    }
    node[keys[keys.length - 1]] = value;
    return value;
  }

  markSite(siteId, changes) {
    const s = (this.data.sites[siteId] = this.data.sites[siteId] || {});
    Object.assign(s, changes, { visited: true, lastVisit: Date.now() });
    return s;
  }

  site(siteId) { return { ...(this.data.sites[siteId] || {}) }; }

  serialize() {
    this.data.lastSave = Date.now();
    return JSON.stringify(this.data);
  }

  save() {
    if (!this.storage) return false;
    try { this.storage.setItem(V20_STATE_KEY, this.serialize()); return true; }
    catch { return false; }
  }

  load() {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(V20_STATE_KEY);
      if (!raw) return false;
      const loaded = JSON.parse(raw);
      if (!loaded || loaded.version !== 1 || typeof loaded !== 'object') return false;
      this.data = {
        ...this.data,
        ...loaded,
        player: { ...this.data.player, ...(loaded.player || {}) },
        story: { ...this.data.story, ...(loaded.story || {}) },
        sites: loaded.sites && typeof loaded.sites === 'object' ? loaded.sites : {},
        interactions: loaded.interactions && typeof loaded.interactions === 'object' ? loaded.interactions : {},
        vehicles: loaded.vehicles && typeof loaded.vehicles === 'object' ? loaded.vehicles : {},
        activities: loaded.activities && typeof loaded.activities === 'object' ? loaded.activities : {},
      };
      return true;
    } catch { return false; }
  }

  clear() {
    if (!this.storage) return false;
    try { this.storage.removeItem(V20_STATE_KEY); return true; } catch { return false; }
  }

  static storageKeys() { return [V20_STATE_KEY]; }
}

export default WorldState;
