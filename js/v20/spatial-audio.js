/**
 * spatial-audio.js — v20 world audio bridge over the existing HRTF system.
 * Listener orientation follows the first-person camera; world events emit
 * positional sources through AudioSystem's panner-backed chain.
 */

import * as THREE from 'three';

export class SpatialAudioSystem {
  constructor(game) {
    this.game = game;
    this.audio = game.audio;
    this.forward = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.listenerPos = new THREE.Vector3();
    this.enabled = false;
  }

  enable() {
    if (!this.audio || !this.audio.ctx) return false;
    this.enabled = true;
    return true;
  }

  update() {
    if (!this.enabled || !this.audio.ctx) return;
    const ctx = this.audio.ctx;
    const cam = this.game.camera;
    cam.getWorldDirection(this.forward);
    this.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    this.listenerPos.copy(cam.position);
    const l = ctx.listener;
    try {
      if (l.positionX) {
        l.positionX.value = this.listenerPos.x;
        l.positionY.value = this.listenerPos.y;
        l.positionZ.value = this.listenerPos.z;
        l.forwardX.value = this.forward.x;
        l.forwardY.value = this.forward.y;
        l.forwardZ.value = this.forward.z;
        l.upX.value = this.up.x;
        l.upY.value = this.up.y;
        l.upZ.value = this.up.z;
      } else if (l.setPosition) {
        l.setPosition(this.listenerPos.x, this.listenerPos.y, this.listenerPos.z);
        l.setOrientation(this.forward.x, this.forward.y, this.forward.z, this.up.x, this.up.y, this.up.z);
      }
    } catch { /* audio listener APIs vary; gameplay never depends on this */ }
  }

  cue(kind, position) {
    if (!this.enabled || !this.audio || !this.audio.ctx || !position) return false;
    if (this.audio._voiceAvailable && !this.audio._voiceAvailable()) return false;
    try {
      const chain = this.audio._makeChain(position, { gain: 0.25, maxDistance: 90, reverbSend: 0.35 });
      const t = this.audio.ctx.currentTime;
      if (kind === 'terminal') this.audio._click(t, chain, 1100, 0.07, 0.35);
      else if (kind === 'gate') this.audio._noiseBurst(t, chain, 260, 0.4, 0.3, 'lowpass');
      else if (kind === 'power') this.audio._noiseBurst(t, chain, 90, 0.8, 0.34, 'lowpass');
      else this.audio._click(t, chain, 620, 0.12, 0.3);
      return true;
    } catch { return false; }
  }

  dispose() { this.enabled = false; }
}

export default SpatialAudioSystem;
