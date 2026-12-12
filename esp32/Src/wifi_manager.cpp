#include "wifi_manager.h"
#include <WiFi.h>
#include <esp_wifi.h>

WiFiManagerClass WiFiManager;

namespace {
constexpr uint32_t kStaRetryIntervalMs = 12000;
constexpr uint32_t kApFallbackStaRetryIntervalMs = 20000;
} // namespace

WiFiManagerClass::WiFiManagerClass() : cfg(nullptr) {}

bool WiFiManagerClass::applyStaticIp() {
  if (!cfg || !cfg->wifiConfig.staticIp.enabled) return false;
  IPAddress ip, gw, mask, dns1, dns2;
  if (!ip.fromString(cfg->wifiConfig.staticIp.ip)) return false;
  if (!gw.fromString(cfg->wifiConfig.staticIp.gateway)) return false;
  if (!mask.fromString(cfg->wifiConfig.staticIp.netmask)) return false;
  if (!cfg->wifiConfig.staticIp.dns1.isEmpty()) dns1.fromString(cfg->wifiConfig.staticIp.dns1);
  if (!cfg->wifiConfig.staticIp.dns2.isEmpty()) dns2.fromString(cfg->wifiConfig.staticIp.dns2);
  return WiFi.config(ip, gw, mask, dns1, dns2);
}

void WiFiManagerClass::configureSta(bool resetStaticIfDisabled) {
  if (!cfg) return;
  const char* host = cfg->deviceConfig.hostname.length() > 0
                       ? cfg->deviceConfig.hostname.c_str()
                       : "gateos";
  WiFi.setHostname(host);
  if (cfg->wifiConfig.staticIp.enabled) {
    applyStaticIp();
  } else if (resetStaticIfDisabled) {
    // Switch back to DHCP when static IP was turned off at runtime.
    WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE);
  }
}

void WiFiManagerClass::startAp(const char* reason) {
  if (!cfg) return;
  if (apMode) return;
  apMode = true;

  // Keep STA active alongside AP whenever an SSID is configured so background
  // STA recovery works automatically without requiring a reboot.
  noSsidAp = (cfg->wifiConfig.ssid.length() == 0);
  WiFi.mode(noSsidAp ? WIFI_AP : WIFI_AP_STA);

  String ssid = cfg->wifiConfig.apFallback.ssid;
  if (ssid.length() == 0) ssid = "GateOS-Setup";
  const char* pass = cfg->wifiConfig.apFallback.password.c_str();
  if (strlen(pass) < 8) {
    WiFi.softAP(ssid.c_str());
  } else {
    WiFi.softAP(ssid.c_str(), pass);
  }
  Serial.printf("[WIFI] Fallback AP started (%s) mode=%s ssid=%s\n",
                reason ? reason : "unknown",
                noSsidAp ? "AP" : "AP_STA",
                ssid.c_str());
}

void WiFiManagerClass::stopFallbackAp() {
  if (!apMode) return;
  apMode = false;
  noSsidAp = false;
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  esp_wifi_set_ps(WIFI_PS_NONE);
  Serial.println("[WIFI] STA recovered - fallback AP stopped, mode=STA");
}

void WiFiManagerClass::startStaAttempt(uint32_t nowMs) {
  if (!cfg || cfg->wifiConfig.ssid.length() == 0) return;
  lastAttempt = nowMs;
  if (WiFi.status() == WL_CONNECTED) return;

  // Avoid tearing down an active scan/auth burst unless previous status failed.
  wl_status_t st = WiFi.status();
  if (st == WL_CONNECT_FAILED || st == WL_CONNECTION_LOST || st == WL_NO_SSID_AVAIL) {
    WiFi.disconnect(false, false);
  }
  configureSta(false);
  WiFi.begin(cfg->wifiConfig.ssid.c_str(), cfg->wifiConfig.password.c_str());
  Serial.printf("[WIFI] STA attempt ssid=%s mode=%s\n",
                cfg->wifiConfig.ssid.c_str(),
                apMode ? "AP_STA" : "STA");
}

void WiFiManagerClass::begin(ConfigManager* cfg_) {
  cfg = cfg_;
  apMode = false;
  noSsidAp = false;
  wasConnected = false;
  hasConnectedOnce = false;
  reconnectCount = 0;

  const uint32_t now = millis();
  lastAttempt = 0;
  disconnectStartedMs = now;

  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);

  activeSsid = cfg ? cfg->wifiConfig.ssid : "";
  activePassword = cfg ? cfg->wifiConfig.password : "";
  activeStaticEnabled = cfg ? cfg->wifiConfig.staticIp.enabled : false;
  activeStaticIp = cfg ? cfg->wifiConfig.staticIp.ip : "";
  activeStaticGw = cfg ? cfg->wifiConfig.staticIp.gateway : "";
  activeStaticMask = cfg ? cfg->wifiConfig.staticIp.netmask : "";

  if (cfg && cfg->wifiConfig.ssid.length() > 0) {
    WiFi.mode(WIFI_STA);
    esp_wifi_set_ps(WIFI_PS_NONE); // Disable power save — eliminates 200-500ms ping latency
    configureSta(false);
    WiFi.begin(cfg->wifiConfig.ssid.c_str(), cfg->wifiConfig.password.c_str());
    lastAttempt = now;
    disconnectStartedMs = now;
  } else {
    startAp("no_ssid");
  }

  if (WiFi.status() == WL_CONNECTED) {
    wasConnected = true;
    hasConnectedOnce = true;
    disconnectStartedMs = 0;
    Serial.printf("[WIFI] Connected to %s, IP: %s\n",
                  WiFi.SSID().c_str(),
                  WiFi.localIP().toString().c_str());
  }
}

void WiFiManagerClass::applyConfig() {
  if (!cfg) return;

  const bool credsChanged =
      (activeSsid != cfg->wifiConfig.ssid) ||
      (activePassword != cfg->wifiConfig.password);
  const bool staticChanged =
      (activeStaticEnabled != cfg->wifiConfig.staticIp.enabled) ||
      (activeStaticEnabled && (activeStaticIp != cfg->wifiConfig.staticIp.ip ||
                               activeStaticGw != cfg->wifiConfig.staticIp.gateway ||
                               activeStaticMask != cfg->wifiConfig.staticIp.netmask));

  if (!credsChanged && !staticChanged) return;

  activeSsid = cfg->wifiConfig.ssid;
  activePassword = cfg->wifiConfig.password;
  activeStaticEnabled = cfg->wifiConfig.staticIp.enabled;
  activeStaticIp = cfg->wifiConfig.staticIp.ip;
  activeStaticGw = cfg->wifiConfig.staticIp.gateway;
  activeStaticMask = cfg->wifiConfig.staticIp.netmask;

  Serial.println("[WIFI] Applying updated WiFi configuration");
  if (cfg->wifiConfig.ssid.length() == 0) {
    WiFi.disconnect(false, false);
    wasConnected = false;
    disconnectStartedMs = millis();
    startAp("no_ssid");
    return;
  }

  noSsidAp = false;
  if (!apMode) {
    WiFi.mode(WIFI_STA);
    esp_wifi_set_ps(WIFI_PS_NONE);
  } else {
    WiFi.mode(WIFI_AP_STA);
  }
  WiFi.disconnect(false, false);
  wasConnected = false;
  disconnectStartedMs = millis();
  configureSta(true);
  startStaAttempt(millis());
}

void WiFiManagerClass::reconnectNow() {
  if (!cfg) return;
  if (cfg->wifiConfig.ssid.length() == 0) {
    startAp("no_ssid");
    return;
  }
  const uint32_t now = millis();
  noSsidAp = false;
  disconnectStartedMs = now;
  lastAttempt = 0;
  if (apMode) {
    WiFi.mode(WIFI_AP_STA);
  } else {
    WiFi.mode(WIFI_STA);
    esp_wifi_set_ps(WIFI_PS_NONE);
  }
  WiFi.disconnect(false, false);
  wasConnected = false;
  configureSta(true);
  startStaAttempt(now);
}

void WiFiManagerClass::loop() {
  if (!cfg) return;

  const uint32_t now = millis();
  const bool staConnected = (WiFi.status() == WL_CONNECTED);

  if (staConnected) {
    if (!wasConnected) {
      wasConnected = true;
      disconnectStartedMs = 0;
      if (hasConnectedOnce) {
        reconnectCount++;
      }
      hasConnectedOnce = true;
      esp_wifi_set_ps(WIFI_PS_NONE);
      if (apMode && cfg->wifiConfig.ssid.length() > 0) {
        stopFallbackAp();
      }
      Serial.printf("[WIFI] Connected to %s, IP: %s (reconnects=%lu)\n",
                    WiFi.SSID().c_str(),
                    WiFi.localIP().toString().c_str(),
                    (unsigned long)reconnectCount);
    }
    return;
  }

  // Edge: STA just dropped — reset disconnect timer from THIS moment (not boot!).
  if (wasConnected) {
    wasConnected = false;
    disconnectStartedMs = now;
    lastAttempt = now;
    Serial.printf("[WIFI] Connection lost (last ssid=%s) - starting recovery\n",
                  cfg->wifiConfig.ssid.c_str());
  } else if (disconnectStartedMs == 0) {
    disconnectStartedMs = now;
  }

  if (cfg->wifiConfig.ssid.length() == 0) {
    if (!apMode) startAp("no_ssid");
    return;
  }

  // Retry STA periodically both in STA mode and while fallback AP_STA is up.
  const uint32_t retryInterval = apMode ? kApFallbackStaRetryIntervalMs : kStaRetryIntervalMs;
  if ((uint32_t)(now - lastAttempt) >= retryInterval) {
    startStaAttempt(now);
  }

  // Enter AP_STA fallback after fallbackTimeoutMs of continuous disconnect,
  // while keeping background STA recovery alive.
  if (!apMode && cfg->wifiConfig.apFallback.fallbackTimeoutMs > 0 &&
      (uint32_t)(now - disconnectStartedMs) >= cfg->wifiConfig.apFallback.fallbackTimeoutMs) {
    startAp("timeout");
  }
}

bool WiFiManagerClass::isConnected() {
  return WiFi.status() == WL_CONNECTED;
}

uint32_t WiFiManagerClass::getDisconnectDurationMs() const {
  if (WiFi.status() == WL_CONNECTED || disconnectStartedMs == 0) return 0;
  return (uint32_t)(millis() - disconnectStartedMs);
}

String WiFiManagerClass::getModeString() {
  return String(getModeCString());
}

const char* WiFiManagerClass::getModeCString() {
  if (isConnected()) return "STA";
  if (apMode) return noSsidAp ? "AP" : "AP+STA";
  return "DISCONNECTED";
}
