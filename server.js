'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'esp32', 'data');
const STATE_BOOT_MS = Date.now();

const MOTION_LIMITS = {
  maxSpeedMin: 10,
  maxSpeedAbsMax: 1500,
  minZoneM: 0.05,
  zoneMaxPct: 0.35,
  sumErrPct: 0.75,
  rampTimeMinMs: 50,
  rampTimeMaxMs: 5000,
  forceMaxPct: 100,
  simpleRampPctSoft: 0.12,
  simpleBrakePctSoft: 0.12,
  simpleMinSpeedPctSoft: 0.20,
  simpleForceSoft: 45,
  simpleRampPctBalanced: 0.09,
  simpleBrakePctBalanced: 0.09,
  simpleMinSpeedPctBalanced: 0.25,
  simpleForceBalanced: 60,
  simpleRampPctDynamic: 0.06,
  simpleBrakePctDynamic: 0.06,
  simpleMinSpeedPctDynamic: 0.30,
  simpleForceDynamic: 75,
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function createDefaultConfig() {
  return {
    version: 1,
    device: {
      name: 'GateOS',
      hostname: 'gateos',
      webPort: 80,
      diagnosticsEnabled: true,
      mode: 'normal',
      localBaseUrl: '',
    },
    wifi: {
      ssid: 'GateOS-Lab',
      password: '',
      passwordSet: false,
      apFallback: {
        ssid: 'GateOS-Setup',
        password: '',
        passwordSet: false,
        timeoutMs: 30000,
      },
      staticIp: {
        enabled: false,
        ip: '',
        gateway: '',
        netmask: '',
        dns1: '',
        dns2: '',
      },
    },
    mqtt: {
      enabled: false,
      server: '',
      port: 1883,
      user: '',
      password: '',
      passwordSet: false,
      topicBase: 'brama',
      retain: true,
      qos: 0,
      lwtTopic: '',
      lwtPayload: '',
    },
    ota: {
      enabled: true,
      port: 3232,
      password: '',
      passwordSet: false,
    },
    gate: {
      totalDistance: 6.0,
      maxDistance: 6.0,
      position: 0.0,
      hbOriginDistMm: 0,
      hbDistScale: 1.0,
      wheelCircumference: 0.132,
      pulsesPerRevolution: 12,
      movementTimeout: 30000,
      startupHomingTimeoutMs: 90000,
      stallTimeoutMs: 1500,
      telemetryTimeoutMs: 1200,
      telemetryGraceMs: 1500,
      homingScalePercent: 30,
      softLimitsEnabled: true,
      currentLimitA: 12.0,
      overCurrentTripMs: 120,
      overCurrentCooldownMs: 4000,
      overCurrentMaxAutoRearm: 3,
      overCurrentAutoRearm: true,
      overCurrentAction: 'stop',
      autoCloseDelay: 0,
      toggleDirection: true,
      positionSource: 'hoverboard_tel',
      allowMoveWithoutLimits: false,
    },
    limits: {
      enabled: true,
      open: {
        enabled: true,
        pin: 27,
        invert: false,
        pullMode: 'up',
        debounceMs: 30,
      },
      close: {
        enabled: true,
        pin: 26,
        invert: false,
        pullMode: 'up',
        debounceMs: 30,
      },
    },
    motor: {
      driverType: 'hover_uart',
      pwmMin: 20,
      pwmMax: 255,
      pwmFreq: 5000,
      pwmResolution: 8,
      softStartMs: 1000,
      softStopMs: 600,
      rampCurve: 'linear',
      invertDir: false,
    },
    hoverUart: {
      rx: 16,
      tx: 17,
      baud: 115200,
      maxSpeed: 300,
      rampStep: 2,
      keepArmed: true,
      faultCooldownMs: 4000,
      maxAutoRearm: 3,
    },
    gpio: {
      pwm: 33,
      dir: 25,
      en: -1,
      limitOpen: 27,
      limitClose: 26,
      button: 12,
      stop: -1,
      obstacle: -1,
      hcs: 13,
      led: 2,
      limitOpenInvert: false,
      limitCloseInvert: false,
      buttonInvert: false,
      obstacleInvert: false,
      dirInvert: false,
    },
    sensors: {
      photocell: {
        enabled: true,
        pin: 34,
        invert: true,
        pullMode: 'up',
        debounceMs: 10,
      },
    },
    safety: {
      obstacleAction: 'open',
      obstacleReverseCm: 50,
      watchdogEnabled: true,
    },
    remotes: {
      antiRepeatMs: 250,
      antiReplay: true,
      replayWindow: 5,
      items: [
        {
          serial: 1048576,
          name: 'Pilot Glowny',
          enabled: true,
          lastCounter: 42,
          lastSeenMs: 0,
        },
      ],
    },
    led: {
      enabled: true,
      type: 'ws2812',
      pin: 2,
      count: 7,
      brightness: 80,
      ringStartIndex: 0,
      ringReverse: false,
      colorOrder: 'GRB',
      defaultMode: 'status',
      mode: 'status',
      animSpeed: 50,
      nightMode: {
        enabled: false,
        brightness: 15,
        from: '22:00',
        to: '06:00',
      },
      segments: [],
    },
    security: {
      enabled: false,
      apiToken: '',
      tokenSet: false,
    },
    motion: {
      profile: 'smooth',
      expert: true,
      mode: 'simple',
      simple: {
        speedPctOpen: 60,
        speedPctClose: 60,
        separateClose: false,
        character: 'balanced',
      },
      ui: {
        speedOpen: 'normal',
        speedClose: 'normal',
        accelSmoothness: 'normal',
        decelSmoothness: 'normal',
        slowdownDistance: 'normal',
        brakingFeel: 'normal',
      },
      advanced: {
        maxSpeedOpen: 180,
        maxSpeedClose: 180,
        minSpeed: 45,
        rampOpen: { mode: 'distance', value: 0.54 },
        rampClose: { mode: 'distance', value: 0.54 },
        braking: {
          startDistanceOpen: 0.36,
          startDistanceClose: 0.36,
          force: 60,
          mode: 'active',
        },
      },
    },
  };
}

let config = createDefaultConfig();

const runtime = {
  gateState: 'closed', // closed | opening | open | closing | stopped | error
  moving: false,
  position: 0.0,
  targetPosition: 0.0,
  lastDirection: 1, // 1 open, -1 close
  errorCode: 0,
  stopReason: 0,
  faultSeverity: 'none',
  faultCode: 0,
  faultReason: 0,
  warningCount: 0,
  softFaultCount: 0,
  lastFaultMs: 0,
  obstacle: false,
  lastMoveMs: 0,
  lastStateChangeMs: 0,
  rpm: 0,
  iA: 0.15,
  batV: 39.4,
  armed: true,
  hbFault: 0,
  lastTelMs: Date.now(),
  cmdAgeMs: 25,
  learnMode: false,
  learnModeUntilMs: 0,
  wifiReconnectCount: 0,
  lastRemote: {
    serial: 1048576,
    encript: 42,
    btnToggle: false,
    btnGreen: false,
    batteryLow: false,
    ts: 0,
    known: true,
    authorized: true,
    name: 'Pilot Glowny',
    enabled: true,
  },
  led: {
    overridePattern: '',
    overrideUntilMs: 0,
    testActive: false,
  },
  ota: {
    ready: true,
    active: false,
    progress: -1,
    error: '',
  },
  stats: {
    apiReqCount: 0,
    statusReqCount: 0,
    statusLiteReqCount: 0,
    rxLines: 1420,
    rxTelLines: 1418,
    rxBadLines: 0,
    lastSaveMs: Date.now(),
    lastSaveError: '',
    lastRemotesSaveMs: Date.now(),
    lastRemotesSaveOk: true,
    lastRemotesSaveError: '',
  },
  events: [
    { ts: 1200, level: 'info', message: 'GateOS runtime initialized' },
    { ts: 1450, level: 'info', message: 'close limit reference verified' },
  ],
};

function uptimeMs() {
  return Date.now() - STATE_BOOT_MS;
}

function pushEvent(level, message) {
  const entry = { ts: uptimeMs(), level, message };
  runtime.events.push(entry);
  if (runtime.events.length > 25) {
    runtime.events.shift();
  }
  broadcastWs({ type: 'event', level, message });
}

function computeSimpleProfile(simple, maxDistanceM, driveMax, leadFactor) {
  const D = maxDistanceM > 0 ? maxDistanceM : 12.0;
  const drive = driveMax > 0 ? driveMax : 220;
  const clampPct = (v) => Math.max(10, Math.min(100, Math.round(Number(v) || 60)));
  const pctOpen = clampPct(simple?.speedPctOpen);
  const pctClose = clampPct(simple?.separateClose ? simple?.speedPctClose : pctOpen);
  const speedForPct = (pct) => {
    let val = Math.floor((drive * pct + 50) / 100);
    if (val < MOTION_LIMITS.maxSpeedMin) val = MOTION_LIMITS.maxSpeedMin;
    if (drive >= MOTION_LIMITS.maxSpeedMin && val > drive) val = drive;
    return val;
  };
  const maxSpeedOpen = speedForPct(pctOpen);
  const maxSpeedClose = speedForPct(pctClose);
  const character = String(simple?.character || 'balanced').toLowerCase();
  let rampPct = MOTION_LIMITS.simpleRampPctBalanced;
  let brakePct = MOTION_LIMITS.simpleBrakePctBalanced;
  let minPct = MOTION_LIMITS.simpleMinSpeedPctBalanced;
  let force = MOTION_LIMITS.simpleForceBalanced;
  if (character === 'soft') {
    rampPct = MOTION_LIMITS.simpleRampPctSoft;
    brakePct = MOTION_LIMITS.simpleBrakePctSoft;
    minPct = MOTION_LIMITS.simpleMinSpeedPctSoft;
    force = MOTION_LIMITS.simpleForceSoft;
  } else if (character === 'dynamic') {
    rampPct = MOTION_LIMITS.simpleRampPctDynamic;
    brakePct = MOTION_LIMITS.simpleBrakePctDynamic;
    minPct = MOTION_LIMITS.simpleMinSpeedPctDynamic;
    force = MOTION_LIMITS.simpleForceDynamic;
  }
  const minZone = Math.min(MOTION_LIMITS.minZoneM, D * MOTION_LIMITS.zoneMaxPct);
  const lead = leadFactor > 0 ? leadFactor : 1.0;
  const brakeEffective = Math.max(minZone, D * brakePct);
  const nominal = brakeEffective / lead;
  const limitSpeed = Math.min(maxSpeedOpen, maxSpeedClose);
  let minSpeed = Math.round(limitSpeed * minPct);
  if (minSpeed < 10) minSpeed = 10;
  if (minSpeed >= limitSpeed) {
    minSpeed = limitSpeed > 10 ? Math.max(10, limitSpeed - 10) : Math.max(1, limitSpeed - 1);
  }
  return {
    maxSpeedOpen,
    maxSpeedClose,
    minSpeed,
    rampOpen: { mode: 'distance', value: Math.max(minZone, D * rampPct) },
    rampClose: { mode: 'distance', value: Math.max(minZone, D * rampPct) },
    braking: {
      startDistanceOpen: nominal,
      startDistanceClose: nominal,
      force,
      mode: 'active',
    },
  };
}

function buildMotionEffective(cfg) {
  const maxDistance = Number(cfg.gate?.maxDistance || cfg.gate?.totalDistance || 12);
  const isHover = String(cfg.motor?.driverType || 'hover_uart') === 'hover_uart';
  const driveMax = isHover ? Number(cfg.hoverUart?.maxSpeed || 300) : Number(cfg.motor?.pwmMax || 255);
  const leadFactor = isHover ? 1.5 : 1.0;
  const mode = String(cfg.motion?.mode || 'custom').toLowerCase();
  const eff = mode === 'simple'
    ? computeSimpleProfile(cfg.motion?.simple, maxDistance, driveMax, leadFactor)
    : deepClone(cfg.motion?.advanced || createDefaultConfig().motion.advanced);
  return {
    leadFactor,
    maxSpeedOpen: eff.maxSpeedOpen,
    maxSpeedClose: eff.maxSpeedClose,
    minSpeed: eff.minSpeed,
    rampOpen: eff.rampOpen,
    rampClose: eff.rampClose,
    braking: {
      startDistanceOpen: Number((eff.braking.startDistanceOpen * leadFactor).toFixed(4)),
      startDistanceClose: Number((eff.braking.startDistanceClose * leadFactor).toFixed(4)),
      force: eff.braking.force,
      mode: eff.braking.mode,
    },
  };
}

function redactConfig(cfg, includeEffective = true) {
  const out = deepClone(cfg);
  out.wifi.passwordSet = Boolean(cfg.wifi.password);
  out.wifi.password = '';
  out.wifi.apFallback.passwordSet = Boolean(cfg.wifi.apFallback.password);
  out.wifi.apFallback.password = '';
  out.mqtt.passwordSet = Boolean(cfg.mqtt.password);
  out.mqtt.password = '';
  out.ota.passwordSet = Boolean(cfg.ota.password);
  out.ota.password = '';
  out.security.tokenSet = Boolean(cfg.security.apiToken);
  out.security.apiToken = '';
  if (includeEffective) {
    out.motion.effective = buildMotionEffective(cfg);
  }
  return out;
}

function mergeDeepPreserveSecrets(target, incoming) {
  const next = deepClone(target);
  const assignObj = (dst, src, parentPath = '') => {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return;
    for (const [k, v] of Object.entries(src)) {
      const fullPath = parentPath ? `${parentPath}.${k}` : k;
      if (fullPath === 'motion.effective') continue;
      if (
        (fullPath === 'wifi.password' ||
          fullPath === 'wifi.apFallback.password' ||
          fullPath === 'mqtt.password' ||
          fullPath === 'ota.password' ||
          fullPath === 'security.apiToken') &&
        v === undefined
      ) {
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!dst[k] || typeof dst[k] !== 'object' || Array.isArray(dst[k])) {
          dst[k] = {};
        }
        assignObj(dst[k], v, fullPath);
      } else {
        dst[k] = deepClone(v);
      }
    }
  };
  assignObj(next, incoming);
  if (next.gate) {
    const md = Number(next.gate.maxDistance ?? next.gate.totalDistance ?? target.gate.maxDistance);
    next.gate.maxDistance = md;
    next.gate.totalDistance = md;
  }
  if (next.motion?.mode === 'simple') {
    const isHover = String(next.motor?.driverType || 'hover_uart') === 'hover_uart';
    const driveMax = isHover ? Number(next.hoverUart?.maxSpeed || 300) : Number(next.motor?.pwmMax || 255);
    const lead = isHover ? 1.5 : 1.0;
    next.motion.advanced = computeSimpleProfile(next.motion.simple, next.gate.maxDistance, driveMax, lead);
  }
  return next;
}

function validateConfigPayload(candidate) {
  const details = [];
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return ['root_not_object'];
  }
  const wifiSsid = String(candidate.wifi?.ssid ?? '').trim();
  if (!wifiSsid) details.push('wifi.ssid_empty');

  const maxDistance = Number(candidate.gate?.maxDistance ?? candidate.gate?.totalDistance ?? 0);
  if (!Number.isFinite(maxDistance) || maxDistance <= 0 || maxDistance > 100) {
    details.push('gate.maxDistance_out_of_range');
  }

  const webPort = Number(candidate.device?.webPort ?? 80);
  if (!Number.isFinite(webPort) || webPort < 1 || webPort > 65535) {
    details.push('device.webPort_out_of_range');
  }

  const mode = String(candidate.motion?.mode || 'custom');
  if (mode !== 'simple' && mode !== 'custom') {
    details.push('motion.mode_invalid');
  }
  if (mode === 'simple') {
    const openPct = Number(candidate.motion?.simple?.speedPctOpen ?? 60);
    const closePct = Number(candidate.motion?.simple?.speedPctClose ?? 60);
    const ch = String(candidate.motion?.simple?.character || 'balanced');
    if (openPct < 10 || openPct > 100) details.push('motion.simple.speedPctOpen_out_of_range');
    if (closePct < 10 || closePct > 100) details.push('motion.simple.speedPctClose_out_of_range');
    if (!['soft', 'balanced', 'dynamic'].includes(ch)) details.push('motion.simple.character_invalid');
  }

  const isHover = String(candidate.motor?.driverType || 'hover_uart') === 'hover_uart';
  const driveMax = isHover ? Number(candidate.hoverUart?.maxSpeed || 300) : Number(candidate.motor?.pwmMax || 255);
  const eff = buildMotionEffective(candidate);
  if (eff.maxSpeedOpen < MOTION_LIMITS.maxSpeedMin || eff.maxSpeedOpen > MOTION_LIMITS.maxSpeedAbsMax) {
    details.push('motion.maxSpeedOpen_out_of_range');
  }
  if (eff.maxSpeedClose < MOTION_LIMITS.maxSpeedMin || eff.maxSpeedClose > MOTION_LIMITS.maxSpeedAbsMax) {
    details.push('motion.maxSpeedClose_out_of_range');
  }
  if (driveMax > 0 && (eff.maxSpeedOpen > driveMax || eff.maxSpeedClose > driveMax)) {
    details.push('motion.maxSpeed_exceeds_drive_limit');
  }
  const limitSpeed = Math.min(eff.maxSpeedOpen, eff.maxSpeedClose);
  if (eff.minSpeed <= 0 || eff.minSpeed >= limitSpeed) {
    details.push('motion.minSpeed_out_of_range');
  }
  if (maxDistance > 0) {
    const minZone = Math.min(MOTION_LIMITS.minZoneM, maxDistance * MOTION_LIMITS.zoneMaxPct);
    const maxZone = maxDistance * MOTION_LIMITS.zoneMaxPct;
    const validateRamp = (r) => {
      if (!r || (r.mode !== 'time' && r.mode !== 'distance')) return 'motion.rampOpen.mode_invalid';
      if (r.mode === 'time') {
        if (r.value < MOTION_LIMITS.rampTimeMinMs || r.value > MOTION_LIMITS.rampTimeMaxMs) {
          return 'motion.ramp_time_out_of_range';
        }
      } else {
        if (r.value <= 0) return 'motion.rampOpen.value_invalid';
        if (r.value < minZone) return 'motion.ramp_too_short';
      }
      return '';
    };
    const rErrOpen = validateRamp(eff.rampOpen);
    if (rErrOpen) details.push(rErrOpen);
    const rErrClose = validateRamp(eff.rampClose);
    if (rErrClose && !details.includes(rErrClose)) details.push(rErrClose);

    const zOpen = eff.braking.startDistanceOpen;
    const zClose = eff.braking.startDistanceClose;
    if (zOpen < 0 || zClose < 0) details.push('motion.braking.start_distance_invalid');
    if (eff.braking.force < 0 || eff.braking.force > MOTION_LIMITS.forceMaxPct) details.push('motion.braking.force_invalid');
    if (!['coast', 'active', 'hold'].includes(eff.braking.mode)) details.push('motion.braking.mode_invalid');
    if ((zOpen > 0 && zOpen < minZone) || (zClose > 0 && zClose < minZone)) {
      details.push('motion.braking.zone_too_short');
    }
    const checkPair = (ramp, z) => {
      if (ramp.mode === 'distance' && z > 0) {
        const sum = ramp.value + z;
        if (sum > maxDistance) details.push('motion.zones_overlap');
        else if (sum > maxDistance * MOTION_LIMITS.sumErrPct) details.push('motion.zones_sum_too_large');
      }
    };
    checkPair(eff.rampOpen, zOpen);
    checkPair(eff.rampClose, zClose);
    if ((eff.rampOpen.mode === 'distance' && eff.rampOpen.value > maxZone) ||
        (eff.rampClose.mode === 'distance' && eff.rampClose.value > maxZone)) {
      details.push('motion.ramp_too_long');
    }
    if (zOpen > maxZone || zClose > maxZone) {
      details.push('motion.braking.zone_too_long');
    }
  }

  const forbiddenPins = new Set([6, 7, 8, 9, 10, 11]);
  const gpioPins = Object.entries(candidate.gpio || {})
    .filter(([, val]) => typeof val === 'number' && val >= 0)
    .map(([, val]) => val);
  if (gpioPins.some((p) => forbiddenPins.has(p))) {
    details.push('gpio.forbidden_pin');
  }

  return Array.from(new Set(details));
}

function getLimitOpenActive() {
  return Boolean(config.limits.enabled && config.limits.open.enabled && runtime.position >= config.gate.maxDistance - 0.01);
}

function getLimitCloseActive() {
  return Boolean(config.limits.enabled && config.limits.close.enabled && runtime.position <= 0.01);
}

function getPositionPercent() {
  const maxD = config.gate.maxDistance > 0 ? config.gate.maxDistance : 1;
  return Math.max(0, Math.min(100, Math.round((runtime.position / maxD) * 100)));
}

function buildStatusLitePayload() {
  return {
    positionCertain: true,
    state: runtime.gateState,
    moving: runtime.moving,
    positionMm: Math.round(runtime.position * 1000),
    positionPercent: getPositionPercent(),
    errorCode: runtime.errorCode,
    faultSeverity: runtime.faultSeverity,
    faultCode: runtime.faultCode,
    faultReason: runtime.faultReason,
    warningCount: runtime.warningCount,
    softFaultCount: runtime.softFaultCount,
    limitOpen: getLimitOpenActive(),
    limitClose: getLimitCloseActive(),
    rpm: runtime.rpm,
    iA: Number(runtime.iA.toFixed(2)),
    chargerConnected: !runtime.moving && runtime.position <= 0.02,
    chargerKnown: true,
    chargerPending: false,
  };
}

function buildStatusPayload(reqHost = 'localhost:3000') {
  const now = Date.now();
  const limitOpen = getLimitOpenActive();
  const limitClose = getLimitCloseActive();
  const hostOnly = String(reqHost).split(':')[0] || '127.0.0.1';
  const ledStatus = {
    enabled: config.led.enabled,
    mode: config.led.mode,
    defaultMode: config.led.defaultMode,
    brightness: config.led.brightness,
    ringStartIndex: config.led.ringStartIndex,
    ringReverse: config.led.ringReverse,
    count: config.led.count,
    override: runtime.led.overrideUntilMs > now ? runtime.led.overridePattern : '',
    testActive: runtime.led.testActive && runtime.led.overrideUntilMs > now,
  };
  return {
    uptimeMs: uptimeMs(),
    runtime: {
      uptimeMs: uptimeMs(),
      resetReason: 'poweron',
      freeHeap: 184320,
      minFreeHeap: 152400,
    },
    gate: {
      positionCertain: true,
      state: runtime.gateState,
      moving: runtime.moving,
      position: Number(runtime.position.toFixed(3)),
      positionPercent: getPositionPercent(),
      targetPosition: Number(runtime.targetPosition.toFixed(3)),
      maxDistance: Number(config.gate.maxDistance.toFixed(3)),
      lastDirection: runtime.lastDirection,
      errorCode: runtime.errorCode,
      stopReason: runtime.stopReason,
      faultSeverityCode: runtime.faultSeverity === 'none' ? 0 : 1,
      faultSeverity: runtime.faultSeverity,
      faultCode: runtime.faultCode,
      faultReason: runtime.faultReason,
      softFaultCount: runtime.softFaultCount,
      warningCount: runtime.warningCount,
      lastFaultMs: runtime.lastFaultMs,
      obstacle: runtime.obstacle,
      lastMoveMs: runtime.lastMoveMs,
      lastStateChangeMs: runtime.lastStateChangeMs,
      hoverRecoveryActive: false,
      lastHoverRestoreMs: 0,
      lastHoverLossMs: 0,
    },
    wifi: {
      connected: true,
      mode: 'STA',
      ssid: config.wifi.ssid || 'GateOS-Lab',
      ip: hostOnly === 'localhost' ? '127.0.0.1' : hostOnly,
      rssi: -52,
      apMode: false,
      apFallback: false,
      reconnectCount: runtime.wifiReconnectCount,
      disconnectMs: 0,
    },
    mqtt: {
      enabled: Boolean(config.mqtt.enabled),
      connected: Boolean(config.mqtt.enabled && config.mqtt.server),
      error: config.mqtt.enabled && !config.mqtt.server ? 'missing_server' : '',
    },
    ota: {
      enabled: config.ota.enabled,
      ready: runtime.ota.ready,
      active: runtime.ota.active,
      progress: runtime.ota.progress,
      error: runtime.ota.error,
      port: config.ota.port,
      hostname: config.device.hostname,
      passwordSet: Boolean(config.ota.password),
      wifiConnected: true,
      ip: hostOnly === 'localhost' ? '127.0.0.1' : hostOnly,
      freeSketchSpace: 1310720,
    },
    build: '2.4.0-esp32',
    buildCommit: 'github-migrated',
    buildChip: 'ESP32-WROOM-32',
    hb: {
      enabled: config.motor.driverType === 'hover_uart',
      dir: runtime.moving ? runtime.lastDirection : 0,
      rpm: runtime.rpm,
      armed: runtime.armed,
      dist_mm: Math.round(runtime.position * 1000),
      dist_mm_raw: Math.round(runtime.position * 1000),
      batValid: true,
      rawBat: Math.round(runtime.batV * 10),
      batScale: 0.1,
      batV: Number(runtime.batV.toFixed(1)),
      iA: Number(runtime.iA.toFixed(2)),
      fault: runtime.hbFault,
      lastTelMs: runtime.lastTelMs,
      cmdAgeMs: runtime.cmdAgeMs,
      telAgeMs: Math.max(5, now - runtime.lastTelMs),
      chargerConnected: !runtime.moving && runtime.position <= 0.02,
      chargerKnown: true,
      chargerPending: false,
    },
    led: ledStatus,
    limits: {
      enabled: config.limits.enabled,
      openEnabled: config.limits.open.enabled,
      closeEnabled: config.limits.close.enabled,
    },
    io: {
      limitOpenRaw: limitOpen,
      limitCloseRaw: limitClose,
      limitOpen,
      limitClose,
      stop: false,
      obstacle: runtime.obstacle,
      button: false,
    },
    inputs: {
      limitOpen,
      limitClose,
      limitOpenRaw: limitOpen,
      limitCloseRaw: limitClose,
      photocellBlocked: Boolean(config.sensors.photocell.enabled && runtime.obstacle),
      photocellRaw: runtime.obstacle,
      photocellEnabled: config.sensors.photocell.enabled,
      limitsEnabled: config.limits.enabled,
      limitOpenEnabled: config.limits.open.enabled,
      limitCloseEnabled: config.limits.close.enabled,
    },
    fs: {
      totalBytes: 1507328,
      usedBytes: 245760,
    },
    homing: {
      active: false,
      reason: 'close_limit_active',
      result: 'skip',
      lastChangeMs: 1450,
      enabled: true,
      positionCertain: true,
      safetyLocked: false,
      safetyReason: 'close_limit_reference',
    },
    remotes: {
      learnMode: runtime.learnMode,
      lastSaveOk: runtime.stats.lastRemotesSaveOk,
      lastSaveMs: runtime.stats.lastRemotesSaveMs,
      lastSaveError: runtime.stats.lastRemotesSaveError,
      last: { ...runtime.lastRemote },
    },
    events: runtime.events.slice(-10),
  };
}

function stopGate(reasonCode = 1, label = 'command stop') {
  runtime.moving = false;
  runtime.rpm = 0;
  runtime.iA = 0.14;
  runtime.stopReason = reasonCode;
  if (runtime.position <= 0.01) {
    runtime.position = 0.0;
    runtime.gateState = 'closed';
  } else if (runtime.position >= config.gate.maxDistance - 0.01) {
    runtime.position = config.gate.maxDistance;
    runtime.gateState = 'open';
  } else {
    runtime.gateState = 'stopped';
  }
  runtime.targetPosition = runtime.position;
  runtime.lastStateChangeMs = uptimeMs();
  pushEvent('info', label);
}

function executeGateAction(rawAction) {
  const action = String(rawAction || '').trim().toLowerCase();
  if (!action) {
    return { ok: false, status: 422, body: { status: 'invalid', error: 'missing_action_or_position' } };
  }
  if (runtime.ota.active) {
    return { ok: false, status: 423, body: { status: 'blocked', error: 'ota_active' } };
  }
  runtime.cmdAgeMs = 12;

  if (action === 'stop') {
    stopGate(1, 'command stop');
    return { ok: true, status: 200, body: { status: 'ok', applied: true } };
  }

  if (action === 'zero') {
    runtime.position = 0;
    runtime.targetPosition = 0;
    runtime.gateState = 'closed';
    runtime.moving = false;
    runtime.rpm = 0;
    pushEvent('info', 'command zero');
    return { ok: true, status: 200, body: { status: 'ok', applied: true } };
  }

  let target = null;
  if (action === 'open') {
    target = config.gate.maxDistance;
  } else if (action === 'close') {
    target = 0;
  } else if (action === 'toggle') {
    if (runtime.moving) {
      stopGate(1, 'command toggle -> stop');
      return { ok: true, status: 200, body: { status: 'ok', applied: true } };
    }
    if (runtime.gateState === 'open' || runtime.position >= config.gate.maxDistance - 0.05) {
      target = 0;
    } else if (runtime.gateState === 'closed' || runtime.position <= 0.05) {
      target = config.gate.maxDistance;
    } else if (config.gate.toggleDirection) {
      target = runtime.lastDirection > 0 ? 0 : config.gate.maxDistance;
    } else {
      target = config.gate.maxDistance;
    }
  } else if (action.startsWith('goto:')) {
    const m = Number(action.slice(5));
    if (!Number.isFinite(m) || m < 0 || m > config.gate.maxDistance) {
      return { ok: false, status: 422, body: { status: 'invalid', error: 'target_out_of_range' } };
    }
    target = m;
  } else if (action.startsWith('goto_mm:')) {
    const mm = Number(action.slice(8));
    const m = mm / 1000;
    if (!Number.isFinite(mm) || m < 0 || m > config.gate.maxDistance) {
      return { ok: false, status: 422, body: { status: 'invalid', error: 'target_out_of_range' } };
    }
    target = m;
  } else {
    return { ok: false, status: 422, body: { status: 'invalid', error: 'unknown_command' } };
  }

  if (Math.abs(target - runtime.position) < 0.01) {
    runtime.targetPosition = target;
    runtime.moving = false;
    runtime.rpm = 0;
    runtime.gateState = target <= 0.01 ? 'closed' : (target >= config.gate.maxDistance - 0.01 ? 'open' : 'stopped');
    return { ok: true, status: 200, body: { status: 'ok', applied: false } };
  }

  runtime.targetPosition = target;
  const opening = target > runtime.position;
  runtime.lastDirection = opening ? 1 : -1;
  runtime.moving = true;
  runtime.gateState = opening ? 'opening' : 'closing';
  runtime.stopReason = 0;
  runtime.lastMoveMs = uptimeMs();
  runtime.lastStateChangeMs = uptimeMs();
  pushEvent('info', `command ${action}`);
  broadcastWs({ type: 'status', data: buildStatusPayload() });
  return { ok: true, status: 200, body: { status: 'ok', applied: true } };
}

function checkAuth(req, res, next) {
  if (!config.security.enabled || !config.security.apiToken) return next();
  const provided =
    req.get('X-Api-Key') ||
    req.get('X-API-Token') ||
    (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const expected = config.security.apiToken;
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length || a.length === 0 || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ status: 'unauthorized' });
  }
  return next();
}

const app = express();
app.use(express.json({ limit: '256kb' }));

app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ status: 'bad_json' });
  }
  return next(err);
});

app.use('/api', (req, res, next) => {
  runtime.stats.apiReqCount += 1;
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/status', checkAuth, (req, res) => {
  runtime.stats.statusReqCount += 1;
  res.json(buildStatusPayload(req.get('host')));
});

app.get('/api/status-lite', checkAuth, (req, res) => {
  runtime.stats.statusLiteReqCount += 1;
  res.json(buildStatusLitePayload());
});

app.get('/api/config', checkAuth, (req, res) => {
  res.json(redactConfig(config, true));
});

app.post('/api/config/validate', checkAuth, (req, res) => {
  const payload = req.body && typeof req.body.config === 'object' ? req.body.config : req.body;
  const merged = mergeDeepPreserveSecrets(config, payload);
  const details = validateConfigPayload(merged);
  if (details.length > 0) {
    return res.status(422).json({ status: 'invalid', details });
  }
  return res.json({ status: 'ok' });
});

const handleConfigSave = (req, res) => {
  if (runtime.moving) {
    return res.status(409).json({ status: 'busy', error: 'gate_moving' });
  }
  const payload = req.body && typeof req.body.config === 'object' ? req.body.config : req.body;
  const previousWebPort = config.device.webPort;
  const merged = mergeDeepPreserveSecrets(config, payload);
  const details = validateConfigPayload(merged);
  if (details.length > 0) {
    return res.status(422).json({ status: 'invalid', details });
  }
  config = merged;
  runtime.stats.lastSaveMs = Date.now();
  runtime.stats.lastSaveError = '';
  if (config.device.webPort !== previousWebPort) {
    return res.json({
      status: 'ok',
      apply: 'restart',
      restartMs: 1500,
      redirectPort: config.device.webPort,
    });
  }
  broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
  return res.json({ status: 'ok', apply: 'scheduled' });
};

app.put('/api/config', checkAuth, handleConfigSave);
app.post('/api/config', checkAuth, handleConfigSave);

app.get('/api/motion/profile', checkAuth, (req, res) => {
  res.json({
    motion: {
      ...deepClone(config.motion),
      effective: buildMotionEffective(config),
    },
  });
});

app.post('/api/motion/profile', checkAuth, (req, res) => {
  if (runtime.moving) {
    return res.status(409).json({ status: 'busy', error: 'gate_moving' });
  }
  const merged = mergeDeepPreserveSecrets(config, { motion: req.body });
  const details = validateConfigPayload(merged);
  if (details.length > 0) {
    return res.status(422).json({ status: 'invalid', details });
  }
  config = merged;
  runtime.stats.lastSaveMs = Date.now();
  return res.json({ status: 'ok', apply: 'scheduled' });
});

app.post('/api/motion/test', checkAuth, (req, res) => {
  const action = String(req.body?.action || '').trim();
  if (!action) return res.status(400).json({ status: 'missing_action' });
  const result = executeGateAction(action);
  return res.status(result.status).json(result.body);
});

app.get('/api/mqtt/status', checkAuth, (req, res) => {
  res.json({
    enabled: config.mqtt.enabled,
    connected: Boolean(config.mqtt.enabled && config.mqtt.server),
    state: config.mqtt.enabled && config.mqtt.server ? 0 : -1,
    error: config.mqtt.enabled ? (config.mqtt.server ? '' : 'missing_server') : 'disabled',
  });
});

app.post('/api/mqtt/test', checkAuth, (req, res) => {
  if (!config.mqtt.enabled || !config.mqtt.server) {
    return res.json({
      ok: false,
      topic: `${config.mqtt.topicBase || 'brama'}/test`,
      msg: 'disabled',
      connected: false,
      state: -1,
      error: !config.mqtt.enabled ? 'mqtt_disabled' : 'missing_server',
    });
  }
  return res.json({
    ok: true,
    topic: `${config.mqtt.topicBase || 'brama'}/status`,
    msg: 'ok',
    connected: true,
    state: 0,
    error: '',
  });
});

app.post('/api/led/test', checkAuth, (req, res) => {
  runtime.led.testActive = true;
  runtime.led.overridePattern = 'test';
  runtime.led.overrideUntilMs = Date.now() + 2500;
  pushEvent('info', 'LED test triggered');
  res.json({ status: 'ok' });
});

app.get('/api/led', checkAuth, (req, res) => {
  res.json({
    enabled: config.led.enabled,
    mode: config.led.mode,
    defaultMode: config.led.defaultMode,
    brightness: config.led.brightness,
    ringStartIndex: config.led.ringStartIndex,
    ringReverse: config.led.ringReverse,
    count: config.led.count,
  });
});

app.post('/api/led', checkAuth, (req, res) => {
  const body = req.body || {};
  if (body.brightness !== undefined) {
    const b = Number(body.brightness);
    if (!Number.isFinite(b) || b < 0 || b > 100) {
      return res.status(422).json({ status: 'invalid', error: 'brightness_out_of_range' });
    }
    config.led.brightness = Math.round(b);
  }
  if (body.ringStartIndex !== undefined) {
    const s = Number(body.ringStartIndex);
    if (!Number.isFinite(s) || s < -4096 || s > 4096) {
      return res.status(422).json({ status: 'invalid', error: 'ringStartIndex_out_of_range' });
    }
    config.led.ringStartIndex = Math.round(s);
  }
  if (body.ringReverse !== undefined) config.led.ringReverse = Boolean(body.ringReverse);
  if (body.enabled !== undefined) config.led.enabled = Boolean(body.enabled);
  if (typeof body.mode === 'string') config.led.mode = body.mode;
  if (typeof body.pattern === 'string') {
    const ms = Number(body.overrideMs ?? body.duration ?? 800);
    runtime.led.overridePattern = body.pattern;
    runtime.led.overrideUntilMs = Date.now() + Math.max(100, Math.min(10000, ms));
  }
  if (body.test) {
    runtime.led.testActive = true;
    runtime.led.overrideUntilMs = Date.now() + 2500;
  }
  return res.json({
    status: 'ok',
    led: {
      enabled: config.led.enabled,
      mode: config.led.mode,
      brightness: config.led.brightness,
      ringStartIndex: config.led.ringStartIndex,
      ringReverse: config.led.ringReverse,
    },
  });
});

app.get('/api/remotes', checkAuth, (req, res) => {
  res.json({
    antiRepeatMs: config.remotes.antiRepeatMs,
    antiReplay: config.remotes.antiReplay,
    replayWindow: config.remotes.replayWindow,
    remotes: config.remotes.items.map((r) => r.serial),
    items: config.remotes.items,
  });
});

app.post('/api/remotes', checkAuth, (req, res) => {
  const serial = Number(req.body?.serial || 0);
  if (!Number.isFinite(serial) || serial <= 0) {
    return res.status(400).json({ status: 'missing_serial' });
  }
  const hasName = Object.prototype.hasOwnProperty.call(req.body || {}, 'name');
  const name = hasName ? String(req.body.name || '') : '';
  const action = String(req.body?.action || '');
  const upsert = Boolean(req.body?.upsert);
  const existing = config.remotes.items.find((r) => r.serial === serial);
  const enabled = Object.prototype.hasOwnProperty.call(req.body || {}, 'enabled')
    ? Boolean(req.body.enabled)
    : (existing ? existing.enabled : true);

  if (action === 'update') {
    if (!existing && !upsert) {
      return res.status(404).json({ status: 'not_found' });
    }
    if (!existing && upsert) {
      config.remotes.items.push({ serial, name, enabled, lastCounter: 0, lastSeenMs: 0 });
    } else if (existing) {
      if (hasName) existing.name = name;
      existing.enabled = enabled;
    }
    runtime.stats.lastRemotesSaveMs = Date.now();
    return res.json({ status: 'ok' });
  }

  if (action && action !== 'add') {
    return res.status(400).json({ status: 'bad_payload', error: 'bad_action' });
  }
  if (existing) {
    return res.status(409).json({ status: 'exists' });
  }
  config.remotes.items.push({ serial, name, enabled, lastCounter: 0, lastSeenMs: 0 });
  runtime.stats.lastRemotesSaveMs = Date.now();
  return res.json({ status: 'ok' });
});

app.delete('/api/remotes', checkAuth, (req, res) => {
  const serial = Number(req.body?.serial || 0);
  if (!Number.isFinite(serial) || serial <= 0) {
    return res.status(400).json({ status: 'missing_serial' });
  }
  const idx = config.remotes.items.findIndex((r) => r.serial === serial);
  if (idx === -1) return res.status(404).json({ status: 'not_found' });
  config.remotes.items.splice(idx, 1);
  runtime.stats.lastRemotesSaveMs = Date.now();
  return res.json({ status: 'ok' });
});

app.get('/api/learn', checkAuth, (req, res) => {
  res.json({
    enabled: runtime.learnMode,
    remainingMs: runtime.learnMode && runtime.learnModeUntilMs > Date.now()
      ? runtime.learnModeUntilMs - Date.now()
      : 0,
  });
});

app.post('/api/learn', checkAuth, (req, res) => {
  runtime.learnMode = Boolean(req.body?.enable);
  runtime.learnModeUntilMs = runtime.learnMode ? Date.now() + 30000 : 0;
  pushEvent('info', runtime.learnMode ? 'learn mode on' : 'learn mode off');
  broadcastWs({ type: 'learn_mode', enabled: runtime.learnMode });
  res.json({ status: 'ok', enabled: runtime.learnMode });
});

app.get('/api/test_remote', checkAuth, (req, res) => {
  res.json({ ...runtime.lastRemote });
});

app.post('/api/test_remote', checkAuth, (req, res) => {
  const serial = Number(req.body?.serial || 0);
  const encript = Number(req.body?.encript || 0);
  const btnToggle = Boolean(req.body?.btnToggle);
  const btnGreen = Boolean(req.body?.btnGreen);
  let entry = config.remotes.items.find((r) => r.serial === serial);
  let learned = false;
  if (!entry && serial > 0 && runtime.learnMode) {
    entry = {
      serial,
      name: `Pilot ${serial}`,
      enabled: true,
      lastCounter: encript,
      lastSeenMs: uptimeMs(),
    };
    config.remotes.items.push(entry);
    runtime.stats.lastRemotesSaveMs = Date.now();
    runtime.stats.lastRemotesSaveOk = true;
    learned = true;
    pushEvent('info', `learned remote ${serial}`);
    broadcastWs({ type: 'learn', serial, name: entry.name });
  } else if (!entry && serial > 0) {
    pushEvent('warn', `unknown remote rejected ${serial}`);
  }
  const known = Boolean(entry);
  const authorized = Boolean(entry && entry.enabled);
  runtime.lastRemote = {
    serial,
    encript,
    btnToggle,
    btnGreen,
    batteryLow: false,
    ts: uptimeMs(),
    known,
    authorized,
    name: entry ? entry.name : '',
    enabled: entry ? entry.enabled : false,
  };
  broadcastWs({ type: 'test_remote', serial, encript, btnToggle, btnGreen, known, authorized });
  if (authorized && (btnToggle || btnGreen) && !learned) {
    entry.lastCounter = encript;
    entry.lastSeenMs = uptimeMs();
    executeGateAction('toggle');
  }
  res.json({ status: 'ok', known, authorized, learned });
});

app.get('/api/fs_status', checkAuth, (req, res) => {
  res.json({
    mounted: true,
    totalBytes: 1507328,
    usedBytes: 245760,
    freeBytes: 1261568,
    statsCached: true,
    exists_config: true,
    config_size: JSON.stringify(config).length,
    last_save_ms: runtime.stats.lastSaveMs,
    last_save_error: runtime.stats.lastSaveError,
  });
});

app.get('/api/fslist', checkAuth, (req, res) => {
  try {
    const files = fs.readdirSync(DATA_DIR).map((name) => `/${name}`);
    res.json({ files });
  } catch {
    res.status(500).json({ files: [], error: 'fs_open_failed' });
  }
});

app.get('/api/diagnostics', checkAuth, (req, res) => {
  const statusSnap = buildStatusPayload(req.get('host'));
  const up = uptimeMs();
  res.json({
    uptimeMs: up,
    json: { lastBadMs: 0, lastBadLen: 0, lastBadTag: '', lastBadErr: '', lastBadHead: '' },
    led: statusSnap.led,
    wifi: statusSnap.wifi,
    runtime: {
      hardDiagVer: 1,
      uptimeMs: up,
      bootCount: 1,
      resetReasonCode: 1,
      resetReason: 'poweron',
      freeHeap: 184320,
      minFreeHeap: 152400,
      maxAllocHeap: 110592,
      mainLoopStackWords: 1420,
      gateTaskStackWords: 1890,
      mainLoopAgeMs: 4,
      gateTaskAgeMs: 8,
      webMaintenanceAgeMs: 120,
      apiReqCount: runtime.stats.apiReqCount,
      statusReqCount: runtime.stats.statusReqCount,
      statusLiteReqCount: runtime.stats.statusLiteReqCount,
      statusErrors: 0,
      statusSlowCount: 0,
      lastStatusDurationUs: 840,
      maxStatusDurationUs: 3200,
      wsClients: wss ? wss.clients.size : 0,
    },
    otaGuard: {
      running: 'app0',
      lastGood: 'app0',
      trial: false,
      confirmed: true,
      crashCount: 0,
      selfTest: 'ok',
    },
    lastCrash: {
      valid: false,
      resetReason: 'poweron',
      pc: '',
      task: '',
      uptimeMs: 0,
    },
    hoverLink: {
      refLossCount: 0,
      refLossLastMs: 0,
      homingAwaitCommand: false,
    },
    hoverUart: {
      ...statusSnap.hb,
      rxLines: runtime.stats.rxLines,
      rxTelLines: runtime.stats.rxTelLines,
      rxBadLines: runtime.stats.rxBadLines,
      lastCmdSpeed: runtime.moving ? runtime.lastDirection * 120 : 0,
    },
    position: {
      positionMetersRaw: statusSnap.gate.position,
      positionMetersFiltered: statusSnap.gate.position,
      positionMmCtrl: Math.round(statusSnap.gate.position * 1000),
      hbOriginDistMm: config.gate.hbOriginDistMm,
      maxDistanceMeters: config.gate.maxDistance,
      finalErrorMm: 0,
      stopConfirmCount: 0,
    },
    gate: {
      stopReason: runtime.stopReason,
      stopReasonLabel: runtime.stopReason === 0 ? 'none' : 'user',
      faultSeverityCode: runtime.faultSeverity === 'none' ? 0 : 1,
      faultSeverity: runtime.faultSeverity,
      faultCode: runtime.faultCode,
      faultReason: runtime.faultReason,
      faultReasonLabel: runtime.faultReason === 0 ? 'none' : 'fault',
      warningCount: runtime.warningCount,
      softFaultCount: runtime.softFaultCount,
      softLimitsEnabled: config.gate.softLimitsEnabled,
      telemetryTimeoutMs: config.gate.telemetryTimeoutMs,
      telemetryGraceMs: config.gate.telemetryGraceMs,
      stallTimeoutMs: config.gate.stallTimeoutMs,
      overCurrentTripMs: config.gate.overCurrentTripMs,
      overCurrentCooldownMs: config.gate.overCurrentCooldownMs,
      overCurrentAutoRearm: config.gate.overCurrentAutoRearm,
      limitSafetyStopCount: 0,
    },
    remotes: {
      lastSaveOk: runtime.stats.lastRemotesSaveOk,
      lastSaveMs: runtime.stats.lastRemotesSaveMs,
      lastSaveError: runtime.stats.lastRemotesSaveError,
    },
    loopTiming: {
      active: 'idle',
      activeUs: 14,
      wifi: { calls: Math.floor(up / 20), lastUs: 45, maxUs: 420 },
      configApply: { calls: Math.floor(up / 20), lastUs: 8, maxUs: 190 },
      mqtt: { calls: Math.floor(up / 20), lastUs: 16, maxUs: 310 },
      arduinoOta: { calls: Math.floor(up / 20), lastUs: 12, maxUs: 180 },
      otaGuard: { calls: Math.floor(up / 20), lastUs: 10, maxUs: 140 },
      webSocket: { calls: Math.floor(up / 1000), lastUs: 240, maxUs: 1850 },
      webMaintenance: { calls: Math.floor(up / 250), lastUs: 32, maxUs: 290 },
    },
    ota: statusSnap.ota,
    build: '2.4.0-esp32',
    buildCommit: 'github-migrated',
    buildChip: 'ESP32-WROOM-32',
    homing: statusSnap.homing,
  });
});

app.post('/api/wifi/reconnect', checkAuth, (req, res) => {
  runtime.wifiReconnectCount += 1;
  pushEvent('info', 'wifi reconnect triggered');
  broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
  res.json({ status: 'ok', reconnecting: true, reconnectCount: runtime.wifiReconnectCount });
});

app.post('/api/wifi', checkAuth, (req, res) => {
  runtime.wifiReconnectCount += 1;
  pushEvent('info', 'wifi reconnect triggered');
  broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
  res.json({ status: 'ok', reconnecting: true, reconnectCount: runtime.wifiReconnectCount });
});

app.post('/api/reboot', checkAuth, (req, res) => {
  pushEvent('warn', 'device reboot requested');
  res.json({ status: 'ok' });
});

const handleFactoryReset = (req, res) => {
  config = createDefaultConfig();
  runtime.position = 0;
  runtime.targetPosition = 0;
  runtime.moving = false;
  runtime.rpm = 0;
  runtime.gateState = 'closed';
  pushEvent('warn', 'factory reset executed');
  broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
  res.json({ status: 'ok' });
};
app.post('/api/factory_reset', checkAuth, handleFactoryReset);
app.post('/api/factory-reset', checkAuth, handleFactoryReset);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

const handleOtaUpload = (target) => (req, res) => {
  if (!config.ota.enabled) {
    return res.status(423).json({ ok: false, target, error: 'ota_disabled' });
  }
  if (runtime.moving) {
    return res.status(409).json({ ok: false, target, error: 'gate_moving' });
  }
  if (!req.file || !req.file.size) {
    return res.status(400).json({ ok: false, target, error: 'empty_upload' });
  }
  runtime.ota.progress = 100;
  pushEvent('info', `OTA ${target} upload complete (${req.file.size} B)`);
  return res.json({ ok: true, target });
};
app.post('/api/ota/upload', checkAuth, upload.any(), handleOtaUpload('firmware'));
app.post('/api/ota/fs', checkAuth, upload.any(), handleOtaUpload('fs'));

app.post('/api/gate/calibrate', checkAuth, (req, res) => {
  const mode = String(req.body?.set || '').toLowerCase();
  if (!mode) return res.status(400).json({ status: 'missing_set' });
  if (mode === 'zero') {
    runtime.position = 0;
    runtime.targetPosition = 0;
    runtime.moving = false;
    runtime.rpm = 0;
    runtime.gateState = 'closed';
    pushEvent('info', 'calibrated ZERO');
    broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
    return res.json({ status: 'ok' });
  }
  if (mode === 'max') {
    if (runtime.position > 0.1) {
      config.gate.maxDistance = Number(runtime.position.toFixed(3));
      config.gate.totalDistance = config.gate.maxDistance;
    } else {
      runtime.position = config.gate.maxDistance;
    }
    runtime.targetPosition = runtime.position;
    runtime.moving = false;
    runtime.rpm = 0;
    runtime.gateState = 'open';
    pushEvent('info', 'calibrated MAX');
    broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
    return res.json({ status: 'ok' });
  }
  return res.status(422).json({ status: 'invalid', error: 'calibrate_invalid' });
});

app.post('/api/zero', checkAuth, (req, res) => {
  runtime.position = 0;
  runtime.targetPosition = 0;
  runtime.moving = false;
  runtime.rpm = 0;
  runtime.gateState = 'closed';
  pushEvent('info', 'calibrated ZERO');
  broadcastWs({ type: 'status', data: buildStatusPayload(req.get('host')) });
  return res.json({ status: 'ok' });
});

app.post('/api/control', checkAuth, (req, res) => {
  const body = req.body || {};
  let action = String(body.action || body.cmd || '').trim();
  if (!action) {
    if (Number.isFinite(Number(body.position))) action = `goto:${Number(body.position).toFixed(3)}`;
    else if (Number.isFinite(Number(body.target))) action = `goto:${Number(body.target).toFixed(3)}`;
    else if (Number.isFinite(Number(body.positionMm))) action = `goto_mm:${Math.round(Number(body.positionMm))}`;
    else if (Number.isFinite(Number(body.targetMm))) action = `goto_mm:${Math.round(Number(body.targetMm))}`;
  }
  const result = executeGateAction(action);
  return res.status(result.status).json(result.body);
});

app.post('/api/move', checkAuth, (req, res) => {
  const body = req.body || {};
  let action = '';
  if (Number.isFinite(Number(body.position))) action = `goto:${Number(body.position).toFixed(3)}`;
  else if (Number.isFinite(Number(body.target))) action = `goto:${Number(body.target).toFixed(3)}`;
  else if (Number.isFinite(Number(body.positionMm))) action = `goto_mm:${Math.round(Number(body.positionMm))}`;
  else if (Number.isFinite(Number(body.targetMm))) action = `goto_mm:${Math.round(Number(body.targetMm))}`;
  const result = executeGateAction(action);
  return res.status(result.status).json(result.body);
});

app.get('/control', checkAuth, (req, res) => {
  const action = String(req.query.command || '').trim();
  const result = executeGateAction(action);
  return res.status(result.status).json(result.body);
});

app.use(express.static(DATA_DIR, {
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store');
    }
  },
}));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastWs(payloadObj) {
  if (wss.clients.size === 0) return;
  const msg = JSON.stringify(payloadObj);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(msg);
      } catch {}
    }
  });
}

wss.on('connection', (ws) => {
  try {
    ws.send(JSON.stringify({ type: 'status', data: buildStatusPayload() }));
  } catch {}
});

// Physics & telemetry simulation loop (10 Hz)
let lastTickMs = Date.now();
let lastWsBroadcastMs = Date.now();
setInterval(() => {
  const now = Date.now();
  const dtSec = Math.min(0.25, Math.max(0.01, (now - lastTickMs) / 1000));
  lastTickMs = now;
  runtime.lastTelMs = now;

  if (runtime.moving) {
    const dir = runtime.targetPosition >= runtime.position ? 1 : -1;
    const eff = buildMotionEffective(config);
    const speedLimit = dir > 0 ? eff.maxSpeedOpen : eff.maxSpeedClose;
    const metersPerSec = Math.max(0.25, Math.min(1.2, (speedLimit / 300) * 0.7));
    const distLeft = Math.abs(runtime.targetPosition - runtime.position);
    const step = metersPerSec * dtSec;
    if (distLeft <= step) {
      runtime.position = runtime.targetPosition;
      runtime.moving = false;
      runtime.rpm = 0;
      runtime.iA = 0.14;
      if (runtime.position <= 0.01) {
        runtime.position = 0;
        runtime.gateState = 'closed';
        pushEvent('info', 'gate closed');
      } else if (runtime.position >= config.gate.maxDistance - 0.01) {
        runtime.position = config.gate.maxDistance;
        runtime.gateState = 'open';
        pushEvent('info', 'gate open');
      } else {
        runtime.gateState = 'stopped';
        pushEvent('info', 'gate reached target');
      }
      runtime.lastStateChangeMs = uptimeMs();
      broadcastWs({ type: 'status', data: buildStatusPayload() });
      lastWsBroadcastMs = now;
    } else {
      runtime.position += dir * step;
      runtime.rpm = Math.round(dir * Math.min(350, Math.max(30, metersPerSec * 220)));
      runtime.iA = Number((1.8 + metersPerSec * 1.4).toFixed(2));
    }
  }

  runtime.stats.rxLines += 1;
  runtime.stats.rxTelLines += 1;

  if (runtime.learnMode && runtime.learnModeUntilMs > 0 && now >= runtime.learnModeUntilMs) {
    runtime.learnMode = false;
    runtime.learnModeUntilMs = 0;
    pushEvent('info', 'learn mode off');
    broadcastWs({ type: 'learn_mode', enabled: false });
  }

  const interval = runtime.moving ? 250 : 1500;
  if (now - lastWsBroadcastMs >= interval) {
    lastWsBroadcastMs = now;
    broadcastWs({ type: 'status', data: buildStatusPayload() });
  }
}, 100);

server.listen(PORT, HOST, () => {
  console.log(`GateOS Web UI & Simulator listening on http://${HOST}:${PORT}`);
});
