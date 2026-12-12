# Requirements Document

## Introduction

DukaanStudio is a full-stack, single-click sales-kit generator for Pakistani online sellers. A merchant uploads 2–4 product photos plus brand details from a phone or laptop; the system produces an AI studio photoshoot, Sovereign-AI sales copy in English or Urdu, a mixed voiceover/BGM audio track, and a rendered 30-second commercial reel via a parameterized HyperFrames template. The whole experience ships as an installable, adaptive PWA that runs locally on a laptop behind a single HTTPS tunnel, with the Express backend serving the built frontend and generated media from one origin in production. The pipeline must degrade gracefully: blank or failing AI keys never crash a job, because every AI stage has a deterministic fallback.

## Glossary

- **DukaanStudio**: The overall product described by this document (backend + frontend monorepo).
- **Backend Service**: The Node.js 22+ ESM Express application running on port 4000 inside `backend/`.
- **PWA**: The React 18 + Vite frontend inside `frontend/`, built to `frontend/dist`, installable via a web manifest and service worker.
- **Job**: One end-to-end kit generation run, identified by a `jobId`, holding config, stage status, asset URLs, copy JSON, and timestamps in the Job Store.
- **Job Store**: The in-memory `Map` + `EventEmitter` in `src/store/jobStore.js` that persists full job state for refresh recovery.
- **Pipeline Orchestrator**: `src/services/orchestrator.js`, the 4-stage async coordinator that runs Stage 1 and Stage 2 in parallel.
- **Gemini Client**: The `@google/genai` SDK client initialized from `GEMINI_API_KEY`, used for Nano Banana image generation (`GEMINI_IMAGE_MODEL`), Gemini text fallback (`GEMINI_TEXT_MODEL`), and Gemini TTS (`GEMINI_TTS_MODEL`).
- **Nano Banana**: The Gemini image generation model configured via `GEMINI_IMAGE_MODEL` (default `gemini-3.1-flash-image`, swappable to `gemini-2.5-flash-image` or `gemini-nano-banana-3`) used to produce studio shots.
- **Studio Image Service**: `src/services/imageGen.js`, the stage that turns raw uploads into `studio_1..3.png` via the Gemini Client.
- **Sovereign Copy Service**: `src/services/paranine.js`, the Paranine-first copy generator with a strict JSON schema, a safe parser, a Gemini text fallback, and a static fallback template.
- **Voiceover Service**: `src/services/googleTts.js`, the Gemini-TTS-first synthesizer (with optional Google Cloud TTS override), PCM-to-MP3 converter, duration prober, and BGM mixer.
- **Render Service**: `src/services/hyperframes.js`, the template copier, config writer, timestamp calculator, and queued MP4 renderer.
- **Master Template**: The parameterized 5-scene HTML/CSS/JS composition in `backend/engine-template/` rendered by HyperFrames.
- **SSE Stream**: The Server-Sent Events channel `GET /api/kits/:jobId/stream` emitting `stage_update`, `asset_ready`, `complete`, and `error` events.
- **Sales Kit**: The delivered bundle: 3 studio photos, sales copy JSON, audio, and `reel_final.mp4`.
- **Delivery Kit Tabs**: The post-generation PWA tabs: 30s Reel, Studio Photos, and Sales Copy.
- **Obsidian Theater**: The dark `#0B0B0D` right-hand live panel that shows the idle preview, generating stepper, and final reel.
- **Vibe**: The brand mood selector, one of `luxury`, `minimal`, `festive`, `streetwear`, which drives image prompts and BGM selection.
- **Studio Emerald**: The `#10B981` accent color reserved for live SSE pulses and "Sovereign AI / COD Ready" badges.

## Requirements

### Requirement 1: Single-Origin Production Serving

**User Story:** As a developer, I want a single-origin production deployment so the PWA and all media work behind one cloudflared tunnel with zero CORS configuration.

#### Acceptance Criteria

**1.1** WHILE `NODE_ENV=production`, THE Backend Service SHALL serve the built PWA from `frontend/dist` and generated media from `/storage/jobs/*` on port 4000 from the same origin.

**1.2** WHILE `NODE_ENV` is not `production`, THE Backend Service SHALL accept proxied `/api` and `/storage` requests from the Vite dev server without serving the built PWA.

### Requirement 2: Vite Development Proxy

**User Story:** As a frontend developer, I want Vite to proxy backend routes so local development mirrors production paths.

#### Acceptance Criteria

**2.1** WHILE the Vite dev server is running, THE PWA SHALL proxy `/api` and `/storage` requests to `http://localhost:4000`.

### Requirement 3: Health Endpoint

**User Story:** As an operator, I want a health endpoint so I can verify the service and ffmpeg availability before accepting jobs.

#### Acceptance Criteria

**3.1** WHEN a request is made to `GET /api/health`, THE Backend Service SHALL respond with `{ ok: true, ffmpeg: <boolean>, activeRenders: <number> }`.

### Requirement 4: Kit Generation Intake

**User Story:** As a merchant, I want to submit photos and brand details in one action so I can get a full sales kit without filling multiple forms.

#### Acceptance Criteria

**4.1** WHEN a `multipart/form-data` request is posted to `POST /api/kits/generate` containing 1 to 4 photos of type jpg, png, or webp, an optional png/svg logo, and the fields `brandName`, `primaryColor`, `accentColor`, `vibe` (one of `luxury`, `minimal`, `festive`, `streetwear`), `description`, `pricePkr`, `freeCod` (boolean), `aspectRatio` (one of `9:16`, `1:1`, `16:9`), and `language` (one of `en`, `ur`), THE Backend Service SHALL create a job directory `/storage/jobs/<jobId>/raw/`, persist the uploads, and return `202 Accepted` with `{ jobId, streamUrl: "/api/kits/<jobId>/stream" }` before generation completes.

**4.2** IF the request contains zero photos, more than 4 photos, a photo of a disallowed type, or an invalid enum value for `vibe`, `aspectRatio`, or `language`, THEN THE Backend Service SHALL reject the request with a 4xx status and a validation error message and SHALL NOT create a job.

**4.3** WHEN the `202 Accepted` response is returned, THE Backend Service SHALL have already triggered the Pipeline Orchestrator asynchronously for that job.

**4.4** WHEN exactly one photo is uploaded, THE Backend Service SHALL reuse that photo cleanly as the sole reference input when generating `studio_1.png`, `studio_2.png`, and `studio_3.png`.

### Requirement 5: Job State Recovery

**User Story:** As a mobile merchant, I want the page refresh to never lose my job, because mobile browsers reload tabs unpredictably.

#### Acceptance Criteria

**5.1** WHEN a request is made to `GET /api/kits/:jobId`, THE Backend Service SHALL return the full current job JSON including stage statuses, asset URLs, copy JSON, and timestamps.

**5.2** WHILE a job exists in the Job Store, THE Backend Service SHALL retain that job's full state in memory so any later `GET /api/kits/:jobId` reconstructs the same state.

### Requirement 6: SSE Progress Stream

**User Story:** As a merchant watching the Obsidian Theater, I want live stage-by-stage progress so the 1–2 minute wait feels transparent.

#### Acceptance Criteria

**6.1** WHEN a client connects to `GET /api/kits/:jobId/stream`, THE Backend Service SHALL emit Server-Sent Events of type `stage_update` carrying `{ step: 1..4, totalSteps: 4, status, label, progress }`.

**6.2** WHEN a stage produces a usable artifact, THE Backend Service SHALL emit an `asset_ready` event carrying `{ type: "photos" | "copy" | "audio" | "preview_html", ... }` with the artifact's details.

**6.3** WHEN the final MP4 render finishes, THE Backend Service SHALL emit a `complete` event carrying `{ mp4Url, durationSec, elapsedSec, estimatedCostUsd }`.

**6.4** IF a stage fails in a way the fallback chain cannot absorb, THEN THE Backend Service SHALL emit an `error` event carrying `{ recoverable: <boolean>, message }` and mark the job failed without crashing the process.

### Requirement 7: Parallel Stage Execution

**User Story:** As a merchant, I want studio photos and AI copy produced concurrently so total wait time stays minimal.

#### Acceptance Criteria

**7.1** WHILE the Pipeline Orchestrator runs a job, THE Backend Service SHALL execute the Studio Image Service (Stage 1) and the Sovereign Copy Service (Stage 2) concurrently via `Promise.all` before starting Stage 3.

**7.2** WHEN Stages 1 and 2 both settle, THE Backend Service SHALL start Stage 3 exactly once, regardless of which stage finished first.

### Requirement 8: Studio Image Generation With Fallback

**User Story:** As a merchant without an image API key, I still want a renderable kit so I can test the full pipeline end to end.

#### Acceptance Criteria

**8.1** WHEN Stage 1 runs with `GEMINI_API_KEY` configured, THE Studio Image Service SHALL call the Gemini Client's `ai.models.generateContent` with `GEMINI_IMAGE_MODEL`, passing the uploaded reference photo(s) as `inlineData` (base64 plus mimeType) alongside a vibe-matched studio photography prompt built from the selected vibe and brand color palette, to produce a hero shot `studio_1.png`, a close-up detail shot `studio_2.png`, and a lifestyle/vibe shot `studio_3.png` while strictly preserving the real product's shape, pattern, and branding, extracting the returned `inlineData` image buffer to write each file.

**8.2** IF an image generation call exceeds 20 seconds or fails once, THEN THE Studio Image Service SHALL retry the call exactly once.

**8.3** IF `GEMINI_API_KEY` is blank or the retried call fails, THEN THE Studio Image Service SHALL copy or clean the original uploaded photos into `studio_1.png` through `studio_3.png` (reusing the single photo when only one was uploaded) so the job continues and still emits `asset_ready (photos)`.

### Requirement 9: Sovereign Sales Copy Generation

**User Story:** As a merchant, I want Daraz, Instagram, and WhatsApp copy that fits each platform's limits so I can paste it directly.

#### Acceptance Criteria

**9.1** WHEN Stage 2 runs with a configured Paranine key, THE Sovereign Copy Service SHALL call the OpenAI-compatible `POST /chat/completions` endpoint at `PARANINE_BASE_URL` using `PARANINE_API_KEY` and enforce JSON output containing `voiceover_script` (at most 70 words), `scenes` with `hook_headline` (at most 5 words), `feature_pills` (exactly 3 items, each at most 3 words), `benefit_headline` (at most 6 words), and `cta_line` (at most 5 words), and `sales_copy` with `daraz_title` (at most 120 characters), `instagram_caption`, and `whatsapp_broadcast` in Roman Urdu plus English containing the PKR price and a COD line.

**9.2** IF the Paranine response contains markdown fences or surrounding prose, THEN THE Sovereign Copy Service SHALL extract and parse the embedded JSON with a safe parser that never throws on malformed model output.

**9.3** IF both the Paranine key and the Gemini text fallback are unavailable or unusable, THEN THE Sovereign Copy Service SHALL substitute a deterministic fallback template that satisfies the same field, count, and length constraints and emit `asset_ready (copy)`.

**9.4** IF the Paranine key is blank or its response is unusable, THEN THE Sovereign Copy Service SHALL first retry copy generation with the Gemini Client using `GEMINI_TEXT_MODEL` and `responseMimeType: "application/json"` before falling back to the static template.

### Requirement 10: Voiceover Synthesis And Audio Mixing

**User Story:** As a merchant, I want a natural-sounding 30-second voiceover in English or Urdu mixed over vibe-matched music.

#### Acceptance Criteria

**10.1** WHEN Stage 3 runs, THE Voiceover Service SHALL synthesize the script with the Gemini Client using `GEMINI_TTS_MODEL` with `responseModalities: ["AUDIO"]` and a natural prebuilt voice (`Aoede` or `Kore`) as the default voiceover synthesizer for both English and Urdu scripts.

**10.2** WHEN Gemini TTS returns raw 24kHz 16-bit mono PCM (`audio/L16`), THE Voiceover Service SHALL convert it to `voiceover.mp3` via `ffmpeg -f s16le -ar 24000 -ac 1`.

**10.3** WHERE `GOOGLE_TTS_API_KEY` is explicitly set, THE Voiceover Service SHALL use the Google Cloud Text-to-Speech REST API (`https://texttospeech.googleapis.com/v1/text:synthesize?key=${GOOGLE_TTS_API_KEY}`, with `en-US-Chirp3-HD-Aoede`/`en-US-Studio-O` for `en` and `ur-PK-Wavenet-A`/`ur-IN-Wavenet-A` for `ur`) instead of Gemini TTS.

**10.4** WHEN the voiceover audio is written, THE Voiceover Service SHALL measure its exact duration `D` with `ffprobe`.

**10.5** IF TTS fails or all TTS keys are blank, THEN THE Voiceover Service SHALL produce a 28-second silent MP3 via `ffmpeg` or use `backend/assets/audio/<vibe>.mp3` so Stage 3 never crashes.

**10.6** WHEN the voiceover is available and a file `backend/assets/audio/<vibe>.mp3` exists, THEN THE Voiceover Service SHALL mix it underneath the voiceover at `-18dB` with ffmpeg into `final_audio.mp3`; ELSE THE Voiceover Service SHALL copy `voiceover.mp3` (or the silent/BGM fallback) to `final_audio.mp3`.

**10.7** WHEN Stage 3 finishes, THE Backend Service SHALL emit `asset_ready (audio)` pointing at the final audio file.

### Requirement 11: HyperFrames Assembly And Render

**User Story:** As a merchant, I want a finished MP4 reel in my chosen aspect ratio without waiting behind other jobs.

#### Acceptance Criteria

**11.1** WHEN Stage 4 begins, THE Render Service SHALL copy `backend/engine-template/` into `/storage/jobs/<jobId>/render/`, stage `studio_1..3.png`, the logo (when present), and `final_audio.mp3` into `/storage/jobs/<jobId>/render/assets/`, and write a `config.json` whose asset references use local `./assets/...` paths only (no `../` traversal), containing brand name, hex colors, logo path, studio paths, audio path, scene texts, PKR price, `freeCod`, `aspectRatio`, and 5-scene timestamps computed from `totalDuration = Math.max(28, Math.ceil(D + 1.5))`.

**11.2** WHEN the config is written, THE Backend Service SHALL immediately emit `asset_ready (preview_html)` pointing to `/storage/jobs/<jobId>/render/index.html`.

**11.3** WHILE a render is in flight, THE Render Service SHALL queue HyperFrames renders with concurrency limited to `RENDER_CONCURRENCY` (default 1).

**11.4** WHEN a render runs, THE Render Service SHALL spawn `npx hyperframes render` (confirming exact CLI flags via `npx hyperframes --help` first) at 30fps and 720p-class output (`720x1280` for `9:16`, `720x720` for `1:1`, `1280x720` for `16:9`) into `/storage/jobs/<jobId>/reel_final.mp4`.

**11.5** IF the HyperFrames output is a video-only MP4, THEN THE Render Service SHALL mux `final_audio.mp3` onto `reel_final.mp4` with ffmpeg before emitting `complete`.

**11.6** WHEN the MP4 exists with its audio track, THE Backend Service SHALL emit the `complete` event for the job.

### Requirement 12: Master Template Scene Composition

**User Story:** As a merchant, I want the reel's scenes to land correctly on every platform, including price tags that TikTok and Instagram UI never cover.

#### Acceptance Criteria

**12.1** WHEN the Master Template loads `config.json`, THE Master Template SHALL apply `--brand-primary` and `--brand-accent` CSS variables and toggle exactly one of `.ratio-9-16`, `.ratio-1-1`, or `.ratio-16-9` per render.

**12.2** WHILE rendering in `9:16`, THE Master Template SHALL keep the bottom `160px` free of price and CTA content.

**12.3** WHEN the reel timeline plays, THE Master Template SHALL show five timed scenes in order: Hook (0%–17%) with a smooth zoom on `studio_1.png`, brand logo badge, and kinetic `hook_headline`; Feature Spotlight (17%–40%) with a smooth pan on `studio_2.png` and 3 animated feature pills; Lifestyle/Vibe (40%–63%) with a flash/crossfade to `studio_3.png` and `benefit_headline`; Price & Trust (63%–83%) with a branded card, the product shot, a bold monospace PKR price (`Rs. X,XXX`), and an emerald "Cash on Delivery Available" badge when `freeCod` is true; and Brand Outro (83%–100%) with a brand-primary backdrop, centered logo, brand name, and `cta_line`.

### Requirement 13: Ratio Switch Re-Render

**User Story:** As a merchant who picked the wrong ratio, I want a fast re-render without paying for AI generation twice.

#### Acceptance Criteria

**13.1** WHEN a request is posted to `POST /api/kits/:jobId/rerender` with `{ aspectRatio }`, THE Backend Service SHALL skip image, copy, and audio generation, update the job's `config.json` with the new ratio, re-run only the HyperFrames render, and stream the new result over the existing SSE channel semantics.

### Requirement 14: PWA Installability And Cache Safety

**User Story:** As a merchant on a phone, I want to install DukaanStudio like an app and never have stale media served from a cache.

#### Acceptance Criteria

**14.1** WHEN the PWA is built, THE PWA SHALL emit `manifest.webmanifest` with `display: "standalone"`, `theme_color: "#111113"`, and `background_color: "#FAFAFA"`.

**14.2** WHILE the service worker handles navigation and asset requests, THE PWA SHALL apply `navigateFallbackDenylist: [/^\/api/, /^\/storage/]` and register `NetworkOnly` handling for `/api/*` and `/storage/*` so SSE streams and media are never served from cache.

### Requirement 15: Adaptive Atelier Minimalism Layout

**User Story:** As a merchant, I want a desktop studio and a mobile flow that both feel native, so I can shoot products from my phone and manage kits from my laptop.

#### Acceptance Criteria

**15.1** WHILE the viewport is at least 1024px wide, THE PWA SHALL show a two-column split with a scrollable Input Studio occupying about 45% on the left and a sticky Obsidian Theater occupying about 55% on the right.

**15.2** WHILE the viewport is narrower than 1024px, THE PWA SHALL show a single-column flow with a native camera capture input (`accept="image/*" capture="environment" multiple`), a safe-area sticky bottom CTA, and a full-screen Obsidian Theater while generating.

**15.3** THE PWA SHALL render the Atelier Minimalism theme: `#FAFAFA` canvas, white `rounded-xl` cards with `1px solid #EAEAEA` borders, an Obsidian `#0B0B0D` theater panel, Jet Black `#111113` primary CTAs, and Studio Emerald `#10B981` reserved for live SSE pulses and "Sovereign AI / COD Ready" badges, using Plus Jakarta Sans for headings, Inter for body, and JetBrains Mono for PKR prices and timers.

### Requirement 16: Idle Before-After Preview

**User Story:** As a first-time merchant, I want to see what I'll get before uploading, so I trust the product.

#### Acceptance Criteria

**16.1** WHILE no job is generating, THE Obsidian Theater SHALL show an interactive Before/After image slider and a sample preview.

### Requirement 17: Progressive Live Generation Experience

**User Story:** As a merchant watching generation, I want assets to appear as soon as each is ready, not only at the end.

#### Acceptance Criteria

**17.1** WHEN an `asset_ready` event arrives during generation, THE PWA SHALL progressively surface studio thumbnails, Paranine copy, and a live HTML preview iframe in a 4-step production stepper before the MP4 completes.

**17.2** IF the SSE connection drops due to mobile backgrounding, THEN the PWA SHALL fall back to polling `GET /api/kits/:jobId` until the job completes.

### Requirement 18: Delivery Kit Publishing

**User Story:** As a merchant, I want to publish my kit immediately from the Delivery Kit Tabs.

#### Acceptance Criteria

**18.1** WHEN the job completes, THE PWA SHALL offer a 30s Reel tab with a responsive video player, a `Download MP4` action, and a `Switch Ratio & Re-Render` action offering `9:16`, `1:1`, and `16:9`.

**18.2** WHEN the job completes, THE PWA SHALL offer a Studio Photos tab with a 3-photo gallery, a Before/After toggle, and per-photo download buttons.

**18.3** WHEN the job completes, THE PWA SHALL offer a Sales Copy tab with copy-paste cards for the Daraz SEO Title, Instagram Caption, and WhatsApp COD Broadcast, each with a one-click copy button.

**18.4** IF the device supports `navigator.share` and the viewport is mobile, THEN THE PWA SHALL show a Share to WhatsApp button that shares the reel via `navigator.share`.
