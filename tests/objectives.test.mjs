import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MISSION_DEFS, MissionManager, syncCampaignMissionDefs } from '../js/missions.js';
import { CAMPAIGN_CATALOG, getMissionMinEnemies } from '../js/campaign-data.js';
import { MISSION_ORDER } from '../js/progress.js';
import {
  OBJECTIVE_TEMPLATES, ObjectiveRuntime, buildObjectivePlan,
  briefingObjectives, templateForMission,
} from '../js/objectives.js';
import { makeGame, satisfy, driveToCompletion, KNOWN_STEP_KINDS } from './helpers.mjs';

syncCampaignMissionDefs();

function driveStages(g) {
  const m = g.missions;
  for (let guard = 0; guard < 30 && !g.completed; guard++) {
    const stage = m.stage;
    if (stage === 'approach') g.world.activeTrigger = 'breach';
    else if (stage === 'enter') g.world.activeTrigger = 'enter_facility';
    else if (stage === 'locate') m.onTerminalComplete();
    else if (stage === 'escape') g.world.activeTrigger = 'dock';
    else if (stage === 'clear') {
      g.enemies.activeHostiles = 0; g.enemies._reserve = []; g.enemies.surgeQueue = 0;
    } else if (stage === 'extract') g.player.pos.copy(g.world.extractionPoint);
    else break;
    m.update(0.05);
  }
  return g.finalCtx;
}

test('all 100 operations resolve to a functional objective template and complete', () => {
  assert.equal(MISSION_ORDER.length, 100);
  const usedTemplates = new Set();
  const failures = [];
  for (const id of MISSION_ORDER) {
    const def = MISSION_DEFS[id];
    try {
      assert.ok(def, `missing def for ${id}`);
      const preview = briefingObjectives(def, id);
      assert.ok(OBJECTIVE_TEMPLATES[preview.templateId], `${id}: bad template`);
      usedTemplates.add(preview.templateId);
      assert.ok(preview.total > 0, `${id}: no primary objectives`);
      assert.ok(preview.phases.length >= 2, `${id}: no phase transitions`);
      assert.ok(preview.optionals.length >= 1, `${id}: no optional objectives`);
      assert.match(preview.extraction, /LZ|extraction/i);
      for (const step of (def.seq || [])) assert.ok(KNOWN_STEP_KINDS.has(step.kind), `${id}: unknown kind ${step.kind}`);

      const g = makeGame(def, id);
      const ctx = g.missions.isSeq ? driveToCompletion(g, def) : driveStages(g);
      assert.ok(g.completed, `${id}: mission did not complete (stage=${g.missions.stage}, idx=${g.missions.seqIdx})`);
      assert.equal(g.failReason, undefined, `${id}: extraction was denied`);
      assert.ok(ctx, `${id}: no evaluation context`);
      assert.equal(ctx.primaryCompleted, ctx.primaryTotal, `${id}: measured primaries incomplete`);
      assert.equal(ctx.objectivesDone, ctx.objectivesTotal, `${id}: reported primaries incomplete`);
      assert.equal(ctx.outcome, 'EXTRACTED');
      assert.ok(ctx.optionalTotal >= 1, `${id}: optional objectives missing`);
      assert.ok(Array.isArray(ctx.optionals));
      assert.equal(ctx.playerDeaths, 0);
      assert.equal(ctx.teammateCasualties, null);
    } catch (err) {
      failures.push(`${id}: ${err.message}`);
    }
  }
  assert.deepEqual(failures, [], `operation failures:\n${failures.join('\n')}`);
  assert.equal(usedTemplates.size, 8, `templates exercised: ${[...usedTemplates].join(', ')}`);
});

test('every template has real gameplay predicates, phases and event rules', () => {
  for (const [id, t] of Object.entries(OBJECTIVE_TEMPLATES)) {
    assert.ok(t.label && t.short, `${id}: missing labels`);
    assert.equal(t.phases.length, 4, `${id}: phase count`);
    assert.ok(t.optionalSpecs.length >= 2, `${id}: optional objectives`);
    assert.ok(t.eventRules.length >= 1, `${id}: event rules`);
    assert.match(t.extraction, /primary|must|before|LZ/i, `${id}: extraction text`);
    for (const spec of [...t.optionalSpecs, ...t.eventRules]) {
      assert.equal(typeof spec.test, 'function', `${id}: ${spec.id} has no functional condition`);
      assert.equal(typeof spec.text, 'string');
    }
  }
  // Direct condition probes: predicates must read real state and flip on it.
  const def = MISSION_DEFS.op_023;
  const g = makeGame(def, 'op_023');
  const plan = buildObjectivePlan(def, 'op_023');
  const rt = new ObjectiveRuntime(g, plan, def);
  const keys = plan.template.optionalSpecs.map(s => s.key || s.id);
  assert.ok(keys.includes('tp_charges'));
  let status = rt.optionalStatus(g);
  const charge = status.find(o => o.key === 'tp_charges');
  assert.equal(charge.done, false);
  for (const it of g.world.interactables) if (it.id.startsWith('charge_')) it.used = true;
  status = rt.optionalStatus(g);
  assert.equal(status.find(o => o.key === 'tp_charges').done, true);
});

test('sequential prerequisites, phase transitions and primary measurement', () => {
  const id = 'op_023';
  const def = MISSION_DEFS[id];
  const g = makeGame(def, id);
  const m = g.missions;
  const first = m.objectivePlan.primarySteps[0];
  const second = m.objectivePlan.primarySteps[1];
  assert.equal(m.seqStep.id, first.id);
  assert.equal(m.objectives.prerequisitesMet(second), false, 'second step must require the first');
  assert.equal(m.objectives.prerequisitesMet(first), true);
  const initialPhase = m.objectives.phase;
  satisfy(g, first);
  m.update(0.05);
  assert.equal(m.seqIdx, 1);
  assert.equal(m.objectives.completed.has(first.id), true);
  assert.equal(m.objectives.prerequisitesMet(second), true);
  assert.equal(m.objectives.primaryCounts().done, 1);
  driveToCompletion(g, def);
  assert.equal(m.objectives.primaryCounts().done, def.seq.length);
  assert.notEqual(m.objectives.phase, initialPhase);
});

test('dynamic objectives activate once, are checkpoint-safe and never block extraction', () => {
  const id = 'op_023';
  const def = MISSION_DEFS[id];
  const g = makeGame(def, id);
  const m = g.missions;
  g.stats.alarm = true;
  m.update(0.05);
  const snapshot = m.objectives.snapshot();
  assert.equal(snapshot.eventsFired.includes('alarm'), true);
  assert.equal(snapshot.dynamic.length, 1);
  m.update(0.05);
  m.update(0.05);
  assert.equal(m.objectives.dynamic.length, 1, 'dynamic objective duplicated');
  // The dynamic objective is optional: primary chain is untouched.
  assert.equal(m.seqIdx, 0);
  // Satisfy its real condition, then confirm it is latched once.
  g.enemies.activeHostiles = 0; g.enemies._reserve = []; g.enemies.surgeQueue = 0;
  m.update(0.05);
  assert.equal(m.objectives.dynamic[0].done, true);
  const opts = m.objectives.optionalStatus(g);
  assert.equal(opts.filter(o => o.dynamic).length, 1);
  assert.equal(opts.find(o => o.dynamic).done, true);
  // Reloading the same checkpoint state must not re-activate or duplicate it.
  m.objectives.reset(snapshot);
  m.update(0.05);
  assert.equal(m.objectives.dynamic.length, 1);
  assert.equal(m.objectives.optionalStatus(g).filter(o => o.dynamic).length, 1);
  // Still completable with all optional objectives deliberately untouched.
  driveToCompletion(g, def);
  assert.equal(g.completed, true);
});

test('checkpoints restore objective state and retries never duplicate objectives', () => {
  const id = 'op_023';
  const def = MISSION_DEFS[id];
  const g = makeGame(def, id);
  const m = g.missions;
  for (let i = 0; i < 2; i++) {
    satisfy(g, def.seq[i]);
    m.update(0.05);
  }
  assert.equal(m.seqIdx, 2);
  m.saveCheckpoint();
  const cp = m.checkpointData;
  assert.ok(cp.objectives && cp.objectives.completed.length === 2);
  const optionalBefore = m.optionalStatus().length;
  g.missions = new MissionManager(g);
  g.missions.start(id, cp);
  const m2 = g.missions;
  assert.equal(m2.seqIdx, 2, 'checkpoint did not restore the active step');
  assert.equal(m2.objectives.completed.size, 2);
  assert.equal(m2.optionalStatus().length, optionalBefore, 'retry duplicated objectives');
  driveToCompletion(g, def);
  assert.equal(g.finalCtx.objectivesDone, def.seq.length, 'retry double-counted primaries');
  // Legacy checkpoints without objective state infer the completed chain.
  const g2 = makeGame(def, id);
  for (let i = 0; i < 3; i++) { satisfy(g2, def.seq[i]); g2.missions.update(0.05); }
  g2.missions.saveCheckpoint();
  const legacyCp = JSON.parse(JSON.stringify(g2.missions.checkpointData));
  delete legacyCp.objectives;
  g2.missions = new MissionManager(g2);
  g2.missions.start(id, legacyCp);
  assert.equal(g2.missions.seqIdx, 3);
  assert.equal(g2.missions.objectives.completed.size, 3);
  driveToCompletion(g2, def);
  assert.equal(g2.completed, true);
});

test('mission failure path is reachable and reports a failed outcome', () => {
  const id = 'facility';
  const g = makeGame(MISSION_DEFS[id], id);
  g.missions.lockdownActive = true;
  g.missions.lockdownLeft = 0.01;
  g.missions.update(1);
  assert.match(g.failed, /lockdown/i);
  const ctx = g.missions.missionRunContext(false);
  assert.equal(ctx.outcome, 'FAILED');
  assert.equal(ctx.extracted, false);
});

test('every template event activates exactly once on its own representative operation', () => {
  const representatives = {
    sabotage: 'op_023', demolition: 'op_021', hostage_rescue: 'op_033',
    intelligence_recovery: 'archive_facility', reconnaissance: 'recon_desert',
    target_elimination: 'snow', extraction: 'extract_desert', area_defence: 'defense_urban',
  };
  for (const [templateId, id] of Object.entries(representatives)) {
    const def = MISSION_DEFS[id];
    const plan = buildObjectivePlan(def, id);
    assert.equal(plan.templateId, templateId, `${id}: wrong template`);
    const g = makeGame(def, id);
    const rule = plan.template.eventRules[0];
    g.missions.objectives.fire(rule.event, g);
    assert.equal(g.missions.objectives.dynamic.length, 1, `${templateId}: no activation`);
    assert.equal(g.missions.objectives.dynamic[0].key, `${templateId}:${rule.id}`);
    g.missions.objectives.fire(rule.event, g);
    g.missions.objectives.fire(rule.event, g);
    assert.equal(g.missions.objectives.dynamic.length, 1, `${templateId}: duplicate activation`);
    assert.equal(typeof rule.test(g, def), 'boolean', `${templateId}: condition is not boolean-safe`);
  }
});

test('template extraction gates enforce real world state', () => {
  const id = 'op_023';
  const def = MISSION_DEFS[id];
  const g = makeGame(def, id);
  for (let i = 0; i < def.seq.length - 1; i++) {
    satisfy(g, def.seq[i]);
    g.missions.update(0.05);
  }
  assert.equal(g.missions.seqStep.kind, 'extract');
  g.player.pos.copy(g.world.extractionPoint);
  assert.equal(g.missions.canCompleteExtraction(), true);
  const charge = g.world.interactables.find(i => i.id.startsWith('charge_'));
  charge.used = false;
  assert.equal(g.missions.canCompleteExtraction(), false, 'sabotage extraction ignored unplanted charge');
  charge.used = true;
  assert.equal(g.missions.canCompleteExtraction(), true);
});

test('solo missions stay solo: no squad-only step or ally dependency is introduced', () => {
  const forbidden = new Set(['squad_follow', 'squad_command', 'ally_follow', 'teammate']);
  for (const entry of CAMPAIGN_CATALOG) {
    for (const step of (entry.primarySteps || [])) {
      assert.ok(!forbidden.has(step.kind), `${entry.id}: squad-only step ${step.kind}`);
    }
  }
  for (const def of Object.values(MISSION_DEFS)) {
    if (!def.seq) continue;
    for (const step of def.seq) assert.ok(!forbidden.has(step.kind));
  }
  assert.equal(templateForMission(MISSION_DEFS.range, 'range'), null);
});

test('generated campaign budget, order and identity remain intact', () => {
  assert.equal(CAMPAIGN_CATALOG.length, 100);
  assert.equal(CAMPAIGN_CATALOG.reduce((sum, e) => sum + e.minEnemies, 0), 14900);
  for (let n = 1; n <= 100; n++) assert.equal(getMissionMinEnemies(n), 50 + (n - 1) * 2);
  assert.equal(new Set(CAMPAIGN_CATALOG.map(e => e.id)).size, 100);
  assert.equal(new Set(CAMPAIGN_CATALOG.map(e => e.layoutId)).size, 100);
  assert.deepEqual(MISSION_ORDER.slice(18), CAMPAIGN_CATALOG.slice(18).map(e => e.id));
});
