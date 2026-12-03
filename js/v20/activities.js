/**
 * activities.js — optional activities attached to every one of the 100 sites.
 * Each activity has a stable ID, a visible prompt, a persistent state change
 * and a consequence in the wider world.
 */

const has = (text, re) => re.test(String(text || '').toUpperCase());

export function activityKindFor(site) {
  const all = `${site.category || ''} ${site.title || ''} ${site.location || ''}`;
  if (has(all, /AIRPORT|RUNWAY|AIRFIELD/)) return 'flightRecords';
  if (has(all, /HARBOR|\bPORT\b|COASTAL|SHIPPING/)) return 'manifest';
  if (has(all, /POWER|UTILITY|REFINERY|PLANT|INDUSTRIAL|FACTORY/)) return 'restorePower';
  if (has(all, /TRANSPORT|RAIL|HUB/)) return 'rerouteSignals';
  if (has(all, /WATER|FLOOD|DAM|PUMP|CANAL|RIVER/)) return 'floodControl';
  if (has(all, /RESEARCH|LABORATORY|MEDICAL|BIOSPHERE/)) return 'researchData';
  if (has(all, /MILITARY|BASE|GARRISON|ARSENAL|COMPOUND/)) return 'armoryAudit';
  if (has(all, /UNDERGROUND|SUBLEVEL|VAULT|TUNNEL|METRO/)) return 'surveyTunnel';
  if (has(all, /RURAL|VILLAGE|FARM|ORCHARD|SETTLEMENT/)) return 'census';
  return 'patrolRoute';
}

const KINDS = {
  flightRecords: { label: 'FLIGHT RECORDS', prompt: 'COPY FLIGHT MANIFEST', consequence: 'airfield traffic records and local intelligence', hold: 1.1 },
  manifest: { label: 'SHIPPING MANIFEST', prompt: 'AUDIT CARGO MANIFEST', consequence: 'port access records and contraband seizure', hold: 1.1 },
  restorePower: { label: 'POWER RESTORATION', prompt: 'RESTART LOCAL GRID', consequence: 'site lighting, powered doors and relay availability', hold: 1.6 },
  rerouteSignals: { label: 'TRAFFIC REROUTE', prompt: 'REROUTE TRAFFIC SIGNALS', consequence: 'civilian vehicle flow at this transport hub', hold: 1.0 },
  floodControl: { label: 'FLOOD CONTROL', prompt: 'ADJUST FLOOD GATE', consequence: 'pump-house water level and traversability', hold: 1.2 },
  researchData: { label: 'RESEARCH ARCHIVE', prompt: 'EXTRACT RESEARCH ARCHIVE', consequence: 'intel archive and regional alert state', hold: 1.7 },
  armoryAudit: { label: 'ARMORY AUDIT', prompt: 'AUDIT ARMORY LEDGER', consequence: 'weapons inventory record and alert consequence', hold: 1.4 },
  surveyTunnel: { label: 'TUNNEL SURVEY', prompt: 'MAP SUBLEVEL CORRIDOR', consequence: 'underground route knowledge and map reveal', hold: 1.5 },
  census: { label: 'VILLAGE CENSUS', prompt: 'REGISTER SETTLEMENT', consequence: 'civilian safety record and local resupply access', hold: 0.9 },
  patrolRoute: { label: 'PATROL ROUTE', prompt: 'LOG PATROL OBSERVATION', consequence: 'regional threat map and patrol route persistence', hold: 1.0 },
};

export class ActivitySystem {
  constructor(game, registry, state, worldState) {
    this.game = game;
    this.registry = registry;
    this.state = state;
    this.worldState = worldState;
    this.defs = new Map();
    this._announced = new Set();
    for (const site of registry.sites) this.defs.set(site.id, this._defsFor(site));
  }

  _defsFor(site) {
    const kindKey = activityKindFor(site);
    const kind = KINDS[kindKey];
    const activityId = `v20.activity.${site.id}`;
    return [{
      id: activityId,
      prompt: kind.prompt,
      consequence: kind.consequence,
      pos: { x: site.world.x - 3.4, y: 5.6, z: site.world.z - 3.4 },
      radius: 1.1,
      hold: kind.hold,
      persistenceKey: activityId,
      getPrompt: (st) => st.complete ? `${kind.label} — COMPLETE` : `${kind.prompt} [${kind.label}]`,
      canInteract: (st) => !st.complete,
      action: (game, prior) => {
        if (prior.complete) return false;
        const s = this.state.get(activityId, {});
        this.state.set(activityId, { ...s, complete: true, kind: kindKey, siteId: site.id, at: Date.now() });
        this.worldState.markSite(site.id, { activityComplete: true, activityKind: kindKey });
        this.worldState.save();
        if (game.ui && game.ui.toast) game.ui.toast(kind.label, `${site.code} — OBJECTIVE LOGGED`);
        if (game.audio && game.audio.pickup) game.audio.pickup();
        if (kindKey === 'restorePower' && this.worldState.data.sites[site.id]) {
          this.worldState.set(`sites.${site.id}.power`, true);
        }
        if (kindKey === 'rerouteSignals' && game.v20 && game.v20.traffic) {
          game.v20.traffic.setSignal(site.id, false);
        }
        return { complete: true, kind: kindKey };
      },
    }];
  }

  forSite(siteId) { return this.defs.get(siteId) || []; }

  status() {
    let complete = 0;
    for (const site of this.registry.sites) if (this.state.get(`v20.activity.${site.id}.complete`, false)) complete++;
    return { complete, total: this.registry.sites.length };
  }

  serialize() { return this.status(); }

  restore() { /* state is already the persistent source of truth */ }
}

export { KINDS as ACTIVITY_KINDS };
export default ActivitySystem;
