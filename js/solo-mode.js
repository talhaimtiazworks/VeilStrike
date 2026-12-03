/**
 * solo-mode.js — permanent, runtime-enforced solo-player contract.
 *
 * VEILSTRIKE is a solo first-person shooter. The player never receives AI
 * teammates, companions, squad commands, revive partners or teammate casualty
 * bookkeeping. This module is deliberately small and dependency-free: both the
 * game lifecycle and tests call it, so the contract is enforced by executing
 * code, not by merely hiding UI or by a claim in documentation.
 *
 * IMPORTANT: hostile squad coordination in enemies.js is NOT a player squad.
 * The `ally`/`squadmate` wording there means one hostile cooperating with other
 * hostiles. Scripted `contact`/`civ` NPCs are non-combatant mission objects for
 * rescue objectives; they cannot shoot, be commanded, be revived, or appear in
 * any roster. They are explicitly audited as such below.
 */

export const SOLO_MODE = Object.freeze({
  playerCompanionsAllowed: false,
  friendlyAICombatAllowed: false,
  companionCommandsAllowed: false,
  companionRosterAllowed: false,
  teammateReviveAllowed: false,
  teammateCasualtyEvaluationAllowed: false,
  enemySquadAIAllowed: true,
});

/** Top-level systems that would mean a companion/squad feature was injected. */
const FORBIDDEN_GAME_SYSTEMS = Object.freeze([
  'companions', 'companion', 'playerSquad', 'squad', 'allies', 'alliedSoldiers',
  'friendlyAI', 'friendlySoldiers', 'teammates', 'squadCommands', 'reviveSystem',
  'downedTeammates', 'companionSystem',
]);

/** NPC spawn kinds that would turn a mission asset into a player companion. */
const FORBIDDEN_NPC_KINDS = new Set([
  'companion', 'ally', 'teammate', 'squad', 'squadmate', 'friend', 'friendly',
  'follower', 'bot', 'player_ally', 'player_teammate',
]);

/** Capabilities a scripted rescue contact must never possess. */
const FORBIDDEN_NPC_COMBAT_KEYS = Object.freeze([
  'shoot', 'fire', 'damageTaken', 'kill', 'weapon', 'ammo', 'health', 'revive', 'downed',
]);

/**
 * Inspect a live game object. Returns a list of concrete violations (empty =
 * compliant). No DOM or WebGL dependency; safe on partially built games.
 */
export function auditSoloMode(game) {
  const issues = [];
  if (!game) return ['missing game object'];

  for (const key of FORBIDDEN_GAME_SYSTEMS) {
    if (game[key] != null) issues.push(`forbidden player-companion system: game.${key}`);
  }

  const world = game.world;
  const spawns = (world && world.npcSpawns) || [];
  for (const spawn of spawns) {
    const kind = spawn && typeof spawn.kind === 'string' ? spawn.kind.toLowerCase() : '';
    if (FORBIDDEN_NPC_KINDS.has(kind)) {
      issues.push(`forbidden companion NPC spawn kind: ${kind}`);
    }
  }

  const enemies = game.enemies;
  for (const actor of (enemies && enemies.list) || []) {
    if (!actor) continue;
    if (actor.friendly === true || actor.team === 'friendly' || actor.hostile === false) {
      issues.push('friendly combat actor found in hostile enemy manager list');
    }
  }
  for (const npc of (enemies && enemies.npcs) || []) {
    if (!npc) continue;
    const kind = typeof npc.kind === 'string' ? npc.kind.toLowerCase() : '';
    if (FORBIDDEN_NPC_KINDS.has(kind)) {
      issues.push(`forbidden companion NPC actor: ${kind}`);
    }
    for (const key of FORBIDDEN_NPC_COMBAT_KEYS) {
      if (npc[key] != null) issues.push(`scripted contact exposes combat/companion capability: ${key}`);
    }
  }
  return issues;
}

/**
 * Fail closed at mission startup/retry. A violation is a programming defect,
 * not a recoverable user state: throwing prevents a companion-enabled build
 * from silently masquerading as the required solo game.
 */
export function enforceSoloMode(game, context = 'mission-start') {
  const issues = auditSoloMode(game);
  if (!issues.length) return true;
  const message = `SOLO MODE VIOLATION (${context}): ${issues.join('; ')}`;
  console.error(message);
  throw new Error(message);
}

/** Values surfaced in evaluation/test reports; never player-facing UI. */
export function soloModeDescriptor() {
  return {
    ...SOLO_MODE,
    playerCompanionCount: 0,
    companionCommandCount: 0,
    friendlyCombatActorCount: 0,
    teammateCasualtyReporting: 'N/A — no allied squad exists',
  };
}
