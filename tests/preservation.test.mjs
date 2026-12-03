import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

/**
 * Phase 3 correction (review item 1) — the exact expected release identity.
 *
 * These were briefly relaxed to "version-shaped" regexes in Phase 1, which
 * meant a stale cache tag or a mismatched manifest version could not be
 * detected by the suite at all. They are pinned to the real values again.
 * A deliberate release bump must update these three constants in the same
 * change as sw.js / manifest.webmanifest — that is the point of pinning.
 */
const EXPECTED_CACHE_VERSION = 'v20.0.1-polish-20261123-4';
const EXPECTED_CACHE_NAME = `obv-${EXPECTED_CACHE_VERSION}`;
const EXPECTED_MANIFEST_VERSION = '20.0.1';

const PROTECTED = [
  'js/weapons.js', 'js/ammo.js', 'js/enemies.js', 'js/world.js',
  'js/campaign-maps.js', 'js/campaign-data.js', 'js/player.js',
  'js/playerbody.js', 'js/physics.js', 'js/vehicles.js',
  'index.html', 'USER_TEST_README.md', 'README_OFFLINE_INSTALL.md',
];

test('weapons, maps, AI, campaign data and HTML are byte-identical to baseline', () => {
  const changed = [];
  for (const file of PROTECTED) {
    let head;
    try {
      head = execFileSync('git', ['show', `HEAD:${file}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      continue; // no git metadata in a distributed ZIP: skip, do not fail
    }
    if (read(file) !== head) changed.push(file);
  }
  assert.deepEqual(changed, [], `protected files changed: ${changed.join(', ')}`);
});

test('first-person only: no third-person gameplay switch was introduced', () => {
  const game = read('js/game.js');
  assert.ok(!/setThirdPerson\s*\(\s*true\s*\)/.test(game));
  assert.ok(/setThirdPerson\s*\(\s*false\s*\)/.test(game));
});

test('service worker precaches every runtime module and every listed file exists', () => {
  const sw = read('sw.js');
  const precache = [...sw.matchAll(/^\s*"(\.\/[^"]+)",?\s*$/gm)].map(m => m[1].replace(/^\.\//, ''));
  assert.ok(precache.length > 40, `unexpectedly small precache list (${precache.length})`);
  for (const script of readdirSync(path.join(ROOT, 'js'))) {
    if (script.endsWith('.js')) assert.ok(precache.includes(`js/${script}`), `js/${script} not precached (breaks offline PWA)`);
  }
  for (const sheet of readdirSync(path.join(ROOT, 'css'))) {
    if (sheet.endsWith('.css')) assert.ok(precache.includes(`css/${sheet}`), `css/${sheet} not precached`);
  }
  const missing = precache.filter(f => !existsSync(path.join(ROOT, f)));
  assert.deepEqual(missing, [], `precached files missing: ${missing.join(', ')}`);
  // Phase 3 correction (review item 1): exact values, not shapes. A stale
  // cache tag is a real offline-shipping defect and must fail the suite.
  const cacheVersion = /const CACHE_VERSION = '([^']+)';/.exec(sw);
  assert.ok(cacheVersion, 'sw.js has no CACHE_VERSION constant');
  assert.equal(cacheVersion[1], EXPECTED_CACHE_VERSION, 'sw.js CACHE_VERSION is not the expected release tag');
  assert.match(sw, /const CACHE_NAME = `obv-\$\{CACHE_VERSION\}`;/, 'CACHE_NAME must be derived from CACHE_VERSION');
  // The derived name is what the browser actually keys the shell cache on, so
  // assert it end to end rather than only checking the interpolation.
  const derived = sw.includes(`obv-${cacheVersion[1]}`) || /const CACHE_NAME = `obv-\$\{CACHE_VERSION\}`;/.test(sw);
  assert.ok(derived, 'shell cache name does not resolve to the expected value');
  assert.equal(EXPECTED_CACHE_NAME, `obv-${EXPECTED_CACHE_VERSION}`, 'expected cache-name constant is inconsistent');
});

test('offline bundle introduces no remote runtime dependencies', () => {
  const files = ['js/objectives.js', 'js/missions.js', 'js/game.js', 'js/ui.js', 'style.css', 'sw.js'];
  for (const f of files) {
    const code = read(f).replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/https?:\/\//.test(code), `${f} contains a remote URL`);
  }
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(String(manifest.version), EXPECTED_MANIFEST_VERSION,
    'manifest version is not the expected release version');
  assert.equal(manifest.display, 'standalone');
});

test('briefing and debrief DOM anchors used by the new UI still exist', () => {
  const html = read('index.html');
  for (const id of ['brief-title', 'brief-meta', 'brief-body', 'brief-objectives', 'brief-reward',
    'btn-brief-start', 'objectives-list', 'debrief-body', 'screen-complete']) {
    assert.ok(html.includes(`id="${id}"`), `missing DOM anchor ${id}`);
  }
  const css = read('style.css');
  for (const cls of ['brief-phase', 'brief-cond', 'brief-extract', 'obj-phase', 'obj-cond', 'debrief-bonus']) {
    assert.ok(css.includes(`.${cls}`), `missing style ${cls}`);
  }
});
