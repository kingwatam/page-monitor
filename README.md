# Page Monitor

A Chrome extension that auto-refreshes any web page and alerts you with a banner and
sound the moment your trigger text appears. Monitor several tabs or whole sites at
once, with settings that persist across browser restarts.

![Page Monitor popup with multiple pages monitored and alerted pages](docs/screenshot-popup.png)

*Three pages watched side by side, with unacknowledged matches counted in the status
bar; triggered entries move to **Alerted pages** for one-click re-arming. Press
**Clear badge** to acknowledge current alerts without removing them, so the next
match stands out again.*

## Why

Some pages only tell you what you need by *changing*: a job board posting new tasks,
a store flipping to in-stock, a dashboard finally rendering results. Page Monitor
watches those pages for you and makes noise when it matters, so you can stop hitting
F5.

When a page matches, you get a banner and a beep right on that page:

![Matched page with Page Monitor banner](docs/screenshot-banner.png)

## Trigger ideas

Triggers are case-insensitive regexes matched against the page's visible text. Plain
keywords are usually all you need; separate alternatives with a pipe, and the monitor
fires when any of them appears. For example, `price drop | back in stock` fires when
the page contains either phrase:

`in stock | new task | price drop | cancellation | registration opens`

### Numeric ladder: keep monitoring after a match

By default a match stops that monitor and moves it to **Alerted pages**. Tick
**Keep monitoring after a numeric match** to keep going instead. The first number captured
by the trigger regex (first capturing group, or first number in the match) is compared
against a per-page target:

1. Set the direction (*at least* the target, or *at most* the target), the **first target
   number**, how much to **move the target by**, and an optional **stop limit**.
2. When a refresh captures a number that reaches the current target, the usual banner and
   alert fire, the target moves by the step (up for *at least*, down for *at most*), and
   monitoring continues on the existing refresh alarm. On later refreshes where the regex
   still matches but the next target has not been reached, the banner is shown again as
   “Still matching” without firing the alert, sound, or target step again; it stops
   appearing after a refresh where the regex no longer matches.
3. When the next target would pass the stop limit (the maximum for *at least*, the minimum
   for *at most*), that alert is the last one: the page moves to **Alerted pages** as usual.
   Leave the limit empty to keep climbing (or falling) indefinitely. **Monitor again**
   on an alerted ladder page restarts it from the first target.

For example, first target `2.8`, move by `0.1`, stop limit `3.5`, direction *at least*, with
trigger `([0-9]+\.[0-9])` alerts at 2.8, then keeps watching for 2.9, 3.0, and so on up to
3.5. Keep the regex broad and let the target do the thresholding: a regex already capped at
2.8 (such as `(?:[0-1](?:\.\d)?|2(?:\.\d)?)`) can never reach a raised 2.9 target, so use a
broad capturing regex instead, e.g. `([0-9]+\.[0-9])`. A captured value that has not reached
the current target does not alert again, so the same
page value cannot re-trigger every refresh. If the trigger matches but captures no number,
the monitor falls back to the usual one-shot alert. Pressing **Reset** applies new ladder
settings to existing monitors without restarting their current target.

For URLs ending in `.xml`, triggers are matched against the fetched XML source,
including tags. For example, `<name>\s*Syd\s*</name>` matches a Sydney name element.
XML matches play the background alert, attempt to show a banner, and move the entry
to Alerted pages. Click-through is not supported for XML matches. The XML URL must be
accessible to the extension; fetch and banner errors are logged in the extension
service worker console.

Numbers are where regex pays off. Anchor on the currency sign and tune the leading
digits:

| Goal | Trigger | Catches |
|---|---|---|
| Price under $500 | `\$(?:[1-4]\d\d)\.\d{2}` | any price from $100.00 to $499.99 |
| Price between $150 and $299 | `\$(?:1[5-9]\|2\d\d)\.\d{2}` | prices in that range |
| Airfare under $300 | `\$(?:[12]\d\d)\.\d{2}` | fares under $300; add a keyword like `fare` (i.e. `|fare`) |

## Features

- **Auto-refresh** any page on a fixed interval. Scheduling uses `chrome.alarms`, so
  monitors keep working even when Chrome throttles background work (Manifest V3).
- **Regex triggers**, case-insensitive, matched against visible page text. Optional
  extra wait after load for slow-rendering content.
- **On match**: yellow banner injected into the page, plus a repeating beep whose
  duration you control.
- **Toolbar icon and badge**: the button turns green while monitoring, grey while paused,
  and red with a count badge (like uBlock Origin) showing how many pages have matched and
  are waiting in **Alerted pages**, including ladder pages that are still being monitored.
  Press **Clear badge** in the popup to acknowledge the current alerts — the icon returns
  to its monitoring colour and the next match badges again — or re-arm/clear those pages.
  Clearing the badge does not remove alerted history or stop any monitor. Hover the button
  for the current state.
- **Numeric ladder**: optionally keep monitoring after a numeric match, moving the target
  by a step each time until it passes a limit you set (see above).
- **Click-through**: open the Nth link containing the match in a new tab.
- **Switch to tab**: focus the monitored tab the moment it triggers.
- **Multiple monitors**: run many pages side by side, with staggered refresh offsets
  so they never fire at the same instant.
- **Alerted pages list**: triggered entries move here; re-arm one later with its
  original position and settings.
- **Pause and resume everything**, drag-and-drop reorder, bulk interval reset, and
  full persistence across restarts.
- **Zero dependencies**: vanilla JavaScript on Chrome Manifest V3 (`alarms`,
  `storage`, `offscreen`, `windows`, `scripting`).

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome, Edge, or any Chromium-based browser.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select this folder.

## Usage

1. Open the page you want watched.
2. Click the Page Monitor icon, tune the fields if needed, then **Add this page**.
   - *Refresh interval*: seconds between reloads
   - *Trigger on text*: case-insensitive regex, e.g. `in stock` or `price.*\$49`
   - *Extra wait*: seconds to sit on the freshly loaded page before checking
   - *Alert sound duration*: seconds to beep, or `0` for a silent alert
   - *Click through* / *Switch to tab*: optional reactions on match
   - *Keep monitoring after a numeric match*: optional ladder; set the direction, first
     target, step, and stop limit (see *Numeric ladder* above)
3. To watch several pages at once, click **Select tabs** and pick from your open tabs.
4. When a page matches, it plays the alert and shows a banner. Normally it then stops
   refreshing and moves to **Alerted pages** (reopen it anytime from there); with the
   numeric ladder enabled it keeps monitoring at the next target until the stop limit.
   Matched pages are counted on the red toolbar badge until you re-arm or clear them, or
   press **Clear badge** in the popup to acknowledge them; a later match badges again.

## How it works

A [content script](content.js) waits out your load delay, reads
`document.body.innerText`, and tests it against your regex. The
[background service worker](background.js) schedules each monitor as its own alarm
(optionally staggered across entries), reloads the tab, and relays results. Matches
fire a banner in the page and a beep synthesized via WebAudio, with an
[offscreen document](offscreen.js) fallback so audio plays even without a visible tab.
All monitors, settings, and alerted history persist in `chrome.storage.local`.
For `.xml` URLs, the service worker instead fetches the source and checks it directly.

## Tech

Vanilla JavaScript on Chrome Extension Manifest V3. No build step, no dependencies.
