const qs = (id) => document.getElementById(id);
const tokenKey = 'apiToken';
const core = window.GateOSWeb;
const logger = core.createLogger('dashboard');
const apiClient = core.createApiClient({ tokenKey, logger: core.createLogger('dashboard-api') });
const scheduler = core.createScheduler();
const wsManager = core.createWebSocketManager({
  key: 'gateos-dashboard-ws',
  path: '/ws',
  logger: core.createLogger('dashboard-ws'),
  baseDelayMs: 3000,
  maxDelayMs: 30000,
  cooldownMs: 30000,
  maxRapidFailures: 3,
  heartbeatIntervalMs: 15000,
  staleTimeoutMs: 45000,
});

const scheduleLiteRender = core.createRafBatcher((data) => updateStatusLite(data));
const scheduleFullRender = core.createRafBatcher((data) => {
  updateStatus(data);
  if (data && Array.isArray(data.events)) {
    state.events = data.events.slice().reverse();
    renderEvents();
  }
});

const ui = {
  gateState: qs('gateState'),
  gateProgress: qs('gateProgress'),
  gatePercent: qs('gatePercent'),
  gatePosMeters: qs('gatePosMeters'),
  gateLeafRect: qs('gateLeafRect'),
  gateTargetMarker: qs('gateTargetMarker'),
  svgLimitCloseDot: qs('svgLimitCloseDot'),
  svgLimitOpenDot: qs('svgLimitOpenDot'),
  svgPhotocellLine: qs('svgPhotocellLine'),
  gateVizModeLabel: qs('gateVizModeLabel'),
  safetyBadge: qs('safetyBadge'),
  controlBadge: qs('controlBadge'),
  wifiChip: qs('wifiChip'),
  mqttChip: qs('mqttChip'),
  limitsChip: qs('limitsChip'),
  limitOpenChip: qs('limitOpenChip'),
  limitCloseChip: qs('limitCloseChip'),
  photocellChip: qs('photocellChip'),
  uptimeChip: qs('uptimeChip'),
  wifiReconnectDashBtn: qs('wifiReconnectDashBtn'),
  errorCenter: qs('errorCenter'),
  errorSummaryBadge: qs('errorSummaryBadge'),
  issueList: qs('issueList'),
  ipValue: qs('ipValue'),
  rssiValue: qs('rssiValue'),
  wifiModeValue: qs('wifiModeValue'),
  lastRemoteValue: qs('lastRemoteValue'),
  hbDistValue: qs('hbDistValue'),
  hbBatValue: qs('hbBatValue'),
  hbIAValue: qs('hbIAValue'),
  hbArmedValue: qs('hbArmedValue'),
  hbRpmValue: qs('hbRpmValue'),
  hbFaultValue: qs('hbFaultValue'),
  hbTelAgeValue: qs('hbTelAgeValue'),
  hbCmdAgeValue: qs('hbCmdAgeValue'),
  maxDistanceValue: qs('maxDistanceValue'),
  targetPositionValue: qs('targetPositionValue'),
  gateStopReasonValue: qs('gateStopReasonValue'),
  faultSeverityValue: qs('faultSeverityValue'),
  faultCodeValue: qs('faultCodeValue'),
  faultReasonValue: qs('faultReasonValue'),
  warningCountValue: qs('warningCountValue'),
  softFaultCountValue: qs('softFaultCountValue'),
  stopReasonValue: qs('stopReasonValue'),
  diagUptimeValue: qs('diagUptimeValue'),
  resetReasonValue: qs('resetReasonValue'),
  eventList: qs('eventList'),
  eventFilter: qs('eventFilter'),
  toast: qs('toast'),
  safetyAlert: qs('safetyAlert'),
  openBtn: qs('openBtn'),
  closeBtn: qs('closeBtn'),
  stopBtn: qs('stopBtn'),
  globalStopBtn: qs('globalStopBtn'),
  toggleBtn: qs('toggleBtn'),
  zeroBtn: qs('zeroBtn'),
  toggleMode: qs('toggleMode'),
};

const state = {
  events: [],
  filter: 'all',
  toggleMode: false,
  currentFaultSeverity: 'none',
  intervalsStarted: false,
  statusLiteInFlight: false,
  statusFullInFlight: false,
  diagInFlight: false,
  wsConnected: false,
  lastStatus: null,
  lastDiag: null,
  eventListSignature: '',
  issueListSignature: '',
  maxDistanceM: 0,
};

async function apiFetch(path, options = {}) {
  const result = await apiClient.request(path, {
    ...options,
    responseType: 'raw'
  });
  return result.res;
}

function showToast(message, type = 'info') {
  if (!ui.toast) return;
  ui.toast.textContent = message;
  ui.toast.className = `toast show ${type}`;
  setTimeout(() => { ui.toast.className = 'toast'; }, 2400);
}

function formatUptime(ms) {
  if (!ms && ms !== 0) return '--';
  const sec = Math.floor(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}h ${m}m ${s}s`;
}

function formatDistance(distMm) {
  if (distMm === undefined || distMm === null) return '--';
  if (distMm < 0) return '---';
  return `${distMm} mm (${(distMm / 1000).toFixed(2)} m)`;
}

function formatBattery(batV) {
  if (batV === undefined || batV === null) return 'brak danych';
  if (typeof batV !== 'number' || !Number.isFinite(batV) || batV <= 0) return '---';
  return `${batV.toFixed(1)} V`;
}

function stopReasonLabel(code) {
  const map = {
    0: 'none',
    1: 'user',
    2: 'soft_limit',
    3: 'tel_timeout',
    4: 'tel_stall',
    5: 'hover_fault',
    6: 'limit_open',
    7: 'limit_close',
    8: 'obstacle',
    9: 'error',
    10: 'over_current',
  };
  return map[code] || 'unknown';
}

function normalizeFaultSeverity(severity, gateState = '') {
  const value = typeof severity === 'string' ? severity.toLowerCase() : '';
  if (value === 'warning' || value === 'soft_fault' || value === 'fatal_fault') return value;
  return gateState === 'error' ? 'fatal_fault' : 'none';
}

function faultSeverityLabel(severity) {
  switch (normalizeFaultSeverity(severity)) {
    case 'warning': return 'WARNING';
    case 'soft_fault': return 'SOFT_FAULT';
    case 'fatal_fault': return 'FATAL_FAULT';
    default: return '';
  }
}

function safetyBadgeLabel(severity) {
  const normalized = normalizeFaultSeverity(severity);
  return normalized === 'none' ? 'OK' : faultSeverityLabel(normalized);
}

function safetyBadgeClass(severity) {
  switch (normalizeFaultSeverity(severity)) {
    case 'warning': return 'warn';
    case 'soft_fault': return 'soft';
    case 'fatal_fault': return 'fatal';
    default: return 'ok';
  }
}

function isFatalFault(severity) {
  return normalizeFaultSeverity(severity) === 'fatal_fault';
}

function setText(el, value) {
  if (!el) return;
  const next = value === undefined || value === null || value === '' ? '-' : `${value}`;
  if (el.textContent !== next) el.textContent = next;
}

function setChip(el, text, stateCls) {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  el.classList.remove('success', 'warn', 'danger');
  if (stateCls) el.classList.add(stateCls);
}

function updateGateVisualizer(percent, targetPercent, limitOpen, limitClose, photocellBlocked, gateStateRaw) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  if (ui.gateProgress) ui.gateProgress.style.width = `${p}%`;
  if (ui.gatePercent) ui.gatePercent.textContent = `${Math.round(p)}`;

  if (ui.gateLeafRect) {
    // Track X runs from 24 (0%) to 536 (100%); leaf width shrinks/slides cleanly from closed to open.
    const x = 24 + (p / 100) * (536 - 24 - 110);
    ui.gateLeafRect.setAttribute('x', x.toFixed(1));
    ui.gateLeafRect.setAttribute('width', '110');
    const color = gateStateRaw === 'error'
      ? '#f87171'
      : gateStateRaw === 'closing'
        ? '#fbbf24'
        : gateStateRaw === 'open'
          ? '#4ade80'
          : '#38bdf8';
    ui.gateLeafRect.setAttribute('stroke', color);
    ui.gateLeafRect.setAttribute('fill', color);
  }
  if (ui.gateTargetMarker) {
    if (typeof targetPercent === 'number' && Number.isFinite(targetPercent)) {
      const tp = Math.max(0, Math.min(100, targetPercent));
      const tx = 24 + (tp / 100) * (536 - 24);
      ui.gateTargetMarker.setAttribute('x1', tx.toFixed(1));
      ui.gateTargetMarker.setAttribute('x2', tx.toFixed(1));
      ui.gateTargetMarker.setAttribute('opacity', '0.85');
    } else {
      ui.gateTargetMarker.setAttribute('opacity', '0');
    }
  }
  if (ui.svgLimitCloseDot) {
    ui.svgLimitCloseDot.setAttribute('fill', limitClose ? '#4ade80' : '#1e293b');
    ui.svgLimitCloseDot.setAttribute('stroke', limitClose ? '#bbf7d0' : '#64748b');
  }
  if (ui.svgLimitOpenDot) {
    ui.svgLimitOpenDot.setAttribute('fill', limitOpen ? '#4ade80' : '#1e293b');
    ui.svgLimitOpenDot.setAttribute('stroke', limitOpen ? '#bbf7d0' : '#64748b');
  }
  if (ui.svgPhotocellLine) {
    ui.svgPhotocellLine.setAttribute('stroke', photocellBlocked ? '#f87171' : '#16a34a');
    ui.svgPhotocellLine.setAttribute('stroke-dasharray', photocellBlocked ? '2 6' : '6 4');
  }
}

function collectSystemIssues(status, diag) {
  const issues = [];
  if (!status) return issues;
  const gate = status.gate || {};
  const wifi = status.wifi || {};
  const mqtt = status.mqtt || {};
  const hb = status.hb || {};
  const inputs = status.inputs || {};
  const homing = status.homing || {};
  const rt = status.runtime || {};
  const gateStateRaw = (gate.state || '').toLowerCase();
  const severity = normalizeFaultSeverity(gate.faultSeverity, gateStateRaw);

  if (severity !== 'none') {
    const level = severity === 'fatal_fault' ? 'fatal' : 'warn';
    const reason = stopReasonLabel(gate.faultReason);
    issues.push({
      level,
      tag: faultSeverityLabel(severity),
      title: `Blad sterownika bramy${reason !== 'none' ? ` (${reason})` : ''}`,
      detail: `Kod: ${gate.faultCode ?? 0}, stop: ${stopReasonLabel(gate.stopReason)}, warnings: ${gate.warningCount ?? 0}, softFaults: ${gate.softFaultCount ?? 0}`
    });
  }

  if (typeof hb.fault === 'number' && hb.fault > 0) {
    issues.push({
      level: 'fatal',
      tag: `HB #${hb.fault}`,
      title: 'Blad sterownika silnika (Hoverboard)',
      detail: `Kod bledu telemetrii: ${hb.fault}`
    });
  }

  if (hb.enabled !== false && typeof hb.telAgeMs === 'number' && hb.telAgeMs > 1500) {
    issues.push({
      level: 'warn',
      tag: 'UART AGE',
      title: 'Opozniona telemetria Hoverboard',
      detail: `Ostatnia ramka ${hb.telAgeMs} ms temu`
    });
  }

  if (inputs.photocellBlocked) {
    issues.push({
      level: 'warn',
      tag: 'FOTOKOMORKA',
      title: 'Fotokomorka przerwana',
      detail: 'Wiazka przeszkodowa aktywna — zamykanie wstrzymane.'
    });
  }

  if (inputs.limitOpen && inputs.limitClose) {
    issues.push({
      level: 'fatal',
      tag: 'KRANCOWKI',
      title: 'Jednoczesny sygnal OPEN i CLOSE',
      detail: 'Sprawdz okablowanie oraz polaryzacje krancowek w Ustawieniach.'
    });
  }

  if (homing.safetyLocked || (homing.positionCertain === false && homing.reason)) {
    issues.push({
      level: homing.safetyLocked ? 'fatal' : 'warn',
      tag: 'HOMING',
      title: homing.safetyLocked ? 'Blokada bezpieczenstwa pozycji' : 'Pozycja po restarcie wymaga bazowania',
      detail: `Powod: ${homing.safetyReason || homing.reason || 'nieznany'}`
    });
  }

  if (wifi.apFallback || !wifi.connected) {
    issues.push({
      level: 'warn',
      tag: wifi.apFallback ? 'AP FALLBACK' : 'WIFI OFF',
      title: wifi.apFallback ? 'Sterownik pracuje w trybie awaryjnego AP' : 'Brak polaczenia z siecia WiFi',
      detail: `Ponowne proby: ${wifi.reconnectCount ?? 0}${wifi.disconnectMs ? `, rozlaczono od ${Math.round(wifi.disconnectMs / 1000)}s` : ''}`
    });
  }

  if (mqtt.enabled && !mqtt.connected) {
    issues.push({
      level: 'warn',
      tag: 'MQTT OFF',
      title: 'Brak polaczenia z brokerem MQTT',
      detail: mqtt.error ? `Blad: ${mqtt.error}` : 'Oczekiwanie na polaczenie z brokerem.'
    });
  }

  if (diag) {
    if (diag.lastCrash && diag.lastCrash.valid) {
      issues.push({
        level: 'warn',
        tag: 'CRASH LOG',
        title: `Zapisany poprzedni crash (${diag.lastCrash.resetReason || 'panic'})`,
        detail: `Zadanie: ${diag.lastCrash.task || '-'}, PC: ${diag.lastCrash.pc || '-'}`
      });
    }
    if (diag.otaGuard && diag.otaGuard.trial) {
      issues.push({
        level: 'warn',
        tag: 'OTA TRIAL',
        title: 'Nowy firmware w fazie testowej (trial)',
        detail: `Partycja ${diag.otaGuard.running || '-'}, bledy: ${diag.otaGuard.crashCount ?? 0}`
      });
    }
    if (diag.remotes && diag.remotes.lastSaveError) {
      issues.push({
        level: 'warn',
        tag: 'REMOTES FS',
        title: 'Blad zapisu pilotow w LittleFS',
        detail: diag.remotes.lastSaveError
      });
    }
    if (diag.json && diag.json.lastBadErr) {
      issues.push({
        level: 'warn',
        tag: 'JSON API',
        title: `Odrzucony payload (${diag.json.lastBadTag || 'API'})`,
        detail: diag.json.lastBadErr
      });
    }
  } else if (rt.resetReason === 'panic') {
    issues.push({
      level: 'warn',
      tag: 'PANIC',
      title: 'Poprzedni restart z powodu wyjatku CPU',
      detail: 'Szczegoly dostepne w zakladce Diagnostyka.'
    });
  }

  return issues;
}

function renderIssueCenter() {
  if (!ui.errorCenter || !ui.issueList || !ui.errorSummaryBadge) return;
  const issues = collectSystemIssues(state.lastStatus, state.lastDiag);
  const hasFatal = issues.some((i) => i.level === 'fatal');
  const hasWarn = issues.some((i) => i.level === 'warn');

  ui.errorCenter.classList.toggle('has-fatal', hasFatal);
  ui.errorCenter.classList.toggle('has-warn', !hasFatal && hasWarn);
  ui.errorCenter.classList.toggle('is-healthy', issues.length === 0);

  if (hasFatal) {
    ui.errorSummaryBadge.textContent = `${issues.length} KRYTYCZNE`;
    ui.errorSummaryBadge.className = 'status-pill fatal';
  } else if (issues.length > 0) {
    ui.errorSummaryBadge.textContent = `${issues.length} OSTRZEZEN`;
    ui.errorSummaryBadge.className = 'status-pill warn';
  } else {
    ui.errorSummaryBadge.textContent = 'BRAK BLEDOW';
    ui.errorSummaryBadge.className = 'status-pill ok';
  }

  const signature = issues.map((i) => `${i.level}|${i.tag}|${i.title}|${i.detail}`).join('||') || 'ok';
  if (state.issueListSignature === signature) return;
  state.issueListSignature = signature;

  const fragment = document.createDocumentFragment();
  if (!issues.length) {
    const li = document.createElement('li');
    li.className = 'issue-item ok';
    const copy = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = 'Brak aktywnych bledow';
    const span = document.createElement('span');
    span.textContent = 'Wszystkie podsystemy bramy, zasilania i sieci pracuja poprawnie.';
    copy.append(strong, span);
    const tag = document.createElement('span');
    tag.className = 'issue-tag';
    tag.textContent = 'OK';
    li.append(copy, tag);
    fragment.appendChild(li);
  } else {
    issues.forEach((issue) => {
      const li = document.createElement('li');
      li.className = `issue-item ${issue.level}`;
      const copy = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = issue.title;
      const span = document.createElement('span');
      span.textContent = issue.detail;
      copy.append(strong, span);
      const tag = document.createElement('span');
      tag.className = 'issue-tag';
      tag.textContent = issue.tag;
      li.append(copy, tag);
      fragment.appendChild(li);
    });
  }
  ui.issueList.replaceChildren(fragment);
}

function updateSafetyBadge(severity) {
  if (!ui.safetyBadge) return;
  ui.safetyBadge.textContent = safetyBadgeLabel(severity);
  ui.safetyBadge.className = `status-pill ${safetyBadgeClass(severity)}`;
}

function updateControlBadge() {
  if (!ui.controlBadge) return;
  const blocked = isFatalFault(state.currentFaultSeverity);
  ui.controlBadge.textContent = `Sterowanie: ${blocked ? 'zablokowane' : 'dozwolone'}`;
  ui.controlBadge.className = `status-pill ${blocked ? 'fatal' : 'neutral'}`;
}

function updateSafetyDiagnostics(details = {}) {
  if (details.faultSeverity !== undefined) setText(ui.faultSeverityValue, safetyBadgeLabel(details.faultSeverity));
  if (details.faultCode !== undefined) setText(ui.faultCodeValue, details.faultCode);
  if (details.faultReason !== undefined) setText(ui.faultReasonValue, stopReasonLabel(details.faultReason));
  if (details.warningCount !== undefined) setText(ui.warningCountValue, details.warningCount);
  if (details.softFaultCount !== undefined) setText(ui.softFaultCountValue, details.softFaultCount);
  if (details.stopReason !== undefined) setText(ui.stopReasonValue, stopReasonLabel(details.stopReason));
  if (details.uptimeMs !== undefined) setText(ui.diagUptimeValue, formatUptime(details.uptimeMs));
  if (details.resetReason !== undefined) setText(ui.resetReasonValue, details.resetReason || 'unknown');
}

function formatGateStateLabel(stateLabel, severity) {
  const faultLabel = faultSeverityLabel(severity);
  return faultLabel ? `${stateLabel} / ${faultLabel}` : stateLabel;
}

function applyDashboardControlState() {
  const fatalFault = isFatalFault(state.currentFaultSeverity);
  if (ui.openBtn) ui.openBtn.disabled = fatalFault || state.toggleMode;
  if (ui.closeBtn) ui.closeBtn.disabled = fatalFault || state.toggleMode;
  if (ui.toggleBtn) ui.toggleBtn.disabled = fatalFault;
  updateControlBadge();
}

function updateSafetyAlert(severity, faultReason, faultCode, warningCount, softFaultCount) {
  if (!ui.safetyAlert) return;
  const normalized = normalizeFaultSeverity(severity);
  if (normalized === 'none') {
    if (ui.safetyAlert.style.display !== 'none') ui.safetyAlert.style.display = 'none';
    return;
  }
  const parts = [faultSeverityLabel(normalized)];
  const reason = stopReasonLabel(typeof faultReason === 'number' ? faultReason : 0);
  if (reason !== 'none') parts.push(`reason=${reason}`);
  if (typeof faultCode === 'number') parts.push(`code=${faultCode}`);
  if (normalized === 'warning' && typeof warningCount === 'number') parts.push(`warnings=${warningCount}`);
  if (normalized === 'soft_fault' && typeof softFaultCount === 'number') parts.push(`soft_faults=${softFaultCount}`);
  parts.push(normalized === 'fatal_fault' ? 'Sterowanie ruchem zablokowane.' : 'Sterowanie pozostaje aktywne.');
  const nextText = parts.join(' | ');
  if (ui.safetyAlert.textContent !== nextText) ui.safetyAlert.textContent = nextText;
  if (ui.safetyAlert.style.display !== 'block') ui.safetyAlert.style.display = 'block';
}

function addEvent(ev) {
  if (!ev || !ev.message) return;
  state.events.unshift(ev);
  if (state.events.length > 15) state.events.pop();
  renderEvents();
}

function renderEvents() {
  if (!ui.eventList) return;
  const list = state.events.filter((e) => state.filter === 'all' || e.level === state.filter);
  const signature = `${state.filter}|${list.map((ev) => `${ev.level || 'info'}|${ev.message || ''}|${ev.ts || 0}`).join('||')}`;
  if (state.eventListSignature === signature) return;
  state.eventListSignature = signature;

  const fragment = document.createDocumentFragment();
  if (list.length === 0) {
    const li = document.createElement('li');
    li.className = 'event info';
    const d = document.createElement('div');
    d.textContent = 'Brak zdarzen dla wybranego filtra';
    li.appendChild(d);
    fragment.appendChild(li);
    ui.eventList.replaceChildren(fragment);
    return;
  }
  list.forEach((ev) => {
    const li = document.createElement('li');
    li.className = `event ${ev.level || 'info'}`;
    const left = document.createElement('div');
    left.textContent = ev.message || '-';
    const right = document.createElement('div');
    right.className = 'meta';
    right.textContent = ev.ts ? `${Math.floor(ev.ts / 1000)}s` : '--';
    li.append(left, right);
    fragment.appendChild(li);
  });
  ui.eventList.replaceChildren(fragment);
}

function updateStatus(data) {
  if (!data) return;
  state.lastStatus = data;
  const gate = data.gate || {};
  const wifi = data.wifi || {};
  const mqtt = data.mqtt || {};
  const hb = data.hb || {};
  const limits = data.limits || {};
  const inputs = data.inputs || {};
  const hbEnabled = hb.enabled !== false;
  const last = (data.remotes && data.remotes.last) || {};

  const gateStateRaw = (gate.state || 'unknown').toString().toLowerCase();
  const faultSeverity = normalizeFaultSeverity(gate.faultSeverity, gateStateRaw);
  state.currentFaultSeverity = faultSeverity;

  const gateStateLabel = formatGateStateLabel(gateStateRaw.toUpperCase(), faultSeverity);
  if (ui.gateState) {
    if (ui.gateState.textContent !== gateStateLabel) ui.gateState.textContent = gateStateLabel;
    ui.gateState.className = `status-big ${gateStateRaw}`;
  }
  updateSafetyBadge(faultSeverity);

  if (typeof gate.maxDistance === 'number' && gate.maxDistance > 0) {
    state.maxDistanceM = gate.maxDistance;
  }
  const pct = gate.positionPercent >= 0 ? gate.positionPercent : 0;
  const targetPct = (typeof gate.targetPosition === 'number' && gate.targetPosition >= 0 && state.maxDistanceM > 0)
    ? (gate.targetPosition / state.maxDistanceM) * 100
    : null;
  const limitOpen = Boolean(inputs.limitOpen);
  const limitClose = Boolean(inputs.limitClose);
  const photocellBlocked = Boolean(inputs.photocellBlocked);

  updateGateVisualizer(pct, targetPct, limitOpen, limitClose, photocellBlocked, gateStateRaw);

  if (ui.gatePosMeters) {
    setText(ui.gatePosMeters, typeof gate.position === 'number' ? `${gate.position.toFixed(2)} m` : '--');
  }
  if (ui.gateVizModeLabel) {
    setText(ui.gateVizModeLabel, `${wifi.mode || '--'}${wifi.apFallback ? ' · AP FALLBACK' : ''}`);
  }

  setChip(
    ui.wifiChip,
    `WiFi: ${wifi.connected ? (wifi.ssid || 'OK') : (wifi.apFallback ? 'AP FALLBACK' : 'OFF')}`,
    wifi.connected ? 'success' : 'warn'
  );
  if (ui.wifiReconnectDashBtn) {
    ui.wifiReconnectDashBtn.classList.toggle('hidden', Boolean(wifi.connected && !wifi.apFallback));
  }
  setChip(
    ui.mqttChip,
    `MQTT: ${mqtt.enabled === false ? 'WYŁ' : (mqtt.connected ? 'OK' : 'OFF')}`,
    mqtt.enabled === false ? '' : (mqtt.connected ? 'success' : 'warn')
  );
  setChip(ui.limitsChip, `Limity: ${limits.enabled ? 'ON' : 'OFF'}`, limits.enabled ? 'success' : 'warn');
  setChip(ui.limitOpenChip, `OPEN: ${limitOpen ? 'ON' : 'OFF'}`, limitOpen ? 'success' : '');
  setChip(ui.limitCloseChip, `CLOSE: ${limitClose ? 'ON' : 'OFF'}`, limitClose ? 'success' : '');
  setChip(ui.photocellChip, `Fotokomorka: ${photocellBlocked ? 'BLOCKED' : 'CLEAR'}`, photocellBlocked ? 'danger' : 'success');
  setChip(ui.uptimeChip, `Uptime: ${formatUptime(data.uptimeMs)}`);

  setText(ui.ipValue, wifi.ip || '-');
  setText(ui.rssiValue, wifi.connected ? `${wifi.rssi} dBm` : '-');
  setText(ui.wifiModeValue, wifi.mode || '-');
  setText(ui.lastRemoteValue, last.serial ? `${last.name ? `${last.name} (${last.serial})` : last.serial}` : '-');

  if (hbEnabled) {
    const telOk = hb.lastTelMs && hb.lastTelMs > 0;
    setText(ui.hbDistValue, telOk ? formatDistance(hb.dist_mm) : 'brak telemetrii');
    setText(ui.hbBatValue, telOk ? formatBattery(hb.batV) : 'brak telemetrii');
    setText(ui.hbIAValue, telOk && typeof hb.iA === 'number' && hb.iA >= 0 ? `${hb.iA.toFixed(2)} A` : '---');
    setText(ui.hbArmedValue, telOk ? (hb.armed ? 'ON' : 'OFF') : '-');
    setText(ui.hbRpmValue, telOk && typeof hb.rpm === 'number' ? `${hb.rpm} RPM` : '-');
    setText(ui.hbFaultValue, hb.fault === 0 ? (telOk ? 'OK' : '-') : (hb.fault ?? '-'));
    setText(ui.hbTelAgeValue, telOk && typeof hb.telAgeMs === 'number' ? `${hb.telAgeMs} ms` : '-');
    setText(ui.hbCmdAgeValue, telOk && typeof hb.cmdAgeMs === 'number' ? `${hb.cmdAgeMs} ms` : '-');
  } else {
    setText(ui.hbDistValue, '-');
    setText(ui.hbBatValue, '-');
    setText(ui.hbIAValue, '-');
    setText(ui.hbArmedValue, '-');
    setText(ui.hbRpmValue, '-');
    setText(ui.hbFaultValue, '-');
    setText(ui.hbTelAgeValue, '-');
    setText(ui.hbCmdAgeValue, '-');
  }

  setText(ui.maxDistanceValue, gate.maxDistance > 0 ? `${gate.maxDistance.toFixed(2)} m` : '-');
  setText(ui.targetPositionValue, typeof gate.targetPosition === 'number' && gate.targetPosition >= 0 ? `${gate.targetPosition.toFixed(2)} m` : '-');
  setText(ui.gateStopReasonValue, stopReasonLabel(gate.stopReason));

  updateSafetyDiagnostics({
    faultSeverity,
    faultCode: gate.faultCode,
    faultReason: gate.faultReason,
    warningCount: gate.warningCount,
    softFaultCount: gate.softFaultCount,
    stopReason: gate.stopReason,
    uptimeMs: data.uptimeMs,
    resetReason: data.runtime && data.runtime.resetReason,
  });

  updateSafetyAlert(faultSeverity, gate.faultReason, gate.faultCode, gate.warningCount, gate.softFaultCount);
  applyDashboardControlState();
  renderIssueCenter();
}

function updateStatusLite(data) {
  if (!data) return;
  const rawState = (data.state || '').toString();
  if (!rawState) return;
  const gateStateRaw = rawState.toLowerCase();
  const faultSeverity = normalizeFaultSeverity(data.faultSeverity, gateStateRaw);
  state.currentFaultSeverity = faultSeverity;

  const gateStateLabel = formatGateStateLabel(rawState.toUpperCase(), faultSeverity);
  if (ui.gateState) {
    if (ui.gateState.textContent !== gateStateLabel) ui.gateState.textContent = gateStateLabel;
    ui.gateState.className = `status-big ${gateStateRaw}`;
  }
  updateSafetyBadge(faultSeverity);

  const pct = typeof data.positionPercent === 'number' ? data.positionPercent : 0;
  const limitOpen = Boolean(data.limitOpen);
  const limitClose = Boolean(data.limitClose);
  const photocellBlocked = Boolean(state.lastStatus?.inputs?.photocellBlocked);
  updateGateVisualizer(pct, null, limitOpen, limitClose, photocellBlocked, gateStateRaw);

  setChip(ui.limitOpenChip, `OPEN: ${limitOpen ? 'ON' : 'OFF'}`, limitOpen ? 'success' : '');
  setChip(ui.limitCloseChip, `CLOSE: ${limitClose ? 'ON' : 'OFF'}`, limitClose ? 'success' : '');

  if (typeof data.rpm === 'number') setText(ui.hbRpmValue, `${data.rpm} RPM`);
  if (typeof data.iA === 'number') setText(ui.hbIAValue, data.iA >= 0 ? `${data.iA.toFixed(2)} A` : '---');

  updateSafetyDiagnostics({
    faultSeverity,
    faultCode: data.faultCode,
    faultReason: data.faultReason,
    warningCount: data.warningCount,
    softFaultCount: data.softFaultCount,
  });

  updateSafetyAlert(faultSeverity, data.faultReason, data.faultCode, data.warningCount, data.softFaultCount);
  applyDashboardControlState();
}

async function fetchStatusLite() {
  if (document.hidden || state.statusLiteInFlight || state.wsConnected) return;
  state.statusLiteInFlight = true;
  try {
    const result = await apiClient.request('/api/status-lite', {
      requestKey: 'dashboard-status-lite',
      timeoutMs: 2000,
      responseType: 'json'
    });
    if (result.data) scheduleLiteRender(result.data);
  } catch {
    // ignore transient poll errors
  } finally {
    state.statusLiteInFlight = false;
  }
}

async function fetchStatusFull() {
  if (document.hidden || state.statusFullInFlight) return;
  state.statusFullInFlight = true;
  try {
    const result = await apiClient.request('/api/status', {
      requestKey: 'dashboard-status-full',
      timeoutMs: 2500,
      responseType: 'json'
    });
    if (result.data) scheduleFullRender(result.data);
  } catch {
    // ignore transient poll errors
  } finally {
    state.statusFullInFlight = false;
  }
}

async function fetchDiagnosticsSummary() {
  if (document.hidden || state.diagInFlight) return;
  state.diagInFlight = true;
  try {
    const result = await apiClient.request('/api/diagnostics', {
      requestKey: 'dashboard-diag',
      timeoutMs: 2500,
      responseType: 'json'
    });
    if (result.data) {
      state.lastDiag = result.data;
      renderIssueCenter();
    }
  } catch {
    // /api/diagnostics may require token on protected setups
  } finally {
    state.diagInFlight = false;
  }
}

async function sendControl(action) {
  if (isFatalFault(state.currentFaultSeverity) && action !== 'stop') {
    showToast('Ruch zablokowany: FATAL_FAULT', 'error');
    return;
  }
  try {
    await apiFetch('/api/control', { method: 'POST', body: JSON.stringify({ action }) });
    if (action === 'stop') showToast('Wyslano STOP', 'success');
  } catch (err) {
    if (err && err.status === 401) showToast('Brak tokenu API (Ustawienia -> System)', 'error');
    else showToast('Brak dostepu do sterowania', 'error');
  }
}

async function sendZero() {
  try {
    await apiFetch('/api/zero', { method: 'POST' });
    showToast('Ustawiono ZERO (stol)', 'success');
    fetchStatusFull();
  } catch {
    showToast('Nie udalo sie ustawic ZERO', 'error');
  }
}

async function reconnectWifi() {
  try {
    await apiFetch('/api/wifi/reconnect', { method: 'POST', body: '{}' });
    showToast('Uruchomiono ponowne laczenie WiFi', 'success');
    setTimeout(fetchStatusFull, 1500);
  } catch {
    showToast('Nie udalo sie zlecic ponownego polaczenia WiFi', 'error');
  }
}

function setupControls() {
  if (setupControls._done) return;
  setupControls._done = true;
  if (ui.openBtn) ui.openBtn.addEventListener('click', () => sendControl('open'));
  if (ui.closeBtn) ui.closeBtn.addEventListener('click', () => sendControl('close'));
  if (ui.stopBtn) ui.stopBtn.addEventListener('click', () => sendControl('stop'));
  if (ui.globalStopBtn) ui.globalStopBtn.addEventListener('click', () => sendControl('stop'));
  if (ui.toggleBtn) ui.toggleBtn.addEventListener('click', () => sendControl('toggle'));
  if (ui.zeroBtn) ui.zeroBtn.addEventListener('click', () => sendZero());
  if (ui.wifiReconnectDashBtn) ui.wifiReconnectDashBtn.addEventListener('click', reconnectWifi);
  if (ui.toggleMode) {
    ui.toggleMode.addEventListener('change', () => {
      state.toggleMode = ui.toggleMode.checked;
      applyDashboardControlState();
    });
  }
}

function setupEvents() {
  if (setupEvents._done) return;
  setupEvents._done = true;
  if (ui.eventFilter) {
    ui.eventFilter.addEventListener('change', () => {
      state.filter = ui.eventFilter.value;
      renderEvents();
    });
  }
}

function connectWs() {
  if (connectWs._done) return;
  connectWs._done = true;

  const unsubscribe = wsManager.subscribe({
    open() {
      state.wsConnected = true;
      fetchStatusFull();
    },
    close() {
      state.wsConnected = false;
    },
    stale() {
      state.wsConnected = false;
      fetchStatusFull();
    },
    message(evt) {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'status' && msg.data) {
          scheduleFullRender(msg.data);
        } else if (msg.type === 'event') {
          addEvent({ level: msg.level, message: msg.message, ts: Date.now() });
        } else if (msg.type === 'learn') {
          showToast(`Dodano pilota ${msg.serial}`, 'success');
        } else if (msg.type === 'test_remote') {
          showToast('Test pilota odebrany', 'info');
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

function startPollingOnce() {
  if (state.intervalsStarted) return;
  state.intervalsStarted = true;
  scheduler.every(fetchStatusLite, 1500);
  scheduler.every(fetchStatusFull, 30000);
  scheduler.every(fetchDiagnosticsSummary, 15000);
}

core.bindPageLifecycle({
  onHide() {
    apiClient.abort('dashboard-status-lite', 'page_hidden');
    apiClient.abort('dashboard-status-full', 'page_hidden');
    apiClient.abort('dashboard-diag', 'page_hidden');
    wsManager.setVisibility(false);
  },
  onShow() {
    wsManager.setVisibility(true);
    fetchStatusLite();
    fetchStatusFull();
    fetchDiagnosticsSummary();
  },
  onWake() {
    wsManager.reconnect('wake');
    fetchStatusFull();
    fetchDiagnosticsSummary();
  },
  onOnline() {
    wsManager.setOnline(true);
    fetchStatusFull();
    fetchDiagnosticsSummary();
  },
  onOffline() {
    state.wsConnected = false;
    wsManager.setOnline(false);
  }
});

window.addEventListener('load', async () => {
  await core.ensurePreferredBaseUrlLoaded({ navigate: true, tokenKey });
  if (core.isRedirectingToPreferredBase()) return;
  setupControls();
  setupEvents();
  fetchStatusFull();
  fetchStatusLite();
  fetchDiagnosticsSummary();
  startPollingOnce();
  connectWs();
});
