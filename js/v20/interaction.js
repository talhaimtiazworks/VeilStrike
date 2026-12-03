/**
 * interaction.js — v20 interaction contract.
 *
 * Every registered interaction has a stable ID, a physical anchor, a real
 * state transition, consequences, validation and persistence. Prompts that
 * cannot change world state are rejected rather than shown to the player.
 */

import * as THREE from 'three';

export class InteractionRegistry {
  constructor(game, options = {}) {
    this.game = game;
    this.items = new Map();
    this.states = new Map();
    this.pendingStates = new Map();
    this.onChange = options.onChange || (() => {});
  }

  register(def) {
    if (!def || !def.id || !def.pos || typeof def.action !== 'function') {
      throw new Error('v20 interaction requires id, pos and action');
    }
    if (this.items.has(def.id)) throw new Error(`duplicate interaction ${def.id}`);
    if (!def.consequence) throw new Error(`interaction ${def.id} has no declared consequence`);
    const pos = def.pos.isVector3 ? def.pos.clone() : new THREE.Vector3(def.pos.x, def.pos.y || 0, def.pos.z);
    const item = {
      id: def.id,
      pos,
      radius: def.radius || 0.8,
      hold: def.hold || 0,
      reusable: def.reusable !== false,
      used: false,
      cellKey: def.cellKey || null,
      consequence: def.consequence,
      persistenceKey: def.persistenceKey || `v20.interaction.${def.id}`,
      logicalPos: def.logicalPos ? new THREE.Vector3(def.logicalPos.x, def.logicalPos.y || 0, def.logicalPos.z) : pos.clone(),
      canInteract: (...args) => {
        const fn = def.canInteract || (() => true);
        return fn(this.states.get(def.id) || {}, ...args);
      },
      getPrompt: (...args) => {
        const fn = def.getPrompt || (() => def.prompt || 'INTERACT');
        return fn(this.states.get(def.id) || {}, ...args);
      },
      action: (game) => {
        const before = this.states.get(def.id) || {};
        const result = def.action(game, before);
        if (result === false) return false;
        this.states.set(def.id, { ...before, ...(result || {}), at: Date.now() });
        this.onChange(def.id, this.states.get(def.id));
        return true;
      },
      def,
    };
    this.items.set(def.id, item);
    this.states.set(def.id, this.pendingStates.get(def.id) || {});
    this.pendingStates.delete(def.id);
    if (this.game && this.game.world && Array.isArray(this.game.world.interactables)) {
      this.game.world.interactables.push(item);
    }
    return item;
  }

  unregister(id) {
    const item = this.items.get(id);
    if (!item) return false;
    this.items.delete(id);
    if (this.game && this.game.world && Array.isArray(this.game.world.interactables)) {
      const i = this.game.world.interactables.indexOf(item);
      if (i >= 0) this.game.world.interactables.splice(i, 1);
    }
    return true;
  }

  unregisterCell(cellKey) {
    for (const [id, item] of [...this.items]) if (item.cellKey === cellKey) this.unregister(id);
  }

  state(id) { return { ...(this.states.get(id) || {}) }; }

  serialize() {
    const out = {};
    for (const [id, state] of this.states) out[id] = { ...state };
    return out;
  }

  restore(data) {
    if (!data || typeof data !== 'object') return 0;
    let n = 0;
    for (const [id, state] of Object.entries(data)) {
      if (!state || typeof state !== 'object') continue;
      this.pendingStates.set(id, { ...state });
      if (this.items.has(id)) {
        this.states.set(id, { ...state });
        n++;
      }
    }
    return n;
  }

  validateForTests() {
    const problems = [];
    for (const [id, item] of this.items) {
      if (!item.consequence) problems.push(`${id}: no consequence`);
      if (!item.persistenceKey) problems.push(`${id}: no persistence key`);
      if (!item.def || typeof item.def.action !== 'function') problems.push(`${id}: no action`);
    }
    return problems;
  }
}

export default InteractionRegistry;
