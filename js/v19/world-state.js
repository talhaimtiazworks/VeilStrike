/**
 * world-state.js — versioned, validated world persistence for v19-A.
 *
 * Legacy campaign progress (obv_progress_v1) is never read, written or
 * migrated here. A corrupted or incompatible world save is recovered to a
 * clean default and reported; it cannot break mission progress or boot.
 */

export const WORLD_SAVE_VERSION = 1;
export const WORLD_STATE_KEY = 'veilstrike_v19_world_v1';
export const LEGACY_PROGRESS_KEY = 'obv_progress_v1';

export function emptyWorldState() {
  return {
    version: WORLD_SAVE_VERSION,
    savedAt: 0,
    origin: { x: 0, y: 0, z: 0 },
    player: { logical: { x: 0, y: 0, z: 0 }, yaw: 0, health: 100 },
    entities: {},
    cells: [],
    metadata: { source: 'v19-A' },
  };
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

export function createWorldSnapshot({
  player = {},
  origin = {},
  entities = {},
  cells = [],
  yaw = 0,
  health = 100,
  savedAt = Date.now(),
} = {}) {
  const logical = player.logical || player.pos || {};
  const cleanEntities = {};
  for (const [id, state] of Object.entries(entities || {})) {
    if (!/^[A-Za-z0-9_.:,\-]{1,96}$/.test(id)) continue;
    if (!state || typeof state !== 'object') continue;
    cleanEntities[id] = { ...state };
  }
  return {
    version: WORLD_SAVE_VERSION,
    savedAt: finite(savedAt),
    origin: {
      x: finite(origin.x), y: finite(origin.y), z: finite(origin.z),
    },
    player: {
      logical: { x: finite(logical.x), y: finite(logical.y), z: finite(logical.z) },
      yaw: finite(yaw),
      health: finite(health, 100),
    },
    entities: cleanEntities,
    cells: Array.isArray(cells) ? cells.filter(k => typeof k === 'string' && /^-?\d+,-?\d+$/.test(k)).slice(0, 64) : [],
    metadata: { source: 'v19-A' },
  };
}

export function validateWorldState(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'not an object' };
  if (!Number.isInteger(data.version) || data.version < 1) return { ok: false, reason: 'invalid version' };
  if (data.version > WORLD_SAVE_VERSION) return { ok: false, reason: `future version ${data.version}` };
  if (!data.player || typeof data.player !== 'object') return { ok: false, reason: 'missing player' };
  const p = data.player.logical;
  if (!p || !['x', 'y', 'z'].every(k => Number.isFinite(p[k]))) return { ok: false, reason: 'invalid player position' };
  if (!data.origin || !['x', 'y', 'z'].every(k => Number.isFinite(data.origin[k]))) return { ok: false, reason: 'invalid origin' };
  if (!data.entities || typeof data.entities !== 'object' || Array.isArray(data.entities)) return { ok: false, reason: 'invalid entities' };
  return { ok: true, state: migrateWorldState(data) };
}

function migrateWorldState(data) {
  // v1 is the first schema. Migration hooks are intentionally explicit so a
  // future version can be added without silently accepting unknown fields.
  if (data.version === WORLD_SAVE_VERSION) return { ...emptyWorldState(), ...data };
  return { ...emptyWorldState(), ...data, version: WORLD_SAVE_VERSION };
}

export function saveWorldState(storage, state) {
  if (!storage || typeof storage.setItem !== 'function') return { ok: false, reason: 'no storage' };
  if (!validateWorldState(state).ok) return { ok: false, reason: 'invalid state' };
  try {
    storage.setItem(WORLD_STATE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e && e.message ? e.message : 'write failed' };
  }
}

export function loadWorldState(storage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { state: emptyWorldState(), recovered: false, reason: 'no storage' };
  }
  try {
    const raw = storage.getItem(WORLD_STATE_KEY);
    if (!raw) return { state: emptyWorldState(), recovered: false, reason: 'no save' };
    const parsed = JSON.parse(raw);
    const result = validateWorldState(parsed);
    if (!result.ok) {
      storage.removeItem && storage.removeItem(WORLD_STATE_KEY);
      return { state: emptyWorldState(), recovered: true, reason: result.reason };
    }
    return { state: result.state, recovered: false, reason: null };
  } catch (e) {
    try { storage.removeItem && storage.removeItem(WORLD_STATE_KEY); } catch (_) { /* isolated */ }
    return { state: emptyWorldState(), recovered: true, reason: 'parse failure' };
  }
}

export function clearWorldState(storage) {
  try { storage && storage.removeItem && storage.removeItem(WORLD_STATE_KEY); return true; }
  catch (e) { return false; }
}

export default {
  WORLD_SAVE_VERSION, WORLD_STATE_KEY, LEGACY_PROGRESS_KEY,
  createWorldSnapshot, validateWorldState, saveWorldState, loadWorldState, clearWorldState,
};
