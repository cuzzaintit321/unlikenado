# Contributing to UnlikeNado

Thank you for your interest in improving UnlikeNado. Please review the [LICENSE](LICENSE) notice and [SECURITY.md](SECURITY.md) before contributing.

## Runtime & Packaging Constraints

- **Dependency-free extension runtime**: All extension files (`common.js`, `presets.js`, `worker.js`, `activity.js`, `panel.html`, `panel.css`, `panel.js`, `manifest.json`) must remain plain, build-free Manifest V3 assets.
- **Keep the extension root clean**: Do **not** commit `node_modules/` or build artifacts in the repository root, because users load the repository directory directly into Chrome via **Load unpacked**.

## Local Verification

Requires Node.js 20 or newer. Run all checks from the repository root before submitting a pull request:

```sh
# 1. Syntax check all JavaScript files
for f in *.js tests/*.cjs; do node --check "$f"; done

# 2. Run core calendar and URL logic checks
node tests/logic.cjs

# 3. Run unit and integration test suite
node --test tests/*.test.cjs
```

### Optional Browser Smoke Test

To run [`tests/browser.cjs`](tests/browser.cjs) without leaving `node_modules/` in the extension folder, install Playwright in a temporary directory:

```sh
mkdir -p /tmp/pw
npm install --prefix /tmp/pw --no-save playwright
/tmp/pw/node_modules/.bin/playwright install chromium
NODE_PATH=/tmp/pw/node_modules node tests/browser.cjs
```

You can also pass `CHROME_BIN=/path/to/chromium` to use an existing Chromium binary, or `PREVIEW=preview.png` (outside tracked commits) to capture a popup screenshot.

## Pull Request Guidelines

1. Keep changes focused, minimal, and well-tested.
2. Add or update tests in `tests/` for any bug fix or behavioral change.
3. Preserve all existing security, accessibility, and privacy invariants (`script-src 'self'; object-src 'none';`, zero `innerHTML`, sender/payload validation).
4. Ensure all CI checks in [`.github/workflows/checks.yml`](.github/workflows/checks.yml) pass.
