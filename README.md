# Shaila AI Harness

![Shaila AI Harness](.github/social-preview.png)

[![CI](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/actions/workflows/ci.yml/badge.svg)](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-ff5a1f.svg)](LICENSE)
[![Live Website](https://img.shields.io/badge/Website-shaila--ai.pages.dev-ff5a1f?style=for-the-badge)](https://shaila-ai.pages.dev)
[![Download Installer](https://img.shields.io/badge/Download-Windows%20Installer%20(.exe)-ff5a1f?style=for-the-badge&logo=windows)](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/releases/download/v0.1.0/Shaila-Setup-0.1.0.exe)
[![Download Portable](https://img.shields.io/badge/Download-Portable%20(.zip)-18181b?style=for-the-badge)](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/releases/download/v0.1.0/Shaila-0.1.0-win-x64.zip)

> **Official Site & Direct Windows Downloads:**
> - **Official Website:** [https://shaila-ai.pages.dev](https://shaila-ai.pages.dev)
> - **Windows Installer:** [Shaila-Setup-0.1.0.exe](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/releases/download/v0.1.0/Shaila-Setup-0.1.0.exe) *(installs desktop & Start Menu shortcuts automatically)*
> - **Portable Build:** [Shaila-0.1.0-win-x64.zip](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/releases/download/v0.1.0/Shaila-0.1.0-win-x64.zip) *(unzip anywhere and double-click `Shaila.exe`)*

**Standalone AI coding desktop IDE powered by `dsh-core-engine`, Google Gemini Native + Live Voice Calls, OpenAI-compatible models, and integrated Reach Telegram Bridge management.**

No CLI wrappers required: the Cordis plugin kernel, `AgentLoop`, `SessionStore`, workspace tools, and LLM adapters run natively inside Electron's main process.

---

## Screenshots

### Pure Black & Burnt Orange (Default Dark IDE + 3D Audio-Reactive Orb)
![Shaila Dark Mode](docs/screenshots/dark-home.png)

### Crisp White & Burnt Orange (Light IDE)
![Shaila Light Mode](docs/screenshots/light-home.png)

### Inline Gemini Live Call & Reach Telegram Bridge Manager
![Live Call and Bridge Manager](docs/screenshots/live-call-bridge.png)

---

## Key Capabilities

- **In-Process Agent Runtime (`dsh-core-engine`):** Boots the MIT-licensed Cordis runtime, `AgentLoop`, `SessionStore`, `SessionProjection`, and native workspace tools (`list_dir`, `read_file`, `write_file`, `run_command`) over Electron IPC with persistent JSON session logs.
- **Multi-Pane IDE Cockpit:** Resizable left Explorer & Sessions sidebar, center rounded conversation sheet with interactive file tool cards, and right Inspector (`Editor` with live save, integrated PowerShell `Terminal`, `Bridge` manager, and `Plugins` view).
- **Gemini Live Voice Calls (`BidiGenerateContent`):** Click **Call** right beside the prompt Send button to launch full-duplex `16kHz` PCM capture and `24kHz` gapless audio playback with instant barge-in interruption, live captions, model switching (`gemini-2.5-flash-native-audio-latest`, `gemini-3.8-live`), and a `12,288`-particle 3D orb that vibrates to both your microphone input and Shaila's spoken audio.
- **Dual Theme System:** Instant toggle between **White & Orange** (`#FAF8F6` / `#FFFFFF`) and **Pure Black & Orange** (`#000000` / `#050506`) with `#FF5A1F` accents.
- **Reach Telegram Bridge Manager:** Manage [Reach](https://github.com/Amanuel-Tesfaye-R/reach) right from the **Bridge** tab (Start, Stop, Restart, Windows login auto-start, live `bridge.log` tail, config & reminders editor, plus 1-click repository clone for fresh installs).

---

## Quickstart & Where API Keys Come From

### Option 1: Install Windows `.exe` (No Prerequisites)

1. Download **`Shaila-Setup-0.1.0.exe`** from [GitHub Releases](https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness/releases) and run the installer.
2. Launch **Shaila** from your Desktop or Start Menu shortcut.
3. **API Key Setup:** Prebuilt releases ship with **zero bundled API keys**. On first launch:
   - Get a free or paid key from [Google AI Studio](https://aistudio.google.com/apikey) (for Gemini + Live Voice Calls), or use a DeepSeek / OpenAI / local Ollama endpoint.
   - Click the **Settings** gear icon (it opens automatically if no key is detected), paste your key, and save.
   - Keys are saved strictly locally on your PC in `%APPDATA%\Shaila\shaila-settings.json` (or automatically read from your own `GEMINI_API_KEY` / `OPENAI_API_KEY` OS environment variable).

### Option 2: Optional Telegram Bridge Setup

1. Open the **Bridge** tab inside Shaila (or use the **Shaila Telegram Bridge** Start Menu shortcut created by the installer).
2. If you haven't set up [Reach](https://github.com/Amanuel-Tesfaye-R/reach) yet, click **Clone & Install** with the pre-filled repository URL (`https://github.com/Amanuel-Tesfaye-R/reach.git`), paste your `@BotFather` token and chat ID in **Config**, and toggle **Auto-Start On**.

### Option 3: Build From Source

```bash
git clone https://github.com/Amanuel-Tesfaye-R/shaila-ai-harness.git
cd shaila-ai-harness/desktop

pnpm install
pnpm run typecheck
npm run build
npm run pack:exe
```

Packaged outputs are written to `desktop/release/win-unpacked/Shaila.exe` and `desktop/release/Shaila-Setup-0.1.0.exe`.

---

## Architecture

```mermaid
flowchart LR
    UI["React + Tailwind Renderer\n(White/Black IDE, 3D Orb, Editor, Terminal)"] -->|Electron IPC| Main["Electron Main Process"]
    Main --> Engine["dsh-core-engine\n(Cordis, AgentLoop, SessionStore, Tools)"]
    Main --> Adapters["GeminiAdapter & OpenAI Adapter"]
    Main --> BridgeMgr["Reach Telegram Bridge Manager"]
    UI -->|BidiGenerateContent WebSocket| Live["Google Gemini Live Audio API"]
```

### Repository Layout

```
shaila-ai-harness/
├── desktop/                # Electron + React 19 + Tailwind v4 desktop IDE & NSIS installer
├── dsh-core-engine/        # Extracted MIT core agent loop, Cordis runtime, & session layers
├── Shaila/                 # Customizable local persona templates (IDENTITY.md, SOUL.md, USER.md)
├── docs/screenshots/       # Showcase captures
├── SECURITY.md             # Credential & local storage guarantees
└── LICENSE                 # MIT License
```

---

## Ecosystem

- **[Reach](https://github.com/Amanuel-Tesfaye-R/reach):** 24/7 Telegram bridge companion supported natively by Shaila's **Bridge** panel.
- **[Swappable Agent Framework](https://github.com/Amanuel-Tesfaye-R/swappable-agent-framework):** Architecture specs for decoupling persistent agent identity from foundation LLM providers.

---

## License

Copyright (c) 2026 **Amanuel Tesfaye**.  
Open-source software distributed under the [MIT License](LICENSE). See [THIRD_PARTY_NOTICES.md](dsh-core-engine/THIRD_PARTY_NOTICES.md) for upstream MIT notices from `dsh-core-engine`.
