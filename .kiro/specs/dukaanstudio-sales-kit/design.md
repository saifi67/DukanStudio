# Design Document

## Overview

DukaanStudio is a two-package monorepo: an Express/Node 22 ESM backend that owns uploads, AI calls, audio, and HyperFrames rendering, and a React 18 + Vite PWA that owns intake and live theater UX. The backend is the single source of truth for job state; the frontend is a thin, event-driven projection of that state.

Key decisions:

1. **Job-centric, event-emitting core.** Every long-running behavior is modeled as a Job in an in-memory `Map` paired with an `EventEmitter`. Services mutate the store; the store emits events; the SSE route subscribes and translates events to wire events. This gives refresh recovery (Requirement 5) and live progress (Requirement 6) from one mechanism.
2. **Graceful degradation as a first-class design rule.** Every external dependency (Gemini image generation, Paranine, Gemini/Cloud TTS, BGM asset) has a deterministic fallback path so a job can always reach `complete` on a laptop with blank keys (Requirements 8.3, 9.3, 10.5).
3. **Pure cores, impure shells.** JSON parsing, copy validation/truncation, timestamp math, ratio-to-resolution mapping, retry policy, the render queue, and the UI state reducer are written as pure, dependency-injected functions. Side-effectful services wrap them. This is what makes the correctness properties below testable without network or ffmpeg.
4. **One parameterized template.** The 5-scene Master Template reads a single `config.json`; re-render for a new ratio is a config rewrite plus a queued render, never a second AI spend (Requirement 13).
5. **Single origin in production.** Express serves `frontend/dist` and `/storage` behind one port; the PWA service worker is explicitly forbidden from caching `/api` and `/storage` (Requirements 1, 14).
6. **One Google key, three uses.** A single `GEMINI_API_KEY` drives Nano Banana image generation (`GEMINI_IMAGE_MODEL`, default `gemini-3.1-flash-image`, swappable to `gemini-2.5-flash-image` or `gemini-nano-banana-3`), Gemini text fallback (`GEMINI_TEXT_MODEL`), and Gemini TTS (`GEMINI_TTS_MODEL`) through one `@google/genai` client. Paranine stays the primary Sovereign copy endpoint, Google Cloud TTS stays an optional override via `GOOGLE_TTS_API_KEY`, and each Google-backed stage keeps a no-key fallback.
7. **Self-contained render directories.** Stage 4 stages `studio_1..3.png`, the logo, and `final_audio.mp3` into `/render/assets/`, writes `config.json` with local `./assets/...` paths only (no `../` traversal), confirms HyperFrames CLI flags via `npx hyperframes --help`, and muxes audio with ffmpeg when the render is video-only.

## Architecture

```mermaid
flowchart TD
  subgraph Client
    PWA["DukaanStudio PWA (frontend/dist)"]
  end
  subgraph Express["Backend Service :4000"]
    API["API routes (/api/kits, /api/health)"]
    SSE["SSE route (/api/kits/:id/stream)"]
    STORE["Job Store (Map + EventEmitter)"]
    ORCH["Pipeline Orchestrator"]
    IMG["Studio Image Service"]
    PAR["Sovereign Copy Service"]
    TTS["Voiceover Service"]
    RND["Render Service"]
    STATIC["Static serving (prod: dist + /storage)"]
  end
  EXT1["Gemini API (@google/genai: image/text/TTS)"]
  EXT2["Paranine chat/completions"]
  EXT3["Google Cloud TTS (optional override)"]
  HF["HyperFrames CLI (npx)"]
  FF["ffmpeg / ffprobe"]
  FS[("storage/jobs/<jobId>")]

  PWA -->|"multipart POST /api/kits/generate"| API
  PWA -->|"SSE + polling fallback"| SSE
  PWA -->|"GET /api/kits/:id"| API
  API --> STORE
  API --> ORCH
  ORCH -->|"Promise.all"| IMG
  ORCH -->|"Promise.all"| PAR
  ORCH --> TTS
  ORCH --> RND
  IMG --> EXT1
  IMG --> FS
  PAR --> EXT2
  TTS --> EXT3
  TTS --> FF
  TTS --> FS
  RND --> HF
  RND --> FS
  STORE --> SSE
  STATIC --> PWA
  STATIC --> FS
```

Development adds the Vite dev server in front: it serves the React app and proxies `/api` and `/storage` to `http://localhost:4000`.

## Pipeline flow

```mermaid
sequenceDiagram
  participant C as PWA
  participant B as Backend
  participant I as ImageGen
  participant P as Paranine
  participant T as TTS
  participant R as Render
  C->>B: POST /api/kits/generate (multipart)
  B-->>C: 202 { jobId, streamUrl }
  C->>B: GET /api/kits/:id/stream (SSE)
  par Stage 1
    B->>I: studio photos job
    I-->>B: studio_1..3.png (or fallback copy)
    B-->>C: asset_ready (photos)
  and Stage 2
    B->>P: strict-JSON copy prompt
    P-->>B: copy JSON (or fallback template)
    B-->>C: asset_ready (copy)
  end
  B->>T: synthesize + ffprobe + optional BGM mix
  T-->>B: final_audio.mp3, duration D
  B-->>C: asset_ready (audio)
  B->>R: template copy + config.json + queued render
  B-->>C: asset_ready (preview_html)
  R-->>B: reel_final.mp4
  B-->>C: complete { mp4Url, durationSec, elapsedSec, estimatedCostUsd }
```

## Components and Interfaces

### Backend module layout

```
backend/
  src/
    server.js                 # express bootstrap, prod static serving, route mounting
    config/env.js             # dotenv load + typed env access + enum validation
    routes/health.js          # GET /api/health
    routes/kits.js            # generate / stream / get / rerender
    store/jobStore.js         # Map + EventEmitter
    services/orchestrator.js  # 4-stage pipeline
    services/imageGen.js      # Stage 1: Gemini Nano Banana studio shots
    services/paranine.js      # Stage 2: Paranine primary, Gemini text fallback
    services/googleTts.js     # Stage 3: Gemini TTS primary, Cloud TTS override
    services/hyperframes.js   # Stage 4: asset staging, render queue, audio mux
    lib/geminiClient.js     # @google/genai client factory from GEMINI_API_KEY + model env vars
    lib/safeJson.js           # fence-stripping parser (pure)
    lib/copySchema.js         # validator + truncator + fallback template (pure)
    lib/timeline.js           # scene timestamp math (pure)
    lib/ratioMap.js           # ratio -> {w,h,fps} (pure)
    lib/retry.js              # timeout + single retry policy (pure scheduler)
    lib/renderQueue.js        # concurrency-1 promise queue (pure-ish, injected spawn)
    lib/ffprobe.js            # duration probe wrapper
    lib/events.js             # job event name constants
  assets/audio/<vibe>.mp3     # optional BGM beds
  engine-template/            # index.html, styles.css, template.js
  storage/jobs/<jobId>/{raw,render}/
```

### Interfaces (signatures)

```js
// store/jobStore.js
createJob(input) -> job            // {id, config, status:'queued', stages, assets, copy, timestamps}
getJob(jobId) -> job | undefined
updateJob(jobId, patch) -> job      // merges and emits 'updated'
emitAsset(jobId, assetPayload)      // emits 'asset_ready'
emitStage(jobId, step, status, label, progress)
emitComplete(jobId, payload) | emitError(jobId, {recoverable, message})

// services/orchestrator.js
runPipeline(jobId, deps = { imageGen, paranine, tts, render, store })
// stage 1+2: await Promise.all([deps.imageGen(jobId), deps.paranine(jobId)])
// stage 3:   await deps.tts(jobId)  -> { durationSec: D }
// stage 4:   await deps.render(jobId)

// lib/geminiClient.js
getGemini() -> { ai, imageModel, ttsModel, textModel } | null   // null when GEMINI_API_KEY blank

// services/imageGen.js
generateStudioImages(jobId, deps = { gemini, fs, timeoutMs=20000, retryPolicy })
// per shot calls ai.models.generateContent({ model: imageModel, contents: [...promptParts, inlineData(referencePhoto)] })
// shot prompts: hero, close-up detail, lifestyle/vibe; preserves product shape/pattern/branding
// writes returned inlineData image buffers to studio_1..3.png; retry.js gives 20s timeout + 1 retry
// blank key or double failure -> copy/clean raw uploads into studio_1..3.png (single photo reused)

// services/paranine.js
generateSalesCopy(jobId, deps = { fetchFn, gemini })
// primary: POST {PARANINE_BASE_URL}/chat/completions with response_format json_object
// fallback 1: Gemini text model with responseMimeType application/json
// fallback 2: copySchema.fallback; always parse via safeJson + normalize via copySchema.validate

// services/googleTts.js
synthesizeVoiceover(jobId, deps = { gemini, fetchFn, runFfmpeg, probeDuration }) -> { durationSec }
// default: Gemini TTS model, responseModalities ["AUDIO"], prebuilt voice Aoede/Kore
// PCM audio/L16 -> voiceover.pcm -> ffmpeg -f s16le -ar 24000 -ac 1 -> voiceover.mp3
// WHERE GOOGLE_TTS_API_KEY set: Google Cloud TTS REST instead
// all-fail: ffmpeg 28s silent mp3 or vibe BGM bed; then optional -18dB BGM mix -> final_audio.mp3

// services/hyperframes.js
assembleAndRender(jobId, deps = { fs, spawnRender, runFfmpeg })
// copies engine-template; stages studio_1..3.png + logo + final_audio.mp3 into render/assets/
// writes config.json with ./assets/... paths via timeline.buildSceneTimeline(D); emits preview asset
// enqueues renderQueue.add(renderTask); renderTask resolves CLI flags (cached npx hyperframes --help),
// spawns render at ratioMap dimensions to ../reel_final.mp4, then ffmpeg-muxes final_audio.mp3
// onto reel_final.mp4 when the render output is video-only

// pure libraries
safeJson.parse(text) -> { ok: true, value } | { ok: false }
copySchema.validate(copy, config) -> { valid, copy }   // truncates to constraints
copySchema.fallback(config) -> copy                    // constraint-conforming template
timeline.buildSceneTimeline(D) -> { totalDuration, scenes: [{name, startPct, endPct, startSec, endSec}] }
timeline.totalDuration(D) -> Math.max(28, Math.ceil(D + 1.5))
ratioMap.resolve('9:16' | '1:1' | '16:9') -> { width, height, fps: 30 }  // throws otherwise
renderQueue = makeQueue(concurrency) // { add(task) -> promise, active }
```

### API surface

| Route | Method | Contract |
| --- | --- | --- |
| `/api/health` | GET | `{ ok: true, ffmpeg: boolean, activeRenders: number }`; ffmpeg probed once and cached |
| `/api/kits/generate` | POST (multipart) | validates photos (1–4, jpg/png/webp), optional logo (png/svg), enums for vibe/ratio/language, booleans; returns `202 { jobId, streamUrl }`; persists raws to `/storage/jobs/<jobId>/raw/`; triggers orchestrator without awaiting |
| `/api/kits/:jobId/stream` | GET (SSE) | `text/event-stream`; heartbeats every 15s; replays current stage snapshot on connect; emits `stage_update`, `asset_ready`, `complete`, `error`; closes on `complete`/`error` |
| `/api/kits/:jobId` | GET | full job JSON for refresh recovery and polling fallback |
| `/api/kits/:jobId/rerender` | POST | `{ aspectRatio }`; updates job config + `config.json`, re-runs only Stage 4 |

Wire event payloads:

```jsonc
stage_update   { "step": 2, "totalSteps": 4, "status": "running", "label": "Sovereign copywriting", "progress": 0.42 }
asset_ready    { "type": "photos", "files": ["/storage/jobs/<id>/studio_1.png", "..."], "shotCount": 3 }
asset_ready    { "type": "copy", "copy": { ...copySchema output... } }
asset_ready    { "type": "audio", "url": "/storage/jobs/<id>/final_audio.mp3", "durationSec": 29.1 }
asset_ready    { "type": "preview_html", "url": "/storage/jobs/<id>/render/index.html" }
complete       { "mp4Url": "/storage/jobs/<id>/reel_final.mp4", "durationSec": 30, "elapsedSec": 96, "estimatedCostUsd": 0.12 }
error          { "recoverable": true, "message": "Image API unavailable; using uploaded originals" }
```

### Frontend module layout

```
frontend/
  src/
    main.jsx / App.jsx                 # adaptive 2-col vs 1-col shell
    hooks/useKitStream.js              # EventSource + polling fallback state machine
    components/InputStudio.jsx          # form, vibe picker, ratio picker, mobile capture input
    components/ObsidianTheater.jsx      # idle / generating / delivered states
    components/BeforeAfterSlider.jsx    # idle interactive slider
    components/ProductionStepper.jsx    # 4-step stepper with progressive asset pop-in
    components/CopyCard.jsx             # copy button card
    components/DeliveryTabs.jsx         # Reel | Photos | Copy tabs
    lib/kitReducer.js                   # pure reducer: SSE/poll events -> UI state
    lib/format.js                       # PKR formatting (JetBrains Mono targets)
  vite.config.js                        # proxy /api,/storage; VitePWA plugin
```

`useKitStream(jobId)` derives state through `kitReducer`:

```js
kitReducer(state, event)
// event kinds: stage_update | asset_ready | complete | error | poll_snapshot
// invariants: assets collected monotonically; step never decreases; complete/error are terminal
```

## Master Template design

`backend/engine-template/` contains `index.html`, `styles.css`, and a loader script:

1. Fetches `config.json` (served beside it) and injects `--brand-primary`, `--brand-accent`, scene texts, price, COD flag.
2. Sets exactly one body class: `ratio-9-16`, `ratio-1-1`, or `ratio-16-9`; each class fixes the stage canvas dimensions.
3. Applies `data-scene="1..5"` sections whose visibility windows come from `config.timeline.scenes[].startSec/endSec`, driven by a `requestAnimationFrame` clock so HyperFrames captures deterministic frames at 30fps.
4. In `ratio-9-16` only, applies `.safe-zone-bottom` with `padding-bottom: 160px` on the Price & Trust and Brand Outro scene content columns so platform UI never covers the PKR price or CTA.
5. Scene choreography per Requirement 12.3: Hook uses a CSS transform zoom on `studio_1.png` plus a kinetic headline reveal; Feature Spotlight pans `studio_2.png` and animates three pill chips sequentially; Lifestyle/Vibe crossfades with a white flash plate to `studio_3.png`; Price & Trust renders a branded card with monospace `Rs. X,XXX` and an emerald COD badge gated on `freeCod`; Brand Outro paints the brand-primary backdrop with centered logo/brand/CTA.
6. Audio: the loader references `./assets/final_audio.mp3` for the HyperFrames render config so the MP4 carries the mixed track; if the render emits video only, Stage 4 muxes that file onto `reel_final.mp4` with ffmpeg.

Render invocation (Stage 4): resolve exact CLI flags from a cached `npx hyperframes --help` probe, then spawn the render in `/storage/jobs/<jobId>/render/` with width/height from `ratioMap.resolve` at 30fps, outputting `/storage/jobs/<jobId>/reel_final.mp4`, followed by the ffmpeg mux step when needed.

## Data Models

### Job JSON (Job Store value)

```jsonc
{
  "id": "<nanoid>",
  "createdAt": 1765000000000,
  "updatedAt": 1765000090000,
  "status": "queued | generating | complete | failed",
  "config": {
    "brandName": "Luxe Threads",
    "primaryColor": "#111113",
    "accentColor": "#10B981",
    "vibe": "luxury",
    "description": "...",
    "pricePkr": 2499,
    "freeCod": true,
    "aspectRatio": "9:16",
    "language": "ur",
    "logoPath": "/storage/jobs/<id>/raw/logo.png",   // null when absent
    "rawPhotos": ["/storage/jobs/<id>/raw/photo_1.jpg", "..."]
  },
  "stages": [ { "step": 1, "label": "AI studio photoshoot", "status": "pending", "progress": 0 }, "...4 entries" ],
  "assets": {
    "photos": ["/storage/jobs/<id>/studio_1.png", "studio_2", "studio_3"],
    "copy": { /* copySchema output */ },
    "audio": { "url": "/storage/jobs/<id>/final_audio.mp3", "durationSec": 28.4 },
    "previewHtml": "/storage/jobs/<id>/render/index.html",
    "mp4": "/storage/jobs/<id>/reel_final.mp4"
  },
  "metrics": { "elapsedSec": 0, "durationSec": 0, "estimatedCostUsd": 0 },
  "error": null
}
```

### Template config.json

```jsonc
{
  "brandName": "...", "primaryColor": "#...", "accentColor": "#...",
  "logoPath": "./assets/logo.png",              // "./assets/none" style null-safe marker when absent
  "studioImages": ["./assets/studio_1.png", "./assets/studio_2.png", "./assets/studio_3.png"],
  "audio": "./assets/final_audio.mp3",
  "scenes": { "hook_headline": "...", "feature_pills": ["...","...","..."],
              "benefit_headline": "...", "cta_line": "..." },
  "pricePkr": 2499, "freeCod": true, "aspectRatio": "9:16",
  "timeline": { "totalDuration": 30, "scenes": [ { "name": "hook", "startSec": 0, "endSec": 5.1 }, "..." ] }
}
```

All asset references are local `./assets/...` paths backed by files staged into `/storage/jobs/<jobId>/render/assets/`; the config never contains `../` traversal. Scene windows are the percentage bands 0–17, 17–40, 40–63, 63–83, 83–100 of `totalDuration` computed by `timeline.buildSceneTimeline`.

## Error handling

- **Validation errors** (`/api/kits/generate`): enumerated checks return 400 with `{ error }`; no job directory is created (Requirement 4.2).
- **External AI failures:** each service catches, logs, and routes to its fallback chain. The image service emits a `recoverable: true` SSE error before falling back to raw-upload copies (single-photo reuse included); the copy service degrades Paranine → Gemini text → static template; TTS degrades Gemini TTS → Cloud TTS override → 28s silent ffmpeg MP3 or vibe BGM bed so Stage 3 always yields a `final_audio.mp3`. Only failures with no remaining fallback (e.g. render spawn crash, ffmpeg missing at mux time) produce `recoverable: false` and `status: "failed"`.
- **SSE lifecycle:** heartbeat comments keep proxies open; client `abort` removes the listener; terminal events close the stream; the store caps listener counts per job.
- **Re-render:** unknown job returns 404; invalid ratio returns 400; render failure marks the job failed but preserves prior assets.
- **Frontend:** SSE drop triggers exponential-backoff polling of `GET /api/kits/:jobId` (Requirement 17.2); terminal `error` state surfaces the recoverable flag with a retry affordance when recoverable.

## Testing strategy

Hackathon scope decision: the automated unit, fast-check property, and integration suites below are deferred to post-hackathon hardening; current verification is the live end-to-end graceful-degradation smoke (task 6.5) exercised against blank-key and keyed runs. The property definitions are retained as the contract those deferred suites must implement.

Property-based testing fits this codebase at its pure cores; UI rendering, static serving, and subprocess integration are covered by example/integration tests instead, matching the prework classification.

- **Unit (vitest, backend):** env/enum validation, multer acceptance rules, SSE payload shapes, voice selection per language (examples + edge cases for unknown values).
- **Property-based (fast-check, ≥100 iterations per property):** the correctness properties below.
- **Integration (vitest + supertest):** health endpoint; generate happy path with stubbed orchestrator and tmp storage; validation rejections leave no job dir; SSE event ordering (photos/copy before audio, preview before complete); `GET /api/kits/:jobId` full-state read; rerender invokes only the render service and updates ratio; production-mode static mounting of `dist` and `/storage`.
- **Template example tests:** loader applies CSS variables and exactly one ratio class; safe-zone padding present only for `ratio-9-16`; scene sections exist with expected data attributes.
- **Frontend example tests (vitest + testing-library):** reducer terminal-state handling, stepper progressive pop-in on synthetic event sequences, copy-button clipboard invocation, share-button gating on `navigator.share`.
- **Manual smoke (documented in tasks):** run the full pipeline with blank keys to confirm fallback completion end to end; install the PWA on mobile through the cloudflared tunnel; confirm the service worker leaves `/api` and `/storage` network-only.

## Correctness Properties

Library: `fast-check` (JavaScript), minimum 100 iterations per property; each property maps one-to-one to a property test file case.

### Property 1: Safe JSON parser round-trip and total safety

For any JSON-serializable value `v`, any wrapper text containing fenced or unfenced `JSON.stringify(v)` parses back to `v`; for any arbitrary string input, the parser returns a result and never throws.
   **Validates: Requirements 9.2**
### Property 2: Copy constraint conformance under truncation

For any generated headlines, pills, scripts, and captions of arbitrary length, the validated/truncated copy satisfies every constraint of Requirement 9.1 (script ≤70 words, hook ≤5 words, exactly 3 pills each ≤3 words, benefit ≤6 words, CTA ≤5 words, Daraz title ≤120 chars), and truncation preserves the original text's prefix.
   **Validates: Requirements 9.1**
### Property 3: Fallback template reference-model equivalence

For arbitrary brand names, prices, vibes, languages, and COD flags, `copySchema.fallback(config)` output passes the same validator used for Paranine output (same constraints, WhatsApp text contains the PKR price and a COD line when `freeCod` is true).
   **Validates: Requirements 9.3**
### Property 4: Scene timeline scaling invariant

For any duration `D` (including fractional, zero, and very large values), `totalDuration = Math.max(28, Math.ceil(D + 1.5))`, scene windows are strictly increasing, start at 0, end at `totalDuration`, each scene's window matches its percentage band of `totalDuration`, and consecutive scenes share boundaries without gaps or overlaps.
   **Validates: Requirements 11.1**
### Property 5: Ratio mapping totality and aspect preservation

For each ratio in `{9:16, 1:1, 16:9}`, the resolved dimensions are exactly the specified pairs and satisfy `width/height === ratio` numerically; for any string outside that set, resolution throws.
   **Validates: Requirements 11.4**
### Property 6: Image retry policy bound

For any sequence of per-attempt outcomes (ok, timeout, error) generated by fast-check, the image service performs at most 2 attempts, uses a success on attempt 1 or 2, and applies the fallback exactly when both attempts fail or the key is blank.
   **Validates: Requirements 8.2**
### Property 7: Fallback completion under generated unavailability

Whenever the image API dependency is generated to be unavailable (blank key or persistent failure), after Stage 1 settles the three `studio_*.png` files exist in the job directory and a `photos` asset event is emitted; the job status is never `failed` from Stage 1 alone.
   **Validates: Requirements 8.3**
### Property 8: Orchestrator stage-ordering confluence

For any interleaving of Stage 1 and Stage 2 completion generated by fast-check, Stage 3 runs exactly once and only after both stages settle; the job state never shows Stage 3 running while Stage 1 or 2 is pending.
   **Validates: Requirements 7.1, 7.2**
### Property 9: Render queue non-overlap and completion

For any generated queue of N render tasks with fake timed spawns and concurrency 1, at most one task is active at any moment, all N tasks complete, and completion order respects FIFO insertion order.
   **Validates: Requirements 11.3**
### Property 10: SSE well-formedness and job termination

For any generated sequence of store mutations across a job's lifecycle, every emitted `stage_update` has `totalSteps === 4`, `step` in 1..4, `progress` within [0,1] and non-decreasing per step, and the job ends in exactly one terminal event (`complete` or non-recoverable `error`); recoverable errors never terminate the stream.
    **Validates: Requirements 6.1, 6.4**
### Property 11: Job store read idempotence

For any job and any number of repeated reads generated between mutations, every `GET /api/kits/:jobId` returns deep-equal JSON until a mutation occurs, and each mutation changes `updatedAt`.
    **Validates: Requirements 5.1, 5.2**
### Property 12: UI state monotonicity

For any generated sequence of valid SSE and poll events fed to `kitReducer`, an asset surfaced once is never removed or downgraded, the stepper index never decreases, and terminal states are absorbing (later events cannot resurrect generation state).
    **Validates: Requirements 17.1**
