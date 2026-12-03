/**
 * main.js
 * Entry point. Boots the game, surfaces fatal errors instead of failing
 * silently, and exposes a small debug handle (window.OBV) for inspection.
 */
import { Game } from './game.js';

function showFatal(message) {
  const overlay = document.getElementById('error-overlay');
  const msg = document.getElementById('error-message');
  if (overlay && msg) {
    msg.textContent = message;
    overlay.classList.remove('hidden');
    // hide every other screen
    for (const el of document.querySelectorAll('.screen')) {
      if (el !== overlay) el.classList.add('hidden');
    }
  } else {
    // DOM not ready — fall back to something visible
    document.body.insertAdjacentHTML('beforeend',
      `<pre style="color:#e88;padding:24px;font-family:monospace;white-space:pre-wrap">${message}</pre>`);
  }
}

window.addEventListener('error', (e) => {
  console.error(e.error || e.message);
  showFatal(`Runtime error: ${e.message}\n(${e.filename || 'script'} line ${e.lineno || '?'})`);
});

window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  showFatal(`Unhandled promise rejection: ${e.reason && e.reason.message ? e.reason.message : e.reason}`);
});

// Basic capability hints before we even try
(function preflight() {
  if (!window.WebGLRenderingContext) {
    showFatal('This browser does not support WebGL.');
    return false;
  }
  const touchPrimary = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (!('pointerLockElement' in document) && !touchPrimary) {
    showFatal('This browser does not support the Pointer Lock API required for desktop mouse look.');
    return false;
  }
  // Touch devices use the pointer-owned virtual control layer; they do not
  // need Pointer Lock and should not be blocked by a desktop-only warning.
  return true;
})();

const game = new Game();
window.OBV = game; // debug handle

async function startV19Proof() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('v19') !== 'stream') return;
  const { StreamingWorld } = await import('./v19/streaming-world.js');
  const numberParam = (name, fallback) => {
    const value = Number(params.get(name));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  await game.startMission('range');
  const world = new StreamingWorld(game, {
    cellSize: numberParam('cell', 128),
    radiusX: numberParam('radius', 1),
    radiusZ: numberParam('radius', 1),
    maxConcurrentLoads: numberParam('loads', 2),
    rebaseThreshold: numberParam('rebase', 512),
    budgets: { stallWarnMs: numberParam('stall', 250) },
  });
  game.v19Streaming = world;
  window.OBV_V19 = world;
  await world.start();
  console.info('[v19] streaming proof ready', world.telemetrySnapshot());
}

/**
 * Country world boot.
 *
 * Polish Phase 1 — first-launch fix (D-1):
 * The page used to auto-deploy the training range and stream the country on
 * load, so the main menu was never shown on the normal route. The country
 * overlay is now started the first time the player actually deploys into the
 * range (the open-world entry point) — the same construction sequence as
 * before, only user-initiated. Nothing is removed: the country still streams,
 * and `?deploy=range` keeps the old single-step launch available for QA and
 * evidence runs. `?v18=classic`, `?v19=stream` and `?v20=off` are unchanged.
 */
const bootParams = new URLSearchParams(window.location.search);
const countryEnabled = bootParams.get('v18') !== 'classic'
  && bootParams.get('v19') !== 'stream'
  && bootParams.get('v20') !== 'off';
let countryBoot = null;

function startV20Country() {
  if (!countryEnabled) return Promise.resolve(null);
  if (countryBoot) return countryBoot;                 // single-flight: never two overlays
  countryBoot = (async () => {
    const { V20World } = await import('./v20/world.js');
    const world = new V20World(game, {
      cellSize: 128,
      radius: 1,
      maxConcurrentLoads: 2,
    });
    game.v20 = world;
    game.v20World = world;
    window.OBV_V20 = world;
    await world.start();
    console.info('[v20] Republic of Vaeloria ready', world.snapshot());
    return world;
  })().catch((err) => {
    // A failed overlay must never take the running mission down with it.
    console.error('[v20] country boot failed', err);
    countryBoot = null;
    if (game.ui && game.ui.toast) {
      game.ui.toast('WORLD', 'COUNTRY STREAMING UNAVAILABLE — MISSION CONTINUES');
    }
    return null;
  });
  return countryBoot;
}

// Start the country overlay when the range (open-world) mission begins.
const startMissionCore = game.startMission.bind(game);
game.startMission = async function startMissionWithCountry(id, checkpoint) {
  const result = await startMissionCore(id, checkpoint);
  if (id === 'range' && countryEnabled && !game.v20 && game.state === 'playing') {
    await startV20Country();
  }
  return result;
};

game.boot().then(async () => {
  await startV19Proof();
  if (game.v19Streaming) return;
  // Legacy one-step launch, opt-in only.
  if (bootParams.get('deploy') === 'range') await game.startMission('range');
}).catch((err) => {
  console.error(err);
  showFatal(`Failed to start the game: ${err && err.message ? err.message : err}`);
});
