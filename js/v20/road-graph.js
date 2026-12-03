/**
 * road-graph.js — cell-owned Vaeloria roads and traffic lanes.
 *
 * Road metadata exists for the whole country; geometry, collision and lane
 * actors are built only for resident cells. Every segment has explicit endpoint
 * IDs so disconnected fragments are detectable in tests.
 */

import * as THREE from 'three';
import { Material } from '../physics.js';
import { cellKey as makeCellKey } from '../v19/world-coordinates.js';

const R = (id, points, width, speed) => ({ id, points, width, speed });

export function buildRoadDefinitions(registry) {
  const a = (id) => {
    const r = registry.regions[id];
    return {
      x: (r.anchor[0] + 0.5) * registry.cellSize + 32,
      z: (r.anchor[1] + 0.5) * registry.cellSize + 32,
    };
  };
  const spurs = registry.sites.map(site => {
    const hub = a(site.regionId);
    const dx = hub.x - site.world.x, dz = hub.z - site.world.z;
    const len = Math.hypot(dx, dz) || 1;
    // Start the access road outside the building footprint so the road graph
    // never intersects site geometry.
    const access = {
      x: site.world.x + (dx / len) * 15,
      z: site.world.z + (dz / len) * 15,
    };
    return R(`SPUR-${site.id}`, [access, hub], 6, 12);
  });
  return [
    R('A1', [a('morrow'), a('halvard'), a('ardavel')], 12, 24),
    R('A2', [a('ardavel'), a('kessren'), a('border')], 11, 22),
    R('R7', [a('highpass'), a('forest'), a('halvard')], 8, 14),
    R('R12', [a('kessren'), a('lowfield'), a('sable'), a('border')], 10, 20),
    R('COASTAL', [a('morrow'), a('vesper')], 9, 16),
    R('RAIL', [a('kessren'), a('tunnels'), a('ardavel')], 7, 18),
    R('RIVER', [a('river'), a('lowfield')], 8, 15),
    R('APRON', [a('rookhaven'), a('lowfield')], 10, 18),
    ...spurs,
  ];
}

export function sampleRoads(definitions, heightField, registry, step = 16) {
  const nodes = [];
  const segments = [];
  const byCoord = new Map();
  let nodeSeq = 0;

  // Coincident endpoints become one graph node so site access spurs are truly
  // connected to the arterial network, not merely drawn over the same point.
  const nodeAt = (x, z) => {
    const key = `${x.toFixed(4)},${z.toFixed(4)}`;
    if (byCoord.has(key)) return byCoord.get(key);
    const node = {
      id: `road:${nodeSeq++}`,
      x, z,
      y: heightField.heightAt(x, z),
      links: [],
      roads: [],
    };
    byCoord.set(key, node);
    nodes.push(node);
    return node;
  };
  const link = (a, b) => {
    if (a.id === b.id) return;
    if (!a.links.includes(b.id)) a.links.push(b.id);
    if (!b.links.includes(a.id)) b.links.push(a.id);
  };

  for (const road of definitions) {
    const roadNodes = [];
    for (let i = 0; i < road.points.length - 1; i++) {
      const from = road.points[i], to = road.points[i + 1];
      const dist = Math.hypot(to.x - from.x, to.z - from.z);
      const count = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s < count; s++) {
        const t = s / count;
        const x = THREE.MathUtils.lerp(from.x, to.x, t);
        const z = THREE.MathUtils.lerp(from.z, to.z, t);
        roadNodes.push(nodeAt(x, z));
      }
    }
    const end = road.points[road.points.length - 1];
    roadNodes.push(nodeAt(end.x, end.z));
    for (const n of roadNodes) if (!n.roads.includes(road.id)) n.roads.push(road.id);
    for (let i = 0; i < roadNodes.length - 1; i++) {
      const from = roadNodes[i], to = roadNodes[i + 1];
      link(from, to);
      segments.push({
        id: `${road.id}:${i}`,
        road: road.id,
        from: from.id,
        to: to.id,
        width: road.width,
        speed: road.speed,
        minX: Math.min(from.x, to.x),
        maxX: Math.max(from.x, to.x),
        minZ: Math.min(from.z, to.z),
        maxZ: Math.max(from.z, to.z),
      });
    }
  }
  const byId = new Map(nodes.map(n => [n.id, n]));
  return { nodes, segments, byId, byCoord };
}

export function roadFlatteners(definitions, heightField, registry, step = 24) {
  const out = [];
  for (const road of definitions) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const from = road.points[i], to = road.points[i + 1];
      const dist = Math.hypot(to.x - from.x, to.z - from.z);
      const count = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s <= count; s++) {
        const t = s / count;
        const x = THREE.MathUtils.lerp(from.x, to.x, t);
        const z = THREE.MathUtils.lerp(from.z, to.z, t);
        out.push({ x, z, radius: road.width * 1.6, height: heightField.rawHeight(x, z) + 0.1 });
      }
    }
  }
  return out;
}

export function segmentsForCell(graph, cell, registry) {
  const size = registry.cellSize;
  const b = {
    minX: cell.cx * size, maxX: (cell.cx + 1) * size,
    minZ: cell.cz * size, maxZ: (cell.cz + 1) * size,
  };
  return graph.segments.filter(s => s.maxX >= b.minX && s.minX <= b.maxX && s.maxZ >= b.minZ && s.minZ <= b.maxZ);
}

export function buildRoadCell(cellKey, graph, registry) {
  const parts = cellKey.split(',').map(Number);
  const cell = { cx: parts[0], cz: parts[1] };
  const segments = segmentsForCell(graph, cell, registry);
  const group = new THREE.Group();
  group.name = `v20-roads:${cellKey}`;
  const colliders = [];
  const from = graph.byId;
  for (const seg of segments) {
    const a = from.get(seg.from), b = from.get(seg.to);
    if (!a || !b) continue;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const geometry = new THREE.BoxGeometry(len, 0.22, seg.width);
    const material = new THREE.MeshStandardMaterial({ color: 0x3b3e41, roughness: 0.94 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.06, (a.z + b.z) / 2);
    mesh.rotation.y = -Math.atan2(dz, dx);
    mesh.receiveShadow = true;
    mesh.name = `v20-road:${seg.id}`;
    group.add(mesh);
    const half = seg.width * 0.5;
    const nx = -dz / len * half, nz = dx / len * half;
    const corners = [
      { x: a.x + nx, z: a.z + nz }, { x: a.x - nx, z: a.z - nz },
      { x: b.x + nx, z: b.z + nz }, { x: b.x - nx, z: b.z - nz },
    ];
    const top = Math.max(a.y, b.y) + 0.06;
    const bottom = Math.min(a.y, b.y) - 0.3;
    colliders.push({
      min: { x: Math.min(...corners.map(c => c.x)), y: bottom, z: Math.min(...corners.map(c => c.z)) },
      max: { x: Math.max(...corners.map(c => c.x)), y: top, z: Math.max(...corners.map(c => c.z)) },
      material: Material.CONCRETE,
      opts: { tag: 'v20-road', cellKey, dedupe: false },
    });
  }
  return {
    key: cellKey,
    group,
    colliders,
    segments,
    dispose() {
      if (group.parent) group.parent.remove(group);
      group.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      group.clear();
    },
  };
}

export function validateRoadGraph(graph) {
  const problems = [];
  const ids = new Set(graph.nodes.map(n => n.id));
  for (const seg of graph.segments) {
    if (!ids.has(seg.from) || !ids.has(seg.to)) problems.push(`orphan segment ${seg.id}`);
  }
  const roadIds = new Set(graph.segments.map(s => s.road));
  for (const road of graph.definitions || []) {
    if (!roadIds.has(road.id)) problems.push(`road has no segments: ${road.id}`);
  }
  return problems;
}

export default { buildRoadDefinitions, sampleRoads, roadFlatteners, buildRoadCell, validateRoadGraph };
