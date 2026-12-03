/**
 * biome-look.js — Phase 2 per-biome visual identity.
 *
 * The pilot proved the treatment works, but copying the industrial kit into every
 * biome would make the country read as one repeated yard. This module gives each
 * existing biome its own profile: ground scale/contrast/tint, how much facade
 * articulation a building of that biome gets, and which of the ten shipped CC0
 * props a site of that biome is staged with.
 *
 * Nothing here adds content: every biome and category already exists in
 * `site-registry.js`, every prop already exists in `cc0-assets.js`, and every
 * parameter only varies how the existing environments are dressed.
 */

const PI = Math.PI;

/**
 * Ground profile
 *  repeat   — detail tiles across a 128 m cell (smaller number = larger features)
 *  contrast — vertex macro-variation amplitude (0 disables the pass)
 *  tint     — multiplier applied to the biome base colour (snow reads lighter,
 *             desert warmer, forest greener) without changing the biome hex
 *  roughness
 */
const GROUND = {
  urban: { repeat: 24, contrast: 0.10, tint: 1.02, roughness: 0.9 },
  coastal: { repeat: 20, contrast: 0.12, tint: 1.0, roughness: 0.92 },
  industrial: { repeat: 18, contrast: 0.11, tint: 1.0, roughness: 0.94 },
  farmland: { repeat: 14, contrast: 0.14, tint: 1.03, roughness: 0.95 },
  river: { repeat: 14, contrast: 0.15, tint: 1.0, roughness: 0.9 },
  // Snow: brighter and smoother than rock, so the cell reads as snow cover.
  mountain: { repeat: 12, contrast: 0.09, tint: 1.22, roughness: 0.86 },
  forest: { repeat: 16, contrast: 0.16, tint: 0.98, roughness: 0.96 },
  desert: { repeat: 10, contrast: 0.13, tint: 1.04, roughness: 0.97 },
  military: { repeat: 20, contrast: 0.09, tint: 1.0, roughness: 0.92 },
  airfield: { repeat: 26, contrast: 0.07, tint: 1.0, roughness: 0.9 },
  border: { repeat: 16, contrast: 0.12, tint: 1.0, roughness: 0.95 },
  underground: { repeat: 22, contrast: 0.06, tint: 0.98, roughness: 0.88 },
};

/**
 * Facade profile
 *  bays      — window bays per long elevation (0 = blank industrial flank)
 *  parapet   — parapet height in metres (0 = flat roof edge)
 *  pilasters — corner pilaster band on the long elevations
 *  plinth    — ground band
 *  seams     — vertical panel seams between bays
 *  winW/winH — window proportions
 */
const FACADE = {
  urban: { bays: 3, parapet: 0.7, pilasters: true, plinth: true, seams: true, winW: 1.8, winH: 1.3 },
  coastal: { bays: 2, parapet: 0.45, pilasters: true, plinth: true, seams: true, winW: 1.7, winH: 1.15 },
  industrial: { bays: 3, parapet: 0.55, pilasters: true, plinth: true, seams: true, winW: 1.7, winH: 1.15 },
  farmland: { bays: 2, parapet: 0.3, pilasters: false, plinth: true, seams: false, winW: 1.35, winH: 1.05 },
  river: { bays: 2, parapet: 0.3, pilasters: false, plinth: true, seams: false, winW: 1.35, winH: 1.05 },
  mountain: { bays: 2, parapet: 0.4, pilasters: true, plinth: true, seams: true, winW: 1.5, winH: 1.0 },
  forest: { bays: 2, parapet: 0.35, pilasters: false, plinth: true, seams: true, winW: 1.45, winH: 1.05 },
  desert: { bays: 2, parapet: 0.5, pilasters: true, plinth: true, seams: false, winW: 1.6, winH: 1.0 },
  military: { bays: 3, parapet: 0.65, pilasters: true, plinth: true, seams: true, winW: 1.6, winH: 1.1 },
  airfield: { bays: 3, parapet: 0.35, pilasters: true, plinth: true, seams: false, winW: 2.0, winH: 1.25 },
  border: { bays: 2, parapet: 0.6, pilasters: true, plinth: true, seams: true, winW: 1.5, winH: 1.0 },
  underground: { bays: 1, parapet: 0.25, pilasters: false, plinth: true, seams: false, winW: 1.2, winH: 0.9 },
};

/**
 * Prop vocabulary per biome, drawn only from the ten shipped props.
 * Slot groups are placed by site-dressing.js:
 *   gate    — approach control line (jersey barriers)
 *   yard    — working clutter along the east elevation
 *   service — utility/lamp/searchlight on the service side
 *   motor   — a single vehicle-sized object
 * An empty group means that biome does not use that kind of staging at all,
 * e.g. a forest clearing has no checkpoint gate.
 */
const PROPS = {
  urban: {
    gate: [],
    yard: ['old_military_crate', 'old_military_crate', 'ammo_box', 'metal_office_desk'],
    service: ['utility_box_01', 'street_lamp_02'],
    motor: ['covered_car'],
  },
  coastal: {
    gate: ['concrete_road_barrier_02', 'concrete_road_barrier_02', 'concrete_road_barrier_02'],
    yard: ['old_military_crate', 'barrel_03', 'barrel_03', 'metal_jerrycan_green'],
    service: ['utility_box_01', 'street_lamp_02'],
    motor: ['covered_car'],
  },
  industrial: {
    gate: ['concrete_road_barrier_02', 'concrete_road_barrier_02', 'concrete_road_barrier_02'],
    yard: ['old_military_crate', 'old_military_crate', 'ammo_box', 'barrel_03'],
    service: ['utility_box_01', 'street_lamp_02'],
    motor: ['covered_car'],
  },
  farmland: {
    gate: [],
    yard: ['old_military_crate', 'metal_jerrycan_green', 'barrel_03'],
    service: ['utility_box_01'],
    motor: ['covered_car'],
  },
  river: {
    gate: [],
    yard: ['old_military_crate', 'metal_jerrycan_green', 'barrel_03'],
    service: ['utility_box_01'],
    motor: ['covered_car'],
  },
  mountain: {
    // Snow switchbacks: road-control kit and cold-weather stores, no yard clutter.
    gate: ['concrete_road_barrier_02', 'concrete_road_barrier_02'],
    yard: ['old_military_crate', 'barrel_03', 'metal_jerrycan_green'],
    service: ['portable_searchlight'],
    motor: [],
  },
  forest: {
    // Logging roads and damp clearings: stores and a work light, no checkpoint.
    gate: [],
    yard: ['old_military_crate', 'old_military_crate', 'barrel_03'],
    service: ['portable_searchlight'],
    motor: [],
  },
  desert: {
    gate: ['concrete_road_barrier_02', 'concrete_road_barrier_02'],
    yard: ['old_military_crate', 'barrel_03', 'barrel_03', 'ammo_box'],
    service: ['portable_searchlight', 'utility_box_01'],
    motor: ['covered_car'],
  },
  military: {
    gate: ['concrete_road_barrier_02', 'concrete_road_barrier_02', 'concrete_road_barrier_02'],
    yard: ['old_military_crate', 'old_military_crate', 'ammo_box', 'metal_jerrycan_green'],
    service: ['portable_searchlight', 'street_lamp_02'],
    motor: ['covered_car'],
  },
  airfield: {
    gate: [],
    yard: ['old_military_crate', 'metal_jerrycan_green', 'barrel_03', 'ammo_box'],
    service: ['portable_searchlight', 'street_lamp_02'],
    motor: ['covered_car'],
  },
  border: {
    gate: ['concrete_road_barrier_02', 'concrete_road_barrier_02', 'concrete_road_barrier_02'],
    yard: ['old_military_crate', 'barrel_03', 'metal_jerrycan_green'],
    service: ['portable_searchlight', 'utility_box_01'],
    motor: [],
  },
  underground: {
    // Only what would be dragged to a service entrance; no outdoor furniture.
    gate: [],
    yard: ['old_military_crate', 'metal_jerrycan_green'],
    service: ['utility_box_01'],
    motor: [],
  },
};

const DEFAULT_GROUND = { repeat: 18, contrast: 0.11, tint: 1.0, roughness: 0.94 };
const DEFAULT_FACADE = FACADE.industrial;
const DEFAULT_PROPS = PROPS.industrial;

/** Resolve the full profile for a biome id. */
export function biomeLook(biome) {
  const key = GROUND[biome] ? biome : 'industrial';
  return {
    biome: key,
    ground: GROUND[key] || DEFAULT_GROUND,
    facade: FACADE[key] || DEFAULT_FACADE,
    props: PROPS[key] || DEFAULT_PROPS,
  };
}

/** Rotation used for the angled third barrier, per biome, for layout variety. */
export const ANGLED_BARRIER_ROT = PI * 0.42;

export default biomeLook;
