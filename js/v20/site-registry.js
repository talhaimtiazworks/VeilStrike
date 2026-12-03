/**
 * site-registry.js — v20 country geography and the 100-environment conversion.
 *
 * Site metadata is derived from the live legacy mission definitions so no
 * environment can silently disappear. Geography is a deterministic Phase 0
 * planning proposal encoded as executable runtime data.
 */

import { MISSION_DEFS } from '../missions.js';
import { MISSION_ORDER } from '../progress.js';

export const WORLD_VERSION = 'v20.0.0';
export const CELL_SIZE = 128;
export const MAP_WIDTH_CELLS = 24;
export const MAP_HEIGHT_CELLS = 18;

export const REGIONS = Object.freeze({
  ardavel: { id: 'ardavel', name: 'Ardavel Capital Core', anchor: [7, 8], biome: 'urban', terrain: 'dense rain-washed blocks, terraces, civic quarter', roads: ['A1', 'A2', 'ARDAVEL_RING', 'METRO'] },
  morrow: { id: 'morrow', name: 'Morrow Bay Waterfront', anchor: [2, 10], biome: 'coastal', terrain: 'fog port, quays, fishing streets, container stacks', roads: ['A1', 'COASTAL', 'QUAY'] },
  vesper: { id: 'vesper', name: 'Vesper Port', anchor: [3, 13], biome: 'coastal', terrain: 'small naval harbour, inspection piers, salt marsh', roads: ['COASTAL', 'HARBOUR'] },
  kessren: { id: 'kessren', name: 'Kessren Industrial Belt', anchor: [14, 7], biome: 'industrial', terrain: 'foundries, rail sidings, chemical works, worker housing', roads: ['A2', 'RAIL', 'FREIGHT'] },
  lowfield: { id: 'lowfield', name: 'Lowfield Basin', anchor: [11, 13], biome: 'farmland', terrain: 'open farmland, silos, irrigation channels, dirt tracks', roads: ['R12', 'COUNTY', 'FARM'] },
  river: { id: 'river', name: 'River Vale / Hallow Ford', anchor: [10, 11], biome: 'river', terrain: 'floodplain roads, bridges, pumping stations, hamlets', roads: ['R12', 'RIVER', 'LEVEE'] },
  highpass: { id: 'highpass', name: 'Northern Highpass', anchor: [6, 2], biome: 'mountain', terrain: 'snow switchbacks, cliffs, tunnels, radar crests', roads: ['R7', 'TUNNEL', 'RIDGE'] },
  forest: { id: 'forest', name: 'Vael Forest', anchor: [4, 4], biome: 'forest', terrain: 'pine forest, logging roads, damp clearings, timber ridges', roads: ['R7', 'FOREST'] },
  sable: { id: 'sable', name: 'Sable Reach', anchor: [20, 12], biome: 'desert', terrain: 'ochre desert, wadis, relay masts, abandoned mining roads', roads: ['R12', 'DESERT'] },
  halvard: { id: 'halvard', name: 'Fort Halvard Perimeter', anchor: [5, 6], biome: 'military', terrain: 'fenced barracks, ranges, motor pools, gate complex', roads: ['A1', 'MILITARY'] },
  rookhaven: { id: 'rookhaven', name: 'Rookhaven Airfield', anchor: [13, 14], biome: 'airfield', terrain: 'runway, hangars, fuel depot, apron and service roads', roads: ['R12', 'APRON'] },
  border: { id: 'border', name: 'Eastern Border Corridor', anchor: [22, 8], biome: 'border', terrain: 'checkpoints, border fences, approach roads, armor lanes', roads: ['A2', 'R12', 'BORDER'] },
  tunnels: { id: 'tunnels', name: 'Subterranean Vaeloria', anchor: [9, 6], biome: 'underground', terrain: 'metro tunnels, buried vaults, bunker grids, service levels', roads: ['METRO', 'TUNNEL', 'FREIGHT'] },
});

const has = (text, re) => re.test(String(text || '').toUpperCase());

export function classifyRegion(def) {
  const c = def.categoryLabel || '';
  const t = def.title || '';
  const l = def.loc || '';
  const top = def.topology || '';
  const all = `${c} ${t} ${l} ${top}`;
  if (has(all, /UNDERGROUND|SUBLEVEL|VAULT|TUNNEL|CASemate|AEGIS|ABYSS|METRO|SUBTERRANEAN/)) return 'tunnels';
  if (has(all, /HARBOR|\bPORT\b|SHIPPING|COASTAL|DOCK|BREAKWATER|AMPHIBIOUS|SEAWALL|HEADLAND/)) {
    return has(all, /SOVEREIGN|ZULU|FLEET/) ? 'vesper' : 'morrow';
  }
  if (has(all, /MOUNTAIN|GLACIER|SNOW|SUMMIT|RIDGE|CREST|RADOME|HYDRO|DAM|GORGE|SPILLWAY|FROST|WHITEOUT/)) return 'highpass';
  if (has(all, /DESERT|WADI|DUNE|ARID|SABLE|RED MIRAGE|SALT FLAT|DUSTBOWL/)) return 'sable';
  if (has(all, /FOREST|WOODLAND|TIMBER|PINEWATCH|DARKWATER|CANOPY|SHADOW/)) return 'forest';
  if (has(all, /AIRPORT|AIRFIELD|RUNWAY|APRON|TARMAC|SKYLINE|ROTOR|AVIONICS|HANGAR/)) return 'rookhaven';
  if (has(all, /BORDER|CHECKPOINT|CROSSING|TOLLGATE|GATEWAY|IRON GATEWAY|REDGATE/)) return 'border';
  if (has(all, /RURAL|VILLAGE|FARM|ORCHARD|MILL|VALLEY SETTLEMENT|STONEBRIDGE|HAMLET|LOWFIELD/)) return 'river';
  if (has(all, /RESEARCH|LABORATORY|BIOCONTAINMENT|R&D|OMEGA|CRYO|ISOTOPE/)) return 'kessren';
  if (has(all, /INDUSTRIAL|ABANDONED FACTORY|OIL|REFINERY|POWER STATION|UTILITY|SMELTER|FOUNDRY|PLANT|TURBINE|CHEMICAL|ARSENAL|GRID/)) return 'kessren';
  if (has(all, /MODERN MILITARY BASE|MILITARY INSTALLATION|FORTIFIED ENEMY COMPOUND|GARRISON|COMMAND FORTRESS|FOB|BASTION KRONOS|HIGHTOWER/)) return 'halvard';
  if (has(all, /DENSE URBAN|TRANSPORTATION HUB|RAIL|CITY BLOCK|DOWNTOWN|METRO|CIVIC|MARKET|ROW HOUSES/)) return 'ardavel';
  return 'lowfield';
}

export function interactionPackageFor(def) {
  const c = def.categoryLabel || '';
  if (has(c, /AIRPORT|AIRFIELD|RUNWAY/)) return 'hangar doors, fuel pumps, runway lights, gate controls, flight-record terminals';
  if (has(c, /TRANSPORTATION HUB|RAIL YARD/)) return 'level crossings, signal controls, yard gates, warehouse doors, routing terminals';
  if (has(def.topology || '', /underground_bunker_grid/)) return 'portal doors, power-dependent lighting, terminals, gates, ventilation controls';
  if (has(c, /HARBOR|\bPORT\b|COASTAL/)) return 'quay gates, cranes, flood controls, dock lighting, restricted-area terminals';
  if (has(c, /INDUSTRIAL|ABANDONED FACTORY|OIL|REFINERY|POWER|UTILITY/)) return 'generator, substation, valves, control room, machinery switches, power consequences';
  if (has(c, /MILITARY|COMPOUND|BASE|GARRISON|CHECKPOINT|BORDER/)) return 'gates, checkpoint barriers, guard post, command terminal, armory access, alert consequences';
  if (has(c, /RESEARCH|LABORATORY/)) return 'access-card doors, lab terminals, containment controls, power-dependent security';
  if (has(c, /RURAL|VILLAGE|FARM/)) return 'house doors, farm outbuildings, pump switch, barn interior, village notice board';
  return 'enterable doors, interior rooms, lighting switches, terminals, storage areas';
}

/**
 * Disjoint cell territories. Each region owns a rectangular block large enough
 * for all of its sites; no two site-bearing blocks overlap. Exact cell centres
 * are used later so every environment has a distinct world position.
 */
const REGION_BLOCKS = Object.freeze({
  highpass: [4, 8, 0, 3],      // 5x4 = 20 (20 runtime sites)
  forest: [1, 3, 3, 4],        // 3x2 = 6  (4 sites)
  halvard: [5, 7, 4, 6],       // 3x3 = 9  (8 sites)
  tunnels: [9, 12, 5, 7],      // 4x3 = 12 (11 sites)
  ardavel: [6, 8, 7, 9],       // 3x3 = 9  (8 sites)
  kessren: [13, 17, 6, 9],     // 5x4 = 20 (17 sites)
  river: [9, 11, 10, 12],      // 3x3 = 9  (5 sites)
  morrow: [0, 2, 9, 11],       // 3x3 = 9
  vesper: [2, 3, 13, 14],      // 2x2 = 4  (2 sites)
  rookhaven: [12, 15, 14, 15], // 4x2 = 8  (7 sites)
  sable: [19, 21, 11, 13],     // 3x3 = 9  (7 sites)
  border: [22, 23, 7, 8],      // 2x2 = 4  (2 sites)
});

function regionCellList(regionId) {
  const b = REGION_BLOCKS[regionId];
  if (!b) throw new Error(`no cell territory for region ${regionId}`);
  const [x0, x1, z0, z1] = b;
  const cells = [];
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) cells.push({ cx, cz });
  }
  return cells;
}

export function buildSiteRegistry() {
  const regionCells = new Map();
  const regionCursor = new Map();
  const sites = MISSION_ORDER.map((id, index) => {
    const def = MISSION_DEFS[id];
    const regionId = classifyRegion(def);
    const region = REGIONS[regionId];
    if (!regionCells.has(regionId)) regionCells.set(regionId, regionCellList(regionId));
    const cells = regionCells.get(regionId);
    const cursor = regionCursor.get(regionId) || 0;
    if (cursor >= cells.length) throw new Error(`region ${regionId} has too many sites for its cell territory`);
    const anchor = cells[cursor];
    regionCursor.set(regionId, cursor + 1);
    const world = {
      x: (anchor.cx + 0.5) * CELL_SIZE,
      z: (anchor.cz + 0.5) * CELL_SIZE,
    };
    return Object.freeze({
      id,
      code: def.code || `OP ${String(index + 1).padStart(3, '0')}`,
      title: def.title,
      legacyMap: def.map,
      location: def.loc,
      category: def.categoryLabel,
      topology: def.topology,
      type: def.type,
      act: def.act,
      briefing: def.brief || '',
      regionId,
      regionName: region.name,
      biome: region.biome,
      terrain: region.terrain,
      roadLinks: region.roads,
      interactionPackage: interactionPackageFor(def),
      cellKey: `${anchor.cx},${anchor.cz}`,
      cell: anchor,
      world,
      persistenceKey: `v20.site.${id}`,
      seed: (index + 1) * 7919,
    });
  });
  return Object.freeze({
    version: WORLD_VERSION,
    cellSize: CELL_SIZE,
    dimensions: { width: MAP_WIDTH_CELLS, height: MAP_HEIGHT_CELLS },
    regions: REGIONS,
    sites,
    byId: new Map(sites.map(s => [s.id, s])),
    byCell: (() => {
      const map = new Map();
      for (const site of sites) {
        if (!map.has(site.cellKey)) map.set(site.cellKey, []);
        map.get(site.cellKey).push(site);
      }
      return map;
    })(),
  });
}

export { REGION_BLOCKS, regionCellList };
export default buildSiteRegistry;
