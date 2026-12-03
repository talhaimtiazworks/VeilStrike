import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { auditSoloMode, enforceSoloMode, SOLO_MODE, soloModeDescriptor } from '../js/solo-mode.js';
import { MISSION_DEFS } from '../js/missions.js';
import { MISSION_ORDER } from '../js/progress.js';
import { makeGame } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');

test('solo contract values are fail-closed', () => {
  assert.equal(SOLO_MODE.playerCompanionsAllowed, false);
  assert.equal(SOLO_MODE.friendlyAICombatAllowed, false);
  assert.equal(SOLO_MODE.companionCommandsAllowed, false);
  assert.equal(SOLO_MODE.companionRosterAllowed, false);
  assert.equal(SOLO_MODE.teammateReviveAllowed, false);
  assert.equal(SOLO_MODE.teammateCasualtyEvaluationAllowed, false);
  assert.equal(SOLO_MODE.enemySquadAIAllowed, true);
  assert.equal(soloModeDescriptor().playerCompanionCount, 0);
});

test('runtime audit detects injected companion systems and fails closed', () => {
  const g = makeGame(MISSION_DEFS.op_023, 'op_023');
  assert.deepEqual(auditSoloMode(g), []);
  assert.equal(enforceSoloMode(g, 'test-clean'), true);

  g.companions = [];
  g.world.npcSpawns = [];
  g.world.npcSpawns.push({ kind: 'ally' });
  g.enemies.list.push({ friendly: true, pos: g.player.pos });
  g.enemies.npcs = [];
  g.enemies.npcs.push({ kind: 'companion', shoot() {} });
  const issues = auditSoloMode(g);
  assert.ok(issues.some(s => s.includes('game.companions')));
  assert.ok(issues.some(s => /npc spawn kind/i.test(s)));
  assert.ok(issues.some(s => s.includes('friendly combat actor')));
  assert.ok(issues.some(s => s.includes('companion NPC actor')));
  assert.ok(issues.some(s => s.includes('capability: shoot')));
  assert.throws(() => enforceSoloMode(g, 'test-injected'), /SOLO MODE VIOLATION/);
});

test('all 100 operations spawn zero friendly companions', () => {
  const failures = [];
  for (const id of MISSION_ORDER) {
    const g = makeGame(MISSION_DEFS[id], id);
    const issues = auditSoloMode(g);
    if (issues.length) failures.push(`${id}: ${issues.join(', ')}`);
    assert.equal((g.enemies.npcs || []).filter(n => n && n.kind !== 'contact' && n.kind !== 'civ').length, 0);
  }
  assert.deepEqual(failures, []);
});

test('no companion command interface, input binding or HUD exists', () => {
  const html = read('index.html');
  const ui = read('js/ui.js');
  const game = read('js/game.js');
  const touch = read('js/touch.js');
  const surfaces = [html, ui, game, touch].map(s =>
    s.split('\n').filter(line => !line.includes('N/A — NO ALLY SQUAD')).join('\n'));
  for (const [name, text] of surfaces.entries()) {
    assert.ok(!/btn-[^"'\s]*(companion|squad|ally|teammate|revive)/i.test(text), `surface ${name}: companion button`);
    assert.ok(!/\b(REGROUP|REVIVE|COMPANION COMMAND|SQUAD COMMAND|TEAMMATE DOWN)\b/i.test(text), `surface ${name}: companion command string`);
  }
  assert.ok(!/\bKey[A-Z].*(companion|squad)/i.test(game));
  assert.ok(!/tbtn-(companion|squad|revive)/i.test(touch));
});

test('no companion spawn is authored in any map or mission definition', () => {
  const sources = ['js/world.js', 'js/campaign-maps.js', 'js/missions.js', 'js/campaign-data.js'];
  for (const file of sources) {
    const text = read(file);
    const calls = [];
    for (const line of text.split('\n')) {
      const m = line.match(/_npc\s*\([^\n]*?['"]([a-z_]+)['"]/);
      if (m) calls.push(m[1].toLowerCase());
    }
    for (const kind of calls) {
      assert.ok(kind === 'contact' || kind === 'civ', `${file}: non-mission NPC kind ${kind}`);
    }
  }
});

test('scripted rescue contacts stay inert: no friendly firing or revival', () => {
  const enemiesSource = read('js/enemies.js');
  const npcSection = enemiesSource.slice(enemiesSource.indexOf('class NPC'), enemiesSource.indexOf('export class EnemyManager'));
  assert.ok(npcSection.includes("this.kind = spawn.kind"));
  assert.ok(!/shoot\s*\(/.test(npcSection), 'NPC can shoot');
  assert.ok(!/revive\s*\(/.test(npcSection), 'NPC can revive');
  assert.ok(!/damageTaken\s*\(/.test(npcSection), 'NPC has combat health model');
  assert.ok(!/friendly\s*=\s*true/.test(npcSection), 'NPC registered as friendly combatant');
});

test('evaluation never depends on teammate data', () => {
  const g = makeGame(MISSION_DEFS.op_023, 'op_023');
  const ctx = g.missions.missionRunContext(true);
  assert.equal(ctx.teammateCasualties, null);
  assert.equal(Object.prototype.hasOwnProperty.call(ctx, 'teammateDeaths'), false);
  const progressSource = read('js/progress.js');
  const ratingBody = progressSource.slice(progressSource.indexOf('evaluateMission('), progressSource.indexOf('// --- medals'));
  assert.ok(!/teammate|companion|ally/i.test(ratingBody));
});
