#pragma once
#include <Arduino.h>
#include "config_manager.h"

// WiFiManager - WiFi connection with non-blocking AP fallback & auto-recovery
class WiFiManagerClass {
public:
  WiFiManagerClass();
  void begin(ConfigManager* cfg);
  void applyConfig();
  void reconnectNow();
  void loop();

  bool isConnected();
  bool isApFallbackActive() const { return apMode && !noSsidAp; }
  uint32_t getReconnectCount() const { return reconnectCount; }
  uint32_t getDisconnectDurationMs() const;
  String getModeString();
  const char* getModeCString();

private:
  void configureSta(bool resetStaticIfDisabled);
  void startStaAttempt(uint32_t nowMs);
  void startAp(const char* reason);
  void stopFallbackAp();
  bool applyStaticIp();

  ConfigManager* cfg;
  uint32_t lastAttempt = 0;
  uint32_t disconnectStartedMs = 0;
  uint32_t reconnectCount = 0;
  bool apMode = false;
  bool noSsidAp = false;
  bool wasConnected = false;
  bool hasConnectedOnce = false;
  String activeSsid;
  String activePassword;
  bool activeStaticEnabled = false;
  String activeStaticIp;
  String activeStaticGw;
  String activeStaticMask;
};

extern WiFiManagerClass WiFiManager;
