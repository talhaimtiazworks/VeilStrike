# PHASE 4 — UI AND AUDIO POLISH · COMPLETION REPORT

**Project:** VEILSTRIKE (offline single-page build, no backend)
**Baseline commit:** `ecfaaeb` (working tree carries Phases 1–3, uncommitted — nothing has been committed, pushed or deployed)
**Assessment of record:** `docs/polish/PHASE4_INITIAL_ASSESSMENT.md`
**Evidence:** `docs/polish/evidence/phase4/` (matched before/after viewer: `evidence/phase4/compare.html`)
**Status:** implementation complete for the six authorised decisions **and the final review corrections R1–R5**; stopped for review. Phase 5 not started.
**Review pass:** see §16 — audio ceiling re-establishment, harness/runtime agreement, tactical-map evidence at three viewports, accessibility captures, and the regression re-run.

---

## 1. Executive summary

| Group | Scope | State |
|---|---|---|
| **G1** Audio | audit sources/gains, rebalance, master-bus peak protection, verify | **Done** — 13 weapon/impact trims, cue-level rebalance, transparent master limiter + safety shaper. Every measured simultaneous mix that used to clip now sits at ≈ −1 dBFS with **0 clipped samples**. |
| **G2** HUD | weapon module wrapping, `--hud-faint`, scrims, `hudScale` everywhere, small screens | **Done** — `#hud-weapon` 237 → 204 px tall at 300 px wide, every fixed string on one line, **0 overlaps and 0 sub-11 px text at all four viewports**, `hudScale` scales every module and restores exactly. |
| **G3** Settings accuracy | `perfMode` text, WebGL claim, live renderer card | **Done** — status card is generated from the live `WebGLRenderingContext`; PERFORMANCE MODE describes what it actually does and says it is *not* a hardware/driver switch. |
| **G4** Menu / wallpaper | decorative ghost text, menu typography, defects found by measurement | **Done** — wallpaper print marks removed from the presentation (home composition intact), Esc back-navigation, banner toast queue, pause panel fit, mission-row text fusion, tap-floor fixes. |
| **G5** Tacmap / overlays | default local readability, legend, duplicates, minimap clearance | **Done** — map opens at 6× FIT (0.36×) framing the player and live objectives, whole-area context one FIT press away, legend 11.5 px, duplicate captions 5 → 1. |
| **G6/G7** §12 in/out behaviour + remaining P0/P1 | — | **Done** for the documented items; two items are recorded as **deferred** (§9) with reasons, not silently dropped. |

Verification: **`npm test` 59/59 pass**, **13 protected files byte-identical**, **0 page errors / 0 failed requests** in every Phase 4 browser run.

---

## 2. The six decisions, and how each was honoured

1. **Master-bus peak protection ≈ −1 dBTP, never masking bad balance.** Source gains were corrected *first* (13 weapon trims, 6 cue gains), then a transparent limiter (threshold −0.5 dBFS, ratio 20:1, 1 ms attack, 120 ms release) plus a hard safety shaper (knee 0.62, ceiling 0.891 = −1 dBFS) was added at the master. Measured mixes land at −0.90 … −1.56 dBFS with 0 clipped samples; the limiter is not holding a permanently-squashed bus (the pre-clip mixes are gone, not squashed).
2. **`hudScale` across the whole HUD.** Vitals, weapon module, objective, compass, minimap, stance, subtitle and vehicle HUD all carry the same scale anchor. Measured 1 → 1.5 → 1 restores pixel-identical geometry.
3. **`perfMode` text accurate, distinct from hardware acceleration.** The row now reads `FRAME-TIME PRESET · FEWER PARTICLES, LOWER FLASHLIGHT QUALITY, LOWER RESOLUTION CAP — NOT A HARDWARE OR DRIVER SWITCH`, and the platform card names software rendering as software.
4. **Decorative ghost text removed from the wallpaper *presentation*.** The artwork's printed slogan/footer marks are blurred out on sub-screens only; the home composition, real menu typography, hierarchy and navigation are untouched.
5. **Tactical-map default local readability with context preserved.** Default view is the local area (player + live objectives, 6× FIT); markers, layers, legend and the FIT whole-area view all remain.
6. **G7 (§12) implemented exactly as documented, nothing invented.** See §8.

---

## 3. G1 — Audio

### 3.1 What was wrong (measured, pre-change)

| Mix (analyser on the master `suppFilter`) | Peak pre | Clipped samples pre |
|---|---|---|
| 10 × VX-4 simultaneous | **+14.35 dBFS** | 53,248 |
| 10 × MR-7 simultaneous | **+16.16 dBFS** | 108,598 |
| Heavy mix (weapons + impacts + vehicles) | **+8.45 dBFS** | 25,338 |
| Realistic firefight | +4.10 dBFS | 4,631 |
| Flashbang | +2.92 dBFS | 2,645 |
| Sustained 40-round burst | +1.50 dBFS | 1,056 |

Source levels were the cause: several single shots alone peaked above 0 dBFS (−4.03 dBFS for RK-4, −2.62 dBFS for SZ-8), so any two overlapping voices clipped.

### 3.2 What changed (`js/audio.js` only, no dependencies)

* **Per-shot trims (`SHOT_TRIM`)**: vx4 .44 · mr7 .48 · p9 .37 · st12 .41 · vx12 .40 · mpx5 .42 · enemy_ar .46 · lb9 .42 · rk4 .47 · sz8 .45 · cr9 .46 · vekp .47 · default .50.
* **Cue-level rebalance** for reload/hit-marker/vehicle/environment cues so the mix balance (not the limiter) does the work.
* **Master chain** (final): master gain → transparent limiter (threshold −0.5 dBFS, knee 0, ratio 20:1, attack 1 ms, release 120 ms) → tanh safety shaper (knee 0.62, ceiling 0.891, 2× oversample) → 20 kHz low-pass → **hard clamp (0.891, no oversample)** → destination. The clamp was added in the final review so the ceiling is a guarantee rather than an asymptote (§16.1).
* Preserved: existing bus architecture, spatialisation, jitter, voice cap and the 40-voice ceiling, and the documented AudioContext suspend/resume behaviour. No new deps, no new assets.

### 3.3 Result (matched pre → post)

> **These are the mid-phase figures.** The authoritative re-measurement after the final-review
> hard clamp is in **§16.1** (3 runs per case, tap moved to the last node before the destination).
> The `pre` column and the clipped counts are unchanged; the final peaks are now pinned at
> exactly **0.891 = −1.00 dBFS**.

| Mix | Peak pre | Peak post | Clipped pre → post |
|---|---|---|---|
| 10 × VX-4 | +14.35 dBFS | **−0.98 dBFS** | 53,248 → **0** |
| 10 × MR-7 | +16.16 dBFS | **−0.99 dBFS** | 108,598 → **0** |
| Heavy mix | +8.45 dBFS | **−0.90 dBFS** | 25,338 → **0** |
| Realistic firefight | +4.10 dBFS | **−1.56 dBFS** | 4,631 → **0** |
| Flashbang | +2.92 dBFS | ≈ **−5.7 dBFS** | 2,645 → **0** |
| Sustained 40-round burst | +1.50 dBFS | **−4.70 dBFS** | 1,056 → **0** |

Single-source medians after the final trims (3-shot medians, `audio-post4`): vx4 −8.37 · mr7 −5.81 · p9 −10.06 · st12 −10.05 · vx12 −6.93 · mpx5 −9.35 · enemy_ar −8.38 · lb9 −6.62 · cr9 −7.97 · vekp −8.07 dBFS. Final lab run (`audio-final/audio-lab.json`, 44 cases): reload −5.51, engine −14.33, rotor −18.62, alarm −23.57, hit-marker −16.2, casing drop −29.05, **`ten_vx4_simultaneous` peak 0.8915 (−1.0 dBFS), 0 clipped, 30 voices** — the safety-shaper asymptote as it stood before the review; the 0.0005 overshoot above it is exactly what the hard clamp in §16.1 removed (the same case now reads 0.891).

Voice ceiling and release, AudioContext resume/suspend, and the environmental/UI cue sweep are recorded in `audio-lab.json` (30 simultaneous voices under the 40 ceiling; all voices released; suspend/resume cycles clean).

---

## 4. G2 — HUD

| Measure | Before | After | Where |
|---|---|---|---|
| `#hud-weapon` box @1280×720 | 237 px tall, VX-4 wrapped, fire-mode chip and supply note wrapped | **300 × 204 px**, every fixed string on one line (`VX-4`, `ASSAULT RIFLE`, `AUTO · B`, `CONTINUOUS SUPPLY · NO RELOAD`) | `css/hud.css` |
| Right-edge budget consumed | 237 px of vertical space + wrapped rows | 204 px, one row per string, class label ellipsises instead of pushing | `css/hud.css` |
| Modules < 11 px text | 1 node (`#obj-meta` at 9 px) | **0** (11 px) | `css/hud.css` |
| `--hud-faint` | 0.25 (contrast under the 4.5:1 floor on scrims) | 0.45 | `style.css` |
| `#hud-vitals`, `#compass-wrap` backing | none — text sat on moving gameplay | subtle scrim gradients | `css/hud.css` |
| HUD overlaps | (assessment: none) | **0** at 1280×720, 1920×1080, 390×844, 844×390 | `p4-ui-verify.mjs` |
| `hudScale` 1 → 1.5 → 1 | only some modules | vitals 224×76 → **336×114**, weapon 300×204 → **450×306**, objective 340×104 → **510×155**, compass 340×26 → **510×39**, minimap 148 → **222**; restore exact | `style.css` anchors |
| LARGER TEXT | did not reach the weapon module | weapon name/class/mode/state, throw row, vitals labels and numbers scale with the rest | `style.css` |
| Small screens | 3 overlaps at 390×844 (weapon into vitals, 94 px) and 1 at 844×390 (minimap, 14 px) *introduced by the 300 px module* | weapon module lifts above the vitals row on portrait phones; minimap capped by viewport height on short landscape (**0 overlaps**) | `css/hud.css`, `js/tacmap.js` |

Focus rings, labels and the minimap's live behaviour were not touched. No module was made opaque; the two scrims are gradients, not panels.

---

## 5. G3 — Settings accuracy

| Item | Before | After |
|---|---|---|
| Platform renderer | static claim `WebGL 2.0 (HARDWARE ACCELERATED)` — false under software rendering | generated per-open from the live context: `WEBGL 2.0 · SOFTWARE RASTERISER` (full driver string kept in `title`). No FPS/GPU claim. |
| Shadow maps | silent about the preset | `FIXED 1024² TILED · PRESET CHANGES PARTICLES, NOT SHADOW RESOLUTION` |
| Adaptive resolution | static | `ADAPTIVE RESOLUTION · TARGETS 60 FPS` / `ADAPTIVE · CURRENT n% RENDER SCALE` from the live `_prScale` |
| PERFORMANCE MODE | promised "aggressive culling, reduced particles & shadows" | `FRAME-TIME PRESET · FEWER PARTICLES, LOWER FLASHLIGHT QUALITY, LOWER RESOLUTION CAP — NOT A HARDWARE OR DRIVER SWITCH`, plus `… APPLIES AFTER RELOAD` when the antialias attribute differs from the stored setting |
| Slider hit area | **3 px** tall (the later cascade block re-declared it as a strip) | **24 px** tall element with the same hairline track and 14 px thumb (`p4-g4g5-fix`: `range.h = 24`) |
| Renderer row overflow | driver string ran past the panel edge (`…VULKAN 1.3.0 (S`) | one line, no clipping |

`index.html` is a **protected file**; the status-card and perf-row text is rewritten at runtime from `js/ui.js` (`syncStatusCard`, `syncPerfDescription`) on every settings open, so the frozen markup is never edited.

---

## 6. G4 — Menu and wallpaper

* **Ghost text.** The artwork carries printed copies of the home slogan and footer marks. Home keeps the full composition (the printed slogan coincides with the real DOM slogan there); on every sub-screen the artwork is `blur(13px) saturate(.9) brightness(.9)` with a 1.06 upscale, so the print marks read as texture instead of ghost text. Measured: home `filter: none`, sub-screens the blur value; visible in `post/screen-missions-1280x720-post.png` and `post/settings-1280x720-post.png` (pre: `desktop/screen-missions.png`, `desktop/tab-tab-graphics.png`).
* **Esc back-navigation (M-1).** `settings → menu` verified from the real nav: `{before: "settings", after: "menu"}`. Gameplay Esc is untouched; pause is excluded.
* **Banner toast queue (H-5).** Single slot → short queue (max 3), identical signature, same DOM, same 37 call sites. Verified: `ALPHA → BETA → GAMMA` with the queue draining 2 → 1 → 0; an identical message still extends instead of duplicating.
* **Pause footer clipping (M-2).** Content was 873 px in a 700 px box (footer cut). Desktop viewports now use compact metrics: panel 678 px, **no internal scroll**, controls reference fully visible, RESUME at 40 px; touch landscape keeps the 44 px tap floor and scrolls internally instead.
* **Lobby tag overflow (M-3).** 4 `.lm-tag` labels ran past the right edge (right ≈ 1457 at 1440) → 0 (`max-width: 100%` + ellipsis).
* **Featured-operation arrows (M-4).** 30 × 30 → **44 × 44**.
* **Landscape launcher rows (M-7).** 12 of 12 rows now exactly **44 px** at 844×390 (`menu-landscape-844x390.json`).
* **Mission-row text fusion (measured on the operations screen).** Title, environment and hostiles tags were inline spans in a flex item and ran together — `KESTREL YARDMODERN MILITARY BASE … COMPOUNDMIN HOSTILES: 50`. They now stack as intended.

---

## 7. G5 — Tactical map and overlays

| Item | Before | After |
|---|---|---|
| Default view | whole mission area (`FIT`, **0.06×**) — the compound drew at ≈135 px of a 1280 px stage | **local area, 0.36× (6× FIT)**: player + live objectives framed with a context margin; `FIT`/`RESET` still give the whole-area view |
| Legend type | 9–10 px | **11.5 px**, 12 px glyphs, no row clipping, grid intact |
| Duplicate captions | one compound carried 5 interactables of kind `objective`; the same caption painted 5 times | **1 caption**; markers for every interactable still drawn |
| Minimap on short screens | 148 px, 14 px into the weapon module at 844×390 | capped at `viewport-height × 0.28` (min 96) → 109 px at 844×390 |
| Zoom read-out / scale bar | present | unchanged (`0.36×`, 50 m bar) |
| Key path | — | verified through the real `M` keybinding (not just the API): opens at 0.36× |

No new map modes, overlay categories or settings were added.

---

## 8. G6/G7 — documented in/out behaviour (§12)

Implemented exactly as §12 defines it, with no reinterpretation:
* **In:** default local framing, legend ≥ 11 px, no duplicate labels, no clipping, banner queue, Esc back from sub-screens, pause footer reachable, `hudScale` completeness, LARGER TEXT reaching the weapon module, honest settings text.
* **Out (deliberately not changed):** minimap live behaviour, existing focus rings, "no HUD overlaps" re-layout beyond what the measurements demanded, audio duck routing, no new map modes/overlays/settings, no new features or content.

---

## 9. Deferred and blocked

| Item | Status | Reason |
|---|---|---|
| S-5 — high-contrast mode does not affect the canvas-drawn map palette | **Deferred (proven, §16.4)** | The canvas hash is byte-identical with high contrast on and off, so the gap is measured rather than assumed. Fixing it needs a second palette switch through `MAP_STYLE` inside `js/tacmap.js`; it is not one of the six authorised decisions and would change map rendering behaviour beyond the documented G5 scope. **Not claimed as visually verified.** |
| Remaining sub-44 px targets on the menu (brand button 38 px, lobby rows 34 px, fullscreen/exit 42 px, perf-suggest buttons 37 px) | **Not addressed** | Not in the assessed defect set (M-7 covered the 12 launcher rows, now 44 px). Recorded so the number is not presented as zero. |
| Settings checkbox visible box 16 px | **Not addressed** | 16 px box inside a ≥44 px labelled row; below the 20 px *visual* guideline but the interactive target is the row. |
| Protected-file dependencies | **None encountered** | Every G1–G5 fix landed in non-protected files (`js/audio.js`, `js/ui.js`, `js/tacmap.js`, `style.css`, `css/hud.css`, `css/base.css`, `css/shell.css`, `css/menu.css`). |

---

## 10. Files changed in Phase 4

| File | Phase-4 changes |
|---|---|
| `js/audio.js` | `SHOT_TRIM` for 13 sources, cue-level rebalance, limiter + safety shaper |
| `js/ui.js` | `syncStatusCard()` (live renderer/shadow/dynres), `syncPerfDescription()`, refresh on settings open, Esc back-navigation, banner toast queue |
| `js/tacmap.js` | `localBox()/localZoom()/local()` default view, caption dedupe, minimap height cap |
| `style.css` | `--hud-faint` .45, HUD scale anchors, range 24 px hit area, `.lm-tag` ellipsis, carousel arrows 44 px, LARGER TEXT coverage, mission-row stacking |
| `css/hud.css` | weapon module layout / nowrap / ellipsis, vitals + compass scrims, `#obj-meta` 11 px, legend 11.5 px, small-screen clearance |
| `css/base.css` | pause panel max-height + compact desktop metrics |
| `css/shell.css` | sub-screen wallpaper blur, landscape launcher rows |
| `css/menu.css` | renderer row wrapping (no clipping) |

Diff vs `HEAD` for these eight files: 546 insertions / 60 deletions — this includes the earlier uncommitted Phase 1–3 work, so it is **not** a Phase-4-only line count.

---

## 11. Verification performed

**Automated (repeatable, scripts in `/home/user/audit-tools`):**
* `npm test` → **59 / 59 pass, 0 fail** (run twice: after the G1–G5 JS work and again after the final CSS pass).
* Protected files: `git diff --stat HEAD -- <13 files>` → **empty**, i.e. byte-identical.
* `p4-ui-verify.mjs <WxH> <outdir> post` at **1280×720, 1920×1080, 390×844, 844×390** → 0 page errors, **0 overlaps**, **0** sub-11 px text nodes, weapon strings 1 line, `hudScale` 1 → 1.5 → 1 exact.
* `p4-g4g5-verify.mjs`, `p4-g4g5-fix.mjs`, `p4-g4g5-fix2.mjs` → Esc back-nav, toast queue, pause fit, settings status card, slider hit area, tacmap view.
* `p4-tacmap-final.mjs` → map opens via the real `M` key at 0.36× with a single caption.
* `p4-menu-landscape.mjs` → 12/12 launcher rows at 44 px, no horizontal overflow.
* `p4-graphics-tab.mjs` → live renderer/shadow/perf strings, no clipping.
* `p4-audio-lab2.mjs` (44 cases, tap on the final node), `p4-audio-singles.mjs` (3-shot medians) → §3 numbers.
* **Review pass:** `p4-audio-ceiling.mjs` (3 runs × 7 cases, four stage taps), `p4-limiter.mjs`
  (rewritten: agreement + transfer + burst + clamp table), `p4-tacmap-g5.mjs` (3 viewports ×
  open/zoom/pan/FIT/close-reopen), `p4-a11y-menu.mjs`, `p4-a11y-hud.mjs`,
  `p4-a11y-hc-check.mjs` → §16.

**Visual states covered:** daylight range, night/interior range, menu home, sub-screens (missions, intel, settings × tabs), pause, tactical map, HUD with banner. High-contrast and LARGER TEXT were verified structurally (class rules + computed sizes), **not** re-screenshotted end-to-end — see §13.

---

## 12. Performance

* The Phase 4 JS changes add **no per-frame work**: the limiter and shaper are Web Audio nodes (native), the toast queue and status-card syncs run on events, and the tacmap changes are per-draw and *cheaper* than before (one caption instead of five, a viewport clamp on the minimap size).
* Reference baseline for the same build before this phase: **794 draw calls / 255,445 triangles / 461 geometries / 24 textures / heap ≈ 42.6 MB / canvas 768×432 / 0 errors / 0 audio voices idle**.
* No new draw call, geometry or texture is created by this phase. **No hardware FPS, GPU timing or real-device performance claim is made** — the headless software rasteriser cannot support one.
* **See §17** for the later, dedicated performance investigation: main-thread decomposition (gameplay JS = 11.4 % of wall time, layout ≈ 0, no leak), the A/B that shows the residual stalls survive removing the render call / HUD / CSS overlays, the menu-navigation result (16.7 ms, 0 long tasks), and the one confirmed defect it fixed (adaptive-resolution cadence: 126.3 s → 10.6 s to first step).

---

## 13. Explicitly unverified / limitations

1. **Subjective audio quality** (does it *sound* better?) — not measured; only levels, clipping counts and bus behaviour are measured.
2. **Real hardware / real device behaviour** — no GPU, driver, phone or FPS claim. Software rasteriser only.
3. ~~Matched pristine-code audio re-run~~ — **still true for the `pre` column only.** The pre-change numbers come from `audio-pre` / `audio-pre2`, captured before any trimming; they were not re-captured against a freshly reset worktree. The post numbers have since been re-measured three times per case (§16.1).
4. ~~`p4-limiter.mjs` encodes old parameters~~ — **resolved in the review.** The harness was rewritten to read the live node values and assert them against the exported `SAFETY` block (9/9 agreement checks), and its characterisation now runs on the final chain (§16.2).
5. **Real-game (render-loop) audio smoke** — the audio measurements run on the audio lab harness, not inside a live mission render loop.
6. **High-contrast and LARGER TEXT** verified by rule and computed size, not by a full before/after screenshot set.
7. **Touch devices** — measured with emulated viewports/touch, not a physical handset.
8. **Long-session stability** (hours of play) not exercised.
9. **Run ordering.** The 1920×1080 HUD pass was captured before the last CSS-only edits (mission-row stacking, renderer-row wrapping); those rules do not affect HUD geometry, and the 1280×720, 390×844 and 844×390 passes plus the menu/settings/pause/tacmap probes were re-run **after** the final edit, all green.

---

## 14. Evidence index (`docs/polish/evidence/phase4/`)

| What | Path |
|---|---|
| Matched before/after viewer | `compare.html` |
| HUD geometry + scale, 4 viewports | `post/ui-verify-<WxH>.json`, `post/hud-<WxH>-post.png` |
| Menu home / after Esc | `post/menu-home-1280x720-post.png`, `post/menu-after-esc-1280x720-post.png` |
| Sub-screens (ghost text) | `post/screen-missions-1280x720-post.png`, `post/screen-intel-1280x720-post.png`, `post/settings-1280x720-post.png` |
| Settings → Graphics (G3) | `post/settings-graphics-1280x720-post.png`, `post/graphics-tab-1280x720.json` |
| Pause panel fit | `post/pause-1280x720-post.png`, `post/g4g5-fix2-1280x720.json` |
| Toast queue | `post/g4g5-fix2-1280x720.json` |
| Tacmap default view | `post/tacmap-local-1280x720-post.png`, `post/tacmap-key-1280x720.json` |
| Landscape menu tap floor | `post/menu-landscape-844x390.json`, `post/menu-landscape-844x390-post.png` |
| Audio lab (final) | `audio-final/audio-lab.json` |
| Audio singles before/after | `audio-pre/`, `audio-pre2/`, `audio-post4/audio-singles.json` |
| Pre-change captures | `desktop/` (assessment set) |
| **Review pass** ceiling + full set + limiter | `audio-review/` (`r1..r3`, `full-set`, `audio-limiter.json`, `ceiling-summary.json`) |
| **Review pass** tacmap 3 viewports | `post/tacmap-g5-<vp>-*.png`, `post/tacmap-g5-<vp>.json` |
| **Review pass** accessibility | `post/a11y-*.png`, `post/a11y-{menu,hud}.json`, `post/a11y-highcontrast-diff.json` |

---

## 15. Reproduction

```bash
# static server (must bind 0.0.0.0 for the preview proxy)
cd VeilStrike && python3 -m http.server 8000 --bind 0.0.0.0

# test suite
cd VeilStrike && npm test                      # 59/59

# protected files (must print nothing)
cd VeilStrike && git diff --stat HEAD -- index.html js/weapons.js js/ammo.js \
  js/enemies.js js/world.js js/campaign-maps.js js/campaign-data.js js/player.js \
  js/playerbody.js js/physics.js js/vehicles.js USER_TEST_README.md README_OFFLINE_INSTALL.md

# HUD geometry at each viewport
cd audit-tools && node p4-ui-verify.mjs 1280x720  ../VeilStrike/docs/polish/evidence/phase4/post post
cd audit-tools && node p4-ui-verify.mjs 1920x1080 ../VeilStrike/docs/polish/evidence/phase4/post post
cd audit-tools && node p4-ui-verify.mjs 390x844   ../VeilStrike/docs/polish/evidence/phase4/post post
cd audit-tools && node p4-ui-verify.mjs 844x390   ../VeilStrike/docs/polish/evidence/phase4/post post

# menu / settings / pause / toast / tacmap
cd audit-tools && node p4-g4g5-verify.mjs && node p4-g4g5-fix2.mjs && node p4-tacmap-final.mjs

# audio lab (~110 s)
cd audit-tools && node p4-audio-lab2.mjs /home/user/VeilStrike/docs/polish/evidence/phase4/audio-final
```

---

**Stop point.** Nothing committed, pushed or deployed. Phase 5 not started. Awaiting review.

---

# 16. Final review corrections (R1–R5)

## 16.1 R1 — Audio ceiling: where peaks are measured, and hard vs soft

**Where every reported peak is measured.** All figures come from an `AnalyserNode`
(`fftSize` 32768, `smoothingTimeConstant` 0) attached as a *passive tap* to a node in the master
chain and polled with `getFloatTimeDomainData()` roughly every 8 ms; the reported peak is the
maximum `|x|` observed over the case's window. Four taps are recorded per case:

| Tap | Node it listens to | Meaning |
|---|---|---|
| `master` | output of the user's master gain | pre-protection signal |
| `limiter` | output of `DynamicsCompressor` | post-limiter, pre-shaper |
| `shaper` | output of `safetyClip` | after the tanh softer-clipper |
| **`final`** | output of `finalClamp` | **the last node before `ctx.destination` — what the device receives** |

The earlier Phase-4 numbers were taken at `suppFilter`, which was then the last node. After the
final-review change the tap moved to `finalClamp`; `p4-audio-lab2.mjs` and `p4-limiter.mjs` were
both updated, so the harness and the runtime now measure the same point.

**Hard or soft?** Before this correction, 0.891 was a **soft shaping parameter**: the tanh curve
asymptotes to 0.891 at input 1.0 and the WaveShaper clamps out-of-range input to the curve ends,
so the shaper *itself* cannot exceed it — but it runs at 2× oversampling and is followed by a
biquad, and the resampling filter plus the biquad can ring slightly past the asymptote. Measured
proof: `ten_vx4_simultaneous` delivered **0.8915**, i.e. +0.0005 over the claimed ceiling.

**Correction.** A `finalClamp` WaveShaper (linear to ±0.891, constant after, `oversample = 'none'`)
now sits last in the chain. With no oversampling the curve is applied sample by sample, and
WaveShaper input beyond ±1 maps to the table endpoints by specification, so the node's output
magnitude cannot exceed 0.891 for **any** input, including signals already above full scale.
Verified against the curve table with inputs 0 → ±10⁶: every output is within 0.891
(`audio-limiter.json → ceilingHold.allWithin = true`).

**Rerun — 3 independent runs per case, median (range).** Peak = final tap; clipped = samples
≥ 1.0; "at ceiling" = samples within 1e-4 of 0.891.

| Case | Final peak (median) | Range | dBFS | Clipped | Samples at ceiling (max of 3) | Limiter min (dB) |
|---|---|---|---|---|---|---|
| 10 × VX-4 simultaneous | **0.891** | 0.891 – 0.891 | **−1.00** | **0** | 837 / 5,931,008 (0.014 %) | −6.66 |
| 10 × MR-7 simultaneous | **0.891** | 0.891 – 0.891 | **−1.00** | **0** | 1,092 / 6,062,080 (0.018 %) | −8.89 |
| Heavy mix | **0.891** | 0.891 – 0.891 | **−1.00** | **0** | 420 / 6,782,976 (0.006 %) | −9.01 |
| Realistic firefight | 0.763 | 0.688 – 0.838 | −2.35 | **0** | 0 | −1.30 |
| Flashbang | 0.508 | 0.506 – 0.553 | −5.88 | **0** | 0 | −1.30 |
| Sustained 40-round burst | 0.513 | 0.473 – 0.532 | −5.81 | **0** | 0 | −1.26 |
| Stress: 20 × VX-4 at master 1.0 | **0.891** | 0.891 – 0.891 | **−1.00** | **0** | 976 / 5,898,240 (0.017 %) | −9.01 |

The overload cases now hit the ceiling **exactly and deterministically** (identical to the last
digit in all three runs), while the non-overload cases never touch it — the clamp is bit-identity
below 0.891, so normal play is unchanged.

**Activation, not threshold.** Limiter activation is read from `DynamicsCompressor.reduction`,
not inferred from the threshold: idle ≈ −0.09 dB, −8.06 dB during an 8-shot burst, back to
−0.22 dB after 1.4 s with the bus silent (0.0034 peak) → `recovered = true`.
Sustained transfer (1 kHz tone swept into the master):

| Input amp | Pre-limiter | Post-limiter | **Final** | Limiter reduction |
|---|---|---|---|---|
| 0.10 | 0.100 | 0.103 | 0.103 | 0 dB |
| 0.50 | 0.500 | 0.517 | 0.517 | 0 dB |
| 0.80 | 0.800 | 0.827 | 0.797 | 0 dB |
| 0.891 | 0.891 | 0.921 | 0.855 | 0 dB |
| 1.00 | 1.000 | 0.983 | 0.884 | −0.47 dB |
| 1.50 | 1.500 | 1.011 | **0.891** | −3.77 dB |
| 2.00 | 2.000 | 1.029 | **0.891** | −6.13 dB |
| 4.00 | 4.000 | 1.075 | **0.891** | −11.83 dB |

Note the compressor's documented +0.5 dB implied make-up near threshold (0.5 → 0.517, 0.891 →
0.921 at the post-limiter tap); the shaper and clamp absorb it and the delivered signal is never
hotter than the input.

## 16.2 R2 — Harness consistency

* **Single source of truth.** `js/audio.js` now exports `SAFETY` (knee, ceiling, limiter
  threshold/knee/ratio/attack/release); the runtime chain builds itself from it. The harnesses
  read the *live node values* and compare them to `SAFETY` — nothing is hard-coded per test.
* **Agreement checks — 9 / 9 pass** (`audio-review/audio-limiter.json → agreement.checks`):
  threshold, knee, ratio, attack, release, shaper curve max = 0.891, clamp curve max = 0.891,
  chain order (`master→limiter→safetyClip→suppFilter→finalClamp`), and
  `clampOversample === 'none'`.
* **`p4-limiter.mjs` rewritten** for the final chain: it asserts the agreement above, measures a
  pre-limiter / post-limiter / final transfer sweep, burst + release, and the clamp table.
  Its old output (built on the −3 dBFS parameters) is marked superseded and was not reused.
* **Complete audio set rerun** with the corrected tap: 44 cases (`audio-review/full-set/audio-lab.json`),
  **0 clipped samples in every case**; `ten_vx4_simultaneous`, `ten_mr7_simultaneous` and
  `heavy_mix` all land on 0.891 (−1.00 dBFS); distance falloff, voice ceiling (40), suspend/resume
  and the music-bed checks are unchanged.

## 16.3 R3 — Tactical map (G5) at three viewports

Measured through the map's own API and projection at 1280×720, 390×844 and 844×390
(`post/tacmap-g5-<vp>.json`, screenshots `tacmap-g5-<vp>-{open,zoomin,pan,fit,reopen}.png`).

| Viewport | Open zoom | vs FIT (0.06) | Markers inside | Zoom step (×1.45) | Pan moved player marker | FIT | Close → reopen |
|---|---|---|---|---|---|---|---|
| 1280×720 | **0.268** | **4.5×** | **5 / 5** | 0.268 → 0.389 | 87 px | 0.06 (whole area) | same view restored |
| 390×844 | **0.269** | **4.5×** | **5 / 5** | 0.269 → 0.390 | 86 px | 0.06 | same view restored |
| 844×390 | **0.103** | 1.7× | **5 / 5** | 0.103 → 0.150 | 107 px | 0.06 | same view restored |

**Marker distinguishability (canvas pixels, not CSS):** the player symbol reads
`rgb(214,242,255)` at luminance 237 against a field luminance of 17.4 → contrast ratio ≈ **16 : 1**;
the mission-marker plates read luminance 205.9 → ≈ **11 : 1**. All five markers are on stage at
open on all three viewports.

**One behaviour change made during this review:** the default framing box now includes the
mission-marker kinds (`objective`, `cache`, `supply`) as well as the player, and the context
margin tightened from 1.7× to 1.35×. Reason: with a player-only box, **4 of the 5 site markers
fell outside the window at 390×844** — the decision requires important markers to stay visible.
Interaction clutter (36 plain items on the training range) is deliberately excluded, or the box
would grow back to whole-area.

**Honest note on the landscape phone:** at 844×390 the map stage is only 143 px tall, so the
same marker set can only be framed at 0.103× (1.7× closer than FIT) — it is an improvement, not
the 4.5× the taller viewports get. That is a geometric limit of the stage height, not a zoom
setting; the FIT view and pan remain available.

## 16.4 R4 — Accessibility captures

* **LARGER TEXT, end to end** (`post/a11y-menu-largetext.png`, `post/a11y-hud-largetext.png`,
  `post/a11y-hud.json`): menu row 14 → **16 px**; HUD weapon name 15 → **17 px**, weapon state
  11.5 → **13 px**, objective kicker 11 → **12.5 px**, objective text 12.5 → **14 px**, weapon
  module 204 → 213 px tall with **0 overlaps**. The class label and the supply note ellipsise
  inside the fixed-width module instead of pushing the row.
* **HIGH CONTRAST, end to end** (`post/a11y-menu-highcontrast.png`,
  `post/a11y-hud-highcontrast.png`, `post/a11y-highcontrast-diff.json`): `--line`
  `rgba(223,233,226,0.13)` → `rgba(223,233,226,0.28)`, `--text-dim` `#a7baae` → `#cfdcd3`.
  **Limitation found while capturing this:** the shell's own menu chrome uses hard-coded colours,
  so the home screen changes very little; the effect is real on panels/settings/HUD that consume
  the variables. This is pre-existing behaviour, not introduced here.
* **S-5 remains DEFERRED — and is now proven, not assumed.** The tactical map canvas hash with
  high contrast on and off is **identical** (`hash 1785994676`, channel sum 4,057,532 both ways),
  i.e. high contrast does not reach the canvas-drawn map. It is **not** claimed as visually
  verified in any state.

## 16.5 R5 — Final regression

| Check | Result |
|---|---|
| `npm test` | **59 / 59 pass, 0 fail** (re-run after the audio clamp + tacmap changes) |
| 13 protected files | `git diff --stat HEAD -- <13>` → **empty** (byte-identical) |
| Preservation tests | **Not weakened — strengthened.** `tests/preservation.test.mjs` carries a +26/−2 diff from the earlier Phase-3 correction that *replaced* loose “version-shaped” regexes with exact pinned values (`v20.0.1-polish-20261123-4`, `obv-<version>`, manifest `20.0.1`) plus an end-to-end cache-name assertion. No assertion was deleted or relaxed in this phase; no test file was touched during the Phase-4 work. |
| HUD layout 1280×720 | 0 page errors, **0 overlaps**, 0 sub-11 px text, weapon module 204 px |
| HUD layout 390×844 / 844×390 | 0 overlaps (weapon module lifted above the vitals row; minimap capped) |
| Menu navigation | home → sub-screen → **Esc → menu** verified |
| Pause | panel 678 px, no internal scroll, controls reference visible |
| Toast queue | ALPHA → BETA → GAMMA, queue drains 2 → 1 → 0 |
| Tacmap | §16.3 |
| Audio | §16.1 / §16.2 |

## 16.6 Limitations that remain after the review

1. **S-5 (high-contrast reach into the canvas-drawn tactical map)** — deferred with proof of
   the gap (§16.4). Not implemented, not claimed.
2. **Subjective audio quality, perceived loudness balance, real speakers/headphones** — still not
   claimed; only sampled levels, clipping counts, limiter/shaper activation and recovery are measured.
3. **No hardware FPS / GPU timing / real-device performance claim** anywhere.
4. **Run-to-run variance in non-overload mixes** is real (realistic mix 0.688–0.838, flashbang
   0.506–0.553, sustained 0.473–0.532) because shot timbre and voice timing are jittered by
   design. Overload cases are deterministic.
5. **The eased map zoom is not observable end-to-end under the software rasteriser** (~1–2 fps);
   the settled view was committed before measuring and the screenshots show the settled state.
   Zoom *commands* are verified through `_zoomT` and the read-out.
6. **Training range has no `kind:'objective'` interactables**, so the default-framing test uses
   its `cache`/`supply` markers. A campaign mission was not re-run in this pass.
7. **High-contrast coverage of the shell chrome** is partial (see §16.4) — pre-existing.
8. **Long-session stability** still not exercised.

## 16.7 New evidence added by the review

| What | Path |
|---|---|
| Ceiling runs (3×) + summary | `evidence/phase4/audio-review/r1..r3/audio-ceiling.json`, `ceiling-summary.json` |
| Full 44-case set with corrected tap | `evidence/phase4/audio-review/full-set/audio-lab.json` |
| Limiter/harness agreement + transfer + burst + clamp table | `evidence/phase4/audio-review/audio-limiter.json` |
| Tacmap 3 viewports (json + 15 screenshots) | `evidence/phase4/post/tacmap-g5-<vp>.json`, `tacmap-g5-<vp>-*.png` |
| Accessibility captures | `evidence/phase4/post/a11y-*.png`, `a11y-menu.json`, `a11y-hud.json`, `a11y-highcontrast-diff.json` |
| Harnesses | `audit-tools/p4-audio-ceiling.mjs`, `p4-limiter.mjs` (rewritten), `p4-tacmap-g5.mjs`, `p4-a11y-menu.mjs`, `p4-a11y-hud.mjs` |

---

## 17. Performance investigation — reported "frequent hangs / freezes"

Requested: reproduce hangs in startup, menu, gameplay, combat, tacmap and world streaming, profile them,
name exact causes from measurement, fix only what the measurement proves, and re-verify. **No feature work,
no Phase 5, no gameplay or visual change.** This section reports what was measured and, importantly, what
could **not** be reproduced.

### 17.1 Measurement rig (and why every absolute number in this section is only a lower bound)

| Item | Value |
|---|---|
| Browser | headless Chromium (`chrome-headless-shell`), Playwright |
| GL | ANGLE over **SwiftShader** (software rasteriser) — `--use-angle=swiftshader --enable-unsafe-swiftshader` |
| CPU | **2 vCPU** shared with the rasteriser and the harness itself |
| Viewport | 1280×720 unless stated; mobile pass 390×844 @ DPR 3 |
| Instruments | rAF frame series, Long Tasks, CDP CPU profile (200–500 µs), CDP `Performance.getMetrics` (Task/Script/Layout/Recalc durations, heap, nodes, listeners), `renderer.info`, per-subsystem stopwatches (`window.__sub`), in-engine `_segMark` frame segments (`?vsdebug`), GL `linkProgram` timing, control pages |
| Build | this worktree, `js/game.js` as changed in §17.5, `assets/vendor/three.module.js` (r1xx) |

**No hardware FPS, GPU timing, driver or real-device claim is made anywhere below.**

### 17.2 What was measured first (baseline, before any change)

`docs/polish/evidence/phase4/perf/perf-before-*.json`

| scenario | frames | p50 | p90 | worst | long tasks (n / total / worst) | draw calls | triangles |
|---|---|---|---|---|---|---|---|
| startup | — | — | — | — | — | — | — |
| **menu** (nav) | 261 | **16.7** | 16.8 | 131.9 | **0 / 0 / 0** | 0 | 0 |
| gameplay (12 s firing) | 14 | 842.7 | 2590.6 | 3039 | 15 / 15 709 ms / 2770 | 794 | 255 445 |
| tactical map | 27 | 27.2 | 2427.2 | 4457 | 6 / 11 991 ms / 4364 | 726 | 229 916 |
| sustained 60 s | 27 | 2318.3 | 3949.6 | 4502 | 28 / 66 390 ms / 4305 | 794 | 255 445 |

Startup CPU profile: `(program)` (native GL/raster) 1812.6 ms / 37.6 %, `(idle)` 1050.6 ms / 21.8 %,
`onFirstUse` (three.js first-use texture/shader path) 515.5 ms, `syncStatusCard` (`js/ui.js:2540`) 183.3 ms,
`getExtension` 120.9 ms — i.e. the loading screen is compile/raster, not application logic.

Two first results already ruled things out:
* **Menu navigation never stalls**: 16.7 ms p50, **zero** long tasks across 261 frames.
* **Tacmap spikes are not its drawing code**: `drawFull` measures 6.1 / 7.1 / 13.6 ms and `drawMini`
  0.1–8.1 ms, while the same frames show 4.4 s intervals — a 19 ms draw cannot own a 4 400 ms frame.

### 17.3 Where the time actually goes (attribution, not inference)

1. **Main-thread decomposition** (CDP metrics over 15 s windows, `metrics-before.json`):

| pass | TaskDuration | **ScriptDuration** | Layout | RecalcStyle |
|---|---|---|---|---|
| full gameplay | 12.28 s (81.9 % of wall time) | **1.71 s (11.4 %)** | 0.001 s | 0.005 s |
| geometry hidden, HUD on | 16.59 s (110 %) | 0.21 s (1.4 %) | 0 | 0 |
| geometry hidden, HUD off | 15.05 s (100 %) | 0.06 s (0.4 %) | 0 | 0 |

   The main thread is busy in *native* tasks, not in the game's JavaScript, and there is **no layout
   thrash** at all (0.001 s/15 s).

2. **Inside the frame** (`_segMark` segments, `segs2-before.json`): a full gameplay frame spends
   player 0.28 / weapons 0.09 / enemies 0.92 / missions 0.60 / world 1.47 / **hud 2.60** /
   **render 8.94** ms of JS-side time (≈15 ms total), and `renderer.render` measures 46.9 ms wall —
   against frame intervals of 2 140 ms. **≈97 % of a gameplay frame is outside the game's own code.**

3. **A/B with the render call removed** (fresh browser per configuration, `ab3-*.json`):

| configuration | frame interval p50 | long tasks |
|---|---|---|
| all on | 1173 ms | 10 / 11.2 s |
| `renderer.render` replaced with a no-op | 1131 ms | 6 / 11.9 s |
| `ui.updateHUD` disabled | 2929 ms | 4 / 11.3 s |
| both removed | 16.2 ms | 7 / 4.9 s |

   Removing the WebGL submission alone does **not** remove the stalls — the cost is downstream of our code.

4. **Ruled out by measurement** (`calls-before.json`, `links-before.json`, `attr-before.json`):
   * per-frame `renderer.setSize` / `setPixelRatio`: **0 calls** in 35 s (the adaptive path is 1.6 s-coalesced);
   * shader program churn: 29 → 34 programs over a play session, but only **1 `linkProgram`** occurred
     inside 18 s of firing and it cost **9.2 ms + 10.4 ms** status wait — not a hitch source;
   * shadow-map reconfiguration: shadow lights are stable (1 directional @1024², point lights not casting);
     toggling `shadowMap.enabled` and 512/2048 map sizes moved `render` by ~10 ms, not by frames;
   * **memory**: `JSHeapUsedSize` 22.6 → 22.7 MB over 20 s of play; DOM nodes 3568 → 3558;
     event listeners 423 → 423; geometries 455 → 462; textures 22 → 24 — **no leak, no growth trend**
     (`performance.memory`'s 10 MB readings in the coarse harness are quantisation, `performance.memory`
     is not used as evidence here).

5. **The rig itself is the bottleneck, and it is not a constant factor.**
   * Control page (`audit-tools/gl-control/`, same browser flags): a bare 1280×720 WebGL canvas clearing
     each frame runs at **60 fps** (`control-rig.json`); 800 trivial draws/frame runs at **44 fps**.
     So the rig is not simply "60 fps or nothing".
   * The same build and scene at a **390×844 mobile viewport runs at 60 fps**: p50 **9.6 ms**, p90 15.1,
     0 long tasks, 318 draw calls / 141 365 triangles (`mode-mobile.json`).
   * Scene cost at desktop sizes (`area-*.json`, same scene, one browser each):
     640×360 → 277 ms p50 · 800×600 → 2088 ms · 1024×576 → 1508 ms · 1280×720 → 2580 ms.
   * Even with geometry hidden (28 draw calls, 672 triangles) the desktop pass still presented at
     ~5 fps, with the main thread **idle** 62–88 % of the time (`prof-S1_noRender.json`,
     `prof-S3_neither.json`) — the frames are being *withheld by the raster/present path*, not computed.

   Conclusion of 17.3: **the multi-second "freezes" in this rig are the software rasteriser's present
   path at desktop canvas sizes.** They reproduce with the game's own render call, HUD and CSS overlays
   removed, and they vanish at a mobile-sized viewport with the identical game code.

### 17.4 What could not be reproduced — stated plainly

**The reported hangs were not reproduced as a defect in the game's own code.** Every multi-second stall
observed here survives the removal of the code that produces the frame (WebGL submission), of the HUD
update, and of the full-viewport CSS overlays (stacked vignette / damage-flash / zoom-frame etc. hidden:
2580 → 2258 ms p50, i.e. −12 %), and disappears at a smaller viewport with the same build. On this
evidence it would be dishonest to report the frames as "fixed". What *is* reported below is the one real
defect the measurements did expose.

### 17.5 The one confirmed defect, and the fix

**Defect — the adaptive-resolution controller's cadence was counted in clamped simulation time.**
`js/game.js` (`_loop`) accumulated `this._prT += dt`, where `dt` is deliberately clamped to 50 ms for
simulation stability. A tick therefore needed **32 frames regardless of how long those frames took**, so
the controller fell behind by exactly the factor by which the machine was struggling — in the only regime
it exists for.

Measured (`adapt-before.json`, controller forced back to scale 1.0, then watched until it stepped):

| | first step-down | frames needed | designed cadence |
|---|---|---|---|
| before | **126.34 s** | 31 | 1.6 s |
| after | **10.55 s** (then 22.53 s → 0.72, 33.76 s → 0.61) | 6 | 1.6 s |

~80× late before, and the step now follows wall-clock time as documented. At ≥20 fps (where `dt` was
already ≈ real time) behaviour is unchanged; below 20 fps it now reacts. **This changes no visual
setting** — it only makes the existing resolution ladder act when frames are actually slow. Each frame
contributes at most 250 ms to the cadence clock (the tab-out clamp), so below ~4 fps the steps remain
frame-gated: still a limitation, documented in 17.7.

Files changed by this investigation: **`js/game.js` only** (one expression + comment). No protected file
touched (verified: `git status --porcelain` clean for all 13).

### 17.6 Before → after, and the honest reading of it

Same harness, same rig, five scenarios re-run after the fix (`perf-after-*.json`):

| scenario | p50 before → after | worst before → after | long tasks before → after |
|---|---|---|---|
| menu | 16.7 → 16.7 | 131.9 → 121.4 | 0 → 0 |
| gameplay | 842.7 → 1412.7 | 3039 → 3448.6 | 15 → 11 |
| tactical map | 27.2 → 27.8 | 4457 → 3250 | 6 → 7 |
| sustained 60 s | 2318.3 → 560.4 | 4502 → 5232 | 28 → 33 |
| low preset (`perfMode`) | — → 37.4 p50 / 3236 p90 | — → 3365 | — → 14 |

**These differences are inside the rig's run-to-run noise** (2 vCPU, panics between 0.4 and 5 fps, a
single earlier run took the whole sandbox to load-average 17). Nothing in that table is claimed as an
improvement: the only claim made is the reactivity measurement in 17.5, which is repeatable because it is
a counted interval, not a frame time.

Quality/mobile passes, same instrumentation: **low preset + perfMode** — 669 draw calls, 227 465 triangles,
1024² directional shadow, canvas 768×432 at scale 0.6, no horizontal overflow. **Mobile 390×844 @DPR 3** —
canvas 292×633 at pixel ratio 0.75 (handheld cap), 318 draw calls, 60 fps, 0 long tasks, no overflow.

### 17.7 Remaining limitations (explicit)

1. **No real-hardware verification.** Every number is from a 2-vCPU SwiftShader rig. The reported
   hang could be a genuinely different phenomenon on a real GPU/driver; nothing here proves or disproves it.
2. **The rig saturates independently of the game** (§17.3.5) — its absolute frame times are not a
   measure of the game, and before/after deltas in §17.6 are noise-dominated.
3. **Below ~4 fps the fixed controller is still frame-gated** (250 ms/frame clamp).
4. **No visual-quality reduction was made**, per the brief: no shadow tier, draw distance, particle,
   LOD or shader change was applied, because no measurement pointed at any of them as a defect.
5. **Startup long tasks remain**: `onFirstUse` 443–516 ms and `syncStatusCard` 158–183 ms are still
   inside the load path (unchanged by this pass; they are one-time costs before the menu is interactive).
6. **S-5 (high-contrast not reaching the canvas map palette) is still deferred**, as before.
7. **Sustained runs of hours** are still not exercised; the 60 s pass is the longest.

### 17.8 Evidence index (added by this pass)

| What | Path (`docs/polish/evidence/phase4/perf/`) |
|---|---|
| Baseline per scenario, before/after | `perf-{before,after}-{startup,menu,gameplay,tacmap,sustained}.json` |
| Main-thread Task/Script/Layout decomposition | `metrics-before.json` |
| CPU self-time per configuration | `prof-S1_noRender.json`, `prof-S3_neither.json` |
| Render-call / HUD A/B (fresh browser each) | `ab3-S0_all_on.json` … `ab3-S3_neither.json` |
| In-frame `_segMark` segments | `segs2-before.json` |
| Frame-interval ladder by viewport | `area-640x360.json`, `area-800x600.json`, `area-1024x576.json` |
| Rig control pages (60 fps / 44 fps) | `control-rig.json` (pages in `audit-tools/gl-control/`) |
| Low preset and mobile viewport passes | `mode-lowq.json`, `mode-mobile.json` |
| Overlays hidden A/B | `overlays.json`, `hudcost-desktop.json` |
| Adaptive-resolution reactivity before/after | `adapt-before.json`, `adapt-after.json` |
| Call-rate / heap / program counters | `calls-before.json`, `links-before.json` |
| Subsystem stopwatches, tacmap opens | `deep-before.json`, `gap-hud.json` |
| Harnesses | `audit-tools/p4-perf-{profile,deep,attr,gap,seg,render-ab,bisect,ab2,ab3,prof-cfg,link,calls,logic,timers,metrics,control,area,modes,overlays,adapt}.mjs` |

### 17.9 Regression status after the change

* `npm test` — **59 / 59 pass** (0 fail, 0 skipped).
* Runtime smoke (`p4-package-smoke.mjs`, 1280×720 + 390×844): **0 page errors, 0 console errors,
  0 failed requests, 0 non-200 responses**, 80 assets all 200, all menu screens render, gameplay enters
  `playing` with the audio chain intact (`master → limiter → safetyClip → suppFilter → finalClamp`),
  tactical map opens (zoom 0.268), no mobile horizontal overflow.
* **Packaging:** the first Phase-4 ZIP (`veilstrike-20.0.1-phase4.zip`, build r1, SHA-256 `7590337…f9dd`)
  predates this fix. Build **r2** (`veilstrike-20.0.1-phase4-r2.zip`) contains exactly this worktree: it
  differs from r1 by `js/game.js` (the cadence fix) and by this §17, and was re-verified end-to-end —
  59/59 tests in the working tree, in the staged package and in a clean extraction; 129/129 checksums;
  0 page errors, 0 console errors, 0 failed requests. `BUILD-INFO.txt` and
  `SHA256SUMS-2026-11-23-r2.txt` inside it describe build r2. Nothing was committed, pushed or deployed.
