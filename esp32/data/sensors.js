const qs = (id) => document.getElementById(id);

const els = {
  limitsEnabled: qs('limitsEnabled'),
  limitOpenEnabled: qs('limitOpenEnabled'),
  limitCloseEnabled: qs('limitCloseEnabled'),
  limitOpen: qs('limitOpen'),
  limitClose: qs('limitClose'),
  limitOpenRaw: qs('limitOpenRaw'),
  limitCloseRaw: qs('limitCloseRaw'),
  stopInput: qs('stopInput'),
  obstacleInput: qs('obstacleInput'),
  buttonInput: qs('buttonInput'),
  photocellEnabled: qs('photocellEnabled'),
  photocellBlocked: qs('photocellBlocked'),
  photocellRaw: qs('photocellRaw'),
  homingActive: qs('homingActive'),
  homingReason: qs('homingReason'),
  homingCertain: qs('homingCertain'),
  homingLocked: qs('homingLocked'),
  homingSafetyReason: qs('homingSafetyReason'),
  fsTotal: qs('fsTotal'),
  fsUsed: qs('fsUsed'),
  fsFree: qs('fsFree'),
  fsUsedPct: qs('fsUsedPct'),
  fsConfigSize: qs('fsConfigSize'),
  fsSaveError: qs('fsSaveError'),
  remotesSaveError: qs('remotesSaveError'),
  jsonParseError: qs('jsonParseError'),
  hbDiagRpm: qs('hbDiagRpm'),
  hbDiagPower: qs('hbDiagPower'),
  hbDiagArmed: qs('hbDiagArmed'),
  hbDiagFault: qs('hbDiagFault'),
  hbDiagAges: qs('hbDiagAges'),
  hbDiagRx: qs('hbDiagRx'),
  hbRefLoss: qs('hbRefLoss'),
  posRawFiltered: qs('posRawFiltered'),
  posCtrlMm: qs('posCtrlMm'),
  posFinalErr: qs('posFinalErr'),
  diagWifiMode: qs('diagWifiMode'),
  diagWifiIp: qs('diagWifiIp'),
  diagWifiApFallback: qs('diagWifiApFallback'),
  diagWifiReconnects: qs('diagWifiReconnects'),
  diagWifiDisconnectMs: qs('diagWifiDisconnectMs'),
  diagMqttState: qs('diagMqttState'),
  diagHeap: qs('diagHeap'),
  diagMaxAlloc: qs('diagMaxAlloc'),
  diagBootReset: qs('diagBootReset'),
  diagWsLoop: qs('diagWsLoop'),
  crashValid: qs('crashValid'),
  crashReason: qs('crashReason'),
  crashTaskPc: qs('crashTaskPc'),
  otaRunningPart: qs('otaRunningPart'),
  otaLastGood: qs('otaLastGood'),
  otaTrialConfirmed: qs('otaTrialConfirmed'),
  otaCrashCount: qs('otaCrashCount'),
  diagBuildInfo: qs('diagBuildInfo'),
  loopTimingBody: qs('loopTimingBody'),
  diagErrorCenter: qs('diagErrorCenter'),
  diagSummaryBadge: qs('diagSummaryBadge'),
  diagUpdatedAt: qs('diagUpdatedAt'),
  diagIssueList: qs('diagIssueList'),
  diagRefreshBtn: qs('diagRefreshBtn'),
  diagWifiReconnectBtn: qs('diagWifiReconnectBtn'),
  globalStopBtn: qs('globalStopBtn'),
  toast: qs('toast'),
};

const core = window.GateOSWeb;
const logger = core.createLogger('sensors');
const apiClient = core.createApiClient({ tokenKey: 'apiToken', logger: core.createLogger('sensors-api'), defaultTimeoutMs: 2500 });
const scheduler = core.createScheduler();

const state = {
  intervalStarted: false,
  inFlight: false,
};

function setText(el, value) {
  if (!el) return;
  const next = value === undefined || value === null || value === '' ? '-' : `${value}`;
  if (el.textContent !== next) el.textContent = next;
}

function showToast(msg, type = 'info') {
  if (!els.toast) return;
  els.toast.textContent = msg;
  els.toast.className = `toast show ${type}`;
  setTimeout(() => { els.toast.className = 'toast'; }, 2400);
}

function boolLabelUnknown(value) {
  if (typeof value !== 'boolean') return 'NO DATA';
  return value ? 'YES' : 'NO';
}

function fmtMb(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes < 0) return 'NO DATA';
  return (bytes / (1024 * 1024)).toFixed(2);
}

function fmtKb(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes < 0) return '-';
  return `${Math.round(bytes / 1024)} KB`;
}

function buildDiagnosticsIssues(status, diag, fsStatus) {
  const issues = [];
  const gate = status?.gate || {};
  const hb = status?.hb || {};
  const inputs = status?.inputs || {};
  const wifi = diag?.wifi || status?.wifi || {};
  const mqtt = status?.mqtt || {};
  const homing = diag?.homing || status?.homing || {};
  const severity = (gate.faultSeverity || 'none').toLowerCase();

  if (severity !== 'none' || gate.state === 'error') {
    issues.push({
      level: severity === 'fatal_fault' || gate.state === 'error' ? 'fatal' : 'warn',
      tag: (severity || 'fault').toUpperCase(),
      title: `Blad sterownika bramy (${diag?.gate?.faultReasonLabel || gate.faultReason || 'fault'})`,
      detail: `Kod: ${gate.faultCode ?? 0} · Stop: ${diag?.gate?.stopReasonLabel || gate.stopReason || '-'} · Warnings: ${gate.warningCount ?? 0} · SoftFaults: ${gate.softFaultCount ?? 0}`
    });
  }
  if (typeof hb.fault === 'number' && hb.fault > 0) {
    issues.push({
      level: 'fatal',
      tag: `HB #${hb.fault}`,
      title: 'Blad telemetrii Hoverboard UART',
      detail: `Kod bledu z silnika: ${hb.fault}`
    });
  }
  if (diag?.hoverUart?.rxBadLines > 0) {
    issues.push({
      level: 'warn',
      tag: 'UART CRC',
      title: 'Bledne ramki UART Hoverboard',
      detail: `Odrzucone linie: ${diag.hoverUart.rxBadLines} / ${diag.hoverUart.rxLines ?? 0}`
    });
  }
  if (diag?.hoverLink?.refLossCount > 0) {
    issues.push({
      level: 'warn',
      tag: 'REF LOSS',
      title: 'Utrata odniesienia dystansu Hoverboard',
      detail: `Liczba zdarzen: ${diag.hoverLink.refLossCount}`
    });
  }
  if (inputs.photocellBlocked) {
    issues.push({
      level: 'warn',
      tag: 'FOTOKOMORKA',
      title: 'Przerwana wiazka fotokomorki',
      detail: 'Ruch zamykania zablokowany.'
    });
  }
  if (inputs.limitOpen && inputs.limitClose) {
    issues.push({
      level: 'fatal',
      tag: 'KRANCOWKI',
      title: 'Konflikt krancowek OPEN i CLOSE aktywne jednoczesnie',
      detail: 'Zweryfikuj piny oraz polaryzacje wejsc.'
    });
  }
  if (homing.safetyLocked || (homing.positionCertain === false && homing.reason)) {
    issues.push({
      level: homing.safetyLocked ? 'fatal' : 'warn',
      tag: 'HOMING',
      title: homing.safetyLocked ? 'Blokada bezpieczenstwa pozycji' : 'Pozycja niepewna (wymagane bazowanie)',
      detail: homing.safetyReason || homing.reason || '-'
    });
  }
  if (wifi.apFallback || wifi.connected === false) {
    issues.push({
      level: 'warn',
      tag: wifi.apFallback ? 'AP FALLBACK' : 'WIFI OFF',
      title: wifi.apFallback ? 'Aktywny awaryjny tryb AP' : 'WiFi rozlaczone',
      detail: `Proby reconnect: ${wifi.reconnectCount ?? 0}`
    });
  }
  if (mqtt.enabled && !mqtt.connected) {
    issues.push({
      level: 'warn',
      tag: 'MQTT OFF',
      title: 'Broker MQTT rozlaczony',
      detail: mqtt.error || 'Brak polaczenia z brokerem'
    });
  }
  if (diag?.lastCrash?.valid) {
    issues.push({
      level: 'warn',
      tag: 'LAST CRASH',
      title: `Poprzedni crash (${diag.lastCrash.resetReason || 'panic'})`,
      detail: `Task: ${diag.lastCrash.task || '-'} · PC: ${diag.lastCrash.pc || '-'}`
    });
  }
  if (diag?.otaGuard?.trial) {
    issues.push({
      level: 'warn',
      tag: 'OTA TRIAL',
      title: 'Nowa wersja w fazie probnej',
      detail: `Partycja: ${diag.otaGuard.running} · Crashe: ${diag.otaGuard.crashCount ?? 0}`
    });
  }
  if (fsStatus?.last_save_error) {
    issues.push({
      level: 'warn',
      tag: 'CONFIG FS',
      title: 'Blad zapisu config.json',
      detail: fsStatus.last_save_error
    });
  }
  if (diag?.remotes?.lastSaveError) {
    issues.push({
      level: 'warn',
      tag: 'REMOTES FS',
      title: 'Blad zapisu remotes.json',
      detail: diag.remotes.lastSaveError
    });
  }
  if (diag?.json?.lastBadErr) {
    issues.push({
      level: 'warn',
      tag: 'JSON API',
      title: `Ostatni blad JSON (${diag.json.lastBadTag || '-'})`,
      detail: diag.json.lastBadErr
    });
  }
  return issues;
}

function renderIssues(issues) {
  if (!els.diagErrorCenter || !els.diagIssueList || !els.diagSummaryBadge) return;
  const hasFatal = issues.some((i) => i.level === 'fatal');
  const hasWarn = issues.some((i) => i.level === 'warn');

  els.diagErrorCenter.classList.toggle('has-fatal', hasFatal);
  els.diagErrorCenter.classList.toggle('has-warn', !hasFatal && hasWarn);
  els.diagErrorCenter.classList.toggle('is-healthy', issues.length === 0);

  if (hasFatal) {
    els.diagSummaryBadge.textContent = `${issues.length} KRYTYCZNE`;
    els.diagSummaryBadge.className = 'status-pill fatal';
  } else if (issues.length > 0) {
    els.diagSummaryBadge.textContent = `${issues.length} OSTRZEZEN`;
    els.diagSummaryBadge.className = 'status-pill warn';
  } else {
    els.diagSummaryBadge.textContent = 'BRAK BLEDOW';
    els.diagSummaryBadge.className = 'status-pill ok';
  }

  const fragment = document.createDocumentFragment();
  if (!issues.length) {
    const li = document.createElement('li');
    li.className = 'issue-item ok';
    const d = document.createElement('div');
    const st = document.createElement('strong');
    st.textContent = 'Brak wykrytych bledow';
    const sp = document.createElement('span');
    sp.textContent = 'Wszystkie parametry sprzetowe i programowe sa w normie.';
    d.append(st, sp);
    const tag = document.createElement('span');
    tag.className = 'issue-tag';
    tag.textContent = 'OK';
    li.append(d, tag);
    fragment.appendChild(li);
  } else {
    issues.forEach((issue) => {
      const li = document.createElement('li');
      li.className = `issue-item ${issue.level}`;
      const d = document.createElement('div');
      const st = document.createElement('strong');
      st.textContent = issue.title;
      const sp = document.createElement('span');
      sp.textContent = issue.detail;
      d.append(st, sp);
      const tag = document.createElement('span');
      tag.className = 'issue-tag';
      tag.textContent = issue.tag;
      li.append(d, tag);
      fragment.appendChild(li);
    });
  }
  els.diagIssueList.replaceChildren(fragment);
}

function renderLoopTiming(loopTiming) {
  if (!els.loopTimingBody) return;
  if (!loopTiming || typeof loopTiming !== 'object') {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 4;
    cell.textContent = 'Brak danych /api/diagnostics (moze wymagac tokenu API).';
    row.appendChild(cell);
    els.loopTimingBody.replaceChildren(row);
    return;
  }

  const keys = ['wifi', 'configApply', 'mqtt', 'arduinoOta', 'otaGuard', 'webSocket', 'webMaintenance'];
  const fragment = document.createDocumentFragment();
  keys.forEach((k) => {
    const item = loopTiming[k];
    if (!item || typeof item !== 'object') return;
    const tr = document.createElement('tr');
    const nameTd = document.createElement('td');
    nameTd.dataset.label = 'Modul';
    nameTd.textContent = k;
    const callsTd = document.createElement('td');
    callsTd.dataset.label = 'Wywolania';
    callsTd.dataset.mono = 'true';
    callsTd.textContent = item.calls ?? '-';
    const lastTd = document.createElement('td');
    lastTd.dataset.label = 'Ostatni (us)';
    lastTd.dataset.mono = 'true';
    lastTd.textContent = item.lastUs ?? '-';
    const maxTd = document.createElement('td');
    maxTd.dataset.label = 'Max (us)';
    maxTd.dataset.mono = 'true';
    maxTd.textContent = item.maxUs ?? '-';
    tr.append(nameTd, callsTd, lastTd, maxTd);
    fragment.appendChild(tr);
  });
  els.loopTimingBody.replaceChildren(fragment);
}

async function loadDiagnostics() {
  if (document.hidden || state.inFlight) return;
  state.inFlight = true;
  try {
    const [statusRes, diagRes, fsRes] = await Promise.allSettled([
      apiClient.request('/api/status', { requestKey: 'sensors-status', timeoutMs: 2500, responseType: 'json' }),
      apiClient.request('/api/diagnostics', { requestKey: 'sensors-diag', timeoutMs: 2500, responseType: 'json' }),
      apiClient.request('/api/fs_status', { requestKey: 'sensors-fs', timeoutMs: 2500, responseType: 'json' }),
    ]);

    const status = statusRes.status === 'fulfilled' ? statusRes.value.data : null;
    const diag = diagRes.status === 'fulfilled' ? diagRes.value.data : null;
    const fsStatus = fsRes.status === 'fulfilled' ? fsRes.value.data : null;

    if (!status && !diag) throw new Error('no_data');

    const limits = status?.limits || {};
    const inputs = status?.inputs || {};
    const io = status?.io || {};
    setText(els.limitsEnabled, boolLabelUnknown(limits.enabled));
    setText(els.limitOpenEnabled, boolLabelUnknown(limits.openEnabled));
    setText(els.limitCloseEnabled, boolLabelUnknown(limits.closeEnabled));
    setText(els.limitOpen, boolLabelUnknown(inputs.limitOpen));
    setText(els.limitClose, boolLabelUnknown(inputs.limitClose));
    setText(els.limitOpenRaw, boolLabelUnknown(inputs.limitOpenRaw));
    setText(els.limitCloseRaw, boolLabelUnknown(inputs.limitCloseRaw));
    setText(els.stopInput, boolLabelUnknown(io.stop));
    setText(els.obstacleInput, boolLabelUnknown(io.obstacle));
    setText(els.buttonInput, boolLabelUnknown(io.button));
    setText(els.photocellEnabled, boolLabelUnknown(inputs.photocellEnabled));
    setText(els.photocellBlocked, boolLabelUnknown(inputs.photocellBlocked));
    setText(els.photocellRaw, boolLabelUnknown(inputs.photocellRaw));

    const homing = diag?.homing || status?.homing || {};
    setText(els.homingActive, boolLabelUnknown(homing.active));
    setText(els.homingReason, homing.reason || '-');
    setText(els.homingCertain, boolLabelUnknown(homing.positionCertain));
    setText(els.homingLocked, boolLabelUnknown(homing.safetyLocked));
    setText(els.homingSafetyReason, homing.safetyReason || '-');

    const fs = fsStatus || status?.fs || {};
    const total = typeof fs.totalBytes === 'number' ? fs.totalBytes : -1;
    const used = typeof fs.usedBytes === 'number' ? fs.usedBytes : -1;
    const free = total >= 0 && used >= 0 ? Math.max(0, total - used) : -1;
    const usedPct = total > 0 && used >= 0 ? `${((used / total) * 100).toFixed(1)}%` : 'NO DATA';
    setText(els.fsTotal, fmtMb(total));
    setText(els.fsUsed, fmtMb(used));
    setText(els.fsFree, fmtMb(free));
    setText(els.fsUsedPct, usedPct);
    setText(els.fsConfigSize, typeof fs.config_size === 'number' ? `${fs.config_size} B` : '-');
    setText(els.fsSaveError, fs.last_save_error || 'brak');
    setText(els.remotesSaveError, diag?.remotes?.lastSaveError || status?.remotes?.lastSaveError || 'brak');
    setText(els.jsonParseError, diag?.json?.lastBadErr || 'brak');

    const hb = diag?.hoverUart || status?.hb || {};
    setText(els.hbDiagRpm, `${hb.rpm ?? '-'} RPM / dir ${hb.dir ?? '-'}`);
    setText(els.hbDiagPower, `${typeof hb.iA === 'number' ? `${hb.iA.toFixed(2)} A` : '-'} / ${typeof hb.batV === 'number' ? `${hb.batV.toFixed(1)} V` : '-'}`);
    setText(els.hbDiagArmed, `${hb.armed ? 'ARM' : 'OFF'} / CHG ${hb.chargerConnected ? 'YES' : 'NO'}`);
    setText(els.hbDiagFault, hb.fault === 0 ? 'OK (0)' : (hb.fault ?? '-'));
    setText(els.hbDiagAges, `${hb.telAgeMs ?? '-'} ms / ${hb.cmdAgeMs ?? '-'} ms`);
    setText(els.hbDiagRx, `${hb.rxLines ?? '-'} / ${hb.rxTelLines ?? '-'} / ${hb.rxBadLines ?? '-'}`);
    setText(els.hbRefLoss, diag?.hoverLink?.refLossCount ?? 0);

    const pos = diag?.position || {};
    setText(els.posRawFiltered, typeof pos.positionMetersRaw === 'number' ? `${pos.positionMetersRaw.toFixed(3)} / ${Number(pos.positionMetersFiltered || 0).toFixed(3)} m` : '-');
    setText(els.posCtrlMm, typeof pos.positionMmCtrl === 'number' ? `${pos.positionMmCtrl} mm` : '-');
    setText(els.posFinalErr, typeof pos.finalErrorMm === 'number' ? `${pos.finalErrorMm} mm` : '-');

    const wifi = diag?.wifi || status?.wifi || {};
    const mqtt = status?.mqtt || {};
    const rt = diag?.runtime || status?.runtime || {};
    setText(els.diagWifiMode, `${wifi.mode || '-'} / ${wifi.ssid || '-'}`);
    setText(els.diagWifiIp, `${wifi.ip || '-'} (${wifi.connected ? `${wifi.rssi} dBm` : 'offline'})`);
    setText(els.diagWifiApFallback, wifi.apFallback ? 'AKTYWNY' : 'nie');
    setText(els.diagWifiReconnects, wifi.reconnectCount ?? 0);
    setText(els.diagWifiDisconnectMs, wifi.disconnectMs ? `${Math.round(wifi.disconnectMs / 1000)} s` : '0 s');
    setText(els.diagMqttState, mqtt.enabled ? (mqtt.connected ? 'Polaczony' : `Rozlaczony (${mqtt.error || 'err'})`) : 'Wylaczony');
    setText(els.diagHeap, `${fmtKb(rt.freeHeap)} / ${fmtKb(rt.minFreeHeap)}`);
    setText(els.diagMaxAlloc, fmtKb(rt.maxAllocHeap));
    setText(els.diagBootReset, `#${rt.bootCount ?? '-'} / ${rt.resetReason || '-'}`);
    setText(els.diagWsLoop, `${rt.wsClients ?? '-'} / ${rt.mainLoopAgeMs ?? '-'} ms`);

    const crash = diag?.lastCrash || {};
    setText(els.crashValid, crash.valid ? 'TAK' : 'nie');
    setText(els.crashReason, crash.resetReason || '-');
    setText(els.crashTaskPc, crash.valid ? `${crash.task || '-'} @ ${crash.pc || '-'}` : '-');
    const guard = diag?.otaGuard || {};
    setText(els.otaRunningPart, guard.running || '-');
    setText(els.otaLastGood, guard.lastGood || '-');
    setText(els.otaTrialConfirmed, guard.running ? `${guard.trial ? 'TRIAL' : 'OK'} / ${guard.confirmed ? 'CONFIRMED' : 'PENDING'}` : '-');
    setText(els.otaCrashCount, guard.crashCount ?? '-');
    setText(els.diagBuildInfo, diag?.build ? `${diag.build} (${diag.buildChip || 'ESP32'})` : (status?.build || '-'));

    renderLoopTiming(diag?.loopTiming);
    renderIssues(buildDiagnosticsIssues(status, diag, fsStatus));
    setText(els.diagUpdatedAt, `Ostatni odczyt: ${new Date().toLocaleTimeString()}`);
  } catch {
    renderIssues([{ level: 'warn', tag: 'OFFLINE', title: 'Brak odczytu ze sterownika', detail: 'Sprawdz polaczenie sieciowe lub token API.' }]);
  } finally {
    state.inFlight = false;
  }
}

async function triggerWifiReconnect() {
  try {
    await apiClient.request('/api/wifi/reconnect', { method: 'POST', body: '{}', responseType: 'json' });
    showToast('Zlecono ponowne laczenie WiFi', 'success');
    setTimeout(loadDiagnostics, 1500);
  } catch {
    showToast('Nie udalo sie zlecic reconnect WiFi', 'error');
  }
}

async function sendEmergencyStop() {
  try {
    await apiClient.request('/api/control', {
      method: 'POST',
      body: JSON.stringify({ action: 'stop' }),
      responseType: 'json'
    });
    showToast('Wyslano STOP', 'success');
  } catch {
    showToast('Brak dostepu do sterowania', 'error');
  }
}

function startPollingOnce() {
  if (state.intervalStarted) return;
  state.intervalStarted = true;
  scheduler.every(loadDiagnostics, 5000);
}

core.bindPageLifecycle({
  onHide() {
    apiClient.abort('sensors-status', 'page_hidden');
    apiClient.abort('sensors-diag', 'page_hidden');
    apiClient.abort('sensors-fs', 'page_hidden');
  },
  onShow() { loadDiagnostics(); },
  onWake() { loadDiagnostics(); },
  onOnline() { loadDiagnostics(); },
  onOffline() { logger.debug('offline'); }
});

window.addEventListener('load', async () => {
  await core.ensurePreferredBaseUrlLoaded({ navigate: true, tokenKey: 'apiToken' });
  if (core.isRedirectingToPreferredBase()) return;
  if (els.globalStopBtn) els.globalStopBtn.addEventListener('click', sendEmergencyStop);
  if (els.diagRefreshBtn) els.diagRefreshBtn.addEventListener('click', loadDiagnostics);
  if (els.diagWifiReconnectBtn) els.diagWifiReconnectBtn.addEventListener('click', triggerWifiReconnect);
  loadDiagnostics();
  startPollingOnce();
});
