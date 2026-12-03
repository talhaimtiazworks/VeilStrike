/**
 * site-dressing.js — Phase 2 site staging for the v20 world (biome-aware).
 *
 * Stages each existing site with the CC0 prop kit the project already ships and
 * documents (`assets/environments/cc0/vs_tactical_props.glb`, Poly Haven CC0 1.0)
 * using the ten props that exist. Which props, and whether a site gets an
 * approach gate at all, comes from the biome profile in `biome-look.js` — a
 * forest clearing is not given a checkpoint gate, and an urban block is not
 * given a motor pool.
 *
 * Instancing is handled by `CC0WorldPropBatcher` (one instanced batch per prop
 * type for the whole world, distance filtered), so the treatment's draw-call
 * cost does not multiply by the number of resident cells.
 *
 * Colliders are returned as plain descriptors for the caller to push into the
 * existing per-cell collider list, so streaming, rebasing and unload semantics
 * stay exactly as they were. Layout is deterministic from `site.seed`.
 */

import { CC0_PROP_SPECS } from '../cc0-assets.js';
import { biomeLook, ANGLED_BARRIER_ROT } from './biome-look.js';

/** Deterministic 0..1 stream seeded from the site (same hash family as terrain). */
function seededStream(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * @param {object} opts
 * @param {object} opts.site          registry site record
 * @param {object} opts.building      result of buildBuilding()
 * @param {function} opts.heightAt    (x, z) → logical ground height
 * @param {function} opts.addCollider (descriptor) → void
 * @returns {{ entries: Array, count: number, ids: string[], biome: string }}
 */
export function buildSiteDressing({ site, building, heightAt, addCollider }) {
  const look = biomeLook(site.biome);
  const vocab = look.props;
  const rand = seededStream(site.seed || 1);
  const entries = [];
  const ids = [];
  const halfW = (building.width || 14) / 2;
  const halfD = (building.depth || 12) / 2;
  const fz = Number.isFinite(building.frontZ) ? building.frontZ : -halfD;

  const place = (id, lx, lz, rotY = 0, scale = 1) => {
    if (!id || !CC0_PROP_SPECS[id]) return false;
    const wx = site.world.x + lx;
    const wz = site.world.z + lz;
    const wy = heightAt(wx, wz);
    entries.push({ id, x: wx, y: wy, z: wz, rotY, scaleMul: scale });
    ids.push(id);
    const spec = CC0_PROP_SPECS[id];
    if (spec.collider && addCollider) {
      const [cw0, ch0, cd0, matType] = spec.collider;
      const cw = cw0 * scale, ch = ch0 * scale, cd = cd0 * scale;
      const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
      const ew = cw * c + cd * s;
      const ed = cw * s + cd * c;
      addCollider({
        min: { x: wx - ew / 2, y: wy, z: wz - ed / 2 },
        max: { x: wx + ew / 2, y: wy + ch, z: wz + ed / 2 },
        material: matType,
        opts: { tag: `v20-dressing:${id}` },
      });
    }
    return true;
  };

  /** Fills ordered slots by cycling the biome's list for that group. */
  const fill = (list, slots) => {
    if (!list || !list.length) return;
    for (let i = 0; i < slots.length; i++) {
      const [id, lx, lz, rotY, scale] = slots[i];
      place(list[i % list.length] || id, lx, lz, rotY, scale);
    }
  };

  // --- Approach control line -------------------------------------------------
  // Centred on the doorway with an ~8 m gap so the entrance corridor never
  // closes (verified: zero colliders inside the corridor AABB).
  const gateZ = fz - 5.2;
  const angledSide = rand() > 0.5 ? -1 : 1;
  fill(vocab.gate, [
    [null, -5.4, gateZ, 0, 1],
    [null, 5.4, gateZ, 0, 1],
    [null, angledSide * 9.2, gateZ - 4.6, ANGLED_BARRIER_ROT, 1],
  ]);

  // --- Working clutter -------------------------------------------------------
  fill(vocab.yard, [
    [null, halfW + 2.1, fz + 2.4, 0.08 + rand() * 0.1, 1],
    [null, halfW + 2.5, fz + 4.3, -0.12, 0.94],
    [null, halfW + 1.7, halfD - 1.8, 0, 1],
    [null, halfW + 2.6, halfD - 2.3, 0.4, 1],
  ]);

  // --- Service side ----------------------------------------------------------
  fill(vocab.service, [
    [null, -halfW - 1.9, fz + 3.1, Math.PI * 0.5, 1],
    [null, -halfW - 5.4, fz - 7.2, Math.PI * 0.5, 1],
  ]);

  // --- Motor pool: a covered vehicle at a minority of sites ------------------
  if (vocab.motor && vocab.motor.length && site.seed % 3 !== 0) {
    place(vocab.motor[0], -11.5 - rand() * 1.5, fz - 9.5, 0.34 + rand() * 0.2, 1);
  }

  return { entries, count: entries.length, ids, biome: look.biome };
}

export default buildSiteDressing;
