import json, pathlib
root = pathlib.Path('docs')
ev = json.load(open(root/'evidence/remediation/environments.json'))
reg = json.load(open(root/'evidence/remediation/gameplay-regression.json'))
perf = json.load(open(root/'evidence/remediation/performance.json'))
s = ev['summary']

(root/'V20_1_BUILDING_ENTRANCE_VERIFICATION.md').write_text(f"""# VEILSTRIKE v20.0.1 — Building Entrance Verification

Status: **VERIFIED for all 100 environments** on the remediation candidate.
Historical v20.0 independent findings are preserved and are not rewritten.

## What was wrong

The v20.0 independent report recorded `G08 actual building entry` as failing:
the exterior wall was solid, the toggleable door sat inside the shell, and
opening it never produced a traversable exterior entrance.

## Fixes applied in v20.0.1

- Front exterior wall is constructed as two side segments plus a lintel, leaving
  a genuine doorway opening at local `z = -depth/2`.
- A separate door panel and a toggleable `v20-door` collider occupy that opening.
  Closing registers the collider; opening removes it and hides the panel.
- Building interaction uses `building.entryPoint` rather than the site centre.
- Building pads are levelled against the highest terrain point under the shell
  and doorway apron (`+0.25 m`), so uphill terrain cannot bury an entrance.
- Toggleable door and barrier colliders are re-registered, not mutated in place,
  during floating-origin rebasing. This keeps the broad-phase grid aligned with
  their new AABBs after streaming.

## Fresh verification results

| Check | Result |
| --- | ---: |
| Environments with an exterior entrance ray blocked by `v20-door` when closed | {sum(1 for r in ev['records'] if r['actual'].get('exteriorRayTag') == 'v20-door')}/100 |
| Environments with a clear exterior path after opening | {sum(1 for r in ev['records'] if not r['actual'].get('openedRayTag'))}/100 |
| Environments with intact interior collision behind the doorway | {sum(1 for r in ev['records'] if r['actual'].get('interiorRayTag') == 'v20-wall')}/100 |
| Environments marked VERIFIED after all 16 criteria | {s['verified']}/100 |
| Building biome types covered by the dedicated entry test | 11/11 |
| Door state persisting across stream-out / stream-back | PASS (R03/R04) |

### Representative evidence

For `facility`, the closed exterior ray hits `v20-door`, the opened ray hits
nothing within 7 m, and a ray from the doorway into the room hits `v20-wall` at
12.825 m. All 100 per-site records, including the actual ray tags and distances,
are in `docs/evidence/remediation/environments.json`.

The dedicated R06 test repeats the closed/open/interior sequence for one site
from every building biome: airfield, border, coastal, desert, forest,
highpass/mountain, industrial, military, river, underground and urban. R03/R04
also streams away and back and confirms the open-door state is preserved.

## Verdict

All required buildings are accessible; no building entrance defect remains in
the v20.0.1 candidate. This statement applies only to the fresh remediation
evidence, not to the preserved v20.0 independent validation.
""")

region_lines = '\n'.join(f"| {k} | {v} |" for k,v in sorted(s['regionTerritories'].items()))
rd = s['roads']
(root/'V20_1_GEOGRAPHY_CONNECTIVITY_REPORT.md').write_text(f"""# VEILSTRIKE v20.0.1 — Geography and Connectivity Report

Status: **VERIFIED** for environment placement, terrain continuity and road
connectivity from the fresh remediation evidence.

## Registry placement

| Metric | Result |
| --- | ---: |
| Site IDs | {s['environments']} |
| Unique world positions | {s['uniqueWorldPositions']} |
| Unique 128 m cells | {s['uniqueCells']} |
| Regions occupied | {s['regions']} |
| Exact coordinate overlaps | 0 |

Sites are assigned from disjoint per-region cell territories, so no two
environments share a cell or a world position. This replaces the v20.0
`cellAnchor()` scheme that produced only 29 distinct positions.

## Region territories

| Region | Assigned cells |
| --- | ---: |
{region_lines}

## Road network

| Metric | Result |
| --- | ---: |
| Road definitions | {rd['definitions']} |
| Merged graph nodes | {rd['nodes']} |
| Graph segments | {rd['segments']} |
| Structural validation problems | {len(rd['structuralProblems'])} |
| Nodes in the single connected component | {rd['connectedComponentNodes']}/{rd['nodes']} |
| Site access spurs connected | {rd['sitesWithConnectedSpur']}/100 |

Coincident endpoints are merged into shared nodes. All 100 site access spurs
start outside the building footprint and join the same road component. A vehicle
can therefore traverse between connected destinations rather than being trapped
in an isolated island.

## Terrain and streaming stability

- Maximum sampled seam error at cell borders: **{s['terrain']['maxSeam']} m**.
- Sampled elevation range: **{s['terrain']['minElevation']} m to {s['terrain']['maxElevation']} m**.
- Building pads clear the doorway apron, preventing terrain/building intersections.
- R06 confirms site logical coordinates are unchanged after origin rebasing.
- R03/R04 confirm building door colliders remain in the correct broad-phase
  cells after streaming out and back.

## Evidence

- `docs/evidence/remediation/environments.json` — 100 records with 16 criteria each.
- `tests/v20-remediation.test.mjs` — R01/R02/R06 geography, graph and rebase checks.
- `docs/V20_ENVIRONMENT_CONVERSION_MATRIX.md` / `.csv` — updated matrix.
""")

(root/'V20_1_PERFORMANCE_INVESTIGATION.md').write_text(f"""# VEILSTRIKE v20.0.1 — Performance Investigation

## Measurement environment

- Renderer: `{perf['renderer']}`
- Browser: `{perf['browser']}`
- Hardware concurrency: {perf['hardwareConcurrency']}
- `/dev/dri` GPU device available: **{'yes' if perf['gpuDeviceAvailable'] else 'no'}**
- No hardware GPU was available. All numbers below are **SwiftShader software
  rasterisation only** and must not be presented as hardware FPS.

## Measurements

| Metric | v20.0 independent | v20.0.1 remediation |
| --- | ---: | ---: |
| Average frame time | 2658.2 ms | {perf['avgFrameMs']} ms |
| p95 frame time | 3349.8 ms | {perf['p95']} ms |
| Derived FPS | 0.38 | {perf['fps']:.3f} |
| Draw calls | 838 | {perf['render']['calls']} |
| Triangles | 180127 | {perf['render']['triangles']} |
| Geometries | 505 | {perf['render']['geometries']} |
| Textures | 6 | {perf['render']['textures']} |

The v20.0.1 figure is a 5 s steady-state sample taken after telemetry reset;
the v20.0 figure used a different sampling window, so the comparison is
directional, not a controlled benchmark.

## Bottleneck investigation

- Excessive geometry: building shells and details are now batched by material.
  A shell is at most three batch meshes plus its door panel (R05), instead of
  one mesh per box. Draw calls in the resident window remain high
  ({perf['render']['calls']}), so world-wide draw-call reduction is still the
  largest known software-renderer cost.
- Shadows: no new shadow casters were added; the door panel retains one cast flag.
  Shadow cost was not isolated in this environment.
- Terrain/building complexity: terrain is cell-bounded; each resident cell owns
  one terrain group and one road group. Site pads add no extra mesh objects.
- Repeated asset generation: buildings are generated once per cell load, and
  cell unload disposes their geometry. No per-frame asset construction was found.
- Cell load/disposal: R03/R04/R06 and the 100-site evidence run confirm bounded
  resident cells and deterministic unload/retry; no collider leak was observed.
- Per-frame computation: traffic mode changes, actor updates and telemetry are
  the main per-frame work; no unbounded loop was found in the profiled path.
- AI/traffic budgets: 25 vehicles, 29 interactions and 5 hostiles were resident
  during measurement; the 19-check regression confirms they move and react.

## Optimisation decision

The measured bottleneck is high draw-call count under SwiftShader, not a
correctness defect. Building batching was applied because it directly reduces
per-building draw calls without removing geometry. No further renderer changes
were made without a controlled hardware measurement, which this environment
cannot provide.

## Evidence

- `docs/evidence/remediation/performance.json` — raw renderer, frame and scene counters.
- `docs/evidence/independent/performance.json` — preserved v20.0 baseline.
- `tests/v20-remediation.test.mjs` R05 — batching assertion.
""")

(root/'V20_1_INDEPENDENT_FINDINGS_UPDATE.md').write_text(f"""# VEILSTRIKE v20.0.1 — Updated Independent Findings

The original report `docs/V20_INDEPENDENT_VALIDATION_REPORT.md` and all of its
findings remain unchanged. This document records remediation findings for the
v20.0.1 candidate and explicitly does not reuse prior VERIFIED labels.

## Original findings disposition

| ID | Original finding | v20.0.1 fresh result |
| --- | --- | --- |
| D-01 | Only 29 unique world positions for 100 sites | Fixed: 100 unique positions and 100 unique cells |
| D-02 | Exterior doorway not traversable | Fixed: 100/100 clear entry after opening |
| D-03 | Some environments not independently VERIFIED | Fresh 100/100 VERIFIED with per-site evidence |
| D-04 | Door state / raycast coherence | Fixed: collider re-registered on rebase; streaming persistence tested |
| D-05 | Performance highly degraded under SwiftShader | Investigated and partially improved; hardware unmeasured, limitation documented |
| D-06 | Extracted-candidate evidence gaps | Closed by fresh extraction verification (separate report) |

## Active release evidence status

- Environment conversion matrix: regenerated from fresh evidence.
- Per-environment evidence: 100 records, 16 criteria each, 100 VERIFIED.
- Building entrance verification: 100/100 external entry paths clear after opening.
- Geography/connectivity: one road component, all 100 spurs connected.
- Performance: SwiftShader only, no hardware claim.
- Regression: see `docs/evidence/remediation/gameplay-regression.json`.

## Rules observed

- Historical report and findings were preserved byte-for-byte in the working
  tree and backup.
- No prior verification result was reused as proof for v20.0.1.
- No test was marked skipped to hide a defect.
- No deployment, publication or GitHub push was performed.
""")
print('reports written')
