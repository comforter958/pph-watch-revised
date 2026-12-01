import { canPairBpWithHr } from './dataQuality';
import type {
  DerivedMetrics,
  PatientRecord,
  ReviewPriority,
  RuleConfig,
  RuleEvaluationResult,
  RuleOperator,
  TriggeredRule,
  VitalMetricKey,
  VitalReading,
} from './types';

const PRIORITY_RANK: Record<ReviewPriority, number> = {
  RED: 3,
  AMBER: 2,
  NORMAL: 1,
};

export function computeDerivedMetrics(
  vitals: {
    hr: VitalReading;
    sbp: VitalReading;
    dbp: VitalReading;
  },
  evaluatedAt: number
): DerivedMetrics {
  const { hr, sbp, dbp } = vitals;

  // MAP = (SBP + 2 * DBP) / 3
  let mapValue: number | null = null;
  let mapAvailable = false;
  let mapReason: string | undefined;

  if (sbp.validity_status !== 'VALID' || sbp.value === null) {
    mapReason = `SBP ${sbp.validity_status.toLowerCase()}`;
  } else if (dbp.validity_status !== 'VALID' || dbp.value === null) {
    mapReason = `DBP ${dbp.validity_status.toLowerCase()}`;
  } else {
    const rawMap = (sbp.value + 2 * dbp.value) / 3;
    if (rawMap <= 0) {
      mapReason = 'MAP <= 0; invalid cuff reading';
    } else {
      mapValue = Number(rawMap.toFixed(1));
      mapAvailable = true;
    }
  }

  // Pairing check for SI and MSI
  const pairing = canPairBpWithHr(hr, sbp, evaluatedAt);

  let siValue: number | null = null;
  let siAvailable = false;
  let siReason: string | undefined = pairing.reason;

  if (pairing.ok && hr.value !== null && sbp.value !== null && sbp.value > 0) {
    siValue = Number((hr.value / sbp.value).toFixed(2));
    siAvailable = true;
    siReason = undefined;
  }

  let msiValue: number | null = null;
  let msiAvailable = false;
  let msiReason: string | undefined = pairing.reason ?? mapReason;

  if (pairing.ok && mapAvailable && hr.value !== null && mapValue !== null && mapValue > 0) {
    msiValue = Number((hr.value / mapValue).toFixed(2));
    msiAvailable = true;
    msiReason = undefined;
  }

  return {
    si: {
      value: siValue,
      unit: 'bpm/mmHg',
      available: siAvailable,
      reason: siReason,
    },
    map: {
      value: mapValue,
      unit: 'mmHg',
      available: mapAvailable,
      reason: mapReason,
    },
    msi: {
      value: msiValue,
      unit: 'ratio',
      available: msiAvailable,
      reason: msiReason,
    },
    bpPairedWithHr: pairing.ok,
    pairingReason: pairing.reason,
  };
}

function compareRule(value: number, operator: RuleOperator, threshold: number): boolean {
  switch (operator) {
    case 'gte':
      return value >= threshold;
    case 'gt':
      return value > threshold;
    case 'lte':
      return value <= threshold;
    case 'lt':
      return value < threshold;
  }
}

function getMetricValueForRule(
  metric: VitalMetricKey,
  vitals: PatientRecord['vitals'],
  derived: DerivedMetrics
): number | null {
  switch (metric) {
    case 'hr':
      return vitals.hr.validity_status === 'VALID' ? vitals.hr.value : null;
    case 'spo2':
      return vitals.spo2.validity_status === 'VALID' ? vitals.spo2.value : null;
    case 'skinTemp':
      return vitals.skinTemp.validity_status === 'VALID' ? vitals.skinTemp.value : null;
    case 'sbp':
      return vitals.sbp.validity_status === 'VALID' ? vitals.sbp.value : null;
    case 'dbp':
      return vitals.dbp.validity_status === 'VALID' ? vitals.dbp.value : null;
    case 'si':
      return derived.si.available ? derived.si.value : null;
    case 'map':
      return derived.map.available ? derived.map.value : null;
    case 'msi':
      return derived.msi.available ? derived.msi.value : null;
  }
}

/**
 * Deterministic rule evaluation:
 * - Only evaluates VALID readings and safely computed derived metrics.
 * - When multiple rules trigger, highest severity wins (RED > AMBER > NORMAL),
 *   preserving deterministic config order for the primary triggeringRuleId.
 * - Explicitly reports sensor/data faults without misclassifying them as normal zeroes.
 */
export function evaluateClinicalRules(
  vitals: PatientRecord['vitals'],
  derived: DerivedMetrics,
  rules: RuleConfig[],
  evaluatedAt: number
): RuleEvaluationResult {
  const triggeredRules: TriggeredRule[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const val = getMetricValueForRule(rule.metric, vitals, derived);
    if (val === null) continue;

    if (compareRule(val, rule.operator, rule.threshold)) {
      triggeredRules.push({
        rule_id: rule.rule_id,
        label: rule.label,
        metric: rule.metric,
        observedValue: val,
        threshold: rule.threshold,
        operator: rule.operator,
        priority: rule.priority,
        clinicalReviewPrompt: rule.clinicalReviewPrompt,
      });
    }
  }

  // Sort deterministically: RED before AMBER, maintaining rule-table order within same severity
  triggeredRules.sort((a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority]);

  const faultSummary: string[] = [];
  const entries: Array<[string, VitalReading]> = [
    ['HR', vitals.hr],
    ['SpO2', vitals.spo2],
    ['Skin Temp', vitals.skinTemp],
    ['SBP', vitals.sbp],
    ['DBP', vitals.dbp],
  ];
  for (const [label, reading] of entries) {
    if (reading.validity_status !== 'VALID') {
      faultSummary.push(
        `${label}: ${reading.validity_status}${reading.faultReason ? ` (${reading.faultReason})` : ''}`
      );
    }
  }

  const hasDataFault = faultSummary.length > 0;
  const highestPriority: ReviewPriority =
    triggeredRules.length > 0 ? triggeredRules[0].priority : 'NORMAL';
  const primaryRule = triggeredRules.length > 0 ? triggeredRules[0] : null;

  let clinicalReviewNote: string;
  if (primaryRule) {
    clinicalReviewNote = primaryRule.clinicalReviewPrompt;
  } else if (hasDataFault) {
    clinicalReviewNote =
      'Available valid readings are within normal thresholds, but sensor or freshness faults require bedside verification.';
  } else {
    clinicalReviewNote =
      'All monitored vital signs are valid and within standard postpartum observation thresholds.';
  }

  return {
    priority: highestPriority,
    triggeringRuleId: primaryRule ? primaryRule.rule_id : null,
    triggeredRules,
    clinicalReviewNote,
    hasDataFault,
    faultSummary,
    evaluatedAt,
  };
}

/**
 * Priority sorting comparator for the clinic ward roster:
 * 1. Priority: RED > AMBER > NORMAL
 * 2. Data fault presence (unverified sensor faults surface higher within same priority)
 * 3. Most recent update timestamp descending
 */
export function comparePatientPriority(a: PatientRecord, b: PatientRecord): number {
  const rankDiff = PRIORITY_RANK[b.evaluation.priority] - PRIORITY_RANK[a.evaluation.priority];
  if (rankDiff !== 0) return rankDiff;

  if (a.evaluation.hasDataFault !== b.evaluation.hasDataFault) {
    return a.evaluation.hasDataFault ? -1 : 1;
  }

  return b.lastUpdated - a.lastUpdated;
}
