#pragma once

#include <Arduino.h>
#include "../include/types.h"

class SensorManager {
public:
  void begin();

  // Polls hardware sensors (or mock/serial JSON in SIMULATION_MODE) and enforces <2s disconnect detection
  void sampleAll(PatientVitalsSnapshot& out, uint64_t nowMs);

  // Parses a synthetic JSON line from USB Serial in SIMULATION_MODE
  // Example: {"hr":126,"spo2":94,"skin_temp":36.4,"sbp":84,"dbp":54,"bp_age_ms":0}
  bool handleSerialTestVector(const String& jsonLine, PatientVitalsSnapshot& out, uint64_t nowMs);

  // Reads 18650 battery percentage via GPIO34 voltage divider
  uint8_t readBatteryPct();

private:
  bool max30102Online = false;
  bool mlx90614Online = false;
  uint64_t lastMax30102ResponseMs = 0;
  uint64_t lastMlx90614ResponseMs = 0;

  VitalReading validateReading(
    float val, bool present, float minVal, float maxVal,
    const char* unit, const char* source, uint64_t tsMs,
    uint64_t nowMs, uint32_t staleWindowMs
  );

  bool probeI2CAddress(uint8_t addr);
};
