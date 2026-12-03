/**
 * time-weather.js — deterministic day/night cycle and weather foundation.
 */

const PRESETS = {
  clear: { fog: 0x9bb3be, sky: 0x81a8c0, rain: 0, fogNear: 80, fogFar: 650 },
  overcast: { fog: 0x8c969c, sky: 0x7b8b94, rain: 0, fogNear: 60, fogFar: 430 },
  rain: { fog: 0x707d83, sky: 0x68777f, rain: 1, fogNear: 42, fogFar: 330 },
  sandstorm: { fog: 0xb39a6e, sky: 0xa28d68, rain: 0, fogNear: 28, fogFar: 190 },
  snow: { fog: 0xaebac1, sky: 0x9eabb2, rain: 0.3, fogNear: 50, fogFar: 300 },
  night: { fog: 0x192436, sky: 0x121b2b, rain: 0, fogNear: 38, fogFar: 240 },
};

export class TimeWeather {
  constructor(options = {}) {
    this.hour = options.hour !== undefined ? options.hour : 8.2;
    this.hoursPerSecond = options.hoursPerSecond || 0.003;
    this.paused = false;
    this.weather = options.weather || 'clear';
    this.sun = options.sun || null;
    // Sky/ground fill levels. Phase 2 supplies brighter values when the visual
    // treatment is active; the default keeps the untouched environment intact.
    this.fill = options.fill || { day: 0.65, night: 0.22 };
    this.hemisphere = options.hemisphere || null;
    this.fog = options.fog || null;
    this.scene = options.scene || null;
    this.lastAppliedHour = -1;
    this.lastWeather = null;
  }

  setWeather(name) {
    if (!PRESETS[name]) return false;
    this.weather = name;
    return true;
  }

  isNight() { return this.hour < 5.5 || this.hour >= 20; }

  update(dt) {
    if (!this.paused) this.hour = (this.hour + dt * this.hoursPerSecond) % 24;
    this.apply();
  }

  apply() {
    const night = this.isNight();
    const preset = PRESETS[night ? 'night' : this.weather] || PRESETS.clear;
    if (this.fog) {
      this.fog.color.setHex(preset.fog);
      this.fog.near = preset.fogNear;
      this.fog.far = preset.fogFar;
    }
    if (this.scene && this.scene.background && this.scene.background.setHex) this.scene.background.setHex(preset.sky);
    const sunT = night ? 0 : Math.max(0.04, Math.sin(((this.hour - 6) / 12) * Math.PI));
    if (this.sun) {
      this.sun.intensity = 0.28 + sunT * 1.3;
      this.sun.color.setHex(night ? 0x5f789c : 0xfff0d2);
      const angle = ((this.hour - 6) / 24) * Math.PI * 2;
      this.sun.position.set(Math.cos(angle) * 120, 40 + Math.sin(angle) * 80, 50);
      // Expose the normalised sun direction so the Phase 2 atmosphere/shadow rig
      // can re-anchor the light on the player without changing its direction.
      const sx = this.sun.position.x, sy = this.sun.position.y, sz = this.sun.position.z;
      const len = Math.hypot(sx, sy, sz) || 1;
      this.sunDir = { x: sx / len, y: sy / len, z: sz / len };
    }
    if (this.hemisphere) this.hemisphere.intensity = night ? this.fill.night : this.fill.day;
    this.effectivePreset = preset;
    this.lastAppliedHour = this.hour;
    this.lastWeather = this.weather;
  }

  serialize() { return { hour: this.hour, weather: this.weather }; }

  restore(data) {
    if (!data) return false;
    if (Number.isFinite(data.hour)) this.hour = ((data.hour % 24) + 24) % 24;
    if (data.weather && PRESETS[data.weather]) this.weather = data.weather;
    this.apply();
    return true;
  }
}

export { PRESETS as WEATHER_PRESETS };
export default TimeWeather;
