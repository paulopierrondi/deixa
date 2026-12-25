# Deixa

**Local-first macOS meeting copilot: no bot joins your call, zero cloud recording — grounded live answers from your own notes, Apple Vision OCR screenshots, tactical follow-up questions, and clean SVG diagrams you can screen-share mid-call.**

[![CI](https://github.com/paulopierrondi/deixa/actions/workflows/ci.yml/badge.svg)](https://github.com/paulopierrondi/deixa/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![macOS 15+ Apple Silicon](https://img.shields.io/badge/macOS-15%2B%20Apple%20Silicon-black.svg)](#installation)
[![Node 22+](https://img.shields.io/badge/Node.js-22%2B-339933.svg)](#option-c--build--run-from-source)

> *Português:* A **Deixa** transcreve sua call localmente (Whisper Large v3 Turbo), consulta suas notas/Obsidian sem mandar dados privados para a nuvem, lê prints por OCR offline e gera insights, perguntas táticas e diagramas SVG limpos para mostrar durante a reunião.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/deixa-090-en-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/media/deixa-090-en-light.png">
  <img alt="Deixa v0.9.0 — Linear-grade Obsidian/Porcelain cockpit with tactile machined buttons, recessed segmented controls, 1-click offline sample call, cited local answers, calibrated Radar, and pure-SVG pipeline diagram" src="docs/media/deixa-090-en-dark.png">
</picture>

<details>
<summary>Watch the 14-second walkthrough GIF (local Whisper + Gemma 4, offline OCR, Clean SVG Window)</summary>

![Deixa 14-second walkthrough: local Whisper + Gemma 4 call overlay, offline Apple Vision OCR, secure dual-engine, and pure-SVG clean stage window](docs/media/deixa-demo.gif)

</details>

---

## Why Deixa?

Most AI meeting tools send an awkward bot into your Zoom/Meet/Teams call, upload your client conversations to third-party servers, and charge \$20–\$30/month for post-call summaries you only read after the meeting is already over.

**Deixa flips the model (2025–2026 competitive benchmark):**

| Capability | Notion AI Meeting Notes | Crono | Plaud Desktop / Note | Granola / Hyprnote / Meetily | **Deixa v0.9.0 (MIT OSS)** |
| --- | --- | --- | --- | --- | --- |
| Bot-free native audio capture | Yes (system + mic) | Cloud integrations | Yes (desktop / hardware) | Yes (macOS) | **Yes (macOS ScreenCaptureKit + mic, zero bot)** |
| Audio & transcript storage | Vendor cloud | Vendor cloud | Cloud / credit-gated | Local or cloud | **RAM-only & ephemeral (zero disk by default)** |
| Live assertive client replies + guardrail | Post-call notes | Sales reply drafts (SaaS) | Ask Plaud (cloud) | General notes | **`⌘⇧C` grounded reply + `⚠️ Verify before promising:` + clean client copy** |
| Real-time `★` highlights & 0 ms follow-up | Manual notes | Cloud sequences | Yes (`★` highlights) | Manual notes | **`⌘⇧M` live `★` + `0 ms` WhatsApp/Slack & E-mail follow-up (PT/EN/ES)** |
| Hybrid local translations (`PT/EN/ES`) | Cloud AI | Cloud | 112+ langs (cloud) | Limited / cloud | **Apple Neural Engine (`0 MB` LLM) → local Ollama (`num_ctx 2048`), zero egress** |
| Eco RAM / CPU resource governor | N/A (cloud) | N/A (cloud) | N/A (cloud) | No active governor | **`Auto / Eco / Turbo` + `0 ms` extractive fast-path + 1-click `Free RAM`** |
| Confidential notes isolation | Cloud workspace | Cloud CRM | Cloud | Local | **Enforced in code (`knowledge/confidencial/` + `vault/` strictly local)** |
| License & pricing | Paid Business/Enterprise | Paid B2B SaaS | Hardware + paid credits | Closed / MIT | **100% Free & MIT open source** |

---

## What's New in v0.9.0 — Linear-Grade Native Craft & Tactile Cockpit

Rebuilt the visual language across dark (**Obsidian Carbon**) and light (**Porcelain Aluminum**) themes to feel like a precision native macOS instrument — sharper, calmer, and easier to scan mid-call (`823+` tests passing on Node 22 LTS & 26, WCAG AA/AAA `5.34:1`–`18.08:1` text & `≥ 3.21:1` control borders, zero horizontal overflow from `375 px` to `150%` zoom):

- **4-Tier Tactile Machined Button System:** replaces repetitive flat wireframe boxes with top-lit primary CTAs (`Start capture`, `Answer`), sculpted secondary controls & custom-chevron `<select>` dropdowns, **recessed Linear segmented pill tracks** (`.filter-pills` across Transcript filters, Radar tabs, and Review follow-up languages), and quiet ghost actions.
- **Monochromatic Vector Micro-Icons & Zero-Shift Inline Command Bar:** `1.5 px`-stroke vector glyphs rendered via CSS `mask-image` in `currentColor` (zero DOM injection, 100% lossless `PT-BR ↔ EN`), physical 3D `<kbd>` keycaps, frosted-glass selection popover, and a compact `.line-tools` quick pill (`★`, `Copy`, `Client reply`) floating on hover with zero layout shift while opening all 8 actions stably in-flow on selection.
- **Unified Native macOS Chrome & Synchronized Assets:** transparent native titlebar (`titlebarAppearsTransparent = true`) on both the main cockpit and Clean SVG Window (dynamically matching theme & appearance), refreshed `AppIcon.icns`, and pure-SVG diagram themes matched to the Obsidian/Porcelain palette.

## What's New in v0.8.1 — Fast Assertive Client Replies, Local Translations & Eco Resource Governor

Designed to combine the strongest workflow ideas from **Notion** (bot-free hybrid context), **Crono** (instant client intent & assertive sales replies), and **Plaud** (real-time `★` moment highlights & multilingual translation) — rebuilt **100% open source, RAM-only, and engineered not to crush your Mac**:

- **Eco Resource Governor (`Auto / Eco / Turbo` + 1-Click `Free RAM`):** per-task Ollama sizing (`options: { num_ctx, num_thread }` sent strictly to local Ollama, never to remote providers), aggressive idle unload (`90s` Eco / `3m` Auto / `10m` Turbo), automatic `llama3.1:8b` downgrade and Radar throttling under macOS memory pressure, **`0 ms` zero-LLM extractive fast-path** for high-confidence factual notes, and a 1-click **`Free RAM` (`Liberar RAM`)** button (`POST /api/model/unload`).
- **Fast Assertive Client Replies (`⌘⇧C`), `★` Live Highlights (`⌘⇧M`) & `0 ms` Follow-Up Playbooks:** `0 ms` 6-intent classifier (`pricing`, `timeline`, `security`, `scope`, `objection`, `question`/`claim` across PT-BR/EN/ES), grounded **`Client reply`** preset with an explicit `⚠️ Verify before promising:` guardrail whenever a figure is missing from your notes, **`for client` (`p/ cliente`)** copy stripping internal `[note.md]` citations and alerts, live `★` turn highlighting with `★ Starred` filter pill, and `0 ms` post-call **WhatsApp/Slack & Executive E-mail** templates (`PT-BR / EN / ES`) inside **Revisão**.
- **Hybrid Local-First Translations (`PT-BR ↔ EN ↔ ES`):** Tier 1 uses Apple's on-device **Neural Engine** (`TranslationSession` in `meetly-extract translate`, macOS 26+, `0 MB` LLM RAM when language packs are downloaded) and falls back seamlessly to a lightweight local Ollama path (`num_ctx: 2048`, `temperature: 0`, prompt-injection hardened, 200-entry RAM LRU cache cleared on discard/close, strictly local-only). Includes inline per-turn/selection translation, opt-in **Live Bilingual Subtitles** (`Translate turns`, off by default, bounded queue yielding to live questions), and 1-click answer/follow-up translation (`→ PT / EN / ES`).

## What's New in v0.7.0 — Post-Call Cited Summary, Review Screen & Non-Intrusive Notification

Built for reliable post-call follow-through without sending a single word to the cloud (`835+` tests passing on Node 22 LTS & 26, zero `innerHTML`, zero horizontal overflow from `375 px` to `1440 px`):

- **100% Local Map-Reduce Summary (`laneOnly`, `OLLAMA_NO_CLOUD=1`):** summarizes the full meeting transcript strictly on the dedicated local Ollama lane (even when live Radar was turned off), automatically yielding the GPU to new live calls or interactive questions (`summary.hold()`) and resuming cleanly afterward. Never writes audio or transcript to disk.
- **Cited Decisions, Commitments & Open Questions:** every extracted item cites its exact `+mm:ss` timestamp and source turn (`92.4%` precision, `0` ungrounded items, `0` false positives across `120` neutral turns). Never invents an owner when no person was named.
- **Dedicated Review Screen (`⌘⇧R` / `#review-dialog`):** browse all meetings from the current session on the left, review the cited summary on the right, click any `+mm:ss` timestamp to open the transcript side-by-side scrolled directly to the source turn (marking unread turns clearly), edit text/owner/due inline, flag `Wrong`/`Undo`, `Delete`/`Restore`, complete a quick zero-PII `Missed items (0 / 1 / 2+)` check, and export corrected Markdown minutes.
- **Opt-In Auto-Summarize & Non-Intrusive macOS Notification:** `Auto-summarize` starts **OFF** by default (persisted as a boolean only in `preferences.json`). When a summary finishes while Deixa is in the background, a quiet macOS notification displays counts only (never raw speech or names) without stealing focus (`NSApp.activate` is never called on delivery); clicking it brings Deixa forward directly on that meeting's Review view.

## What's New in v0.6.0 — Complete Cockpit UX Redesign, Instant Bilingual UI & SVG Stage

Redesigned across 33 virtual & live-audio meeting simulation cycles and hardened by a full security, accessibility, SVG, and responsive QA audit (`687` tests passing on Node 22 LTS & 26, zero WCAG contrast failures, zero horizontal overflow from `375 px` to `1440 px`):

- **2-Tier Command Header & Live Call Timer:** primary call controls (`Automatic`, `Start/Stop capture`, `⌘K`, `?`, `Agent`, `Options`) stay cleanly separated from session modes, engine toggle, and tactile pill switches (`Auto-answer`, `Radar`, `Context`, `Steer`, `Light mode`), with a tabular `mm:ss` live capture timer.
- **Stop Mid-Stream & Keyboard-First Speed:** cancel any slow or off-topic answer in flight (`POST /api/ask/cancel`, **Stop** button), jump straight to the Ask box with `/`, open the interactive keyboard cheat-sheet with `?`, and switch narrow-window panels with `⌘1–⌘4` (with live turn counts and unread answer indicator).
- **2-Tier Transcript + Floating Follow Pill + O(1) 2,000-Turn Scaling:** live counts on speaker/attachment filter pills, per-turn quick tools (`Copy`, `Insight`, `Answer`, `Rebut`, `Diagram`), `Shift+Click` range selection, floating **Jump to latest (N)** pill, and `requestAnimationFrame`-coalesced O(1) pruning that handles 2,150+ turns smoothly in `< 1 s` with `~7 ms` `⌘K` search.
- **Collapsible Radar, Section Tabs & Manual Notes:** **Topic & focus** collapses into a 1-line summary once saved (and survives pre-call `idle → start`), `#radar-tabs` filters **All / Context / Steer / Cards / Notes** with live counts, and **Add note** records decisions, commitments, open questions (with `✓` resolve preserved across Auto-Radar updates), and risks mid-call.
- **Instant Lossless PT-BR ↔ EN Switching:** toggling `EN / PT` re-localizes static chrome and already-rendered answers, provenance badges, consulted notes, topic cards, and Radar items live with zero reload.
- **Pure-SVG Stage & Privacy Hardening:** choose diagram format (`Auto`, `Flow`, `Sequence`, `Table`, `Matrix`, `Phases`), expand/collapse multi-diagram rail cleanly, copy 2× PNG via CSP-safe `data:` URI + `canvas.toBlob`, keep whole-Vault snippets strictly local, and redact multi-line PEM private keys automatically before any remote call or agent handoff.

## What's New in v0.5.0 — Live Draft, Domain Spelling & Whole-Vault Search

Measured on an M5 Max with 12 fixed Portuguese clips (142 s of continuous speech, 6 synthetic voices, normal and low volume):

| | v0.4.7 | **v0.5.0** |
| --- | --- | --- |
| Spoken word on screen (p50 / p90) | 1.0 s / 1.9 s (Whisper re-transcribed every 2 s) | **0.37 s / 0.74 s** (native live draft) |
| Final line after the sentence ends (p50) | 0.84 s | 0.86 s (same Whisper Large v3 Turbo, same cut) |
| Final transcript error rate (normal / low volume) | 2.8% / 4.0% | 2.8% / 4.0% (unchanged) |

- **Live draft while people speak (macOS 26+).** Apple's on-device speech recognizer (`SpeechAnalyzer`) runs on the same audio inside the capture helper and shows a gray draft word by word. When the sentence ends, the Whisper line replaces only the part it covers. Nothing leaves the Mac. On macOS 15 Deixa keeps the previous Whisper draft.
- **Domain terms spelled right.** Final lines fix the spelling of terms from your vocabulary and notes (`test flight` → `TestFlight`, `cmdb` → `CMDB`) with no model and no delay. Add your own `wrong => right` pairs in `asr-corrections.txt`.
- **Your whole Obsidian vault in live answers (opt-in, local model only).** Add `"vaultIndex": { "root": "~/Documents/Obsidian Vault" }` to `knowledge-sources.json`. Deixa keeps an on-disk SQLite FTS5 index (plus `nomic-embed-text` vectors from local Ollama when installed, built only outside meetings) and merges it with your curated notes. Searches take about 5 ms. Vault text never reaches DeepSeek mode, and typed text that repeats a vault note keeps the answer local.
- **Calmer transcript in a narrow window** next to the call: the draft stays put, the final line firms up in place, and the speaker label goes above the text below 600 px.

### Earlier 0.4.x Highlights (v0.4.0–v0.4.7)

> **No more silently lost transcripts:** **Download minutes** now includes the full transcript, and only an action that actually takes the transcript out of the app counts as saved. **Copy minutes** and **Save decisions to KB** tell you they leave it out, and Deixa keeps warning you on quit.
>
> **Automatic capture (off by default):** turn on **Automático / Automatic** once and Deixa starts transcribing when a call begins and stops when it ends. A call means one app using the microphone and playing sound at the same time. A new meeting no longer erases the previous one: it moves to **Earlier meetings**, in memory only.
>
> **Better transcription:** speech is now cut at natural pauses instead of mid-word at 6 seconds, quiet voices are no longer dropped, and keyboard noise no longer turns into made-up text.
>
> **Security fix — update if you use DeepSeek mode:** in v0.3.0–v0.4.0, text from a confidential note that you selected on screen could be sent to DeepSeek while remote mode was on. Local mode was not affected. Details in [SECURITY.md](SECURITY.md).
>
> **Lighter meetings:** the local model now loads on first AI use instead of at capture start, and unloads after 10 idle minutes. Transcription alone no longer holds the ~8 GB model in memory. An optional **Light mode** switch uses a smaller model.


> **Highlights (`v0.4.0`):** full **English (`en`) & Portuguese (`pt-BR`)** UI, prompts, English grounding refusal detection (`NONE`/`No basis:`), exported minutes, and native macOS menus (auto-detected via `Locale.preferredLanguages` with live `EN / PT` toggle); **1-click Offline Sample Call** in RAM (try Transcript, `⌘K`, Radar, Topic Cards, cited answers, and pure-SVG diagrams in 10 seconds with **zero Ollama**); Apple Silicon **8/16/24 GB RAM guide** + [Ollama troubleshooting](docs/OLLAMA_TROUBLESHOOTING.md) (PR `#12`); `491` tests passing on Node 22 LTS & 26.

### 1. Secure Dual-Engine (`Local Gemma 4` default + `DeepSeek` opt-in for public calls)
- Every session starts **100% local** using `gemma4:12b-it-qat` on a dedicated Ollama lane (`127.0.0.1:11435`) with full access to your local notes and `knowledge/confidencial/`.
- Need faster/deeper strategic synthesis on a **non-sensitive public call**? Click **Motor: Local** to opt into **DeepSeek (`deepseek-flash`)** for that single session:
  - `knowledge/confidencial/` is automatically isolated in a separate index (zero confidential snippets ever leave your Mac).
  - Spoken or pasted credentials are redacted automatically (`src/egress-guard.js`).
  - Custom local blocklist (`sensitive-guard.txt`) or any API timeout/401/429 fails over transparently to Local with honest badges (`Local (protegido)` / `Local (reserva)`).
  - Auto-resets to **Local** the moment capture stops.
  - Optional DeepSeek API key lives in **macOS Keychain** (`Deixa → Chave DeepSeek (Keychain)…`), never plaintext config.

### 2. Editable, Calibrated Radar + Live Steering (`Conduzir`)
- Set meeting **Theme**, **Goal**, and **Mode** (`Reunião` / `Cliente` / `Estudo`) directly inside the Radar.
- **Cold-start calibration:** instead of emitting shallow generic insights when context is sparse, the readiness pill (`Sem contexto` → `Parcial` → `Calibrado`) asks a non-blocking 1-click question to sharpen focus.
- **Full Radar control:** add, pin (`★`), resolve (`✓`), or dismiss (`×`) topics, decisions, commitments, open questions, risks, and live signals — dismissed items never reappear in future cycles.
- **Conduzir (Steering):** live tactical pulse, one surgical deepening question, one blind-spot question, and a bridge line anchored to the other side's own words.

### 3. Anchored Screenshots & Files with Offline Apple Vision OCR
- Paste a screenshot with `⌘V`, drag-and-drop onto the transcript (or onto a specific utterance), or click **+ Anexar** (`PNG`, `JPEG`, `WebP`, `PDF`, `MD`, `TXT`, `CSV`, `JSON`).
- Kept strictly in RAM (40 MB / 24 items cap) and extracted offline via Apple's native **Vision OCR** (PT-BR/EN) and **PDFKit** (`macos/ExtractTool.swift`).

### 4. Interactive Transcript Selection, 1-Click Actions & `⌘K` Search
- Click (`Shift+Click` for ranges) utterances and attachments, or highlight any phrase to trigger **Insight**, **Responder**, **Rebater objeção**, **Diagrama**, **Cartão**, **Pedir…**, or **Mandar para Agente** (Claude Code, Codex, or Antigravity with explicit egress preview).
- Unified `⌘K` search across Transcript, Answers, and Radar, speaker/attachment filter pills, and `+mm:ss` jump links.

### 5. Instant Pure-SVG Visuals & Clean Screen-Share Window
- Generate **Flowcharts**, **Sequence Diagrams**, **Comparison Tables**, **2×2 Matrices**, and **Phase Timelines** in zero-dependency pure SVG (strict XML escaping, dark & light themes from `DESIGN.md`).
- Open **Apresentar** for a clean stage modal, **Janela limpa** for a dedicated scriptless macOS window you can screen-share without leaking transcript or Radar notes, **Copiar PNG** (2×), **Baixar SVG**, or refine inline.

---

## Architecture

```mermaid
flowchart LR
  Audio["System Audio + Mic (ScreenCaptureKit)"] --> VAD["VAD + Echo Suppression"]
  VAD --> ASR["whisper-server (127.0.0.1)"]
  Audio --> Draft["Live draft (Apple SpeechAnalyzer, on-device, macOS 26+)"]
  Draft --> Runtime
  Attachments["Prints ⌘V / PDFs"] --> OCR["ExtractTool (Apple Vision + PDFKit)"]
  KB["Markdown / Obsidian Vault"] --> BM25["BM25 Local Index + Confidential Gate"]
  Vault["Whole Obsidian Vault (opt-in)"] --> FTS["SQLite FTS5 + local vectors (local model only)"]
  FTS --> Runtime
  ASR --> Runtime["Deixa Local Runtime (RAM-only)"]
  OCR --> Runtime
  BM25 --> Runtime
  Runtime --> Local["Ollama Dedicated Lane (Default, 100% Local)"]
  Runtime -. "Per-session opt-in + Egress Guard" .-> Remote["DeepSeek API (Public calls only)"]
  Runtime --> UI["WKWebView / Browser UI (127.0.0.1) + Clean SVG Stage Window"]
```

---

## Installation

### Option A — Homebrew Cask (Fastest, Apple Silicon, macOS 15+)

```bash
brew install --cask paulopierrondi/tap/deixa
```

Installs the Apple-notarized `Deixa.app` verified against `SHA256SUMS` from [GitHub Releases](https://github.com/paulopierrondi/deixa/releases).

### Option B — Signed & Notarized macOS DMG

Download directly from:
- **[GitHub Releases](https://github.com/paulopierrondi/deixa/releases)**
- **[pierrondi.dev/downloads/deixa](https://pierrondi.dev/downloads/deixa)**

Drag **Deixa.app** to `/Applications`, open it, and grant Microphone + Screen/Audio Recording when you first press **Start capture** (**Iniciar captura**) or turn on automatic capture.

> **10-second offline demo (zero Ollama needed):** open Deixa and click **Try sample call (offline, no Ollama needed)** to explore Transcript, `⌘K` search, Radar, Topic Cards, cited answers, Clean Window SVG diagrams, and Markdown export immediately in RAM.

> **Local LLM setup (recommended):** install [Ollama](https://ollama.com) and pull Gemma 4 once:
> ```bash
> ollama pull gemma4:12b-it-qat
> ```
>
> First time on Apple Silicon, or the local model is not answering? See [Ollama troubleshooting](docs/OLLAMA_TROUBLESHOOTING.md).

### Apple Silicon RAM & Zero-Ollama Guide

| Mac RAM | Recommended local setup | What works | Notes |
| --- | --- | --- | --- |
| **Any Apple Silicon (0 GB LLM / no Ollama)** | Install Deixa only (skip Ollama) | Live Whisper Large v3 Turbo transcription, Apple Vision OCR (`⌘V`), BM25 `⌘K` search over notes, 1-click offline sample call, Markdown export | Ideal for testing or pure local transcription + notes search |
| **8 GB** | `ollama pull llama3.1:8b` + the **Light mode** switch, or zero-Ollama | Full local transcription + fast local Q&A + OCR + BM25 | Leaves headroom alongside video call apps; `gemma4:12b-it-qat` (~7.7 GB) is tight on 8 GB |
| **16 GB** | Default `gemma4:12b-it-qat` (or **Light mode** under heavy browser load) | Full local copilot + Radar + Topic Cards + SVG diagrams | The model loads on first AI use and unloads after 10 idle minutes; one request at a time |
| **24 GB+** | Default `gemma4:12b-it-qat` (two parallel requests while Radar is on) | Full local copilot + Radar running in parallel (~1.6–2.4 s first-chunk latency) | Full headroom for calls, IDE, Whisper Turbo, and Gemma 4 together |

Deixa auto-detects **English (`en`)** and **Portuguese (`pt-BR`)** from macOS system language (`Locale.preferredLanguages`) and includes a live **`EN / PT`** switcher in the top bar (Whisper follows it: Portuguese is fixed with the Portuguese UI, `auto` with the English one).

### Option C — Build & Run from Source

Requires **macOS 15+ (Apple Silicon)**, **Node.js 22 LTS or 26+**, **Xcode Command Line Tools**, and **`whisper.cpp`** (`brew install whisper-cpp` or your own compiled `whisper-server`).

```bash
git clone https://github.com/paulopierrondi/deixa.git
cd deixa
./setup.sh        # Installs deps, builds Swift helpers, runs the full test suite
make model        # Downloads verified Whisper Large v3 Turbo (~1.6 GB)
make doctor       # Verifies local prerequisites (never captures audio)
make start        # Starts Deixa at http://127.0.0.1:5273
```

Optional DeepSeek Keychain setup (for public calls only):
```bash
DEEPSEEK_API_KEY="your-key" ./scripts/set-keychain-deepseek.sh
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘↵` / `Ctrl+↵` | Answer the last remote utterance (or selected context) |
| `/` | Jump straight to the Ask input (opens Answer tab in narrow windows) |
| `⌘K` / `Ctrl+K` | Unified search across Transcript, Answers, and Radar (`Enter` / `Shift+Enter` to step) |
| `?` | Open the keyboard shortcuts guide |
| `⌘1`–`⌘4` | Switch focused panel in narrow windows (`All`, `Turns`, `Answer`, `Radar`) |
| `Esc` | Dismiss popover → close search → clear selection → close modal |
| `⌘V` | Paste screenshot or file directly into the live conversation (offline Apple Vision OCR) |
| `Shift+Click` | Multi-select a range of visible transcript utterances |
| `⌘⇧A` | Open **Send to agent** (Claude Code / Codex / Antigravity) |

---

## Privacy & Security Model

- **Capture starts only by your choice:** automatic capture is **OFF** until you turn it on. If you do, Deixa remembers that choice on the next launch and records calls on its own, so tell the other participants. Automatic AI toggles start **OFF** on every launch.
- **Muting yourself in the call app does not mute Deixa.** Press **Stop capture** to keep a side conversation out of the transcript.
- **Local-only default (zero egress):** by default (`provider: ollama` on `127.0.0.1`), audio, Whisper transcription, Apple Vision OCR, BM25 knowledge retrieval, and LLM answers stay strictly on your Mac — **no meeting content leaves loopback**.
- **Ephemeral RAM-only meeting state — and every explicit disk write:** audio, transcripts, pasted screenshots, and visuals stay in memory and vanish when you reset the session or close the app. The **only** paths that write meeting-derived text to disk are explicit user actions:
  1. **Manual exports:** `Download minutes` (Markdown that includes the full transcript, saved via browser/WKWebView; `Copy minutes` puts the minutes on the clipboard without it, so the meeting still counts as unsaved) and `Save decisions to KB` (writes structured Markdown into your configured knowledge folder).
  2. **Explicit Agent Handoff (`⌘⇧A` / `Mandar para agente`, `src/agents.js`):** after you inspect the preview and explicitly approve sending meeting content, Deixa creates a `0700` folder (`agentes/<slug>` or `<workspace>/.deixa/<slug>` with `.gitignore` `*`) and writes `PEDIDO.md`, `PROMPT.txt`, optional `CONTEXTO.md` (only the sections you checked — `knowledge/confidencial/` items are omitted), and `abrir-agente.command`. **Retention:** these handoff files are **not deleted automatically** when the meeting session ends or the app closes; they stay on disk until you delete the folder.
- **Automatic redaction boundaries (`src/egress-guard.js`):** when you opt into remote mode (`DeepSeek`) or agent handoff, Deixa applies best-effort redaction for common credential patterns, spoken passwords, and valid mod-11 CPF/CNPJ numbers plus your local `sensitive-guard.txt` blocklist. Automatic redaction is a **defense-in-depth safety net, not a guarantee** — never enable remote mode or cloud agents on regulated or confidential meetings.
- **Whole-vault index (opt-in) is the only derived file Deixa keeps on its own:** when you set `vaultIndex.root`, Deixa writes `vault-index.sqlite` (`0600`, in `~/Library/Application Support/Meetly/`) with chunks of your notes and their vectors, skipping chunks that look like credentials. It never contains audio or meeting transcripts. Delete the file to remove it; remove `vaultIndex` to stop it.
- **Strict loopback HTTP/SSE:** local server binds strictly to `127.0.0.1` with `HttpOnly` per-session token cookies, same-origin enforcement, and strict CSP (`script-src 'self'`).
- **Confidential boundary enforced in code:** see [SECURITY.md](SECURITY.md) and [knowledge/confidencial/README.md](knowledge/confidencial/README.md).

---

## Verification & Development

```bash
npm test              # 823+ unit & integration tests (node:test, Node 22 LTS & 26+)
npm run release:check # Validates manifest alignment and public-content rules
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [DESIGN.md](DESIGN.md), and [CLAUDE.md](CLAUDE.md) before opening a pull request.

---

## Author & License

Built by **[Paulo Pierrondi](https://pierrondi.dev)** — applied AI systems & local-first developer tools.

Licensed under the **[MIT License](LICENSE)**. Third-party native notices live in [`licenses/`](licenses/) and [`models/WHISPER-LICENSE.txt`](models/WHISPER-LICENSE.txt).
