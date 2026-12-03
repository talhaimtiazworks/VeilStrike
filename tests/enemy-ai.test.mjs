import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { EnemyManager } from '../js/enemies.js';

function fakeEnemy(pos, overrides = {}) {
  return Object.assign({
    alive: true, state: 'patrol', pos: pos.clone(), rng: () => 0.4,
    coordination: 1, canSeePlayer: true, archetype: 'rifleman',
    lastKnown: pos.clone(), lastKnownValid: true, lastKnownConfidence: 0.8,
    lastKnownUncertainty: 2, lastKnownAt: 0,
    surrendered: false, fled: false, hearMod: 1, stress: 0, stressT: 0,
    chatterCd: 0, _nextRadioAt: 0, contacts: [], heard: [],
    receiveContact(c) { this.contacts.push({ ...c, position: c.position.clone() }); return true; },
    hear(n) { this.heard.push({ kind: n.kind, radius: n.radius, time: n.time }); },
    update() {}, damage() {}, model: { root: new THREE.Group() },
  }, overrides);
}

function makeManager() {
  const game = {
    scene: new THREE.Scene(),
    time: 10,
    player: { pos: new THREE.Vector3(0, 0, 0) },
    progress: { difficulty: { coordination: 1 } },
    world: { interactables: [], npcSpawns: [] },
    audio: {
      alertLevel: 0, radios: [], squelches: 0,
      radioSquelch() { this.squelches++; },
    },
    ui: { radio(text) { this.radioText = text; } },
    alarms: 0,
    onAlarmRaised() { this.alarms++; },
    physics: { actors: [], hasLOS: () => true, repairSpawnPoint() {} },
  };
  const mgr = new EnemyManager(game);
  mgr.reset();
  mgr.beginMissionRun('op_023', 60);
  return { mgr, game };
}

test('enemy perception shares last-known position via delayed radio reports', () => {
  const { mgr, game } = makeManager();
  const spotter = fakeEnemy(new THREE.Vector3(0, 0, 0));
  const listenerA = fakeEnemy(new THREE.Vector3(8, 0, 4));
  const listenerB = fakeEnemy(new THREE.Vector3(-9, 0, 3));
  mgr.list.push(spotter, listenerA, listenerB);

  mgr.onPlayerSpotted(spotter);
  assert.ok(mgr.squadAlert >= 0.78);
  assert.ok(mgr.squadLastKnownT === game.time);
  assert.equal(mgr._comms.length, 1);
  assert.equal(game.audio.squelches, 1);
  assert.ok(game.ui.radioText, 'radio chatter missing');
  assert.equal(game.alarms, 1);

  game.time += 2;             // radio delay elapses
  mgr.update(0.016);
  assert.equal(listenerA.contacts.length, 1);
  assert.equal(listenerB.contacts.length, 1);
  assert.equal(spotter.contacts.length, 0, 'sender should not receive its own report');
  const report = listenerA.contacts[0];
  assert.ok(report.confidence > 0 && report.confidence <= 0.92);
  assert.ok(report.uncertainty > 2.4);
  // A relay report may legitimately be queued for the next radio tick.
  assert.ok(mgr._comms.length <= 1);
});

test('enemy squad reacts to shots and downed comrades without companion systems', () => {
  const { mgr } = makeManager();
  const victim = fakeEnemy(new THREE.Vector3(0, 0, 0));
  const nearby = fakeEnemy(new THREE.Vector3(6, 0, 0));
  const distant = fakeEnemy(new THREE.Vector3(60, 0, 0));
  mgr.list.push(victim, nearby, distant);

  mgr.onAllyShot(victim, new THREE.Vector3(3, 0, 2));
  assert.ok(mgr.squadAlert >= 0.62);
  assert.equal(mgr._comms.length, 1);

  victim.lastKnownAt = mgr.game.time;
  mgr.onAllyDown(victim);
  assert.ok(mgr.squadAlert >= 0.48);
  assert.ok(nearby.stress >= 0.2);
  assert.equal(distant.stress, 0, 'distant hostile should not be magically affected');
});

test('noise dispatch, calm/stand-down and retries leave no accumulated AI state', () => {
  const { mgr, game } = makeManager();
  const e = fakeEnemy(new THREE.Vector3(2, 0, 1));
  mgr.list.push(e);
  mgr.hearNoise(new THREE.Vector3(2, 0, 1), 40, 'explosion');
  assert.equal(e.heard.length, 1);
  assert.equal(e.heard[0].kind, 'explosion');

  mgr.squadAlert = 0.9;
  mgr.combatTimeout(e);
  assert.ok(mgr.squadAlert <= 0.75);
  for (let i = 0; i < 10; i++) mgr.combatTimeout(e);
  assert.equal(mgr.squadAlert, 0, 'squad alert must be able to decay to zero');

  const before = mgr.list.length;
  mgr.reset();
  mgr.beginMissionRun('op_023', 60);
  assert.equal(mgr.list.length, 0);
  assert.equal(mgr.npcs.length, 0);
  assert.equal(mgr._comms.length, 0);
  assert.equal(mgr.squadAlert, 0);
  assert.equal(mgr.surgeQueue, 0);
  assert.equal(mgr.kills, 0);
  assert.ok(before > 0);
});

test('enemy squad AI functions exist and are independent of any companion system', () => {
  const source = readFileSync(new URL('../js/enemies.js', import.meta.url), 'utf8');
  for (const fn of ['_perceive', '_spotPlayer', 'hear', '_patrol', '_search', '_combat',
    '_queueCommunication', '_deliverCommunications', 'shareLastKnown', 'onPlayerSpotted',
    'onAllyShot', 'onAllyDown', 'combatTimeout', 'reset', 'beginMissionRun', 'update']) {
    assert.match(source, new RegExp(`^\\s+${fn}\\s*\\(`, 'm'), `missing enemy AI function ${fn}`);
  }
  assert.ok(!/^\s+(companion|teammate|revive|commandSquad)\s*\(/im.test(source));
});
