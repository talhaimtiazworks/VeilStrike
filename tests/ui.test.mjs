import test from 'node:test';
import assert from 'node:assert/strict';

// Lightweight DOM stub: exercises the real briefing/debrief renderers without
// a browser. This is a structural check, not a visual/responsive verification.
const elements = new Map();
function el(id) {
  if (!elements.has(id)) {
    elements.set(id, {
      id, textContent: '', innerHTML: '', disabled: false,
      classList: { add() {}, remove() {}, contains: () => false },
      addEventListener() {}, appendChild() {},
    });
  }
  return elements.get(id);
}
globalThis.document = {
  getElementById: el,
  querySelector: () => el('panel-title'),
  querySelectorAll: () => [],
  createElement: () => el('created-' + Math.random()),
  addEventListener() {},
};

const { UI } = await import('../js/ui.js');
const { MISSION_DEFS } = await import('../js/missions.js');
const { MISSION_ORDER } = await import('../js/progress.js');

function makeUI() {
  const game = {
    progress: {
      data: { difficulty: 'standard', missions: {} },
      isMissionUnlocked: () => true,
      unlockRequirement: () => null,
      rank: { name: 'RECRUIT' },
      rankProgress: 0.25,
      difficulty: { name: 'STANDARD' },
    },
    settings: { difficulty: 'standard' },
  };
  const ui = Object.create(UI.prototype);
  ui.game = game;
  ui.screens = new Proxy({}, { get: () => ({}) });
  ui.shown = [];
  ui.showScreen = (s) => ui.shown.push(s);
  return ui;
}

test('real briefing renderer handles all 100 operations with phase/optional/extraction detail', () => {
  const ui = makeUI();
  for (const id of MISSION_ORDER) {
    el('brief-objectives').innerHTML = '';
    ui.showBrief(id, 'missions');
    const html = el('brief-objectives').innerHTML;
    assert.ok(html.includes('PRIMARY OBJECTIVES'), `${id}: missing primaries`);
    assert.ok(html.includes('PHASE —'), `${id}: missing phases`);
    assert.ok(html.includes('COMPLETE:'), `${id}: missing completion conditions`);
    assert.ok(html.includes('OPTIONAL OBJECTIVES'), `${id}: missing optionals`);
    assert.ok(html.includes('EXTRACTION REQUIREMENTS'), `${id}: missing extraction terms`);
    assert.ok(html.includes('MISSION TYPE'), `${id}: missing template label`);
    assert.ok(MISSION_DEFS[id]);
  }
});

test('real debrief renderer includes the v18.2.0 evaluation fields', () => {
  const ui = makeUI();
  const ctx = {
    template: 'sabotage', objectivesDone: 6, objectivesTotal: 6,
    optionalDone: 2, optionalTotal: 4, optionalBonus: 100, optionals: [
      { key: 'tp_charges', text: 'PLANT EVERY CHARGE', done: true, dynamic: false },
      { key: 'x:qrf', text: 'BREAK QRF', done: false, dynamic: true },
    ],
    outcome: 'EXTRACTED', timeSec: 305, parTime: 440, playerDeaths: 1,
    teammateCasualties: null, shots: 40, hits: 26, damageTaken: 12,
    intelFound: 1, intelTotal: 2, checkpointsUsed: 1, alarm: true,
  };
  const result = {
    rating: 81, xp: 220, newMedals: ['extraction'], allMedals: ['extraction'],
    unlocks: ['MEDAL — EXTRACTION SPECIALIST'], rankUp: null,
    repeatCompletion: false,
  };
  ui.showDebrief(result, MISSION_DEFS.op_023, ctx);
  const html = el('debrief-body').innerHTML;
  for (const needle of ['MISSION EVALUATION', 'PLAYER DEATHS', 'TEAMMATE CASUALTIES',
    'N/A — NO ALLY SQUAD', 'OPTIONAL BONUS', 'BREAK QRF', '✓ 6/6']) {
    assert.ok(html.includes(needle), `debrief missing: ${needle}`);
  }
});
