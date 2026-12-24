# UnlikeNado Architecture

UnlikeNado is a dependency-free Chrome Manifest V3 extension that isolates UI control, background orchestration, and page interaction across separate MV3 execution contexts.

## Component Overview

```mermaid
flowchart LR
  Panel["Popup UI (panel.html / panel.js / presets.js)"] -->|"chrome.runtime.sendMessage (extension page)"| Worker["Service Worker (worker.js)"]
  Worker -->|"chrome.tabs.create / update"| Tab["Dedicated Activity Tab (facebook.com/*/allactivity)"]
  Tab -->|"Isolated World Content Script (common.js + activity.js)"| Worker
  Worker <-->|"Job, daily schedule, history"| Local["chrome.storage.local"]
  Worker <-->|"Active run token"| Session["chrome.storage.session"]
  Alarms["chrome.alarms (watch + daily)"] --> Worker
```

### Runtime Modules

| File | Context | Responsibility |
| --- | --- | --- |
| [`manifest.json`](../manifest.json) | Extension Manifest | Declares MV3 permissions (`storage`, `alarms`, `notifications`, `activeTab`), strict CSP (`script-src 'self'; object-src 'none';`), popup, worker, and Activity Log content-script scope. |
| [`common.js`](../common.js) | Shared (SW, Popup, Content) | Strict Facebook Activity Log URL normalization (`profile`, `target`, `matches`), local-noon calendar date parsing/formatting (`day`, `noon`, `fmt`, `distance`, `yesterday`), schedule calculation (`nextRun`), and job state predicates (`live`, `resumable`). |
| [`worker.js`](../worker.js) | MV3 Service Worker | Serialized state machine (`serial`), sender/payload validation, tab ownership (`tab.id`, `documentId`, `frameId === 0`, `session.run`), batch reservation (`reserve`/`submitted`), watchdog (`watch`), and daily alarm (`daily`). |
| [`activity.js`](../activity.js) | Isolated Content Script | Reads visible Activity Log UI state, validates displayed date filters and English date labels, detects password/restriction prompts, selects all loaded reactions, and submits the confirmation dialog. |
| [`panel.html`](../panel.html) / [`panel.css`](../panel.css) / [`panel.js`](../panel.js) | Extension Popup | Operator controls (`start`, `pause`, `resume`, `stop`, `focus`, `daily`), explicit confirmation modal (`<dialog>`), safe `textContent` rendering, progress/ETA meter, and recent run history. |
| [`presets.js`](../presets.js) | Extension Popup | Optional local date range presets (`Yesterday`, `This year`). |

## Trust Boundaries & Security Controls

1. **Extension Page CSP**: `manifest.json` sets `"content_security_policy": { "extension_pages": "script-src 'self'; object-src 'none';" }` and all popup rendering uses `textContent` / `createElement` (zero `innerHTML`).
2. **Sender Verification**: `worker.js` checks `chrome.runtime.id` (rejecting messages from other extensions), requires a non-empty string `s.url`, and routes panel commands strictly from `chrome.runtime.getURL('')` while content-script messages require `s.tab` and non-extension `s.url`.
3. **Tab & Document Binding**: Only a tab launched by `worker.js` with matching `job.tab`, `frameId === 0`, matching `chrome.storage.session.run`, matching `documentId`, and matching `matches(job, s.url)` can send automation updates.
4. **Input & Payload Validation**:
   - `profile(raw)` restricts origins to `https://www.facebook.com` and `https://facebook.com`, rejects credentials, explicit ports, hash fragments, backslashes, `..`, percent-encoded path segments, and duplicate `category_key` parameters.
   - `worker.js` validates `m` is a non-array object with an allowlisted `m.type`, string types for `from`, `to`, `time`, `note`, `key`, `date`, and `url`, and safe integer bounds (`0..10000`) for `m.count`.
   - `activity.js` rejects `NaN` or calendar-rollover dates (such as `"February 30, 2024"`).
5. **Failure & Lifecycle Recovery**:
   - All worker transitions are serialized through `serial()`.
   - If `chrome.storage.session.set` or `chrome.tabs.update` fails during `launch()`, the orphaned tab is closed best-effort and the job transitions cleanly to `paused` instead of remaining stuck in `running`.
   - Tab closure, browser restart (mismatched `session.run`), stale heartbeat (`watch` alarm > 5 minutes), Facebook password challenges, and unchanged first-row hashes pause the job for operator review.
