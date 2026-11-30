# Security Policy

## Local Credentials & API Keys

- **Zero Bundled Keys:** Prebuilt `Shaila.exe` and `Shaila-Setup-*.exe` binaries contain **zero API keys**, tokens, or personal credentials.
- **Local Key Storage:** Your Gemini API key or OpenAI-compatible API key is entered in the in-app **Settings** panel (or inherited from your own OS `GEMINI_API_KEY` / `OPENAI_API_KEY` environment variable) and stored strictly locally in `%APPDATA%\Shaila\shaila-settings.json`.
- **Telegram Bridge Isolation:** When configuring [Reach](https://github.com/Amanuel-Tesfaye-R/reach), your `botToken` and `allowedChatId` remain inside your local `config.json` and are never transmitted outside your machine and Telegram's Bot API.

## Reporting Vulnerabilities

Please open a private security advisory on GitHub instead of posting live credentials or exploits in public issues.
