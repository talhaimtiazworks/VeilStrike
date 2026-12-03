/**
 * infrastructure.js — world infrastructure with real, persistent consequences.
 * Substations, traffic lights, gates, pumps and broadcast relays alter lighting,
 * traffic behaviour, access, flooding and hostile alert state respectively.
 */

import * as THREE from 'three';
import { InteractionRegistry } from './interaction.js';

function makeBox(group, x, y, z, w, h, d, color) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.12 }),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  group.add(m);
  return m;
}

export function makeInfrastructure(site, heightField, context = {}) {
  const group = new THREE.Group();
  group.name = `v20-infra:${site.id}`;
  const base = heightField.heightAt(site.world.x, site.world.z);
  const id = site.id;
  const category = site.category || '';
  const kind = /POWER|SUBSTATION|UTILITY|REFINERY|PLANT/.test(category) ? 'substation'
    : /TRANSPORTATION|RAIL|HUB/.test(category) ? 'signals'
      : /BORDER|CHECKPOINT|MILITARY|BASE|GARRISON|COMPOUND/.test(category) ? 'gate'
        : /WATER|FLOOD|PUMP|DAM|CANAL/.test(category) ? 'pump' : 'relay';
  const color = kind === 'substation' ? 0x5e6469 : kind === 'gate' ? 0x6a6658 : 0x6c7072;
  const body = makeBox(group, 0, 1.6, 0, 3.4, 3.2, 2.4, color);
  const lamp = new THREE.PointLight(kind === 'gate' ? 0xff553d : 0xffd28a, 0, 16);
  lamp.position.set(0, 3.8, 0);
  group.add(lamp);
  const terminal = makeBox(group, 1.8, 1.1, 1.3, 0.9, 1.3, 0.5, 0x8c9da6);
  terminal.name = `v20-terminal:${id}`;
  const items = [];

  if (kind === 'substation') {
    items.push({
      id: `power.${id}`, label: 'MAIN BREAKER', prompt: 'TOGGLE MAIN BREAKER',
      consequence: 'site power, lighting and powered security gates',
      pos: new THREE.Vector3(1.8 * 0.8, 1.1, 1.3 * 0.8),
      action: (game, state) => {
        const on = !state.on;
        if (game && game.v20) game.v20.setSitePower(id, on);
        return { on, power: on };
      },
    });
  } else if (kind === 'signals') {
    items.push({
      id: `signals.${id}`, label: 'TRAFFIC CONTROL', prompt: 'OVERRIDE TRAFFIC SIGNALS',
      consequence: 'local vehicle stopping behaviour and civilian traffic flow',
      pos: new THREE.Vector3(1.8 * 0.8, 1.1, 1.3 * 0.8),
      action: (_game, state) => ({ red: !state.red }),
    });
  } else if (kind === 'gate') {
    items.push({
      id: `gate.${id}`, label: 'ACCESS GATE', prompt: 'RELEASE ACCESS BARRIER',
      consequence: 'physical barrier and hostile alert state',
      pos: new THREE.Vector3(1.8 * 0.8, 1.1, 1.3 * 0.8),
      action: (game, state) => {
        const raised = !state.raised;
        if (game && game.v20) game.v20.setGateRaised(id, raised);
        return { raised, alarm: raised ? 'raised' : 'quiet' };
      },
    });
  } else if (kind === 'pump') {
    items.push({
      id: `pump.${id}`, label: 'FLOOD PUMP', prompt: 'START FLOOD PUMP',
      consequence: 'water level in the accessible pump house',
      pos: new THREE.Vector3(1.8 * 0.8, 1.1, 1.3 * 0.8),
      action: (_game, state) => ({ running: !state.running }),
    });
  } else {
    items.push({
      id: `relay.${id}`, label: 'COMMS RELAY', prompt: 'TUNE COMMS RELAY',
      consequence: 'local map reveal and hostile reinforcement timing',
      pos: new THREE.Vector3(1.8 * 0.8, 1.1, 1.3 * 0.8),
      action: (_game, state) => ({ scanned: !state.scanned }),
    });
  }

  return {
    id: `v20.infra.${id}`,
    siteId: id,
    kind,
    group,
    body,
    lamp,
    terminal,
    items,
    worldPos: { x: site.world.x, y: base, z: site.world.z },
    position(renderOffset) {
      group.position.set(site.world.x + renderOffset.x, base + renderOffset.y, site.world.z + renderOffset.z);
    },
    applyState(state) {
      const power = state && state.power !== undefined ? state.power : true;
      const gate = state && state.gateRaised;
      lamp.intensity = kind === 'gate' ? (gate ? 1.2 : power ? 0.5 : 0) : (power ? 1.1 : 0);
      body.material.color.setHex(power ? (kind === 'gate' ? 0x6a6658 : 0x5e6469) : 0x3d4042);
    },
    registerInteractions(registry, cellKey, renderOffset = { x: 0, y: 0, z: 0 }) {
      for (const item of items) {
        const logical = item.pos.clone().add(group.position);
        const pos = logical.clone().add(new THREE.Vector3(renderOffset.x, renderOffset.y, renderOffset.z));
        registry.register({
          id: `v20.${item.id}`,
          pos,
          logicalPos: logical,
          radius: 2.2,
          prompt: item.prompt,
          consequence: item.consequence,
          cellKey,
          persistenceKey: `v20.infra.${item.id}`,
          getPrompt: (state) => {
            const flag = state.on !== undefined ? state.on : state.raised !== undefined ? state.raised : state.running !== undefined ? state.running : state.scanned !== undefined ? state.scanned : state.red;
            return `${item.prompt} [${flag ? 'ACTIVE' : 'STANDBY'}]`;
          },
          action: (game, state) => item.action(game, state),
        });
      }
    },
    dispose() {
      if (group.parent) group.parent.remove(group);
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      group.clear();
    },
  };
}

export default makeInfrastructure;
