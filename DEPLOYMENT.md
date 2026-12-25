# KurdSub — Deployment & Operations Guide

KurdSub is a self-hosted English → Kurdish Sorani (`ckb_Arab`) subtitling studio for
audio and video. A single Node.js process is the only public origin. It serves the Studio,
the Admin Panel, the JSON API, and proxies job traffic to a private FastAPI worker that runs
entirely on the local CPU. Uploaded videos can be previewed with live Kurdish Sorani
subtitle overlays and exported with subtitles permanently burned into an MP4.

> **Internal identifier note.** The visible product, docs, and user-facing copy are branded
> **KurdSub** (`kurdsub` wordmark). Internal names intentionally remain unchanged for
> compatibility with existing deployments and stored data: systemd units `undertone-worker`
> and `undertone-web`, install path `/opt/undertone`, service user `undertone`, swap file
> `/undertone.swap`, npm package name `undertone`, environment variables `UNDERTONE_*` and
> `UNDERTONE_CONFIG`, storage keys `undertone_sorani_*`, sessionStorage `undertone.job.*`,
> cookies `undertone_admin_session` / `undertone_user_session`, CSS `ut-` prefix, request
> header `X-Requested-With: undertone-admin`, logger names `undertone.*`, and model/font API
> identifiers. Keep these names when upgrading.

| Piece | Where | Notes |
| --- | --- | --- |
| `undertone-web` (`scripts/serve.mjs dist`) | `0.0.0.0:4173` | Studio, `/admin`, APIs, uploads, exports |
| `undertone-worker` (`uvicorn app.worker:app`) | `127.0.0.1:8000` | Single-job FIFO, Whisper + NLLB, burn-in export, token-protected |
| Data | `/opt/undertone/data` | Users, sessions, jobs, projects, originals |
| Models | `/opt/undertone/models` | faster-whisper `base` (or `small`) + NLLB-200 600M INT8 CT2 (optional 1.3B) |
| Fonts | `/opt/undertone/assets/fonts` | Bundled `Noto Sans Arabic` and `Vazirmatn` Regular/Bold TTFs for previews and burn-in |
| Secrets | `/opt/undertone/.env` | `chmod 600`, read by systemd as root |

## What the pipeline does

1. The browser uploads an audio file (`mp3`, `wav`, `m4a`, `aac`, `flac`, `ogg`) or a
    video file (`mp4`, `mkv`, `mov`, `webm`) to `POST /api/jobs`. The idle drop zone remains
    a dark navy card. While a job is in flight an absolutely positioned overlay stays strictly
    inside the dashed drop zone and shows only a percentage and a simple localized
    `Processing...` label (no model names,
    stage list, or logs). Its HTML5 `<canvas>` draws a navy (`#060d1f` → `#0c1a3a`) 3D
    perspective grid of glowing blue/cyan/violet/emerald dots. `requestAnimationFrame` pauses
    while hidden and with `prefers-reduced-motion` (static frame), while `ResizeObserver` and
    `window.resize` maintain a DPR-aware backing store (capped at 2.5×). Once the job completes,
    the in-box wave fades away at 100%, then Workspace opens without scrolling the drop zone
    into view.
2. Node streams the upload to the local worker and records ownership for the signed-in user.
3. The worker normalizes audio with FFmpeg to 16 kHz mono `pcm_s16le` WAV. For video inputs,
   FFmpeg extracts the audio track (`-vn`), while the original video stays untouched in the
   job's upload directory. faster-whisper (default `base`; `small` can be selected in Admin →
   Models or via `WHISPER_MODEL`) runs on CPU with INT8, VAD (`vad_filter=True`), `beam_size=5`,
   and `condition_on_previous_text=False` in bounded two-minute windows. Open sentence
   fragments are merged before translation, and NLLB-200 (`facebook/nllb-200-distilled-600m`
   by default, or the selectable 1.3B model, CT2 INT8) translates whole `eng_Latn` →
   `ckb_Arab` sentences with `num_beams=5` and `no_repeat_ngram_size=3`.
4. A post-processing pass (`app/sorani_postprocess.py`) normalizes Sorani orthography
   (`ي→ی`, `ك→ک`, `ه→ە` word-finally), strips bidi marks and extra whitespace, and enforces
   the project glossary merged from admin and user terms. The completed job becomes an editable
   saved project. Node persists the original media extension and `isVideo` flag on the job and
   project. The original recording/video is kept for playback and retry; the normalized
   intermediate WAV is removed after success or failure.
5. Audio projects stream through the workspace audio player. Video projects render an HTML5
   `<video>` player (served from `GET /api/jobs/:jobId/audio` with Range support) with a live
   Kurdish Sorani overlay (`dir="rtl"`, `Noto Sans Arabic`) synced to playback, seeking, and
   edits. An optional English line can be shown underneath Sorani in the preview. A subtitle
   style editor lets you drag the caption or use Top/Center/Bottom presets and exact X/Y
   percentages, pick `Noto Sans Arabic`, `Vazirmatn`, or the `Rabar` system fallback, adjust
   size (16–64 px), weight, letter spacing, line height, text and highlight colors, a
   toggleable rounded background box (color, opacity, radius, padding), outline, shadow, and
   language mix (Sorani only, English only, or Both). Effects are None, Fade, Pop/Zoom,
   Typewriter (reveal), Slide Up, and Karaoke. The live preview and exported MP4 share the same
   behavior.
6. Projects export as SRT, VTT, TXT, or JSON (UTF-8 BOM with RTL isolation marks). Video
   projects also expose **`.MP4` — Video with Kurdish Subtitles (Hardcoded / Burned-in)**:
   the browser calls `POST /api/projects/:id/export-video`, Node forwards edited segments and
   the saved `subtitleStyle` to the worker's `POST /api/jobs/:jobId/export-video`, and
   FFmpeg/libass burns the result into the original video (H.264/AAC MP4 with `+faststart`),
   streaming the finished file back as a download. `app/subtitle_style.py` mirrors the browser
   editor using the shared `assets/subtitle-style.json` defaults: exact X/Y placement with
   aspect-aware `PlayResX`, font/color/spacing/weight, rounded ASS background shapes, outline
   and shadow, bilingual line ordering, and timed tags (`\pos`, `\move`, `\fad`, `\t` pop and
   karaoke highlight, word reveal). Temporary ASS/subtitle/font staging and output files are
   cleaned up after the response, and only one burn-in job runs at a time (a second request
   gets `409 EXPORT_BUSY`).

By default no paid APIs are used and no audio, video, or subtitle text leaves the server. The
only exception is the optional, administrator-enabled external refinement described below.
Video burn-in writes only to a temporary directory and returns the encoded result; the original
video remains linked to the saved project until the project/job is deleted.

## Translation accuracy, glossary & optional refinement

### Local accuracy and glossary

- faster-whisper defaults to `base` with VAD, beam search 5, and no condition-on-previous-text
  drift; `small` can be loaded instead from Admin → Models (the active model selection is
  persisted and restored on worker restart).
- NLLB-200 600M INT8 is the default translator. NLLB-200 1.3B INT8 can be loaded alongside it
  from Admin → Models; both use beam search 5 and no-repeat trigram blocking.
- Open sentence fragments (for example cues without terminal punctuation that are close
  together) are merged before translation so NLLB sees whole sentences instead of chopped
  captions.
- `app/sorani_postprocess.py` runs on every translated line before it reaches the Studio:
  - Unicode compatibility normalization, Arabic `ي`/`ى` → Sorani `ی`, Arabic `ك` → `ک`,
    `ة`/`ۀ` and final `ه` → `ە`, and removal of Arabic diacritics/harakat, Quranic marks
    and tatweel; Arabic presentation-form letters fold through the same map.
  - Strips bidi/zero-width controls (`U+200B`–`U+200F`, `U+202A`–`U+202E`, `U+2060`–`U+206F`,
    BOM, ALM), NLLB token/language artifacts (`<unk>`, `<s>`, `</s>`, `<pad>`, `<0x..>`,
    `<2xx>`, `eng_Latn`, `ckb_Arab`, `arb_Arab`), collapses whitespace, and removes
    repeated sentences, repeated token loops and runaway NLLB decoding loops while preserving
    natural doubles/triples.
  - Fixes punctuation: Arabic comma/semicolon/question mark where appropriate (numeric
    `1,000` stays intact), moves leading `، ؟ !` to the end of the phrase, removes spaces
    before punctuation, and collapses duplicated punctuation.
  - Applies a built-in dictionary of common NLLB slips (Arabic phrases leaking into Sorani
    such as `شكراً جزيلاً` → `زۆر سوپاس`, `كيف حالك` → `چۆنی`, and frequent literal
    spellings such as `چیە` → `چییە`, `بەخێر بێن` → `بەخێربێن`).
  - Enforces the project glossary afterwards. Glossary values themselves only receive the
    base normalization (`common_fixes=False`), so a user/admin glossary entry always wins over
    a built-in phrase fix.
- **Studio glossary:** signed-in users manage their own terms in Studio → Settings →
  Translation glossary, one `English = Kurdish Sorani` entry per line (up to 200 entries, 160
  characters per side). Entries are trimmed and de-duplicated. They are merged over the admin
  glossary for future uploads (the user value wins on a duplicate English key); Node forwards
  the merged list to the worker as the `kurdsub_glossary` multipart field, and the worker
  clears it from the job record after translation.

### Installing NLLB-200 1.3B (optional)

The installer only downloads and converts the 600M model. On a host with enough disk, RAM,
and swap (the installer provisions 4 GB swap when needed), fetch and convert 1.3B once:

```bash
sudo -u undertone /opt/undertone/.venv/bin/python /opt/undertone/scripts/download_models.py \
  --skip-whisper --nllb-model 1.3b
```

The model is written to `/opt/undertone/models/nllb-200-distilled-1.3b-int8` (about 2.6 GB).
Reload Admin → Models and load/select **NLLB-200 Distilled 1.3B (INT8 CT2)**. The selection is
saved in the worker model state and restored on restart. If 1.3B does not fit in memory, switch
back to 600M; only the selected translation model stays loaded.

### Optional external refinement

Per-segment **Refine with AI** and batch **Refine All Subtitles** are off by default and
entirely opt-in:

1. On the web server (not the worker), set `SUBTITLE_REFINE_API_KEY` and
   `SUBTITLE_REFINE_MODEL` in `/opt/undertone/.env`, and optionally
   `SUBTITLE_REFINE_API_URL` (an HTTPS OpenAI-compatible `chat/completions` endpoint; default
   `https://api.openai.com/v1/chat/completions`). Credentials never reach the browser or worker.
2. Restart `undertone-web`, open Admin → Settings, and enable **Allow manual external subtitle
   refinement**. The checkbox stays disabled until both key and model are configured.
3. When enabled, each workspace segment with English text shows a **Refine with AI** button,
   and the editor toolbar shows **Refine All Subtitles**. Both controls stay hidden while the
   setting is off. Each action asks for confirmation first. Individual refinement sends only
   that segment's English text, Sorani draft and time gap; **Refine All Subtitles** processes
   every segment with English text one at a time, in order, showing a progress bar and
   `completed / total` count (`role="status"`, `aria-live="polite"`). Uploads and automatic
   translation stay local.

The refinement request uses a dedicated strict system prompt
(`server/refinement-prompt.mjs`): a native Iraqi Kurdish Sorani subtitle editor writing
standard Central Kurdish in neutral Hawleri-Sulaymaniyah literary style (`ckb_Arab`), with
meaning-and-tone-first natural phrasing, Kurdish-only Unicode letters (`ی ک ە ێ ۆ ڕ ڵ`),
concise duration-aware lines (target ≤ ~17 characters per second), complete sentence endings,
no invented words, and Kurdish punctuation. The user message is JSON containing `english`,
`soraniDraft`, optional `durationSeconds`, and a `glossary` array of only the merged
admin+user glossary terms that match the English segment (user terms win on duplicate English
keys). The prompt requires those `ckb` strings verbatim. Treat the provider's output as a
suggestion until you review and save the project.

Node calls the provider with a 25 s timeout, a bounded response size (128 KB), one concurrent
refinement per user, and returns the trimmed refined Sorani text to the editor. During
**Refine All Subtitles** the per-segment and batch buttons are disabled and the progress panel
fills after each segment. If a request fails, the batch stops, keeps completed changes, shows
the friendly error toast and leaves **Undo refinement** available. **Undo refinement** reverts
every segment changed by the last individual or batch refinement (back to the pre-refinement
`ckb` text without saving) and skips any segment you edited or deleted in the meantime. Batch
results stay in the editor until you click **Save project**.

Error codes: `REFINEMENT_DISABLED` (403, not enabled or not configured),
`REFINEMENT_CONFIG` (503, non-HTTPS/invalid/malformed provider URL), and
`REFINEMENT_FAILED` (502, provider/network/empty/oversized response failure). The Studio shows
a friendly toast and leaves the segment unchanged on failure. The public config exposes only
the boolean `subtitleRefinementEnabled` (true only when the admin toggle is on **and** server
credentials are configured), never the key, model, or URL.

## Fresh Ubuntu install (22.04 / 24.04, x86-64, root)

```bash
cd /path/to/undertone
chmod +x install.sh start.sh
sudo ./install.sh
```

The installer:

- installs system packages (`ffmpeg` with libass, `python3`, `python3-venv`, Node.js 22 via
  NodeSource if missing, etc.);
- creates a 4 GB `/undertone.swap` file on hosts with less than 8 GB RAM and less than 4 GB swap;
- creates the `undertone` system account and `/opt/undertone`;
- generates `/opt/undertone/.env` with fresh `ADMIN_EMAIL=admin@kurdsub.local`,
  `ADMIN_PASSWORD`, `SESSION_SECRET`, and `WORKER_API_TOKEN`;
- installs npm dependencies, builds `dist/` (including `dist/assets/fonts/`), creates `.venv`,
  and installs pinned Python packages;
- downloads the Whisper `base` model and converts NLLB-200 600M to CTranslate2 INT8 (the only online step);
- runs `scripts/selftest.py` (model load/translation, Sorani normalization/sentence merge/glossary,
  BOM/RTL exports, bundled fonts, and default + styled ASS burn-in checks);
- writes and enables `undertone-worker.service` and `undertone-web.service`;
- starts both services and waits until authenticated worker health and the web API are ready.

Development-only admin accounts (when `NODE_ENV` is not `production` and the admin store is
empty) are `admin@kurdsub.local` / `editor@kurdsub.local` with password `KurdSub#2026`.
Change them before production.

On first install the generated super-admin password is written only to `/opt/undertone/.env`:

```bash
sudo grep -E '^(ADMIN_EMAIL|ADMIN_PASSWORD)=' /opt/undertone/.env
```

Sign in at `http://<server>:4173/admin` with that email and password.

To create another admin or rotate an admin password later, stop the web service while editing the
data store:

```bash
sudo systemctl stop undertone-web
cd /opt/undertone && sudo node scripts/create-admin.mjs admin@kurdsub.local 'NewStrongPassword' super_admin
sudo chown -R undertone:undertone /opt/undertone/data
sudo systemctl start undertone-web
```

### Fonts and burn-in notes

The repo ships `assets/fonts/NotoSansArabic-Regular.ttf`, `NotoSansArabic-Bold.ttf`,
`Vazirmatn-Regular.ttf`, `Vazirmatn-Bold.ttf` and their `OFL.txt`/`Vazirmatn-OFL.txt`
licenses. `Rabar` is offered as a system-font fallback, not bundled. `scripts/build.mjs`
copies `assets/` into `dist/`, and the worker stages every TTF/OTF beside each temporary ASS
script so libass finds them on Linux and Windows even when no system Arabic font is installed.
On minimal Ubuntu servers you can additionally install `fonts-noto-core` for system-wide
fallback. If you override `SUBTITLE_FONTS_DIR`, make sure the directory contains the
Noto Sans Arabic and Vazirmatn TTFs. Ubuntu's `ffmpeg` package includes the `ass` and
`subtitles` filters required for the burn-in pipeline; verify with
`ffmpeg -hide_banner -filters | grep -E ' ass | subtitles '`.

The Studio style editor and the Python burn-in share defaults from
`assets/subtitle-style.json`: the browser normalizes styles through `server/subtitle-style.mjs`
and saves `subtitleStyle` on each project, while `app/subtitle_style.py` normalizes the same
schema and generates the ASS script. Keep those three files in sync when adding style fields.

### Start / restart later

```bash
sudo ./start.sh          # starts both units and waits for readiness
sudo systemctl restart undertone-worker undertone-web
sudo systemctl status undertone-worker undertone-web
sudo journalctl -u undertone-worker -u undertone-web -f
```

### Re-running the installer (upgrade)

`sudo ./install.sh` can be run again from the source checkout. It stops both services, updates
code and dependencies, rebuilds `dist/`, keeps the existing `.env`, data, and downloaded models,
re-runs the self-test, and restarts the services. Existing `admin-db.json` stores are migrated
once to add the new video extensions (`mkv`, `mov`, `webm`) and `mp4` export counter; later
admin choices in Settings are preserved.

## Admin Panel

- URL: `http://<server>:4173/admin`
- Dashboard: real counts (users, jobs, projects), recent uploads, CPU/RAM, queue, storage,
  export totals (including MP4 burn-ins), and recent logs/activity.
- Plans: every plan starts **locked**. Locked plans return `403 PLAN_LOCKED` with
  `"This plan is currently locked by the administrator."`; the public site shows the locked
  card style and disabled CTA. Unlocking a plan lets signed-in users select it; the choice is
  stored on the user record.
- Settings (super-admin): upload limit and allowed audio/video extensions
  (`mp3`, `wav`, `m4a`, `aac`, `flac`, `ogg`, `mp4`, `mkv`, `mov`, `webm`), maintenance mode,
  global announcement, the optional **Allow manual external subtitle refinement** toggle
  (disabled until `SUBTITLE_REFINE_API_KEY` and `SUBTITLE_REFINE_MODEL` are set on the web
  server), and read-only worker model status.
- AI Models: download, load/unload, and remove local Whisper (`tiny`/`base`/`small`) and NLLB
  (`nllb-600m`/`nllb-1.3b`) models. The active selection persists across restarts.
- Users: inspect accounts and change plans.
- Files and Jobs: inspect stored originals and jobs; retry/cancel jobs; delete files (which also
  removes the job's original recording/video and any linked project).
- The Admin API uses its own session cookie, separate from Studio users. Admin console branding
  and badges use KurdSub; exported admin log/glossary filenames are `kurdsub-*`.

## Studio accounts

- Register with username, email, and password; sign in with username or email (case-insensitive).
- Passwords are stored as salted hashes; sessions are HttpOnly cookies signed via
  `SESSION_SECRET` and persisted in the Node data store.
- Projects, jobs, exports, media playback, and MP4 burn-in are scoped to the owning user.
- Deleting a saved project or its underlying job removes the stored original media file from
  the worker's upload directory.
- **Reversible Kurdish UI test mode:** the `EN | کوردی` pill in the Studio header switches the
  interface to Kurdish Sorani (RTL) and back, persisting the choice in
  `localStorage.kurdsub_ui_lang`. It is isolated in `js/i18n-ckb.js`; to disable it completely,
  remove `<script src="js/i18n-ckb.js"></script>` from `studio.html` and rebuild. It never
  translates user inputs, subtitles, backend data, or the Admin Panel.

## Local launcher (without systemd)

From a checkout on Windows, macOS, or Linux:

```bash
npm run start
```

`scripts/start-all.mjs` loads `.env`, prefers `.venv` (falling back to `python3`/`python`),
requires a loopback HTTP `WORKER_URL`, starts the real FastAPI worker through embedded
`uvicorn`, serves `dist/` when present (otherwise the source tree), prefixes logs with
`[WEB]` and `[AI]`, waits for authenticated worker health, prints the Studio/Admin URLs, and
stops both processes on Ctrl+C.
Use `npm run dev` to serve the source tree without building, `npm run start:web` to serve only
the web tier, and `npm run build` to regenerate `dist/`.

## Configuration reference

`/opt/undertone/.env` is generated by `install.sh`; see `.env.example` for all supported keys.

| Key | Default / generated | Purpose |
| --- | --- | --- |
| `PORT` | `4173` | Public Node port |
| `HOST` | `0.0.0.0` | Node bind address |
| `NODE_ENV` | `production` | Disables development bootstrap admins |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | generated / `KurdSub Admin` | First super-admin bootstrap |
| `SESSION_SECRET` | generated | HMAC key used to mint session tokens |
| `WORKER_URL` | `http://127.0.0.1:8000` | Private worker address |
| `WORKER_API_TOKEN` | generated | Shared Node ↔ worker token |
| `WHISPER_MODEL` | `base` | Default faster-whisper model (`tiny`, `base`, or `small`); VAD, beam 5, and no previous-text conditioning are used |
| `MAX_UPLOAD_MB` | `4096` | Worker hard cap; the Admin Panel limit must not exceed it |
| `HF_HOME` | `/opt/undertone/models/hf-cache` | Hugging Face cache directory |
| `UNDERTONE_DATA_DIR` | `/opt/undertone/data` | JSON database, sessions, stored uploads |
| `ALLOWED_AUDIO_EXTENSIONS` | `mp3,wav,m4a,aac,flac,ogg,mp4,mkv,mov,webm` | Worker-side allowlist; Node still forwards the Admin Panel allowlist per upload |
| `FFMPEG_BIN` | `ffmpeg` | FFmpeg binary used for normalization and MP4 burn-in |
| `FFMPEG_TIMEOUT_SEC` | `900` | Audio extraction/normalization timeout |
| `FFMPEG_BURN_TIMEOUT_SEC` | `1800` | Burn-in export timeout (seconds) |
| `SUBTITLE_FONTS_DIR` | `/opt/undertone/assets/fonts` | Bundled Noto Sans Arabic + Vazirmatn font directory for libass |
| `EXPORT_TMP_DIR` | system temp directory | Temporary MP4/subtitle output directory (cleaned after export) |
| `SUBTITLE_REFINE_API_KEY` | empty (Node only) | Optional external refinement API key; never sent to browser/worker |
| `SUBTITLE_REFINE_MODEL` | empty (Node only) | Optional refinement model name; required with the API key |
| `SUBTITLE_REFINE_API_URL` | `https://api.openai.com/v1/chat/completions` | Optional HTTPS OpenAI-compatible chat/completions endpoint |

Worker-only paths default under `/opt/undertone`: `worker_data/` (job store and uploads) and
`models/` (Whisper model, `nllb-200-distilled-600m-int8/`, optional `nllb-200-distilled-1.3b-int8/`).
Both directories belong to the `undertone` service account.

## Reverse proxy and TLS

Terminate TLS in front of port 4173 (for example Caddy or Nginx) and forward `/` to
`http://127.0.0.1:4173`. Set `SITE_URL=https://your-domain.example` and `COOKIE_SECURE=true` in
`.env` when HTTPS is enabled, then restart both services. Do not expose port 8000 publicly; the
worker token is the only protection on the worker API. If the proxy has a response timeout,
raise it for `/api/projects/*/export-video` (burn-in can take minutes for long videos).

## Backups

Back up `/opt/undertone/.env` and `/opt/undertone/data/` (users, sessions, jobs, projects, and
uploaded originals, including stored videos). Models and `dist/` can be regenerated by re-running
`install.sh`.

## Smoke test checklist

1. `sudo ./start.sh` prints `KurdSub is ready on port 4173`.
2. `/` loads Studio; signed out, Workspace shows the **Upload Audio or Video** empty state.
3. `/admin` shows real metrics; Plans are all locked by default; `/admin/login` and page titles
   display KurdSub branding.
4. Register a user, upload an audio clip, watch the job progress, and open the saved project with
   English and Kurdish Sorani segments. Confirm the dark upload box shows an in-box wave
   with only a centered percentage and `Processing...` (no technical names or logs) while the
   navbar and page title remain visible; at 100% the wave fades and Workspace opens. With OS reduced motion enabled,
   confirm the wave renders a single static frame.
5. Play the original audio, edit a segment, save, reload, and confirm the project is still listed.
6. Export SRT, VTT, TXT, and JSON and confirm the UTF-8 BOM and RTL isolation marks.
7. Upload a short English video (`.mp4`, `.mkv`, `.mov`, or `.webm`). Confirm the workspace shows
   the HTML5 video player with live RTL Kurdish Sorani overlay (`Noto Sans Arabic`) synced to
   playback, seeking, and edits; toggle the English preview line on/off. Open **Subtitle style
   and effects**, try Top/Center/Bottom presets, drag the caption, change font/size/colors/box/
   outline/shadow, switch Sorani/English/Both, and preview each effect (Fade, Pop, Typewriter,
   Slide Up, Karaoke). Save the project, reload, and confirm the style returns.
8. Export **`.MP4` — Video with Kurdish Subtitles (Hardcoded / Burned-in)** and confirm the
   downloaded file plays with the edited Sorani subtitles styled and positioned like the
   preview. Confirm a second concurrent burn-in returns `409 EXPORT_BUSY` and temporary export
   files are cleaned up afterward.
9. Add terms in Settings → Translation glossary, upload another clip, and confirm glossary
   spellings are used and normalized (`ی`/`ک`/`ە`). Confirm the glossary survives reload.
10. Confirm segment **Refine with AI** buttons are hidden by default. After configuring the
    refinement env vars and enabling it in Admin → Settings, confirm the buttons appear, the
    confirmation dialog precedes any external call, and a failed provider request shows an
    error toast without altering the segment.
11. Confirm the intermediate normalized WAV no longer exists under
    `/opt/undertone/worker_data/uploads/<job>/` while the original audio/video upload remains.
12. Sign out, register a second user, and confirm the first user's projects, media, and burn-in
    endpoint are not accessible.
13. In `/admin`, unlock a plan and verify the public pricing card updates; lock it again and verify
    the CTA is disabled and API selection returns `403 PLAN_LOCKED`.
14. Toggle the Studio header pill to `کوردی`, confirm the interface switches to RTL Sorani with
    inputs/captions unchanged and the choice survives reload; switch back to `EN` and confirm the
    original copy returns.

## Troubleshooting

- `journalctl -u undertone-worker -u undertone-web -n 200 --no-pager` for service errors.
- Admin → Settings shows whether the worker is online and which local models loaded.
- If Node reports the worker offline, confirm `WORKER_API_TOKEN` matches in `/opt/undertone/.env`
  and that `undertone-worker` is active on `127.0.0.1:8000`.
- If MP4 burn-in reports `FFMPEG_NOT_FOUND` or `VIDEO_BURN_FAILED`, check `FFMPEG_BIN` and that
  the FFmpeg build includes libass (`ffmpeg -filters | grep ass`), and that
  `assets/fonts/NotoSansArabic-Bold.ttf` and `assets/fonts/Vazirmatn-Bold.ttf` are readable by
  the `undertone` user.
- A 1.3B NLLB model needs roughly 2.6 GB on disk and extra RAM when loaded; if the worker runs
  out of memory, switch back to `nllb-600m` in Admin → Models. The 1.3B runtime is optional
  and is not downloaded by the installer.
- **Refine with AI** is missing in Studio: confirm `SUBTITLE_REFINE_API_KEY` and
  `SUBTITLE_REFINE_MODEL` are set for `undertone-web`, restart it, then enable the toggle in
  Admin → Settings. A `503 REFINEMENT_CONFIG` means `SUBTITLE_REFINE_API_URL` is not HTTPS;
  `502 REFINEMENT_FAILED` means the provider rejected, timed out, or returned an unusable
  response; `403 REFINEMENT_DISABLED` means the feature is off or unconfigured. Credentials
  intentionally never appear in `/api/public/config` or admin API responses.
- If the browser cannot play a video, make sure the reverse proxy forwards Range requests and does
  not strip `Accept-Ranges`/`Content-Range` for `/api/jobs/*/audio`.
- Model conversion needs several GB of free disk and temporary RAM; the installer provisions swap
  on small hosts before this step.
