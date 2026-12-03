/**
 * telemetry.js — bounded runtime performance and behaviour metrics.
 */

export class Telemetry {
  constructor(capacity = 240) {
    this.capacity = capacity;
    this.samples = [];
    this.events = [];
    this.frameBudgetMs = 33.3;
    this.droppedFrames = 0;
  }

  frame(frameMs) {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    this.samples.push(frameMs);
    if (this.samples.length > this.capacity) this.samples.shift();
    if (frameMs > this.frameBudgetMs) this.droppedFrames++;
  }

  event(name, data) {
    this.events.push({ name, data: data || {}, at: Date.now() });
    if (this.events.length > this.capacity) this.events.shift();
  }

  summary() {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    return {
      samples: sorted.length,
      avgFrameMs: +avg.toFixed(2),
      p95FrameMs: sorted.length ? +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2) : 0,
      droppedFrames: this.droppedFrames,
      events: this.events.length,
      lastEvents: this.events.slice(-8),
    };
  }

  reset() { this.samples.length = 0; this.events.length = 0; this.droppedFrames = 0; }
}

export default Telemetry;
