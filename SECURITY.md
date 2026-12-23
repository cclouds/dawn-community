# Security Policy

## Security Model & Boundaries

Dawn Community is a local-first macOS desktop application. Please keep the following boundaries in mind:

- **Credentials**: Model API keys and GitHub tokens are stored in the local macOS Keychain, not in `community.sqlite` or exported backups.
- **Local Database & Backups**: `~/Library/Application Support/Dawn Community/community.sqlite` is created with `0600` permissions and is **not encrypted**. Exported JSON backups are plaintext and may contain sensitive conversation or code content.
- **CLI Agent Execution**: Agent jobs clone the selected local repository's `HEAD` into `jobs/` and remove `origin`, isolating the working directory only. The invoked CLI (`codex`, `claude`, `gemini`) still runs with your current macOS user permissions and its own authentication/network configuration. Only dispatch jobs on trusted repositories.
- **Local HTTP Server**: The local backend binds exclusively to `127.0.0.1` on an ephemeral port and requires a per-session random Bearer token plus strict `Host`/`Origin` and CSP headers.
- **Ad-hoc Signed Releases**: Community DMG builds are currently ad-hoc signed (`codesign --sign -`) rather than Apple Developer notarized. Verify the downloaded `.dmg` against `SHA256SUMS.txt` on the GitHub Release page before launching.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through GitHub Security Advisories on this repository, including:
- Affected version and macOS version
- Minimal reproduction steps or proof of concept
- Potential impact

We will acknowledge reports promptly and coordinate a fix before public disclosure.
