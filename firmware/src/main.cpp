#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include "../include/config.h"
#include "../include/types.h"
#include "sensors.h"
#include "rule_engine.h"
#include "sms_queue.h"

static SensorManager sensors;
static SmsAlertQueue smsQueue;
static PatientVitalsSnapshot currentVitals;
static uint64_t lastSampleMs = 0;

static void postTelemetryToClinicTablet(const PatientVitalsSnapshot& v, uint8_t batteryPct) {
  if (WiFi.status() != WL_CONNECTED) return;

  StaticJsonDocument<768> doc;
  doc["patientId"] = DEFAULT_PATIENT_ID;
  doc["bedId"] = DEFAULT_BED_ID;
  doc["deviceNodeId"] = DEVICE_NODE_ID;
  doc["batteryPct"] = batteryPct;

  auto encodeVital = [&](const char* key, const VitalReading& r) {
    JsonObject obj = doc.createNestedObject(key);
    if (r.hasValue) obj["value"] = r.value;
    else obj["value"] = nullptr;
    obj["source"] = r.source;
    obj["validity_status"] = validityToStr(r.status);
    if (r.status == MISSING) obj["disconnected"] = true;
    obj["timestamp"] = (unsigned long long)r.timestampMs;
  };

  encodeVital("hr", v.hr);
  encodeVital("spo2", v.spo2);
  encodeVital("skinTemp", v.skinTemp);
  encodeVital("sbp", v.sbp);
  encodeVital("dbp", v.dbp);

  String payload;
  serializeJson(doc, payload);

  HTTPClient http;
  http.begin(CLINIC_API_URL);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(2500);
  http.POST(payload);
  http.end();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n[MaCare Watch] ESP32-WROOM-32D Firmware Booting...");

  sensors.begin();
  smsQueue.begin();

  WiFi.mode(WIFI_STA);
  WiFi.begin(CLINIC_WIFI_SSID, CLINIC_WIFI_PASS);

  // Initialize simulation baseline if SIMULATION_MODE is enabled
  uint64_t now = millis();
  sensors.handleSerialTestVector(
    "{\"hr\":78,\"spo2\":98,\"skin_temp\":36.5,\"sbp\":116,\"dbp\":74}",
    currentVitals,
    now
  );
}

void loop() {
  uint64_t now = millis();

  // Accept live JSON synthetic test vectors over USB UART0
  if (Serial.available()) {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line.startsWith("{")) {
      if (sensors.handleSerialTestVector(line, currentVitals, now)) {
        Serial.println("[TEST-VECTOR] Applied JSON snapshot.");
        lastSampleMs = 0; // Trigger immediate evaluation
      }
    }
  }

  if (now - lastSampleMs >= 2000) {
    lastSampleMs = now;
    sensors.sampleAll(currentVitals, now);
    DerivedMetrics derived = computeDerived(currentVitals, now);
    RuleEvaluation eval = evaluateRules(currentVitals, derived);
    uint8_t bat = sensors.readBatteryPct();

    Serial.printf(
      "[EVAL] %s | Rule:%s | HR:%.0f(%s) SpO2:%.0f(%s) SkinT:%.1f(%s) BP:%.0f/%.0f(%s) SI:%.2f(%s) Queue:%u\n",
      priorityToStr(eval.priority),
      eval.triggeringRuleId[0] ? eval.triggeringRuleId : "NONE",
      currentVitals.hr.value, validityToStr(currentVitals.hr.status),
      currentVitals.spo2.value, validityToStr(currentVitals.spo2.status),
      currentVitals.skinTemp.value, validityToStr(currentVitals.skinTemp.status),
      currentVitals.sbp.value, currentVitals.dbp.value, validityToStr(currentVitals.sbp.status),
      derived.si, derived.siAvailable ? "OK" : "BLOCKED",
      (unsigned)smsQueue.pendingCount()
    );

    if (eval.priority != PRIORITY_NORMAL) {
      QueuedSmsAlert alert;
      snprintf(alert.id, sizeof(alert.id), "ESP-%llu", (unsigned long long)now);
      snprintf(alert.patientId, sizeof(alert.patientId), "%s", DEFAULT_PATIENT_ID);
      snprintf(alert.bedId, sizeof(alert.bedId), "%s", DEFAULT_BED_ID);
      alert.eventTimestampMs = now;
      alert.priority = eval.priority;
      snprintf(alert.triggeringRuleId, sizeof(alert.triggeringRuleId), "%s", eval.triggeringRuleId);
      snprintf(
        alert.smsPayload,
        sizeof(alert.smsPayload),
        "MACARE %s %s %s [%s] HR:%.0f SpO2:%.0f%% SkinT:%.1fC BP:%.0f/%.0f SI:%.2f",
        DEFAULT_PATIENT_ID, DEFAULT_BED_ID, priorityToStr(eval.priority),
        eval.triggeringRuleId,
        currentVitals.hr.value, currentVitals.spo2.value, currentVitals.skinTemp.value,
        currentVitals.sbp.value, currentVitals.dbp.value,
        derived.siAvailable ? derived.si : 0.0f
      );
      alert.attemptCount = 0;
      alert.submittedToModem = false;
      smsQueue.enqueue(alert);
    }

    smsQueue.flushFifo(true);
    postTelemetryToClinicTablet(currentVitals, bat);
  }
}
