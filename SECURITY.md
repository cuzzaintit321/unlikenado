# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |

## Security Model

UnlikeNado operates strictly inside the user's local Chrome browser:

- **Zero external servers or telemetry**: No analytics, remote scripts, API tokens, or cloud storage.
- **Minimal Manifest V3 permissions**: Requests only `storage`, `alarms`, `notifications`, and `activeTab`, with content scripts scoped to `https://www.facebook.com/*/allactivity*` and `https://facebook.com/*/allactivity*`.
- **Strict Content Security Policy**: `extension_pages` enforces `script-src 'self'; object-src 'none';` and the popup uses `textContent` / DOM node construction without `innerHTML`.
- **Origin, Path, and Sender Isolation**: The service worker verifies extension sender IDs, binds execution to the launched tab (`tab.id`, `documentId`, `frameId === 0`, and `chrome.storage.session.run`), and validates all incoming message payloads and Facebook Activity Log URLs.
- **No Credential Capture**: Password verification prompts pause automation for manual completion inside Facebook; password inputs are never read or stored.

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities.

Instead, report security issues privately through GitHub's **Report a vulnerability** (Private Vulnerability Reporting) feature on this repository or via the contact details at <https://jasonpauledwards.com/>.

Please include:

- A clear description of the issue and affected file(s)
- Minimal reproduction steps or proof-of-concept
- Potential security impact and suggested remediation, if known
