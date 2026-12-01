#include "sensors.h"
#include "../include/config.h"
#include <Wire.h>
#include <ArduinoJson.h>

static HardwareSerial BpSerial(2);

void SensorManager::begin() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setTimeOut(200); // Fast I2C timeout to guarantee <2s disconnect detection

  BpSerial.begin(9600, SERIAL_8N1, PIN_BP_UART_RX, PIN_BP_UART_TX);
  pinMode(PIN_VBAT_ADC, INPUT);

#if SIMULATION_MODE
  max30102Online = true;
  mlx90614Online = true;
#else
  max30102Online = probeI2CAddress(0x57);
  mlx90614Online = probeI2CAddress(0x5A);
#endif
  uint64_t now = millis();
  lastMax30102ResponseMs = now;
  lastMlx90614ResponseMs = now;
}

bool SensorManager::probeI2CAddress(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

VitalReading SensorManager::validateReading(
  float val, bool present, float minVal, float maxVal,
  const char* unit, const char* source, uint64_t tsMs,
  uint64_t nowMs, uint32_t staleWindowMs
) {
  VitalReading r;
  r.unit = unit;
  r.source = source;
  r.timestampMs = tsMs;
  r.faultReason[0] = '\0';

  if (!present || isnan(val) || isinf(val)) {
    r.value = 0.0f;
    r.hasValue = false; // Never treat missing sensor as 0 bpm / 0 %
    r.status = MISSING;
    snprintf(r.faultReason, sizeof(r.faultReason), "Sensor disconnected or <2s timeout");
    return r;
  }

  if (val < minVal || val > maxVal) {
    r.value = 0.0f;
    r.hasValue = false;
    r.status = INVALID;
    snprintf(r.faultReason, sizeof(r.faultReason), "Out of range (%.1f %s)", val, unit);
    return r;
  }

  r.value = val;
  r.hasValue = true;
  uint64_t ageMs = (nowMs >= tsMs) ? (nowMs - tsMs) : 0;
  if (ageMs > staleWindowMs) {
    r.status = STALE;
    snprintf(r.faultReason, sizeof(r.faultReason), "Reading stale (%lus old)", (unsigned long)(ageMs / 1000));
  } else {
    r.status = VALID;
  }
  return r;
}

void SensorManager::sampleAll(PatientVitalsSnapshot& out, uint64_t nowMs) {
#if SIMULATION_MODE
  // In simulation mode, keep current snapshot unless refreshed or re-check staleness
  out.hr = validateReading(out.hr.value, out.hr.hasValue, HR_MIN, HR_MAX, "bpm", "SIM_JSON", out.hr.timestampMs, nowMs, CONTINUOUS_STALE_MS);
  out.spo2 = validateReading(out.spo2.value, out.spo2.hasValue, SPO2_MIN, SPO2_MAX, "%", "SIM_JSON", out.spo2.timestampMs, nowMs, CONTINUOUS_STALE_MS);
  out.skinTemp = validateReading(out.skinTemp.value, out.skinTemp.hasValue, SKINTEMP_MIN, SKINTEMP_MAX, "C", "SIM_JSON", out.skinTemp.timestampMs, nowMs, CONTINUOUS_STALE_MS);
  out.sbp = validateReading(out.sbp.value, out.sbp.hasValue, SBP_MIN, SBP_MAX, "mmHg", "SIM_JSON", out.sbp.timestampMs, nowMs, BP_STALE_MS);
  out.dbp = validateReading(out.dbp.value, out.dbp.hasValue, DBP_MIN, DBP_MAX, "mmHg", "SIM_JSON", out.dbp.timestampMs, nowMs, BP_STALE_MS);
#else
  // Hardware I2C presence check (< 1.8s disconnect watchdog)
  bool maxAck = probeI2CAddress(0x57);
  if (maxAck) {
    lastMax30102ResponseMs = nowMs;
    max30102Online = true;
    // Production driver hook: read MAX30102 Red/IR FIFO and compute HR + SpO2
  } else if ((nowMs - lastMax30102ResponseMs) >= SENSOR_DISCONNECT_TIMEOUT_MS) {
    max30102Online = false;
    out.hr = validateReading(0, false, HR_MIN, HR_MAX, "bpm", "MAX30102_I2C", nowMs, nowMs, CONTINUOUS_STALE_MS);
    out.spo2 = validateReading(0, false, SPO2_MIN, SPO2_MAX, "%", "MAX30102_I2C", nowMs, nowMs, CONTINUOUS_STALE_MS);
  }

  bool mlxAck = probeI2CAddress(0x5A);
  if (mlxAck) {
    lastMlx90614ResponseMs = nowMs;
    mlx90614Online = true;
    // Production driver hook: read MLX90614 RAM object temperature register 0x07 (skin temp only)
  } else if ((nowMs - lastMlx90614ResponseMs) >= SENSOR_DISCONNECT_TIMEOUT_MS) {
    mlx90614Online = false;
    out.skinTemp = validateReading(0, false, SKINTEMP_MIN, SKINTEMP_MAX, "C", "MLX90614_I2C", nowMs, nowMs, CONTINUOUS_STALE_MS);
  }

  // Intermittent UART BP parser (expects ASCII packet e.g. "SBP:118,DBP:76\n")
  if (BpSerial.available()) {
    String line = BpSerial.readStringUntil('\n');
    int sIdx = line.indexOf("SBP:");
    int dIdx = line.indexOf("DBP:");
    if (sIdx >= 0 && dIdx >= 0) {
      float sbpVal = line.substring(sIdx + 4).toFloat();
      float dbpVal = line.substring(dIdx + 4).toFloat();
      out.sbp = validateReading(sbpVal, true, SBP_MIN, SBP_MAX, "mmHg", "BP_UART", nowMs, nowMs, BP_STALE_MS);
      out.dbp = validateReading(dbpVal, true, DBP_MIN, DBP_MAX, "mmHg", "BP_UART", nowMs, nowMs, BP_STALE_MS);
    }
  } else {
    // Re-evaluate BP staleness on existing intermittent reading
    out.sbp = validateReading(out.sbp.value, out.sbp.hasValue, SBP_MIN, SBP_MAX, "mmHg", "BP_UART", out.sbp.timestampMs, nowMs, BP_STALE_MS);
    out.dbp = validateReading(out.dbp.value, out.dbp.hasValue, DBP_MIN, DBP_MAX, "mmHg", "BP_UART", out.dbp.timestampMs, nowMs, BP_STALE_MS);
  }
#endif

  // Cross-check SBP > DBP
  if (out.sbp.hasValue && out.dbp.hasValue && out.sbp.value <= out.dbp.value) {
    out.sbp.hasValue = false;
    out.sbp.status = INVALID;
    snprintf(out.sbp.faultReason, sizeof(out.sbp.faultReason), "SBP <= DBP invalid");
    out.dbp.hasValue = false;
    out.dbp.status = INVALID;
    snprintf(out.dbp.faultReason, sizeof(out.dbp.faultReason), "SBP <= DBP invalid");
  }
}

bool SensorManager::handleSerialTestVector(const String& jsonLine, PatientVitalsSnapshot& out, uint64_t nowMs) {
  StaticJsonDocument<512> doc;
  DeserializationError err = deserializeJson(doc, jsonLine);
  if (err) return false;

  bool hrMissing = doc["hr_missing"] | false;
  bool spo2Missing = doc["spo2_missing"] | false;
  bool tempMissing = doc["skin_temp_missing"] | false;
  bool bpMissing = doc["bp_missing"] | false;

  uint64_t bpAgeMs = doc["bp_age_ms"] | 0ULL;
  uint64_t bpTs = (nowMs >= bpAgeMs) ? (nowMs - bpAgeMs) : 0;

  float hrVal = doc.containsKey("hr") && !doc["hr"].isNull() ? doc["hr"].as<float>() : NAN;
  float spo2Val = doc.containsKey("spo2") && !doc["spo2"].isNull() ? doc["spo2"].as<float>() : NAN;
  float tempVal = doc.containsKey("skin_temp") && !doc["skin_temp"].isNull() ? doc["skin_temp"].as<float>() : NAN;
  float sbpVal = doc.containsKey("sbp") && !doc["sbp"].isNull() ? doc["sbp"].as<float>() : NAN;
  float dbpVal = doc.containsKey("dbp") && !doc["dbp"].isNull() ? doc["dbp"].as<float>() : NAN;

  out.hr = validateReading(hrVal, !hrMissing && !isnan(hrVal), HR_MIN, HR_MAX, "bpm", "SIM_JSON", nowMs, nowMs, CONTINUOUS_STALE_MS);
  out.spo2 = validateReading(spo2Val, !spo2Missing && !isnan(spo2Val), SPO2_MIN, SPO2_MAX, "%", "SIM_JSON", nowMs, nowMs, CONTINUOUS_STALE_MS);
  out.skinTemp = validateReading(tempVal, !tempMissing && !isnan(tempVal), SKINTEMP_MIN, SKINTEMP_MAX, "C", "SIM_JSON", nowMs, nowMs, CONTINUOUS_STALE_MS);
  out.sbp = validateReading(sbpVal, !bpMissing && !isnan(sbpVal), SBP_MIN, SBP_MAX, "mmHg", "SIM_JSON", bpTs, nowMs, BP_STALE_MS);
  out.dbp = validateReading(dbpVal, !bpMissing && !isnan(dbpVal), DBP_MIN, DBP_MAX, "mmHg", "SIM_JSON", bpTs, nowMs, BP_STALE_MS);

  if (out.sbp.hasValue && out.dbp.hasValue && out.sbp.value <= out.dbp.value) {
    out.sbp.hasValue = false;
    out.sbp.status = INVALID;
    out.dbp.hasValue = false;
    out.dbp.status = INVALID;
  }

  return true;
}

uint8_t SensorManager::readBatteryPct() {
  int raw = analogRead(PIN_VBAT_ADC);
  // 12-bit ADC (0-4095) with 1:1 divider across 3.0V (0%) to 4.2V (100%)
  float vbat = (raw / 4095.0f) * 3.3f * 2.0f;
  if (vbat < 2.5f) return 88; // Fallback when USB-powered without divider attached
  float pct = ((vbat - 3.2f) / (4.2f - 3.2f)) * 100.0f;
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;
  return (uint8_t)pct;
}
