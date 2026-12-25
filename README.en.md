# Dawn Community

[简体中文](README.md) | English

A local-first macOS personal and developer assistant. Swift powers the native desktop shell, menu bar residency, Keychain integration, and system proxy transport, while the Node.js 22 standard library handles chat, memory, todos, schedules, isolated CLI agent runs, and GitHub workflows — with zero heavy runtime dependencies and all data kept on your machine.

![Dawn Community Preview](docs/preview.png)

## Highlights

- **Multi-Model Streaming Chat**: Presets for OpenAI, Gemini, DashScope, DeepSeek, LM Studio, and local OpenAI-compatible servers; independent threads, global & per-chat system prompts, per-chat model selection, reply regeneration, Markdown export, single-turn image/text attachments, diagnostics, and opt-in fallback models.
- **Memory, Todos & Natural-Language Schedules**: Relevance-based memory recall with pinning/toggling, smart todo priority recommendations, and local natural-language scheduling (`daily 09:00 read`, `weekdays 09:00 standup`, `monthly 15 10:00 report`, `in 10 minutes rest`) with run history, interruption recovery, and retry.
- **Isolated CLI Agent Jobs**: Built-in support for `codex`, `claude`, and `gemini` plus **custom local CLI agents** (e.g. OpenCode, Aider) configured in Settings; branch selection, concurrency queueing, multi-round revisions, per-file diffs, **`.patch` export**, approval-gated **safe import into a new local branch**, and one-click finished copy cleanup.
- **GitHub Collaboration**: Multi-repo manual or scheduled background PR/Issue sync, Issue watching routed to Main chat with notifications, risk-focused PR review drafts, and PR head verification before posting comments.
- **Native macOS Residency & Local Data Center**: Menu bar quick input (`⌃⌥D`), Launch at Login, wake-from-sleep schedule check, privacy-preserving notifications, SQLite + FTS5 search, macOS Keychain credentials, daily backups, restore preview, and history cleanup.

## Installation

Requires **macOS 13 (Ventura) or later**.

### Option 1: GitHub Releases DMG (Recommended, Bundled Node 22)

Download the `.dmg` for your architecture (`arm64` for Apple Silicon, `x86_64` for Intel) from [GitHub Releases](https://github.com/cclouds/dawn-community/releases), verify it against `SHA256SUMS.txt`, and drag `Dawn Community.app` into Applications. No pre-installed Node.js or Xcode Command Line Tools required.

> Note: Community builds are ad-hoc signed rather than Apple Developer notarized. If macOS blocks the first launch, allow it in **System Settings → Privacy & Security**, or run `xattr -dr com.apple.quarantine "/Applications/Dawn Community.app"`.

### Option 2: Homebrew Cask

```sh
brew install --cask cclouds/tap/dawn-community
```

### Option 3: Build from Source

Requires macOS 13+, Xcode Command Line Tools, Git, and Node.js 22.19+:

```sh
npm ci
npm start
```

Run `npm run web` to develop against the browser UI directly (do not share the temporary URL; it includes a session token). Run `npm run release` to build a portable bundled-Node `.dmg`.

## Quick Start

1. On first launch, create a local todo directly or click **Connect Model** to configure your provider, model ID, and API key, then test the connection in **Settings**.
2. Closing the window keeps Dawn Community running in the background. Reopen from the Dock or sunrise menu bar icon, enable **Launch at Login** or **Desktop notifications** from the menu bar, and quit with `⌘Q`.
3. Each model can use direct connection, macOS system proxy, HTTP proxy, or SOCKS5 proxy independently.

## Local CLI Agents

Dawn Community detects `codex`, `claude`, and `gemini` from your `PATH`, or from an optional project-local install (authenticate each CLI separately):

```sh
npm install --prefix .tools @openai/codex @anthropic-ai/claude-code @google/gemini-cli
npm start
```

> Only run agents on trusted repositories. Cloned copies isolate the working directory only; CLIs inherit your macOS user permissions and network configuration.

## Local Data & Privacy

- Data directory: `~/Library/Application Support/Dawn Community/` (override with `COMMUNITY_HOME`).
- Credentials: Model API keys and GitHub tokens are stored in macOS Keychain, excluded from SQLite and exported backups.
- Storage & backups: `community.sqlite` uses `0600` permissions (unencrypted), and JSON backups are plaintext. See [SECURITY.md](SECURITY.md) for full details.

## Verification & Docs

```sh
npm ci
npx playwright install chromium
npm run build
npm test
npm run ui
LIVE_GITHUB=1 npm run ui
```

- Feature map & verification guide: [docs/features.md](docs/features.md)
- Release history: [CHANGELOG.md](CHANGELOG.md)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- License: [MIT License](LICENSE)
