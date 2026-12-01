#include "rule_engine.h"
#include "../include/config.h"
#include <stdio.h>
#include <string.h>

DerivedMetrics computeDerived(const PatientVitalsSnapshot& v, uint64_t nowMs) {
  DerivedMetrics d;
  d.si = 0.0f;
  d.siAvailable = false;
  d.map = 0.0f;
  d.mapAvailable = false;
  d.msi = 0.0f;
  d.msiAvailable = false;
  d.unavailableReason[0] = '\0';

  if (v.sbp.status == VALID && v.dbp.status == VALID && v.sbp.hasValue && v.dbp.hasValue) {
    float rawMap = (v.sbp.value + 2.0f * v.dbp.value) / 3.0f;
    if (rawMap > 0.0f) {
      d.map = rawMap;
      d.mapAvailable = true;
    }
  }

  if (v.hr.status != VALID || !v.hr.hasValue) {
    snprintf(d.unavailableReason, sizeof(d.unavailableReason), "HR %s", validityToStr(v.hr.status));
    return d;
  }

  if (v.sbp.status != VALID || !v.sbp.hasValue || v.sbp.value <= 0.0f) {
    snprintf(d.unavailableReason, sizeof(d.unavailableReason), "BP %s; pairing blocked", validityToStr(v.sbp.status));
    return d;
  }

  uint64_t skewMs = (v.hr.timestampMs > v.sbp.timestampMs)
                      ? (v.hr.timestampMs - v.sbp.timestampMs)
                      : (v.sbp.timestampMs - v.hr.timestampMs);
  if (skewMs > BP_STALE_MS || (nowMs - v.sbp.timestampMs) > BP_STALE_MS) {
    snprintf(d.unavailableReason, sizeof(d.unavailableReason), "BP reading stale; pairing blocked");
    return d;
  }

  d.si = v.hr.value / v.sbp.value;
  d.siAvailable = true;

  if (d.mapAvailable && d.map > 0.0f) {
    d.msi = v.hr.value / d.map;
    d.msiAvailable = true;
  }

  return d;
}

static bool extractMetric(MetricType m, const PatientVitalsSnapshot& v, const DerivedMetrics& d, float& outVal) {
  switch (m) {
    case METRIC_HR:        if (v.hr.status == VALID && v.hr.hasValue) { outVal = v.hr.value; return true; } return false;
    case METRIC_SPO2:      if (v.spo2.status == VALID && v.spo2.hasValue) { outVal = v.spo2.value; return true; } return false;
    case METRIC_SKIN_TEMP: if (v.skinTemp.status == VALID && v.skinTemp.hasValue) { outVal = v.skinTemp.value; return true; } return false;
    case METRIC_SBP:       if (v.sbp.status == VALID && v.sbp.hasValue) { outVal = v.sbp.value; return true; } return false;
    case METRIC_DBP:       if (v.dbp.status == VALID && v.dbp.hasValue) { outVal = v.dbp.value; return true; } return false;
    case METRIC_SI:        if (d.siAvailable) { outVal = d.si; return true; } return false;
    case METRIC_MAP:       if (d.mapAvailable) { outVal = d.map; return true; } return false;
    case METRIC_MSI:       if (d.msiAvailable) { outVal = d.msi; return true; } return false;
    default:               return false;
  }
}

RuleEvaluation evaluateRules(const PatientVitalsSnapshot& v, const DerivedMetrics& d) {
  RuleEvaluation eval;
  eval.priority = PRIORITY_NORMAL;
  eval.triggeringRuleId[0] = '\0';
  snprintf(eval.reviewMessage, sizeof(eval.reviewMessage),
           "Valid vital signs within standard postpartum thresholds.");
  eval.hasDataFault = (v.hr.status != VALID || v.spo2.status != VALID ||
                       v.skinTemp.status != VALID || v.sbp.status != VALID || v.dbp.status != VALID);

  for (size_t i = 0; i < RULES_COUNT; ++i) {
    const RuleThreshold& rule = RULES_TABLE[i];
    float val = 0.0f;
    if (!extractMetric(rule.metric, v, d, val)) continue;

    bool hit = (rule.op == OP_GTE) ? (val >= rule.threshold) : (val < rule.threshold);
    if (!hit) continue;

    // Highest severity wins deterministically; ties preserve first matching rule in table
    if (rule.priority > eval.priority ||
        (rule.priority == eval.priority && eval.triggeringRuleId[0] == '\0')) {
      eval.priority = rule.priority;
      snprintf(eval.triggeringRuleId, sizeof(eval.triggeringRuleId), "%s", rule.ruleId);
      snprintf(eval.reviewMessage, sizeof(eval.reviewMessage), "%s", rule.reviewPrompt);
    }
  }

  return eval;
}
