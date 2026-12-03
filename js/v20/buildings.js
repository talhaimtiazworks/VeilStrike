/**
 * buildings.js — v20.0.1 accessible building shells.
 *
 * The exterior front wall contains a real doorway. A closed door has a physical
 * collider; opening it removes that collider so the player can walk into the
 * interior. Static shell geometry is batched by material to reduce draw calls.
 */

import * as THREE from 'three';
import { mergeGeometries } from '../../assets/vendor/jsm/utils/BufferGeometryUtils.js';
import { Material } from '../physics.js';
import { biomeLook } from './biome-look.js';

const STYLE = {
  urban: { wall: 0x6e6d68, roof: 0x3d4144, glass: 0x9fb3bd },
  coastal: { wall: 0x848176, roof: 0x485054, glass: 0x9fb7bd },
  industrial: { wall: 0x6a6254, roof: 0x3e403d, glass: 0x8fa4a5 },
  farmland: { wall: 0x8d7c5c, roof: 0x54483a, glass: 0xa8b8bd },
  river: { wall: 0x7b735f, roof: 0x444a42, glass: 0xa6b9bd },
  mountain: { wall: 0x8c8d88, roof: 0x4b4f52, glass: 0xa9bcc5 },
  forest: { wall: 0x6c6a55, roof: 0x3e463d, glass: 0x93a9ac },
  desert: { wall: 0xa58a63, roof: 0x6c5a45, glass: 0xbac4c0 },
  military: { wall: 0x666a5d, roof: 0x3a3e38, glass: 0x849398 },
  airfield: { wall: 0x777a72, roof: 0x454945, glass: 0x9fb0b6 },
  border: { wall: 0x837b64, roof: 0x494539, glass: 0xa3b0b0 },
  underground: { wall: 0x555a5c, roof: 0x303436, glass: 0x82969b },
};

function addBox(batches, color, x, y, z, w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  if (!batches.has(color)) batches.set(color, []);
  batches.get(color).push(g);
}

function flushBatches(batches, target, name, castShadow) {
  const meshes = [];
  for (const [color, geometries] of batches) {
    if (!geometries.length) continue;
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    if (!merged) continue;
    if (geometries.length > 1) for (const g of geometries) g.dispose();
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.02 });
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `${name}:${color.toString(16)}`;
    mesh.castShadow = !!castShadow;
    mesh.receiveShadow = true;
    target.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

export function buildBuilding(site, heightField, options = {}) {
  const style = STYLE[site.biome] || STYLE.urban;
  const seed = site.seed || 1;
  const width = 12 + (seed % 7);
  const depth = 10 + (Math.floor(seed / 7) % 6);
  const height = 5.5 + (seed % 3) * 1.4;
  const thickness = 0.35;
  const doorW = 2.2;
  const doorH = 2.8;
  const frontZ = -depth / 2;
  // Level the building pad against the highest terrain point under the shell
  // and its doorway apron. A centre-only sample buried front entrances whenever
  // the terrain rose toward the front wall; the pad must clear that approach.
  let baseY = -Infinity;
  const padX = width / 2 + 3;
  const padZ = depth / 2 + 4;
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      baseY = Math.max(baseY, heightField.heightAt(site.world.x + (i / 3) * padX, site.world.z + (j / 3) * padZ));
    }
  }
  baseY += 0.25;

  const group = new THREE.Group();
  group.name = `v20-building:${site.id}`;
  const shell = new THREE.Group();
  shell.name = 'shell';
  const detail = new THREE.Group();
  detail.name = 'detail';
  group.add(shell, detail);

  const shellBatches = new Map();
  const detailBatches = new Map();
  const colliders = [];
  const doors = [];
  const lights = [];

  const addCollider = (x, y, z, w, h, d, tag) => {
    colliders.push({
      min: { x: x - w / 2, y: y - h / 2, z: z - d / 2 },
      max: { x: x + w / 2, y: y + h / 2, z: z + d / 2 },
      material: Material.CONCRETE,
      opts: { tag },
    });
  };
  const shellBox = (color, x, y, z, w, h, d, tag) => {
    addBox(shellBatches, color, x, y, z, w, h, d);
    if (tag) addCollider(x, y, z, w, h, d, tag);
  };

  // Floor and roof: functional, solid, and batched by material.
  shellBox(0x5a5750, 0, 0.08, 0, width, 0.16, depth, 'v20-floor');
  shellBox(style.roof, 0, height, 0, width + 0.4, 0.35, depth + 0.4, 'v20-roof');

  // Exterior walls. The front wall has a real door opening centred on x=0.
  shellBox(style.wall, 0, height / 2, depth / 2, width, height, thickness, 'v20-wall');
  shellBox(style.wall, -width / 2, height / 2, 0, thickness, height, depth, 'v20-wall');
  shellBox(style.wall, width / 2, height / 2, 0, thickness, height, depth, 'v20-wall');
  const sideW = (width - doorW) / 2;
  shellBox(style.wall, -doorW / 2 - sideW / 2, height / 2, frontZ, sideW, height, thickness, 'v20-wall');
  shellBox(style.wall, doorW / 2 + sideW / 2, height / 2, frontZ, sideW, height, thickness, 'v20-wall');
  shellBox(style.wall, 0, doorH + (height - doorH) / 2, frontZ, doorW, height - doorH, thickness, 'v20-wall');

  // Interior detail: windows, a table and a storage plinth. No interior wall
  // partitions block movement.
  addBox(detailBatches, style.glass, -width * 0.28, height * 0.62, -depth / 2 + 0.05, 1.7, 1.1, 0.06);
  addBox(detailBatches, style.glass, width * 0.28, height * 0.62, -depth / 2 + 0.05, 1.7, 1.1, 0.06);
  addBox(detailBatches, 0x4b4b45, -width * 0.24, 0.65, depth * 0.22, 2.4, 1.2, 0.9);
  addBox(detailBatches, 0x535046, width * 0.22, 0.55, -depth * 0.16, 1.6, 1.0, 1.6);

  // Phase 2 exterior articulation, driven by the biome profile in
  // biome-look.js so a forest outbuilding and a capital-core block are not the
  // same box with the same windows.
  //
  // Consolidation: every piece here is added to the *shell* batch, which already
  // carries `style.wall` and `style.roof` from the roof slab and exterior walls.
  // That makes the whole treatment cost ZERO extra draw calls per building; only
  // the glass panes go to the detail batch, whose `style.glass` colour the
  // interior windows already created. Shell batches are also the shadow casters,
  // so the trims cast and receive shadows correctly.
  if (options.polish === true) {
    const look = (options.look || biomeLook(site.biome)).facade;
    const trim = style.roof;
    const wallC = style.wall;
    const glassC = style.glass;
    const hw = width / 2;
    const hd = depth / 2;
    // Wall shells are `thickness` deep and centred on the face plane, so their
    // outer surface sits at +thickness/2; every attached piece is offset from
    // that surface (placing it on the face plane buries it inside the wall).
    const wo = thickness / 2;
    const winW = look.winW;
    const winH = look.winH;
    const winY = height * 0.62;

    if (look.plinth) {
      const plinthH = 0.7;
      const plinthY = plinthH / 2;
      const plinthD = 0.26;
      addBox(shellBatches, trim, 0, plinthY, hd + wo + 0.06, width + 0.5, plinthH, plinthD);
      addBox(shellBatches, trim, -hw - wo - 0.06, plinthY, 0, plinthD, plinthH, depth + 0.5);
      addBox(shellBatches, trim, hw + wo + 0.06, plinthY, 0, plinthD, plinthH, depth + 0.5);
      const segW = (width - doorW - 1.2) / 2;
      if (segW > 0.4) {
        addBox(shellBatches, trim, -(doorW / 2 + 0.6 + segW / 2), plinthY, frontZ - wo - 0.06, segW, plinthH, plinthD);
        addBox(shellBatches, trim, (doorW / 2 + 0.6 + segW / 2), plinthY, frontZ - wo - 0.06, segW, plinthH, plinthD);
      }
    }

    if (look.parapet > 0) {
      const parH = look.parapet;
      const parY = height + 0.175 + parH / 2;
      const parT = 0.32;
      addBox(shellBatches, trim, 0, parY, hd + 0.2 - parT / 2, width + 0.4, parH, parT);
      addBox(shellBatches, trim, 0, parY, -hd - 0.2 + parT / 2, width + 0.4, parH, parT);
      addBox(shellBatches, trim, hw + 0.2 - parT / 2, parY, 0, parT, parH, depth + 0.4);
      addBox(shellBatches, trim, -hw - 0.2 + parT / 2, parY, 0, parT, parH, depth + 0.4);
    }

    if (look.pilasters) {
      const pil = 0.85;
      const pilProud = 0.12;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(shellBatches, wallC, sx * (hw + wo + pilProud - pil / 2), height / 2, sz * (hd - pil / 2), pil, height, pil);
        }
      }
    }

    // Window bays on the long elevations (dark frame plate into the shell batch,
    // glass pane proud of it into the detail batch).
    if (look.bays > 0) {
      const offsets = [];
      if (look.bays === 1) offsets.push(0);
      else if (look.bays === 2) { offsets.push(-0.26, 0.26); }
      else { offsets.push(-0.28, 0, 0.28); }
      for (const sx of [-1, 1]) {
        for (const off of offsets) {
          const wz = off * depth;
          if (Math.abs(wz) + winW / 2 + 0.3 > hd) continue;
          addBox(shellBatches, trim, sx * (hw + wo + 0.04), winY, wz, 0.08, winH + 0.34, winW + 0.34);
          addBox(detailBatches, glassC, sx * (hw + wo + 0.09), winY, wz, 0.06, winH, winW);
        }
      }
      // Front elevation: bays either side of the entrance, stepping out from the
      // doorway and dropped when the wall is too narrow to carry them.
      for (const sx of [-1, 1]) {
        for (let i = 1; i <= look.bays; i++) {
          const off = doorW / 2 + 1.9 + (i - 1) * 2.4;
          if (off + winW / 2 + 0.35 > hw) continue;
          addBox(shellBatches, trim, sx * off, winY, frontZ - wo - 0.04, winW + 0.34, winH + 0.34, 0.08);
          addBox(detailBatches, glassC, sx * off, winY, frontZ - wo - 0.09, winW, winH, 0.06);
        }
      }
      // Rear elevation.
      for (const sx of [-1, 1]) {
        if (look.bays === 1 && sx > 0) continue;
        const off = look.bays === 1 ? 0 : sx * width * 0.26;
        if (Math.abs(off) + winW / 2 + 0.3 > hw) continue;
        addBox(shellBatches, trim, off, winY, hd + wo + 0.04, winW + 0.34, winH + 0.34, 0.08);
        addBox(detailBatches, glassC, off, winY, hd + wo + 0.09, winW, winH, 0.06);
      }
    }

    if (look.seams) {
      for (const sx of [-1, 1]) {
        for (const seam of [-0.42, -0.14, 0.14, 0.42]) {
          if (Math.abs(seam * depth) + 0.1 > hd) continue;
          addBox(shellBatches, trim, sx * (hw + wo + 0.02), height * 0.5, seam * depth, 0.06, height * 0.9, 0.14);
        }
      }
    }

    // Door surround: jambs and lintel framing the real opening.
    const jam = 0.28;
    addBox(shellBatches, trim, -(doorW / 2 + jam / 2), doorH / 2, frontZ - wo - 0.05, jam, doorH, 0.16);
    addBox(shellBatches, trim, doorW / 2 + jam / 2, doorH / 2, frontZ - wo - 0.05, jam, doorH, 0.16);
    addBox(shellBatches, trim, 0, doorH + jam / 2, frontZ - wo - 0.05, doorW + jam * 2, jam, 0.16);

    // String course: one horizontal band ties the elevations together.
    const strY = height * 0.86;
    addBox(shellBatches, trim, 0, strY, hd + wo + 0.035, width, 0.16, 0.07);
    addBox(shellBatches, trim, 0, strY, frontZ - wo - 0.035, width, 0.16, 0.07);
    addBox(shellBatches, trim, hw + wo + 0.035, strY, 0, 0.07, 0.16, depth);
    addBox(shellBatches, trim, -hw - wo - 0.035, strY, 0, 0.07, 0.16, depth);
  }

  const shellMeshes = flushBatches(shellBatches, shell, `shell:${site.id}`, true);
  const detailMeshes = flushBatches(detailBatches, detail, `detail:${site.id}`, false);
  shell.userData.batchCount = shellMeshes.length;
  detail.userData.batchCount = detailMeshes.length;

  // Door panel is a separate mesh so its visibility can follow door state.
  const doorPanel = new THREE.Mesh(
    new THREE.BoxGeometry(doorW - 0.08, doorH, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x4a453c, roughness: 0.9 }),
  );
  doorPanel.position.set(0, doorH / 2, frontZ);
  doorPanel.name = `v20-door:${site.id}`;
  doorPanel.castShadow = true;
  shell.add(doorPanel);

  const lamp = new THREE.PointLight(0xffe2b0, 0.7, 12);
  lamp.position.set(0, height - 0.8, 0);
  detail.add(lamp);
  lights.push(lamp);

  const descriptor = {
    min: { x: -doorW / 2, y: 0, z: frontZ - 0.12 },
    max: { x: doorW / 2, y: doorH, z: frontZ + 0.12 },
    material: Material.CONCRETE,
    opts: { tag: 'v20-door', entity: site.id },
  };
  const door = {
    id: `v20.door.${site.id}`,
    siteId: site.id,
    open: false,
    locked: /MILITARY|RESEARCH|LABORATORY|COMPOUND/.test(site.category || ''),
    panel: doorPanel,
    descriptor,
    collider: null,
    width: doorW,
    height: doorH,
    frontZ,
  };
  doors.push(door);

  const nav = {
    id: `v20.nav.${site.id}`,
    bounds: { minX: -width / 2 + 0.5, maxX: width / 2 - 0.5, minZ: frontZ + 0.5, maxZ: depth / 2 - 0.5 },
    doors,
  };

  return {
    id: `v20.building.${site.id}`,
    siteId: site.id,
    group, shell, detail, colliders, doors, lights, nav,
    lod: 2,
    width, depth, height, baseY,
    doorW, doorH, frontZ,
    entryPoint: { x: site.world.x, y: baseY + doorH / 2, z: site.world.z + frontZ - 1.2 },
    worldPos: { x: site.world.x, y: baseY, z: site.world.z },
    setLOD(level) {
      this.lod = level;
      detail.visible = level >= 1;
      for (const l of lights) l.visible = level >= 2;
    },
    position(renderOffset) {
      group.position.set(site.world.x + renderOffset.x, baseY + renderOffset.y, site.world.z + renderOffset.z);
    },
    setDoor(open, physics) {
      for (const d of doors) {
        d.open = !!open;
        d.panel.visible = !d.open;
        if (!physics) continue;
        if (d.open && d.collider) { physics.remove(d.collider); d.collider = null; }
        if (!d.open && !d.collider) {
          const min = new THREE.Vector3(d.descriptor.min.x + group.position.x, d.descriptor.min.y + group.position.y, d.descriptor.min.z + group.position.z);
          const max = new THREE.Vector3(d.descriptor.max.x + group.position.x, d.descriptor.max.y + group.position.y, d.descriptor.max.z + group.position.z);
          d.collider = physics.add(min, max, d.descriptor.material, d.descriptor.opts);
        }
      }
    },
    unregister(physics) {
      for (const d of doors) if (d.collider) { physics.remove(d.collider); d.collider = null; }
    },
    translate(delta) {
      group.position.x += delta.x; group.position.y += delta.y; group.position.z += delta.z;
    },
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

export default buildBuilding;
