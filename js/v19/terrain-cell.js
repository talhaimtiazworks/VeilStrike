/**
 * terrain-cell.js — deterministic cell-owned terrain for the v19 foundation.
 *
 * The milestone uses a flat, continuous ground plane (height 0) so rendered
 * terrain and AABB collision match exactly. A height sampler hook is provided
 * for future elevation chunks; all edge sampling currently resolves to the
 * same value from either neighbouring cell, so there are no seams.
 */

import * as THREE from 'three';
import { Material } from '../physics.js';
import { parseCellKey } from './world-coordinates.js';

export const TERRAIN_SEGMENTS = 32;
export const TERRAIN_MATERIALS = Object.freeze({
  urban: 0x595b58,
  transition: 0x5d6049,
  rural: 0x4d5b3c,
});

export function terrainHeight(x, z, config = {}) {
  if (typeof config.heightAt === 'function') return config.heightAt(x, z);
  return 0;
}

export function cellBiome(cx, cz, config = {}) {
  if (typeof config.biomeAt === 'function') return config.biomeAt(cx, cz);
  if (cx <= 0) return 'urban';
  if (cx === 1) return 'transition';
  return 'rural';
}

export function terrainKey(cellKey) {
  return `terrain:${cellKey}`;
}

function boxMesh(size, color) {
  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.02 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Build a fully isolated terrain cell. Nothing is added to a scene here: the
 * caller owns atomic registration after the resource resolves successfully.
 */
export function buildTerrainCell(cellKey, config = {}) {
  const parsed = parseCellKey(cellKey);
  if (!parsed) throw new Error(`invalid cell key: ${cellKey}`);
  const size = config.cellSize || 128;
  const segments = config.segments || TERRAIN_SEGMENTS;
  const { cx, cz } = parsed;
  const minX = cx * size;
  const maxX = minX + size;
  const minZ = cz * size;
  const maxZ = minZ + size;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const biome = cellBiome(cx, cz, config);
  const group = new THREE.Group();
  group.name = `v19-cell:${cellKey}:${biome}`;
  const colliders = [];
  const ownedMaterials = [];
  const entities = [];

  // --- continuous ground mesh ------------------------------------------------
  const groundGeo = new THREE.PlaneGeometry(size, size, segments, segments);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const localX = pos.getX(i);
    const localZ = pos.getZ(i);
    pos.setY(i, terrainHeight(centerX + localX, centerZ + localZ, config));
  }
  pos.needsUpdate = true;
  groundGeo.computeVertexNormals();
  const groundMat = new THREE.MeshStandardMaterial({
    color: TERRAIN_MATERIALS[biome] || TERRAIN_MATERIALS.rural,
    roughness: 0.98,
    metalness: 0,
  });
  ownedMaterials.push(groundMat);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(centerX, 0, centerZ);
  ground.receiveShadow = true;
  ground.name = `v19-ground:${cellKey}`;
  group.add(ground);

  // Terrain collision: one AABB whose top is exactly the rendered height (0).
  // Adjacent cells share an edge but do not overlap, so movement queries see
  // continuous floor support without duplicate colliders.
  colliders.push({
    min: { x: minX, y: -1.2, z: minZ },
    max: { x: maxX, y: 0, z: maxZ },
    material: Material.CONCRETE,
    opts: { tag: 'v19-terrain', cellKey, dedupe: false },
  });

  // --- deterministic local props -------------------------------------------
  const seed = Math.abs(cx * 73856093 ^ cz * 19349663) >>> 0;
  const propCount = biome === 'urban' ? 3 : biome === 'transition' ? 2 : 2;
  for (let i = 0; i < propCount; i++) {
    const px = minX + 22 + ((seed >> (i * 3)) % 80);
    const pz = minZ + 18 + ((seed >> (i * 5 + 2)) % 90);
    const w = biome === 'urban' ? 7 + (i % 2) * 3 : 2.2;
    const h = biome === 'urban' ? 4.5 + (i % 3) : 1.1;
    const d = biome === 'urban' ? 7 : 2.2;
    const mesh = boxMesh({ x: w, y: h, z: d }, biome === 'urban' ? 0x6a6c67 : 0x7a6a48);
    mesh.position.set(px, h * 0.5, pz);
    group.add(mesh);
    colliders.push({
      min: { x: px - w * 0.5, y: 0, z: pz - d * 0.5 },
      max: { x: px + w * 0.5, y: h, z: pz + d * 0.5 },
      material: Material.CONCRETE,
      opts: { tag: 'v19-prop', cellKey, dedupe: false },
    });
  }

  // --- persistent test entity ----------------------------------------------
  const entityId = `beacon:${cellKey}`;
  const beacon = boxMesh({ x: 0.9, y: 1.6, z: 0.9 }, 0x2f6f52);
  beacon.position.set(centerX, 0.8, centerZ + 10);
  beacon.name = `v19-entity:${entityId}`;
  group.add(beacon);
  entities.push({
    id: entityId,
    cellKey,
    pos: { x: beacon.position.x, y: beacon.position.y, z: beacon.position.z },
    object: beacon,
    applyState(state) {
      const active = !!(state && state.active);
      beacon.material.color.setHex(active ? 0xe0b341 : 0x2f6f52);
      beacon.userData.active = active;
    },
  });

  const navFragment = {
    cellKey,
    bounds: { minX, maxX, minZ, maxZ },
    biome,
    walkable(x, z) {
      return x >= minX + 0.5 && x <= maxX - 0.5 && z >= minZ + 0.5 && z <= maxZ - 0.5;
    },
  };

  return {
    key: cellKey,
    type: 'terrain',
    biome,
    group,
    colliders,
    navFragment,
    entities,
    bounds: { minX, maxX, minZ, maxZ },
    logicalCenter: { x: centerX, y: 0, z: centerZ },
    applyEntityState(entityIdToState) {
      for (const e of entities) {
        if (e.applyState) e.applyState(entityIdToState && entityIdToState[e.id]);
      }
    },
    dispose() {
      if (group.parent) group.parent.remove(group);
      group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      for (const m of ownedMaterials) m.dispose();
      group.clear();
    },
  };
}

export default buildTerrainCell;
