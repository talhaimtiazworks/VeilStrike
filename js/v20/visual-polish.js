/**
 * visual-polish.js — Phase 2 environment/visual treatment scope switch.
 *
 * scope: 'pilot'      → only `pilotCells`
 *        'validation' → only `validationCells` (one representative cell per
 *                       existing biome, used for the expansion validation)
 *        'all'        → every resident cell (the full rollout, not yet approved)
 *
 * Every layer asks this module first, so the rollout is a one-line change and
 * no call site needs editing. Layers can also be disabled individually through
 * the URL (`?layers=ground,facade`) to attribute render cost to a single layer.
 */

/** One representative existing environment per biome (first site of each region). */
export const VALIDATION_SITES = Object.freeze({
  'forest': { cell: '1,3', site: 'convoy_rural', title: 'CONVOY RUN', region: 'Vael Forest' },
  'mountain-snow': { cell: '4,0', site: 'snow', title: 'WHITEOUT RELAY', region: 'Northern Highpass' },
  'urban': { cell: '6,7', site: 'urban', title: 'GREYLINE DISTRICT', region: 'Ardavel Capital Core' },
  'industrial': { cell: '15,6', site: 'archive_facility', title: 'ARCHIVE RETRIEVAL', region: 'Kessren Industrial Belt' },
  'coastal': { cell: '1,9', site: 'op_022', title: 'GANTRIES AT DUSK', region: 'Morrow Bay Waterfront' },
  'desert': { cell: '19,11', site: 'desert', title: 'DUSTBOWL CACHE', region: 'Sable Reach' },
  'military': { cell: '5,4', site: 'facility', title: 'KESTREL YARD', region: 'Fort Halvard Perimeter' },
  'airfield': { cell: '12,14', site: 'op_027', title: 'TARMAC SPEAR', region: 'Rookhaven Airfield' },
  'border': { cell: '22,7', site: 'op_019', title: 'REDGATE CROSSING', region: 'Eastern Border Corridor' },
  'underground': { cell: '9,5', site: 'city_blackout', title: 'SILENT GRID', region: 'Subterranean Vaeloria' },
  'river': { cell: '9,10', site: 'investigate_rural', title: 'QUIET HARVEST', region: 'River Vale / Hallow Ford' },
});

const VALIDATION_CELLS = Object.values(VALIDATION_SITES).map(v => v.cell);

export const VISUAL_POLISH = {
  enabled: true,
  // Phase 2 global rollout (approved 2026-11-23). 'validation' and 'pilot'
  // remain available through ?polish= for review and regression capture.
  scope: 'all',
  // Phase 2 pilot cell (kept so the pilot comparison can still be reproduced).
  pilotCells: ['15,6'],
  validationCells: [...VALIDATION_CELLS],
  // Per-layer switches, so a layer can be isolated during review/measurement.
  ground: true,
  facade: true,
  dressing: true,
  atmosphere: true,
  shadows: true,
  // World-scoped prop instancing (consolidated: 1 batch per prop type).
  worldPropBatching: true,
  // Props beyond this distance from the player are dropped from the instance
  // list: a 1 m prop at 150 m is a few pixels inside the fog. The radius stays at
  // the validation value (a 175 m trial measured +~60k triangles at the densest
  // site, past the <=300k guidance); smoothness comes from the taper below and a
  // finer re-filter step, not from a longer draw distance.
  propNearRadius: 150,
  propFadeStart: 0.78,     // fraction of the radius where the taper begins
  propMinFadeScale: 0.12,  // scale at the cut-off
  propRebuildStep: 8,      // metres of travel between instance re-filters
  // Default shadow tier. 1024² until 2048² is validated on real hardware;
  // ?shadowMap=2048 raises it for a profile run.
  shadowMapSize: 1024,
};

/**
 * Review overrides, all optional and non-destructive:
 *   ?polish=off|pilot|validation|all     scope
 *   ?layers=ground,facade                whitelist of enabled layers
 */
(function applyUrlOverride() {
  try {
    if (typeof location === 'undefined' || !location.search) return;
    const params = new URLSearchParams(location.search);
    const mode = params.get('polish');
    if (mode === 'off') { VISUAL_POLISH.enabled = false; return; }
    if (mode === 'all') VISUAL_POLISH.scope = 'all';
    else if (mode === 'pilot') VISUAL_POLISH.scope = 'pilot';
    else if (mode === 'validation') VISUAL_POLISH.scope = 'validation';
    const layers = params.get('layers');
    if (layers) {
      const want = new Set(layers.split(',').map(s => s.trim()).filter(Boolean));
      for (const key of ['ground', 'facade', 'dressing', 'atmosphere', 'shadows']) {
        VISUAL_POLISH[key] = want.has(key);
      }
    }
    const near = Number(params.get('propNear'));
    if (Number.isFinite(near) && near > 0) VISUAL_POLISH.propNearRadius = near;
    const sm = Number(params.get('shadowMap'));
    if (sm === 512 || sm === 1024 || sm === 2048) VISUAL_POLISH.shadowMapSize = sm;
  } catch (e) { /* keep defaults */ }
})();

/** True when the Phase 2 visual treatment should be built for this cell. */
export function polishCell(cellKey) {
  if (!VISUAL_POLISH.enabled) return false;
  if (VISUAL_POLISH.scope === 'all') return true;
  if (VISUAL_POLISH.scope === 'pilot') return VISUAL_POLISH.pilotCells.includes(cellKey);
  return VISUAL_POLISH.validationCells.includes(cellKey);
}

/** True when the world-level atmosphere/shadow rig is active. */
export function polishWorld() {
  return VISUAL_POLISH.enabled && VISUAL_POLISH.atmosphere;
}

/** True when the pilot/validation subset is active rather than the whole world. */
export function isPartialScope() {
  return VISUAL_POLISH.enabled && VISUAL_POLISH.scope !== 'all';
}

export default VISUAL_POLISH;
