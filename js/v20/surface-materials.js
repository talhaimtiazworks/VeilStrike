/**
 * surface-materials.js — Phase 2 ground surface treatment for the v20 world.
 *
 * The v20 terrain was a single flat colour per biome (`roughness 0.96`, no maps),
 * which read as untextured grey card at close range. This module supplies:
 *   - one procedurally generated, deterministic grit/normal-frequency detail
 *     texture shared by every biome (1 texture, 0 extra draw calls), and
 *   - a per-vertex macro variation pass so a 128 m cell is not a uniform sheet.
 *
 * No external assets, no network, no new dependencies: the noise is generated
 * from the same integer hash family the heightfield already uses, so the same
 * seed always produces the same surface (saves and screenshots stay reproducible).
 */

import * as THREE from 'three';

const TEX_SIZE = 256;

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ 0x5eed1234;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smooth(t) { return t * t * (3 - 2 * t); }

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
}

let _detailTex = null;

/**
 * Shared ground detail texture: layered value noise (coarse blotches + fine
 * grit) in a narrow luminance band so it multiplies the biome colour instead of
 * replacing it. Grayscale, so one texture serves every biome.
 */
export function groundDetailTexture() {
  if (_detailTex) return _detailTex;
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE, v = y / TEX_SIZE;
      // Octaves: broad patches, mid mottling, fine grain.
      const broad = valueNoise(u * 4, v * 4);
      const mid = valueNoise(u * 12 + 31.7, v * 12 + 7.3);
      const fine = valueNoise(u * 48 + 5.1, v * 48 + 19.9);
      const grain = hash2(x * 7 + 13, y * 11 + 3);
      let n = broad * 0.42 + mid * 0.30 + fine * 0.20 + grain * 0.08;
      // Compress into 0.84..1.0 luminance: detail without darkening the biome.
      const lum = 0.84 + n * 0.16;
      const c = Math.max(0, Math.min(255, Math.round(lum * 255)));
      const i = (y * TEX_SIZE + x) * 4;
      data[i] = c; data[i + 1] = c; data[i + 2] = c; data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, TEX_SIZE, TEX_SIZE, THREE.RGBAFormat);
  tex.name = 'v20-ground-detail';
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);              // 128 m cell / 16 = 8 m per tile
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _detailTex = tex;
  return tex;
}

const _matCache = new Map();
const _texCache = new Map();

/**
 * Detail texture variant with its own tiling. Clones share the source image but
 * carry independent `repeat`, so each biome can have its own feature scale.
 */
function groundTextureVariant(repeat) {
  const key = repeat | 0;
  const hit = _texCache.get(key);
  if (hit) return hit;
  const tex = groundDetailTexture().clone();
  tex.needsUpdate = true;
  tex.repeat.set(key, key);
  _texCache.set(key, tex);
  return tex;
}

/**
 * Cached ground material per biome (shared across resident cells).
 * @param {string} biome  biome id, used as the cache key
 * @param {number} baseColor biome base colour
 * @param {{repeat?:number, roughness?:number, tint?:number}} [profile]
 */
export function groundMaterial(biome, baseColor, profile = {}) {
  const key = `${biome}:${baseColor >>> 0}`;
  const cached = _matCache.get(key);
  if (cached) return cached;
  const repeat = profile.repeat || 16;
  const color = new THREE.Color(baseColor);
  if (profile.tint && profile.tint !== 1) color.multiplyScalar(profile.tint);
  const mat = new THREE.MeshStandardMaterial({
    color,
    map: groundTextureVariant(repeat),
    roughness: profile.roughness === undefined ? 0.94 : profile.roughness,
    metalness: 0.0,
    vertexColors: true,
  });
  mat.name = `v20-ground:${biome}`;
  _matCache.set(key, mat);
  return mat;
}

/**
 * Adds a gentle low-frequency luminance `color` attribute so neighbouring
 * quads differ by a few percent: kills the "single flat sheet" read at range
 * while staying invisible as banding up close. Idempotent.
 */
export function addMacroVariation(geometry, seed = 1, amount = 0.11) {
  const pos = geometry.attributes.position;
  if (!pos) return false;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const s = seed * 0.37;
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = valueNoise((x + s) * 0.035, (z - s) * 0.035);
    const n2 = valueNoise((x - s) * 0.011 + 41.3, (z + s) * 0.011 + 17.9);
    const t = 0.5 * n + 0.5 * n2;                     // 0..1
    const lum = 1 - amount * 0.5 + t * amount;        // 1 ± amount/2
    colors[i * 3] = lum;
    colors[i * 3 + 1] = lum;
    colors[i * 3 + 2] = lum;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return true;
}

/** Releases module-level caches (test/teardown helper). */
export function disposeSurfaceCaches() {
  for (const t of _texCache.values()) t.dispose();
  _texCache.clear();
  if (_detailTex) { _detailTex.dispose(); _detailTex = null; }
  for (const m of _matCache.values()) m.dispose();
  _matCache.clear();
}
