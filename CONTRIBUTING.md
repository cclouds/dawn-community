# Contributing to Dawn Community

Thank you for considering contributing to Dawn Community!

## Design Principles

- **Local-first & transparent**: User data stays on the local machine (`~/Library/Application Support/Dawn Community/`), and credentials are stored in macOS Keychain.
- **Minimal runtime dependencies**: Runtime relies on macOS system frameworks (Swift) and Node.js 22.19+ standard library (`node:sqlite`, `node:http`, `node:child_process`). Avoid adding heavy runtime npm dependencies.
- **Explicit user authorization**: Sensitive actions (running CLI agents, sending PR diffs to models, posting GitHub comments, running scheduled tasks) are governed by user-configured policies.

## Local Development

Requirements: macOS 13+, Xcode Command Line Tools, Git, and Node.js 22.19+.

```sh
npm ci
npm run web      # Run local web UI in your browser for fast iteration
npm start        # Build and launch build/Dawn Community.app
```

To test without touching your personal data, set `COMMUNITY_HOME`:

```sh
COMMUNITY_HOME=/tmp/dawn-dev npm run web
```

## Verification Before Opening a PR

Run the full local verification suite:

```sh
npm test
npm run build
npx playwright install chromium
npm run ui
```

If you change user-facing behavior, update [docs/features.md](docs/features.md) with the new flow and verification notes.

## Release Packaging

To build a portable `.dmg` with a bundled Node.js runtime locally:

```sh
npm run release
```

Outputs are written to `build/release/` (including `.dmg`, `SHA256SUMS-<arch>.txt`, and `dawn-community.rb`).
