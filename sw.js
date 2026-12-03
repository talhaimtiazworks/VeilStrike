/* VEILSTRIKE atomic, versioned offline shell. Release: 2026-11-23 (polish 20.0.1). */
const CACHE_VERSION = 'v20.0.1-polish-20261123-4';
const CACHE_NAME = `obv-${CACHE_VERSION}`;
const CACHE_PREFIX = 'obv-';
// v19-A world content is cached separately and on demand. The shell worker
// cache stays atomic and unchanged; world caches are versioned by world schema.
const WORLD_CACHE_PREFIX = 'obv-world-v19-';
const WORLD_SCHEMA = 'v19-A';
const WORLD_CACHE_NAME = `${WORLD_CACHE_PREFIX}${WORLD_SCHEMA}`;
const cellRequest = (cellKey) => new Request(
  new URL(`./v19-cell/${encodeURIComponent(cellKey)}`, self.location.href).href,
);
const SHELL = './index.html';
const PRECACHE = [
  "./index.html",
  "./manifest.webmanifest",
  "./style.css",
  "./css/base.css",
  "./css/hud.css",
  "./css/menu.css",
  "./css/shell.css",
  "./css/touch.css",
  "./js/ammo.js",
  "./js/audio.js",
  "./js/basestrike.js",
  "./js/campaign-data.js",
  "./js/campaign-maps.js",
  "./js/cc0-assets.js",
  "./js/characters.js",
  "./js/editor.js",
  "./js/enemies.js",
  "./js/enemy-soldier.js",
  "./js/environment.js",
  "./js/fireinput.js",
  "./js/flashlight.js",
  "./js/game.js",
  "./js/geometry.js",
  "./js/impacts.js",
  "./js/layout.js",
  "./js/loadout.js",
  "./js/main.js",
  "./js/map3d.js",
  "./js/mapgeom.js",
  "./js/missions.js",
  "./js/objectives.js",
  "./js/music.js",
  "./js/particles.js",
  "./js/physics.js",
  "./js/player.js",
  "./js/playerbody.js",
  "./js/progress.js",
  "./js/pwa.js",
  "./js/shield.js",
  "./js/solo-mode.js",
  "./js/soldier-rig.js",
  "./js/tacmap.js",
  "./js/throwables.js",
  "./js/touch.js",
  "./js/ui.js",
  "./js/unlocks.js",
  "./js/vehicles.js",
  "./js/weapons.js",
  "./js/world-structures.js",
  "./js/world.js",
  "./js/v19/world-coordinates.js",
  "./js/v19/cell-manager.js",
  "./js/v19/cell-navigation.js",
  "./js/v19/cell-physics.js",
  "./js/v19/streaming-telemetry.js",
  "./js/v19/streaming-world.js",
  "./js/v19/terrain-cell.js",
  "./js/v19/world-state.js",
  "./js/v20/site-registry.js",
  "./js/v20/heightfield.js",
  "./js/v20/road-graph.js",
  "./js/v20/interaction.js",
  "./js/v20/buildings.js",
  "./js/v20/infrastructure.js",
  "./js/v20/world-state.js",
  "./js/v20/telemetry.js",
  "./js/v20/time-weather.js",
  "./js/v20/actors.js",
  "./js/v20/traffic.js",
  "./js/v20/story.js",
  "./js/v20/activities.js",
  "./js/v20/spatial-audio.js",
  "./js/v20/world.js",
  "./js/v20/surface-materials.js",
  "./js/v20/site-dressing.js",
  "./js/v20/atmosphere.js",
  "./js/v20/visual-polish.js",
  "./js/v20/biome-look.js",
  "./assets/characters/vs_soldier.glb",
  "./assets/environments/cc0/vs_tactical_props.glb",
  "./assets/environments/phase1-night-insertion.jpg",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-16.png",
  "./assets/icons/favicon-32.png",
  "./assets/icons/favicon-48.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/maskable-192.png",
  "./assets/icons/maskable-512.png",
  "./assets/logo-veilstrike.jpg",
  "./assets/menu-wall.jpg",
  "./assets/music/FEARLESS-PT-II.mp3",
  "./assets/vendor/jsm/loaders/GLTFLoader.js",
  "./assets/vendor/jsm/utils/BufferGeometryUtils.js",
  "./assets/vendor/jsm/utils/SkeletonUtils.js",
  "./assets/vendor/three.module.js"
];

const isScript = (url) => /\.(?:js|mjs)$/i.test(new URL(url, self.location.href).pathname);
const jsMimeOk = (response) => {
  const mime = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
  return mime === 'text/javascript' || mime === 'application/javascript';
};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // Install is atomic: one missing/invalid required file rejects install;
      // the browser keeps the current active worker and its cache untouched.
      for (const path of PRECACHE) {
        const request = new Request(path, { cache: 'reload' });
        const response = await fetch(request);
        if (!response.ok || response.type !== 'basic') throw new Error(`${path}: HTTP ${response.status}`);
        if (isScript(path) && !jsMimeOk(response)) throw new Error(`${path}: invalid JavaScript MIME`);
        await cache.put(request, response);
      }
      const missing = [];
      for (const path of PRECACHE) if (!(await cache.match(path))) missing.push(path);
      if (missing.length) throw new Error(`incomplete install cache: ${missing.join(', ')}`);
      console.info(`[sw] complete ${CACHE_VERSION} (${PRECACHE.length} assets)`);
      // Deliberately do not skipWaiting here. Updates wait for player consent.
    } catch (error) {
      await caches.delete(CACHE_NAME);
      console.error('[sw] atomic install failed; previous version retained', error);
      throw error;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // This worker only activates after its complete install succeeded.
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && !name.startsWith(WORLD_CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    // Keep the current world cache; prune only incompatible world schemas.
    await Promise.all(names
      .filter((name) => name.startsWith(WORLD_CACHE_PREFIX) && name !== WORLD_CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

function rangeResponse(response, rangeHeader) {
  if (!rangeHeader || !/^bytes=\d*-\d*$/.test(rangeHeader)) return response;
  return response.arrayBuffer().then((buffer) => {
    const size = buffer.byteLength;
    const match = rangeHeader.slice(6).split('-');
    let start = match[0] ? Number(match[0]) : Math.max(0, size - Number(match[1] || 0));
    let end = match[1] ? Number(match[1]) : size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    end = Math.min(end, size - 1);
    const headers = new Headers(response.headers);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(buffer.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
  });
}

function isOwnRequest(url) {
  if (url.origin !== self.location.origin || !/^https?:$/.test(url.protocol)) return false;
  const path = url.pathname;
  return !(path.startsWith('/_vercel') || path.startsWith('/api/') || path.startsWith('/__') || path.startsWith('/.well-known/'));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!isOwnRequest(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: false });
    if (cached) {
      if (request.headers.has('range')) return rangeResponse(cached, request.headers.get('range'));
      return cached;
    }

    // A controlled game session never falls through to the network. All
    // runtime resources are required in the verified precache; a missing key
    // is an honest package error rather than a hidden online dependency.
    if (request.mode === 'navigate') {
      const shell = await cache.match(SHELL) || await cache.match('./index.html');
      if (shell) return shell;
    }
    return new Response('VEILSTRIKE resource is not present in the installed offline bundle.', {
      status: 504, statusText: 'Offline resource missing',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  })());
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg && msg.type === 'SKIP_WAITING') self.skipWaiting();
  if (msg && msg.type === 'GET_VERSION' && event.source) {
    event.source.postMessage({ type: 'SW_VERSION', version: CACHE_VERSION });
  }
  if (msg && msg.type === 'V19_WORLD_INFO' && event.source) {
    event.source.postMessage({
      type: 'V19_WORLD_INFO_RESULT',
      schema: WORLD_SCHEMA,
      cacheName: WORLD_CACHE_NAME,
      supported: true,
    });
  }
  if (msg && msg.type === 'V19_CACHE_CELL' && event.source) {
    (async () => {
      try {
        if (msg.schema && msg.schema !== WORLD_SCHEMA) throw new Error('world schema mismatch');
        const cache = await caches.open(WORLD_CACHE_NAME);
        const body = JSON.stringify({ schema: WORLD_SCHEMA, cellKey: msg.cellKey, data: msg.data, cachedAt: Date.now() });
        await cache.put(cellRequest(msg.cellKey), new Response(body, {
          headers: { 'Content-Type': 'application/json' },
        }));
        event.source.postMessage({ type: 'V19_CACHE_CELL_RESULT', ok: true, cellKey: msg.cellKey });
      } catch (error) {
        event.source.postMessage({ type: 'V19_CACHE_CELL_RESULT', ok: false, reason: String(error) });
      }
    })();
  }
  if (msg && msg.type === 'V19_READ_CELL' && event.source) {
    (async () => {
      try {
        const cache = await caches.open(WORLD_CACHE_NAME);
        const response = await cache.match(cellRequest(msg.cellKey));
        const payload = response ? await response.json() : null;
        event.source.postMessage({
          type: 'V19_READ_CELL_RESULT',
          cellKey: msg.cellKey,
          data: payload && payload.schema === WORLD_SCHEMA ? payload.data : null,
          compatible: !!(payload && payload.schema === WORLD_SCHEMA),
        });
      } catch (error) {
        event.source.postMessage({ type: 'V19_READ_CELL_RESULT', cellKey: msg.cellKey, data: null, compatible: false, reason: String(error) });
      }
    })();
  }
  if (msg && msg.type === 'V19_CLEAR_WORLD_CACHE' && event.source) {
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter(n => n.startsWith(WORLD_CACHE_PREFIX)).map(n => caches.delete(n)));
      event.source.postMessage({ type: 'V19_CLEAR_WORLD_CACHE_RESULT', ok: true });
    })();
  }
});
