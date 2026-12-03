/**
 * heightfield.js — deterministic Vaeloria elevation, terrain meshes and
 * matching AABB ground collision. Heights are sampled in logical world space
 * and shared across cell edges, so adjacent chunks cannot crack.
 */

import * as THREE from 'three';
import { Material } from '../physics.js';
import { parseCellKey } from '../v19/world-coordinates.js';
import { groundMaterial, addMacroVariation } from './surface-materials.js';
import { biomeLook } from './biome-look.js';

const REGION_HEIGHT = {
  urban: 2,
  coastal: 0.5,
  industrial: 4,
  farmland: 2.5,
  river: 0.8,
  mountain: 46,
  forest: 12,
  desert: 5,
  military: 8,
  airfield: 4,
  border: 10,
  underground: 20,
};

const BIOME_COLOR = {
  urban: 0x62666a,
  coastal: 0x777364,
  industrial: 0x5f5b50,
  farmland: 0x6c7a46,
  river: 0x5d7146,
  mountain: 0x8b9096,
  forest: 0x465d3d,
  desert: 0xa48b60,
  military: 0x5c6250,
  airfield: 0x666a63,
  border: 0x877d62,
  underground: 0x4a4c4b,
};

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ 0x5eed1234;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smooth(t) { return t * t * (3 - 2 * t); }

function valueNoise(x, z, scale, seed) {
  const fx = x / scale, fz = z / scale;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = smooth(fx - ix), tz = smooth(fz - iz);
  const a = hash2(ix + seed, iz + seed * 3);
  const b = hash2(ix + 1 + seed, iz + seed * 3);
  const c = hash2(ix + seed, iz + 1 + seed * 3);
  const d = hash2(ix + 1 + seed, iz + 1 + seed * 3);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(a, b, tx),
    THREE.MathUtils.lerp(c, d, tx),
    tz,
  ) * 2 - 1;
}

export function createHeightField(registry, options = {}) {
  const regions = Object.values(registry.regions);
  const flatteners = options.flatteners || [];
  const noiseSeed = options.noiseSeed || 17;
  const scale = options.noiseScale || 210;

  function regionalBase(x, z) {
    // Continuous inverse-square blending over every region. A nearest-two
    // blend changes its operands at an exact tie and cracks adjacent cells;
    // the normalised weighted sum is C-continuous everywhere instead.
    let sum = 0, weighted = 0, dominant = -1, dominantBiome = regions[0]?.biome || 'urban';
    for (const r of regions) {
      const dx = x - r.anchor[0] * registry.cellSize;
      const dz = z - r.anchor[1] * registry.cellSize;
      const d2 = dx * dx + dz * dz;
      const w = 1 / (d2 + 900);
      sum += w;
      weighted += (REGION_HEIGHT[r.biome] || 2) * w;
      if (w > dominant) { dominant = w; dominantBiome = r.biome; }
    }
    return { base: sum > 0 ? weighted / sum : 2, biome: dominantBiome };
  }

  function rawHeight(x, z) {
    const { base } = regionalBase(x, z);
    const broad = valueNoise(x, z, scale, noiseSeed) * 9;
    const detail = valueNoise(x, z, scale / 4, noiseSeed + 11) * 1.8;
    return Math.max(-1.5, base + broad + detail);
  }

  function heightAt(x, z) {
    let h = rawHeight(x, z);
    for (const f of flatteners) {
      const d = Math.hypot(x - f.x, z - f.z);
      if (d >= f.radius) continue;
      const t = smooth(1 - d / f.radius);
      h = THREE.MathUtils.lerp(h, f.height, t);
    }
    return +h.toFixed(3);
  }

  function biomeAt(x, z) {
    return regionalBase(x, z).biome;
  }

  return { heightAt, rawHeight, biomeAt, flatteners, cellSize: registry.cellSize };
}

export function buildTerrainCell(cellKey, heightField, options = {}) {
  const parsed = parseCellKey(cellKey);
  if (!parsed) throw new Error(`invalid cell key ${cellKey}`);
  const size = options.cellSize || 128;
  const segments = options.segments || 32;
  const patchSegments = options.patchSegments || 12;
  const { cx, cz } = parsed;
  const minX = cx * size, maxX = minX + size;
  const minZ = cz * size, maxZ = minZ + size;
  const centerX = (minX + maxX) / 2, centerZ = (minZ + maxZ) / 2;

  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightField.heightAt(centerX + pos.getX(i), centerZ + pos.getZ(i)));
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  const biome = heightField.biomeAt(centerX, centerZ);
  const biomeColor = BIOME_COLOR[biome] || 0x62666a;
  // Phase 2: optional textured ground (see surface-materials.js). The material
  // is cached and shared between cells, so it must not be disposed per cell.
  const polished = options.polish === true;
  let material;
  if (polished) {
    const look = biomeLook(biome).ground;
    if (look.contrast > 0) {
      addMacroVariation(geometry, (cx * 73856093 ^ cz * 19349663) >>> 0 || 1, look.contrast);
    }
    material = groundMaterial(biome, biomeColor, look);
  } else {
    material = new THREE.MeshStandardMaterial({
      color: biomeColor,
      roughness: 0.96,
      metalness: 0,
    });
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(centerX, 0, centerZ);
  mesh.receiveShadow = true;
  mesh.name = `v20-terrain:${cellKey}`;
  const group = new THREE.Group();
  group.name = `v20-cell:${cellKey}`;
  group.add(mesh);

  const colliders = [];
  const patch = size / patchSegments;
  for (let iz = 0; iz < patchSegments; iz++) {
    for (let ix = 0; ix < patchSegments; ix++) {
      const x0 = minX + ix * patch, x1 = x0 + patch;
      const z0 = minZ + iz * patch, z1 = z0 + patch;
      const h00 = heightField.heightAt(x0, z0);
      const h10 = heightField.heightAt(x1, z0);
      const h01 = heightField.heightAt(x0, z1);
      const h11 = heightField.heightAt(x1, z1);
      const top = Math.max(h00, h10, h01, h11);
      colliders.push({
        min: { x: x0, y: Math.min(h00, h10, h01, h11) - 1.5, z: z0 },
        max: { x: x1, y: top, z: z1 },
        material: Material.CONCRETE,
        opts: { tag: 'v20-terrain', cellKey, dedupe: false },
      });
    }
  }

  return {
    key: cellKey,
    biome,
    group,
    mesh,
    colliders,
    bounds: { minX, maxX, minZ, maxZ },
    heightAt: (x, z) => heightField.heightAt(x, z),
    sampleMeshHeight(x, z) {
      const lx = Math.max(0, Math.min(size, x - minX));
      const lz = Math.max(0, Math.min(size, z - minZ));
      const ix = Math.min(segments - 1, Math.floor(lx / size * segments));
      const iz = Math.min(segments - 1, Math.floor(lz / size * segments));
      return pos.getY(iz * (segments + 1) + ix);
    },
    dispose() {
      if (group.parent) group.parent.remove(group);
      geometry.dispose();
      if (!polished) material.dispose();
      group.clear();
    },
  };
}

export { BIOME_COLOR, REGION_HEIGHT };
