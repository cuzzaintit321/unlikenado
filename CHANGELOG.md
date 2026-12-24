# Changelog

All notable changes to UnlikeNado are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- Added explicit Manifest V3 `content_security_policy` (`script-src 'self'; object-src 'none';`) in `manifest.json`.
- Hardened `profile()` in `common.js` against path traversal (`..`, `.`), percent-encoded path segments, backslashes, explicit ports, embedded URL credentials, hash fragments, and duplicate `category_key` parameters.
- Enforced strict string/date/time validation in `common.js` (`day`, `noon`, `fmt`, `distance`, `nextRun`, `target`, `yesterday`) so malformed inputs throw instead of silently returning `NaN` or invalid URLs.
- Added extension sender ID verification (`chrome.runtime.id`), sender URL checks, allowlisted message types, strict payload string checks, and safe integer bounds (`0..10000`) for `count` in `worker.js`.
- Added [`SECURITY.md`](SECURITY.md).

### Reliability & Accessibility

- Fixed `launch()` in `worker.js` to clean up tabs/session state and transition to `paused` if `chrome.storage.session.set` or `chrome.tabs.update` fails.
- Guarded against `NaN` in `elapsed`, `started`, `seen`, batch counters, and watchdog checks in `worker.js`.
- Guarded `!tab?.url`, missing saved job, and invalid `time`/`from`/`to` inputs in `panel.js` `review()`, and clamped progress percentages (`0..100`) and `days <= 0` / `NaN` edge cases in `render()`.
- Added `Number.isNaN` and calendar rollover validation for parsed Facebook activity dates in `activity.js`.
- Added viewport metadata, explicit `type="button"`, accessible `<progress>`/`<dialog>` labels, `:focus-visible` outlines, and `prefers-reduced-motion` support in `panel.html` and `panel.css`.

### Testing, CI & Documentation

- Added comprehensive `node:test` suites ([`tests/worker.test.cjs`](tests/worker.test.cjs) and [`tests/panel-activity.test.cjs`](tests/panel-activity.test.cjs)) covering `manifest.json`, `common.js`, `worker.js`, `panel.js`, `activity.js`, and HTML/CSS security/accessibility checks.
- Added [`.github/workflows/checks.yml`](.github/workflows/checks.yml) for Node 20 & 22 checks and offline Playwright browser smoke testing.
- Added [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`CONTRIBUTING.md`](CONTRIBUTING.md), [`.gitignore`](.gitignore), and updated [`README.md`](README.md).

## [1.0.0] - 2026-12-22

### Added

- Initial Manifest V3 Chrome extension for date-scoped Facebook Likes and reactions cleanup, progress estimation, password prompt pausing, local run history, and optional daily scheduling.
- Offline logic test ([`tests/logic.cjs`](tests/logic.cjs)) and Playwright browser fixture test ([`tests/browser.cjs`](tests/browser.cjs)).
- Established proprietary [`LICENSE`](LICENSE) notice.
