/**
 * objectives.js — v18.2.0 mission/objective depth layer.
 *
 * Additive design: the proven stage/sequence engine in missions.js remains the
 * gameplay executor. This module supplies
 *   · eight functional mission templates (they compose the existing, real
 *     interact / destroy / eliminate / capture / survive / escort / extract
 *     step kinds — they are not cosmetic labels),
 *   · deterministic mission phases, prerequisites and completion-condition
 *     text for briefings and the objective panel,
 *   · per-run, checkpoint-restorable optional / dynamic objective state,
 *   · measured evaluation input (completed primaries, optionals, outcome).
 *
 * Nothing here mutates MISSION_DEFS, CAMPAIGN_CATALOG or the built 3D maps.
 */

// ---------------------------------------------------------------------------
// Shared state readers (safe against the lightweight objects used by tests)
// ---------------------------------------------------------------------------
const S = (g) => (g && g.stats) || {};
const W = (g) => (g && g.world) || {};
const E = (g) => (g && g.enemies) || {};

function interactables(g, prefix) {
  const list = W(g).interactables || [];
  return prefix ? list.filter(i => i && typeof i.id === 'string' && i.id.indexOf(prefix) === 0) : list;
}
function allUsed(g, prefix) {
  const list = interactables(g, prefix);
  return list.length > 0 && list.every(i => !!i.used);
}
function destructibles(g) { return W(g).destructibles || []; }
function destroyedCount(g) { return destructibles(g).filter(d => !!d.destroyed).length; }
function allDestroyed(g) {
  const list = destructibles(g);
  return list.length > 0 && list.every(d => !!d.destroyed);
}
function alarmFree(g) { return !S(g).alarm; }
function underPar(g, def) {
  const par = (def && def.parTime) || 0;
  return par > 0 && S(g).missionTime <= par;
}
function hostilesCleared(g) {
  const e = E(g);
  const reserve = e._reserve ? e._reserve.length : 0;
  return (e.activeHostiles || 0) + reserve + (e.surgeQueue || 0) === 0;
}
function intelComplete(g) {
  const total = (W(g).intelPlaced && W(g).intelPlaced.length) ||
    (g && g.progress && g.world && g.progress.intelTotal(g.world.map)) || 0;
  return total > 0 && ((S(g).intelRun || 0) >= total ||
    (g && g.progress && g.world && g.progress.intelFoundOn(g.world.map) >= total));
}
function transportIntact(g) {
  if (!S(g).usedVehicle) return false;
  if (S(g).vehicleAbandoned) return false;
  const v = g && g.vehicleMode;
  if (!v) return true;
  const max = (v.def && v.def.hp) || v.maxHp || 100;
  return (v.hp == null ? max : v.hp) >= max * 0.5;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
export const OBJECTIVE_TEMPLATES = {
  sabotage: {
    id: 'sabotage', label: 'SABOTAGE', short: 'Planted charges / severed systems',
    phases: ['INSERTION', 'SABOTAGE', 'RESPONSE', 'EXTRACTION'],
    extraction: 'All primary sabotage steps must be complete, then stand inside the green LZ.',
    optionalSpecs: [
      { id: 'tp_charges', text: 'PLANT EVERY CHARGE IN THE SECTOR', test: g => allUsed(g, 'charge_') },
      { id: 'tp_silent', text: 'COMPLETE SABOTAGE WITHOUT A MAJOR ALARM', test: (g, def) => alarmFree(g) && allUsed(g, 'charge_') },
    ],
    eventRules: [
      { id: 'qrf', event: 'alarm', text: 'BREAK THE COUNTER-RESPONSE FORCE',
        test: g => S(g).alarm && hostilesCleared(g) },
    ],
  },
  demolition: {
    id: 'demolition', label: 'DEMOLITION', short: 'Target hardware wrecked by force',
    phases: ['INSERTION', 'DEMOLITION', 'RESPONSE', 'EXTRACTION'],
    extraction: 'All designated hardware must be destroyed before the LZ is authorised.',
    optionalSpecs: [
      { id: 'tp_all_hardware', text: 'DESTROY ALL TARGET HARDWARE', test: g => allDestroyed(g) },
      { id: 'tp_demo_tools', text: 'PLACE OR THROW A SECOND CHARGE', test: g => (S(g).throwablesUsed || 0) >= 2 && destroyedCount(g) >= 2 },
    ],
    eventRules: [
      { id: 'secondary', event: 'step:kind:destroy', text: 'WRECK SECONDARY TARGET EQUIPMENT',
        test: g => destroyedCount(g) >= 2 },
    ],
  },
  hostage_rescue: {
    id: 'hostage_rescue', label: 'HOSTAGE RESCUE', short: 'Contact, secure and escort the asset',
    phases: ['INSERTION', 'RESCUE', 'ESCORT', 'EXTRACTION'],
    extraction: 'The allied asset must be contacted and escorted to the LZ before extraction completes.',
    optionalSpecs: [
      { id: 'tp_asset_safe', text: 'EXTRACT THE ASSET WITH LIMITED DAMAGE', test: g => !!E(g).escortComplete && S(g).damageTaken <= 35 },
      { id: 'tp_discreet', text: 'RESCUE WITHOUT TRIGGERING A MAJOR ALARM', test: g => !!E(g).escortComplete && alarmFree(g) },
    ],
    eventRules: [
      { id: 'cover_asset', event: 'step:kind:interact', text: 'KEEP THE ASSET CLEAR OF THE FIGHT',
        test: g => !!E(g).escortComplete && S(g).damageTaken <= 50 },
    ],
  },
  intelligence_recovery: {
    id: 'intelligence_recovery', label: 'INTELLIGENCE RECOVERY', short: 'Secure data and supporting evidence',
    phases: ['INSERTION', 'RECOVERY', 'RESPONSE', 'EXTRACTION'],
    extraction: 'The data objective must be secured before the LZ is authorised.',
    optionalSpecs: [
      { id: 'tp_dossier', text: 'RECOVER THE FULL INTELLIGENCE SET', test: g => intelComplete(g) },
      { id: 'tp_clean_download', text: 'SECURE DATA BEFORE THE ALARM', test: g => !!(W(g).terminalUsed || W(g).dataSecured) && alarmFree(g) },
    ],
    eventRules: [
      { id: 'evidence', event: 'step:kind:interact', text: 'RECOVER SUPPORTING FIELD EVIDENCE',
        test: g => (W(g).evidenceCollected || 0) >= 1 || (S(g).intelRun || 0) >= 1 },
    ],
  },
  reconnaissance: {
    id: 'reconnaissance', label: 'RECONNAISSANCE', short: 'Observe, record and transmit',
    phases: ['INSERTION', 'OBSERVATION', 'UPLINK', 'EXTRACTION'],
    extraction: 'Observation/uplink objectives must be complete before boarding the LZ.',
    optionalSpecs: [
      { id: 'tp_all_posts', text: 'SURVEY EVERY OVERWATCH POST', test: g => allUsed(g, 'obs_') },
      { id: 'tp_eyes_only', text: 'COMPLETE RECON WITHOUT A MAJOR ALARM', test: g => allUsed(g, 'obs_') && alarmFree(g) },
    ],
    eventRules: [
      { id: 'second_look', event: 'step:kind:interact', text: 'MARK ADDITIONAL HOSTILE DISPOSITIONS',
        test: g => allUsed(g, 'obs_') },
    ],
  },
  target_elimination: {
    id: 'target_elimination', label: 'TARGET ELIMINATION', short: 'Break the garrison and its command element',
    phases: ['INSERTION', 'ENGAGEMENT', 'CLEARANCE', 'EXTRACTION'],
    extraction: 'The sector garrison must be broken before the LZ is authorised.',
    optionalSpecs: [
      { id: 'tp_precision', text: '4+ HEADSHOTS ON THIS OPERATION', test: g => (S(g).headshots || 0) >= 4 },
      { id: 'tp_low_profile', text: 'CLEAR THE SECTOR WITH 25 DAMAGE OR LESS', test: g => S(g).damageTaken <= 25 },
    ],
    eventRules: [
      { id: 'priority', event: 'kill:12', text: 'NEUTRALISE THE PRIORITY ELEMENT',
        test: g => (S(g).kills || 0) >= 16 },
    ],
  },
  extraction: {
    id: 'extraction', label: 'EXTRACTION', short: 'Recover / deliver the asset or transport',
    phases: ['INSERTION', 'RECOVERY', 'MOVE', 'EXTRACTION'],
    extraction: 'Reach the lit LZ with the objective asset secure; vehicles are not required unless the step says so.',
    optionalSpecs: [
      { id: 'tp_transport', text: 'DELIVER THE VEHICLE INTACT', test: g => transportIntact(g) },
      { id: 'tp_clean_run', text: 'EXFILTRATE WITH 25 DAMAGE OR LESS', test: g => S(g).damageTaken <= 25 },
    ],
    eventRules: [
      { id: 'protect', event: 'vehicle_damaged', text: 'PROTECT THE TRANSPORT TO THE LZ',
        test: g => transportIntact(g) },
    ],
  },
  area_defence: {
    id: 'area_defence', label: 'AREA DEFENCE', short: 'Seize, hold and break the counter-attack',
    phases: ['INSERTION', 'SEIZE', 'DEFENCE', 'EXTRACTION'],
    extraction: 'The position must be held for the full defence duration before extraction.',
    optionalSpecs: [
      { id: 'tp_hold', text: 'HOLD THE POSITION WITH 35 DAMAGE OR LESS', test: g => S(g).damageTaken <= 35 },
      { id: 'tp_no_wave', text: 'BREAK EVERY REINFORCEMENT WAVE', test: g => hostilesCleared(g) && (S(g).kills || 0) >= 10 },
    ],
    eventRules: [
      { id: 'interdict', event: 'step:kind:capture', text: 'INTERCEPT THE COUNTER-ATTACK',
        test: g => hostilesCleared(g) },
    ],
  },
};

export const PATTERN_TEMPLATE = Object.freeze({
  assault_breach: 'target_elimination',
  vehicle_spearhead: 'target_elimination',
  sabotage_demo: 'sabotage',
  blackout_raid: 'sabotage',
  sabotage_destruct: 'demolition',
  citadel_siege: 'demolition',
  recon_uplink: 'reconnaissance',
  hostage_rescue: 'hostage_rescue',
  capture_hold: 'area_defence',
  city_blackout: 'sabotage',
});

export const LEGACY_TEMPLATE = Object.freeze({
  facility: 'intelligence_recovery',
  desert: 'intelligence_recovery',
  urban: 'intelligence_recovery',
  snow: 'target_elimination',
  recon_desert: 'reconnaissance',
  sabotage_industrial: 'sabotage',
  investigate_rural: 'intelligence_recovery',
  rescue_rural: 'hostage_rescue',
  defense_urban: 'area_defence',
  hold_snow: 'area_defence',
  convoy_rural: 'extraction',
  extract_desert: 'extraction',
  recovery_snow: 'extraction',
  escort_urban: 'extraction',
  transit_industrial: 'extraction',
  cq_urban: 'target_elimination',
  archive_facility: 'intelligence_recovery',
  city_blackout: 'sabotage',
});

/** Pure mapping — every operation resolves to a functional template. */
export function templateForMission(def, missionId) {
  if (!def || missionId === 'range') return null;
  if (def.templateId && OBJECTIVE_TEMPLATES[def.templateId]) return def.templateId;
  if (def.pattern && PATTERN_TEMPLATE[def.pattern]) return PATTERN_TEMPLATE[def.pattern];
  const id = missionId || def.id || def.map;
  if (LEGACY_TEMPLATE[id]) return LEGACY_TEMPLATE[id];
  // Deterministic fallback for registered Mission 101+ operations.
  const steps = def.seq || [];
  if (steps.some(s => s.kind === 'capture' || s.kind === 'survive')) return 'area_defence';
  if (steps.some(s => s.kind === 'destroy')) return 'demolition';
  if (steps.some(s => s.kind === 'escort' || s.kind === 'board' || s.kind === 'drive')) return 'extraction';
  if (steps.filter(s => s.kind === 'interact').length >= 2) return 'intelligence_recovery';
  return 'target_elimination';
}

/** Human-readable completion condition for any authored or legacy step. */
export function completionConditionFor(step) {
  if (!step) return 'Complete the operation.';
  switch (step.kind) {
    case 'reach': return step.trig ? `Enter the ${step.trig} trigger zone` : `Reach the marked waypoint (${step.r || 4} m radius)`;
    case 'interact': return `Hold USE at ${step.target || 'the objective device'} until the action completes`;
    case 'collect': return `Examine ${step.n || 3} field evidence markers`;
    case 'eliminate': return 'Reduce all active, reserved and queued hostiles to zero';
    case 'eliminate_count': return `Neutralise ${step.count || 15} hostiles`;
    case 'destroy': return `Wreck ${step.target || 'the target equipment'} with gunfire or explosives`;
    case 'capture': return `Hold the marked zone for ${step.duration || 20} seconds`;
    case 'survive': return `Hold the position for ${step.t || 0} seconds and repel incoming waves`;
    case 'escort': return 'Bring the allied asset safely to the extraction zone';
    case 'board': return 'Enter the designated mission vehicle';
    case 'drive': return 'Reach the waypoint while behind the wheel';
    case 'escort_veh': return 'Keep the transport alive until it reaches the waypoint';
    case 'extract': return 'Stand inside the green LZ once all primary objectives are complete';
    case 'stage': return `Complete the ${String(step.id).replace(/_/g, ' ')} stage before the operation advances`;
    default: return 'Complete the objective';
  }
}

const LEGACY_OPTIONAL = {
  ghost: { text: 'NO MAJOR ALERT', test: g => alarmFree(g) },
  par: { text: 'EXTRACT UNDER PAR TIME', test: (g, def) => underPar(g, def) },
  intel: { text: 'RECOVER ALL INTEL', test: g => intelComplete(g) },
  light: { text: 'MINIMAL DAMAGE (≤ 25)', test: g => S(g).damageTaken <= 25 },
  marksman: { text: '4+ HEADSHOTS', test: g => (S(g).headshots || 0) >= 4 },
  demo: {
    text: 'DESTROY THE HYDRAULIC PRESS CONTROL (EXPLOSIVES)',
    test: g => {
      const c = destructibles(g).find(d => d.id === 'press_control');
      return !!(c && c.destroyed);
    },
  },
};

/**
 * Template-specific authoritative extraction gate. The generic step chain can
 * be satisfied by stale checkpoint state; this reads the actual world outcome
 * the template promises. It never adds a NEW requirement that normal play of
 * the authored primary steps would not already satisfy.
 */
export function templateExtractionReady(templateId, g, def) {
  switch (templateId) {
    case 'sabotage': {
      const charges = interactables(g, 'charge_');
      return !charges.length || charges.every(i => !!i.used);
    }
    case 'demolition': {
      const targets = ((def && def.seq) || []).filter(s => s.kind === 'destroy' && s.target).map(s => s.target);
      if (!targets.length) return true;
      const dests = destructibles(g);
      return targets.every(id => {
        const d = dests.find(x => x.id === id);
        return !d || !!d.destroyed;
      });
    }
    case 'intelligence_recovery': {
      const hasTerminal = interactables(g).some(i => i.id === 'terminal')
        || ((def && def.seq) || []).some(s => s.target === 'terminal')
        || !!(def && def.stages && def.stages.locate);
      return !hasTerminal || !!W(g).terminalUsed;
    }
    case 'reconnaissance': {
      const posts = interactables(g, 'obs_');
      return !posts.length || posts.every(i => !!i.used);
    }
    case 'hostage_rescue': {
      const needsEscort = ((def && def.seq) || []).some(s => s.kind === 'escort');
      return !needsEscort || !!E(g).escortComplete;
    }
    default:
      return true;
  }
}

/**
 * Build a read-only plan for this run. Called after the world is built so the
 * coordinate corrections made by campaign-maps.js are already present.
 */
export function buildObjectivePlan(def, missionId) {
  const templateId = templateForMission(def, missionId);
  const template = OBJECTIVE_TEMPLATES[templateId] || OBJECTIVE_TEMPLATES.target_elimination;
  // Legacy stage-flow missions (facility, desert, urban, snow) have no seq
  // array. Their authored stages are themselves sequential objectives, so they
  // are normalised into the same plan shape without modifying the definition.
  const seq = (def && Array.isArray(def.seq) && def.seq.length)
    ? def.seq
    : Object.keys((def && def.stages) || {})
      .filter(id => id !== 'complete')
      .map(id => {
        const info = (def.stages && def.stages[id]) || {};
        return { id, kind: 'stage', text: info.text || id.toUpperCase(), sub: info.sub || '' };
      });
  const total = seq.length;
  const phases = template.phases;
  const primarySteps = seq.map((step, i) => {
    let phase;
    if (i === 0) phase = phases[0];
    else if (i === total - 1) phase = phases[phases.length - 1];
    else phase = phases[Math.min(phases.length - 2, 1 + Math.floor(((i - 1) / Math.max(1, total - 2)) * (phases.length - 2)))];
    return Object.freeze(Object.assign({}, step, {
      phase,
      optional: false,
      requires: step.requires ? step.requires.slice() : (i > 0 ? [seq[i - 1].id] : []),
      completionCondition: completionConditionFor(step),
      index: i,
    }));
  });
  return Object.freeze({
    templateId: template.id,
    template,
    primarySteps,
    total,
    phases,
    stepById: new Map(primarySteps.map(s => [s.id, s])),
    extraction: template.extraction,
  });
}

// ---------------------------------------------------------------------------
// Runtime state (per mission attempt; never written back to definitions)
// ---------------------------------------------------------------------------
export class ObjectiveRuntime {
  constructor(game, plan, def) {
    this.game = game;
    this.plan = plan;
    this.def = def || {};
    this.reset(null);
  }

  reset(checkpoint) {
    const cp = checkpoint && typeof checkpoint === 'object' ? checkpoint : {};
    this.completed = new Set(Array.isArray(cp.completed) ? cp.completed : []);
    this.activated = new Set(Array.isArray(cp.activated) ? cp.activated : []);
    this.optionalDone = new Set(Array.isArray(cp.optionalDone) ? cp.optionalDone : []);
    this.eventsFired = new Set(Array.isArray(cp.eventsFired) ? cp.eventsFired : []);
    this.dynamic = Array.isArray(cp.dynamic) ? cp.dynamic.map(o => Object.assign({}, o)) : [];
    this.phase = typeof cp.phase === 'string' ? cp.phase : (this.plan.phases[0] || 'INSERTION');
    this.deaths = Number.isFinite(cp.deaths) ? cp.deaths : 0;
    this._alarmFired = this.eventsFired.has('alarm');
    this._killMarks = new Set([...this.eventsFired].filter(e => /^kill:\d+$/.test(e)));
    this._vehicleFired = this.eventsFired.has('vehicle_damaged');
  }

  snapshot() {
    return {
      completed: [...this.completed],
      activated: [...this.activated],
      optionalDone: [...this.optionalDone],
      eventsFired: [...this.eventsFired],
      dynamic: this.dynamic.map(o => Object.assign({}, o)),
      phase: this.phase,
      deaths: this.deaths,
    };
  }

  primaryCounts() {
    return { done: this.completed.size, total: this.plan.total };
  }

  phaseForStep(stepOrId) {
    const key = typeof stepOrId === 'string' ? stepOrId : (stepOrId && stepOrId.id);
    const planned = key ? this.plan.stepById.get(key) : null;
    if (planned) return planned.phase;
    if (stepOrId && typeof stepOrId === 'object') return stepOrId.phase || this.phase;
    return this.phase;
  }

  phaseTag(stepOrId) {
    const p = this.phaseForStep(stepOrId);
    return p ? `[${p}] ` : '';
  }

  prerequisitesMet(step) {
    if (!step) return false;
    const reqs = step.requires || [];
    for (const id of reqs) if (!this.completed.has(id)) return false;
    return true;
  }

  /** Mark a primary step complete (idempotent) and fire its transition events. */
  completeStep(step, g) {
    if (!step || !step.id || this.completed.has(step.id)) return false;
    this.completed.add(step.id);
    const plannedPhase = this.phaseForStep(step);
    if (plannedPhase) this.phase = plannedPhase;
    this.fire(`step:complete:${step.id}`, g);
    if (step.kind) this.fire(`step:kind:${step.kind}`, g);
    return true;
  }

  /** One-shot event fan-out. Replayed checkpoint state cannot re-activate a rule. */
  fire(event, g) {
    if (!event) return;
    if (this.eventsFired.has(event)) return;
    this.eventsFired.add(event);
    const rules = (this.plan.template.eventRules || []).filter(r => r.event === event);
    for (const rule of rules) {
      const key = `${this.plan.templateId}:${rule.id}`;
      if (this.activated.has(key)) continue;
      this.activated.add(key);
      this.dynamic.push({
        key,
        id: `dyn_${key}`,
        text: rule.text,
        dynamic: true,
        done: false,
      });
    }
  }

  /** Deterministic threshold/state events derived from the live simulation. */
  update(dt, g) {
    const s = S(g);
    if (!this._alarmFired && s.alarm) { this._alarmFired = true; this.fire('alarm', g); }
    for (const mark of [10, 15, 20, 30]) {
      const ev = `kill:${mark}`;
      if (!this._killMarks.has(ev) && (s.kills || 0) >= mark) {
        this._killMarks.add(ev);
        this.fire(ev, g);
      }
    }
    if (!this._vehicleFired) {
      const v = g && g.vehicleMode;
      if (s.vehicleAbandoned || (v && v.hp != null && v.hp < ((v.def && v.def.hp) || v.maxHp || 100) * 0.6)) {
        this._vehicleFired = true;
        this.fire('vehicle_damaged', g);
      }
    }
    // Evaluate activated bonus objectives. A rule can only be activated once;
    // a satisfied condition is likewise latched once.
    for (const d of this.dynamic) {
      if (d.done) continue;
      const rule = (this.plan.template.eventRules || []).find(r => `${this.plan.templateId}:${r.id}` === d.key);
      if (!rule) continue;
      let ok = false;
      try { ok = !!rule.test(g, this.def); } catch (e) { ok = false; }
      if (ok) { d.done = true; this.optionalDone.add(d.key); }
    }
    return null;
  }

  /** All optional objectives: legacy keys, template keys, then activated dynamics. */
  optionalStatus(g) {
    const def = this.def;
    const out = [];
    const legacy = Array.isArray(def.optionals) ? def.optionals : [];
    for (const key of legacy) {
      const spec = LEGACY_OPTIONAL[key];
      if (!spec) continue;
      let done = false;
      try { done = !!spec.test(g, def); } catch (e) { done = false; }
      out.push({ key, text: spec.text, done, dynamic: false });
    }
    for (const spec of (this.plan.template.optionalSpecs || [])) {
      let done = this.optionalDone.has(spec.id);
      if (!done) { try { done = !!spec.test(g, def); } catch (e) { done = false; } }
      if (done) this.optionalDone.add(spec.id);
      out.push({ key: spec.id, text: spec.text, done, dynamic: false });
    }
    for (const d of this.dynamic) {
      out.push({ key: d.key, id: d.id, text: d.text, done: !!d.done, dynamic: true });
    }
    return out;
  }
}

/** Preview used by the briefing screen (no game state, no side effects). */
export function briefingObjectives(def, missionId) {
  const plan = buildObjectivePlan(def, missionId);
  const phases = [];
  for (const step of plan.primarySteps) {
    if (!phases.length || phases[phases.length - 1].name !== step.phase) {
      phases.push({ name: step.phase, steps: [] });
    }
    phases[phases.length - 1].steps.push({
      id: step.id, text: step.text, sub: step.sub || '',
      condition: completionConditionFor(step),
      requires: step.requires || [],
      kind: step.kind,
    });
  }
  const optionals = (plan.template.optionalSpecs || []).map(s => ({ key: s.id, text: s.text }));
  for (const key of (def && def.optionals) || []) {
    if (LEGACY_OPTIONAL[key] && !optionals.some(o => o.key === key)) {
      optionals.push({ key, text: LEGACY_OPTIONAL[key].text });
    }
  }
  return {
    templateId: plan.templateId,
    templateLabel: plan.template.label,
    templateShort: plan.template.short,
    phases,
    optionals,
    extraction: plan.extraction,
    total: plan.total,
  };
}
