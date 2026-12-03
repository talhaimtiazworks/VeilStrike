// Minimal deterministic game stub for objective-engine tests.
// It implements only the state the objective engine reads; no WebGL/DOM needed.
import * as THREE from 'three';
import { MissionManager } from '../js/missions.js';

export const KNOWN_STEP_KINDS = new Set([
  'reach', 'interact', 'collect', 'eliminate', 'eliminate_count', 'destroy',
  'capture', 'survive', 'escort', 'board', 'drive', 'escort_veh', 'extract',
]);

const noop = () => {};

export function makeGame(def, missionId) {
  const world = {
    map: def.map || 'facility',
    interactables: [], destructibles: [], triggers: [],
    extractionPoint: new THREE.Vector3(900, 0, 900),
    terminalPos: new THREE.Vector3(900, 0, 900),
    terminalUsed: false, evidenceCollected: 0, sabotageDone: 0,
    intelPlaced: [],
    activeTrigger: null,
    checkTrigger(id, pos) {
      if (id === 'extraction') return pos.distanceTo(this.extractionPoint) < 4.5;
      return this.activeTrigger === id;
    },
    resetDestructibles: noop,
  };
  for (const step of (def.seq || [])) {
    if (step.kind === 'interact' && step.target) {
      world.interactables.push({ id: step.target, used: false, pos: new THREE.Vector3(900, 0, 900) });
    }
    if (step.kind === 'collect') {
      for (let i = 0; i < (step.n || 3); i++) {
        world.interactables.push({ id: `evidence_${i}`, used: false, pos: new THREE.Vector3(900, 0, 900) });
      }
    }
    if (step.kind === 'destroy' && step.target) {
      world.destructibles.push({ id: step.target, destroyed: false, pos: new THREE.Vector3(900, 0, 900) });
    }
  }
  const player = {
    pos: new THREE.Vector3(0, 0, 0), health: 100,
    snapshot: () => ({ pos: [0, 0, 0], health: 100 }),
    restoreSnapshot: noop,
  };
  const vehicles = {
    _byTag: new Map(),
    byTag(tag) {
      if (!this._byTag.has(tag)) {
        this._byTag.set(tag, {
          tag, hp: 100, def: { hp: 100 }, driver: null, route: [],
          pos: new THREE.Vector3(900, 0, 900), damage: noop,
        });
      }
      return this._byTag.get(tag);
    },
    byId() { return null; },
    setMissionHelicopterAvailable: noop,
    reset: noop,
  };
  const enemies = {
    kills: 0, activeHostiles: 0, _reserve: [], surgeQueue: 0,
    escortComplete: false, escortNpc: null, list: [], squadAlert: 0,
    queueSurge: noop, reset: noop, notifyObjectiveComplete: noop,
    beginMissionRun: noop, spawnInitial: noop, spawnNPCs: noop,
  };
  const ui = {
    setObjective: noop, toast: noop, toastQueued: noop, radio: noop,
    setLockdown: noop, showFailed: noop, showDeath: noop, showDebrief: noop,
  };
  const audio = { objectiveComplete: noop, alarm: noop, terminalBeep: noop, gunshot: noop, pickup: noop };
  const g = {
    def, missionId, state: 'playing', world, player, vehicles, enemies, ui, audio,
    stats: {
      kills: 0, shots: 0, hits: 0, headshots: 0, missionTime: 0, damageTaken: 0,
      alarm: false, checkpointsUsed: 0, intelRun: 0, minHealth: 100,
      throwablesUsed: 0, playerDeaths: 0, mapOpens: 0, equipCats: {},
      usedVehicle: false, vehicleAbandoned: false, driveDist: 0,
    },
    progress: {
      difficulty: { checkpoints: true },
      intelTotal: () => 0, intelFoundOn: () => 0,
      recordFailure: noop, evaluateMission: (ctx) => ({ rating: 0, ctx }), save: noop,
    },
    vehicleMode: null,
    tacmap: null,
    completed: false, failed: null, finalCtx: null,
    missionComplete() {
      const m = this.missions;
      if (m && !m.canCompleteExtraction()) { this.failReason = 'EXTRACTION DENIED'; return false; }
      this.completed = true;
      this.finalCtx = m ? m.missionRunContext(true) : null;
      return true;
    },
    missionFailed(reason) { this.failed = reason; },
    onAlarmRaised() { this.stats.alarm = true; },
    setState(s) { this.state = s; },
    emitNoise: noop,
  };
  g.missions = new MissionManager(g);
  g.missions.start(missionId);
  return g;
}

/** Force the world into the state that satisfies one authored step. */
export function satisfy(g, step) {
  const w = g.world, s = g.stats, e = g.enemies;
  const pos = Array.isArray(step.pos) ? new THREE.Vector3(step.pos[0], 0, step.pos[1]) : null;
  switch (step.kind) {
    case 'reach':
      if (pos) g.player.pos.copy(pos);
      if (step.trig) w.activeTrigger = step.trig;
      break;
    case 'interact': {
      const it = w.interactables.find(i => i.id === step.target);
      if (it) it.used = true;
      if (step.target === 'terminal') {
        w.terminalUsed = true;
        g.missions.onTerminalComplete();
      }
      break;
    }
    case 'collect':
      w.evidenceCollected = Math.max(w.evidenceCollected, step.n || 3);
      for (const it of w.interactables) if (it.id.startsWith('evidence_')) it.used = true;
      break;
    case 'eliminate':
      e.activeHostiles = 0; e._reserve = []; e.surgeQueue = 0;
      break;
    case 'eliminate_count':
      s.kills = Math.max(s.kills, step.count || 15);
      e.kills = s.kills;
      break;
    case 'destroy': {
      const d = w.destructibles.find(x => x.id === step.target);
      if (d) d.destroyed = true;
      break;
    }
    case 'capture':
      if (pos) g.player.pos.copy(pos);
      break;
    case 'survive':
      break;
    case 'escort':
      e.escortComplete = true;
      break;
    case 'board':
      g.vehicleMode = { tag: step.veh, hp: 100, def: { hp: 100 } };
      s.usedVehicle = true;
      break;
    case 'drive':
      if (!g.vehicleMode) g.vehicleMode = { tag: step.veh || 'veh', hp: 100, def: { hp: 100 } };
      if (pos) g.player.pos.copy(pos);
      break;
    case 'escort_veh': {
      const v = g.vehicles.byTag(step.veh);
      if (pos) v.pos.copy(pos);
      break;
    }
    case 'extract':
      g.player.pos.copy(w.extractionPoint);
      break;
    default:
      break;
  }
}

/** Run an entire mission through its real step engine; returns the final ctx. */
export function driveToCompletion(g, def, maxTicks = 12) {
  const total = (def.seq || []).length;
  for (let i = 0; i < total && !g.completed; i++) {
    const step = def.seq[g.missions.seqIdx];
    if (!step) break;
    satisfy(g, step);
    for (let t = 0; t < maxTicks && !g.completed; t++) {
      const before = g.missions.seqIdx;
      g.missions.update(step.kind === 'capture' ? (step.duration || 20) + 1
        : step.kind === 'survive' ? (step.t || 0) + 1 : 0.05);
      if (g.missions.seqIdx !== before || g.completed) break;
    }
    if (!g.completed && g.missions.seqIdx <= i && g.missions.seqStep && g.missions.seqStep.id !== step.id) {
      throw new Error(`step ${step.id} did not advance (stuck at ${g.missions.seqStep.id})`);
    }
  }
  return g.finalCtx;
}
