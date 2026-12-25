# Changelog

All notable changes to Dawn Community are documented in this file.

## V0.17.0 (2026-12-25)

- **Custom CLI Agents**: Configure arbitrary local CLI coding agents (e.g. OpenCode, Aider, Qwen Code) in Settings → Agent CLI with command/path and per-line argument templates supporting `{prompt}` (executed directly without a shell).
- **Confirmation-Based Memory Suggestions**: Locally detects preference and project-context statements in chat (zh/en, zero extra LLM calls) and surfaces one-click **Save / Dismiss** memory suggestion cards without silently writing to memory.
- **In-App Update Check**: Added **About & Updates** in Settings displaying the current version dynamically from `package.json` and checking GitHub Releases for newer versions with direct download link and Homebrew upgrade command.

## V0.16.0 (2026-12-24)

- **System Prompts & Per-Thread Model Memory**: Added global default system prompt in Settings plus per-chat system prompt overrides and per-chat model selection (with backup/restore support).
- **Regenerate & Markdown Export**: Added one-click **Regenerate** on the latest assistant reply and **Export** to save any chat as Markdown (`.md`).
- **Weekday & Monthly Schedules**: Extended schedule recurrence and natural-language parsing to support **Weekdays (Mon–Fri)** (`工作日 09:00 站会` / `weekdays 09:00 standup`) and **Monthly** (`每月15日 10:00 报销` / `monthly 15 10:00 report`) without month-end date drift.
- **GitHub Background Auto-Sync**: Added configurable background sync interval (Off / 15 / 30 / 60 min) in Settings; watched Issue updates are pushed to Main chat with desktop notifications.
- **Release Hardening**: Added retry logic around `hdiutil create` in `scripts/release.sh` to guard against transient macOS CI `Resource busy` errors.

## V0.15.0 (2026-12-24)

- **Agent Job Handoff**: Added **Export patch** (full binary-safe `.patch` download + ready-to-run `git apply` command) and **Import to branch** (policy-approved safe import into a new local branch such as `dawn/job-xxxx` via Git plumbing without modifying the source repo's current branch or working tree).
- **Source Branch Selection & Concurrency Queue**: Dispatching a job now supports choosing an optional source branch (instead of always cloning `HEAD`), and concurrent CLI runs are capped (default 2) with FIFO queueing and cancel support for queued tasks.
- **Jobs Disk Governance**: Settings → Data Management now displays `jobs/` directory count and disk usage, and supports one-click cleanup of finished (`done`/`cancelled`/`failed`/`interrupted`) working copies while preserving task summaries, diffs, and active/review copies.

## V0.14.0 (2026-12-23)

- **Portable macOS Distribution**: Support bundling Node.js 22 directly inside `Dawn Community.app` (`BUNDLE_NODE=1` / `npm run release`), producing a drag-to-Applications `.dmg`, `SHA256SUMS`, and a rendered Homebrew Cask (`dawn-community.rb`).
- **Dynamic Runtime Detection**: `Desktop.swift` resolves bundled Node, `DAWN_NODE`, build-time runtime, Homebrew, Volta, mise/asdf, nvm, fnm, and `PATH` in order, verifying Node `>= 22.19` with bilingual guidance on mismatch.
- **Native macOS Residency**: Added **Launch at Login** (`SMAppService.mainApp`) in the menu bar with zh/en localization, plus `NSWorkspace.didWakeNotification` wake-from-sleep trigger so missed schedules are checked immediately on wake.
- **Open-Source Infrastructure**: Added MIT `LICENSE`, GitHub Actions CI & Release workflows (`.github/workflows/ci.yml`, `release.yml`), `CONTRIBUTING.md`, `SECURITY.md`, Issue/PR templates, `README.en.md`, and `CHANGELOG.md`.

## V0.13.5

- Added **Data Management** under Settings → Backup & Restore: database/backup/legacy JSON size overview, opt-in daily backups (retaining 7 local days), restore preview, manual backup management, and old message cleanup (30/90/365 days) with `before-cleanup.json`.

## V0.13.4

- Improved natural-language time and priority parsing, persisted per-schedule run history (latest 30 attempts), automatic recovery for interrupted local reminders, and 1-minute retry after transient pre-first-token model failures.

## V0.13.3

- Migrated model API keys and GitHub tokens into macOS Keychain, and added credential redaction to agent execution logs and errors.

## V0.13.2

- Added 50-message pagination, incremental streaming updates, on-demand task log/diff loading, and SQLite FTS5 trigram full-text search.

## V0.13.1

- Migrated community data into SQLite (`community.sqlite`) with transactional import from legacy `community.json` and separate tables for messages and jobs.

## V0.12

- Added Simplified Chinese / English UI switching, first-run onboarding, and local JSON backup/restore (up to 128 MiB) with `before-restore.json`.

## V0.11

- Added relevance-based memory recall, pinning/disabling, todo priority recommendations, and natural-language schedule parsing with preview.

## V0.10

- Added multi-repo GitHub sync, local repo removal, Issue watching with updates routed to Main chat, and risk-focused PR review drafts.

## V0.9

- Added multi-round revision on existing agent job copies, per-file cumulative diffs, and acceptance receipts sent to Main chat.

## V0.8

- Added macOS background residency, menu bar quick input, global hotkey (`⌃⌥D`), and privacy-preserving desktop notifications.

## V0.7

- Added model presets (OpenAI, Gemini, DashScope/百炼, DeepSeek, LM Studio, local compatible), connection diagnostics, usage statistics, and opt-in fallback models.

## V0.6

- Added independent chat threads, full-text message search, and single-turn image/text attachments.

## V0.5

- Added local Markdown rendering, fenced code highlighting, and system/light/dark themes.

## V0.1–V0.4

- Initial release with streaming chat, long-term memory, todos, local schedules, isolated CLI agent execution (`codex`, `claude`, `gemini`), and GitHub PR/Issue sync and review comments.
