# BonzAI 3D and Game Engine

## 3D speed and quality benchmark plan

Requested 16 October 2026. Execution began 17 October 2026. The protocol below defines
qualification; measured results and the scope actually exercised are recorded in the execution section.
Do not interpret the full matrix or the 30% target as completed acceptance.
The primary metric is elapsed time from submission to a correct, usable rendered result,
including planning, validation and repairs. Raw tokens per second is a diagnostic, not the
product outcome. Preserve local inference, cross-platform support and construction quality.

### Baseline to capture

Source inspection at `fb58e7d` found:

- The default 3D model is Qwen3.8 27B LOW MTP IQ4_XS; planner and code generator resolve
  the same model. Record the actual resolved filename and hash for every experiment.
- Native MTP uses `draft-mtp` with a configured maximum of two draft tokens and one
  parallel slot. Configuration alone does not prove successful speculation or useful acceptance.
- The loader requests GPU offload, Q8 KV caches, and at most 32K context; it avoids reloading
  an already-running matching model. Record actual runtime allocation and offload.
- Planning allows up to 3,200 output tokens. Initial code generation allows up to 16,384
  tokens, or 8,192 for the reference-image path. These are ceilings, not actual usage.
- Thinking is already disabled for these calls. References are already selected by subject;
  do not assume every Three.js reference is injected or recommend disabling thinking again.
- Runtime recovery can make three repair attempts; structural repair can generate a full
  replacement up to 8,192 tokens. Trace the actual nested attempt sequence and total cost.

Verify these facts against the benchmark revision before running. Relevant code lives in
`src/components/Generative3D.vue`, `src/components/gen3d/generationContract.js`,
`src/components/gen3d/assemblyContract.js`, `src/services/llamaServer.manager.js`,
`src/services/llamaServer.pool.js`, `src/main.js`, and `src/config/modelDefaults.js`.

### Phase 1 — Instrument the complete path

Give each generation one trace ID and each planning, code, review and repair call a child ID.
Measure monotonic durations for queueing, model loading, prompt processing, first token,
decoding, parsing, execution, material loading, first visible frame, construction checks,
visual review, each repair and saving. Distinguish the first preview from final validation.
Separate overlapping intervals so stage totals do not double-count concurrent work.

Record input/output tokens, cached prompt tokens where exposed, context occupancy,
decode tokens/sec, draft tokens proposed/accepted and acceptance ratio, repair counts,
error category, final status, peak process/GPU memory where available, swap delta and
renderer frame time. Mark unavailable counters as unavailable; do not infer acceptance
from the configured draft length. Record whether cancellation and saving work correctly.

Capture OS, CPU/GPU, RAM/VRAM, runtime build/commit, application revision, model hash,
quantization, actual server arguments, sampling parameters, seed and power mode.
Keep prompts, generated code and renders local by default. Export results explicitly.
Do not log secrets or upload user projects for benchmarking.

### Phase 2 — Establish representative fixtures

Freeze a suite of 24 briefs: 12 objects, six levels and six games. Include simple and complex
cases, prompt-only and reference-image inputs, French and English, plus held-out briefs
that are not used while tuning. Each fixture needs explicit dimensions or tolerances where
relevant, required components, material intent, expected behavior and a pass rubric.

Object cases must include the emergency lantern (separated glass/frame, visible emitter,
credible illumination), a chair with supported legs, a hinged container, a fountain,
transparent and reflective objects, and an unfamiliar multi-part object. Level cases cover
interiors, exteriors, correct scale, navigation clearance, repeated assets and lighting.
Game cases cover controls, collision, objectives, restart and completion conditions.
Also exercise a targeted edit, malformed output recovery and saving/reopening a result.

Check geometry visibility, finite transforms, bounds, declared assembly relationships,
shader/runtime errors and required behavior deterministically. Inspect fixed multi-angle
renders and short interaction captures for recognizability, construction, materials,
lighting, fidelity and animation. Reviewers should not see the experimental configuration.
Any automated visual judge is supplementary and must be calibrated against human review.
Nonempty geometry alone is not a successful asset; a running scene alone is not a playable game.

### Phase 3 — Run controlled experiments

Start with six representative fixtures and three paired seeds per configuration. Randomize
configuration order to reduce thermal bias. Then validate finalists on all 24 fixtures with
at least five seeds. Report medians, tail latency, dispersion, failures and confidence intervals;
small samples make p95 estimates provisional. Never omit failed or timed-out runs.

Use separate cold-load and warm-model cohorts. Keep resolution, renderer quality, sampling,
briefs and validation rules constant. Run initially without competing generation work, then
measure a realistic shared-workload cohort separately. Do not interrupt live user jobs.
Pause for thermal or memory pressure and record incomplete trials rather than counting them
as fast successes. Fixed seeds help pairing but do not guarantee identical cross-backend output.

| Experiment | Controlled comparison | Decision evidence |
| --- | --- | --- |
| Native MTP | Off versus draft maximum 2, 3 and 4 | Accepted tokens, verification overhead, total valid-result latency |
| Runtime build | Shipped build versus a compatible candidate | Same models and settings; correctness and all supported OSes |
| Prompt processing | Current references versus tighter task-specific references and stable-prefix caching | Prefill cost, cache hits, lost capabilities |
| Code representation | Current JavaScript versus compact helper calls/validated scene data | Token reduction, construction quality and expressive coverage |
| Repair strategy | Existing recovery versus component-local edits | Repair success, preserved geometry and total retry cost |
| Model choice | Current model versus eligible smaller coding models/quantizations | Valid results per minute, fidelity and memory pressure |
| Planning | Current separate plan versus compact/shared construction specification | Total tokens and first-pass assembly correctness |
| Context/memory | Current allocation versus measured right-sized contexts | No truncation, OOM, swap growth or quality loss |

Change one factor at a time before testing combinations. Confidence thresholds or other
speculation algorithms are later experiments only if supported by the shipped runtime.
Increasing draft length is not presumed beneficial. Keep a measured non-MTP fallback.
Do not reduce token ceilings until actual completion lengths are known: truncation can
increase repairs and make generation slower overall.

### Phase 4 — Pursue substantial improvements

Prioritize by measured share of total time, not by intuition. If decoding dominates, extend
reliable helpers for repeated construction and let the model specify dimensions, components,
materials and relationships compactly. Compile those descriptions deterministically while
retaining an escape hatch for bespoke geometry and gameplay. Helpers need parameter
validation, boundary tests and representative renders; template reuse must not erase variety.

If repairs dominate, classify the most frequent failures and improve construction contracts
or helpers at their source. Patch defective components while preserving stable identifiers,
transforms and unaffected geometry. Keep bounded retries and fail clearly when unresolved.
If prefill dominates, improve reference selection and prefix reuse without leaking state
between users/tasks. If loading dominates, verify reuse before changing model lifecycle.

Only consider smaller models or split planner/code models after measuring their quality and
load-switch cost. Keep first-pass, repair-assisted and final quality scores separate so a
configuration cannot conceal poor initial results behind expensive recovery.

### Phase 5 — Acceptance, rollout and reporting

Proposed performance target: at least 30% lower median time to a valid result, with 2x as a
stretch goal, not a forecast. Require no material tail-latency or memory regression and no
new critical construction, gameplay, persistence or cancellation failures. Predefine a small
quality non-inferiority margin before testing; if the sample is inconclusive, collect more
runs instead of declaring equivalence. Track useful results per compute hour and failure rate
alongside successful-run latency to prevent rewarding fast but unreliable configurations.

Validate on macOS/Metal, Windows/CUDA and Linux/CUDA, plus a CPU fallback smoke suite.
Report each hardware cohort separately; do not turn a Mac-specific winner into a universal
default. Run relevant runtime/game tests and end-to-end fixture checks after implementation.
Keep experimental settings reversible, then promote only validated configurations. Recheck
the suite when models, helpers or llama.cpp builds change.

Deliver a local machine-readable run manifest, stage timing table, configuration comparison,
failure taxonomy, paired renders, quality scores and a recommendation with measured limits.
The UI should show human-readable stage durations and total generation time, including
repairs, without presenting speculation estimates as progress percentages.

Execution order: instrumentation → baseline → MTP comparison → largest measured bottleneck
→ combined finalists → held-out quality review → cross-platform checks → controlled rollout.
The original plan made no runtime changes. The execution record below separates implemented
changes, measured experiments and unqualified work.

Primary reference: [llama.cpp speculative decoding documentation](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md).
The [reported Metal slowdown](https://github.com/ggml-org/llama.cpp/issues/23752) motivates
an on/off comparison; it is not proof that BonzAI has the same bottleneck.

## Execution record — 17 October 2026

### Reproducible local tools

- `scripts/benchmark-3d.mjs` drives the actual Vue Submit action, assembly checks,
  Three.js renderer, history store and reopening through an isolated browser. Only the
  Electron bridge/storage is replaced; inference comes from a loopback llama-server.
- `test/fixtures/3d-benchmark.json` contains 24 fixed briefs (12 assets, six levels,
  six games), six screening cases, explicit checks and a six-dimension 0–5 rubric.
  The current executable fixtures are prompt-only; reference-image qualification remains open.
- `scripts/benchmark-3d-decoding.mjs` compares identical fixed-length requests and optional
  full/reduced preview rendering. These samples establish throughput, not asset quality.
- `scripts/report-3d-benchmark.mjs` includes failures and unreviewed outputs in its
  denominator. Quality acceptance needs saved/reopened output, clean runtime/construction
  checks and a named reviewer scoring every dimension at least 4/5. Games also require
  recorded movement, collision, objective, win, defeat and restart checks. No small-sample
  p95 or confidence interval is invented.
- `scripts/benchmark-3d-review.mjs` evaluates the installed local vision judge against
  recorded screenshot reviews, using the application's response schema and measured scene
  context. It preserves the original reviews and reports unusable responses separately.

Example commands (start the isolated local inference and Vite servers first):

```bash
node scripts/benchmark-3d.mjs --ui=http://127.0.0.1:5179 --llm=http://127.0.0.1:64213 --fixtures=screen --seeds=17,41,97 --out=/absolute/fresh/run-directory
node scripts/benchmark-3d-decoding.mjs --prompt=/absolute/captured-code-prompt.txt --out=/absolute/fresh/decode-directory --tokens=192 --seeds=17,41,97
node scripts/report-3d-benchmark.mjs /absolute/run-directory
node scripts/benchmark-3d-review.mjs /absolute/run-directory http://127.0.0.1:64112
```

Each complete-pipeline run retains a manifest, source diff/new source files, actual prompts
and responses, token/prefill/decode counters, failures, three view captures, saved history,
assembly inspection and a pending visual-review form. Runtime properties, model SHA-256,
OS/CPU/RAM, global free-memory/swap snapshots and actual server command logs identify the
cohort. Memory snapshots are **not peak GPU/process memory measurements**. The vision judge
is optional and disabled in the initial cohort; screenshot review is explicitly unblinded.
The browser is frozen against HMR for a trial. Keep runtime source unchanged during a batch.
Outputs stay local; no model or project is uploaded by these scripts.

### Runtime comparison

Hardware: Apple M1 Max, 32 GB unified memory, macOS arm64. Runtime: shipped
`b1-f4cc787` (`f4cc787b9f9e9fa7b6c9eeef7a767bc40e5f7e3d`). Model:
`qwen3.8-27b-turbofcfusion-735-882-here-uncen-neo-coder-max-low-mtp-iq4_xs.gguf`.
32K context, one slot, Q8 K/V, GPU offload, thinking disabled. Other user applications
remained open; these are local screening measurements, not a dedicated-lab claim.

Captured 7,300-token code prompt, 192-token greedy completions; three repetitions per
configuration, with the first sample reported separately because its cache differs.
The table uses the last two warm samples. All twelve generated prefixes were byte-identical.

| Speculation | Warm decode tokens/s | Warm request seconds | Draft acceptance |
| --- | ---: | ---: | ---: |
| Off | 7.20 | 27.15 | Not applicable |
| MTP depth 2 | 5.25 | 37.13 | 69.8% |
| MTP depth 3 | 5.13 | 38.25 | 63.8% |
| MTP depth 4 | 4.69 | 41.57 | 55.3% |

Off decoded about 37% faster than depth 2 in this small matched sample. High acceptance did
not pay for MTP's extra work on this configuration. This does not qualify a universal CUDA,
CPU or other-Mac default; native MTP is left available for separate hardware measurements.

With MTP off and a real ThreeViewer preview, the warm full-rate request took 34.50s at
5.66 tokens/s. The two reduced-preview requests took 26.63s and 26.75s at 7.37 and 7.33
tokens/s: about 23% less request time, identical text. Measured preview frequency was
about 7.5fps versus 60fps for the warm full-rate sample. Screenshot quality is unchanged.
This is a short decode diagnostic; the complete-pipeline table is separate.

### Changes under evaluation

- Runtime token counters replace transport-chunk estimates. One trace records planning,
  generation, repairs, rendering, review and saving, including failed calls. Unknown counters
  stay unknown. Render currently combines parsing, construction, material loading and GPU
  setup; these are not yet individually timed. Vision-stage duration is recorded, but its
  token usage is not part of the code-model aggregate.
- Generation displays elapsed time and real stages instead of treating the maximum token
  allowance as a progress percentage. Metadata includes stage durations; the final local
  trace also measures the history write itself.
- Task-selected complete reference sections are bounded to 6,000 characters; core geometry
  and PBR references remain. The lantern reference payload fell from 7,440 to 3,653
  characters. The assembly plan is no longer repeated in the same code prompt.
- Polygonal glazing receives an executable dimension-coupled frame/pane recipe. Naming,
  glass-material, emission and measured joint-gap mismatches first try bounded exact edits;
  structural failures retain the full rebuild path. A worse correction restores the drawable
  source. A disjoint contact is actionable when its intended plan is internally consistent;
  overlapping bounds still cannot prove connected surfaces.
- Profile helpers accept finite numeric pairs and native `THREE.Vector2` points. Negative
  lathe radii still fail with a radial-cross-section diagnostic rather than being silently
  changed. The first revised trial exposed this compatibility gap and repeated it through
  all three repairs. Repair prompts now carry a compact runtime/construction guide instead
  of repeating the full generation contract: 10,809 versus 18,118 characters for that failure.
- Preview rendering is capped at 8fps while the local code model is working. Simulation
  continues, captures render directly, and active orbit gestures/games/level walkthroughs keep their normal
  rendering. This is GPU resource sharing, not a reduction of final geometry or material quality.
- Game planning preserves world scale. Runtime acceptance checks an actual visible attached
  player, objectives and a started session. Games also receive visual review. The default
  grounded controller supports registered solid pieces with swept XZ collision and sliding;
  this does not replace full physics for slopes or jumping.
- Restart restores collected actors, rotations/scales, one-shot triggers, initial level and nested state. Form
  typing/focus loss no longer leaves movement held. A terminal defeat cannot be overwritten
  by a win from another callback in the same frame. Player health is consistent with the HUD;
  finite camera/entry arrays are supported and malformed objective bindings are diagnosed.
- Inspection captures are 768 × 768 instead of shrinking a wide application viewport to
  a shallow strip. The renderer size, camera aspect and user view are restored afterward.
- First-generation creative direction no longer tells the model to redesign the assembly
  it just planned. Repeated variations preserve joints and functional construction.

### Complete-pipeline quality gate

The original lantern run rendered and survived save/reopen in 957.2s (15m57s), using 3,745
output tokens. Planning took 111.6s, code generation 840.7s. It had no runtime/assembly
errors and used 36 meshes / 4,636 triangles, but multi-angle review **failed**: hand-built
glass panes protruded beyond the cage and the handle attachment was not convincing.
This is deliberately not counted as an AAA-quality success.

The first revised lantern's initial code step used 2,018 tokens and took 353.0s, versus
3,169 tokens and 840.7s in the original run. **It failed at runtime**, then exhausted three
repairs on the profile input mismatch above. Its faster initial code step is not a validated
result-time improvement. The subsequent courtyard trial was interrupted during planning;
it remains in the failed/interrupted denominator. Replaying the captured lantern with its
first model correction after the helper fix rendered 41 meshes / 3,016 triangles. Three-view
inspection confirmed fitted glazing but still found unsupported handle, foot ring and
emitter construction. That replay also fails the quality gate.

The next frozen-source 27B/MTP-off batch completed all three screening cases:

| Case, seed 17 | Generation time | Output tokens | Outcome |
| --- | ---: | ---: | --- |
| Emergency lantern | 7m07s | 2,541 | Saved/reopened; visual failure: floating cage joint, unsupported emitter and incorrect cap fit |
| Japanese courtyard | 10m41s | 3,884 | Saved/reopened; visual failure: unfinished vegetation/architecture, material-scale problems and lighting mismatch |
| Collect-and-exit game | 19m15s | 5,623 | Runtime failure after three patches: invented geometry/camera APIs; no playable result |

The lantern draft took about 55% less time than the original. This is a combined-change
screen with different cache/host-pressure conditions, **not** a controlled estimate of
quality-preserving speedup. Zero of these three cases met acceptance. Game source inspection
also found incorrect update callback arguments, missing pickup/goal bindings and inconsistent
health logic. Runtime and prompt corrections followed this batch; it does not validate those
later corrections. Recurrent-model cache logs repeatedly forced full prompt reprocessing on
changed repair prompts, so a stable prefix alone did not provide reliable prefill savings.

The smaller `qwen3.5-9b-ud-q2_k_xl.gguf` candidate produced an invalid zero-height base in
two successive 2,317-token planning responses (90.6s and 104.4s). Prompt-only fallback then
entered a repeated-comment loop after roughly 1,950 tokens. The isolated run was interrupted
after over 3,700 output tokens; its partial output is retained. The planned courtyard and
game runs for this candidate were **not attempted**. Its roughly 23 tokens/s did not yield a
usable result. This quantization is rejected by screening, not recommended as a faster default.

One actual-model targeted repair took 73.1s and 185 output tokens, but moved the chamber's
centre to the battery top instead of closing the 0.03-unit gap. Its broad envelopes passed
while the cage sank and the cap floated. Three-view inspection rejected it. Repairs now
receive measured part bounds and explicit centre-coordinate semantics; substantial worsening
of a part's fit to its intended envelope rejects the correction even if the error count falls.
This is a regression safeguard, not a proof of valid contact or a substitute for visual review.

Repeating that captured repair with the improved evidence/prompt changed the base height
from 0.22 to 0.25 and its centre from 0.11 to 0.125, preserving the chamber/cap positions.
The measured gap disappeared in 90.4s with 185 output tokens (61.8s prefill, 27.2s decode).
The targeted joint improved; the asset still fails overall visual acceptance because the
cap fit and unsupported emitter remain wrong. Both repair replays and their three views
are retained, including the failed first edit. They are not fresh-generation trials.

### Visual judge calibration and decision

The installed `meetara-qwen3.5-0.8b-q4_k_m.gguf` plus its vision projector was evaluated
against six saved images from the failed lantern and courtyard. With the app's strict
JSON response format, scene measurements and review prompt, it approved all three lantern
views at 0.95 and rejected the courtyard by largely repeating bounds warnings. That is one
false acceptance among two known-failed assets, not a population accuracy estimate. The
earlier unconstrained diagnostic produced no usable reviews and is preserved separately;
it does not represent the application's structured request.

Consequently local visual assessments are now **advisory**: suggestions and views are saved,
but the current judge cannot set `visionVerified` or drive another automatic geometry rewrite.
Measured runtime/assembly repairs remain active. The bounded visual-correction engine remains
available for a future independently qualified judge; it is disabled in the current UI path.
Thresholds and valid JSON alone cannot compensate for poor visual judgment. Re-enabling
automatic visual correction requires evidence on known-good, known-bad and held-out assets,
including actual repair benefit and false-acceptance rates.

The 24 × five-seed finalist matrix, reference-image cohort, blinded visual review,
peak GPU memory, revised-runtime comparison and Windows/CUDA/Linux/CPU qualification
remain separate acceptance work. Neither a successful renderer test nor a faster decode
sample proves arbitrary AAA generation. Do not expand a rejected configuration into the
expensive finalist matrix merely to accumulate more failed examples.

### Validation and retained evidence

- 150 targeted Node tests passed: assembly/repair, geometry, creative constraints, gameplay,
  collision/restart, timing counters, benchmark acceptance, references and material catalogue.
- Nine real-browser checks passed, with one optional live-model test skipped. Separate actual
  model runs above supply the inference evidence. Browser coverage includes GLB embedded
  materials, square review images and restored viewport state, 480px layout, navigation,
  actual keyboard collision/collection/win/defeat/restart, persistence and advisory reviews.
- Main, preload and renderer Vite production builds passed using isolated `/tmp` outputs;
  the live app's build directory was not cleared. Existing large-chunk and dependency
  externalization warnings remain. These are compilation checks, not signed OS installers.
- Raw trials, configuration snapshots, prompts, partial output, model hashes, rendered views,
  reviews and logs are retained locally in `.local-release-archive/3d-benchmark/`. The main
  frozen batches are under `screening-2026-10-17/`; repair replays have separate directories.

Rollout decision: retain bounded references, GPU preview sharing, authoritative timings,
geometry compatibility and measured repair/runtime fixes. Keep the 27B model; reject the
tested 9B quantization. Explicit non-MTP operation now works, but the global default is not
changed from one Mac cohort. The current judge is advisory. No candidate qualifies for an
AAA label or for the 24 × five-seed finalist phase yet.

The next qualification work must address construction before more effects: compare stronger
eligible code models on these exact failures, expand dimension-linked assemblies with tested
attachments/openings, and qualify a visual judge independently. Generated games must pass an
actual playthrough. Then run the paired multi-seed/held-out and supported-OS matrix; do not
infer a quality-preserving speedup from faster failed drafts.

## Direction

BonzAI keeps its existing renderer as the visual authority. The engine already owns
materials, procedural textures, shaders, fluids, weather, physics, post-processing,
environment lighting and performance presets. Image reconstruction and gameplay are
added above that layer.

The objective is one coherent pipeline:

```
prompt or reference
  -> quality contract
  -> structured world and gameplay specification
  -> validated BonzAI runtime code
  -> multi-angle render review
  -> playable, exportable experience
```

The 3D workspace now exposes four free generation paths:

- **Object**: prompt to a reusable procedural Three.js asset.
- **Level**: prompt to a complete environment.
- **Game**: prompt to a playable Three.js experience using the `GAME` runtime.
- **Image to 3D**: reference image to vision evidence, reconstruction blueprint,
  procedural Three.js render, fidelity review and one bounded correction pass.

## Level exploration

Level generation, repair and refinement use the same world-scale contract. The renderer also marks explicitly requested levels as world-scale, including saved level records, so omitted model metadata cannot shrink them to an object. JavaScript is parsed rather than repaired by counting braces in strings, comments or shaders. Syntax and runtime failures participate in the bounded recovery loop; rendering errors remain failures rather than completed generations.

Generated and saved levels open in Orbit mode, centred on the entire level. Overview fits the projected level bounds with a small margin at both wide and constrained widths; snapshots preserve the exploration camera.

Explore is an explicit choice, and is a walk through the level in first person (`gen3d/levelNavigation.js`) with the bindings of a first-person game:

| Input | Effect |
| --- | --- |
| Click the scene | Takes the mouse (Pointer Lock): moving it turns the head, a dot marks the middle of the view, Esc gives the mouse back |
| W A S D or arrows | Walk, relative to where the head is turned and along the ground whatever its tilt |
| Shift | Run, 1.8 times the pace |
| Space | Jump, about a metre |
| C | Crouch: eyes at 1 m, half the pace |

The walker's eyes are 1.7 m over whatever is under its feet (`WALK`). It climbs anything up to 0.5 m, falls under gravity from anything deeper than 0.35 m, is stopped by walls and slides along them, keeps 0.3 m off them, stops a jump at a ceiling, and takes no step onto nothing or into water deeper than a metre, so it cannot leave the level or walk out to sea. `gen3d/walkSurface.js` answers what the ground and the obstacles are, from the level's own meshes (through their BVH where the viewer built one) and for model-written code as much as for the engine's worlds: water, hidden stand-ins, leaves and scattered ground cover are not solid. Each question is asked with two rays a hair apart and the higher ground or nearer obstacle is kept, because a ray that runs exactly along the edge two triangles share can pass between them, and a level's entry tends to stand on such an edge (the axis of a round island).

Chosen from the overview, Explore starts at the level's entry (a planned world's spawn, or `root.userData.entry`), standing on the ground there and looking into the level. Chosen after the view was moved, it starts on the ground under what the view was centred on. Going to Orbit and back picks the walk up where it was left if the view was not moved meanwhile; Overview ends it. Speed is the walking pace in metres per second, set from the level's size (4 to 8 m/s) and adjustable.

Keys count only while the canvas has focus, stop on blur, and never capture typing in prompt fields. Where the mouse cannot be taken, a drag turns the head. A level with nothing to stand on is flown through with the same keys, plus Q and E to sink and rise, and the hint under the scene says so. Playable games keep their GAME-controlled player and camera. In the desktop app, `pointerLock` is granted to the app's own pages only, as full screen is (`configureRendererPermissions` in `src/main.js`).

Limits: the body is probed at three heights and on eight sides, not swept as a capsule, so something thinner than the gaps between those probes can be walked through; a slope is climbed however steep it is as long as one stride rises less than 0.5 m; what is walked on is read again every two seconds, so a moving platform is not followed.

Tests: `node --test test/level-navigation.test.mjs test/walk-surface.test.mjs`; `test/video-controls.test.mjs` holds the permission; with the UI server up, `test/island-production.browser.test.mjs` walks an island in real WebGL (the entry, the mouse, the walk, the waterline) and `test/level-rendering.browser.test.mjs` checks that exploring does not capture form input.

Any scene can be shown on the whole screen: the button at the top right of the viewer (or Esc to leave) puts the viewer's own container in full screen through the Fullscreen API, with its navigation, game HUD and controls. It stands beside the level editor's inspector while that is open and under it where the inspector covers the picture. It is absent where the platform has no full screen and when the viewer is embedded without its interface (`hideUI`).

### Shared rendering and construction

Objects and levels share an HDR pipeline with a final ACES tone-mapping pass before output conversion and antialiasing. The main directional light owns the shadow map; its light-space bounds fit the actual asset or level rather than a fixed object-sized region. Fill/ambient/environment illumination is balanced against the key, and backdrop restoration does not raise the environment intensity. Studio temporarily uses neutral lighting without changing the selected environmental settings.

Generated lit meshes cast and receive shadows by default; transmissive and unlit effects are preserved. Set `mesh.userData.castShadow = false` or `receiveShadow = false` for deliberate exceptions. Colour textures and normal/roughness data use their appropriate colour spaces. Existing saved geometry benefits from these renderer fixes when reopened, but new construction requires regeneration or refinement.

`H.bevelBox(width,height,depth,radius,segments=3)` returns reusable chamfered geometry. `MAT.surface(kind,{color,roughness,metalness,repeat:[u,v],relief,seed})` supplies matched local colour, bump and roughness maps for stone, concrete, wood, metal, fabric, ground and sand. Another word for one of them is drawn as the nearest (`surfaceKind` in `gen3d/surfaceMaterials.js`: `dirt`, `gravel path` and `grass` are ground, `sandstone` and `cobblestone` stone, `plaster` concrete), and a word nothing knows as stone with one console warning: a surface name never fails a build. Ground drawn this way (the `ground` and `sand` profiles) is still the ground of its scene: it is photographed, shaped into land and grown like ground given a plain colour (`drawnGround` in `gen3d/sceneUpgrade.js`). Maps are shared for matching parameters, seeded for repeatable detail, embedded in GLB exports, and released with the generation. Relief uses scene units; object-scale parts need much smaller relief than architecture. Use custom profiles and materials for distinctive forms rather than substituting these helpers for modelling.

Shadows are filtered (`PCFShadowMap`). The viewer used to ask for
`PCFSoftShadowMap`, which this Three.js release no longer has and silently draws
unfiltered.

On the High and Ultra tiers, bundled photographic surfaces with real depth (brick,
cobbles, stone, bark, gravel and others in `RELIEF_DEPTH`) are traced through a
height field for every pixel, so mortar sits behind the brick face and a cobble
hides the joint beyond it. The scans carry no height map; one is worked out from
each normal map after it loads (`gen3d/relief.js`). `MAT.scanned(id, {relief:
false})` keeps a surface flat. The effect fades with distance and costs nothing on
Low and Medium.

Generated objects, levels and games are aged where they are drawn, on every
tier except Low: edges rub pale, or bright on metal, in patches; creases gather
dirt; dust rises a little from the ground; and each face gets uneven tone, sheen
and a finely uneven surface, so highlights break up instead of lying flat
(`gen3d/weathering.js`). A level or a game is worn more lightly (0.5), at the scale
of what a player stands beside (`WORLD_WEAR_SIZE`, 2.5 m) instead of the whole map,
and without the band of dust, because its ground is not one height. It reads curvature and position in the shader, so it needs
no masks, adds no geometry and leaves saved projects and GLB exports as generated.
`root.userData.weathering` sets the amount from 0 to 1 (default 0.7) or `false`
switches it off; the same flag works on a mesh or a material. Glass, cut-out cards
and unlit materials never wear.

### Two renderers: nodes and GLSL

The viewer draws a scene with one of two renderers and chooses between them for
each scene as it is built. `WebGPURenderer` draws nodes (TSL) and nothing else:
under it a `ShaderMaterial` draws black and an `onBeforeCompile` patch is never
called. `WebGLRenderer` runs GLSL, as it always has. The viewer's `graphics`
prop says which may be used:

| `graphics` | Meaning |
| --- | --- |
| `'auto'` (default) | Nodes wherever they can draw the whole scene, GLSL otherwise. |
| `'webgl'` | GLSL always. The exported web player asks for this: it runs in browsers the app does not choose. |
| `'webgpu'` | Nodes whatever the scene holds, for looking at what they cannot draw yet. |

`viewer.backend` is the renderer in use and `viewer.backendWhy` lists why a
scene was kept on GLSL. The viewer shows both: beside the frame rate and the
object count a pill reads **WebGPU** or **WebGL**, and its tooltip says in one
sentence why the scene is on it (`backendNote` in `gen3d/gpu.js`, from the
`reason` that `chooseBackend` gives; the sentences are `levelEditor.renderer*`
in the catalogue, in English and French). A viewer opens on the renderer its
scenes will be given (WebGPU where the device has an adapter and the view was
not asked to stay on WebGL), so a first scene is built in the viewer already
open and the pill is there before any scene. It is hidden wherever the frame
rate is (the Build tab, the mint preview, the exported player).

A scene is kept on GLSL when:

- the device has no WebGPU adapter on its graphics hardware (`gpuAvailable`; a
  software adapter does not count), which is the case on Linux builds of
  Chromium without WebGPU and on older GPUs;
- an adapter was offered and the node renderer did not start on it, or its
  device was lost while drawing (`gpuFailed`). Nodes are not tried again until
  the app is restarted, and `backendWhy` says what happened. A device lost in
  the middle of a scene leaves that picture as it is until the next scene is
  built, as a lost WebGL context does;
- its source writes GLSL or names the WebGL renderer (`sourceNeedsWebGL`:
  `ShaderMaterial`, `onBeforeCompile`, `gl_FragColor`, `EffectComposer`,
  `WebGLRenderTarget` and the like), decided before anything is built;
- it calls an engine helper that has no nodes (`GLSL_ONLY_HELPERS` in
  `engine.js`: only `SHADER.csm`, which takes the scene's own GLSL);
- what it built holds a material nodes cannot draw (`sceneNeedsWebGL`). That is
  only known after the build, so the scene is built once more for GLSL.

Changing renderer makes the viewer again from nothing (`_useBackend`): the
canvas, lights, sky and post-processing are new; the hour, the weather, the
quality tier and the scene's paintings are kept.

**One material, two shaders.** Every engine shader is written twice on the one
material: its GLSL as before, and the nodes that draw the same picture
(`colorNode`, `positionNode`, `normalNode`, ...), which the GLSL renderer never
reads. `gen3d/gpu.js` holds what both halves share:

- `shared(holder)` turns the `{ value }` a GLSL uniform was given into a node,
  so the code that moves a wave or dims the sky does not know which renderer is
  drawing. Vectors, colours and matrices are read from the same object: write
  into them with `.copy()` or `.set()`, never replace `.value`.
- A patch on a lit material reads what is there with
  `drawn.color/roughness/metalness/normal/ao/position(material)` and writes its
  result into the same slot, so patches stack in the order they were applied,
  as their GLSL does.
- `pairHook(material, under)` says that the GLSL patch just set has nodes that
  do the same; `under` is the patch it was laid over, read with
  `hookOf(material)` before the new one is assigned. A chain of patches counts
  as drawn by nodes only when every link was paired.
- `ownNodes(material)`, which `pairHook` calls, gives the material the key the
  node renderer tells it by (`nodesKey`). The renderer builds one shader for
  all materials alike in their plain properties and takes no notice of nodes
  hung on one, so without a key a second material is drawn from the first one's
  nodes. The key names the nodes themselves, slot by slot, and the side drawn:
  two materials have the same key exactly when they hold the same nodes, and
  are then one shader.
- `dressAlike(material, owner, kind, lay)` is how a dressing gets there. It
  runs `lay()` for the first material and hands the very same nodes to every
  later material that comes alike (the same nodes in every slot, the same
  `kind`), for as long as `owner` lives (a viewer's shade, a height field).
  Wear, shade, rain, relief and reflections are all laid this way. A dressing
  given nodes of its own for every material is a shader for every material: a
  dungeon was 345 shaders and 19 s of building. The rule that makes sharing
  right: `lay` holds nothing of the material it was first called for.
- `ofMaterial(initial, read)` is one node for a value each material has for
  itself (how worn it is, how its normal map is laid): `read(material)` is
  asked for whichever material a surface is being drawn with, the shadow pass
  included. What must be decided while a shader is built is asked of the
  material being built, `Fn(({ material }) => ...)`, and must then be part of
  the key (the side is; three's own key covers flags and which maps exist).
- `registerPairs(renderer)` teaches a node renderer to draw a `ShaderMaterial`
  from its nodes, and to put the same faces into a shadow map as the GLSL
  renderer does (the far side of a one-sided surface). It also makes two
  repairs to the renderer itself: a material disposed after its renderer is
  released quietly, and every further picture asked for within one animation
  frame counts as a frame of its own (see below).

One scene is built at a time: `applyModuleCode` gives each request a turn
(`_buildQueue`), and a request that fails gives its turn up. Two builds running
together each made the viewer again for the renderer it wanted, so two
renderers stood behind one viewer and each destroyed shadow maps the other was
drawing. The node renderer also keeps the views of a render target it has drawn
into and does not notice when one of that target's textures is destroyed on its
own (disposed alone, or marked changed): every frame after is refused by the
device with "Destroyed texture used in a submit". `replaced()` in `gen3d/gpu.js`
sits where the renderer destroys a texture and makes the target be set up
afresh, whatever the cause. A change of quality leaves the sun's shadow map to
the node renderer, which resizes it itself; only the GLSL renderer's map is
disposed.

A graphics device gives one stage of a shader a fixed number of textures and
samplers: 16 of each unless more is asked for, and 16 samplers on most adapters
whatever is asked. The node renderer spends two of each on every light that
casts a shadow, in every material the light falls on, and counts nothing. A
scanned surface reads nine to twelve by itself (its maps, its relief, the shade
volumes, the environment), so a level under the sun and three lamps asked for
17 and more: the device refused the pipeline of every ground, rock and trunk
("The number of sampled textures (18) in the Fragment stage exceeds the maximum
per-stage limit (16)") and none of them was drawn. `gen3d/gpu.js` keeps every
scene inside what its device gives, in three steps:

- The device is asked for the textures and samplers its adapter offers
  (`gpuLimits`, passed as `requiredLimits`; a device that refuses is asked for a
  plain one).
- Before the first render of a scene in each picture, the lights that cast
  shadows are chosen (`allotShadows`): a light that is on before one that is
  off, the viewer's sun (`shadowFirst`), a sun the scene brought, a light that
  casts already before one that was left dark, then the stronger. There is room
  for as many as the heaviest material in the scene leaves (`shadowRoom`). The
  others go on lighting and cast no shadow. While a scene is being built it is
  held to what the last scene weighed, and after 30 pictures with nothing new
  built to what its own materials were measured at.
- Each material is counted as it is built (`sampledBy`), which is before the
  device is asked for its layout. One still over the limit, because it is
  heavier than any seen before or too heavy for a single shadow, is built again
  without shadows, so nothing is refused and nothing goes missing.

The viewer's `shadowBudget()` reads the result: the device's limit, what the
heaviest surface reads, the room that leaves, how many lights cast and how many
were left dark, and how many materials were built bare. GLSL has 16 texture
units on most devices and no count of what a material reads, so it is held to
the sun and `glLampShadows` lamps (two on 16 units) by `shareShadows`; past
that three bound nothing and warned on every draw.

New shader work comes with nodes beside its GLSL, or every scene that uses it
falls back to the GLSL renderer. A helper that cannot have nodes is added to
`GLSL_ONLY_HELPERS`, so its scenes are built for GLSL straight away. What the
node renderer does differently, and a twin has to allow for:

- `positionNode` runs before instancing, and a pipeline takes at most eight
  vertex buffers; instanced crowns and grass already use all eight.
- `material.onBeforeRender` is never called (`object.onBeforeRender` is), and a
  `customDepthMaterial` is never read: a caster's shadow is shaped by the
  nodes, map and alpha test of the material it is drawn with.
- Only the first render target is blended, so a see-through surface overwrites
  any other target it is drawn to.
- `v.transformDirection(M)` is the transpose of what GLSL's helper of that name
  does; write `M.transformDirection(v)`.
- Lights are read once for each animation frame, not for each render. A
  snapshot drawn right after a light was set would show the old light;
  `registerPairs` counts such a render as a new frame, and the renders one
  picture is made of (shadows, the scene pass, a mirror) stay in its frame.
- There is no clock of the renderer's to lean on for anything both renderers
  must agree on: water moves by `uWaterTime`, which `WaterLens.update()`
  advances for both.
- Solid things are sorted from near to far and by nothing else. Seen from far
  off, depth can no longer tell a road from the ground it lies on, and the
  ground showed through it in specks. `registerPairs` gives the node renderer
  the GLSL renderer's order (`drawOrder`: the order given, then the order the
  materials were made in, then distance), so what was made last is still the
  one shown.

| Drawn by nodes | Where the nodes are |
| --- | --- |
| Sky dome, clouds, stars, rain and snow on the viewer's ground, rain, the studio's gradient | `gen3d/viewerNodes.js` |
| Wear, ground variation, relief tracing | beside their GLSL in `weathering.js`, `groundCover.js`, `relief.js` |
| Water surfaces, falling water, the lens of a camera under water | `gen3d/waterNodes.js`, `WaterLens` in `water.js` |
| Wind on trees, leaves and grass, and the light through leaves | beside their GLSL in `trees.js`, `foliage.js` |
| Shade from what stands near, and its exception for water | beside its GLSL in `shade.js` |
| Every `Points` with a `PointsMaterial` (WebGPU draws a point as one pixel) | `gen3d/pointSprites.js`, as squares that read the points live |
| `CELESTIAL.starfield/galaxy/nebulaCloud`, `SHADER.flowParticles`: points whose size, place and colour come from a shader | `starPointNodes` and `flowParticleNodes` in `gen3d/engineNodes.js` (a `sizeNode` in pixels and a `colorNode`, read per point through `perPoint`), drawn by the same stand-ins |
| `SHADER.fresnel/hologram/nebula/lava/dissolve/forcefield/starfield/caustics/portal/wetSurface`, `SHADER.water`, `MAT.fakeGlow`, `MAT.liquid`, `FLUID.surface`, `FLUID.stream`, `FX.withGlow`, `FX.godRayCone` | `gen3d/engineNodes.js` |
| The studio's floor mirror | `studio.js` (`reflector()`) |
| Post-processing | `gen3d/gpuPost.js` |

`gpuPost.js` finishes the frame as one node graph, under the names the viewer
already has for its composer's passes, so one set of setters moves both
renderers: the lens under water, occlusion (GTAO, its normals read from depth),
light in the air (the march of `volumetric.js`, at half size, with the same
ordered dither), bloom, depth of field, the underwater look,
colour fringe, lens flare, grade, grain, tone mapping and SMAA. Steps that are
off are left out of the graph. The stock node effects are stronger than the
GLSL ones at the same settings; two measured constants bring them to the same
frame (`AO_MATCH`, `BLOOM_MATCH`), and occlusion fades out by `AO_REACH`, where
depth is too coarse to read a surface from.

Measured on fixtures (a worn object, polished metal in the studio, a meadow, a
town with a road and a pond, a game), the two renderers agree to within 2 of
255 on the whole frame and 4 of 255 on any eighth of it, at the same frame
rate. That was measured in Chrome and in the app's own Electron on Apple
Silicon (Metal); nodes have not been tried on Windows, and Linux has no
adapter by default, so it draws with GLSL. The node renderer adds about
0.7 MB (0.23 MB gzipped) to the web player's script, which carries it even
though it asks for GLSL: the paired materials build their nodes either way.
Known differences under nodes:

- Bloom is a little wider: the node bloom blurs five levels where the GLSL one
  averages eight.
- Haze and occlusion stop at a water surface, where GLSL reads the depth of
  what lies under it; open sea looks clearer near the camera, and the view from
  under water is a little darker towards the surface.
- A crevice in varied ground is shaded grey instead of sky blue.
- There is no foam line where water meets glass.
- Finely cut leaves (palms most) cast a fainter shadow: the node shadow pass
  reads a caster's map about one level sharper.
- A `Points` with a shader of its own, an index or a draw range that does not
  start at zero is still drawn as single pixels.

- Two `texture()` nodes that begin on the same texture are one binding: the
  node builder keys a texture node by the texture's `uuid`. A pass that later
  points them at two different textures reads the first twice, with no error.
  Read one texture per pass, or build each node on its own texture.
- A node material is built again only when its cache key changes (the names
  of the geometry's attributes are in it; a bare `needsUpdate` is not enough).
  A geometry given an attribute after its first frame sets `needsUpdate` on
  its material so the new key is seen.
- A shared value (`normalWorldGeometry`, the result of an `Fn()`, anything the
  builder caches) is written into the shader where it is first read. First
  read inside an `If(...)`, or inside a `select`, which is compiled to a
  branch, it is assigned only in that branch, and whatever reads it afterwards
  outside finds a zeroed variable, with no error. The rain's nodes did this:
  the surface normal was first read while it rained, so in every dry scene the
  shade that reads it next was measured along a zero normal. Read such a value
  into a `.toVar()` before the branch. `starved()` in
  `test/helpers/shader-branches.mjs` finds the pattern in the shader the
  renderer wrote (`renderer.debug.getShaderAsync(scene, camera, mesh)`), and
  the browser test below runs it over every surface of a street.
- A lamp given a shadow needs `shadow.needsUpdate = true` in the same breath.
  A light that casts with `autoUpdate` off and no map yet hands GLSL an empty
  shadow texture that is never uploaded, the sampler is bound to a plain
  texture, and the driver refuses every draw the lamp lights (`Mismatch
  between texture format and sampler type`); under nodes the same lamp reads a
  shadow map that was destroyed. `test/lamps.browser.test.mjs` fails on any
  refused draw.
- A surface's shader is built again for every camera that draws it, for every
  render context, and whenever the set of lights, which of them cast shadows,
  or the texture set as the scene's environment changes, at a few hundredths
  of a second for each kind of lit surface. Anything that draws the level
  through a camera of its own, or switches a lamp's shadow, after play has
  started stalls it. "What a capture costs on WebGPU", under reflections
  below, has the rules and the numbers.
- A texture node handed another texture is not bound to it. three r182 makes a
  new bind group for a changed texture only when its `version` differs from
  the last one's (`Bindings._update` compares "generations"), and two render
  targets are both at 0: the shader goes on reading the first. One node whose
  `value` follows `scene.environment` was tried, to spare the rebuild above,
  and drew every surface lit by the environment from the sky it started on.
  Write into one texture (as the reflections do) or let the shader be rebuilt.
- A light that stops casting takes its shadow map with it, and the shaders
  built before still name that map. three r182 keeps one shadow node for each
  light and frees it the first time a surface is built while the light casts
  nothing (`AnalyticLightNode.setup`); a shader built earlier is found again
  by its key as soon as the lights are what they were. The viewer's sun casts
  in the studio, not in a dungeon, and again in the studio: the studio floor,
  out of the picture in between, was drawn by its old shader, which updated a
  map that was gone (`Cannot read properties of null (reading
  'depthTexture')`), and the picture was lost. `retireShadows` in
  `gen3d/gpu.js` runs before every picture: when a light in it has stopped
  casting since the picture before, it marks `renderer.contextNode` changed.
  That version is part of every key, so nothing built before is found again.
  Switching `castShadow` off is therefore never cheap on WebGPU, and nothing
  should do it in play.

Tests: `node --test test/gpu-backend.test.mjs` holds the choice of renderer,
the pairing of patches, the key of each material and when shaders are
retired. With the UI server up,
`BONZAI_UI_URL=... node --test --test-concurrency=1
test/gpu-rendering.browser.test.mjs` draws an object, the studio and a level on
both renderers in a real browser and compares the frames (a town with water
and trees among them), sends a scene with its own GLSL to the GLSL renderer,
takes a picture right after a light changes, and changes renderer back and
forth; it lights a level with six lamps on both renderers at High and Ultra and
loads a statuette with maps until no shadow fits, and the device must refuse
nothing, and it reads the shader written for every surface of a wet, lamp-lit
street for a value assigned only inside a branch. It skips, with a note, on a
machine without a WebGPU adapter. Every
other browser test mounts the viewer as the app does, so on a machine with an
adapter it runs on nodes.

### Level atmosphere

A level is lit and read differently from an object. When a level loads, the viewer
replaces the object lookdev rig (fills, rim, bounce) with one sun, sky light and
distance haze, taken from `root.userData.atmosphere`:

- A mood ID (`clear`, `forest`, `desert`, `snow`, `coast`, `misty`, `alien`, `dungeon`,
  `station`, `temple`, `cave`) or an object: `{preset, haze, air, sun, ambient,
  clouds, exposure, interior, sky:[zenith, middle, horizon], hazeColor, color}`. Unknown IDs
  and out-of-range numbers fall back to a sunlit exterior; nothing throws.
- Outdoors, haze takes the sky's horizon colour and is tuned so half a level away
  stays clear while the horizon dissolves. It thins as the camera leaves the level
  bounds, so the opening overview is not buried.
- `interior: true` removes the sun, sky and clouds and surrounds the level with a
  dark void; only authored lamps light it. Themes `dungeon`, `station` and `temple`
  use it, with a downward-facing ceiling so an overview and the third-person game
  camera still see into the rooms.
- `sky` overrides the time-of-day sky (the `alien` mood keeps a black sky by day).
- `air` (0 to 1) scales the light caught in the haze itself. On High and Ultra the
  view is marched at half resolution through the haze and each step asks the sun's
  shadow map whether the sun reaches it, so trunks, crowns and walls cut shafts.
  Up to four lamps nearest the camera add a halo at no extra steps. An airless
  mood (`alien`) sets it to 0 (`gen3d/volumetric.js`).
- The weather says how much of that haze hangs in the air today (`WEATHER_AIR`):
  a sunny day keeps 40 % of the mood's distance haze and 28 % of the light
  caught in the air, cloud 80 % and 65 %, rain and snow a little more than the
  mood's own, fog four times. `clear` is how far the sun stands out from the
  sky light: shade is deep on a clear day and flat under cloud. A mood's `haze`
  is therefore its haziest day, not every day; before this a sunny afternoon
  looked like one seen through mist. Weather nobody named keeps the mood's own
  air, and a room keeps its air whatever the weather.
- A level is lit by its own surroundings. Three frames after it loads, the viewer
  captures the lit level twice from where the player starts and uses the result as
  the environment, so shade takes the colour of the ground, walls and lamps around
  it and a sealed room gets no sky light at all. A planned world is sampled at its
  spawn; a hand-built level sets `root.userData.entry = {x, y, z}` in world metres
  at eye height. Without either, the level keeps the sky environment.
- On High the three lamps nearest the start ask to cast shadows, on Ultra five;
  as many of them do as the surfaces of the level have room for on the graphics
  device (see "Two renderers"), usually one or two beside the sun. Their shadow
  maps are drawn once, not every frame. Low and Medium keep unshadowed lamps.

`gen3d/atmosphere.js` is plain data and arithmetic with no Three.js, so the mood
survives cloning, saved projects and GLB export. The level contract lists the moods
for model-written levels. Opening an object afterwards restores the studio rig.

### Shade from what stands near

Sky light used to reach every part of a scene alike: under a roof as on it, in
the gap between two houses as on the open green. Nothing sat in the place it
stood on. Once a scene is built the viewer measures how much open sky each
place can see (`gen3d/shade.js`, objects, levels and games) and dims sky
light, ambient light and the environment's reflections by that where they are
drawn. Part of what is taken away is given back as light bounced off the
ground, in the ground's colour, so shade keeps a tone instead of going grey.
The lighting model is that of `enhance-shader-lighting` (0beqz, MIT), which
needs an authored light map and an older three.js; here the occlusion is
measured, and the shading is written as GLSL and as nodes.

- **Measuring.** Solid surfaces are laid into a grid of 48 × 24 × 48 cells as
  how much of each cell they close along each axis. From every cell the sky is
  looked for in 32 directions, and a mean and a direction are kept: four
  numbers a cell in one 3D texture that every material reads, one cell out
  along its normal. A measure takes between a tenth and a fifth of a second.
  It runs when the scene is built and a quarter of a second after something
  in it is moved by hand (`shadeChanged()`).
- **What counts.** An object is measured whole, with the viewer's floor under
  it, and the floor takes the shade too. In a level an occluder counts out to
  14 cells, so a ridge across the map takes no light from this side of it. A
  crown of leaves lets 45% through. What a game moves about takes the shade
  and casts none.
- **Strength.** 0.85 under an open sky, 0.4 in an interior mood, where the
  room's own probe already holds its light (`_shadeLight`).
- **Off** on Low quality, in a drawn-style scene (`asAuthored`), and where a
  scene sets `root.userData.shade = false`.

**Water takes no shade, and neither does what is seen through it.** Water is
lit by shaders of its own, bed and all, so shade laid on a bed would darken
the water twice. The measured shade is left as it is, and a second grid of the
same size says where water is (`waterCells`, `uShadeWet`): each water surface
is filled downwards to whatever floor it stands on, never through that floor,
and sideways only under its own footprint and not through walls. A surface is
then let off the shade by which way it faces: one that faces up, where water
stands in its cell or the next one beside it; one that faces down (a hull),
where water stands in its cell or just under it; a wall, where water stands a
cell and a half before it at its own height. So the bed and the inside of a basin look as they did,
and the floor the basin stands on and the outside of its wall are shaded like
anything else. Limits, all from the size of a cell (about 3 m in a 150 m
level): a bank within a cell of the water keeps its light, a dry wall that
faces water closer than a cell and a half is taken to be wet at the water's
height, and water narrower than a cell is filled straight down only.

Tests: `node --test test/shade.test.mjs`; in a browser,
`test/gpu-rendering.browser.test.mjs` draws a room and a basin of water with
the shade on and off on both renderers.

### Reflections that stay where they belong

A level is lit by a picture of itself taken where its player starts. Shown
plainly, that picture is right only at that spot: everywhere else a lamp
mirrored in a polished floor slides across it as the camera moves, and a
corridor mirrors the hall it leads from. `gen3d/reflections.js` (levels and
games, High and Ultra following the viewer) does two things about it.

- **Bent to the room.** The room around the capture is read from the shade
  grid: the nearest wall, floor and ceiling in each direction over a patch two
  metres wide, so a doorway does not open a wall and a post does not make one;
  the floor under the viewer is taken exactly, by a ray. Every lit surface
  bends the ray it mirrors to where that ray meets the room before looking it
  up, which puts a reflection where a mirror would. Sky light (the diffuse
  lookup) is left unbent. GLSL replaces one line of
  `envmap_physical_pars_fragment` (`LOOKUP`, guarded by a test in case three
  moves it); nodes hang an `envNode` on the material whose `getUV` bends
  radiance and passes `normalWorld` through.
- **Taken again where the viewer goes.** One render target in the layout
  PMREM uses is the level's environment for good. Whoever stands in the level
  (a game's player, or the walking camera) is followed: when they have moved
  out of the room, or far within it, the level is drawn into a cube one face a
  frame, filtered, and blended into the live picture over half a second while
  the room eases from the old one to the new. A camera orbited by hand stands
  nowhere and keeps the entry capture; a place buried in geometry is never
  captured. Light handed from picture to picture is damped (`PROBE_CARRY`) so
  it settles where two bounces put it.

**What a capture costs on WebGPU.** In three r182 the node renderer files the
shader it builds for a surface under the camera that drew it and the render
context it was drawn into (`RenderObject.getDynamicCacheKey` hashes
`camera.id`; `getMaterialCacheKey` appends `context.id`), and under the set of
lights, which of them cast shadows and the scene's environment. Each of those
that changes is every kind of lit surface built again. Left alone, that put a
game's first nine seconds at fifty frames. Five rules keep the building out of
play:

- **One camera for all six faces.** `stand` makes a `CubeCamera` only to read
  the six orientations from; one `PerspectiveCamera` is turned to each and
  draws it. A cube's own six cameras build every surface six times.
- **The first capture goes the way the rest do.** `capture(at, room, draw)`
  takes the six faces, prefilters and shows the picture in one call, through
  that same camera. `PMREMGenerator.fromScene` uses a camera of its own, so
  nothing it builds is found built by the captures that follow.
- **Dressed, then captured.** `mirror.dress` runs before the first capture. A
  surface dressed afterwards is a new surface to the renderer. For the same
  reason the first capture waits, two seconds at most, while a height field is
  still being worked out (`reliefPending`, `gen3d/relief.js`): relief landing
  on a wall after the capture had that wall built again in play.
- **Shadows settled at the capture.** The shadow budget (`gen3d/gpu.js`)
  decides which lamps cast once thirty pictures have passed with nothing new
  built, and a lamp given its shadow back is a change of lights: every lit
  surface is built again. `settleShadows(renderer)` is called after the first
  round of the first capture, when the whole level has been drawn and counted.
- **The view is looked round once.** `_warmSurfaces` turns the viewer's own
  camera six ways and draws through the normal path, four seconds at most, so
  what is behind the player is not built the first time they turn.

Never draw a capture through the viewer's camera to share its shaders: a
capture hides the game's actors, lights riding on them included, so the two
uses disagree about the lights and every surface is rebuilt at every render.

**What a shader costs to build, and how many there are.** All of the cost is
JavaScript, in `NodeBuilder.build()`: the pipelines the device compiles from
the result take 35 ms for a whole level. `registerPairs` makes three repairs
to that (`gen3d/gpu.js`, "What a shader costs to build"):

- **Types are worked out once.** Asked for its type, an operator or a maths
  node of r182 asks each of its inputs for theirs, down to the leaves, and
  remembers nothing; the list of nodes met is searched from the start for
  every node. While a shader is written out the type of such a node is now
  kept, and the lists are checked through sets. A lit, dressed surface went
  from about 100 ms to 25 to 40 ms.
- **Surfaces dressed alike are one shader.** See `dressAlike` and `ofMaterial`
  under "Two renderers". The materials stay apart, so an edit to one surface
  reaches no other; what they share is the shader.
- **A solid caster casts a plain shadow.** three makes a colour for the shadow
  pass anew for every material with a map or a colour node, and nodes made
  anew are a shader built anew: 112 for the casters of three lamps. A caster
  that is not see-through, cut out or given a shadow colour of its own is left
  the light's own plain colour (`plainShadows`), and the three lamps build 15.

Measured on 30 November 2026 in headless Chrome on Apple silicon, WebGPU at
High, instant dungeon game, from the click on "Build and play": the game runs
after 2 s and is playable after 4 s (3.6 to 5.4 s over the runs), where it was
13 to 18 s. 130 to 190 shaders are built in that time, 2 to 2.7 s of building,
where it was 345 shaders and 18.8 s. From then on it draws 56 frames a second
with none over 32 ms. While it prepares, the viewer shows "Preparing the light..."
(`isPreparing`, WebGPU only). GLSL compiles its programs as they come into
view and is not warmed. `viewer.shaderTally()` gives the count and the time
(`shaderTally` in `gen3d/gpu.js`); `test/instant-game.browser.test.mjs` holds
the game to 10 s, 230 shaders and 5 s of building.

Of some 150 lit shaders, the capture's camera builds 24 and the viewer's 67.
The capture draws the level in two states, before and after the shadows are
settled, a dozen kinds of surface each. The viewer's camera draws it in three
or four, and only the last is kept: the frame that validates the build
(dressed for wear, shade and rain, two lamps casting), the frames before the
capture once relief has landed, those again when a light that stopped casting
has retired every shader (`retireShadows`), and the level as it is played
(reflections dressed, the third lamp given its shadow), which the look round
builds. It also draws what the
capture leaves out: the game's actors, and an instanced mesh is a shader of
its own to three, which keys it by the object. About a second of the four is
spent on states that are thrown away; drawing nothing through the viewer's
camera until the capture would save it, and has to keep the lamps' kept
shadows and the detail culling in step (`_lampShadowFrames`, `_updateDetail`).

While editing (`editMode`) there is no notice and no look round: the scene is
built again at every change, and a notice over it would take the clicks meant
for it. The lamps of a rebuilt level are new lights, so every kind of surface
is built again: 39 lit shaders for the capture, about a second, and some 35
for the eye. Placing a piece holds the editor for 1.1 to 1.7 s, where it was ten
(the same test holds it to 3 s). The capture builds each kind twice because
the scene's environment is the sky for its first round and the capture's own
picture for the second, and that texture is part of the key; see the trap
about texture nodes above before trying to spare it.

Tests: `test/reflections.test.mjs` (rooms, when a capture is due, the dressing
on both renderers, one camera for every face of every capture),
`test/relief.test.mjs` (a height still on its way is known),
`test/reflections.browser.test.mjs`, which checks on both renderers that a
panel's image in a polished floor is under the panel, that it is not without
the bend, and that it is still there after a walk, and
`test/instant-game.browser.test.mjs`, which plays the first seconds of a game
and fails on a stalled frame or a lamp whose shadow changes.

### Rain: what falls and what it wets

**What falls** (`src/engine/weather/RainLines.js`; under nodes `rainNodes` and
`splashNodes` in `gen3d/viewerNodes.js`). Rain and snow are one field of
instanced quads that repeats round the camera. A drop stops where it lands:
`rain.land(heightAt, floor)` gives each one the height of the highest thing
under it, from the same survey from above that the puddles use (`topAt`), so
nothing falls through a roof, into a room or under the ground. A streak is the
blur of one falling drop: soft across, thinning to nothing at both ends, no two
alike in weight, length and speed, and lit by the place, so rain at night is
not white. It is never drawn thinner than a pixel and a half; thinner than that
it flickers from frame to frame, so it is drawn at that width and fainter.
Where a drop lands it throws a small crown and leaves a ring on that surface
(`RainSplashes`). Test: `test/rain.test.mjs`.

**What it wets.** `gen3d/wetness.js` wets what the rain reaches, by shape and
by shelter, in every scene that takes the measured shade.

- **Shelter** is the shade's own 3D texture read straight up: under a canopy
  or indoors nothing gets wet. No texture is added, so a wet level casts as
  many lamp shadows as a dry one.
- **A film** comes in seconds: porous surfaces darken, roughness falls, more
  on what faces up.
- **Standing water** gathers where the ground is low. When it first rains the
  ground is surveyed from above (up to 1024 cells a side) and each vertex is
  told how far it lies under the ground about it (`wetLow`): the gutters of a
  cambered road fill and its crown does not, a dip in a field fills and a
  slope holds nothing. Flat slabs pool by a slow noise. Puddles are level,
  mirror the room (they are not shaded a second time: `shadeMirror`), and
  carry rain rings while it rains.
- **Time.** A film rises in about five seconds and dries in seventy; puddles
  fill in about sixteen and outlast the film.
- **Nothing is drawn on the lens.** Drops and impact rings on the screen were
  removed on 30 November 2026: they read as an overlay, not as weather.
  `setScreenDroplets` is kept as a name that does nothing, so stored scenes
  that call it still build.
- A wet colour is never the power of a channel under nothing. A tint laid on by
  vertex can leave a channel a hair below zero, and its power is not a number;
  one such pixel in the picture a level is lit by is spread over all of it when
  that picture is blurred, and every surface went black the first time it
  rained (`wetBase`, in both shaders).

A surface stays dry with `material.userData.wet = false`. Tests:
`test/wetness.test.mjs`, and `test/wetness.browser.test.mjs` for a street on
both renderers (the gutter holds water, the crown is wet, under the canopy
nothing changes, and the two renderers agree).

### Lamps as fixtures, and their beams

`H.lamp({kind})` (`gen3d/lamps.js`) returns a street lamp, wall sconce,
ceiling pendant, strip batten, lantern, bollard, floodlight or lit sign: a
toned metal body, a glowing lens and the light itself. Whatever is fixed to a
surface throws its light away from it as a spot (a pool on the floor, a
scallop on the wall), so nothing is burnt white behind the fitting; a lantern
and a bollard light all round. `power` multiplies the kind's own strength,
`on: false` gives a dark fitting, `flicker` a guttering one, `light: false` a
lamp that glows and lights nothing. Fixtures of one colour share materials,
and past `LAMP_LIGHTS` lit fixtures the rest only glow.

After a level is built, `settleLamps` has its lights and lamps agree:

- a light with nothing to come from gets the fixture its place calls for (a
  sconce on the nearer wall, a pendant under a ceiling, a post over open
  ground, a bollard or lantern near it), in the light's colour and carrying no
  second light;
- a light named as fill, bounce, moon and the like, or one with no reach, is
  left alone;
- a drawn lamp that glows and lights nothing gets a light, the largest first,
  six at most.

Spot lights are level lamps like point lights: the nearest cast shadows, and
in haze a lamp that points is seen as its beam. The halo integral of
`gen3d/volumetric.js` is taken over the stretch of each view ray inside the
lamp's cone (`inCone`; `coneSpan` is the same in JS for the tests), three
cones deep for a soft edge, and stops where the beam lands.

Tests: `test/lamps.test.mjs`, `test/volumetric.test.mjs`, and
`test/lamps.browser.test.mjs` (the air under a street lamp is lit, the air
over it is not, on both renderers).

### Rooms behind windows

Every pane made by `H.window`, or dressed from a rectangle pasted on a wall,
shows a room behind it (`gen3d/rooms.js`). No room is built: the pane carries
the size of its opening and a number of its own in two vertex attributes, and
the shader follows the eye's ray into a box behind the glass and paints what
it lands on (far wall with a picture and something standing against it, side
walls, floor, ceiling, one lamp, curtains at the glass). The room stays put as
the viewer walks past. By day it is a dim depth under the sky's reflection.
As the hour goes (`ROOMS_LIT`: none by day, most at night) rooms light up one
at a time over about a quarter of a minute; a window asked for with `lit` is
always on, in its colour. One glass serves every window of a scene and no
texture is read. Tests: `test/rooms.test.mjs`, `test/rooms.browser.test.mjs`.

### Homes and interiors

`H.home({kind, width, depth, seed})` (`gen3d/furnishing.js`,
`gen3d/furniture.js`) builds a one-storey building someone can walk into:
walls with real door and window openings, a floor 0.15 m above the ground, a
roof and chimney, and rooms chosen from its kind and size (house, cottage,
shop, tavern, office, workshop, smithy). Each room is furnished by rule as one
household's choice: furniture grouped by use, backed to walls where it
belongs, clear of every doorway, with a walkable path between doors, a lamp,
and small things left out. The same seed gives the same home.
`H.furnishedRoom` furnishes a room the scene built itself, and
`H.furniture(kind)` returns one piece at human scale.

Scenes that draw houses as named boxes or furniture as blocks are upgraded in
place by `upgradeHomes` (levels and games) and `upgradeFurniture` (every
kind), which retire the sketch and keep its footprint, facing and colour. In a
game, `H.home.solid(GAME, house)` registers walls, furniture and floor so the
doorways stay open. A home is merged per material and uses standard materials
only, so it renders on both backends.

Limits: one storey; a hut under about 14 m² gets a stool and no table; at most
six sketched houses are rebuilt in a scene; chairs at tables are not solid in a
game; a game that had already called `GAME.solid` on a sketched house is not
registered again. Test: `test/furnishing.test.mjs`.

### What is too small to see

`gen3d/detail.js` leaves out of the picture, and of the shadows, whatever is
under a few pixels tall from where the camera stands (`DETAIL_PIXELS`: 4 at
Low to 1.5 at Ultra), and brings it back once it is 1.4 times that, so
nothing flickers on the threshold. Every mesh under 12 units across is
watched, a made window, door or lamp as one thing; whatever glows, is
instanced or skinned, or sets `userData.detail = false` is always drawn. It
works through the camera's layer, never `visible`, so a game's own hiding and
showing is untouched. A sixth of the scene is measured each frame, all of it
before a snapshot, and everything is drawn while a level's lamps draw the
shadow maps they keep. Tests: `test/detail.test.mjs`.

### Road vehicles

`H.vehicle({kind})` (`gen3d/vehicles.js`) returns a finished car, van, lorry
or bus. A model fills a table of numbers well and places a vertex badly, so a
vehicle is a table: sections measured along its length (half width, deck,
shoulder and sill heights, corner round), its axles, its cabin. The body is
skinned through the sections, the arches are cut round the tyres at full
steering lock, the glass is let into the pillars, the lamps sit in pockets
and the doors are the gaps between panels. It is merged geometry on plain
physical materials: it exports, and neither renderer needs a shader for it.

| Option | Meaning |
| --- | --- |
| `kind` | `hatchback`, `sedan`, `coupe`, `suv`, `pickup`, `van`, `truck`, `bus`, or a word that means one (`taxi`, `lorry`, `jeep`); `vehicleKind(word)` says which. |
| `length` | Metres; the kind's own when left out (4.05 m for a hatchback to 11.5 m for a bus). Everything scales with it. |
| `paint`, `trim`, `seed` | Body colour, the colour of what is not painted, and the number a colour is drawn from when none is given. |
| `lights` | `'off'`, `'on'` (head and tail lamps lit) or `'brake'`. `beams: true` adds two spot lights for the head lamps; none are made otherwise, since a level may hold dozens of cars. |
| `detail` | `'near'` (about 45,000 triangles), `'mid'` (about 11,000) or `'far'` (about 2,000). |
| `stations`, `axles`, `cabin` | A table of the caller's own in place of a kind's. |

It stands on y = 0 with its nose along +Z, which is the way the game runtime
drives an actor left unturned; left is +X. The wheels hang on pivots named
`wheel_fl`, `wheel_fr`, `wheel_rl` and `wheel_rr`: `H.vehicle.steer(car,
radians)` turns the front pair (to `STEER_LOCK` at most), `H.vehicle.spin(car,
metres)` rolls all four by a distance driven, and `H.vehicle.setLights(car,
state)` changes the lamps. `car.userData.vehicle` holds its measurements.

A level or game is told to ask for its vehicles, and the helper is offered to
a single object whose brief names one. For what was stacked from boxes
anyway, `upgradeVehicles` (`gen3d/sceneUpgrade.js`) runs with the other scene
upgrades in every kind of scene: a group named for a vehicle, or an unnamed
one with a wheel at each corner in a scene whose brief asks for traffic, made
of 3 to 48 plain primitives, longer than it is wide and no flatter or taller
than a vehicle is, is replaced by a vehicle of that kind (from its name, else
its size) at the same length, on the same spot, in its body's colour, lit if
its lamps glowed, and facing the way its lamps or cab say. The boxes are
retired, not removed. One object that is itself a car is left as its author
built it; a car in a diorama is upgraded. With many in a scene the lighter
tiers are used (near up to 4, mid up to 12, far beyond). A drawn style
(low-poly, voxel, toon) is left alone, as for every upgrade.

Known limits: the kinds share a small number of faces (a sedan, hatchback and
SUV differ in proportion more than in front end), lamps are flat close up,
nothing has texture coordinates, and the far tier's wheels have twelve sides.

Tests: `test/vehicles.test.mjs` (sections, arches against the tyres at lock,
pivots, tiers, lights), `test/scene-upgrade.test.mjs` (which stacks of boxes
are cars and which are not; length, place, paint and facing kept).

### Stones, prisms and solid glass

Glass bends blue light a little more than red: the spectrum from a prism, the
fire in a cut stone. three.js draws it for a `MeshPhysicalMaterial` that lets
light through (`transmission`), has depth for it to cross (`thickness`) and is
told how far its colours part (`dispersion`). Scenes seldom set all three: a
ruby is given a colour and an index, and is drawn as red glass with no depth,
where nothing bends. `finishOptics(root)` (`gen3d/optics.js`, every kind)
reads a built scene once more:

- It concerns materials with `transmission` of at least 0.5, an index of at
  least 1.4 and full opacity. Water and every other liquid is left exactly as
  it was made (`isFluid`: the engine's fluid flags, or a name such as water,
  potion, wine).
- A stone is a `MAT` gem preset, a faceted solid (an octahedron, icosahedron,
  dodecahedron or tetrahedron with no subdivision) or a name that says so (gem,
  diamond, crystal, prism and the like). With no thickness it is given half
  its smallest side.
- Dispersion comes from the Abbe number of what the material is (`ABBE`, by
  name or by index). A stone is drawn with three times one crossing's worth,
  up to 1.5, since light crosses a real stone many times. Plain glass keeps
  the true figure, and only where it is thick (a quarter of its smallest side
  or more): a block shows a fringe at its edge, a pane or a bottle nothing.
  The effect is slight by nature: look for it at edges against a bright and
  dark background.
- A dispersing material stops being blended (`transparent = false`). It
  needs no blending, and the node renderer of three r182 draws coloured
  outlines on one that is.
- What a scene set for itself is kept, and what the pass set is worked out
  again on the next run, since a preset is shared between scenes whose stones
  differ in size. `material.userData.optics = false` or
  `root.userData.optics = false` turns it off; a drawn-style scene is not
  touched.

Tests: `node --test test/optics.test.mjs`; the browser suite above draws cut
stones, a prism and a flask on both renderers.

### Worlds of blocks

A thousand boxes are a thousand draw calls and twelve thousand triangles,
nearly all of them faces pressed against another block. Games made of blocks
keep the cells and draw, for each run of like faces in a plane, one rectangle
(greedy meshing), a chunk at a time (`gen3d/voxels.js`).

- **`H.voxels({size, palette})`** is such a world, for objects, levels and
  games: `fill(from, to, kind)`, `set(x, y, z, kind)` (0 clears), `get`,
  `heightAt(x, z)` and `object` to add to the scene. A kind is a whole number
  from 1 with a colour or a material of its own. It is drawn when the scene's
  code has run, and a block changed later remakes its own chunk of 16 cells
  cubed and no other. The generation contract teaches it for a brief that
  asks for voxels or a world of blocks (`BLOCK_SUBJECTS`).
- **Boxes stacked by hand** are merged for the scene that did not ask: in a
  drawn-style level that is not a game, at least 96 boxes of one size on one
  grid under one parent, most of them touching, with plain opaque materials
  that no shader of the scene's own is patched into, are drawn as their shell
  (`mergeBlocks`). The 488-box keep of the
  browser test becomes one mesh and looks the same. The boxes stay in the
  graph, hidden (`userData.retired = 'block'`), because a script may hold any
  of them: the viewer checks every twentieth frame, and the first block found
  moved, turned, recoloured, shown or taken away puts its whole build back as
  boxes (`watchBlocks`). A box whose `userData` names a use (door, pick,
  enemy, physics and the like) keeps its own mesh. `root.userData.mergeBlocks
  = false` turns it off.
- Games are left alone: their rules reach blocks in ways the watch cannot
  see. A game that wants many blocks uses `H.voxels`.

Tests: `node --test test/voxels.test.mjs`; the browser suite above merges a
keep, compares it with the boxes drawn apiece, and moves one.

### The object studio

A generated object is shown in a studio (`gen3d/studio.js`, 28 November 2026) lit to
describe its form, not on a flat grey card:

- **Lights.** A white key from the front, a weak fill on the camera side, and a rim
  and a kicker from behind on opposite sides that draw the outline. All stay white so
  authored colours are not tinted (`STUDIO_LIGHTS`, `STUDIO_PLACEMENT`).
- **Softboxes.** The environment the object mirrors is a dim room with a large key
  box, a dim fill, two tall strips behind and a top light (`STUDIO_PANELS`). The dark
  gaps between them are what make polished metal read as metal.
- **Backdrop and floor.** The backdrop is brightest behind the subject and falls to
  near black at the corners. The floor has no edge: it fades into the backdrop,
  takes the key light's shadow and a contact shadow sized to the footprint and, on
  High and Ultra, carries a softened mirror image of the object (a second draw of
  the object only; Low and Medium skip it).
- **Metering.** Each object is metered once after it loads: a 48-pixel frame of the
  object alone under the studio lights sets the exposure, part of the way towards a
  middle value and never more than a quarter either side of the usual setting. A
  dark chest is opened up and a pale bowl held back, while the floor and backdrop
  are compensated so the stage looks the same for both. `viewer._studioMeter` and
  `viewer._studioExposure` hold the reading and the result.

The stage is not part of the object: it is excluded from bounds, saving and export.
In the Environment presentation the studio floor and mirror are hidden and only the
contact shadow remains.

Scanned surfaces on generated objects are mapped at their real size
(`gen3d/texelDensity.js`). A model lays `MAT.scanned` on boxes of every size with
the coordinates each primitive is born with, which squeezes a whole photographed
wall of timber onto every plank. Boxes, panels, extrusions and cylinders that kept
the default `repeat` are refitted so that a metre of surface shows a metre of scan
(`SCAN_SPAN`, by family), grain runs along the length of each part, and neighbouring
parts start at different places in the photograph. Which way a scan runs is read
from the image when it loads and kept as `material.userData.grain`. A repeat or
coordinates the model chose itself, spheres, lathes and custom geometry are left
alone; an object smaller than a tile still shows most of one. The coordinates are
baked into the geometry and travel with a GLB export. The same pass runs on levels
and games, whose sizes are real metres already. A primitive whose coordinates
already leave the unit square was laid out by its builder (terrain mapped by the
metre, for example) and is left as it is. A material may ask for its own tile with
`material.userData.span` (metres); open ground uses it to lie in wider tiles than a
prop, so its repeat does not show as a grid from above.

Limits: the mirror image is uniformly soft and does not sharpen where the object
touches the floor. Metering runs once, from the opening camera angle. Round
objects are framed by their bounding box and sit smaller in the frame than square
ones. The Environment presentation for objects still uses the viewer's default
ground and was not reworked. The studio cannot repair what a model builds wrongly:
floating or misplaced parts are shown as built.

Tests: `node --test test/studio.test.mjs test/texel-density.test.mjs`; the studio,
the meter and timber mapping are also checked in real WebGL by
`test/generation-rendering.browser.test.mjs`.

### Water

Water in generated objects and levels is one surface (`gen3d/water.js`, 28 November
2026) that the model reaches through two helpers. It is drawn after everything else
in a pass of its own, reading the finished frame and its depth, so you see the bed
through it rather than a mirror laid over the scene.

- `FLUID.oceanWater(geometry, {color, clarity, waves, wavelength, direction, foam,
  caustics, ripples, shore})` is for a sea, lake, pond, pool or moat. `geometry` is
  a flat sheet at the water level. A scene that hands over something else that
  says where water was meant is given that water rather than a failed build
  (`waterSheet` in `gen3d/water.js`, also behind `FLUID.surface`): the mesh the
  sheet was put on (the water stands in its stead, where it stood), a width and
  a depth, or `{width, depth, y}` or `{radius}` alone. `color` is the colour of deep water, `clarity`
  the metres until the bed is lost, `waves` runs from 0 (still) to 1 (rough).
  Defaults follow the size of the sheet, so a pond gets ripples and a bay gets
  swell.
- `FLUID.basinWater({radius, y, depth, color})` is the same surface tuned for a
  fountain basin or a filled vessel: clear, nearly still, with light on the bed.

What it draws: trochoidal waves that move the surface where the sheet is fine enough
to bend, wave and ripple normals for every pixel, the scene refracted through it,
colour lost with depth (red first), light gathered into drifting streaks on the bed,
lace foam where it meets a shore or a hull and on steep crests, and the sky and sun
mirrored more at a shallow angle, which is what gives a low sun its glitter path.
With the camera below the surface the whole view is hazed, lit from above and
crossed by sun shafts.

Ripples and foam are drawn from gradient noise with its slope worked out
alongside (`waterNoise`). Each corner of its grid gives a tilt, not a height,
so hills and hollows lie across the grid and no square shows on a pond seen
close; the value noise it replaces drew the surface as small muddy tiles.
Nothing in it is a sine of position, so it is the same on every graphics card
and does not band far from the middle of a scene. Foam is a raft of bubbles
(`waterLace`): white along the walls between them, a net as it thins, and, once
a bubble is smaller than a pixel, the white it adds up to, so foam far off is a
pale band and not a crawl of sparks.

Everything is measured in the model's own metres: an object that the viewer rescales
keeps its waves, depth colour and foam in proportion. Water casts no shadow, is lit
by the scene's lights with the shadows already drawn that frame, is found by its
material each frame (so an editor's copy of a water mesh is water too) and keeps
only plain flags in `userData`. Outside the pass (a light probe, a GLB export, a
viewer without post-processing) the same material falls back to its own lit colour;
basin water keeps its physical transmission there.

A model should build the bed, the banks and whatever is submerged, and must not add
reflection planes, caustic planes, foam meshes or a second surface; the generation
contract and `src/skills/threejs/recipes/water.md` say so.

Limits: water is not clipped out of an open hull that sits below the waterline, so
a low boat shows water inside it. The submerged view switches on by camera height
and has no split waterline. Ambient occlusion, depth of field and level air run
before the water and treat it as absent. Of the instant worlds (`H.world`) only
the island has water. In headless Chrome on an Apple M1 Max at 1280×760, High tier, the cove fixture
stays at the 60 FPS frame cap with the water on, which shows no shortfall but not
how much headroom is left; nothing slower has been measured.

Open water runs to the horizon. `carryToHorizon(water)` adds a ring of a few large
still panels around a plane or a disc of water, out to 3 km, sharing its material;
the waves of the near sheet die away over the outer 14 % so the join does not show.
Both are marked `excludeFromBBox`, so the camera and the sun's shadow map still fit
the land. The viewer does this (`openSeas`) for any water surface that the rest of a
level or a game stands inside, so a model only lays a sheet somewhat wider than its
land. Only a rectangle or a disc can be carried on, so water laid over anything else
(a block, a polygon, a slab cut into segments, which `FLUID.oceanWater` accepts as
readily as a plane) is first laid again as the rectangle or disc over all it covered
(`relayWater`); a lake keeps the outline it was drawn with. Far from the camera each wave fades as it nears the size of a pixel and its
lost detail widens the sun's glint, and trains of waves swell and die away in
patches, so a sea seen from above settles into a sheen instead of stripes.

What counts as a sea, and what is done to it (`openSeas`, `settlePonds` in
`gen3d/sceneUpgrade.js`):

- Land is what stands above the water level. A sheet is a sea when it lies around
  all of that land and nothing reaches out from under it by more than a tenth of its
  width. A pond on a plateau, a pool on a roof and surf along a beach all have
  ground reaching out from under them and stay where they end. Only a floor named
  as the sea's own (`seabed`, `sea_floor`, `ocean_bottom`) may be wider than the
  sheet.
- Land is measured where it is dry, not by its box (`standsOut`): a terrain mesh
  that dips under the water at its edges is an island in it, though its corners
  reach as far as the sheet does.
- A sea off a coast opens too. A side of the sheet is open when nothing lies beyond
  it, the sheet spans nine tenths of the world along it and runs a quarter of the
  way in, and no land stands at it. The sheet is then carried on through every
  side, behind the land as well, unless ground lower than the water lies beyond a
  side: there only the open sides run on (`carryToHorizon(water, reach, {sides})`).
  A coast is therefore shown as land with the sea around it, not as a mainland.
- A sheet must cover its own box to be a sea (`sheetCover`, at least 45 %). A river
  that winds across a level as a ribbon or a tube has a box as wide as the level
  and covers a sliver of it: it is carried nowhere and drowns none of the ground.
- A model often lays a broad flat floor a few centimetres under the sea. Every wave
  breaks through such a floor, and it showed as a pale square with an edge in the
  middle of nowhere. A flat-topped floor within reach of the swell and the foam
  (`waterSwell` × 1.5 plus twice the foam width) is retired
  (`userData.retired = 'seabed'`); a floor deeper than that is kept and seen
  through the water.
- A bare sheet has no shore to shade. `supposeBed(water, {shelf, shapes})` gives it
  one: sand falls away from the footprint of whatever stands in the water (up to
  four discs or turned rectangles, measured at the waterline in the sheet's own
  coordinates) and is lost with depth, so an island has turquoise shallows and deep
  water beyond. Boats, piers, bridges and posts are not shores. The shelf takes the
  colour of the retired floor when that was sand.
- Towards the rim of the moving sheet the see-through bed and the shore foam fade
  out (`vWaterStill`), so nothing under the sheet ends in a line where the still far
  water begins. A wave's back never mirrors below the horizon, which used to draw
  the ground of the sky picture as brown streaks at a low camera.
- A sheet laid on the ground like a rug (most of nine probes under it hit something
  within a few centimetres) is a pond: `supposeBed(water, {basin})` takes it to be
  dug, deep in the middle and shallow at the banks of a disc or a rectangle, and
  calms its waves. Water with real depth under it is left alone. The sheet is
  given a polygon offset, so it does not flicker against the lawn it lies on.
- A swell breaks on land and nowhere else. Water wide and rough enough for surf
  (`surfDepth`: 30 m across with `waves` of 0.3 or more, or `surf` given; never
  a river) keeps a map of its bed seen from above, 256 cells a side
  (`BED_CELLS`): how deep it is and how steeply it shelves. `soundSeas(root)`
  fills the map once the land has its shape (`soundWater`), from the scene's
  ground and rock and anything else at least 10 m across; a boat, a jetty or a
  buoy is not a shore. Lines of foam follow the shore in where the bed shoals.
  Open water, water over a level bed and a wave that meets a wall do not
  break, and a crest out at sea only glows. A bed that was supposed (the shelf
  or the basin above) counts where nothing real lies nearer the surface, so a
  lake laid on a lawn is not one shoal of foam. Call `soundSeas` again when the
  land changes.
- In Orbit the camera is kept above an open sea (its level plus its swell plus
  0.4 m). Explore walks on the ground and wades no deeper than a metre; games
  move freely and can go under.

The engine's own island (`H.world`) already has its bed and shore and is untouched.

Which side of the surface is being looked at is decided by whether the camera is
above or below it, not by which way the sheet's triangles are wound. Generated
scenes turn their planes either way up; winding once decided the look, and a sheet
laid face down was drawn as its own underside.

Tests: `node --test test/water.test.mjs test/scene-upgrade.test.mjs`; with the
preview running, `test/generation-rendering.browser.test.mjs` checks fountain water
in real WebGL and `test/island-production.browser.test.mjs` the open sea, the shelf,
the pond and the camera floor.

**Comparing two pictures of water.** Water never holds still, and three things
move it that a comparison has to hold: the water's clock (`WaterPass.time`
under GLSL, `WaterLens.time` under nodes), falling water's own clock
(`performance.now()`), and the viewer's slow turn of an object, which eases to
a stop after it is switched off. One more is the graphics driver's: the first
time a page compiles the water's shader, the sines its ripples are made of can
round differently from every later compile of the same source (seen on
Apple's Metal), and the ripples fall elsewhere. Draw the scene once before
the two pictures that are compared, as the basin test in
`test/gpu-rendering.browser.test.mjs` does.

### Trees, water and ground in every kind of scene

The water, the grown trees and the photographed surfaces were first reachable only
through helpers, and a model asked for an island does not call them: it lays a flat
blue sheet and stands green balls on brown sticks. Three things now bring the
engine's work to objects, levels and games alike (28 November 2026).

**Helpers a model can call** (`gen3d/vegetation.js`):

- `H.trees(kind, placements, {height, color, snowy, seed, focus})` returns one group
  of grown trees. `kind` is `'broadleaf'`, `'pine'` or `'palm'` (other names fall to
  the nearest; unknown ones to broadleaf). `placements` are `[x, groundY, z]`,
  `[x, groundY, z, scale]` or `{x, y, z, height, scale, rotation, color}`.
- `H.tree(kind, {height})` returns one tree at the origin of its group.

- `H.rocks(placements, {size, color, kind, seed})` returns one group of boulders and
  `H.rock({size, color, seed, kind})` one boulder standing on its origin
  (`gen3d/rocks.js`). `size` is metres across or `[width, height, depth]`;
  placements are `[x, groundY, z, size]` or `{x, y, z, size, rotation, color}`.

All of these return at once, with no `await`: the bark's photograph is filled in when it
loads, and the viewer waits for it before the first frame. A tree is exactly the
height asked for at every detail level. Any number of trees is drawn as a handful
of instanced meshes: the 40 nearest `focus` (the level's entry, or the middle of the
stand) in full, the next 140 thinned, the rest as far trees. Leaf colours are
brought into the range of real foliage; blossom and autumn hues keep their hue.

**Stand-ins made into the real thing** (`gen3d/sceneUpgrade.js`), run by the viewer
on every build after inspection:

| Found | Becomes | Recognised by |
| --- | --- | --- |
| A level sheet, slab or block that stands for water | `waterSurface` over its top, in the hue it was painted | A name (`water`, `sea`, `lake`, `pond`, ...); or, outdoors in a level or game, blue and glossy or see-through across a fifth of the scene; or the blue sheet or block the whole scene stands in. See "What counts as water" below |
| A stick with balls or cones on it | A grown tree of the same height on the same spot | A matte, leaf-coloured sphere, icosahedron or cone resting on an upright wood-coloured cylinder or box; cones or a name choose the kind |
| Broad, low, matte, untextured ground in one colour | The bundled scan for grass, sand, earth or snow, tinted towards the painted colour | Its name, or its colour as written in the source (sRGB): green and pale yellow anywhere outdoors; brown and white only as the ground a whole level stands on or where it is named land (`island`, `terrain`, `hill`, ...), since they are as often timber and paving. What lies wholly under a water sheet is its bed, not the foot of the level |
| A box or a faceted ball that stands for a rock | A boulder filling the same box, on the same mesh, in photographed stone | Named `rock`, `boulder`, `stone`, ... (or unnamed inside a group that is), plain, not a slab, and not something a mason shaped (`stone_wall`, `step`, `pillar`, `gem`, ...) |
| Natural ground or water drawn as a rectangle | The same ground or water with a coast or a bank that wanders: corners gone, never straight for long | Ground that `findPlainGround` takes for grass, sand, earth or snow and that is an untouched box or plane; a pond, lake or river sheet lying on ground. See "Natural outlines" below |
| A thin strip lying on the ground, in a level or a game | A ribbon worn into the ground: dirt, sand or paving by its colour, soft wandering edges, stones along its sides | Named `path`, `trail`, `track`, `lane`, `walkway`, ...; 0.4 to 8 m wide and at least half as long again. With no name at all: the colour of earth or sand and three times as long as wide, or grey and four times, lying on upgraded ground from end to end and not over a pond or a river. A `road` or `street` is built, not worn (next row) |
| A thin strip named for a road or a pavement, in a level or a game | A cambered asphalt carriageway with a skirt down to the ground and a lane line; a pavement keeps its slab and gains a granite kerb on the side facing the road | `road`, `street`, `avenue`, `highway`, `lane`, ... 3 to 40 m wide; `pavement`, `sidewalk`, `footpath`, `trottoir`, ... 0.8 to 8 m wide; no thicker than 0.6 m. See "Roads" below |
| A slab of natural ground | Land: relief, hollows, banks or rock faces, with what stands on it carried along | Any flat-topped ground given grass, forest floor, earth, sand, snow or rock (`userData.groundFrom`). See "Land" below |
| A plain block that stands for a cliff, a plateau or a mountain | Rock ground, which is then made into land with rock faces | Named `cliff`, `crag`, `mesa`, `canyon`, `mountain`, `falaise`, ...; or `rock`, `ridge`, `plateau`, `hill`, `terrace`, ... when it is not grass or sand coloured; at least 3 m wide and 0.5 m high (`upgradeLandforms`) |

What counts as water (`findWaterSheets`):

- It is level, and no deeper than a third of its width. A sea is often modelled as
  a block of water metres deep: its top is the surface and the block is retired,
  walls and all. A tank as tall as it is wide is a volume to look into and is kept.
- What the sheet itself is called decides before what it was put in. `water` kept
  in a group called `terrain`, `ground`, `land` or `base` is still water; those
  names say where a thing lies. A group named for a thing (`solar_panel_array`,
  `table`) still says what its parts are.
- A material's name counts without the word for material: `waterMat` is water, not
  a mat.
- A name that is a place and can be seen through (`water_base`) is the water. A
  floor is a floor (`ocean_floor`), see-through or not.
- Named water may be sea green or indigo, not only blue. Unnamed water is judged by
  its colour, its gloss and where it lies: how far up the rest of the scene its top
  is (its own depth does not count against it), or that most of the rest of the
  scene stands out of it.
- The names cover the kinds of body and the words models use for them in English,
  French, Spanish, Italian and German (`brook`, `bay`, `fjord`, `estuary`,
  `ruisseau`, `lago`, `fluss`, ...). Standing water in a marsh (`swamp`, `bog`,
  `marais`) may be olive or brown and is drawn calm and murky.
- A name that is as often a building as the water in it (`pool`, `harbour`,
  `reservoir`, `puddle`, `piscine`) counts only on a thin or see-through sheet that
  carries the name itself, never through the group it is in: the walls of a
  harbour are not water.
- With no name at all, a thin, vividly blue, matte sheet lying on the ground is a
  pond when it is round and a river when it is four times as long as wide and runs
  half the length of the scene. An unnamed blue rectangle on the ground is left
  alone: it is as often a court, a mat or a tarpaulin.
- When the brief is about open water (`aboutOpenWater`: sea, island, beach, lake,
  harbour, boat, ...), a dark or dull sheet under the scene is its sea. Under any
  other brief the same sheet is a floor.
- A mesh with several materials is judged by the one on its top face.
- What shares a name or a colour with water and is not water stays as it was made:
  an island, a beach, a basin, a pool's coping, a swimming lane, a blue awning, a
  trampoline, a billiard table, an ice rink, lava.

Water that is not one level sheet:

- A sea laid as tiles (a grid of planes, four strips around an island) is one
  sea. Level rectangles of the same water (one level, one colour, touching edge
  to edge or corner to corner) are laid again as the one rectangle over all of
  them (`joinWater`), where that floods nothing: whatever the tiles left
  uncovered has to be land that stands out of the water. The joined sheet lies
  around its land and opens to the horizon like any other sea.
- A river laid as one tilted sheet runs down its slope (`lieOf`, tilted by more
  than about 2.5 degrees). It keeps the sheet it was drawn as, is lit as lying on
  the hillside, carries its ripples and foam the way it goes (`flow`), runs
  faster and whiter the steeper it lies (`rapids`), is as rough as it is wide and
  has the depth of a stream. It has to be named for water, or be a long blue
  strip lying on the ground across half the level; it is never opened as a sea,
  its banks are not redrawn, and nobody is taken to be under water inside its
  box.
- An upright or steep sheet named for falling water (`waterfall`, `falls`,
  `cascade`, `weir`, `chute`, ...) falls (`fallingWater`): clear over the lip,
  breaking into white strands that quicken on the way down, frayed at its sides
  and all spray at its foot. Level water under its foot is white along the whole
  line it lands on (`churnWater`, `uWaterChurnLine`), further out the further it
  fell; a thin thread from a height does not whiten a lake. A fall drawn as one
  flat upright sheet is given the depth falling water has (`fallSheet`): three
  sheets (`FALL_LAYERS`), one against the rock and the others thrown clear of
  it, cut finely enough to curve outwards as they fall. Which way is clear, and
  how fast the water leaves the lip, is told once the scene round it is known
  (`faceFall`): towards the water it lands in, or away from what stands behind
  it. Thin water lets the shade behind it through, whole water is glass and
  broken water matt, and the fall ends in the spray it raises (`fallMist`:
  soft lit clouds that rise from the foot and drift out) and not in a line. A
  curved curtain or a chute down a slope is kept as drawn.

Light gathered on the bed plays only over what faces up, so a quay wall or a cliff
under water is not striped down its length.

What is still shown as it was written: an upright blue sheet with no name for a
fall (it is as often glass), tiles kept under a turned group, a river's course,
and water lying on terrain of the model's own making or in a basin, whose outline
is wherever the ground rises through it. The contract still asks for level
reaches joined by `FLUID.stream`.

The stand-ins are hidden, not removed (`visible = false`, no layers,
`userData.retired`), so the scene's own animation and gameplay still find what they
refer to and saved source is never rewritten. Nothing is upgraded when the brief
asks for a drawn style (low-poly, voxel, toon, flat-shaded and the like), or on any
part marked `userData.asAuthored = true`; a level or a game in a drawn style also
keeps its hard edges and unworn faces. The brief decides (`keepsAuthoredScene`), not
what the model called its own work: a title of "Low-poly island park" under a brief
that said "an island" holds nothing back, because models reach for those words
unasked. The workspace hands the viewer the brief of the scene it shows
(`describeScene`) before the first draft is drawn and when a saved item is reopened.
Only a viewer that is given code and no brief at all (the mint preview, for one)
goes by the scene's title and description.

**Natural outlines** (`gen3d/naturalOutline.js`). A model asked for an island
reaches for a box and for a pond lays a square sheet, and land with four right
angles in a square of sea reads as a tile. `shapeNatural` runs after the water and
the trees are recognised and before the sea is opened, in objects, levels and
games, and redraws every natural rectangle:

- The outline is a rounded rectangle walked along its perimeter and pushed in and
  out by seeded noise, so the same source always gives the same coast. A slab is
  rebuilt as its top, a sloped bank and an underside; a hilly sheet has its
  vertices drawn in; a thin lawn or a pond lying on other ground is clamped to what
  carries it. A sheet three times as long as wide is a river: its banks wander and
  its two ends stay where they were.
- Nothing is left standing in the air or the water. The outline is held out under
  whatever touches the rectangle at its level: buildings, trees, the level's entry,
  exit and spawn, and water that lies on it or stops against it. Something in a
  corner keeps that corner as a spit.
- Only what nature made is redrawn. A side that another thing lies against stays
  straight (a kerbed lawn, two terrain tiles that share an edge), and built ground
  and built water keep their shape: a pool, a canal, a court, a pitch, paving.
- A sea laid under land stops against the new coast and still opens to the horizon.
  The supposed sand shelf follows the new outline (`geometry.userData.shore`),
  scans stay mapped by the metre (`userData.shaped`) and scattered grass and stones
  keep to the land (`userData.outline`, `onShapedGround`).
- A square is kept when the brief asks for one (`asksForSquare`: "a square
  island", "a rectangular pond", "une île carrée", and built or tiled grounds such
  as a chessboard, a voxel world or a football pitch; "a market square" is a place,
  not a shape), in a drawn style, and on anything marked `userData.asAuthored`.
  `WORLD_SURFACES` tells models the same rule, so new source arrives with outlines
  of its own.

Not redrawn: land of any other construction (extruded, merged or sculpted meshes
are taken to have the outline their author meant), and a river's course, which
stays as straight as it was laid between banks that wander.

**Rebuilding a stored result.** A history entry is code, and what it looks like is
the engine's doing, so its picture goes stale when the engine changes. `Rebuild` on
a history card builds the entry again with the engine as it is, shows it, and
replaces the entry's preview and saved views (`updateObjectPreview` in
`stores/inferenceStore.js`) and the thumbnail of any project level or object made
from it. The prompt, code, provenance and any token are untouched, no model is
asked, and no entry is added. A result that no longer builds says why and keeps
its picture. `Retry` is the action that asks the model again from the same prompt:
the new result takes the place of the entry it was asked from
(`replaceObjectInference`), at the same position in the history, and a project
level made from that entry and not edited since is replaced with it. A tokenized
entry is a record of what was minted, so it is kept and the new result is added
beside it; a retry that fails leaves the entry as it was.
The actions of a 3D history card wrap onto further lines, so none is left behind a
sideways scroll.

A history picture is a JPEG no wider than `PREVIEW_EDGE` (1280 px), not the
canvas as it stands: on a dense display that was a PNG of several megabytes,
kept twice in each entry of a history that is written whole on every save, and a
card hides a picture that fails to load. A generation whose first picture could
not be taken is pictured once more just before it is saved. Entries saved
earlier keep the picture they have until they are rebuilt.

**Rocks** (`rockGeometry`). A boulder starts between a ball and a block, is cut by
seven planes that leave it flat faces, is swollen and pitted by noise, stands on a
flattened base and is scaled to exactly the box asked for. Each face is mapped from
the side it mostly looks to at real size (`ROCK_SPAN`, 2 m a tile), so stone is the
size of stone on a pebble and on a crag. The scan follows the painted colour and
what grows around it (mossy among trees and grass, bare by the sea, sandstone for
warm tones) and is tinted and levelled to the brightness that was painted.

**Ground that is walked on** (`gen3d/groundCover.js`). Scanned
ground gets slow changes of tone across metres and is laid over itself at another
scale so its repeat does not show from above (`varyGround`). Flat-topped ground is
scattered with instanced grass tufts, pebbles and what else belongs on its kind,
kept off whatever stands on it and off the entry (`scatterCover`, in every kind
of scene that has such ground; see "Ground cover, dust and wildlife" below).
Paths become ribbons
with five vertices across whose rims fade into the ground (`layPaths`). Tufts,
stones and paths lie on the land as it was shaped, on its knolls and down in its
hollows, and a lawn laid down a hillside grows its grass on the hillside. Where
ground or a rock face carries an occlusion map, what is shut in takes the colour
of the sky and not only less light (`varyGround`, after the idea of
`enhance-shader-lighting`, which does not support this version of three.js).

**Land** (`gen3d/terrain.js`, `shapeTerrain`, every kind). Ground arrives as
slabs: a box for the meadow, a taller box for the plateau, a disc for the island.
Photographed grass on a slab is still a table top. Every flat-topped slab of
natural ground (`LAND`: grass, forest, earth, sand, snow, rock) is meshed again
in place as land:

- One height field for the whole scene (`landHeight`): two layers of broad roll,
  knolls, fine roughness and hollows, seeded, so the same source gives the same
  land. Its size follows the scene (`landRise`: 3 % of its extent, 0.2 to 4.2 m).
  Slabs that share an edge share the field and meet without a step.
- What is built stays level. The footprint of anything standing on the ground is
  kept flat (`keepField`) and the land eases away from it over a few metres; so
  is the level's entry. Small things (a foot of at most `RIDES`, 4 m: trees, wells,
  fences, crates, lamps) ride the land instead: each is moved with the ground
  under it, whole group and all, and stands on a level pad. Instanced grass, trees
  and stones are moved instance by instance.
- Land never comes up through what stands on it. A pad is level out to the
  corners of the thing it carries (half its diagonal plus 10 cm, and never less
  than a cell and a half of the land's own mesh), or turf showed through the
  edge of a blanket and the floor of a shed. Under a roof the land is a floor
  whether or not a floor was drawn: any part of a building within 14 m above
  its foot (`SHELTERS`: a roof, a floor above, an awning) keeps the ground
  under it level, so nothing grows up inside a house whose walls stand on the
  grass. A walled garden with no roof keeps its relief.
- How finely the land is cut follows the performance setting (`coarse`, see
  "Geometry by performance setting"): the same land in fewer or more
  triangles.
- The side of a slab is a bank of the same turf when it is low and a rock face
  when it is high (`CLIFF_FROM`, 3.5 m; rock ground from 0.8 m). A face is a
  child mesh `<name>_cliff` in photographed stone with beds, joints, ledges,
  buttresses and a foot that runs out, darker in its strata and stains, over a rim
  that is cut into by bays and gullies (never under what stands near the edge),
  with fallen rock on the ground below it (`cliff_scree`, instanced, at most 500).
- Land that meets water goes down to it: within 3.2 m of a shore the ground dips
  under the surface, and inland it never sinks below the water around it.
- Tended ground is calm: a slab named `lawn`, `pitch`, `court`, `yard`, `garden`,
  `plaza` and the like keeps an eighth of the relief, and a brief about a
  stadium, a court, a golf course, a runway or a chessboard calms the whole scene
  (`landCalm`). A path lane is trodden a few centimetres into the land and no
  hollow opens in it.
- `terrainOf(node)` gives one slab's land, `{kind, level(x, z), height(x, z)}`,
  and `terrainUnder(root)` a sampler over all of them with `rise(x, z)`: how far
  the land now stands above the level top that was drawn there.

On a single object the relief is scaled to the piece (a diorama keeps a few
centimetres of it). The engine's own island (`H.world`) has its own height field
and is untouched, as is ground in a drawn style or marked `asAuthored`, a square
that was asked for (it keeps its corners and still gets relief), and ground of
any other construction.

**Roads** (`gen3d/roads.js`, `layRoads`, levels and games). A road is built, not
worn, so it is not a path ribbon. A strip named for a road becomes a carriageway
in photographed asphalt at real size: cambered to its crown (`camberOf`, 1.4 %,
at most 9 cm), with a skirt down to the ground so it never floats over relief,
level where two roads cross, and a dashed lane line down any road at least 5.5 m
wide and 14 m long that has no lines drawn on it. A strip named for a pavement
keeps its slab and gains a granite kerbstone along each side that faces a road.
A road over open ground has edges that wander a little; one between pavements
keeps its line.

On a single object the rules are strict: only water that is named, only trees that
are named or come in twos, only a part that is itself called a rock, nothing
scattered and no path laid, and ground only where it is named or the object has
already shown itself to be a small landscape by holding trees or water; its ground
is then laid a few tiles across the piece instead of in real metres. Left as made
in every kind: a decorated tree (anything inside its crown), lamps, gems, glass,
instanced trees that cannot all be matched, a blue floor indoors, anything named for
something else (`solar_panel`, `dock`, `floor`).

**The same finish at level scale.** Bevels, real-size scans and wear used to stop
at objects. In a level or a game a box now gets a chamfer of at most 3.5 cm within
a 120,000-triangle budget, scans are fitted on up to 2,500 parts, and wear is sized
as described above.

**The contract.** Levels and games always carry `WORLD_SURFACES` (trees through
`H.trees`, rocks through `H.rocks`, open water through `FLUID.oceanWater`,
photographed ground, water that is level and named for what it is, and no natural
outline that is a perfect square or rectangle unless the brief asks for one); briefs that mention trees, forests, islands, beaches, seas,
ponds, moats, rocks, cliffs, mountains and their French equivalents get the tree,
rock and water techniques in any mode (a stone wall or bridge does not ask for
boulders); the repair prompt and
`src/skills/threejs/recipes/organic.md` say the same.

Limits: recognition is by shape, colour and name, so it can miss (palms are only
known by name; a tree drawn from boxes is not seen) and can take an unnamed glossy
blue floor outdoors for water. There is no lawn scan in the bundled library:
grass uses `leafy_grass` tinted green, which reads as rough turf, not a mown lawn.
Land is made of flat-topped slabs only: a heightfield terrain of the model's own
keeps its shape, its scan and its tone but gets no tufts, a cone or a pyramid
named for a mountain stays a cone, and a rock slab tilted by more than about
40 degrees is left as made. A bank stays upright where a slab ends on its drawn
boundary away from water, pavements keep their drawn height, and fallen rock
under a cliff is not solid in a game. An unnamed strip is taken for a path only
on natural ground, so one laid over a paved square stays a box. A supposed sea shelf follows up to four footprints and
knows nothing of an irregular coast. The viewer's Objects counter includes every
scattered instance. How an upgraded scene exports to GLB was not checked. None of
this was measured with a live model generation; it was verified on fixtures written
the way models write.

Tests: `node --test test/vegetation.test.mjs test/scene-upgrade.test.mjs
test/natural-outline.test.mjs test/rocks.test.mjs test/ground-cover.test.mjs
test/terrain.test.mjs test/roads.test.mjs test/painted-surfaces.test.mjs`; with
the preview running,
`test/terrain.browser.test.mjs` builds a town with a meadow, a cliff, a road and a
pavement as a level, walks a game's player across the relief with its feet on the
land, checks a diorama's scaled relief and that a low-poly brief changes nothing;
`test/scene-upgrade.browser.test.mjs` and
`test/island-production.browser.test.mjs` build model-style islands as a level, a
game and an object in real WebGL, and again under a low-poly brief, and show a box
island with a square pond as natural land and water unless a square was asked for;
`test/history-rebuild.browser.test.mjs` rebuilds a stored island whose model called
it low-poly and kept a block of sea in a `terrain` group, checks its card shows the
open sea, and checks that a retry replaces the entry it was asked from; plus the
level-scale cases in `test/render-quality.test.mjs`, `test/texel-density.test.mjs`,
`test/weathering.test.mjs` and the contract cases in
`test/generation-contract.test.mjs`.

### Ground cover, dust and wildlife

Natural ground is never left bare, the air over it is never empty and a level is
never without animals where animals would live (29 November 2026). All three are
added by the viewer after the scene is built, whether or not the model called a
helper, and all three are decided from what the scene holds, not from its brief.

**Which ground counts.** `findPlainGround` (`gen3d/sceneUpgrade.js`) takes ground
given a plain colour and, since this change, ground drawn with `MAT.surface`
(material named `surface:ground` or `surface:sand`). The kind comes from the word
that was asked (`forest floor`, `moss`, `meadow`, `beach`, `snow`), then from the
profile, then from the colour, and is `earth` when nothing says otherwise
(`drawnGround`). Names that say a thing is built (`floor`, `road`, `track`,
`platform`) still rule it out; `forest floor` is ground.

**Cover** (`scatterCover` in `gen3d/groundCover.js`, group `ground_cover`). Each
ground is laid out as a grid of half-metre cells that know what stands on them,
where water lies and how high the land is (`surveyGround`), and is grown with what
its kind carries (`coverFor(kind)`):

| Ground | What grows and lies on it |
| --- | --- |
| grass | tufts, pebbles, drifts of flowers, a few ferns, fallen leaves, twigs, rare mushrooms |
| forest | ferns, leaf litter, twigs, mushrooms, thin grass, a few flowers, more stones |
| earth | sparse tufts, stones, twigs, a few flowers and leaves |
| sand | shells, driftwood, stones, a little dune grass |
| snow | nothing |

Reeds with bulrush heads stand within 1.3 m of the edge of any water that lies on
a ground, round the water's own outline. Everything follows the shaped land, stays
off roads, paths, water, buildings and the entry, and is placed from the scene's
seed, so the same scene grows the same way every time. Grass and stones are one
instanced mesh per ground as before; `flowers`, `ferns`, `reeds`, `leaves`,
`twigs` (driftwood among them), `mushrooms` and `shells` are one instanced mesh
each for the whole level. Bounds: 12,000 tufts and 1,400 stones a ground; 4,200
flowers, 2,400 ferns, 1,500 reeds, 4,800 leaves, 1,400 twigs, 420 mushrooms and
1,500 shells a level. Flowers, ferns, reeds and leaves are alpha-tested cards that
sway in the wind (GLSL and TSL, `cardMaterial`); twigs, mushrooms and shells are
small solid geometry with standard materials.

**Growth keeps to the land** (`keepGrowthOnLand` in `gen3d/groundCover.js`,
every level and game, and each backdrop). A model scatters trees and bushes by
chance, and some land in the lake, on the road or through a roof. After the
land is shaped, every plant the scene made is judged where it is rooted:

- in water it goes: a pond, lake or river inside the sheet's own outline (a
  river laid at an angle is as wide as it was drawn, not as its box), a sea
  where the ground is under the surface. An island keeps what stands above
  the sea;
- through a roof it goes: a top-down survey of what is built finds anything
  solid between 1.5 m over the root and the top of the plant;
- on something built it goes: a road, a bridge, a pier, a car, by the name of
  what lies under it.

Instanced copies are collapsed in place, so indices stay what scene edits
recorded; a hand-built plant is hidden whole (`userData.offLand`). The trunks
and crowns of one stand share a verdict. Plants that live in water stay in it,
however they were named: water lilies, lotus, reeds, rushes, kelp, seaweed,
algae, duckweed, mangroves, and anything called aquatic, floating, marsh or
pond (`AQUATIC`, `AQUATIC_PART`, `OF_WATER`). So does what was put somewhere on
purpose: a potted tree, a planter, a bonsai (`NOT_GROWN`). The engine's own
cover already kept off water and built things and now also stays off a sea bed.

**Dust** (`raiseDust`, object `air_motes`). Where a walked scene has natural
ground and its atmosphere is not an interior, 420 motes (160 at low quality)
drift in a 26 m box that stays round the camera, only over the ground and a
little above it: `pollen` over grass and forest, `dust` over earth and sand,
`snow` falling where snow is the widest ground (`moteKind`). It is one `THREE.Points` with a `PointsMaterial`, moved on the CPU
by an update callback without allocating, and drawn on both renderers (WebGPU
through `gen3d/pointSprites.js`).

**Wildlife** (`gen3d/wildlife.js`, bodies in `gen3d/wildlifeBodies.js`, group
`wildlife`). `surveyLevel` measures the open square metres of each ground,
every sheet of water (a sea, a river, still water, water something built
holds) and the mood, and `chooseWildlife` gives each kind of place the animals
that belong together in it (`HABITATS`, `WATERS`):

| Place | Who lives there |
| --- | --- |
| meadow (grass) | rabbits, does or fallow deer, a fox, butterflies; sparrows or swallows overhead |
| woodland (forest) | squirrels, stags, a fox, butterflies; thrushes |
| upland (earth) | goats, green lizards; crows, an eagle soaring |
| desert (sand no sea washes) | camels, fennecs, lizards; a vulture. A pond in it is an oasis |
| beach (other sand) | crabs or ghost crabs at the edge of open water |
| tundra (snow) | hares, arctic foxes, reindeer; buntings |
| pond | one cast of koi and goldfish, perch and roach, roach and carp, or minnow and perch; ducks afloat |
| river, tarn | trout and minnow; char among snow |
| sea, reef, ice sea, open sea | mackerel or herring with bass; clownfish, tang, butterflyfish and parrotfish off sand; herring and cod off snow; gulls over any sea |

Where a place offers alternatives the scene's seed picks, each on its own draw,
so adding water never changes what walks the land. How many is in `SPECIES`
(`each`: the square metres one animal needs, `least`, `most`), scaled by the
performance setting; a level carries at most 60 fish in 5 breeds and 8 kinds
on land.

Every breed (43 in `BREEDS`) is a skin swept over a spine, with its coat in
vertex colours: a rabbit has haunches, a chest and ears, a fish a body that
tapers to a forked tail with fins. A breed is one instanced lot for the body
and one for each part that moves (legs, a head that grazes, a tail, wings), at
most three draws, on a plain `MeshStandardMaterial`, so both renderers draw it
with no shader of its own. Each animal has its own size, build and tint.
Motion is a closed form of the time alone: rabbits hop and sit up, deer graze
and look about, fish shoal on curved paths, ducks dabble, large birds soar.
The same scene at the same second looks the same, nothing is stored between
frames and nothing is allocated in one.

Nothing is put in an interior or where the atmosphere has no air, and no fish in
water that something built holds: a basin, a fountain in a paved square, a
swimming pool on a lawn. Land animals keep to open cells of their own ground
and fish never leave their water or break its surface. Animals are scenery:
they are not solid, are not actors of a game and are left out of framing and
inspection.

**What a scene can rely on.** Every root added here carries
`userData.generatedBy` (`'cover'`, `'dust'` or `'wildlife'`) and a stable name
(`ground_cover`, `air_motes`, `wildlife`; meshes inside are named for what they
are, `fish`, `fish_tails`, `flowers`), and `userData.cover = true`, which keeps it
out of terrain, walking surfaces, natural outlines and water joins. Dust and
wildlife also carry `excludeFromBBox`, and wildlife `probeHidden`: what moves
is left out of the picture a level is lit by, which on the node renderer also
spares a shader for every lot of animals and each camera of that capture (403
to 358 shaders and 7.0 to 5.3 s of building at the start of the valley of
`test/level-life.browser.test.mjs`). A scene turns any of them off with
`root.userData.groundCover = false`, `dust = false` or `wildlife = false`; a scene
kept as authored gets none. Cover and wildlife reach objects that truly have
natural ground (a diorama grows grass; a lamp gets nothing); dust is for scenes
that are walked. Animation pauses with every other update callback while a level
is being edited. The standalone player imports the same viewer, so exported games
grow and move the same way.

Limits: pond fish swim just under the surface, because a pond drawn as a disc
lies centimetres above its ground; bodies do not pitch with a slope; goats and
camels do not graze; card textures are raw-pixel
`DataTexture`s, and how cover and wildlife export to GLB was not checked. None of
this was measured with a live model generation.

Tests: `node --test test/ground-cover.test.mjs test/wildlife.test.mjs
test/scene-upgrade.test.mjs`; with the preview running,
`test/level-life.browser.test.mjs` builds a level whose ground was drawn with
`MAT.surface` on WebGL and on WebGPU and checks its cover, its motes and its
animals, that the animals and the air move between two frames and that fish are
in water, then a game, a diorama, a lamp and a cave.

### Built things in levels: set pieces, joinery and painted surfaces

A level is written in one pass, so what stands in it was sketched: a house as a
box with dark rectangles, a cart as a board on discs, a sign as a brown plank. A
single object has the whole budget to itself and comes out far more finished.
Four things close that gap for levels and games, and three of them reach single
objects too (28 November 2026).

**Set pieces** (`gen3d/setPieces.js`, levels and games). After the level passes
its review the workspace picks what stands in it and has each thing generated on
its own with the single-object contract, then stands it where the sketch stood.

- `findSetPieces(root)` takes named groups and unnamed groups that read as a
  building (addressed by their place in the graph, `#2/0`). Ground, routes,
  pickups, players, lights and parts of a thing are not candidates.
- `planSetPieces(candidates, {entry, plan, limit})` groups things of one name into
  one design (`market_stall_1`, `market_stall_2`) and keeps the `SET_PIECE_LIMIT`
  (4) largest and nearest the entry: one generation each.
- `setPieceBrief(piece, {brief, palette})` gives the level's brief, the real size
  of the sketch and the scans the level is built from, so the piece belongs.
- `standIn(target, made)` fits the piece to the sketch's footprint and floor,
  hangs it beneath the sketch and switches the sketch's own meshes off. Code that
  moves or finds the sketch by name still works.
- Pieces travel with the level source as one trailing statement,
  `await H.setPieces(root, [{title, targets, seed, build}])`. It is stripped before
  the source is shown to a model again (`splitSetPieces`, `rejoinSetPieces`) and
  does not change the level's layout seed. A piece that fails is repaired once,
  then dropped: its sketch stays as it was.

**Joinery** (`gen3d/architecture.js`, every kind). `H.window({width, height,
shutters, lit})` and `H.door({width, height})` return made joinery: casing, sill,
glazing bars and reflecting glass; a planked leaf with straps, ring and step,
standing on its threshold. For code that pastes rectangles instead,
`dressOpenings` puts a made window or door where each one was (up to
`OPENING_LIMIT`, 120) and `trimRoofs` closes the edges of thin roof slabs with
fascia boards. In a level a rectangle is recognised by being dark, glassy or lit
on the face of a larger solid; on a single object only one named `window` or
`door` is taken, and a door is boarded at door scale whatever the object's size.

**Photographed surfaces for built parts** (`upgradeSurfaces` in
`gen3d/sceneUpgrade.js`, every kind). A part painted one plain colour takes the
scan of what it is built from: plaster, roofing, brick, stone, cobbles, asphalt,
concrete, timber, cloth. It is recognised by the name of a material anywhere, by
the name of a thing (`bench`, `canopy`, `wall`) in levels and games only, and for
timber in a level by a long brown or dark section. The scan leans towards the
painted colour and keeps its brightness; cloth keeps its dye. Bright red timber
or blue stone is paint and stays paint. What a part belongs to is only a hint,
and its colour can overrule it: the thin red sheet over a `market_stall` is its
awning, not red planks.

**Painting on demand** (`gen3d/generatedAssets.js`, `gen3d/paintedSurfaces.js`,
`services/sceneAssets.service.js`, every kind). Where no scan says what a surface
is, the device's turbo image model paints it:

- `await MAT.generated(description, {like, color, span})` returns a material at
  once (the nearest scan, or a flat colour) and records a request for a seamless
  2048 px surface.
- `TEX.picture(description, {aspect})` returns a map at once and records a request
  for a picture: a sign, poster, painting, banner, rug, label. No painting is
  smaller than full HD (`paintingSize`): 1920 by 1088 at least, whichever way
  round, up to the 4096 px the image model takes.
- A plain flat panel named for a picture (`sign`, `poster`, `rug`, `banner`, `map`
  and the like) gets a request without the model asking.
  A group is often named for the picture and for what holds it (`flag_pole`,
  `sign_post`), and its parts carry no name of their own. Then one part takes the
  picture: the largest panel that hangs (`findPaintable`, `held`). A panel lying
  flat under a pole is its base, not its flag, unless the picture is one that
  lies (a rug, a map). The picture is described by its own word alone: a
  `flag_pole` asks for "Flag", never for "Flag pole", because the image model
  paints every word it is given.
- The largest photographed surfaces of every scene are painted without the model
  asking (`paintings.surfaces`): the ground, the rock, the road and the widest
  wall families, three in a level or a game and two on an object, counted
  within `PAINT_LIMIT`. Each request is a seamless 2048 px surface described by
  its kind and the colour it was drawn in ("dark green meadow grass ..."), laid
  over the scan it replaces at the same real size. A rock face and the rock
  ground above it share one painting. The key is made from that description,
  so the same ground in another scene is painted once.

A painting is asked for as the thing itself and nothing else (`paintingPrompt`): a
surface is a flat swatch of one material seen straight down, a picture is the
artwork alone seen straight on. The request never says what scene it belongs to,
because an image model paints every place it is told of: asked for the flag of an
island, it returned the island from the air. Two things keep it so. The wording is
part of a painting's key (`PAINT_WORDING`), so nothing painted under an earlier
wording is taken for what is asked now. And a surface that comes back as a view of
a place (`looksLikeScene`: the colour of its parts differs more than any real
surface's does) is never laid on or kept: it is asked for once more from another
seed and, failing that, the scan or colour already shown stays. The measure is
coarse on purpose and passes every bundled scan; a muted view may pass it too.

After the scene is shown the workspace runs each request through `/image/turbo`
(8 steps, `auto_download: false`), at most `PAINT_LIMIT` (6) a scene, one at a
time. The viewer makes a surface tileable (`makeTileable`), reads a normal and a
roughness map off it (`deriveNormal`, `deriveRoughness`) and lays it at real size
like a scan. Images are kept in IndexedDB (`bonzai-3d-generated`) under a key made
from the words asked for, so a scene reopened, rebuilt or refined is painted once.
A scene never starts a download by itself. While Paint textures is on, the turbo
image model is a download requirement of the 3D workspace, shown with the language
model in the same card: `paintingModelStatus` asks `/pipelines/plan` for
`image_turbo` with `deep_validate`, and every repository and single file that is
not complete, the GGUF among them, is listed (`missingFromPlan`). The user's one
download fetches the language models and then the image model
(`fetchPaintingModel`: `/pipelines/prefetch`, progress from `/downloads/status`,
Cancel through `/downloads/cancel`). Generation waits for it like any other
requirement; turning Paint textures off removes it. When the media service cannot
be asked, or images are generated remotely, nothing is claimed missing and a scene
that cannot be painted keeps the scan or colour it already shows, without a notice.

The workspace has three switches under **Production** (Detail objects, Paint
textures, Sound), on by default and remembered, and a Skip button while a stage
runs. Skipping keeps what is finished.

**Two panels, one for the request and one for the picture.** Over the canvas
the workspace shows **Generation** on the left (the kind of thing, the prompt,
the Production switches, the texture resolution, the instant build and Refine)
and **Scene display** on the right (Presentation, Performance, Lighting,
Weather). Everything on the left decides what the next generation makes and
what it costs; everything on the right changes the scene already on show, at
once, and nothing a generation makes. The Production switches and the
resolution used to sit among the display choices, where a setting of the
request could not be told from a toggle of the picture. One choice among
several is a segmented control (`.bz-3d-selector`, `aria-pressed`), on and off
is a switch (`.bz-3d-switch`, `role="switch"`). The display choices keep their
places whatever the other panel holds, so they do not move when the kind of
thing changes; a narrow display panel stacks its rows by its own width (a
container query, not the window's). A model still to download is told above
both panels (`.three-download`). Tests: `test/three-workspace-layout.browser.test.mjs`.

**The resolution a painting is made at.** The person chooses it: **Texture
resolution** beside Production in the Generation panel, 512, 1024 or 2048 px (`PAINT_RESOLUTIONS`), kept
in `localStorage` (`bonzai-3d-paint-size`) and used by a generation, by Repaint
and by the editor's Paint alike. It replaces Painting time: a time said nothing
of what the scene would look like, and the same time bought different pictures
on different devices. What it costs is said on each choice, and why it is not
simply the largest: each step is four times the painting work and four times
the memory a surface holds on the graphics card (about 4, 16 and 64 MB with
its relief and roughness). Only a machine with room for the whole image model
paints it resident; every other one (a Mac with 48 GB or less, a card with
less free memory than the model and its encoder need) carries the weights from
disk at every denoising step (`inference_memory.configure_pipeline`), about
five minutes, twelve, and most of an hour for one painting.

- `paintingAt(size, resolution)` is the size asked of the image model and the
  size the painting is laid at: a surface is a square of that side; a picture
  is the same share of the size it was named at and keeps its shape. Never
  under `PAINT_LEAST`
  (512 px) on the shorter side, each side a multiple of 16. Nothing is drawn
  up to a size it was not painted at.
- The device's pace is kept (`paintPace`): the pixels and seconds the media
  service reports for each painting it finishes. `paintingSeconds` turns it
  into what a resolution is expected to take, which the control shows ("About
  12 min a painting on this device"). It decides nothing.
- A device where nothing was chosen keeps what it was painting at
  (`chosenResolution`): the size its stored Painting time bought at its pace,
  read once from the old key, which is left alone. A device that never painted
  starts at 1024 px (`PAINT_RESOLUTION`).
- A painting kept at a lower resolution than the one chosen is painted again
  at that resolution during a generation (`paintScene`). If the larger one does
  not come (skipped, too slow, the model gone) the scene wears the one it had.
  Changing the resolution lays what the device already holds at the new size at
  once and asks the image model for nothing; a saved scene being opened asks
  for nothing either.
- A painting made by another device (remote media) is asked at the chosen
  resolution too.
- One painting is waited for twice its expected time and never less than
  `PAINT_WAIT` (30 minutes); before the device has timed one, half an hour for
  each 1024 px square of it, so two hours for a 2048 px surface
  (`paintingWait`). Past it the service is told to stop (`/image/cancel`), the
  error says so in words (code `slow`), and nothing more is asked for that
  scene.

**Nothing is painted in edit mode until it is asked for.** Building, moving or
regenerating a part lays on only what the device already holds
(`finishSceneEdit`, `reuseOnly`), so an edit never starts the image model and
never holds the editor for minutes. The editor bar shows **Paint N surfaces**
while something waits (`awaitingPaint`: what wears no painting yet and what
wears one below the chosen resolution). It paints them one after another with
a count, an expected time and a Stop, then retakes the history picture.
Painting otherwise starts only from Repaint on one surface, or from a
generation or revision outside edit mode, which paint by default as before.

One painting loads the image model, runs it and frees it again, which takes
minutes on most devices, and a scene has up to six. So Skip does not wait for
the painting in hand: `paintAll` gives up its wait at once, the request is
dropped (`requestPainting`, `signal`) and the media service is told to stop
(`POST /image/cancel`). The service checks between denoising steps
(`IMAGE_CANCEL`), frees the model and answers 499; the scene keeps the scan or
colour it shows. A skipped painting is not counted as a failure and is not
cached, so the next build asks for it again.

The drawn-style opt-out above applies to all of it: nothing is dressed, surfaced
or painted for a low-poly, voxel or toon brief, or under `userData.asAuthored`.

Limits: set pieces add one generation each (up to four) after the level itself,
and painting adds image-model time; neither was run against a live model here.
On a machine that carries the image model from disk, six paintings at 1024 px
are still most of an hour.
The pieces, the paintings and the music in the tests are hand-written stand-ins
fed through the same code paths. Cone and prism roofs are not trimmed. A piece
is fitted to its sketch by scale alone, so a sketch with very different
proportions gives a piece smaller than its footprint on one axis.

Tests: `node --test test/set-pieces.test.mjs test/architecture.test.mjs
test/generated-assets.test.mjs test/scene-assets-service.test.mjs
test/scene-upgrade.test.mjs`; `python -m unittest discover -s test -p
'test_qwen_image*.py'` for the stop on the media service; with the preview
running, `test/level-production.browser.test.mjs` builds one model-style village
as a level, a game and an object in real WebGL, stands a separately made cart in
it, paints its sign, and builds it again under a low-poly brief;
`test/scene-editor.browser.test.mjs` repaints a lawn at each texture resolution
against a media service that reports a slow device's times, and checks that an
edit asks for no painting until Paint is chosen.

### Editing the scene on show

The viewer of a generated object, level or game has an edit mode
(`gen3d/SceneEditor.vue`, wired in `Generative3D.vue`; the logic is in
`gen3d/sceneEdits.js`). **Edit** switches it on: the view is turned by dragging,
the scene holds still, and a click that did not move picks what is under it. A
small card opens beside the click, kept whole inside the viewer; Escape or a
press elsewhere closes it.

What a click selects (`editHits`, `resolveTarget`), on both renderers, by ray:

- **A thing**: the outermost part the scene's own code built there, not the
  folder it is kept in (a house, not the village). One instance of an instanced
  mesh is its own target, and a tree grown by the engine is traced back to the
  trunk the code drew. Ground cover, dust and wildlife are clicked through.
- **A surface**: the ground, a landform, a path or water select as a surface
  only. Every thing also offers the surface it was hit on, unless it is a light
  or glass.
- **The background**: a click that meets nothing, the open sea, or surroundings
  made earlier. A single object in the studio has none.

The three edits, and where each is stored. All of them are trailing statements
of the scene's own source (the history record's `code`), after its code, so the
record opens, exports to the web and GLB, and mints with them. They are left out
of `sceneSourceSeed` (the layout is not reshuffled) and lifted off and put back
around a revision (`splitSetPieces`, `rejoinSetPieces`).

- **Regenerate** a thing from a prompt, with options that fit what was clicked.
  The local model writes one object; it is stored as a set piece,
  `await H.setPieces(root,[{title,targets:["hut"],hides,size,seed,build}])`,
  and hung beneath its stand-in: same place, footprint and ground contact, the
  rest untouched. `targets` is a name, an address (`#2/0`), or `address@3` for
  one instance.
- **Regenerate the background** from a prompt (open sea, coral reef atoll,
  mountain range, city skyline, forest, dunes, snowy peaks, hills, night sky).
  It is the `background:true` piece of that same statement: real geometry beyond
  the level's footprint, one per scene, kept out of framing and shadow bounds.
  Its brief (`backgroundBrief`) gives the level's footprint and ground height,
  forbids a floor across the level, and for surroundings by the sea asks first
  for one flat sheet named `sea`, 0.3 m under the level's ground.
- **Repaint** a surface, with no prompt: `/image/turbo` paints it again from a
  new seed, only that surface, cached by key like every painting. It is stored
  as `H.repaint?.(root,[{kind,description,seed,match}])` and applied again on
  every build (`noteRepaints`, `settleSceneEdits`), so `describeExport().paintings`
  carries the new key. Without the image model nothing is painted and the model
  is listed under Download Required.

**A level is finished apart from its surroundings.** A backdrop reaches several
times the level's width, and the engine sizes everything against the scene it is
given: ground is the widest floor, and ground under a wider sheet of water is a
lake bed. Finished together, a 30 m meadow inside a 280 m sea stopped being
ground at all, and with that went its relief, its grass, its animals, its dust
and its painting (seen 29 November 2026). So `applyModuleCode` takes every
`userData.background` group out before it measures or finishes the level, and
puts it back afterwards:

- The level is finished exactly as it would be alone.
- `layBackdropSea(home, backdrop, {centre, radius, wanted})` makes the sea the
  level's own before the land is shaped, so the land gets a shore: the sheet the
  backdrop drew round the footprint, or, where the request is about open water
  (`aboutOpenWater` on its title) and none was drawn, one the engine lays. It is
  a whole disc, moved to 0.3 m (`SEA_DROP`) under the top of the level's ground
  when it was drawn less than 0.15 m or more than 1 m under it, and carried to
  the horizon
  (`carryToHorizon`). A level that already stands in water of its own keeps it
  and the backdrop's sheet is put away.
- The backdrop is then finished by itself (water, trees, natural outlines,
  ground, rock, landforms, relief, openings, roofs, surfaces) with no ground
  cover, wildlife or paintings, which belong where the player walks.
  `settleBackdrop(backdrop, sea)` puts away a second sheet of water at the sea's
  level and a flat floor just under it, which would show through the swell.

An edit replaces the history entry on show (a tokenized entry is kept and a new
one added). It runs as a task in the journal (`edit: true`), with its state and
Stop on the card; one that fails or is stopped leaves the scene and its source
as they were. Undo rebuilds the source from before the last edit.

When a thing has been regenerated, a band of light runs once up it
(`viewer.sweepOver(object)`, `gen3d/reveal.js`, 0.9 s): in a scene where
everything else stayed where it was, the eye is shown what changed. The band is
plain additive geometry beside the scene, on both renderers; it is never
framed, picked or exported, and a picture taken while it runs leaves it out.
The Build tab does the same for a part or placed asset it regenerates.

Limits: levels and games put together in the Build tab (records with
`levelProject` or `projectManifest`) are edited there, not here. In a game a
regenerated thing is a visual replacement: the stand-in keeps its part in the
rules. An address can go stale if a later revision reorders the scene; names
are used wherever they are unique. Not run against a live model or image
pipeline: both are stand-ins in the tests.

Tests: `node --test test/scene-edits.test.mjs test/scene-upgrade.test.mjs
test/reveal.test.mjs`; with
the preview running, `test/scene-editor.browser.test.mjs` and
`test/level-backdrop.browser.test.mjs`, which surrounds a meadow with an atoll
and checks that it keeps its ground, grass and animals and stands in a sea.

### Geometry by performance setting

The performance setting used to change how a scene was drawn (shadows,
post-processing, resolution) and nothing of what it was made of, so Low drew
the same triangles as Ultra and gained little. `GEOMETRY`
(`gen3d/renderQuality.js`, `geometryFor(level)`) says how much a level is made
of:

| Setting | Full trees / mid trees | Ground cover | Land cell | Animals | Bevel triangles | Sun shadow drawn |
| --- | --- | --- | --- | --- | --- | --- |
| Low | 8 / 40 | 35 % | 1.6× | 50 % | 40,000 | every third frame |
| Medium | 20 / 90 | 65 % | 1.25× | 75 % | 80,000 | every second frame |
| High | 40 / 140 | 100 % | 1× | 100 % | 120,000 | every second frame |
| Ultra | 90 / 260 | 160 % | 0.75× | 130 % | 240,000 | every frame |

Trees past the two budgets of a species are its low model, nearest the entry
first (`treePlanter`, `budget`). Cover is `scatterCover`'s `density`, the land
cell `shapeTerrain`'s `coarse`, animals `bringWildlife`'s `plenty`, bevels
`softenBoxEdges`'s `budget`. The sun's shadow map is drawn again every so many
frames (`shadow.autoUpdate = false` and `needsUpdate`, which both renderers of
r182 honour; `_paceShadows`). The turn is not waited for when there is no map
to draw from: a map that is missing, is not the size asked for, or has had a
texture taken from it or marked changed since it was last drawn is drawn again
in that frame. A frame drawn from such a map is refused by WebGL and throws in
the node renderer, which stops the picture for good. When the person changes the setting, a level on show is built
again from its code at the new tier (`setRenderQuality(level, { rebuild: true
})`, 0.6 s after the last change) with the camera kept where it was. A game in
play, an object and a generation in progress are left alone, and the
temporary Ultra of a history picture builds nothing. In a game the setting
also reaches `GAME.setQuality(level)`, which says how many rigid bodies move
at once.

Measured on 30 November 2026 in headless Chrome on Apple silicon, WebGPU,
1440 × 1000 with the frame cap off, on a 160 m village with a lake, a river,
150 trees and four houses: script time a frame was 13.5 to 14 ms at every
setting before. After, it is 6.2 to 6.9 ms on Low (land in 17,700 triangles,
16 full trees, 2,000 tufts), 11.5 to 12.4 ms on High and 13 to 14 ms on Ultra
(land in 63,000 triangles, every tree full, 8,900 tufts). Frames there are
bound by the processor, not the graphics card: a profile gave 28 % to
`writeBuffer`, 19 % to `createCommandEncoder`, 12 % to the shadow pass and 16 %
to bloom, which is why fewer things to draw helps where a smaller picture does
not. Test: `test/render-quality.test.mjs`.

### Parts in one plane, and how near a camera sees

Two faces drawn in the same plane flicker as the camera moves, and a model
lays a road on the grass and a rug on a floor at the very height of what is
under them. `settleCoplanar(root, { scale, under })` (`gen3d/renderQuality.js`,
every build) finds flat parts (boxes, planes, discs) whose faces lie in one
plane within 2 mm and face the same way, and moves the smaller one off by 3 to
12 mm, or thickens it where it is flush on both sides. A thin level slab lying
within 15 cm over a broader part or over shaped land is drawn with a polygon
offset on the material it already has, and only where every user of that
material lies on something and none is lain upon. No material is cloned: a
clone loses its shader hooks and their node twins and sends the whole scene
back to WebGL. Water, landforms, shader materials, instanced and skinned
meshes and ground cover are left alone.

Depth precision is the other half. The near plane of a level's camera follows
how far the camera stands outside the level (`nearPlaneFor`: half that
distance, 0.1 to 4 m), so an overview from 300 m does not spend its depth on
the first five centimetres and can tell a road from the grass under it.
Walking and games see from 0.1 m. A pond laid on a lawn has an offset of its
own (see Water). `THREE.LineLoop` does not exist under WebGPU and logged an
error every frame: the reveal's sweep edge is a `THREE.Line` that closes on
its first point.

### Edge softening and helper names

- `softenBoxEdges(root)` runs on every build. An untouched `BoxGeometry` becomes a
  rounded box, built at world scale so stretched boxes get an even edge. On an
  object the bevel is sized to the whole object; in a level or a game
  (`{world: true}`) it is a chamfer of at most 3.5 cm whatever the size of the map. Bounds, UVs and face groups
  are kept. Boxes that were reshaped, subdivided or are paper-thin are skipped, as
  is anything with `userData.sharp = true` (on a mesh or on the root). GLB export
  rebuilds through the same path, so the exported asset matches the preview.
- `renameShadowedHelpers(code)` runs during normalisation. A model's own top-level
  `const H = 0.6`, `const P = {...}` or `function P()` is renamed (`H_`), because the
  wrapper already declares those namespaces and the build would not load. For a
  number, `H.roundedBox(...)` still reaches the helper library.

Planning and visual review distinguish finished primary/secondary/detail construction from blockouts. Level review additionally checks layout, material scale, supporting ground/floors, ground contact and z-fighting. The generation contract explicitly requires authored terrain because the viewer hides its object display floor for levels. Review passes require an overall score of 0.85, every category at least 0.75, and no reported defects; absent vision remains unreviewed. Controlled rendering tests do not establish an AAA quality guarantee for arbitrary model outputs.

## Default asset model

Object-generation planning and code generation default to `inkling_2_mini` (Thinking Machines Inkling 2 Mini, Unsloth dynamic GGUF) at the best quant the device fits: **Q8_K_XL** (22.9 GB), **Q4_K_XL** (17.6 GB) or **Q2_K_XL** (9.1 GB). `pick3dLlmTier` in `src/services/modelRecommendation.js` requires the weights plus an 8K context and headroom to fit the device budget (unified memory on Apple Silicon, VRAM on discrete GPUs); with unknown hardware, or when nothing fits, it stays on Q2_K_XL, which is also the first-run chat default, so one download serves both. The normal download flow applies; no weights are downloaded automatically, and an explicit chat model preference is preserved. Inkling uses the `inkling2_loop` layout from the repository's `Mainline_Support/` folder (stored locally as `.gguf`) and needs llama.cpp **b12611 or later**, which `LLAMA_CPP_REF` pins; rebuild a local runtime with `npm run build:rpc`. It launches with the publisher's sampling (temperature 1.0, no truncation) and with thinking set through `reasoning_effort`. Image input (`mmproj`) is not wired. The previous `qwen3_8_27b_low` profile (IQ4_XS, 32K ceiling, Q8 KV, MTP drafting) remains in the catalog.

## Procedural asset generation

`generationContract.js` supplies a shared generation and revision contract. The original brief is retained alongside a 350–550 word construction plan (up to 1,800 output tokens). Geometry and material references are always available; texture, animation, shader, interaction and lighting references are selected by subject with a 14,000-character reference budget. Retry uses the same contract. A rendered frame and animation callbacks are validated before success; procedural runtime failures get up to three bounded repair attempts with the actual error. The generated-code THREE facade supports local instance-matrix rotations without modifying the global library or losing translations; supported deterministic repairs run before model repair. Repairs use at most eight exact, uniquely matched text edits (2,048 output tokens), preserving unaffected construction and rejecting ambiguous replacements. Shader compilation failures propagate instead of leaving a falsely successful blank asset. Refinement preserves animation and unaffected geometry instead of enforcing dramatic changes.

The renderer preserves authored roughness, transmission, unlit materials and emission. It no longer fills arbitrary empty vessels or adds fallback stars, glow and lens flares. Postprocessing resets to neutral before execution and does not overwrite authored settings afterwards. Performance presets control sampling and shadow resolution rather than color grading. Object generation defaults to Studio presentation; Environment exposes the existing lighting/weather backdrop. Build/game worlds retain their scale and camera.

`FLUID.basinWater({radius,y,depth,color})` adds a water surface to bespoke basin geometry and `FLUID.oceanWater` covers open water; both draw the see-through surface described under [Water](#water). `FLUID.jet({from,to,radius,color})` provides curved clear jets and instanced moving droplets. `FLUID.stream` remains available for stylized waterfall sheets. Fountain helpers accept `stoneColor`, `waterColor` and `rim`; bespoke architecture still needs authored geometry.

Validation: `node --test test/generation-contract.test.mjs test/model-context.test.mjs test/game-runtime.test.mjs`. With the Vite preview running, `BONZAI_UI_URL=http://127.0.0.1:5179 node --test test/generation-rendering.browser.test.mjs` executes real WebGL fixtures and checks fluid optics, animation, material preservation and constrained widths. These fixtures do not establish general model quality or device FPS. Existing saved code keeps its authored decoration; regenerate or refine it to adopt the new generation contract.

## Fresh interpretations

Each procedural generation gets a fresh creative direction and up to three previous assembly plans for that same prompt and asset kind. Directions change unspecified form and detailing decisions; explicit constraints stay binding. Reference reconstruction remains faithful, and refinement retains the existing design. Direction metadata is stored with the local inference record.

The shared contract selects subject-appropriate technique guidance for organic, mechanical, architectural, soft-surface and expressive assets. Fluid construction guidance is included only for relevant subjects. There is no fixed mesh template selected by these categories.

A construction/material signature detects duplicate designs among newly saved records for the same prompt. Names, camera and particle decoration do not make an otherwise identical design new. A duplicate receives one bounded design revision; a repeated duplicate is reported as a failure instead of being saved as a fresh asset. This is a duplicate guard, not a perceptual quality score; historical records without signatures cannot be compared this way.

## Image reconstruction

### Context budgeting

3D requests one 32K slot with Q8 KV cache. The loader uses the on-disk GGUF size and available device budget, and prices the cache at the precision it is loaded with (`kvCacheShare` and `generalContextPlan` in `src/main/modelContext.js`): a `q8_0` cache takes 34/64 of a 16-bit one, so the default 3D model (Inkling 2 Mini Q4, 17.6 GB) is given its 32K on 32 GiB of unified memory, where an estimate that counted every cache as 16-bit allowed 16K and left a level under 4K tokens to be written in. The memory set aside and its 15% margin are the same either way, and a cache type the estimate does not know is counted at full size. Qwen3.8's estimate accounts for its 16 full-attention layers rather than treating all 64 hybrid blocks as conventional KV attention. The LOW profile caps this estimate at 32K. The budget reserves 30% of total unified memory plus compute overhead; it does not measure current memory pressure or separately reserve MTP buffers. This is a capacity estimate, not a hardware performance guarantee.

Inkling 2 Mini loads with flash attention and the `q8_0` cache on every platform (`inkling2Runtime` in `src/main/modelContext.js`; the company pool follows it). It adds an indexed relative-position bias to every attention call, which upstream Metal could not run inside flash attention: each attention pass fell back to the CPU (Q2 read 26 tokens/s and wrote 4.3 on an M1 Max), and turning flash attention off instead reserved a 4.9 GB attention buffer and a 16-bit cache at 32K, which put Q4 into swap on a 32 GB Mac. The bundled llama.cpp carries `scripts/llama-patches/0001-metal-flash-attn-indexed-bias.patch`, which applies the bias inside Metal's 8x8 and vec kernels: at 32K the attention buffer is 0.40 GB and the cache 0.67 GB, against 4.95 and 1.26, and llama.cpp's own comparison with the CPU passes for every supported case. CUDA, ROCm and Vulkan already ran the bias inside flash attention. Qwen4 keeps its weights on the GPU up to 0.65 of memory (`qwen4CpuMoeLayers`): 5 of its 41 layers compute their experts on the CPU on a 32 GB Mac, where half of memory left 15 there. It reads 264 tokens/s and writes 46 at that prompt length, against 117 and 22 before. All weights on the GPU ran out of memory at the first request. The visual review's vision model loads with a 16K context (`VISION_REVIEW_CONTEXT`); 4K refused a long brief with its image.

The loaded context is reported separately from the model's advertised maximum. Before each 3D call, llama-server renders the chat template and tokenizes the prompt; the remaining capacity bounds output.

A scene is never refused, or left cut off, because little of the context is left (`gen3d/codeBudget.js`, `callSceneLLM` in `Generative3D.vue`). Every request that writes a whole scene (the first pass, its retry, a set piece, a replaced object, an assembly rebuild, a revision) builds its prompt at four lengths, `PROMPT_DETAILS` in `generationContract.js`: `full`, `lean` (no API references, recipes or helper catalogue), `compact` (the essentials of the contract with the checklist and the subject's techniques) and `minimal` (the essentials, with a long plan shortened part by part so every part is still named). `fitPrompt` asks with the fullest one that leaves a whole scene's room (`SCENE_ROOM`: 4,096 tokens for an object, 6,144 for a level or game), or else the one that leaves the most. An answer the context still cuts (`finishReason` `length`) is kept up to its last whole statement (`wholeStatements`; up to its last whole line when going back to a statement would give up more than 30% of it, as in a scene built as one long block) and the rest is asked for from there (`buildSceneContinuation`, joined by `joinContinuation`, at most three times). The request says where the scene stopped (`continuationState`: every statement complete, or which blocks are still open and are to be closed once) and that no name already declared is to be declared again; a long scene is shown to it by its opening and its end. A scene written to its end that does not parse is corrected where it is wrong before anything is written again: `validateSceneBody` gives the line and the lines round it, and at most two requests for exact edits (`buildSceneRepair`, `applySceneEdits`) are made before the retry. The log says why a scene could not be run; it is not called truncated unless it was cut. A retry after a cut answer is asked one length shorter, never with the first prompt and more text. The context itself is never raised: it is sized to the device's memory. Only a context too small for even the shortest prompt ends a request, with the main process's own message. `test/code-budget.test.mjs` covers the arithmetic, the joining, the statement a cut scene is gone on from and the line a fault is on; `test/scene-context.browser.test.mjs` runs whole generations on 16K, 8K and 6K contexts, and one whose only fault is a line that is corrected. Code generation uses isolated requests, so another chat's persona and history cannot consume its budget. `test/model-context.test.mjs` covers the 32 GiB case, larger quantizations, precision changes, the cache precision and output budgeting. Main-process changes require a desktop restart and model reload.

BonzAI applies selected img2threejs concepts without replacing its renderer or
introducing a second scene lifecycle. The reconstruction pipeline uses:

- reference admission and suitability checks
- detail inventory and topology classification
- structured component, material, socket and collider specifications
- locked blockout, structure, form, material and interaction passes
- deterministic spec validation
- silhouette, proportion, colour and multi-angle diagnostics
- bounded correction loops

Specifications compile to BonzAI's existing `MAT`, `TEX`, `SHADER`, `FLUID`,
`FX`, `P`, and `GAME` APIs. The current renderer produces every comparison image,
and local vision resolves ambiguous review findings. Specifications and review
history persist with the inference record.

The pipeline deliberately excludes:

- upstream post-processing or environment setup
- a second Three.js scene, camera or render loop
- arbitrary generated imports
- unfinished character-rig and GLTF claims

## Gameplay runtime

`GAME` is created by `makeLibs()` beside the rendering namespaces and shares the
viewer update loop. A generated game creates one session:

```js
const game = GAME.create({
  title: "Relic Run",
  genre: "action adventure",
  state: { score: 0, health: 100 },
  objectives: [
    { id: "relics", type: "collect", label: "Recover 5 relics", target: 5, tag: "relic" },
    { id: "exit", type: "reach", label: "Reach the gate", target: 1, trigger: "gate" },
  ],
});
```

The runtime currently provides:

- ready, running, paused, won, lost and disposed lifecycle states
- keyboard action mapping and edge-triggered input
- player and actor registration
- ordered level registration and transitions
- authored object-to-object interaction graphs
- per-actor update behavior
- follow camera
- trigger volumes and collision checks
- collection, damage, defeat, score and custom events
- collect, score, defeat, reach, survive and custom objectives
- checkpoints and restoration
- accessible HUD
- automatic cleanup when a new generation replaces the current one
- companion-controlled objective navigation and combat
- gravity, jumping (`Space`) and a fall-out-of-world event when the player sets `jump`
- ground from `session.ground(height | (x, z) => height, levelId)` and standing on solids
- land under the declared ground: after the viewer shapes the scene's ground it
  calls `session.terrain(terrainUnder(root))`, so the floor is the declared level
  plus what the land rose there, actors with no declared ground follow the land
  as they travel, spawn points are taken again, and a solid that is land is stood
  on at its real height (`solid.surface`) and walked up instead of into
- actor options `pickup`, `heal`, `contactDamage` and `behavior` (`chase`, `patrol`),
  which move through the same collision as the player
- repeating triggers (`cooldown`) and `R` to replay a finished run
- enemies that fight, declared as data: an actor whose `behavior` names
  `attacks`, `sight`, `fov`, `forget` or `leash` is given a mind
  (`actor.combat`). It sees the player only in range, in its field of view and
  with no solid between; pursues; winds up with a warning the runtime draws
  itself (a ground wedge named `attack_telegraph` showing reach and arc, a
  lean and a warm glow); lands each swing once inside its `active` window;
  recovers; is staggered when hurt during a wind-up or recovery unless the
  attack has `armor`; forgets after `forget` seconds unseen and walks home
  past its `leash`. `GAME.create({ maxAttackers })` (default 2) caps how many
  attack at once. Attack fields and defaults are `ATTACK_DEFAULTS`
  (`attackOf`, `sampleAttack`); events are `windup`, `attack`, `hit`, `miss`,
  `recover` and `stagger`. Without those fields the older `chase`, `patrol`
  and `contactDamage` path runs unchanged
- a camera eased apart in place and aim, drawn in at once by what stands
  between it and the player and let out slowly, with `session.lockOn(id)`
  (released on defeat or after a few seconds out of sight) and
  `session.shake(metres, seconds)`, which also answers player damage and does
  nothing under reduced motion
- collision that holds (`gameCollision.js`): a body's footprint is measured
  once and does not grow into a wall as it turns; a body found inside a solid
  is pushed out along the axis of least penetration instead of walking on
  through; the player under gravity steps up 0.35 m (kerbs, stairs) and
  everything clears 0.12 m of floor trim; a jump stops at a ceiling and is as
  high at 20 frames a second as at 144; enemies give way to one another and
  block the player; and the camera boom asks the walk surfaces, not every
  triangle, so leaves, grass and water no longer pull it in. In walk mode
  (`levelNavigation.js`) the front of the body is probed from above between
  knee and head, so rails, table tops and counters stop the walker

**Physics.** Games are arcade by default: solids are boxes a walk is swept
against, and nothing else is loaded. A game made with `GAME.create({ physics:
'realistic' })`, or switched in the editor under Rules & Goals → Physics and
stored as `gameplay.physics`, loads `gen3d/gamePhysics.js` on demand and with
it Rapier, which ships with the app. Things declared with `game.body(id,
object, options)`, and every `prop` placement of a compiled project, become
rigid bodies. Shape, mass, friction and bounce come from what a thing is
called, what it looks like and how large it is (`shapeOf`, `substanceOf`,
`SUBSTANCES`); anything over 3.2 m or 4000 kg stays part of the level, and
`settings.loose: false` pins a prop. The level's registered solids and
declared ground are the static colliders, with shaped land as a heightfield.
The player and enemies keep their arcade walk as kinematic cylinders: they
push light things, are stopped by heavy ones, stand on them, and their blows
throw them (`game.physics.strike`, `impulse`, `launch`, `blast`). Time
advances in fixed 1/60 s steps with interpolation, resting bodies sleep, and
the number that move at once follows the performance setting (`BODY_LIMITS`:
24, 48, 96, 192). `await game.physics.ready` before `game.start()` opens a
game with its world live; if physics cannot start, the game continues as an
arcade one. Not done: contact sounds, drivable vehicles, a moving body
carrying the player, physics in walk mode. Tests: `test/game-physics.test.mjs`,
`test/game-collision.test.mjs`.

### Sound and music

Every game sounds without its code asking (`gen3d/gameAudio.js`). There is no
sound-effect model on the device, so effects are synthesised: `renderSound(name)`
returns samples for `collect`, `score`, `jump`, `land`, `step`, `hit`, `damage`,
`defeat`, `shoot`, `open`, `interact`, `objective`, `levelClear`, `win`, `lose`,
`fall`, `start`, `pause`, `resume`, and for enemies that fight `windup`, `swing`
and `stagger` (played only for a runtime swing, so an older game's own `attack`
event stays silent). The runtime's own events play theirs
(`EVENT_SOUNDS`), and footsteps follow the player on the ground.

Music loops under the game in one of six moods (`calm`, `playful`, `heroic`,
`tense`, `dark`, `mystery`), chosen from the game's title, description and
objective labels (`moodOf`) or stated as `music: {mood}` in the spec. A composed
loop (`musicPlan`, `renderMusic`) plays at once. When **Sound** is on, the
workspace also asks ACE-Step for a 30-second instrumental through `/audio/music`
(`auto_download: false`); the track is kept in IndexedDB under the game's own key
and replaces the composed loop from then on. Without the music model the composed
loop stays.

Game code may call `game.sound(name, {volume, pitch})` for an event the runtime
does not know and `game.music({mood})` or `game.music(false)` to change or stop
the music. A wrong sound name logs a warning and never stops the game. The HUD
has a Sound on/off button; the choice is remembered (`bonzai-3d-game-sound`).
Sound starts only after a click or key, as browsers require.

Tests: `node --test test/game-audio.test.mjs` (every effect audible and bounded,
every loop seamless, events bound through the real runtime). Nobody has listened
to these in this change: the checks are numerical.

## Instant levels and games

A level or a complete game can be built with no model call. This is the fast path
and the reason it exists is the measurement below: the model-written path takes
minutes and failed the quality gate.

```text
brief -> planWorld() -> blueprint {v, theme, size, seed, title}
      -> layoutWorld() (pure: rooms or terrain, spawn, exit, slots, colliders)
      -> H.world(blueprint, MAT) (merged and instanced Three.js geometry)
```

| File | Responsibility |
| --- | --- |
| `gen3d/worldLayout.js` | Themes, sizes, seeded planning, layout and the reachability check. Pure, no Three.js. |
| `gen3d/worldKit.js` | `H.world`, `H.worldColliders`, `H.worldGround`. |
| `gen3d/trees.js` | Grown trees: limbs, forks and thickness from a spec, bark tubes, crowns of sprig, needle or frond cards, three detail levels, leaf light and wind. |
| `gen3d/vegetation.js` | `H.tree`, `H.trees`: grown trees for any generated scene, instanced by detail level. |
| `gen3d/sceneUpgrade.js` | Flat water sheets, ball-on-a-stick trees and plain-colour ground made into engine water, grown trees and scanned ground; open seas carried to the horizon. |
| `gen3d/foliage.js` | Sprig, needle, frond and grass card textures with coverage-preserving mipmaps, tuft geometry, grass wind. |
| `gen3d/atmosphere.js` | Level moods, haze and light balance. Pure, no Three.js. |
| `gen3d/volumetric.js` | Sun shafts and lamp halos in the haze, as one post-processing pass. |
| `gen3d/relief.js` | Per-pixel depth for photographic surfaces. |
| `gen3d/weathering.js` | Wear on generated objects, levels and games. |
| `gen3d/water.js` | The water surface and the pass that draws it over the finished frame. |
| `gen3d/studio.js` | The object studio: lights, softboxes, backdrop, edgeless floor with a mirror image, and exposure metering. |
| `gen3d/texelDensity.js` | Scanned surfaces at real size, with grain along each part. |
| `gen3d/actorKit.js` | `H.actor(kind, options)`: `hero`, `sentinel`, `slime`, `crystal`, `coin`, `orb`, `portal`, `spikes`, `beacon`. |
| `gen3d/gameTemplates.js` | `createInstantLevel`, `createInstantGame`, `addGamePieces`, `ruleCondition`. |

Rules that keep it correct:

- A blueprint is five fields. The saved level source is one `H.world(...)` call, so
  history, the level editor, World Forge and export treat it as an ordinary level.
- The same blueprint always builds the same world. Words in the brief choose the
  theme and size (English and French); the seed varies only what the brief leaves open.
- `layoutWorld` flood-fills from the spawn on a half-metre grid and throws when the
  exit cannot be reached. Slots offered to gameplay are reachable ones only.
- Themes are `dungeon`, `station`, `temple` (rooms) and `forest`, `desert`, `snow`,
  `island`, `moon` (terrain). Surfaces use the bundled photographic materials.
- The island is the one terrain whose edge goes down instead of up: a rounded,
  wandering coast outside the play area, palms, a beach, and one sheet of water at
  sea level that runs to the horizon in place of the ring of hills. Its relief only
  rises from the beach, so no hollow inland fills with sea, and nothing a player
  must reach is offered under water. The player is still stopped by the level's
  invisible bounds before the waterline on most sides.
- Terrain worlds continue past the play area: a coarse ground ring runs to hills
  about 1.4 km out, with scattered trees on it. That scenery is marked
  `excludeFromBBox` and casts no shadows, so framing and the sun's shadow map still
  fit the playable level. Distant trees sit on a soft blot instead.
- Trees are grown, not assembled: a trunk forks into limbs whose thickness follows
  the shoots they carry, and twigs hold cards of several leaves. Leaves are lit
  from both sides, glow when the sun is behind them, darken towards the middle of
  the crown and move in the wind with their branch. Broadleaf, pine and palm share
  the code. The 30 trees nearest the route are built in full, the next 110 with
  fewer, larger cards, and the rest with a bare trunk and a thin crown.
- Grass is instanced tufts, absent from the track, the start and the finish. Card
  textures are generated as raw pixels, so worlds build identically in headless
  tests.
- A game template (`collect`, `hunt`, `survive`, `escape`) places built-in actors on
  layout slots and writes ordinary World Forge placements, roles and clear
  conditions. Objective pieces take their slots first so every game can be won.
- In the Build tab, **Add game pieces** on the asset shelf adds the built-in actors
  a project lacks (matched by kind), and **Rules & Goals** adds win conditions by
  hand; both work on model-written levels as well.

Measured on an Apple M1 Max (32 GB) in Chrome against the real `Generative3D`
view, 16 November 2026:

| Path | Time | Result |
| --- | --- | --- |
| Model-written level (17 October record, 27B) | 10 min 41 s | Failed visual review |
| Instant level | 0.4–1.9 s | 11–15 draw calls, 6k–171k triangles, 60 FPS, no inspection warnings |
| Model-written game (17 October record, 27B) | 19 min 15 s | Runtime failure, not playable |
| Instant game, click to playable | 0.9–2.0 s | Playable, collision and win verified, 58–61 FPS |

Those times are GLSL's. On WebGPU a game is playable about 4 s after the
click at High (30 November 2026), half of it the renderer building shaders
before play; see "What a capture costs on WebGPU" under reflections.

After the 27 November 2026 vegetation, horizon, atmosphere and lighting work an
instant level is 11–23 draw calls and 3k–295k triangles, counting the scenery
beyond the play area (every theme and size, three seeds). `test/world-kit.test.mjs`
holds the whole frame to 300k triangles and 28 draws. Frame rate was re-checked
only in headless Chrome on Apple silicon at the High tier (60 FPS in a medium
level of each theme, with relief, light in the air, the level probe and lamp
shadows on); integrated GPUs and Windows and Linux drivers were not re-measured.

The first build in a session is the slow end of each range because it loads the
material textures. A sweep of 10,080 generated games (every template, theme, size,
difficulty and 30 seeds) found none that could not be won.

Limits, stated plainly:

- Instant worlds are stylised geometry with photographic surfaces. They are not
  AAA assets: no authored meshes, skeletal animation, baked lighting or audio.
- Vegetation is generated: three kinds of tree and one grass, no authored tree
  meshes and no undergrowth beyond bushes. The model path for levels has no
  vegetation helper yet, so model-written trees are still whatever the model
  builds.
- The level probe is taken once, at the start point. It does not follow the player
  or update when lights change, so a far room is lit by the first room's bounce.
- Wear is the same recipe for every object. It cannot tell paint from bare wood
  and adds no chips, dents or decals to the geometry.
- Rooms are still sparsely furnished, and floors have no reflections.
- Variety is eight themes and two layouts. A brief outside them falls back to a
  theme chosen from the seed.
- Object generation is unchanged and still bound by local model speed.
- The model path for levels and games has not been taught to emit blueprints or
  `H.actor`; doing so needs a measured run with the code model.
- Verification used macOS only. `test/instant-game.browser.test.mjs` runs the flow
  in a real browser when `BONZAI_UI_URL` points at the Vite renderer.

## World Forge compiler

World Forge persists reusable objects, ordered levels, placements, roles,
interactions and ownership references in a versioned project. Its deterministic
compiler runs each generated asset in an isolated builder scope, preserving the
existing rendering code while assembling one playable runtime.

The UI separates work into **Generate** and **Build**. Generate produces either
a level from text or an object from text, with an optional reference image for
reconstruction. **Edit level** opens the level in Build without requiring saved
objects, game rules, a wallet or a collectible. The editor uses an orbital camera
and pauses animation callbacks so the geometry stays still while positioning it.
Click an assembly or use the scene hierarchy to select a nested mesh or a single
instance. Move, rotate and scale use Three.js transform handles or numeric inputs;
optional snapping uses 0.25 units, 15 degrees and 0.1 scale increments.

Saved objects can be dragged onto visible level geometry or selected and placed
with a click. Placement is raycast against level surfaces, with the ground plane
as a fallback, and stored in level coordinates. Gameplay roles and interactions
remain optional, with explicit playtesting separate from editing.

Selective regeneration prompts the local code model for an isolated replacement.
The replacement is fitted to the old bounds and retains the selected transform;
regenerating a placed asset creates a new asset reference only for that placement.
Native geometry uses source paths and structural signatures in `level.partEdits`;
an incompatible source change fails rather than targeting another node. Merged
geometry is editable as a mesh, not as separate disconnected faces. Individual
instances can be replaced without modifying the other instance matrices.

Preview and game compilers share these edits and locally seeded procedural
randomness. Edits are committed after runtime validation, saved in the local
project, and support session Undo/Redo. **Save level** creates a history record
with both renderable source and an editable `levelProject` snapshot, which can
be reopened or exported as GLB. Runtime checks and bounded repair attempts do
not establish the visual quality of a generated replacement.

An enemy placed in a level shows on the ground what it does from where it
stands: an amber band at the distance it notices the player from, with a faint
fill inside it, and a red fan for its attack, from its near edge to its far one
(lunge included) across its arc, turned the way it faces. The numbers are
`placementReach(placement)` (`gen3d/gameProject.js`), the same the compiled
game is given, and the marks are `reachMarks` (`gen3d/levelEditControls.js`).
Every enemy's marks are drawn at once, the selected one at full strength; they
follow it as it is moved or turned, change with its settings without the level
being built again, are seen through walls, and go with the editor, so no saved
picture or export holds them. An enemy that neither moves nor attacks has
none. Enemies have no patrol routes, so none are drawn.

Validation: `node --test test/level-editing.test.mjs test/game-project.test.mjs`.
With Vite running, `BONZAI_UI_URL=http://127.0.0.1:5179 node --test
test/level-editor.browser.test.mjs` checks the actual editor with deterministic
inference responses; it does not benchmark a live local model.

Each placed instance can be a main character, enemy, trap, collectible, buff,
debuff, checkpoint, platform, goal or scenery object. A level can clear by collecting,
defeating, reaching, surviving, scoring or emitting a custom event. Multiple clear
conditions can require all conditions or any one of them. Reach is one gameplay style,
not an assumed finish marker. Authored interactions connect placed instances and support
activation, collection, damage and unlocking. Playtesting runs directly inside
Build. Publishing becomes available beside the level tabs when every level validates.

An enemy's settings are `health`, `damage`, `speed`, `range` (how far it
notices, 11 m unless given), `behavior: "static"` for one that stands still,
and `attack`: `"strike"` or `"pounce"` (`ENEMY_ATTACKS`), `true` for a strike,
or an attack written out in the runtime's own fields. With an attack it winds
up, warns and swings as described under Gameplay runtime, doing the
placement's damage; without one it hurts on contact as it always did, so a
saved project compiles to what it compiled to before.

Game collectibles are registered with a manifest hash in
`BonzaiGameRegistry`. `GameTokenFactory` only issues an ERC-20 when the caller
owns both the canonical BonzAI collection and the registered game token ID.

The renderer remains the visual authority. New systems consume its public runtime
instead of rewriting it.

## Web export and publishing

A game or level exports as one HTML file that plays in a browser with nothing
behind it: no server, no network, no account.

- `npm run build:player` (part of `npm run build:vite`) builds the web player from
  `src/player/` with `vite.player.config.ts`: the viewer and the game runtime as
  one script and one stylesheet in `.vite/renderer/main_window/player/`. The dev
  server builds it on first request.
- `gamePage()` in `gen3d/gameExport.js` writes the page: the player, the scene's
  code, the scans it uses reduced to `EXPORT_SCAN_SIZE` (1024 px), its painted
  textures and its music, all embedded. Text from a model or a user cannot break
  out of the page; a page that would reference anything outside itself is
  refused, as is one over `EXPORT_LIMIT` (200 MB).
- `exportGame(viewer, meta)` in `services/gameExport.service.js` gathers those
  parts from the scene on show. **Web** on a saved game or level saves the file.
- The page opens on a cover with the title, the keys and a Play button. The world
  is built and sound begins on that click.

**Publish** pins that one file to IPFS through the storage the user has already
set up (`storage.service.js`, Pinata) and shows a play link on a public gateway.
It asks first, naming the game and its size, because a published page is public
and cannot be reliably withdrawn. Nothing is published without that yes, and
publishing is unavailable until storage is configured.

Limits: a page is about 10 MB before its scans (half of that is the sky), so a
typical game is 15 to 25 MB. Touch controls and the icon font are not in the
page. Publishing was not exercised in this change, and the gateway link is
untested.

Tests: `node --test test/game-export.test.mjs`; with the preview running,
`test/game-export.browser.test.mjs` exports a game with a painted sign and a
music track through the app's own service, opens the file from disk with the
network blocked, presses Play and plays it.

## GLB export and collectible attachments

Each successful 3D history item has a **GLB** action. The selected record is rebuilt
in an isolated local viewer so exporting an older item does not export or replace
the current scene. The binary glTF 2.0 file contains geometry, materials, instances
and authored glTF animation clips. JavaScript update callbacks, custom shader code,
physics and postprocessing are not portable glTF behavior; use the source and
the playable page for those features.

The file stands alone: every texture is inside it, opaque ones as JPEG and none
larger than `GLB_TEXTURE_SIZE` (2048 px), so a painted level stays a size other
tools open. `glbFacts` reads a file back (meshes, materials, textures, clips,
extensions, whether it refers to anything outside itself); `withSceneViewer`
(`gen3d/glbExport.js`) is the one hidden viewer both the export and the mint build
in. It is given the record's kind and brief, so a level is built as a level, and it
reuses the paintings and the music already made for the record without starting
the image or the audio pipeline.

3D minting builds a portable package before any upload: this model, the standalone
page of the web export above, and the source. Each is stored on IPFS and named in the
metadata by content address, size and SHA-256 (`properties.portable`, described in
[Media Mint pipeline](MINTING.md#portable-3d-tokens)). `animation_url` is the model
for an object and the playable page for a level or a game. A failure to build or to
upload any of the three stops the mint. `https://bonzai.sh/play` shows or plays any
such token in a visitor's browser. No storage upload or wallet transaction is
performed by local GLB export.

Tests: `test/glb-mint.test.mjs`; with the preview running,
`test/glb-export.browser.test.mjs` and `test/portable-mint.browser.test.mjs`.

## Runtime recovery

Generated geometry accepts Path contours at the ShapeGeometry/ExtrudeGeometry
boundary by copying them to Shapes without modifying Three.js globally. A runtime
ReferenceError from a single undeclared assignment can be repaired deterministically
using AST positions; unknown input values are never guessed. Generation then has
up to three bounded repair attempts, with actual rendering after each edit. No-op
repairs stop immediately. Exhausted failures retain source and diagnostics in history
for inspection instead of storing an empty result or reporting success.

## Unfinished generations

A generation is in the history from the moment it starts, not only once it ends
(`src/stores/taskJournal.js`, shown by `components/TaskHistoryRows.vue` at the head
of the 3D history). The journal holds unfinished tasks only: running, interrupted
or failed. A task that ends is removed, since its result is then in the history
proper.

It is written to `localStorage`, at once and at every stage reached, because the
write has to have happened by the time a refresh takes the page away. The plan and
blueprint, the finished scene code, and the model's answer as it grows (at most
every 1.5 s) are kept with the task. While a page works on a task it holds a Web
Lock of the task's name; a stored task marked running whose lock nobody holds was
cut short, and becomes interrupted when the next page reads the journal.

What happens to a task that did not end:

| What took it away | What is kept | What happens next |
| --- | --- | --- |
| The window refreshed, crashed or was closed | Plan, blueprint, the answer so far | The request the old page left the model answering is stopped once, when the app starts (`taskJournal.recover`). The 3D view goes on with the task by itself if it last did anything under ten minutes ago, and otherwise shows it with **Resume**. Planning is not repeated; a scene part-written is carried on from its last whole line (`buildSceneContinuation`), not asked for again. |
| The 3D view was closed (another tab opened) | Everything, as the model is left to finish its answer | The scene is kept as "written and waiting to be built" and the next 3D view builds it without asking the model again. While the model is still writing, that view shows the task as running and starts nothing beside it. |
| It failed | Its prompt and the reason | It stays in the history with the reason, to be tried again from its prompt or dismissed. |

A task is taken up by itself at most twice, so one that brings the page down cannot
do so forever. A reconstruction from a reference image is started again rather than
resumed, because the image is not kept with the task. `npm run dev` serves the app
with hot reload: saving a source file remounts the 3D view or reloads the window in
the middle of a generation, which is the case this exists for.

The same journal heads the image, audio and video histories. Those results arrive
whole or not at all, so there is nothing to resume: `beginGenerationTask` in
`stores/generationStore.js` records the request as it is made, and when it ends the
entry is removed (delivered), kept with its reason (failed), or kept as waiting for
its model (the service answered that a model must be downloaded first, which also
releases the generation so it can be asked again). A request the window was
refreshed in the middle of is found interrupted. Each of these offers **Try again**,
which sends the prompt again with the view's current settings; asked for again, a
task takes the place of the entry of the same prompt that did not end.

A chat message is written to the conversation history as it is sent, marked as
interrupted; the outcome of the answer, whichever it is, is written over it. After
a refresh in the middle of an answer the question is therefore still in its
conversation, with the chat's own Retry.

Not recorded yet: a 3D revision, a replaced level object, and the answer text a
chat had streamed before a refresh (the question is kept, the partial answer is
not).

`test/task-journal.test.mjs` covers the journal. `test/generation-resume.browser.test.mjs`
refreshes the window in the middle of the model's answer, closes the view while the
model writes, fails a generation, and finds a task days later, each through the
workspace's own Submit action. `test/media-task-history.browser.test.mjs` does the
same for a failed, held and refreshed image request, a failed sound and video, and
a chat message refreshed in the middle of its answer.

## Assembly validation

Object and level generation first requests a local, JSON-only assembly plan (`assemblyContract.js`). The plan specifies an operating principle, named functional parts, root-local bounding envelopes, surface roles and contact/containment/order/separation constraints. Malformed JSON/schema receives one retry with the previous response and specific error. After two malformed responses, generation continues from the original brief without claiming a validated plan. Model/transport failures still surface as errors.

Generated meshes are measured in root-local coordinates, including instancing. Missing/duplicate parts, opaque glazing, absent emissive surfaces and disjoint intended contacts first receive a bounded exact-edit repair, then one complete rebuild if necessary. A disjoint contact is actionable only when the planned contact is itself consistent. Other bounding-envelope deviations and spatial relationships remain advisory: overlapping envelopes do not prove intersecting surfaces, especially for glazing inside frames. Repairs that fail, do not reduce errors, or substantially worsen part displacement restore the drawable original. Runtime/shader failures retain bounded targeted repair and remain errors if unrepaired. Visual suggestions follow construction checks. Saved object records retain the contract; refinement updates the plan, and a failed refinement restores the previous source and plan. Legacy records without contracts remain usable.

`H.framedPanels({radius,height,sides,rail,clearance,thickness,y,glassMaterial,frameMaterial})` constructs an open chamber with panes inset from shared rail openings. No solid central housing is added. Tagged light-source assemblies are checked for a nearby point/spot light and opaque obstruction along ten sampled triangle-ray paths; this is a visibility diagnostic, not a guarantee of physical light transport. Candidate construction rebuilds are syntax-checked before rendering, with one targeted syntax-repair attempt; invalid candidates leave the current scene untouched.

`H.radialPanels({radius,height,sides,thickness,y,material,gap})` constructs outward-facing polygonal panels (radius is the apothem). `H.strutBetween(from,to,radius,material,segments)` aligns a support to exact endpoints. Both produce ordinary Three.js meshes suitable for GLB export.

These checks validate bounding envelopes and specified material roles, not solid geometry, watertightness, functional mechanics or semantic correctness of arbitrary objects. An incorrect but internally consistent plan can still pass. No web references are fetched automatically; reference images remain an explicit input. Tests: `node --test test/assembly-contract.test.mjs`; run `BONZAI_UI_URL=http://127.0.0.1:5187 node --test test/assembly-pipeline.browser.test.mjs` against an isolated Vite preview for complete Generate-action coverage with controlled local-inference responses and actual WebGL/persistence. These tests do not establish live-model aesthetic quality.

## Visual quality review

Object and environment generation, including whole-scene refinement, inspect three
actual renders: overall construction, reverse construction, and a close-up of a
significant part (individual instances are eligible). Each image is reviewed
separately by installed local vision at 768 × 768. Output budgets still need to fit
the shared vision model's 4K context. The camera, aspect, renderer size, clipping range,
controls and render-quality setting are restored after capture. Inspection images
are retained alongside the hero thumbnail in local history.

The correction engine supports two bounded attempts, but these are disabled for the
current unqualified visual judge (see calibration above). Its acceptance logic requires all views to pass;
category scores use the weakest view and overall scores are recomputed from the
categories rather than trusting the model's reported total. Corrections cannot
trade more than 0.04 in any category or view for an improved total. Worse, failed or
unreviewed corrections restore the previous draft. No implicit model downloads or
peer requests occur. These checks are fallible local-model assessments, not an
AAA certification; they add generation latency.

Passing requires a valid affirmative verdict, minimum category scores and no
unresolved defects. Contradictory model assessments remain drafts.

History carries no review label. Each record opens a generation log instead
(`traceLog` in `gen3d/generationTrace.js`): one line for every stage the generation
went through, in the order they began, with the time of day, how long it took, the
tokens written and their rate, and a mark where the model stopped because its
context was full or a stage failed. A record kept before traces recorded when they
began is dated back from the time it was saved. Beside the title a record shows how
it ran, not what ran it: tokens per second, the context size it was given
(`contextSaid`: 32768 is "32K") and the time it took. A card whose picture was lost
or never taken is given one the next time its record is shown
(`updateObjectPreview`). Missing vision or malformed reviews never count as passes. Games receive visual
suggestions but still need interaction testing; relief fallbacks remain unreviewed.
Studio uses neutral lighting and softbox reflections. Environment preserves the user's
outdoor settings and stylized reflective ground/grid; levels supply their own ground.
Studio's local PMREM environment contains rectangular HDR emitters
for broad specular highlights. Neither mode changes authored geometry.

Generated async construction IIFEs are awaited using an AST rewrite in both
normalization and the viewer execution boundary (including legacy saved modules).
This prevents empty-root validation and disposal while scanned materials are still
loading. Only directly invoked async function expressions in async scopes are
rewritten; animation callbacks and arbitrary calls are not guessed. Construction
errors propagate to bounded runtime repair. The generation deadline timer is
cleared after settlement. `test/async-construction.browser.test.mjs` verifies delayed
bundled texture loading, saved modules, error propagation and a subsequent retry.

`sceneInspection.js` rejects non-finite geometry/normal/UV/transform data and invalid
indices before declaring a render successful, including the initial animation update.
Shader compilation diagnostics are enabled during the validation frame. Saved
modules are unwrapped before normalization so reopening history does not
redeclare the host runtime or alter its procedural seed. Draw-call, triangle, material and
UV diagnostics accompany visual review. Low polygon counts are not an error:
minimal and low-poly briefs remain valid.

Production construction helpers are shared by preview, level editing and game
compilation:

- `H.latheProfile([[radius,height],...], segments)` creates turned cross-sections;
  include interior walls and a bottom when building a hollow vessel.
- `H.bevelPanel(contour,{depth,bevel,holes,segments})` creates bevelled extrusions
  with actual openings. Coordinates are XY, extrusion runs along +Z.
- `H.worldUV(geometry,tileSize)` returns new geometry with baked physical-scale
  UVs for modular architecture and ordinary GLB export.
- `MAT.surface` now supplies matched linear normal/roughness maps and sRGB color,
  default 512px (128–1024 supported), shared by seed/repeat/resolution. `tileSize`
  sets physical normal scale; `relief:0` disables relief. Bump textures remain for
  compatibility. Export includes the normal textures without custom shader code.

The parametric library (`constructionHelpers.js`) adds 28 Object3D factories:

- Shells and fittings: `hollowTube`, `openVessel`, `openBox`, `wallOpening`,
  `fittedWindow`, `hingedPanel`.
- Architecture and furniture: `stairFlight`, `ramp`, `railing`, `supportFrame`,
  `shelfUnit`, `truss`, `beamGrid`, `archedSpan`.
- Mechanical parts: `wheel`, `wheelAxle`, `gear`, `pulley`, `boltCircle`, `spring`.
- Organic surfaces and detail: `pipeRun`, `taperedBranch`, `loftBody`, `clothPanel`,
  `facetedGem`.
- Placement and lighting: `terrainPatch`, `seatedProp`, `lightSource`.

Dimensions shared by mating parts derive their clearances, rather than asking the
model to calculate separate coordinates. Factories reject invalid dimensions and
bound subdivision counts. `seatedProp` uses the supplied terrain height function
at the placement point; it must run before parenting. It does not solve footprint
support or slope alignment. `gear` is decorative, branches are joined segments,
and lofts provide scaffolding rather than anatomical correctness.

`H.assemble({materials,parts})` builds a named hierarchy from an allowlisted recipe.
Each part has `id`, `helper`, `options`, and optional `parent`, `position`, `rotation`
(radians). Materials in options reference caller-supplied material IDs. Unknown
helpers/options, invalid vectors, unresolved parents and cycles are rejected.
Placement wrappers preserve intrinsic helper orientation. Recipes accept finite
JSON values, not callbacks or code; use direct helpers for terrain/drape callbacks.
The resulting parts remain editable ordinary meshes and export to GLB. Invalid
recipes are not attached to the scene; existing generation repair handles errors.

`constructionCatalogue.js` selects at most eight relevant helper signatures for
initial generation, refinement and repair. `node scripts/audit-3d-construction.mjs`
reports routing coverage for all 296 briefs (240 objects, 28 levels, 28 games).
A helper match is **not** a validated finished asset: every report row retains
`requires-generated-output-review`. Arbitrary custom topology, subject identity,
level reachability and gameplay still require their own validation. No correctness
percentage is inferred from keyword coverage.

Run `node --test test/construction-library.test.mjs` for geometric invariants,
parameter sweeps and recipe rejection. With Vite running, run
`BONZAI_UI_URL=http://127.0.0.1:5179 node --test test/construction-library.browser.test.mjs`
for the actual viewer and binary GLB export. This renderer test uses deterministic
fixtures; it does not claim that all example prompts were generated by a live LLM.

Prompt construction includes short subject-specific examples of hollow profiles,
real openings or manufactured panels. These are construction techniques, not
fixed scenes or replacements for the user's requested design.

Verify with `node --test test/scene-inspection.test.mjs test/render-quality.test.mjs
test/visual-quality.test.mjs test/generation-contract.test.mjs` and, with Vite
running, `BONZAI_UI_URL=http://127.0.0.1:5179 node --test
test/production-rendering.browser.test.mjs`. The latter exercises real WebGL,
embedded GLB textures, multiple views and camera-state restoration at desktop
and constrained widths.

## Example library

The 3D example picker is backed by `src/components/gen3d/exampleLibrary.js`:
296 editable briefs across 28 genre families, with 240 assets, 28 levels and 28
playable prototypes. Search combines subject text, genre and creation-type filters.
Selecting a brief sets Object, Level or Game mode and returns to prompt input;
it never starts inference, downloads, publishes or mints automatically.

Every genre has all three creation types. Coverage includes platforming, action
adventure, RPG, shooting, stealth, horror, survival/crafting, sandbox construction,
racing, sports, fighting, strategy, tactics, tower defense, spatial puzzles,
escape rooms, rhythm, roguelikes, metroidvania, vehicle simulation, farming,
management, space, flight, naval, party, narrative and board/card games.

These are prompt starters, not validated finished games. Playable briefs specify
bounded local single-player loops using the existing GAME API. Levels specify
traversable environments and placement groups, leaving actual mechanics to game
assembly. The library makes no claim of multiplayer or production-scale systems.

The library includes 200 additional asset briefs in 20 kits (10 assets each), bringing the total to 240 assets, 28 levels and 28 game prototypes. Kits cover castle/dungeon/town/station construction, industry, biomes, furniture, farming, vehicles, aircraft, naval objects, characters, equipment, puzzles, traversal, sports, tabletop, defense and set dressing. Each kit specifies common materials and connection dimensions. Filter by kit, genre and type, or search by subject. These are individual generation briefs, not pre-generated assets or a guarantee that independently generated meshes snap together without inspection. The library shows 24 results at a time and reports the full matching count.

### Bundled photographic materials

The local catalogue contains 172 independently selected 2K CC0 material sets in 22
families. The earlier Hyperstrike starter maps have been removed. Full provenance,
map checksums and tags live in `src/assets/materials/catalogue.json`. The maps total
approximately 1.85 GB on disk; only requested materials load into CPU/GPU memory.

Use `await MAT.scanned(exact_id, options)` or a family alias such as `wood`, `metal`,
`fabric`, `leather`, `brick`, `concrete`, `grass`, `snow`, `marble` or `alien`.
`variant: 1` selects a different scan within a family. `MAT.catalogue(query)` lists
relevant IDs. Generation/revision prompts receive a bounded, deterministic shortlist
using names, tags and English/French material terms. The full catalogue never fills
the inference context. Legacy family aliases resolve to the new scans. A name that is
neither an ID nor a family is read as a brief is (`resolveMaterial`): a word for a kind of
surface is that family (`dirt` is earth, `rock` is stone, with its variants) and a scan's
name written in words is that scan (`metal plate`). Only a name nothing in the catalogue
answers to fails the call.

Options include `repeat: [1,1]`, `normalStrength: .5`, `aoIntensity: .65` and standard
material properties. Pair with `H.worldUV(geometry, 2)` for a two-metre tile. Await
once and share across instances. Color, OpenGL normal and roughness are required;
AO and metalness maps are used when provided by the source. Missing optional maps
remain absent. Source metalness uses a multiplier of 1, not an accidental zero.

Vite bundles hashed assets for local HTTP and Electron file loading. No runtime
API, remote downloads or credentials are needed. GLB export embeds the used maps.
See [material provenance](../src/assets/materials/README.md) and reproduce with
`node scripts/fetch-material-library.mjs`. This improves surface fidelity; geometry,
lighting and intentional art direction still determine the final result.

### Editor and playtest camera

Scene objects and Rules & Goals open a dismissible right overlay inside the full
viewport. Selection opens the object inspector; AI design inputs have room for
multiline briefs. Transform edits keep the existing scene and camera mounted.

Playtest uses an independent player camera with first- and third-person modes.
WASD/arrows move relative to the view, dragging looks around, Shift sprints,
E/Space interacts, and Escape pauses. Restart resets the run; Back to Build
restores editing. Orbit controls and the studio ground are disabled during play.
The default controller remains grounded; jumping needs `jump` on the player,
and rigid bodies the Realistic setting under Rules & Goals → Physics.
