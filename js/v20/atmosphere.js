/**
 * atmosphere.js — Phase 2 sky + shadow rig for the v20 world.
 *
 * Before this module the country scene had a flat single-hex sky behind a hard
 * terrain edge, and the country sun cast no shadows at all (the renderer's
 * shadow map was enabled but the v20 sun never opted in), so every building and
 * prop read as a flat sticker on flat ground.
 *
 * This module adds exactly two things, both cheap and both driven by the
 * existing time/weather system so they cannot drift out of sync with it:
 *   1. A single-mesh sky dome: vertical gradient (fog colour at the horizon →
 *      weather sky colour at altitude) plus a sun glow lobe. One draw call,
 *      no texture, no post-processing, and the horizon matches the fog colour
 *      so the terrain edge dissolves into haze instead of ending in a line.
 *   2. A sun shadow rig: the existing v20 directional light is given a 2048²
 *      shadow map with a tight 110 m orthographic frustum that follows the
 *      player, so shadows stay sharp without paying for world-scale coverage.
 *      Disabled at night, where there is no directional sun to shadow.
 */

import * as THREE from 'three';

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */`
  uniform vec3 uHorizon;
  uniform vec3 uTop;
  uniform vec3 uSunDir;
  uniform vec3 uSunTint;
  uniform float uGlow;
  varying vec3 vDir;
  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, 0.0, 1.0);
    // Tight haze band at the horizon, then a fast transition into sky colour so
    // the dense band hugs the terrain edge instead of washing out the whole sky.
    vec3 col = mix(uHorizon, uTop, smoothstep(0.015, 0.6, h));
    // Sun lobe: broad warm wash plus a tighter core, both above the horizon.
    float d = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunTint * (pow(d, 6.0) * 0.16 + pow(d, 48.0) * 0.35) * uGlow;
    // Below the horizon fade toward the haze colour so nothing pops.
    col = mix(uHorizon, col, smoothstep(-0.06, 0.05, dir.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function linear(hex) { return new THREE.Color().setHex(hex, THREE.SRGBColorSpace); }

export class V20Atmosphere {
  constructor({ scene, camera, weather, sun, shadows = true, mapSize = 2048 }) {
    this.scene = scene;
    this.camera = camera;
    this.weather = weather;
    this.sun = sun;
    this.shadows = shadows;
    this.enabled = true;
    this._lastPresetKey = null;
    this._tmp = new THREE.Vector3();
    this._focus = new THREE.Vector3();

    this.horizonColor = linear(0x9bb3be);
    this.topColor = linear(0x81a8c0);
    this.sunTint = linear(0xfff0d2);
    this.sunDir = new THREE.Vector3(0.55, 0.72, 0.42).normalize();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uHorizon: { value: this.horizonColor },
        uTop: { value: this.topColor },
        uSunDir: { value: this.sunDir },
        uSunTint: { value: this.sunTint },
        uGlow: { value: 1 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: true,
    });
    this.material.name = 'v20-sky-material';

    // The gameplay camera is a 220 m perspective camera, so the dome must sit
    // inside the far plane or the vertex stage clips it away entirely (it was
    // submitted - and therefore counted in renderer.info - while drawing nothing).
    const far = camera && Number.isFinite(camera.far) ? camera.far : 220;
    this.radius = Math.max(50, far * 0.9);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(this.radius, 32, 20), this.material);
    this.dome.name = 'v20-sky-dome';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;
    this.dome.matrixAutoUpdate = true;
    scene.add(this.dome);

    if (this.shadows && this.sun) {
      const cam = this.sun.shadow.camera;
      cam.left = -55; cam.right = 55; cam.top = 55; cam.bottom = -55;
      cam.near = 1; cam.far = 420;
      // Required: LightShadow only builds its projection once in its own
      // constructor, so mutating left/right/top/bottom without this leaves the
      // default ~10 m frustum in place and shadows render in a small patch.
      cam.updateProjectionMatrix();
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.35;
      this.sun.castShadow = true;
      if (!this.sun.target.parent) scene.add(this.sun.target);
    }
    this._applyPalette();
  }

  /** Pulls horizon/top/sun colours from whichever preset the weather system chose. */
  _applyPalette() {
    const w = this.weather;
    if (!w) return;
    const preset = w.effectivePreset || null;
    const hour = Number.isFinite(w.hour) ? w.hour : 8;
    const key = `${w.weather}|${preset ? preset.sky : 'x'}|${w.isNight ? w.isNight() : ''}|${hour.toFixed(1)}`;
    if (key === this._lastPresetKey) return;
    this._lastPresetKey = key;

    const night = typeof w.isNight === 'function' ? w.isNight() : false;
    const horizonHex = preset ? preset.fog : 0x9bb3be;
    const skyHex = preset ? preset.sky : 0x81a8c0;
    this.horizonColor.copy(linear(horizonHex)).multiplyScalar(0.96);
    // Sky is a touch deeper than the weather hex so the gradient has direction.
    this.topColor.copy(linear(skyHex)).multiplyScalar(night ? 0.5 : 0.68);

    // Low sun → warmer, stronger glow; noon → restrained.
    const sunT = night ? 0 : Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
    const low = night ? 0 : Math.max(0, 1 - sunT);
    this.sunTint.copy(linear(night ? 0x2b3a52 : 0xffe9c4));
    this.material.uniforms.uGlow.value = night ? 0.12 : 0.35 + low * 0.9;
    this._sunT = sunT;
    if (w.sunDir && this.sunDir) this.sunDir.set(w.sunDir.x, w.sunDir.y, w.sunDir.z).normalize();
  }

  update(_dt) {
    if (!this.enabled) return;
    this._applyPalette();
    const cam = this.camera;
    if (cam) this.dome.position.copy(cam.position);
    if (!this.shadows || !this.sun) return;

    const night = this.weather && typeof this.weather.isNight === 'function' ? this.weather.isNight() : false;
    const active = !night && this.sunDir.y > 0.02;
    if (this.sun.castShadow !== active) this.sun.castShadow = active;
    if (!active) return;

    // Keep the shadow frustum centred on the camera (its own space), so the
    // 110 m box always covers what the player can actually see.
    this._focus.copy(cam ? cam.position : this._tmp.set(0, 0, 0));
    this.sun.target.position.copy(this._focus);
    this.sun.target.updateMatrixWorld();
    this.sun.position.copy(this._focus).addScaledVector(this.sunDir, 190);
    this.sun.updateMatrixWorld();
  }

  dispose() {
    this.enabled = false;
    if (this.dome) {
      if (this.dome.parent) this.dome.parent.remove(this.dome);
      this.dome.geometry.dispose();
    }
    if (this.material) this.material.dispose();
    if (this.sun) {
      this.sun.castShadow = false;
      if (this.sun.shadow && this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
      if (this.sun.target && this.sun.target.parent) this.sun.target.parent.remove(this.sun.target);
    }
  }
}

export default V20Atmosphere;
