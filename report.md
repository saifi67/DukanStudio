# DukaanStudio: Complete Project Report

## Table of contents
1. [Overview](#1-overview)
2. [Who it is for and the problem it solves](#2-who-it-is-for-and-the-problem-it-solves)
3. [Repository structure](#3-repository-structure)
4. [End-to-end user journey](#4-end-to-end-user-journey)
5. [Landing page](#5-landing-page)
6. [Frontend in detail](#6-frontend-in-detail)
7. [Backend in detail](#7-backend-in-detail)
8. [The 4-stage AI pipeline](#8-the-4-stage-ai-pipeline)
9. [Video engine (HyperFrames + GSAP)](#9-video-engine-hyperframes--gsap)
10. [Real-time progress (SSE + polling)](#10-real-time-progress-sse--polling)
11. [API reference](#11-api-reference)
12. [Data model](#12-data-model)
13. [AI models used](#13-ai-models-used)
14. [Fallbacks and reliability](#14-fallbacks-and-reliability)
15. [Tech stack and why each piece was chosen](#15-tech-stack-and-why-each-piece-was-chosen)
16. [Design system](#16-design-system)
17. [Configuration (environment variables)](#17-configuration-environment-variables)
18. [Running the project](#18-running-the-project)
19. [Security notes](#19-security-notes)
20. [Limitations and recommended next steps](#20-limitations-and-recommended-next-steps)

---

## 1. Overview
DukaanStudio is a web app (installable as a PWA) that turns a few phone photos of a product into a complete **Selling Kit** for online sellers:

| Deliverable | Description |
|---|---|
| **3 studio photos** | AI-generated hero, close-up detail and lifestyle shots built from the seller's real photos |
| **Sales copy** | Daraz SEO title, Instagram caption, WhatsApp COD broadcast and a voiceover script |
| **Voiceover** | English or Urdu speech, mixed with a quiet background track when one is available |
| **Promo reel** | A ~28 to 30 second MP4 with 5 animated scenes, in 9:16, 1:1 or 16:9 |

The seller never writes a prompt. They fill in a short form and the system handles every creative step.

## 2. Who it is for and the problem it solves
**Audience:** Pakistani sellers on Instagram, WhatsApp, Daraz and Shopify, often working from home with only a phone.

**Problems:**
- Phone photos look messy, so products look less trustworthy.
- Sellers cannot afford a photographer, copywriter, voice artist and video editor.
- Local selling relies on Roman Urdu text and Cash on Delivery (COD), which generic tools don't handle.

**Approach:** upload photos, choose a brand vibe, enter the PKR price, and get everything needed to list and promote the product. Pricing is credit packs, not subscriptions.

## 3. Repository structure
```
.
├── backend/
│   ├── .env.example               Template of environment variables
│   ├── package.json               Backend dependencies (Node >= 22, ES modules)
│   ├── engine-template/           HTML/CSS/GSAP template that becomes the video
│   │   ├── index.html             Stage element with 5 scene sections
│   │   ├── styles.css             Ratio classes, scene styling
│   │   ├── template.js            Reads config.json, builds scenes and the GSAP timeline
│   │   └── vendor/                Bundled libraries (GSAP)
│   └── src/
│       ├── server.js              Express bootstrap
│       ├── config/env.js          Typed env getters and enum tables
│       ├── routes/
│       │   ├── kits.js            Generate, status, SSE stream, re-render
│       │   └── health.js          Health check with ffmpeg probe
│       ├── services/
│       │   ├── orchestrator.js    Runs the 4 stages
│       │   ├── imageGen.js        Stage 1: studio photos (Gemini image)
│       │   ├── paranine.js        Stage 2: sales copy (Paranine, then Gemini)
│       │   ├── googleTts.js       Stage 3: voiceover and audio mix
│       │   └── hyperframes.js     Stage 4: assemble and render the MP4
│       ├── lib/
│       │   ├── copySchema.js      Copy limits, validation and fallback template
│       │   ├── timeline.js        Scene timing math
│       │   ├── ratioMap.js        Aspect ratio to resolution
│       │   ├── renderQueue.js     Bounded-concurrency FIFO queue
│       │   ├── geminiClient.js    Shared Google GenAI client factory
│       │   ├── events.js          Event names, stage labels
│       │   ├── retry.js, safeJson.js, ffprobe.js, paths.js
│       └── store/jobStore.js      In-memory job database + event emitter
├── frontend/
│   ├── index.html, vite.config.js, tailwind.config.js, postcss.config.js
│   ├── public/                    PWA icons and sample SVGs
│   └── src/
│       ├── main.jsx               Entry point (loads fonts, mounts Root)
│       ├── Root.jsx               Switches between Landing and App
│       ├── App.jsx                Studio layout and job lifecycle
│       ├── index.css              Theme classes
│       ├── components/
│       │   ├── Landing.jsx        Marketing landing page
│       │   ├── InputStudio.jsx    Intake form
│       │   ├── ObsidianTheater.jsx  Progress and results panel
│       │   ├── ProductionStepper.jsx  4-step progress UI
│       │   ├── DeliveryTabs.jsx   Reel / Photos / Copy tabs
│       │   ├── CopyCard.jsx       Copyable text card
│       │   └── BeforeAfterSlider.jsx  Draggable comparison slider
│       ├── hooks/useKitStream.js  SSE with polling fallback
│       └── lib/kitReducer.js      Event-to-state reducer
└── report.md                      This file
```

## 4. End-to-end user journey
1. The visitor opens `/` and sees the **landing page**.
2. They click **Create Your First Kit Free** or **Try Free**. The URL changes to `/app` and the Studio opens.
3. In **Input Studio** they upload 1 to 4 photos, optionally a logo, enter brand name, colours, vibe, description, PKR price, COD toggle, ratio and language.
4. On submit the browser sends a multipart `POST /api/kits/generate`. The server replies `202` with a `jobId` straight away.
5. The **Obsidian Theater** panel shows a 4-step stepper, updated live.
6. When finished, the **Delivery Tabs** show the reel, studio photos (with Before/After) and sales copy.
7. The seller downloads the MP4, shares to WhatsApp (on mobile), copies the text, or re-renders the reel in another ratio.
8. If they refresh the page, the job id in the URL or localStorage reconnects them to the same job.

## 5. Landing page
The landing page (`frontend/src/components/Landing.jsx`) recreates https://dukaanstudio.starty.app/ . It is shown at `/`. The Studio app is at `/app`.

| Section | Content |
|---|---|
| **Navigation bar** | Logo, "How It Works", "Pricing", "Sign in", "Try Free". Sticky with a blurred background. Nav links collapse on small screens. |
| **Hero** | Headline "Turn messy phone photos into studio shoots & promo reels in one click." Subtext for Pakistani Instagram, WhatsApp and Daraz sellers. Button "Create Your First Kit Free" and the note "2 free credits. No card needed." |
| **Inside a Selling Kit** | Dark panel with a draggable Before/After image slider, a "Promo reel" thumbnail, and a WhatsApp copy card ("Royal Oud Attar — rozana ya gifting ke liye. Rs. 3,499") with a green "Cash on Delivery" badge. |
| **From phone to storefront** | Three cards: Snap & upload, Pick your brand vibe, Download & sell (numbered 01 to 03). |
| **Built for Pakistani sellers** | Four cards: Daraz, Reels & WhatsApp ready; Roman Urdu + COD sales copy; Top up when new stock arrives; Zero prompts needed. |
| **Credit packs** | Starter Pack ($5, about PKR 1,400, 10 kits) and Dukaan Pro ($15, about PKR 4,200, 40 kits, "Most Popular"). Both: credits never expire, "Sign in to buy", "Terms and refunds apply." |
| **FAQ** | Accordion with four questions (good photo, credit expiry, product types, refunds). |
| **Footer** | Logo plus Privacy Policy, Terms of Service, Refunds, Cookies. |

**Notes on fidelity**
- Headlines, button labels, prices and card text come from the live page text.
- The live page's FAQ answers were not available in the fetched text, so the four answers are written to match the questions. Replace them with your real policy text.
- The Before/After demo uses the sample SVGs in `frontend/public/samples/`. Swap in real photos for a closer match to the original.
- Buying credits, sign-in, free credits and refunds are **not implemented in the backend**. The "Sign in", "Try Free" and "Sign in to buy" buttons currently open the Studio. See [section 20](#20-limitations-and-recommended-next-steps).

**How routing works (`Root.jsx`)**
- Opens the Studio if the path starts with `/app`, or a job id exists in `?job=` or localStorage (so refresh recovery still works).
- Otherwise shows the landing page.
- The start button uses `history.pushState`, so no router library is needed. In production Express serves `index.html` for all non-API paths, so `/app` works on reload.

## 6. Frontend in detail

### 6.1 `Root.jsx` and `App.jsx`
`App.jsx` is the Studio shell:
- **Desktop (>= 1024px):** 45% scrollable Input Studio column and a 55% sticky Obsidian Theater.
- **Mobile:** one column with a sticky bottom "Generate Sales Kit" button. During generation the theater goes full-screen; it can be minimised and reopened with a floating pill ("View progress", "View results").
- Keeps the job id in the URL (`?job=`) and localStorage.
- Revokes browser object URLs of "before" photos when replaced or on unmount.
- `handleRerender` calls `POST /api/kits/:id/rerender` and restarts the stream.

### 6.2 `InputStudio.jsx` (form)
- Photo picker with drag and drop and, on phones, a camera capture button. 1 to 4 JPG/PNG/WEBP photos.
- Optional logo (PNG or SVG).
- Brand name, primary and accent colour (colour picker plus hex input).
- Vibe (Luxury, Minimal, Festive, Streetwear), description, price (digits only, shown formatted as `Rs. 2,499`), free COD toggle.
- Aspect ratio (9:16, 1:1, 16:9) and language (English, Urdu).
- Validates in the browser with the same rules as the server, then posts `FormData`.
- Fully accessible: labels, `aria-invalid`, radio groups, a `role="switch"` toggle.

### 6.3 `useKitStream.js` and `kitReducer.js`
- `useKitStream(jobId)` fetches a snapshot, opens an `EventSource`, and falls back to polling when the stream breaks. See [section 10](#10-real-time-progress-sse--polling).
- `kitReducer` is a pure reducer with these guarantees:
  - progress per stage and the current step never go backwards
  - assets are never replaced by empty data
  - `complete` and `failed` are final until `reset` or `start`
  - recoverable errors show a notice but don't fail the job

### 6.4 Results components
- **ObsidianTheater:** dark panel that shows the stepper while generating and the tabs when done.
- **ProductionStepper:** four steps with icons, percentage bars and a connection indicator (Live, Reconnecting, Connecting, Disconnected).
- **DeliveryTabs:**
  - *30s Reel:* video player, duration, elapsed time, estimated cost, Download MP4, Share to WhatsApp (mobile, uses the Web Share API), and a ratio switcher for re-rendering.
  - *Studio Photos:* three images, Before/After toggle, download links.
  - *Sales Copy:* Daraz title with a character counter (limit 120), Instagram caption, WhatsApp broadcast with a "COD Ready" badge, and the voiceover script.
- **BeforeAfterSlider:** draggable divider with keyboard support (arrows, PageUp/PageDown, Home/End).

### 6.5 PWA
`vite-plugin-pwa` produces a manifest (name, icons, standalone display, theme colour `#111113`) and a service worker. Static assets are cached. `/api/*` and `/storage/*` are `NetworkOnly`, so results are never served stale.

## 7. Backend in detail

### 7.1 `server.js`
- Loads `.env`, enables CORS and JSON (2 MB limit).
- Serves generated files at `/storage`.
- Mounts `/api/health` and `/api/kits`. Routers are loaded defensively, so the server still starts if one is missing.
- In production it also serves `frontend/dist` and an SPA fallback, so one port serves everything.
- A final error handler returns JSON 500 and never crashes the process.

### 7.2 `jobStore.js`
In-memory `Map` of jobs plus an `EventEmitter`.
- `createJob`, `getJob`, `getJobSnapshot` (deep JSON clone), `updateJob` (deep merge).
- `setStage` keeps per-stage progress **monotonic** using a high-water mark.
- `emitAsset`, `emitComplete`, `emitError`. Recoverable errors keep the job alive; unrecoverable ones set status `failed`.
- `subscribeToJob` allows at most 16 listeners per job.
- Tracks active renders for the health endpoint.

### 7.3 Helper libraries
| File | Purpose |
|---|---|
| `copySchema.js` | Enforces copy limits, normalises output, builds a safe fallback template |
| `timeline.js` | `totalDuration = max(28, ceil(audioSeconds + 1.5))`; five scene windows at 0–17%, 17–40%, 40–63%, 63–83%, 83–100% |
| `ratioMap.js` | 9:16 → 720×1280, 1:1 → 720×720, 16:9 → 1280×720, all at 30 fps |
| `renderQueue.js` | FIFO promise queue with a concurrency limit (default 1) |
| `geminiClient.js` | One `GoogleGenAI` instance factory. Returns `null` when no key is set |
| `events.js` | Event names and the four stage labels |

## 8. The 4-stage AI pipeline
Owned by `orchestrator.js`. It never rejects; any failure becomes an error event and a fallback.

```
          ┌─ Stage 1: studio photos ─┐
upload ───┤                          ├─► Stage 3: voiceover ─► Stage 4: render ─► MP4
          └─ Stage 2: sales copy ────┘
```
Stages 1 and 2 run in parallel. Stage 3 needs the script from Stage 2. Stage 4 needs the audio length from Stage 3.

### Stage 1: AI studio photoshoot (`imageGen.js`)
- Sends the seller's raw photos and a prompt to the Gemini image model.
- Three shots: **hero** (centred, eye level), **detail** (macro crop of texture), **lifestyle** (aspirational setting).
- The prompt includes a style description for the chosen vibe, the brand colours, brand name and description.
- Strict rules in the prompt: keep the product's shape, colours and materials identical, and add no text, logos or watermarks.
- Each shot has a 20 second timeout and one retry. If a shot still fails, the seller's original photo is used (converted to PNG with ffmpeg if needed).
- Output: `studio_1.png` to `studio_3.png`.

### Stage 2: Sovereign copywriting (`paranine.js`)
- Builds a prompt with brand, vibe, description, price, COD flag and language.
- Asks for one JSON object containing the voiceover script, scene texts and three sales texts.
- Order of attempts: **Paranine** (OpenAI-compatible `/chat/completions`, 20 s timeout), then **Gemini text**, then the **built-in template**.
- Every result is passed through `copySchema.validate`. Limits:
  - voiceover up to 70 words
  - hook headline up to 5 words
  - exactly 3 feature pills, each up to 3 words
  - benefit headline up to 6 words
  - call-to-action up to 5 words
  - Daraz title up to 120 characters
  - WhatsApp text must contain the price (e.g. `Rs. 2,499`), and a COD line when COD is on
- Urdu mode writes the voiceover in Urdu script. The WhatsApp text is always Roman Urdu mixed with English.

### Stage 3: Voiceover (`googleTts.js`)
- Order: **Google Cloud TTS** (only if `GOOGLE_TTS_API_KEY` is set), then **Gemini TTS**, then a 28 second background track or silence.
- Voices: Cloud TTS `en-US-Chirp3-HD-Aoede` and `en-US-Studio-O` for English; `ur-PK-Wavenet-A` and `ur-IN-Wavenet-A` for Urdu. Gemini TTS uses Aoede, then Kore.
- Gemini returns raw PCM, which ffmpeg converts to MP3.
- If a file `backend/assets/audio/<vibe>.mp3` exists, it is mixed under the speech at -18 dB.
- The final duration is measured with ffprobe and passed to Stage 4.

### Stage 4: Render (`hyperframes.js`)
See the next section.

### Cost estimate
The orchestrator stores a rough estimate: $0.04 per generated image, $0.002 for copy, $0.005 for voice. These are fixed numbers, not real billing data. The estimate only counts a service when its live API was used.

## 9. Video engine (HyperFrames + GSAP)
1. **Stage assets:** copy `engine-template/` into `storage/jobs/<id>/render/`, add the three studio photos, `final_audio.mp3` and the logo.
2. **Write `config.json`:** brand, colours, logo path, photo paths, scene copy, price, COD flag, aspect ratio, and the scene timeline.
3. **Stamp `index.html`:** set `data-width`, `data-height`, `data-duration` and a `ratio-*` class on the body. HyperFrames reads these before scripts run.
4. **Emit a preview URL** (`preview_html`) so the page can be inspected.
5. **Render:** run `npx hyperframes render .` at 30 fps, quality `draft`, inside the render queue, with a 10 minute timeout. Only flags that the installed CLI supports are used. Progress percentages in the CLI output are mapped into stage progress.
6. **Mux audio:** if the MP4 has no audio track, ffmpeg adds `final_audio.mp3`.
7. **Complete:** emit the `complete` event with the MP4 URL, duration, elapsed time and cost.

**The five scenes (`template.js`)**
| # | Scene | Animation |
|---|---|---|
| 1 | Hook | Slow zoom on photo 1, brand badge drops in, headline words pop in one by one |
| 2 | Features | Photo 2 pans sideways, three feature pills slide in |
| 3 | Lifestyle | Photo 3 fades in with a white flash, benefit headline rises |
| 4 | Price & trust | Price card with photo, large `Rs.` price, "Cash on Delivery Available" badge when COD is on |
| 5 | Outro | Logo, brand name and call-to-action |

On 9:16 reels, scenes 4 and 5 use a bottom safe zone so text isn't covered by app UI.

**Re-render:** `POST /:id/rerender` changes the ratio in `config.json`, re-stamps `index.html` and runs only Stage 4. Photos, copy and audio are reused.

**Windows detail:** the render command is spawned through a shell on Windows, so every argument is a fixed token or a safe relative path. No user input reaches the shell. Timeouts kill the whole process tree with `taskkill`.

## 10. Real-time progress (SSE + polling)
**Server (`GET /api/kits/:id/stream`)**
- Sends `stage_update`, `asset_ready`, `complete` and `error` events.
- On connect it replays current state, so a late client catches up.
- A heartbeat comment (`: ping`) every 15 seconds keeps proxies from closing the connection.
- The stream closes on `complete` or a non-recoverable error.
- If 16 listeners already exist for a job it returns `503`.

**Client (`useKitStream`)**
1. Fetch one snapshot (`GET /api/kits/:id`) for refresh recovery.
2. Open the SSE stream.
3. If the stream drops, poll the snapshot with backoff 1 s, 2 s, 4 s, up to 10 s. Backoff resets when progress is seen.
4. After a successful poll, try SSE again at most every 15 seconds.
5. When the tab becomes visible again, reconnect if the stream is not live.
6. Stop on a terminal state or a 404.

## 11. API reference
| Method and path | Purpose | Responses |
|---|---|---|
| `GET /api/health` | Service check | `{ ok, ffmpeg, activeRenders }` |
| `POST /api/kits/generate` | Create a job (multipart) | `202 { jobId, streamUrl }`, `400` for invalid input, `500` if files can't be saved |
| `GET /api/kits/:jobId` | Full job snapshot | `200` job JSON, `404` |
| `GET /api/kits/:jobId/stream` | SSE progress | `200` event stream, `404`, `503` |
| `POST /api/kits/:jobId/rerender` | Change ratio and re-render | `202`, `400` bad ratio, `404`, `409` no render yet |
| `GET /storage/...` | Generated media | Static files |

**Upload fields for `generate`**
- Files: `photos` (1 to 4), `logo` (0 to 1). Max 25 MB each.
- Text: `brandName`, `primaryColor`, `accentColor` (hex), `vibe`, `description`, `pricePkr` (positive integer), `freeCod` (`"true"` or `"false"`), `aspectRatio`, `language`.

## 12. Data model
Job object in memory:
```js
{
  id, createdAt, updatedAt,
  status: 'queued' | 'generating' | 'complete' | 'failed',
  config: { brandName, primaryColor, accentColor, vibe, description,
            pricePkr, freeCod, aspectRatio, language, logoPath, rawPhotos[] },
  stages: [{ step: 1..4, label, status, progress: 0..1 }],
  assets: { photos[], copy, audio: { url, durationSec }, previewHtml, mp4 },
  metrics: { elapsedSec, durationSec, estimatedCostUsd },
  error: null | { recoverable, message, at }
}
```
Files on disk under `backend/storage/jobs/<id>/`:
`raw/` (uploads), `studio_1..3.png`, `voiceover.mp3`, `final_audio.mp3`, `render/` (template, assets, `config.json`), `reel_final.mp4`.

## 13. AI models used
| Purpose | Model / service | Default | Notes |
|---|---|---|---|
| Studio photos | Gemini image model ("Nano Banana") | `gemini-3.1-flash-image` | Swappable to `gemini-2.5-flash-image` or another via env |
| Sales copy (primary) | Paranine ("Sovereign AI") | `paranine` | OpenAI-compatible API; needs `PARANINE_API_KEY` and `PARANINE_BASE_URL` |
| Sales copy (fallback) | Gemini text | `gemini-3.1-flash-lite-preview` | Used when Paranine is missing or fails |
| Voiceover | Gemini TTS | `gemini-2.5-flash-preview-tts` | Voices Aoede, Kore |
| Voiceover (optional) | Google Cloud Text-to-Speech | Chirp3-HD, Studio, Wavenet voices | Used when `GOOGLE_TTS_API_KEY` is set |

A single `GEMINI_API_KEY` covers image generation, text fallback and Gemini TTS. The video render itself uses no AI.

## 14. Fallbacks and reliability
| Failure | What happens |
|---|---|
| No `GEMINI_API_KEY` | Original photos are used; copy comes from Paranine or the template; voice becomes background audio or silence |
| Image shot fails or times out | Retry once, then use the seller's original photo for that shot |
| Paranine fails | Gemini text; if that fails, the template copy |
| Model returns bad JSON or too-long text | `copySchema` trims and normalises it |
| Cloud TTS fails | Gemini TTS, then background audio or silence (28 s) |
| ffprobe fails | Duration defaults to 28 s |
| Render fails | Job becomes `failed` with a message |
| SSE drops | Client polls the snapshot |
| Page refresh | Job id restores the session |

Recoverable problems produce a visible notice but the job continues. A kit can finish with no API keys at all, using original photos and template text.

## 15. Tech stack and why each piece was chosen

### Backend
| Technology | Why |
|---|---|
| Node.js 22+ (ES modules) | One language for the whole project; strong async I/O; easy process spawning for ffmpeg and the render CLI |
| Express 4 | Small, familiar HTTP server |
| multer | Standard multipart upload handling with size and type filters |
| nanoid | Short URL-safe job ids that are hard to guess |
| dotenv | Keeps API keys out of code |
| `@google/genai` | Official SDK covering image, text and speech with one key |
| GSAP | Precise, scrubbable timelines, required for deterministic video frames |
| HyperFrames CLI | Renders an HTML page with a GSAP timeline into MP4 |
| ffmpeg / ffprobe | Audio conversion, mixing, muxing, duration probing |
| vitest, fast-check, supertest | Unit tests, property-based tests for the pure libraries, HTTP tests |

### Frontend
| Technology | Why |
|---|---|
| React 18 | Component model and hooks suit a live-updating UI |
| Vite 5 | Fast dev server and builds; proxies `/api` and `/storage` (SSE streams unbuffered) |
| Tailwind CSS 3 | Consistent styling from a small token set |
| lucide-react | Light icon set |
| @fontsource (Inter, Plus Jakarta Sans, JetBrains Mono) | Fonts bundled locally so the offline PWA still renders properly |
| vite-plugin-pwa | Installable app on phones, with no stale API caching |

### Architecture choices
- **SSE over WebSockets:** data flows one way (server to browser); SSE is simpler and reconnects by itself.
- **202 plus background job:** uploads return at once, so the request never waits through minutes of rendering.
- **In-memory store:** no database to set up. Simple for a prototype, with limits noted in section 20.
- **Pure functions for rules** (`copySchema`, `timeline`, `ratioMap`): easy to test, including property-based tests.
- **Render queue:** video rendering is heavy; limiting concurrency protects the machine.
- **Single origin in production:** no CORS or cookie issues for the PWA.

## 16. Design system
"Atelier Minimalism":
| Token | Value | Use |
|---|---|---|
| canvas | `#FAFAFA` | App background |
| surface | `#FFFFFF` | Cards |
| hairline | `#EAEAEA` | 1 px borders |
| theater | `#0B0B0D` | Dark results panel and landing demo panel |
| cta | `#111113` | Jet Black buttons and text |
| signal | `#10B981` | Studio Emerald, **only** for live pulses, "Sovereign AI" badge and "COD Ready" badge |

Fonts: Plus Jakarta Sans for headings, Inter for body, JetBrains Mono for prices and timers. Cards use `rounded-xl` (0.75 rem). The landing page uses the same tokens, so it matches the Studio.

## 17. Configuration (environment variables)
Copy `backend/.env.example` to `backend/.env`.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Server port |
| `GEMINI_API_KEY` | none | Enables Gemini image, text fallback, TTS |
| `GEMINI_IMAGE_MODEL` | `gemini-3.1-flash-image` | Image model |
| `GEMINI_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | Speech model |
| `GEMINI_TEXT_MODEL` | `gemini-3.1-flash-lite-preview` | Text fallback model |
| `PARANINE_API_KEY`, `PARANINE_BASE_URL` | none | Primary copywriting endpoint |
| `PARANINE_MODEL` | `paranine` | Model name sent to Paranine |
| `GOOGLE_TTS_API_KEY` | none | Switches voiceover to Google Cloud TTS |
| `RENDER_CONCURRENCY` | `1` | Parallel renders |

Frontend: `VITE_BACKEND_URL` (default `http://localhost:4000`) sets the dev proxy target.

## 18. Running the project
**Requirements:** Node 22+, `ffmpeg` and `ffprobe` on PATH, internet access (first `npx hyperframes` run downloads the CLI).

```bash
# Backend
cd backend
npm install
cp .env.example .env     # add keys (optional)
npm run dev              # http://localhost:4000

# Frontend (second terminal)
cd frontend
npm install
npm run dev              # Vite dev server, proxies /api and /storage
```

Production: `npm run build` in `frontend/`, then start the backend with `NODE_ENV=production`. The backend serves the built app, API and media from one port.

Checks: `GET /api/health` should return `"ffmpeg": true`. Backend tests: `npm test` in `backend/`.

## 19. Security notes
- Uploads are limited by type (JPG/PNG/WEBP for photos, PNG/SVG for logo), count (4 photos, 1 logo) and size (25 MB).
- All form fields are validated again on the server.
- Job ids come from `nanoid` and are checked against a safe pattern on the client.
- No user text reaches a shell command; render arguments are fixed.
- The in-template `isAsset` check rejects paths with `..`.
- Secrets live in `.env`, which should not be committed.
- SVG logos are rendered by the template inside the render page. Treat uploaded SVGs as untrusted; consider sanitising them.
- CORS is currently open (`cors()` with defaults). Restrict it if the API is deployed on a separate origin.

## 20. Limitations and recommended next steps
1. **No accounts, credits or payments.** The landing page promises free credits, sign-in and credit packs, but the backend has none of these. Needed: authentication, a credit ledger, a payment provider with PKR or USD checkout, and refund handling.
2. **Jobs live in memory.** A restart loses all jobs, and files in `storage/` are never cleaned up. Use a database (e.g. PostgreSQL or SQLite) and a cleanup policy.
3. **Single process.** Rendering and the queue run inside the API server. For scale, move rendering to a worker queue.
4. **Background music is missing.** The code looks for `backend/assets/audio/<vibe>.mp3` (luxury, minimal, festive, streetwear) but these files are not in the repo.
5. **Cost figures are estimates**, not billing data.
6. **Landing page placeholders:** FAQ answers, footer links (Privacy, Terms, Refunds, Cookies) and the demo images need real content and pages.
7. **No rate limiting** on `/api/kits/generate`; add it before public launch, since each request triggers paid AI calls.
8. **No Urdu font check in the video.** Urdu voiceover is supported, but scene text is mostly English or Roman Urdu. Test right-to-left text rendering before offering Urdu on-screen text.
