const tokenKey = 'apiToken';
const core = window.GateOSWeb;
const logger = core.createLogger('remotes');
const apiClient = core.createApiClient({ tokenKey, logger: core.createLogger('remotes-api') });
const scheduler = core.createScheduler();
const wsManager = core.createWebSocketManager({
  key: 'gateos-remotes-ws',
  path: '/ws',
  logger: core.createLogger('remotes-ws'),
  baseDelayMs: 3000,
  maxDelayMs: 30000,
  cooldownMs: 30000,
  maxRapidFailures: 3,
  heartbeatIntervalMs: 15000,
  staleTimeoutMs: 45000,
});

const LEARN_WINDOW_MS = 30000;

const ui = {
  learnToggle: document.getElementById('learnToggle'),
  learnBadge: document.getElementById('learnBadge'),
  learnStatus: document.getElementById('learnStatus'),
  learnCountdownWrap: document.getElementById('learnCountdownWrap'),
  learnCountdownFill: document.getElementById('learnCountdownFill'),
  learnCountdownText: document.getElementById('learnCountdownText'),
  listenBtn: document.getElementById('listenBtn'),
  stopLearnBtn: document.getElementById('stopLearnBtn'),
  remotesTable: document.getElementById('remotesTable'),
  remotesSummary: document.getElementById('remotesSummary'),
  remoteSearch: document.getElementById('remoteSearch'),
  lastSerial: document.getElementById('lastSerial'),
  lastName: document.getElementById('lastName'),
  lastCounter: document.getElementById('lastCounter'),
  lastAuth: document.getElementById('lastAuth'),
  lastButtons: document.getElementById('lastButtons'),
  lastTs: document.getElementById('lastTs'),
  lastBattBadge: document.getElementById('lastBattBadge'),
  saveCapturedBtn: document.getElementById('saveCapturedBtn'),
  toast: document.getElementById('toast'),
  globalStopBtn: document.getElementById('globalStopBtn'),
  addRemoteBtn: document.getElementById('addRemoteBtn'),
  exportRemotesBtn: document.getElementById('exportRemotesBtn'),
  importRemotesBtn: document.getElementById('importRemotesBtn'),
  importRemotesFile: document.getElementById('importRemotesFile'),
  remoteModal: document.getElementById('remoteModal'),
  remoteModalTitle: document.getElementById('remoteModalTitle'),
  remoteSerialInput: document.getElementById('remoteSerialInput'),
  remoteNameInput: document.getElementById('remoteNameInput'),
  remoteEnabledInput: document.getElementById('remoteEnabledInput'),
  remoteSaveBtn: document.getElementById('remoteSaveBtn'),
  remoteCancelBtn: document.getElementById('remoteCancelBtn'),
  simRemoteBtn: document.getElementById('simRemoteBtn'),
  simModal: document.getElementById('simModal'),
  simSerialInput: document.getElementById('simSerialInput'),
  simEncriptInput: document.getElementById('simEncriptInput'),
  simBtnToggle: document.getElementById('simBtnToggle'),
  simSendBtn: document.getElementById('simSendBtn'),
  simCancelBtn: document.getElementById('simCancelBtn'),
  confirmModal: document.getElementById('confirmModal'),
  confirmText: document.getElementById('confirmText'),
  confirmYes: document.getElementById('confirmYes'),
  confirmNo: document.getElementById('confirmNo'),
};

const state = {
  remotes: [],
  searchQuery: '',
  learnMode: false,
  learnRemainingMs: 0,
  learnSyncedAt: 0,
  lastRemote: null,
  editMode: 'add',
  editSerial: null,
  pendingConfirm: null,
  lastRemoteInFlight: false,
  lastRemotePollId: null,
  remotesInFlight: false,
  learnStatusInFlight: false,
  wsConnected: false,
  renderSignature: '',
  importInFlight: false,
};

async function apiFetch(path, options = {}) {
  const result = await apiClient.request(path, {
    ...options,
    responseType: 'raw'
  });
  return result.res;
}

function showToast(message, type = 'info') {
  ui.toast.textContent = message;
  ui.toast.className = `toast show ${type}`;
  setTimeout(() => { ui.toast.className = 'toast'; }, 2400);
}

function openModal(mode, remote) {
  state.editMode = mode;
  state.editSerial = remote && mode === 'edit' ? remote.serial : null;
  ui.remoteModalTitle.textContent = mode === 'add' ? 'Dodaj pilota' : 'Edytuj pilota';
  ui.remoteSerialInput.value = remote && remote.serial ? remote.serial : '';
  ui.remoteSerialInput.disabled = mode !== 'add';
  ui.remoteNameInput.value = remote ? (remote.name || '') : '';
  ui.remoteEnabledInput.checked = remote ? remote.enabled !== false : true;
  ui.remoteModal.classList.add('open');
  ui.remoteModal.setAttribute('aria-hidden', 'false');
}

function closeModal() {
  ui.remoteModal.classList.remove('open');
  ui.remoteModal.setAttribute('aria-hidden', 'true');
}

function openSimModal() {
  if (state.lastRemote && state.lastRemote.serial) {
    ui.simSerialInput.value = state.lastRemote.serial;
    ui.simEncriptInput.value = Number(state.lastRemote.encript || 0) + 1;
  }
  ui.simModal.classList.add('open');
  ui.simModal.setAttribute('aria-hidden', 'false');
}

function closeSimModal() {
  ui.simModal.classList.remove('open');
  ui.simModal.setAttribute('aria-hidden', 'true');
}

function openConfirm(message, onConfirm) {
  ui.confirmText.textContent = message;
  ui.confirmModal.classList.add('open');
  ui.confirmModal.setAttribute('aria-hidden', 'false');
  state.pendingConfirm = onConfirm;
}

function closeConfirm() {
  ui.confirmModal.classList.remove('open');
  ui.confirmModal.setAttribute('aria-hidden', 'true');
  state.pendingConfirm = null;
}

function updateLearnUi(enabled, remainingMs = 0) {
  state.learnMode = Boolean(enabled);
  if (typeof remainingMs === 'number' && remainingMs > 0) {
    state.learnRemainingMs = remainingMs;
    state.learnSyncedAt = Date.now();
  } else if (!state.learnMode) {
    state.learnRemainingMs = 0;
    state.learnSyncedAt = 0;
  } else if (state.learnRemainingMs <= 0) {
    state.learnRemainingMs = LEARN_WINDOW_MS;
    state.learnSyncedAt = Date.now();
  }

  ui.learnToggle.checked = state.learnMode;
  ui.learnBadge.textContent = state.learnMode ? 'PAROWANIE AKTYWNE' : 'WYLACZONY';
  ui.learnBadge.className = `status-pill ${state.learnMode ? 'ok' : 'neutral'}`;
  ui.learnStatus.textContent = state.learnMode
    ? 'Aktywny — nacisnij dowolny przycisk na pilocie, aby go dodac.'
    : 'Wylaczony — nacisniecie nieznanego pilota zostanie odrzucone.';
  ui.learnCountdownWrap.classList.toggle('hidden', !state.learnMode);
  ui.stopLearnBtn.classList.toggle('hidden', !state.learnMode);
  tickLearnCountdown();
}

function tickLearnCountdown() {
  if (!state.learnMode || !state.learnSyncedAt) return;
  const elapsed = Date.now() - state.learnSyncedAt;
  const rem = Math.max(0, state.learnRemainingMs - elapsed);
  const pct = Math.max(0, Math.min(100, (rem / LEARN_WINDOW_MS) * 100));
  if (ui.learnCountdownFill) ui.learnCountdownFill.style.width = `${pct.toFixed(1)}%`;
  if (ui.learnCountdownText) ui.learnCountdownText.textContent = `${Math.ceil(rem / 1000)} s`;
  if (rem === 0) {
    loadLearnStatus();
  }
}

function renderRemotes() {
  const total = state.remotes.length;
  const activeCount = state.remotes.filter((r) => r.enabled).length;
  if (ui.remotesSummary) {
    ui.remotesSummary.textContent = `Lacznie: ${total} · Aktywne: ${activeCount} · Wylaczone: ${total - activeCount}`;
  }

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = q
    ? state.remotes.filter((r) => String(r.serial).includes(q) || (r.name || '').toLowerCase().includes(q))
    : state.remotes;

  const signature = `${q}||${filtered.map((r) => `${r.serial}|${r.name || ''}|${r.enabled ? '1' : '0'}|${r.lastCounter || ''}`).join('||')}`;
  if (state.renderSignature === signature) return;
  state.renderSignature = signature;

  const fragment = document.createDocumentFragment();
  if (!filtered.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 5;
    cell.textContent = q ? 'Brak pilotow pasujacych do wyszukiwania' : 'Brak zapisanych pilotow';
    row.appendChild(cell);
    fragment.appendChild(row);
    ui.remotesTable.replaceChildren(fragment);
    return;
  }

  filtered.forEach((remote) => {
    const row = document.createElement('tr');

    const nameCell = document.createElement('td');
    nameCell.dataset.label = 'Nazwa';
    nameCell.textContent = remote.name || 'Bez nazwy';
    row.appendChild(nameCell);

    const idCell = document.createElement('td');
    idCell.dataset.label = 'Serial ID';
    idCell.dataset.mono = 'true';
    idCell.textContent = remote.serial;
    row.appendChild(idCell);

    const statusCell = document.createElement('td');
    statusCell.dataset.label = 'Status';
    const badge = document.createElement('span');
    badge.className = `badge ${remote.enabled ? 'ok' : 'warn'}`;
    badge.textContent = remote.enabled ? 'Aktywny' : 'Wylaczony';
    statusCell.appendChild(badge);
    row.appendChild(statusCell);

    const counterCell = document.createElement('td');
    counterCell.dataset.label = 'Counter';
    counterCell.dataset.mono = 'true';
    counterCell.textContent = remote.lastCounter || '-';
    row.appendChild(counterCell);

    const actionsCell = document.createElement('td');
    actionsCell.dataset.label = 'Akcje';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'btn ghost';
    renameBtn.type = 'button';
    renameBtn.textContent = 'Edytuj';
    renameBtn.addEventListener('click', () => openModal('edit', remote));

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'btn ghost';
    toggleBtn.type = 'button';
    toggleBtn.textContent = remote.enabled ? 'Wylacz' : 'Wlacz';
    toggleBtn.addEventListener('click', () => updateRemote(remote.serial, remote.name, !remote.enabled));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn danger';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Usun';
    deleteBtn.addEventListener('click', () => {
      openConfirm(`Usunac pilota ${remote.name ? `${remote.name} (${remote.serial})` : remote.serial}?`, () => deleteRemote(remote.serial));
    });

    actionsCell.append(renameBtn, toggleBtn, deleteBtn);
    row.appendChild(actionsCell);
    fragment.appendChild(row);
  });

  ui.remotesTable.replaceChildren(fragment);
}

function updateLastRemote(data) {
  if (!data) return;
  state.lastRemote = data;
  const hasSerial = Boolean(data.serial && Number(data.serial) > 0);
  ui.lastSerial.textContent = hasSerial ? data.serial : '-';
  ui.lastName.textContent = data.name || (hasSerial && !data.known ? 'Nieznany pilot' : '-');
  ui.lastCounter.textContent = data.encript || data.lastCounter || '-';

  let authText = '-';
  if (hasSerial) {
    if (data.authorized) authText = 'Autoryzowany';
    else if (data.known) authText = 'Zablokowany';
    else authText = 'Nieznany';
  }
  ui.lastAuth.textContent = authText;

  const btns = [];
  if (data.btnToggle) btns.push('TOGGLE');
  if (data.btnGreen) btns.push('GREEN');
  if (ui.lastButtons) ui.lastButtons.textContent = btns.length ? btns.join(' + ') : (hasSerial ? 'RF' : '-');
  if (ui.lastTs) ui.lastTs.textContent = data.ts ? `${Math.floor(data.ts / 1000)} s` : '-';

  if (ui.lastBattBadge) {
    if (!hasSerial) {
      ui.lastBattBadge.textContent = 'RF IDLE';
      ui.lastBattBadge.className = 'status-pill neutral';
    } else if (data.batteryLow) {
      ui.lastBattBadge.textContent = 'SLABA BATERIA';
      ui.lastBattBadge.className = 'status-pill warn';
    } else if (data.authorized) {
      ui.lastBattBadge.textContent = 'OK';
      ui.lastBattBadge.className = 'status-pill ok';
    } else {
      ui.lastBattBadge.textContent = 'NIEAUTORYZOWANY';
      ui.lastBattBadge.className = 'status-pill warn';
    }
  }

  const alreadyKnown = hasSerial && state.remotes.some((r) => Number(r.serial) === Number(data.serial));
  if (ui.saveCapturedBtn) {
    ui.saveCapturedBtn.classList.toggle('hidden', !hasSerial || alreadyKnown);
  }
}

async function loadRemotes() {
  if (state.remotesInFlight) return;
  state.remotesInFlight = true;
  try {
    const res = await apiClient.request('/api/remotes', {
      requestKey: 'remotes-list',
      timeoutMs: 3000,
      responseType: 'json'
    });
    state.remotes = (res.data && res.data.items) || [];
    renderRemotes();
    if (state.lastRemote) updateLastRemote(state.lastRemote);
  } catch {
    showToast('Brak dostepu do listy pilotow', 'error');
  } finally {
    state.remotesInFlight = false;
  }
}

async function loadLearnStatus() {
  if (state.learnStatusInFlight) return;
  state.learnStatusInFlight = true;
  try {
    const res = await apiClient.request('/api/learn', {
      requestKey: 'remotes-learn-status',
      timeoutMs: 2000,
      responseType: 'json'
    });
    const data = res.data || {};
    updateLearnUi(Boolean(data.enabled), Number(data.remainingMs || 0));
  } catch {
    showToast('Brak dostepu do learn mode', 'error');
  } finally {
    state.learnStatusInFlight = false;
  }
}

async function loadLastRemote() {
  if (state.lastRemoteInFlight) return;
  state.lastRemoteInFlight = true;
  try {
    const res = await apiClient.request('/api/test_remote', {
      requestKey: 'remotes-last',
      timeoutMs: 2000,
      responseType: 'json'
    });
    if (res.data) updateLastRemote(res.data);
  } catch {
    // ignore
  } finally {
    state.lastRemoteInFlight = false;
  }
}

function startLastRemotePolling() {
  if (state.lastRemotePollId) return;
  state.lastRemotePollId = scheduler.every(() => {
    if (!document.hidden && !state.wsConnected) loadLastRemote();
  }, 4000);
}

function stopLastRemotePolling() {
  if (!state.lastRemotePollId) return;
  state.lastRemotePollId();
  state.lastRemotePollId = null;
}

async function setLearnMode(enable) {
  try {
    await apiFetch('/api/learn', { method: 'POST', body: JSON.stringify({ enable: Boolean(enable) }) });
    updateLearnUi(Boolean(enable), enable ? LEARN_WINDOW_MS : 0);
    await loadLearnStatus();
    showToast(enable ? 'Tryb nauki wlaczony na 30 s' : 'Tryb nauki wylaczony', 'success');
  } catch {
    ui.learnToggle.checked = state.learnMode;
    showToast('Nie mozna ustawic trybu nauki', 'error');
  }
}

async function updateRemote(serial, name, enabled) {
  try {
    await apiFetch('/api/remotes', {
      method: 'POST',
      body: JSON.stringify({ action: 'update', serial, name, enabled })
    });
    await loadRemotes();
    showToast('Zapisano zmiany pilota', 'success');
  } catch (err) {
    const detail = err && err.data && (err.data.detail || err.data.error) ? (err.data.detail || err.data.error) : '';
    showToast(detail ? `Blad zapisu: ${detail}` : 'Blad zapisu', 'error');
  }
}

async function addRemote(serial, name, enabled) {
  try {
    await apiFetch('/api/remotes', {
      method: 'POST',
      body: JSON.stringify({ serial, name, enabled })
    });
    await loadRemotes();
    showToast('Dodano pilota', 'success');
  } catch (err) {
    const detail = err && err.data && (err.data.detail || err.data.error) ? (err.data.detail || err.data.error) : '';
    showToast(detail ? `Nie mozna dodac pilota: ${detail}` : 'Nie mozna dodac pilota', 'error');
  }
}

async function deleteRemote(serial) {
  try {
    await apiFetch('/api/remotes', {
      method: 'DELETE',
      body: JSON.stringify({ serial })
    });
    await loadRemotes();
    showToast('Usunieto pilota', 'success');
  } catch (err) {
    const detail = err && err.data && (err.data.detail || err.data.error) ? (err.data.detail || err.data.error) : '';
    showToast(detail ? `Blad usuwania: ${detail}` : 'Blad usuwania', 'error');
  }
}

async function exportRemotes() {
  try {
    const res = await apiFetch('/api/remotes');
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'remotes.json';
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    showToast('Eksport nieudany', 'error');
  }
}

async function importRemotes(file) {
  if (state.importInFlight) return;
  state.importInFlight = true;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const items = data.items || data.remotes || [];
    let processed = 0;
    for (const item of items) {
      const serial = item.serial || item;
      if (!serial) continue;
      await apiFetch('/api/remotes', {
        method: 'POST',
        body: JSON.stringify({ action: 'update', serial, name: item.name || '', enabled: item.enabled !== false, upsert: true })
      });
      processed += 1;
      if (processed % 5 === 0) {
        await new Promise((resolve) => scheduler.after(resolve, 0));
      }
    }
    await loadRemotes();
    showToast(`Zaimportowano ${processed} pilotow`, 'success');
  } catch (err) {
    const detail = err && err.data && (err.data.detail || err.data.error) ? (err.data.detail || err.data.error) : '';
    showToast(detail ? `Import nieudany: ${detail}` : 'Import nieudany', 'error');
  } finally {
    state.importInFlight = false;
  }
}

async function sendEmergencyStop() {
  try {
    await apiFetch('/api/control', { method: 'POST', body: JSON.stringify({ action: 'stop' }) });
    showToast('Wyslano STOP', 'success');
  } catch {
    showToast('Brak dostepu do sterowania', 'error');
  }
}

function connectWs() {
  if (connectWs._done) return;
  connectWs._done = true;

  const unsubscribe = wsManager.subscribe({
    open() {
      state.wsConnected = true;
      loadLastRemote();
    },
    close() {
      state.wsConnected = false;
    },
    stale() {
      state.wsConnected = false;
      loadLastRemote();
    },
    message(evt) {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'status' && msg.data && msg.data.remotes) {
          if (msg.data.remotes.last) updateLastRemote(msg.data.remotes.last);
          if (typeof msg.data.remotes.learnMode !== 'undefined') {
            if (Boolean(msg.data.remotes.learnMode) !== state.learnMode) {
              updateLearnUi(Boolean(msg.data.remotes.learnMode), msg.data.remotes.learnMode ? LEARN_WINDOW_MS : 0);
            }
          }
        } else if (msg.type === 'learn_mode') {
          updateLearnUi(Boolean(msg.enabled), msg.enabled ? LEARN_WINDOW_MS : 0);
        } else if (msg.type === 'learn') {
          showToast(`Sparowano nowego pilota ${msg.serial}`, 'success');
          loadRemotes();
          loadLastRemote();
        } else if (msg.type === 'test_remote') {
          loadLastRemote();
        }
      } catch {
        // ignore
      }
    }
  });

  scheduler.addCleanup(unsubscribe);
  wsManager.setVisibility(!document.hidden);
  wsManager.setOnline(navigator.onLine !== false);
  wsManager.connect();
}

core.bindPageLifecycle({
  onHide() {
    stopLastRemotePolling();
    apiClient.abort('remotes-list', 'page_hidden');
    apiClient.abort('remotes-learn-status', 'page_hidden');
    wsManager.setVisibility(false);
  },
  onShow() {
    wsManager.setVisibility(true);
    loadLastRemote();
    loadLearnStatus();
    startLastRemotePolling();
  },
  onWake() {
    wsManager.reconnect('wake');
    loadLastRemote();
    loadLearnStatus();
  },
  onOnline() {
    wsManager.setOnline(true);
    loadRemotes();
    loadLastRemote();
  },
  onOffline() {
    state.wsConnected = false;
    wsManager.setOnline(false);
  }
});

function setupListeners() {
  if (ui.globalStopBtn) ui.globalStopBtn.addEventListener('click', sendEmergencyStop);
  ui.learnToggle.addEventListener('change', () => setLearnMode(ui.learnToggle.checked));
  ui.listenBtn.addEventListener('click', () => setLearnMode(true));
  if (ui.stopLearnBtn) ui.stopLearnBtn.addEventListener('click', () => setLearnMode(false));

  if (ui.remoteSearch) {
    ui.remoteSearch.addEventListener('input', () => {
      state.searchQuery = ui.remoteSearch.value;
      renderRemotes();
    });
  }

  if (ui.saveCapturedBtn) {
    ui.saveCapturedBtn.addEventListener('click', () => {
      if (!state.lastRemote || !state.lastRemote.serial) return;
      openModal('add', {
        serial: state.lastRemote.serial,
        name: `Pilot ${state.lastRemote.serial}`,
        enabled: true,
      });
    });
  }

  ui.addRemoteBtn.addEventListener('click', () => openModal('add'));
  ui.remoteCancelBtn.addEventListener('click', closeModal);
  ui.remoteSaveBtn.addEventListener('click', async () => {
    const serial = parseInt(ui.remoteSerialInput.value, 10);
    const name = ui.remoteNameInput.value.trim();
    const enabled = ui.remoteEnabledInput.checked;
    if (!serial) {
      showToast('Podaj poprawne ID pilota', 'error');
      return;
    }
    if (state.editMode === 'add') {
      await addRemote(serial, name, enabled);
    } else {
      await updateRemote(state.editSerial, name, enabled);
    }
    closeModal();
  });

  if (ui.simRemoteBtn) ui.simRemoteBtn.addEventListener('click', openSimModal);
  if (ui.simCancelBtn) ui.simCancelBtn.addEventListener('click', closeSimModal);
  if (ui.simSendBtn) {
    ui.simSendBtn.addEventListener('click', async () => {
      const serial = parseInt(ui.simSerialInput.value, 10);
      const encript = parseInt(ui.simEncriptInput.value, 10) || 1;
      const btnToggle = Boolean(ui.simBtnToggle.checked);
      if (!serial) {
        showToast('Podaj Serial ID', 'error');
        return;
      }
      try {
        const res = await apiClient.request('/api/test_remote', {
          method: 'POST',
          body: JSON.stringify({ serial, encript, btnToggle }),
          responseType: 'json'
        });
        closeSimModal();
        const d = res.data || {};
        if (d.learned) {
          showToast(`Sparowano pilota ${serial}`, 'success');
          await loadRemotes();
        } else if (d.authorized) {
          showToast(`Autoryzowano pilota ${serial}`, 'success');
        } else {
          showToast(`Odebrano nieznany serial ${serial}`, 'info');
        }
        await loadLastRemote();
      } catch {
        showToast('Blad symulacji pilota', 'error');
      }
    });
  }

  ui.exportRemotesBtn.addEventListener('click', exportRemotes);
  ui.importRemotesBtn.addEventListener('click', () => ui.importRemotesFile.click());
  ui.importRemotesFile.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) importRemotes(file);
    e.target.value = '';
  });

  ui.confirmYes.addEventListener('click', async () => {
    if (state.pendingConfirm) await state.pendingConfirm();
    closeConfirm();
  });
  ui.confirmNo.addEventListener('click', closeConfirm);
  scheduler.every(tickLearnCountdown, 500);
}

window.addEventListener('load', async () => {
  await core.ensurePreferredBaseUrlLoaded({ navigate: true, tokenKey });
  if (core.isRedirectingToPreferredBase()) return;
  setupListeners();
  loadRemotes();
  loadLearnStatus();
  loadLastRemote();
  startLastRemotePolling();
  connectWs();
});
