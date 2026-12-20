const TABS_KEY = 'monitoredTabs';

function entryKey(id) { return 'pageMonitor_' + id; }
function busyKey(id) { return 'cycleBusy_' + id; }

function roundLadderValue(value) { return Math.round(value * 1e6) / 1e6; }

function extractNumber(match) {
  if (!match) return null;
  const candidates = [match[1], match[0]];
  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null) continue;
    const found = String(candidate).replace(/,/g, '').match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i);
    if (found) {
      const value = parseFloat(found[0]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

function ladderTarget(entry) {
  if (typeof entry.ladderCurrent === 'number') return entry.ladderCurrent;
  if (typeof entry.ladderStart === 'number') return entry.ladderStart;
  return null;
}

function ladderReached(entry, value) {
  const target = ladderTarget(entry);
  if (target === null) return true;
  return entry.ladderDirection === 'atMost' ? value <= target : value >= target;
}

async function refreshToolbarIcon() {
  try {
    const data = await chrome.storage.local.get([TABS_KEY, 'removedEntries', 'paused']);
    const tabs = data[TABS_KEY] || [];
    const removed = data.removedEntries || [];
    const pending = tabs.filter(e => (e.pendingMatches || 0) > 0).length;
    const matchedCount = removed.filter(e => !e.badgeAcknowledged).length + pending;
    let icon = 'icon.png';
    let title = 'Page Monitor: not monitoring';
    let badgeText = '';
    if (matchedCount > 0) {
      icon = 'icon-alerted.png';
      badgeText = matchedCount > 99 ? '99+' : String(matchedCount);
      title = 'Page Monitor: ' + matchedCount + ' matched page' + (matchedCount === 1 ? '' : 's');
    } else if (tabs.length && data.paused) {
      icon = 'icon-paused.png';
      title = 'Page Monitor: paused (' + tabs.length + ' page' + (tabs.length === 1 ? '' : 's') + ')';
    } else if (tabs.length) {
      icon = 'icon-monitoring.png';
      title = 'Page Monitor: monitoring ' + tabs.length + ' page' + (tabs.length === 1 ? '' : 's');
    }
    await chrome.action.setIcon({ path: icon });
    await chrome.action.setBadgeText({ text: badgeText });
    await chrome.action.setBadgeBackgroundColor({ color: matchedCount > 0 ? '#dc3545' : '#6c757d' });
    await chrome.action.setTitle({ title });
  } catch (e) {
    console.error('Page Monitor: toolbar icon update failed', e);
  }
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && (changes[TABS_KEY] || changes.removedEntries || changes.paused)) {
    refreshToolbarIcon();
  }
});

refreshToolbarIcon();

function reloadAndCheck(tabId, entry) {
  chrome.tabs.reload(tabId, {}, () => {
    if (chrome.runtime.lastError) { removeEntry(entry.id); return; }
    waitForContent(tabId, entry);
  });
}

function resolveTab(entry, callback) {
  chrome.tabs.get(entry.tabId, (tab) => {
    if (!chrome.runtime.lastError && tab) { callback(tab.id); return; }
    if (!entry.url) { callback(null); return; }
    chrome.tabs.query({}, (tabs) => {
      const found = tabs.find(t => t.url === entry.url);
      if (found) {
        updateEntryTabId(entry.id, found.id);
        callback(found.id);
      } else {
        callback(null);
      }
    });
  });
}

function removeEntry(id) {
  chrome.storage.local.get(TABS_KEY, (data) => {
    const tabs = data[TABS_KEY] || [];
    const newTabs = tabs.filter(e => e.id !== id);
    chrome.alarms.clear(entryKey(id));
    chrome.storage.local.remove(busyKey(id));
    chrome.storage.local.set({ [TABS_KEY]: newTabs });
  });
}

function updateEntryTabId(id, newTabId) {
  chrome.storage.local.get(TABS_KEY, (data) => {
    const tabs = data[TABS_KEY] || [];
    const idx = tabs.findIndex(e => e.id === id);
    if (idx === -1) return;
    tabs[idx].tabId = newTabId;
    chrome.storage.local.set({ [TABS_KEY]: tabs });
  });
}

function activateTabById(tabId) {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab) return;
    chrome.tabs.update(tabId, { active: true });
    if (tab.windowId) chrome.windows.update(tab.windowId, { focused: true });
  });
}

function activateTabByUrl(url) {
  chrome.tabs.query({ url }, (tabs) => {
    const tab = tabs[0] || null;
    if (tab) {
      activateTabById(tab.id);
      return;
    }
    chrome.tabs.query({}, (allTabs) => {
      const exact = allTabs.find(t => t.url === url);
      if (exact) activateTabById(exact.id);
      else chrome.tabs.create({ url });
    });
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  const match = alarm.name.match(/^pageMonitor_(.+)$/);
  if (!match) return;
  const id = match[1];
  chrome.storage.local.get([TABS_KEY, 'paused', busyKey(id)], (data) => {
    if (data.paused || data[busyKey(id)]) return;
    const tabs = data[TABS_KEY] || [];
    const entry = tabs.find(e => e.id === id);
    if (!entry) return;
    chrome.storage.local.set({ [busyKey(id)]: true });
    resolveTab(entry, (tabId) => {
      if (tabId) reloadAndCheck(tabId, entry);
      else removeEntry(id);
    });
  });
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.action === 'start') {
    addEntry(msg.tabId, msg.url, msg.interval, msg.triggerText, msg.loadDelay, msg.alertDuration, msg.clickThrough, msg.clickThroughIndex, msg.switchToTab, msg.keepMonitoring, msg.ladderDirection, msg.ladderStart, msg.ladderStep, msg.ladderLimit);
  } else if (msg.action === 'stop') {
    removeEntry(msg.id);
  } else if (msg.action === 'playAlert') {
    handleMatch(msg.id, msg.duration, sender.tab?.id, msg.capturedNumber);
  } else if (msg.action === 'activateTab') {
    activateTabByUrl(msg.url);
  } else if (msg.action === 'clearAll') {
    chrome.storage.local.get(TABS_KEY, (data) => {
      const tabs = data[TABS_KEY] || [];
      tabs.forEach(e => { chrome.alarms.clear(entryKey(e.id)); chrome.storage.local.remove(busyKey(e.id)); });
      chrome.storage.local.set({ [TABS_KEY]: [], removedEntries: [] });
    });
  } else if (msg.action === 'pause') {
    chrome.storage.local.get(TABS_KEY, (data) => {
      const tabs = data[TABS_KEY] || [];
      tabs.forEach(e => chrome.alarms.clear(entryKey(e.id)));
      chrome.storage.local.set({ paused: true });
    });
  } else if (msg.action === 'resume') {
    chrome.storage.local.get([TABS_KEY, 'settings'], (data) => {
      const tabs = data[TABS_KEY] || [];
      const staggerOffset = (data.settings && data.settings.staggerOffset) || 0;
      tabs.forEach((entry, i) => {
        const delay = staggerOffset ? i * staggerOffset : 0;
        scheduleAlarm(entry.id, entry.interval, delay);
      });
      chrome.storage.local.set({ paused: false });
    });
  } else if (msg.action === 'reAdd') {
    chrome.storage.local.get([TABS_KEY, 'removedEntries', 'settings'], (data) => {
      const tabs = data[TABS_KEY] || [];
      const removed = data.removedEntries || [];
      const idx = removed.findIndex(e => e.url === msg.url);
      if (idx === -1) return;
      const entry = removed[idx];
      const pos = Math.min(entry.position || tabs.length, tabs.length);
      removed.splice(idx, 1);
      const staggerOffset = (data.settings && data.settings.staggerOffset) || 0;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const ladderStart = typeof entry.ladderStart === 'number' ? entry.ladderStart : (typeof entry.ladderCurrent === 'number' ? entry.ladderCurrent : null);
      const newEntry = { id, tabId: null, url: entry.url, interval: entry.interval, triggerText: entry.triggerText, loadDelay: entry.loadDelay || 0, alertDuration: entry.alertDuration ?? 3, clickThrough: !!entry.clickThrough, clickThroughIndex: entry.clickThroughIndex || 1, switchToTab: !!entry.switchToTab, keepMonitoring: !!entry.keepMonitoring, ladderDirection: entry.ladderDirection === 'atMost' ? 'atMost' : 'atLeast', ladderStart, ladderCurrent: ladderStart, ladderStep: typeof entry.ladderStep === 'number' ? entry.ladderStep : null, ladderLimit: typeof entry.ladderLimit === 'number' ? entry.ladderLimit : null, matchCount: 0, pendingMatches: 0, lastCapturedNumber: null };
      tabs.splice(pos, 0, newEntry);
      chrome.storage.local.set({ [TABS_KEY]: tabs, removedEntries: removed, [busyKey(id)]: true }).then(() => {
        const delay = staggerOffset ? pos * staggerOffset : 0;
        scheduleAlarm(id, entry.interval, delay);
        ensureOffscreenDocument();
        chrome.tabs.query({ url: entry.url }, (res) => {
          const tab = res[0];
          if (tab) {
            newEntry.tabId = tab.id;
            updateEntryTabId(id, tab.id);
            chrome.tabs.reload(tab.id, {}, () => {
              if (chrome.runtime.lastError) { removeEntry(id); return; }
              waitForContent(tab.id, newEntry);
            });
          }
        });
      });
    });
  } else if (msg.action === 'clearRemoved') {
    chrome.storage.local.remove('removedEntries');
  } else if (msg.action === 'acknowledgeMatches') {
    chrome.storage.local.get([TABS_KEY, 'removedEntries'], (data) => {
      const tabs = (data[TABS_KEY] || []).map(e => ({ ...e, pendingMatches: 0 }));
      const removed = (data.removedEntries || []).map(e => ({ ...e, badgeAcknowledged: true }));
      chrome.storage.local.set({ [TABS_KEY]: tabs, removedEntries: removed });
    });
  } else if (msg.action === 'reorderTabs') {
    chrome.storage.local.get([TABS_KEY, 'settings'], (data) => {
      const tabs = data[TABS_KEY] || [];
      const staggerOffset = (data.settings && data.settings.staggerOffset) || 0;
      const reordered = msg.ids.map(id => tabs.find(e => e.id === id)).filter(Boolean);
      chrome.storage.local.set({ [TABS_KEY]: reordered }).then(() => {
        if (staggerOffset) {
          reordered.forEach((entry, i) => {
            chrome.alarms.clear(entryKey(entry.id), () => {
              scheduleAlarm(entry.id, entry.interval, i * staggerOffset);
            });
          });
        }
      });
    });
  } else if (msg.action === 'resetAllIntervals') {
    resetAllIntervals(msg.staggerOffset || 0, msg.settings);
  }
});

function handleMatch(id, duration, tabId, capturedNumber) {
  chrome.storage.local.get([TABS_KEY, 'removedEntries'], (data) => {
    const tabs = data[TABS_KEY] || [];
    const removed = data.removedEntries || [];
    const entry = tabs.find(e => e.id === id);
    if (!entry) return;
    if (duration !== 0) playAlertSound(duration);
    const pos = tabs.indexOf(entry);
    const captured = typeof capturedNumber === 'number' && Number.isFinite(capturedNumber) ? capturedNumber : null;
    const isLadder = !!entry.keepMonitoring && captured !== null && ladderTarget(entry) !== null;
    if (isLadder) {
      const step = typeof entry.ladderStep === 'number' && entry.ladderStep > 0 ? entry.ladderStep : 1;
      const atMost = entry.ladderDirection === 'atMost';
      const nextTarget = roundLadderValue(atMost ? ladderTarget(entry) - step : ladderTarget(entry) + step);
      const limit = typeof entry.ladderLimit === 'number' ? entry.ladderLimit : null;
      const beyondLimit = limit === null ? false : (atMost ? nextTarget < limit : nextTarget > limit);
      const updated = {
        ...entry,
        ladderCurrent: nextTarget,
        matchCount: (entry.matchCount || 0) + 1,
        pendingMatches: (entry.pendingMatches || 0) + 1,
        lastCapturedNumber: captured,
        lastMatchedAt: Date.now()
      };
      if (!beyondLimit) {
        tabs[pos] = updated;
        chrome.storage.local.set({ [TABS_KEY]: tabs }).then(() => {
          chrome.storage.local.remove(busyKey(id));
        });
        if (entry.switchToTab) {
          if (tabId) activateTabById(tabId);
          else activateTabByUrl(entry.url);
        }
        return;
      }
      const keep = { url: updated.url, interval: updated.interval, triggerText: updated.triggerText, loadDelay: updated.loadDelay, alertDuration: updated.alertDuration, clickThrough: updated.clickThrough, clickThroughIndex: updated.clickThroughIndex, switchToTab: updated.switchToTab, keepMonitoring: updated.keepMonitoring, ladderDirection: updated.ladderDirection, ladderStart: updated.ladderStart, ladderCurrent: updated.ladderCurrent, ladderStep: updated.ladderStep, ladderLimit: updated.ladderLimit, matchCount: updated.matchCount, pendingMatches: 0, badgeAcknowledged: false, lastCapturedNumber: updated.lastCapturedNumber, lastMatchedAt: updated.lastMatchedAt, position: pos };
      removed.push(keep);
      chrome.storage.local.set({ removedEntries: removed });
      if (entry.switchToTab) {
        if (tabId) activateTabById(tabId);
        else activateTabByUrl(entry.url);
      }
      removeEntry(id);
      return;
    }
    const keep = { url: entry.url, interval: entry.interval, triggerText: entry.triggerText, loadDelay: entry.loadDelay, alertDuration: entry.alertDuration, clickThrough: entry.clickThrough, clickThroughIndex: entry.clickThroughIndex, switchToTab: entry.switchToTab, keepMonitoring: !!entry.keepMonitoring, ladderDirection: entry.ladderDirection === 'atMost' ? 'atMost' : 'atLeast', ladderStart: typeof entry.ladderStart === 'number' ? entry.ladderStart : null, ladderCurrent: typeof entry.ladderCurrent === 'number' ? entry.ladderCurrent : null, ladderStep: typeof entry.ladderStep === 'number' ? entry.ladderStep : null, ladderLimit: typeof entry.ladderLimit === 'number' ? entry.ladderLimit : null, matchCount: entry.matchCount || 0, pendingMatches: 0, badgeAcknowledged: false, lastCapturedNumber: captured, position: pos };
    removed.push(keep);
    chrome.storage.local.set({ removedEntries: removed });
    if (entry.switchToTab) {
      if (tabId) activateTabById(tabId);
      else activateTabByUrl(entry.url);
    }
    removeEntry(id);
  });
}

function scheduleAlarm(id, intervalSec, delaySec) {
  chrome.alarms.create(entryKey(id), {
    delayInMinutes: delaySec / 60,
    periodInMinutes: intervalSec / 60
  });
}

function resetAllIntervals(staggerOffset, newSettings) {
  chrome.storage.local.get([TABS_KEY, 'settings'], (data) => {
    const tabs = data[TABS_KEY] || [];
    const settings = { ...(data.settings || {}), staggerOffset };
    const merged = newSettings ? { ...settings, ...newSettings } : settings;
    const updated = newSettings ? tabs.map(e => {
      const mergedEntry = { ...e, ...newSettings };
      if (newSettings.keepMonitoring && typeof e.ladderCurrent !== 'number' && typeof newSettings.ladderStart === 'number') {
        mergedEntry.ladderCurrent = newSettings.ladderStart;
      }
      return mergedEntry;
    }) : tabs;
    chrome.storage.local.set({ [TABS_KEY]: updated, settings: merged }).then(() => {
      tabs.forEach((entry, i) => {
        chrome.alarms.clear(entryKey(entry.id), () => {
          const delay = staggerOffset ? i * staggerOffset : 0;
          scheduleAlarm(updated[i].id, updated[i].interval, delay);
        });
      });
    });
  });
}

function addEntry(tabId, url, intervalSec, triggerText, loadDelay, alertDuration, clickThrough, clickThroughIndex, switchToTab, keepMonitoring, ladderDirection, ladderStart, ladderStep, ladderLimit) {
  chrome.storage.local.get([TABS_KEY, 'settings'], (data) => {
    const tabs = data[TABS_KEY] || [];
    const staggerOffset = (data.settings && data.settings.staggerOffset) || 0;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const ladderStartValue = typeof ladderStart === 'number' && Number.isFinite(ladderStart) ? ladderStart : null;
    const entry = { id, tabId, url, interval: intervalSec, triggerText, loadDelay, alertDuration, clickThrough: !!clickThrough, clickThroughIndex: clickThroughIndex || 1, switchToTab: !!switchToTab, keepMonitoring: !!keepMonitoring, ladderDirection: ladderDirection === 'atMost' ? 'atMost' : 'atLeast', ladderStart: ladderStartValue, ladderCurrent: ladderStartValue, ladderStep: typeof ladderStep === 'number' && Number.isFinite(ladderStep) && ladderStep > 0 ? ladderStep : null, ladderLimit: typeof ladderLimit === 'number' && Number.isFinite(ladderLimit) ? ladderLimit : null, matchCount: 0, pendingMatches: 0, lastCapturedNumber: null };
    tabs.push(entry);
    chrome.storage.local.set({ [TABS_KEY]: tabs, [busyKey(id)]: true });
    const delay = staggerOffset ? (tabs.length - 1) * staggerOffset : 0;
    scheduleAlarm(id, intervalSec, delay);
    ensureOffscreenDocument();
    chrome.tabs.reload(tabId, {}, () => {
      if (chrome.runtime.lastError) { removeEntry(id); return; }
      waitForContent(tabId, entry);
    });
  });
}

function waitForContent(tabId, entry, retries = 2) {
  if (/\.xml$/i.test(new URL(entry.url).pathname)) {
    setTimeout(() => checkXml(tabId, entry), 1500 + (entry.loadDelay || 0) * 1000);
    return;
  }
  setTimeout(() => {
    chrome.tabs.sendMessage(tabId, {
      action: 'getContent',
      triggerText: entry.triggerText,
      loadDelay: entry.loadDelay || 0,
      alertDuration: entry.alertDuration ?? 3,
      entryId: entry.id,
      clickThrough: entry.clickThrough === true,
      clickThroughIndex: entry.clickThroughIndex || 1,
      keepMonitoring: !!entry.keepMonitoring,
      ladderDirection: entry.ladderDirection === 'atMost' ? 'atMost' : 'atLeast',
      ladderCurrent: ladderTarget(entry),
      matchCount: entry.matchCount || 0
    }, (result) => {
      if (chrome.runtime.lastError) {
        if (retries > 0) waitForContent(tabId, entry, retries - 1);
        else chrome.storage.local.remove(busyKey(entry.id));
      } else if (result && result.ladderReached === false) {
        chrome.storage.local.remove(busyKey(entry.id));
      } else if (!result.matched) {
        if (retries > 0) waitForContent(tabId, entry, retries - 1);
        else chrome.storage.local.remove(busyKey(entry.id));
      }
    });
  }, 1500);
}

async function checkXml(tabId, entry) {
  try {
    const response = await fetch(entry.url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    const match = text.match(new RegExp(entry.triggerText, 'i'));
    if (match) {
      const capturedNumber = extractNumber(match);
      if (entry.keepMonitoring && capturedNumber !== null && !ladderReached(entry, capturedNumber)) {
        if ((entry.matchCount || 0) > 0) await showXmlBanner(tabId, match[0].trim(), true);
        chrome.storage.local.remove(busyKey(entry.id));
        return;
      }
      // Activate first so Chrome renders the XML viewer, then inject the
      // banner with retries (see showXmlBanner).
      if (entry.switchToTab && tabId) activateTabById(tabId);
      await showXmlBanner(tabId, match[0].trim());
      handleMatch(entry.id, entry.alertDuration ?? 3, tabId, capturedNumber);
      return;
    }
  } catch (e) {
    console.error('Page Monitor: XML check failed', e);
  }
  chrome.storage.local.remove(busyKey(entry.id));
}

async function showXmlBanner(tabId, matchedText, stillMatching = false) {
  // Chrome may not have rendered the XML viewer yet (especially for a
  // background tab), so an injected banner can end up not visible.
  // Wait briefly, then retry until the banner is present and laid out.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 600));
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        args: [matchedText, stillMatching],
        func: (matchedText, stillMatching) => {
          const ns = 'http://www.w3.org/1999/xhtml';
          document.getElementById('__pm_banner')?.remove();
          const banner = document.createElementNS(ns, 'div');
          banner.id = '__pm_banner';
          banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#fff3cd;color:#856404;padding:14px 20px;font:15px/1.4 system-ui,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.25);display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #ffc107';
          const label = document.createElementNS(ns, 'span');
          label.textContent = stillMatching ? `Page Monitor: Still matching: "${matchedText}"` : `Page Monitor: Match found: "${matchedText}"`;
          const button = document.createElementNS(ns, 'button');
          button.textContent = 'Dismiss';
          button.style.cssText = 'background:none;border:1px solid #856404;border-radius:4px;padding:4px 12px;cursor:pointer;color:#856404';
          button.addEventListener('click', () => banner.remove());
          banner.append(label, button);
          (document.body || document.documentElement).appendChild(banner);
          const rect = banner.getBoundingClientRect();
          return { present: true, height: rect.height };
        }
      });
      const result = results && results[0] && results[0].result;
      if (result && result.present && result.height > 0) return true;
    } catch (e) {
      if (attempt === 4) console.error('Page Monitor: XML banner failed', e);
    }
  }
  return false;
}

async function ensureOffscreenDocument() {
  try {
    const existing = await chrome.offscreen.hasDocument();
    if (!existing) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Play alert sound when target text is found'
      });
    }
  } catch (e) {
    console.error('Page Monitor: offscreen doc error', e);
  }
}

async function playAlertSound(duration) {
  try {
    await chrome.runtime.sendMessage({ action: 'playBeep', duration });
  } catch (e) {
    console.error('Page Monitor: sound error', e);
  }
}

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get([TABS_KEY, 'settings', 'paused'], (data) => {
    const tabs = data[TABS_KEY] || [];
    if (!tabs.length || data.paused) return;
    const staggerOffset = (data.settings && data.settings.staggerOffset) || 0;
    const entries = [...tabs];
    entries.forEach((entry, i) => {
      chrome.tabs.get(entry.tabId, (tab) => {
        if (!chrome.runtime.lastError && tab) {
          chrome.storage.local.set({ [busyKey(entry.id)]: true });
          const delay = staggerOffset ? i * staggerOffset : 0;
          scheduleAlarm(entry.id, entry.interval, delay);
          ensureOffscreenDocument();
          chrome.tabs.reload(entry.tabId, {}, () => {
            if (chrome.runtime.lastError) { removeEntry(entry.id); return; }
            waitForContent(entry.tabId, entry);
          });
        } else {
          removeEntry(entry.id);
        }
      });
    });
  });
});
