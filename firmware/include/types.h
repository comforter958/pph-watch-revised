#pragma once

#include <stdint.h>
#include <stdbool.h>

enum ValidityStatus {
  VALID = 0,
  MISSING = 1,
  INVALID = 2,
  STALE = 3
};

enum AlertPriority {
  PRIORITY_NORMAL = 0,
  PRIORITY_AMBER = 1,
  PRIORITY_RED = 2
};

enum MetricType {
  METRIC_HR = 0,
  METRIC_SPO2,
  METRIC_SKIN_TEMP,
  METRIC_SBP,
  METRIC_DBP,
  METRIC_SI,
  METRIC_MAP,
  METRIC_MSI
};

enum RuleOperator {
  OP_GTE = 0,
  OP_LT = 1
};

struct RuleThreshold {
  const char* ruleId;
  MetricType metric;
  RuleOperator op;
  float threshold;
  AlertPriority priority;
  const char* reviewPrompt;
};

struct VitalReading {
  float value;              // Only meaningful when status == VALID or STALE
  bool hasValue;            // Never convert MISSING/INVALID to 0
  const char* unit;
  uint64_t timestampMs;
  const char* source;
  ValidityStatus status;
  char faultReason[64];
};

struct DerivedMetrics {
  float si;
  bool siAvailable;
  float map;
  bool mapAvailable;
  float msi;
  bool msiAvailable;
  char unavailableReason[80];
};

struct PatientVitalsSnapshot {
  VitalReading hr;
  VitalReading spo2;
  VitalReading skinTemp;
  VitalReading sbp;
  VitalReading dbp;
};

struct RuleEvaluation {
  AlertPriority priority;
  char triggeringRuleId[24];
  char reviewMessage[128];
  bool hasDataFault;
};

struct QueuedSmsAlert {
  char id[24];
  char patientId[16];
  char bedId[16];
  uint64_t eventTimestampMs;
  AlertPriority priority;
  char triggeringRuleId[24];
  char smsPayload[160];
  uint16_t attemptCount;
  bool submittedToModem;
};

inline const char* validityToStr(ValidityStatus s) {
  switch (s) {
    case VALID:   return "VALID";
    case MISSING: return "MISSING";
    case INVALID: return "INVALID";
    case STALE:   return "STALE";
    default:      return "INVALID";
  }
}

inline const char* priorityToStr(AlertPriority p) {
  switch (p) {
    case PRIORITY_RED:    return "RED";
    case PRIORITY_AMBER:  return "AMBER";
    default:              return "NORMAL";
  }
}
