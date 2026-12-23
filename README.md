![UnlikeNado — Facebook reaction cleanup for Chrome](assets/unlikenado.webp)

# UnlikeNado

A local Chrome Manifest V3 extension for removing Facebook likes and reactions from an explicit date range. It works through the English desktop Activity Log in a dedicated tab. No build step, API keys, external services or cloud storage.

**Removal is permanent.** Start with one day you actually want to clear. Stop any old console automation before starting. Do not use multiple copies on overlapping dates.

## Engineering overview

A local browser extension with separate controls, background coordination and page interaction logic. Explicit date intervals and progress feedback help an operator bound a permanent cleanup operation; changes to Facebook's Activity Log can affect automation behavior.

**Source map**

- [`manifest.json`](manifest.json) — Manifest V3 capabilities.
- [`panel.js`](panel.js) — Operator controls.
- [`worker.js`](worker.js) — Background coordination.
- [`activity.js`](activity.js) — Activity Log interaction.
- [`tests`](tests) — Fixtures and behavior tests.

## Install

1. Extract the ZIP to a folder you will keep. If using GitHub, download the repository ZIP and extract it.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the folder containing **manifest.json**.
3. Pin UnlikeNado. Sign in to Facebook. Open your personal profile's **Activity log → Comments and reactions → Likes and reactions**. The address must end in a profile-specific `/allactivity` path with `category_key=LIKEDPOSTS`.
4. Open the extension on that page. Choose the dates, click **Review cleanup**, check the profile identifier and dates and confirm. Keep the new tab open. The popup can be closed.

## What the controls mean

- **View tab** opens the activity tab. Verify the displayed filters. **Pause** stops new actions. **Stop** ends the run. Neither can retract a click already sent.
- **Resume** starts a new tab for the saved range, keeping counters. Inspect any outstanding dialog or last batch first. Confirming resume allows the first batch to be tried again. Close any old idle tab when finished.
- The extension waits eight seconds after the selection clears, then reloads after each batch. A 90-second processing timeout triggers a refresh if no dialog blocks it. An unchanged first reaction pauses the job. A changed row is evidence of movement, not proof of removal.
- Password prompts pause automation for manual verification in Facebook. No password values are read. Browser or OS settings can silence notifications. If a tab closes, stalls, or the browser restarts, inspect the last batch and resume from the panel. Keep Chrome running and the computer awake.
- **Submitted** counts visible selection totals at the point of confirmation. A plus sign means some counts were unavailable. The calendar bar tracks dates traversed. ETA extrapolates from the observed date movement after at least two batches. Different activity levels can skew it. The last 30 stopped or completed runs are listed locally.
- **Daily cleanup** is off initially. Enable on one computer from Likes and reactions and confirm the profile. It targets the previous local calendar day at the selected time (default 2 AM), not a rolling 24 hours. It skips active or paused jobs. Alarms may be delayed or missed during sleep or browser shutdown. There is no backlog replay. Turn it off separately from stopping an individual run.

## Limits and privacy

The extension checks the profile path, LIKEDPOSTS category, local-noon date parameters and English date labels. Use the same local time zone as Facebook. Unsupported layouts, missing dates, login challenges, errors and repeated rows can require review. A temporary empty list can resemble completion. Verify the final range in Facebook. The extension cannot coordinate separate computers. Facebook can change its UI or limit automated activity. Respect restrictions and applicable terms.

Chrome gives the extension access to matching Facebook Activity Log pages and the current tab when opened. The assigned tab is checked against session state before running. Local extension storage holds the profile path, date range, aggregate counts, a hash of the first row for progress checking, status and schedule. No password, raw post text, messages or tokens are saved. Removing the extension clears its local settings. No analytics or remote code.

## Development

Source is plain JavaScript. Optional presets are in presets.js. Run from the extension root with Node 20+.

```sh
node tests/logic.cjs
# Optional browser fixture with a locally installed Playwright and Chromium
node tests/browser.cjs
```

The browser test accepts CHROME_BIN for an existing Chromium executable. It intercepts page requests, uses mock Chrome APIs and simulated reactions, and never needs a Facebook account. It does not validate a real extension installation or Meta's live page.
