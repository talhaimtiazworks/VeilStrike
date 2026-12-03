# PHASE 4 — UI AND AUDIO POLISH · INITIAL ASSESSMENT

**Status:** assessment only — **no implementation file has been modified**. Nothing in `js/`, `css/`, `index.html`, tests or assets was changed while producing this document. All work was measurement plus source reading.
**Gate:** this document is the deliverable for Stage 1. **No fix starts until it is approved.**
**Baseline preserved:** Phase 1 / 2 / 3 accepted work is untouched; protected-file byte-identity is intact (verified by `npm test`, see §2.1).

---

## 1. Scope and method

### 1.1 Areas

| # | Area | Questions |
|---|------|-----------|
| 1 | Main menu & navigation | layout/hierarchy, navigation & transitions, buttons & interaction states, desktop/mobile responsiveness, existing inconsistencies |
| 2 | In-game HUD | health/ammo/stamina, objective & mission info, training-range presentation, toasts/notifications, readability/alignment/hierarchy |
| 3 | Settings & accessibility | existing settings/controls, selected/disabled/hover states, reduced motion, high contrast, large text, **whether each setting actually reaches the runtime** |
| 4 | Tactical map & overlays | readability/layout, overlays & drawers, interaction feedback, desktop/mobile |
| 5 | Audio presentation | sources & playback paths, master/sfx/other volumes, relative loudness & clipping, spatialisation & distance, transitions/overlap, limitations |

### 1.2 Runtimes inspected (active path only)

All measurements were taken against the **live runtime page** (`index.html` → `js/main.js` → `js/game.js`), not against legacy or unused files. `js/editor.js` and the v1 `js/world.js` presentation path were read only to confirm they are not on the active path.

* Desktop: `1280×720` dpr 1, `?deploy=range` (in-game HUD, overlays, tacmap, pause) and `/` (menu, 18 screens, settings tabs at `1440×900`).
* Mobile: `390×844` (portrait) and `844×390` (landscape) emulated with `isMobile`, `hasTouch`, `dpr 2`, iOS UA.

### 1.3 Evidence inventory

`docs/polish/evidence/phase4/desktop/`
`menu-audit.json`, `screen-*.png` (14 screens), `tab-tab-*.png` (5 settings tabs), `play-audit.json`, `hud-1280.png`, `crop-objective.png`, `crop-weapon.png`, `hud-toast-1280.png`, `notify-audit.json`, `notify-live.png`, `tacmap-1280.png`, `pause-menu-1280.png`, `pause-objectives-1280.png`, `pause-audit.json`, `settings-audit.json`, `settings-tabs-audit.json`, `settings-recheck.json`, `nav-toast-colour.json`, `audio-audit.json`, `audio-audit2.json`.

`docs/polish/evidence/phase4/mobile/`
`mobile-audit.json`, `{portrait,landscape}-{menu,drawer,settings-controls,hud,tacmap}.png`.

Probe scripts: `/home/user/audit-tools/p4-menu.mjs`, `p4-play2.mjs`, `p4-audio.mjs`, `p4-audio2.mjs`, `p4-mobile.mjs`, `p4-recheck.mjs`, `p4-settings.mjs`, `p4-settings2.mjs`, `p4-notify.mjs`, `p4-pause.mjs`.

### 1.4 Verification limits (read these before trusting a number)

1. **Frames per second is never reported.** The sandbox has no GPU; Chromium runs SwiftShader at roughly 1–2 fps. No statement in this document says anything about hardware frame cost or frame time. Geometry counters (draw calls, triangles) and DOM measurements are valid; timing is not.
2. **No subjective audio-quality claim is made.** Audio was measured as digital level through an `AnalyserNode` on the master bus. "Muddy", "thin", "punchy" are not assessed; clip counts, peaks and gains are.
3. **Audio started `suspended`** on desktop until a user gesture. Measurements were taken after `resume()`; a first-load audio context that stays suspended until the first click is correct behaviour and not counted as a defect.
4. **Two probe results in this document overturn earlier readings** and are flagged inline: the minimap size/opacity settings *are* live (§3.5) and the settings-focus ring *does* exist (§5.4). The earlier readings were measurement artefacts (a 15 Hz `drawMini` throttle and synthetic `element.focus()`), not product defects.
5. **Notification queue behaviour could not be exercised faithfully.** At 1 fps the 1 s "minimum hold" guard inside `_note` (`js/ui.js:1703`) advances between two synchronous calls, so a burst of four notes collapsed to one instead of queueing. The queue is therefore reported from source, not from the runtime run.
6. **Pause imagery was only captured once the pause state was set explicitly** (`g.pause()` alone yields a dimmed frame without the panel; see `pause-menu-1280.png`). The earlier `pause-1280.png` in the evidence folder is a dark game frame with no menu — treat it as superseded.
7. The scene renderer was at **60 % render scale** (`_prScale 0.6`, canvas 768×432 for a 1280×720 viewport) because adaptive resolution reacted to the software renderer. All *DOM* measurements are unaffected; the canvas content in screenshots is softer than on hardware.

---

## 2. Baseline measurements

### 2.1 Test suite

`npm test` — **59 / 59 pass, 0 fail** (33 s, fresh run during this assessment). Pins unchanged (`v20.0.1-polish-20261123-4`, `obv-v20.0.1-polish-20261123-4`, manifest `20.0.1`), including the byte-identity preservation tests for `index.html`, `js/weapons.js`, `js/ammo.js`, `js/enemies.js`, `js/world.js`, `js/campaign-maps.js`, `js/campaign-data.js`, `js/player.js`, `js/playerbody.js`, `js/physics.js`, `js/vehicles.js`, `USER_TEST_README.md`, `README_OFFLINE_INSTALL.md`.

### 2.2 Scene / renderer baseline (in-game, training range, 1280×720)

| Metric | Value |
|---|---|
| Draw calls | **794** |
| Triangles | **255,445** |
| Geometries / textures | 461 / 24 |
| JS heap | 42.6 MB |
| Canvas backing store | 768 × 432 (dpr 1, `_prScale` 0.6, `_prCap` 1.5) |
| Adaptive resolution | active ("ADAPTIVE 60 FPS SCALING ACTIVE"), pinned at its 60 % floor by the software renderer |
| Page / console errors | 0 across every desktop and mobile run |
| Audio voices | 0 active / `MAX_VOICES = 40` (`js/audio.js:21`) at rest |

### 2.3 HUD geometry (1280×720) and the overlap check

| Element | x, y | size | note |
|---|---|---|---|
| `#hud-vitals` | 12, 644 | 224 × 64 | bottom-left, **no scrim** |
| `#hud-objective` | 12, 42 | 340 × 101 | scrim `rgba(14,18,21,.72)` |
| `#compass-wrap` | 460, 6 | 360 × 26 | **no scrim** |
| `#minimap` | 1120, 42 | 148 × 148 | canvas; CSS clamp allows ≤124 px, JS overrides inline (`js/tacmap.js:2042–2055`) |
| `#hud-weapon` | 1008, 472 | **260 × 237** | contains `#ammo-row`, `#tac-kit`, `#throw-row` (`index.html:1057–1063`) |
| `#tac-kit` | 1021, 608 | 234 × 51 | child of `#hud-weapon` |
| `#throw-row` | 1021, 680 | 234 × 17 | child of `#hud-weapon`; bottom edge 697 of 720 |
| `#toast` (banner) | 564, 96 | 153 × 59 | single slot |
| `#subtitle-line` | 570, 599 | 139 × 35 | 12.5 px, tag `[BRIEF]` |
| `#crosshair` | 638, 358 | 4 × 4 | |

**Overlap matrix: no genuine collisions** at 1280×720. `hud-weapon ↔ tac-kit ↔ throw-row` are parent/child, not overlaps. Banner and subtitle line do not intersect.

### 2.4 Mobile geometry

| | 390 × 844 portrait | 844 × 390 landscape |
|---|---|---|
| Menu content height | **1101 > 844** | **975 > 390** |
| Menu buttons / tap targets < 44 px | 27 / **0** | 27 / **12** |
| HUD tiny text nodes (< 11 px) | **27** | **27** |
| `#hud-objective` | 12, 110 · 367 × 50 | 212, 35 · 421 × 50 |
| `#hud-weapon` | 6, 766 · 190 × 72 | 646, 312 · 190 × 72 |
| Minimap / MAP button | hidden (`body.touch-on`) | hidden |
| Tacmap buttons | 12, all 44 px | 12, all 44 px |
| Settings lateral overflow | 2 elements | 0 |
| Rotate prompt | "ROTATE DEVICE / LANDSCAPE MODE RECOMMENDED / CONTINUE IN PORTRAIT" renders | absent |
| Audio context state | `running` | `running` |

### 2.5 Audio graph (source + live)

```
sfxBus(0.9) ─┐
ambBus(0.7) ─┼→ master(0.8) → suppFilter(lowpass) → destination
             │
musicBus(0.45) → musicDuck ─┘        convolver → sfxBus (reverb send)
```
`js/audio.js:55–89`, voice cap `js/audio.js:21`, panner `HRTF` / `inverse`, `refDistance 1.5`, `rolloff 1.3`, `maxDistance 110` (`js/audio.js:172–184`).
**There is no `DynamicsCompressorNode` and no limiter anywhere in the graph** (grep of `js/audio.js`, `js/music.js`). Cubase-style protection does not exist; the bus clips whenever summed sources exceed 1.0.

---

## 3. Area 1 — Main menu & navigation

### 3.1 Confirmed defects

**M-1 · `Esc` does nothing on any menu sub-screen** — severity **medium**
`js/ui.js:2402` handles `Escape` only when `drawer-open`; `js/game.js:780` handles it only in gameplay. Every menu screen therefore requires a mouse trip to the `BACK` button. Measured: from `settings`, dispatch of `Escape` leaves `_shownScreen === 'settings'`; same for `select` (`nav-toast-colour.json`). All 10 sub-screens do have exactly one `BACK` button, so nothing is unreachable — it is a keyboard-parity gap, and the fix is a small addition in `js/ui.js`.

**M-2 · Pause panel overflows a 720-tall viewport and clips its own footer** — severity **medium**
Panel measured at `x 360, y 10, 560 × 700` for a 720 px viewport: 10 px top and bottom margins, nine stacked 47 px buttons. The "VISA · MOVE · MARK · LOOK · SHOOT · ASCENT · PSL FORGIVE" style hint line under `ABORT — MAIN MENU` is **cut in half by the panel edge** (`pause-menu-1280.png`). The panel is not scrollable, so on any viewport ≲ 720 px tall the last content is unreachable (inference from the fixed 700 px height, not separately measured).

**M-3 · Menu tag labels are clipped at the right edge** — severity **low**
At 1440×900, four `.lm-tag` nodes end at `right = 1457 → 1457 → 1443 → 1443`, i.e. 3–17 px past the viewport. No ellipsis, no wrap (`menu-audit.json`).

**M-4 · Carousel arrows are 30 × 30 px** — severity **low**
`#feat-prev` / `#feat-next` measure 30×30 while every other menu button is 353×58. Below the 44 px target used elsewhere (and below what the touch media queries assume).

**M-5 · Menu typography sits far below the project's own floor** — severity **low/medium**
`css/base.css:33` states `--fs-micro: 11.5px; /* NEVER below 11.5px */`. The menu has **16 nodes between 8.5 px and 9.5 px** ("A TIW ORIGINAL" 9 px, "VEILSTRIKE × TIW" 8.5 px, "THREAT LEVEL" 8.5 px, "OP 001 · 50 HOSTILES" 9 px, …). `#select-title` goes the other way at 44 px. The scale is inconsistent at both ends.

**M-6 · Baked-in text in the home wallpaper bleeds through every other screen** — severity **medium (visual)**
`assets/menu-wall.jpg` is 1724×912 and contains rendered text ("VEILSTRIKE × TIW", a slogan block) as *pixels*. It is reused as the backdrop of sub-screens and of the mobile in-game portrait view, so ghost text appears behind the settings panel (visible at 1200–1400 × 400–830 in `tab-tab-display.png`), behind the pause panel, and across `portrait-hud.png`. This is the most visible "unfinished" artefact in the whole shell.

**M-7 · Menu scrolls on both mobile orientations** — severity **medium (mobile)**
Portrait content 1101 px in 844; landscape 975 px in 390 with **12 of 27 buttons under 44 px** tall. Landscape effectively becomes a scrolling list of sub-44 px rows.

### 3.2 What already works (protect)

* Consistent naming and ordering of the 12 launcher entries; one primary action (`DEPLOY`, 353×64) and eleven secondary (353×58) — clear hierarchy.
* Screen transitions exist and are cheap: `ui-fade 0.22s` on the screen, `ui-rise 0.26s` on the child.
* Every sub-screen is reachable and has a single, unambiguous `BACK`.
* Focus management moves focus to the screen heading (`menu-audit.json`: `focus: H1 / H2 / #select-title`), and 11 `aria-live` regions exist in `index.html`.
* Disabled states are styled (opacity .45, `cursor: not-allowed`) — verified on `#btn-music-play`.
* Hover sound is wired (`js/game.js:933` `mouseenter → uiHover()`).

### 3.3 Subjective opportunities (not defects)

* The 12-entry launcher list is long for a first screen; grouping (OPERATIONS / OPERATOR / ARCHIVE) would reduce scan cost.
* `DEPLOY` and `ALL OPERATIONS` read as near-synonyms to a new player.
* The featured-operation carousel is a strong idea whose arrows are too quiet (see M-4).

---

## 4. Area 2 — In-game HUD

### 4.1 Confirmed defects

**H-1 · The weapon block is over-stuffed at 1280×720 and breaks its own text** — severity **high**
`#hud-weapon` is 260 × 237 at `x 1008, y 472`. Inside it, at this width (`crop-weapon.png`):

* `#weapon-name` **"VX-4" wraps to `VX-` / `4`**;
* the fire-mode chip wraps **"AUTO · / B"** onto two lines;
* "ASSAULT RIFLE" wraps to two lines in a two-line column;
* "CONTINUOUS SUPPLY · NO RELOAD" wraps to two lines;
* `#tac-kit` stacks BARRIER / VANGUARD / TORCH on three rows;
* `#throw-row` shows both `FRAG ×20` and `VX-FRAG ×20`, which read as duplicate rows.

The block also occupies the bottom 237 px of the right edge (33 % of screen height) and ends 12 px above the viewport edge, while `#throw-row`'s bottom sits at 697 — i.e. the module is taller than its own three logical groups need, and every group is fighting for the same 260 px.

**H-2 · `--hud-faint` metadata fails contrast against its own panel** — severity **high (accessibility)**
Measured on the objective panel (`hud-1280.png`, median backdrop `rgb(19,24,24)`):

| Token | Composited value | Contrast vs panel | Used by |
|---|---|---|---|
| `--hud-faint` = `.25` | `rgba(207,227,216,.25)` | **1.98:1** | `KM/H` label, `.tl-foot`, tacmap button captions |
| `--hud-dim` = `.55` | `rgba(207,227,216,.55)` | 4.83:1 | secondary labels |
| full `--text` | `rgb(207,227,216)` | 13.34:1 | primary values |
| `#obj-meta` `#7D9084` | — | 5.29:1 (**contrast fine, size not**) | 9 px kicker |

`css/base.css:19–20` documents `--text-faint #7d9084` as "~4.9:1 on --panel" — the *opaque* token is fine; the **alpha-reduced** `--hud-faint` used all over the HUD is not. 1.98:1 is below both the 3:1 large-text and 4.5:1 body floors.

**H-3 · Two HUD groups draw text straight onto the scene with no scrim** — severity **high (accessibility)**
`#hud-vitals` (`css/hud.css:407`) and `#compass-wrap` (`css/hud.css:29`) have no background; only `.bar-outer` bars do. Computed contrast of `--text-dim` / `--hud-dim` text over typical scene backdrops:

| Backdrop | `--hud-dim .55` | `--hud-faint .25` | full `--text` |
|---|---|---|---|
| dark scene `(26,30,32)` | 4.70:1 | 2.00:1 | 12.5:1 |
| mid-grey `(120,124,120)` | **1.99:1** | **1.39:1** | 3.16:1 |
| bright daylight `(190,193,188)` | **1.19:1** | **1.08:1** | **1.35:1** |

In WHITE MODE (daylight) the compass and the vitals labels are effectively unreadable, and even full-strength text is at 1.35:1. The two panels that *do* have scrims (`#hud-objective`, `#hud-weapon`, both `rgba(14,18,21,.72)`) are unaffected.

**H-4 · Smallest live text is 9 px and there are 7 sub-11 px nodes on desktop, 27 on mobile** — severity **medium**
Desktop: `#obj-meta` 9 px `#7D9084`; the `KM/H` readout 9 px; `.tl-foot` 10 px; tacmap button captions 10 px. Mobile doubles the count to 27 per orientation. The project's own token comment forbids this ("NEVER below 11.5px"); `#obj-meta` is the worst offender because it is the first thing read in the objective module.

**H-5 · Two notification systems with different authority and no severity model** — severity **medium**

| | `ui.toast()` banner | `ui.toastBrief()` note |
|---|---|---|
| Element | `#toast` (`js/ui.js:315`) | `#subtitle-line` (`js/ui.js:1703`) |
| Position | top-centre, 564,96 153×59 | bottom-centre, 570,599 139×35 |
| Duration | 3.2 s fixed | per message, 1 s minimum hold |
| Queue | **none — second call overwrites the first** | 2-deep, de-duplicated |
| Call sites | **37** | **60** |
| Tag | label supplied by caller | **always `[BRIEF]`** |

Measured overwrite: `toast('ALPHA', …)` then `toast('BETA', …)` 300 ms later leaves only `BETA`; the first message is lost (`notify-audit.json` → `firstLost: true`). With 12 of the 37 call sites in `js/missions.js` alone, two mission events landing inside the same 3.2 s window will silently drop one. Meanwhile every one of the 60 brief messages is prefixed `[BRIEF]`, whether it is `KNOCKED DOWN`, `FULLSCREEN UNAVAILABLE` or `CLICK TO RE-CAPTURE MOUSE` — the tag carries no severity signal.

**H-6 · Training-range objective is not represented in the objectives model** — severity **medium**
The HUD module shows `TRAINING RANGE / TRAINING / WEAPONS TRAINING` with a hint line (`crop-objective.png`), but pause → `MISSION OBJECTIVES` renders a single row reading **"NO ACTIVE OPERATION"** (`pause-objectives-1280.png`). The two presentations of "what am I doing" disagree in the same session.

**H-7 · `HUD OVERALL SCALE` scales only the compass** — severity **medium (misleading control)**
`hudScale` 1 → 1.5 sets `--hud-scale` and is live, but measured rects move only for `#compass` (340 → 510 px wide) and for the `scale` property of `#alert-chip` and `#veh-hud` (both hidden on foot, so unverifiable live). `#hud-vitals`, `#hud-weapon`, `#hud-objective`, `#tac-kit`, `#throw-row` are **byte-identical at 0.8, 1.0 and 1.5**. A control labelled "overall" that moves one element out of seven is a defect in either the wiring or the label.

**H-8 · `largeText` is applied to some HUD text only** — severity **low**
Settings rows 11 → 13 px, `#obj-text` 12.5 → 14, `#obj-sub` 11.5 → 12.5, vitals 11.5 → 12.5 — while `#weapon-name` stays 15 px and `#ammo-mag` 26 px (large by design). Partial coverage is defensible for display numerals but is undocumented and leaves `H-1`'s wrapping untouched.

### 4.2 What already works (protect)

* Panel scrims, 12 px gutters and a consistent micro-type grid on `#hud-objective` / `#hud-weapon`.
* Objective hierarchy is real (kicker → accent state → bold title → wrapped hint) and survives wrapping.
* Notification de-duplication and the 1 s minimum hold for the brief line; identical messages extend rather than re-draw.
* `highContrast` is genuinely live on DOM tokens (`--hud-dim .55 → .92`, `--hud-faint .25 → .6`, contrast 1.98 → 5.51).
* Subtitles correctly disappear when disabled.

### 4.3 Subjective opportunities

* The accent-coloured middle line (`TRAINING`) repeats the kicker (`TRAINING RANGE`) — three labels for one fact.
* `300 /0 Σ 300` is a legible but cryptic reserve notation; arrow glyphs would read faster.

---

## 5. Area 3 — Settings & accessibility

### 5.1 Inventory

48 setting rows across five tabs — GAMEPLAY 15, GRAPHICS 3, AUDIO 6, CONTROLS 13, DISPLAY & ACCESSIBILITY 11 (`settings-tabs-audit.json`). The panel is 860 px wide, 810 px tall at a 900 px viewport; every pane fits without internal scrolling (display pane bottom 885 of 900).

### 5.2 Confirmed defects

**S-1 · The Platform Renderer line is a hardcoded lie** — severity **high (trust)**
`index.html:462` ships the literal text `WebGL 2.0 (HARDWARE ACCELERATED)`. No JS ever updates `#status-gl-info` (grep: single occurrence, in HTML). Measured under SwiftShader, the panel still claims hardware acceleration. Because `index.html` is frozen, the fix must be a JS write from `js/ui.js` (read `renderer.getContext().getParameter(...)`, fall back honestly) — which is allowed and cheap.

**S-2 · The Graphics legend does not describe the runtime** — severity **medium**
`#status-shadow-info` says "HIGH = 2048px CASCADED · MED = 1536px MOON", but shadow map size is the fixed 1024 from `js/v20/visual-polish.js:58` (`js/v20/world.js:135`), overridable only by the `?shadowMap=` URL parameter — never by the setting. Measured across `quality = low|medium|high`: particle budget 0.4 / 0.6 / 1.0 changes, canvas stays 768×432, `_prScale` stays 0.6, shadow tier unchanged. `quality` also only moves the DPR cap (`js/game.js:489–495`), which does not bind at dpr 1.

**S-3 · `PERFORMANCE MODE` cannot turn antialiasing off without a reload** — severity **medium**
`antialias: !this.settings.perfMode` is read once at renderer construction (`js/game.js:271`). Toggling at runtime changes the particle budget (0.35), flashlight quality and dynres, but not AA — with no "restart required" hint anywhere in the UI.

**S-4 · Range inputs are 3 px tall** — severity **medium (usability)**
`#set-fov` and `#set-minimap-opacity` measure 400 × **3** px (track only; the thumb paints larger). Hit-testing a 3 px band is error-prone with a mouse and unreliable on touch. Checkboxes are 16 × 16. Selects and buttons are 44–47 px and fine.

**S-5 · `HIGH CONTRAST` does not reach canvas-rendered UI** — severity **medium**
`contrast-high` appears only in CSS/`ui.js`; `js/tacmap.js` has no reference to it and draws from a hardcoded `MAP_STYLE` palette. So the setting rescues DOM text but leaves the minimap and the tactical map exactly as they were — the two surfaces where a low-vision user most needs it.

**S-6 · Two settings overflow laterally on mobile portrait** — severity **low**
Two elements exceed the 390 px width in the settings pane (`mobile-audit.json`); no horizontal scroller is offered, so their right edge is simply cut.

### 5.3 Settings → runtime matrix (measured, not inferred)

| Setting | Live? | Evidence |
|---|---|---|
| `highContrast` | **yes** | `--hud-dim .55→.92`, `--hud-faint .25→.6`; contrast 1.98 → 5.51 |
| `largeText` | **partial** | setting rows 11→13 px, obj 12.5→14; not on all HUD nodes (H-8) |
| `reduceMotion` | yes (CSS) | class-driven; no JS animation found on the audited paths |
| `subtitles` / `toastBrief` | **yes** | `#subtitle-line` suppressed when off |
| `hudScale` | **partial** | compass only (H-7) |
| `minimapOn` | **yes** | `display: none` ↔ `block`, size restored (148 px) |
| `minimapSize` | **yes** | s 110 / m 148 / l 190 px |
| `minimapOpacity` | **yes** | 0.3 applied and restored |
| `musicVolume` | **yes** | 0.05 → peak 0.015 (from 0.094) |
| `sfxVolume` | **yes** | 0.10 → peak 0.081 (from 1.104) |
| `master` | **yes** | 1.0 → 1.104 peak / 86 clipped; 0.25 → 0.323 |
| `quality` | **partial** | particle budget + DPR cap only; not shadows (S-2) |
| `perfMode` | **partial** | AA needs reload (S-3) |
| `fullscreen`, `fov`, `vibration`, `invertY`, `autoSprint`, `autoFire`, `lookSens`, `adsKey`, `mobileHud*` | yes | per source audit, unchanged from Phase 3 |
| `aimAssist` | **no — dead** | present in UI, no consumer on the audited paths |

### 5.4 What already works (protect)

* **All 47 form controls have a `<label for>`** (`settings-tabs-audit.json`: 47 / 47) and **every control shows a real `:focus-visible` ring** — `solid 2px rgb(240,201,120)` on checkboxes, ranges, selects, buttons and shell controls, confirmed by keyboard `Tab`, not synthetic `.focus()`. The earlier "no focus ring" reading was wrong.
* Disabled styling (opacity .45, `cursor: not-allowed`), `aria-pressed` on toggles, `role="tablist"` / `role="tabpanel"` / `aria-selected` on the tab bar, `aria-live` on 11 regions.
* Tab panes switch correctly and each pane fits at 900 px; only one pane is mounted visible at a time.
* Screen-reader-friendly heading focus on screen change.

### 5.5 Subjective opportunities

* `HUD OVERALL SCALE` and the mobile-HUD toggles live under **CONTROLS**, while the minimap and text options live under **DISPLAY & ACCESSIBILITY**; the split is not obvious.
* The right-hand description column wraps to two lines on half the rows ("FLIP VERTICAL CAMERA AXIS", "TARGET TRACKING MAGNETISM"), which looks accidental next to the single-line rows; a wider description column or shorter copy would even it out.

---

## 6. Area 4 — Tactical map & overlays

### 6.1 Confirmed defects

**T-1 · At the default view the map is a postage stamp surrounded by empty space** — severity **high**
Open state at 1280×720: canvas 1280×720, 182 DOM nodes, "ZOOM 0.06×", FIT mode. The site and its two labels occupy roughly **266 × 163 px** in the centre of the screen; the entire lit area of the map is **8,655 px ≈ 0.94 % of the viewport** (`tacmap-1280.png`, pixel count). Meanwhile the legend occupies `y ≈ 500–700` — **28 % of screen height** — in four columns of 9–10 px text. The information the player opened the map for is the smallest thing on it.

**T-2 · Objective label is drawn twice per site** — severity **low**
"SEARCH VEHICLE STORAGE" is rendered above *and* below the same marker (`tacmap-1280.png`), doubling label noise at the exact zoom where labels already collide.

**T-3 · Scale bar overlaps the map's top divider** — severity **low**
The "500 m" caption sits on the horizontal rule at `y ≈ 147` (the bar's own line and the panel divider are 2 px apart).

**T-4 · Legend text is 9–10 px** — severity **medium (accessibility)**
Same token-floor problem as H-4, but on the surface where the player is *decoding a legend*, i.e. the one place small type is least acceptable. `tiny: 5` nodes at desktop; mobile buttons are correctly 44 px.

**T-5 · Pause → MISSION OBJECTIVES opens a nearly empty panel in training** — severity **low (consistency)**
One row, "NO ACTIVE OPERATION", and a `BACK TO PAUSE` button; see H-6 for the root inconsistency.

### 6.2 What already works (protect)

* Full-screen layout with a coherent toolbar (zoom −/+ with a readout, RESET, ME, OBJECTIVE, FOLLOW, ROT, ROUTE, LAYERS, VIEW, FLOAT, CLOSE) — 12 controls, all ≥ 44 px on mobile.
* 44-item legend is grouped by category with consistent swatch grammar.
* Keyboard/wheel affordances are stated in the hint line (`M / ESC — CLOSE · DRAG — PAN · WHEEL — ZOOM · FIT — WHOLE AREA`).
* Pan/zoom state is not lost when the map is reopened in the audited path; floating minimap toggle exists.
* Overlays (objective block, banner, subtitle line, vignette, pause panel) do not overlap each other at 1280×720.

### 6.3 Subjective opportunities

* A default zoom that fits the *site* rather than "the whole area" would make the map useful on first open; "FIT — WHOLE AREA" could remain one click away.
* The top-right control cluster has four rows of near-equal weight; a single "view options" group would calm it.
* Legend could collapse to icon + name with a "details" expansion.

---

## 7. Area 5 — Audio presentation

### 7.1 Confirmed defects

**A-1 · The mix clips under overlap because there is no limiter** — severity **high**
Measured at the master bus with music and ambience silenced:

| Case | Peak | RMS | Clipped samples (≥ 1.0) |
|---|---|---|---|
| single `vx4` shot | 0.584 | 0.042 | 0 |
| single `p9` shot | 0.835 | — | 0 |
| **single `mr7` shot** | **1.092** | — | **18** |
| **10 × `vx4` (0.35 s apart)** | **5.48** | 0.427 | **4,072** |
| **heavy mix** (8-shot burst + 2 return shots + explosion) | **5.29** | — | **3,170** |
| realistic 5-cue combat mix | 0.168 | — | 0 |

`mr7` clips on its **own**, before any overlap — i.e. one weapon is over-normalised at source. Ten rounds of the primary at a plausible rate peak at **5.5× full scale**; the graph has no `DynamicsCompressorNode` to catch it, only the browser's implicit clamp (harsh distortion, not a graceful limit). This is the single most consequential audio finding, and it is fully confirmed by measurement plus a source read.

**A-2 · Per-cue loudness is inverted in places** — severity **medium**
`explosion` peaks at **0.161** while `vx4` peaks at 0.584 and `p9` at 0.835 — the explosion is roughly **5× quieter than a rifle shot** at the same bus. Whatever the design intent, the loudest events in the world are the quietest in the mix.

**A-3 · Distance attenuation goes nearly flat past 5 m** — severity **medium**
Sources placed on the listener plane (listener at `0, 20.03, 0`):

| Distance | 1 m | 2 m | 5 m | 10 m | 20 m | 40 m | 80 m |
|---|---|---|---|---|---|---|---|
| Peak | 0.987 | 0.476 | 0.140 | 0.080 | 0.061 | 0.024 | 0.020 |

≈ −34 dB end to end, but only **−17 dB between 5 m and 80 m** (an 8× distance change an order of magnitude beyond `refDistance 1.5`). Nearby cues are crisp; distant gunfire barely changes over 75 m, so "far" is conveyed mostly by level loss in the last octave of distance. First-person reference cue: 0.871.

**A-4 · Suppression filter is on the master bus** — severity **low**
`suppFilter` sits between `master` and destination (`js/audio.js:55–61`), so a low-pass "being shot at" tint also colours music, ambience and the UI. Whether that is intended is a design question, but the node placement is inconsistent with the otherwise clean bus separation (`musicBus` deliberately does not share `sfxBus`).

**A-5 · UI cues are untracked and loops share the shot cap** — severity **low**
`MAX_VOICES = 40` is shared by one-shots and loops; UI confirm/hover cues bypass voice accounting entirely (`js/game.js:930–940`, `js/ui.js:2241` etc.). Under the 200-shot stress ceiling from Phase 3 this returned to 0 voices cleanly, so no leak was observed — the risk is untracked peaks, not a leak.

**A-6 · Ambience bed is very quiet relative to SFX** — severity **low/observation**
Music peak 0.094; music + wind + ambience together 0.095 / RMS 0.017, with `musicBus` at 0.45. Ducking works (0.99 → 0.602 on a shot, recovering to 0.99), but the bed sits ~10 dB below a single rifle shot before any overlap — the world can go silent-feeling between shots.

### 7.2 What already works (protect)

* Clean bus topology with a separate music duck node; music never shares the SFX bus.
* Volume settings are genuinely wired (master / sfx / ambience / music all verified by A/B measurement).
* HRTF panners, `inverse` model, `refDistance 1.5`, `rolloff 1.3`, `maxDistance 110` for occlusion-free spatial cues.
* Reverb send from `sfxBus` via a convolver, independent of music.
* Voice ceiling returns to 0 after stress; no voice leak, no orphaned nodes.
* Audio starts suspended on desktop until a gesture (correct autoplay policy) and running on mobile after the first tap.

### 7.3 Subjective / unverified

* Timbre, punch, reverb size and HRTF quality are **not assessed** (software-rendered sandbox, no speakers) and must not be claimed.
* Real-world headphone latency, spatialisation accuracy and "does it feel like the bullet came from the left" need a human on hardware.

---

## 8. Confirmed vs subjective — one-table summary

| ID | Area | Defect | Sev | Evidence |
|---|---|---|---|---|
| H-1 | HUD | weapon block wraps/mis-lays out at 1280×720 | high | `crop-weapon.png`, rects |
| H-2 | HUD | `--hud-faint` 1.98:1 | high | computed contrast |
| H-3 | HUD | vitals/compass text on scene, 1.19:1 in daylight | high | computed contrast |
| A-1 | Audio | no limiter; 5.48 peak / 4,072 clipped on overlap | high | `audio-audit*.json`, source |
| T-1 | Tacmap | site is 0.94 % of viewport at default zoom | high | pixel count, screenshot |
| S-1 | Settings | "HARDWARE ACCELERATED" hardcoded | high | `index.html:462` |
| M-6 | Menu | wallpaper ghost text on every screen | medium | screenshots |
| M-1 | Menu | `Esc` never returns from a sub-screen | medium | `afterEsc` probe |
| M-2 | Menu | pause panel 700 px — footer clipped at 720p | medium | `pause-menu-1280.png` |
| M-7 | Menu | mobile menu overflows; 12 sub-44 px rows in landscape | medium | `mobile-audit.json` |
| H-4 | HUD | 9 px kicker, 7 sub-11 px nodes desktop / 27 mobile | medium | rect scan |
| H-5 | Notifications | banner has no queue (37 sites); `[BRIEF]` for all 60 | medium | `notify-audit.json` |
| H-6 | HUD | range objective vs "NO ACTIVE OPERATION" | medium | two screenshots |
| H-7 | HUD | `hudScale` moves compass only | medium | `settings-recheck.json` |
| S-2 | Settings | shadow legend ≠ 1024 px runtime | medium | source + measurements |
| S-3 | Settings | `perfMode` AA needs reload | medium | `js/game.js:271` |
| S-4 | Settings | 3 px slider hit area | medium | rects |
| S-5 | Settings | high contrast skips canvas minimap/tacmap | medium | `js/tacmap.js` |
| A-2 | Audio | explosion 5× quieter than a rifle | medium | peaks |
| A-3 | Audio | flat attenuation 5–80 m | medium | distance sweep |
| T-4 | Tacmap | 9–10 px legend | medium | rect scan |
| M-3 | Menu | 4 `.lm-tag` clipped at right edge | low | `menu-audit.json` |
| M-4 | Menu | 30 × 30 carousel arrows | low | rects |
| M-5 | Menu | 16 nodes at 8.5–9.5 px | low | rects |
| H-8 | HUD | `largeText` coverage partial | low | measurements |
| S-6 | Settings | 2 mobile lateral overflows | low | `mobile-audit.json` |
| A-4 | Audio | suppression filter tints music/UI | low | `js/audio.js:55` |
| A-5 | Audio | UI cues untracked; loops share cap | low | source |
| A-6 | Audio | bed ~10 dB below one shot | low | peaks |
| T-2 | Tacmap | duplicate objective label | low | screenshot |
| T-3 | Tacmap | scale bar on divider line | low | screenshot |
| T-5 | Overlays | empty objectives panel in training | low | screenshot |

**Not defects (corrected during this assessment, do not "fix"):** minimap `size`/`opacity`/`on-off` are fully live; every settings control has a `:focus-visible` ring and a `label for`; HUD panels have no overlaps at 1280×720; music ducking and volume routing work; no audio voice leak.

**Subjective opportunities only:** menu grouping, `DEPLOY`/`ALL OPERATIONS` overlap, objective kicker/state duplication, reserve notation, tacmap default zoom choice and toolbar grouping, settings-tab information architecture, description-column wrapping.

---

## 9. Priorities

**P0 — must be right before anything else is called "polished"**
1. **A-1** limiter/headroom (audio clipping is a correctness bug, not a taste issue).
2. **H-1** weapon-block layout at 1280×720 (the most visible broken UI in the game).
3. **H-2 / H-3** HUD contrast floors (accessibility, and cheap: token + scrim changes in `css/hud.css`).
4. **S-1** the false platform claim (trust; one JS line).

**P1 — clear, low-risk wins**
5. **M-1** `Esc` back-navigation, **M-2** pause-panel fit.
6. **H-5** notification queue for the banner + a severity tag vocabulary for the brief line.
7. **H-7** finish or relabel `hudScale`; **S-4** slider hit areas.
8. **T-1** default tacmap framing; **T-4** legend type size.
9. **A-2 / A-3** cue normalisation and distance curve.

**P2 — polish**
10. **M-3 / M-4 / M-5**, **H-4**, **H-8**, **S-2 / S-3 / S-5 / S-6**, **T-2 / T-3 / T-5**, **A-4 / A-5 / A-6**.
11. **M-6** wallpaper ghost text (biggest visual win per unit risk, but touches the shell's core visual identity — needs a decision, see §12).

---

## 10. Risks and constraints

| # | Risk | Mitigation |
|---|---|---|
| R-1 | **`index.html` is frozen** (byte-identity test). Most "add a class/label" fixes are impossible; everything must land in `css/*.css`, `js/ui.js`, `js/game.js`, `js/tacmap.js`, `js/audio.js`. | Every proposed group was designed against the frozen markup. Where markup would help (S-1, H-1) the JS-side equivalent exists. |
| R-2 | **Tests must not be weakened or bypassed.** | All groups keep the 59-test suite green; audio work adds no new dependency. |
| R-3 | **A limiter changes the whole mix's character**, not just clipping. | Insert after `master`; tune to be inaudible below ~−6 dBFS; A/B against the current single-shot peaks (0.584 / 0.835 / 1.092) so only the overlap cases change. |
| R-4 | **No hardware FPS in the sandbox.** Any HUD/layout work cannot be validated for frame cost here. | Keep changes DOM/CSS-only where possible, re-measure draw calls/triangles against the 794 / 255,445 baseline, and state explicitly that frame time needs a hardware pass. |
| R-5 | **H-1 touching the weapon block risks Phase 3's accepted HUD work.** | Constrain to `css/hud.css` typography/width rules; re-run the HUD rect matrix and the overlap check; keep `#weapon-heading` markup untouched. |
| R-6 | **No subjective audio claims.** A limiter that measures well can still sound wrong. | Ship with measurement evidence and an explicit "needs a listening pass" note. |
| R-7 | **Phase 1/2/3 must stay intact.** | Reuse the existing preservation test run + a spot check of the protected byte-identity list after each group. |
| R-8 | Tacmap default-zoom change alters a screen Phase 3 may reference in docs. | Keep "FIT — WHOLE AREA" available; store the new default as a named view rather than changing the underlying scale maths. |

---

## 11. Proposed implementation groups

Each group is scoped to be independently reviewable, independently revertible, and verifiable with the existing evidence harness.

**G1 — Audio headroom and normalisation** (`js/audio.js`, `js/music.js`)
* Insert a compressor/limiter after `master` (pre-`suppFilter`), tune so single-shot peaks are unchanged and only summed overlap is contained.
* Re-normalise the over-hot source (`mr7` at 1.092) and rebalance the explosion up.
* Reshape the distance curve so 5→80 m keeps falling.
* Acceptance: 10× `vx4` peak < 1.0 with **0** clipped samples; single-shot peaks within ±1 dB of today; all volume settings still A/B correctly; `npm test` green.

**G2 — Weapon-block layout fix** (`css/hud.css` only)
* Give the name/fire-mode/class row a wrapping-safe grid; stop `VX-4` and `AUTO · B` from breaking mid-token; reclaim height so the three groups no longer crowd 237 px; keep `#throw-row` clear of the 12 px bottom gutter.
* Acceptance: at 1280×720 and 1600×900, no string wraps inside a chip, block height reduced, no HUD overlap, `#tac-kit`/`#throw-row` still children-only relationships in the overlap matrix.

**G3 — HUD contrast and type floors** (`css/hud.css`, tokens in `css/base.css`)
* Raise `--hud-faint` to a ≥ 3:1 composite, add scrims (or text shadows) for `#hud-vitals` and `#compass-wrap`, lift `#obj-meta` off 9 px.
* Acceptance: computed contrast ≥ 4.5:1 for body, ≥ 3:1 for metadata at every audited backdrop; no sub-11 px node on desktop; `highContrast` still reaches 11.4:1.

**G4 — Notification system** (`js/ui.js`, call sites in `js/game.js`, `js/missions.js`, `js/world.js`, `js/v20/*`)
* Queue (max 2–3) for `ui.toast()` instead of overwrite; introduce a small tag vocabulary (BRIEF / ALERT / SYSTEM / OBJECTIVE) defaulting to today's `BRIEF` so nothing regresses.
* Acceptance: two back-to-back banners both render; measured queue behaviour at 60 fps (hardware or throttled run); no message lost in a 3-event burst.

**G5 — Settings truthfulness and control ergonomics** (`js/ui.js`, `js/game.js`, `js/tacmap.js`)
* Write a real renderer string into `#status-gl-info`; correct the shadow/quality legend; add a "takes effect after reload" note for `perfMode`; widen slider hit areas; make `highContrast` reach the canvas palettes in `js/tacmap.js`; either complete `hudScale` for all HUD groups or relabel it to what it does.
* Acceptance: panel text matches measured runtime behaviour; sliders ≥ 24 px hit height; high-contrast changes minimap/tacmap pixels too (pixel-diff proof).

**G6 — Navigation and menu finish** (`js/ui.js`, `css/menu.css`, `css/shell.css`)
* `Esc` returns from any menu sub-screen; pause panel fits 720-tall viewports with its footer visible (or scrolls); menu `.lm-tag` truncation; carousel arrows to 44 px; mobile landscape menu row heights.
* Acceptance: `Esc` from all 10 sub-screens lands on the menu; pause panel bottom ≤ viewport with footer fully visible at 1280×720 and 1280×600; 0 lateral overflow; 0 sub-44 px menu tap targets in either orientation.

**G7 (optional, decision needed) — Tacmap legibility** (`js/tacmap.js`, `css/hud.css`)
* Default framing that fits the site; legend type up; single label per site; scale bar off the divider.
* Acceptance: site occupies ≥ 25 % of map width at default zoom; legend ≥ 11 px; no duplicate labels.

**Ordering recommendation:** G1 → G2 → G3 → G5 → G4 → G6 → G7. Audio first (correctness), then the two visible HUD defects, then truthfulness, then behaviour, then chrome.

---

## 12. Decisions needed before implementation

1. **Limiter character** — hard safety limiter only, or gentle bus compression that also glues the mix? (Affects R-3.)
2. **`hudScale`** — finish the wiring across all HUD groups, or relabel it "COMPASS SCALE"? Finishing is more work but matches the label players see.
3. **`perfMode`** — add a "restart required" hint, or accept the silent partial application?
4. **M-6 wallpaper ghost text** — leave the art untouched (accept the bleed on sub-screens), or add a scrim/vignette layer in CSS to suppress it behind panels? (No asset changes proposed, which keeps R-1 safe.)
5. **Tacmap default zoom** — site-fit as default with "FIT — WHOLE AREA" retained, or leave framing alone and only fix legend type?
6. **Scope of G7** — include in Phase 4 or defer?

---

## 13. Approval checklist

- [ ] Area findings accepted as written (including the three corrections in §1.4 / §8 "not defects").
- [ ] Priority order accepted (P0: A-1, H-1, H-2/H-3, S-1).
- [ ] Groups G1–G6 approved, G7 in or out.
- [ ] Decisions in §12 answered.
- [ ] Implementation authorised — on approval I start with **G1**, then G2, re-running `npm test` and the evidence harness after each group.

**No code has been changed. Awaiting approval.**
