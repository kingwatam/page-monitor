const addBtn = document.getElementById('addBtn');
const popoutBtn = document.getElementById('popoutBtn');
const resetBtn = document.getElementById('resetBtn');
const clearListBtn = document.getElementById('clearListBtn');
const pauseBtn = document.getElementById('pauseBtn');
const intervalInput = document.getElementById('interval');
const loadDelayInput = document.getElementById('loadDelay');
const triggerTextInput = document.getElementById('triggerText');
const alertDurationInput = document.getElementById('alertDuration');
const urlDiv = document.getElementById('currentUrl');
const tabList = document.getElementById('tabList');
const emptyHint = document.getElementById('emptyHint');
const addSection = document.getElementById('addSection');
const alreadyMonitored = document.getElementById('alreadyMonitored');
const staggerToggle = document.getElementById('staggerToggle');
const staggerLabel = document.getElementById('staggerLabel');

function updateStaggerLabel(offset) {
  staggerLabel.textContent = offset > 0 ? '(' + offset + 's apart)' : '';
}
const clickThroughToggle = document.getElementById('clickThroughToggle');
const clickThroughIndex = document.getElementById('clickThroughIndex');
const switchTabToggle = document.getElementById('switchTabToggle');
const keepMonitoringToggle = document.getElementById('keepMonitoringToggle');
const ladderFields = document.getElementById('ladderFields');
const ladderDirection = document.getElementById('ladderDirection');
const ladderStartInput = document.getElementById('ladderStart');
const ladderStepInput = document.getElementById('ladderStep');
const ladderLimitInput = document.getElementById('ladderLimit');
const alertedSection = document.getElementById('alertedSection');
const alertedList = document.getElementById('alertedList');
const alertedEmpty = document.getElementById('alertedEmpty');
const clearAlertedBtn = document.getElementById('clearAlertedBtn');
const statusBadge = document.getElementById('statusBadge');
const clearBadgeBtn = document.getElementById('clearBadgeBtn');

let currentTab = null;

function readLadderSettings() {
  const keepMonitoring = keepMonitoringToggle.checked;
  if (!keepMonitoring) {
    return { keepMonitoring: false, ladderDirection: 'atLeast', ladderStart: null, ladderStep: null, ladderLimit: null };
  }
  const ladderStart = parseFloat(ladderStartInput.value);
  if (!Number.isFinite(ladderStart)) { alert('Enter a first target number for the numeric ladder.'); return null; }
  let ladderStep = 1;
  if (ladderStepInput.value.trim() !== '') {
    ladderStep = parseFloat(ladderStepInput.value);
    if (!Number.isFinite(ladderStep) || ladderStep <= 0) { alert('Step size must be a number greater than 0.'); return null; }
  }
  let ladderLimit = null;
  if (ladderLimitInput.value.trim() !== '') {
    ladderLimit = parseFloat(ladderLimitInput.value);
    if (!Number.isFinite(ladderLimit)) { alert('Stop limit must be a number, or left empty for no limit.'); return null; }
    const direction = ladderDirection.value;
    if (direction === 'atLeast' && ladderLimit < ladderStart) { alert('Stop limit (maximum) must not be below the first target.'); return null; }
    if (direction === 'atMost' && ladderLimit > ladderStart) { alert('Stop limit (minimum) must not be above the first target.'); return null; }
  }
  return { keepMonitoring: true, ladderDirection: ladderDirection.value === 'atMost' ? 'atMost' : 'atLeast', ladderStart, ladderStep, ladderLimit };
}

async function updateUI() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  currentTab = tab;
  if (tab) urlDiv.textContent = tab.url;

  const { monitoredTabs, settings, removedEntries, paused } = await chrome.storage.local.get(['monitoredTabs', 'settings', 'removedEntries', 'paused']);
  const tabs = monitoredTabs || [];
  const removed = removedEntries || [];

  const isCurrentMonitored = tabs.some(e => e.url === tab?.url && e.tabId === tab?.id);
  addSection.style.display = (tab && !isCurrentMonitored) ? '' : 'none';
  alreadyMonitored.style.display = isCurrentMonitored ? '' : 'none';

  const hasTabs = tabs.length > 0;
  resetBtn.disabled = !hasTabs;
  pauseBtn.style.display = hasTabs ? '' : 'none';
  clearListBtn.style.display = hasTabs ? '' : 'none';
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  pauseBtn.style.background = paused ? '#28a745' : '#ffc107';
  pauseBtn.style.color = paused ? '#fff' : '#856404';

  const matchedCount = removed.filter(e => !e.badgeAcknowledged).length + tabs.filter(e => (e.pendingMatches || 0) > 0).length;
  clearBadgeBtn.style.display = matchedCount ? '' : 'none';
  const matchedText = matchedCount ? ' \u00b7 ' + matchedCount + ' matched' : '';
  if (paused) {
    statusBadge.className = 'status-badge paused';
    statusBadge.textContent = 'Paused (' + tabs.length + ' page' + (tabs.length > 1 ? 's' : '') + ')' + matchedText;
  } else if (tabs.length) {
    statusBadge.className = 'status-badge active';
    statusBadge.textContent = 'Monitoring ' + tabs.length + ' page' + (tabs.length > 1 ? 's' : '') + matchedText;
  } else {
    statusBadge.className = 'status-badge inactive';
    statusBadge.textContent = 'Not monitoring' + matchedText;
  }

  emptyHint.style.display = tabs.length ? 'none' : '';
  tabList.querySelectorAll('.tab-item').forEach(el => el.remove());

  tabs.forEach((entry, idx) => {
    const div = document.createElement('div');
    div.className = 'tab-item';
    div.draggable = true;
    div.dataset.idx = idx;

    const handle = document.createElement('span');
    handle.className = 'drag-handle';
    handle.textContent = '\u2261';

    const badge = document.createElement('span');
    badge.className = 'active-badge ' + (entry.tabId === tab?.id ? 'on' : 'off');

    const urlSpan = document.createElement('span');
    urlSpan.className = 'url';
    urlSpan.textContent = entry.url;
    urlSpan.title = entry.url;
    urlSpan.onclick = () => chrome.runtime.sendMessage({ action: 'activateTab', url: entry.url });

    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = 'every ' + entry.interval + 's';
    if (entry.keepMonitoring) {
      const target = typeof entry.ladderCurrent === 'number' ? entry.ladderCurrent : entry.ladderStart;
      const symbol = entry.ladderDirection === 'atMost' ? '\u2264' : '\u2265';
      if (typeof target === 'number') meta.textContent += ' \u00b7 target ' + symbol + target;
      if (entry.matchCount) meta.textContent += ' \u00b7 \u00d7' + entry.matchCount + ' matched';
    }

    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-btn';
    removeBtn.textContent = 'Remove';
    removeBtn.onclick = async () => {
      await chrome.runtime.sendMessage({ action: 'stop', id: entry.id });
      setTimeout(updateUI, 200);
    };

    div.append(handle, badge, urlSpan, meta, removeBtn);

    div.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', idx);
      div.classList.add('dragging');
    });
    div.addEventListener('dragend', () => div.classList.remove('dragging'));
    div.addEventListener('dragover', (e) => { e.preventDefault(); div.classList.add('drag-over'); });
    div.addEventListener('dragleave', () => div.classList.remove('drag-over'));
    div.addEventListener('drop', async (e) => {
      e.preventDefault();
      div.classList.remove('drag-over');
      const fromIdx = parseInt(e.dataTransfer.getData('text/plain'), 10);
      if (fromIdx === idx) return;
      const items = [...tabs];
      const [moved] = items.splice(fromIdx, 1);
      items.splice(idx, 0, moved);
      await chrome.runtime.sendMessage({ action: 'reorderTabs', ids: items.map(i => i.id) });
      setTimeout(updateUI, 200);
    });

    tabList.appendChild(div);
  });

  alertedSection.style.display = removed.length ? '' : 'none';
  alertedEmpty.style.display = removed.length ? 'none' : '';
  alertedList.querySelectorAll('.tab-item').forEach(el => el.remove());

  removed.forEach((entry) => {
    const div = document.createElement('div');
    div.className = 'tab-item';

    const urlSpan = document.createElement('span');
    urlSpan.className = 'url';
    urlSpan.textContent = entry.url;
    urlSpan.title = entry.url;
    urlSpan.onclick = () => chrome.runtime.sendMessage({ action: 'activateTab', url: entry.url });

    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = 'every ' + entry.interval + 's';
    if (entry.matchCount > 1) meta.textContent += ' \u00b7 \u00d7' + entry.matchCount + ' matched';
    if (typeof entry.lastCapturedNumber === 'number') meta.textContent += ' \u00b7 last ' + entry.lastCapturedNumber;

    const addBackBtn = document.createElement('button');
    addBackBtn.className = 'remove-btn';
    addBackBtn.style.borderColor = '#007bff';
    addBackBtn.style.color = '#007bff';
    addBackBtn.textContent = 'Monitor again';
    addBackBtn.onclick = async () => {
      await chrome.runtime.sendMessage({ action: 'reAdd', url: entry.url });
      setTimeout(updateUI, 200);
    };

    div.append(urlSpan, meta, addBackBtn);
    alertedList.appendChild(div);
  });

  if (settings) {
    intervalInput.value = settings.interval ?? 3;
    loadDelayInput.value = settings.loadDelay ?? '';
    triggerTextInput.value = settings.triggerText ?? '';
    alertDurationInput.value = settings.alertDuration ?? 3;
    staggerToggle.checked = settings.staggerOffset > 0;
    updateStaggerLabel(settings.staggerOffset || 0);
    clickThroughToggle.checked = settings.clickThrough === true;
    clickThroughIndex.disabled = !settings.clickThrough;
    clickThroughIndex.value = settings.clickThroughIndex || 1;
    switchTabToggle.checked = settings.switchToTab === true;
    keepMonitoringToggle.checked = settings.keepMonitoring === true;
    ladderFields.style.display = keepMonitoringToggle.checked ? '' : 'none';
    ladderDirection.value = settings.ladderDirection === 'atMost' ? 'atMost' : 'atLeast';
    ladderStartInput.value = typeof settings.ladderStart === 'number' ? settings.ladderStart : '';
    ladderStepInput.value = typeof settings.ladderStep === 'number' ? settings.ladderStep : '';
    ladderLimitInput.value = typeof settings.ladderLimit === 'number' ? settings.ladderLimit : '';
  }
}

popoutBtn.addEventListener('click', () => {
  chrome.windows.create({ url: chrome.runtime.getURL('popup.html'), type: 'popup', width: 440, height: 640 });
  window.close();
});

async function getSettings() {
  const interval = parseInt(intervalInput.value, 10);
  if (interval < 1) { alert('Minimum interval is 1 second'); return null; }
  const triggerText = triggerTextInput.value.trim();
  if (!triggerText) { alert('Enter text or a regex to watch for.'); return null; }
  const loadDelay = parseInt(loadDelayInput.value, 10) || 0;
  const alertDuration = alertDurationInput.value === '' ? 3 : Math.max(0, parseInt(alertDurationInput.value, 10) || 0);
  const clickThrough = clickThroughToggle.checked;
  const clickThroughIndexVal = parseInt(clickThroughIndex.value, 10) || 1;
  const switchToTab = switchTabToggle.checked;
  const ladder = readLadderSettings();
  if (!ladder) return null;
  const { settings: currentSettings } = await chrome.storage.local.get('settings');
  const settings = { interval, loadDelay, triggerText, alertDuration, clickThrough, clickThroughIndex: clickThroughIndexVal, switchToTab, ...ladder, staggerOffset: (currentSettings && currentSettings.staggerOffset) || 0 };
  await chrome.storage.local.set({ settings });
  return { interval, loadDelay, triggerText, alertDuration, clickThrough, clickThroughIndex: clickThroughIndexVal, switchToTab, ...ladder };
}

async function startMonitoring(tabId, url) {
  const s = await getSettings();
  if (!s) return;
  await chrome.runtime.sendMessage({
    action: 'start',
    tabId, url,
    interval: s.interval, loadDelay: s.loadDelay, triggerText: s.triggerText, alertDuration: s.alertDuration, clickThrough: s.clickThrough, clickThroughIndex: s.clickThroughIndex, switchToTab: s.switchToTab, keepMonitoring: s.keepMonitoring, ladderDirection: s.ladderDirection, ladderStart: s.ladderStart, ladderStep: s.ladderStep, ladderLimit: s.ladderLimit
  });
}

addBtn.addEventListener('click', async () => {
  if (!currentTab) return;
  await startMonitoring(currentTab.id, currentTab.url);
  setTimeout(updateUI, 200);
});

const selectTabsBtn = document.getElementById('selectTabsBtn');
const tabSelectPanel = document.getElementById('tabSelectPanel');
const tabSelectList = document.getElementById('tabSelectList');
const addSelectedBtn = document.getElementById('addSelectedBtn');
const cancelSelectBtn = document.getElementById('cancelSelectBtn');

selectTabsBtn.addEventListener('click', async () => {
  const { monitoredTabs } = await chrome.storage.local.get('monitoredTabs');
  const monitored = monitoredTabs || [];
  const all = await chrome.tabs.query({ currentWindow: true });
  const selectable = all.filter(t => /^https?:\/\//.test(t.url || ''));
  tabSelectList.innerHTML = '';
  if (!selectable.length) {
    tabSelectList.innerHTML = '<div class="empty-hint">No browsable tabs found.</div>';
  }
  selectable.forEach((t) => {
    const row = document.createElement('div');
    row.className = 'tab-item';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'tab-select-box';
    box.dataset.id = t.id;
    box.dataset.url = t.url;
    if (monitored.some(e => e.url === t.url && e.tabId === t.id)) box.checked = true;
    const urlSpan = document.createElement('span');
    urlSpan.className = 'url';
    urlSpan.textContent = t.url;
    urlSpan.title = t.url;
    urlSpan.style.cursor = 'default';
    row.append(box, urlSpan);
    tabSelectList.appendChild(row);
  });
  tabSelectPanel.style.display = 'block';
});

cancelSelectBtn.addEventListener('click', () => { tabSelectPanel.style.display = 'none'; });

addSelectedBtn.addEventListener('click', async () => {
  const boxes = tabSelectList.querySelectorAll('.tab-select-box:checked');
  if (!boxes.length) { alert('Select at least one tab.'); return; }
  for (const box of boxes) {
    await startMonitoring(parseInt(box.dataset.id, 10), box.dataset.url);
  }
  tabSelectPanel.style.display = 'none';
  setTimeout(updateUI, 200);
});

resetBtn.addEventListener('click', async () => {
  const { monitoredTabs } = await chrome.storage.local.get('monitoredTabs');
  const tabs = monitoredTabs || [];
  const interval = parseInt(intervalInput.value, 10) || 3;
  const staggerVal = staggerToggle.checked ? Math.round(interval / Math.max(tabs.length, 1)) : 0;
  updateStaggerLabel(staggerVal);
  const ladder = readLadderSettings();
  if (!ladder) return;
  const settings = {
    interval: parseInt(intervalInput.value, 10) || 3,
    loadDelay: parseInt(loadDelayInput.value, 10) || 0,
    triggerText: triggerTextInput.value.trim(),
    alertDuration: alertDurationInput.value === '' ? 3 : Math.max(0, parseInt(alertDurationInput.value, 10) || 0),
    clickThrough: clickThroughToggle.checked,
    clickThroughIndex: parseInt(clickThroughIndex.value, 10) || 1,
    switchToTab: switchTabToggle.checked,
    ...ladder
  };
  await chrome.runtime.sendMessage({ action: 'resetAllIntervals', staggerOffset: staggerVal, settings });
  setTimeout(updateUI, 200);
});

pauseBtn.addEventListener('click', async () => {
  const { paused } = await chrome.storage.local.get('paused');
  await chrome.runtime.sendMessage({ action: paused ? 'resume' : 'pause' });
  setTimeout(updateUI, 200);
});

clearListBtn.addEventListener('click', async () => {
  if (confirm('Remove all monitored pages and alerted pages?')) {
    await chrome.runtime.sendMessage({ action: 'clearAll' });
    setTimeout(updateUI, 200);
  }
});

staggerToggle.addEventListener('change', async () => {
  const { monitoredTabs, settings } = await chrome.storage.local.get(['monitoredTabs', 'settings']);
  const curr = settings || {};
  const tabs = monitoredTabs || [];
  const interval = curr.interval || parseInt(intervalInput.value, 10) || 3;
  const newOffset = staggerToggle.checked ? Math.round(interval / Math.max(tabs.length, 1)) : 0;
  updateStaggerLabel(newOffset);
  await chrome.storage.local.set({ settings: { ...curr, staggerOffset: newOffset } });
});

clickThroughToggle.addEventListener('change', () => {
  clickThroughIndex.disabled = !clickThroughToggle.checked;
});

keepMonitoringToggle.addEventListener('change', () => {
  ladderFields.style.display = keepMonitoringToggle.checked ? '' : 'none';
});

clearAlertedBtn.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'clearRemoved' });
  setTimeout(updateUI, 200);
});

clearBadgeBtn.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'acknowledgeMatches' });
  setTimeout(updateUI, 200);
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.monitoredTabs || changes.removedEntries || changes.paused) updateUI();
});

document.addEventListener('DOMContentLoaded', updateUI);
