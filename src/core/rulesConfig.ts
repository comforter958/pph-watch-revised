import type { RuleConfig } from './types';

/**
 * Staleness and sensor-disconnect timing thresholds (milliseconds).
 * - Continuous sensors (MAX30102 HR/SpO2, MLX90614 Skin Temp): stale after 120s.
 * - Intermittent oscillometric BP cuff: stale after 30 minutes (1800s).
 * - Hardware disconnect detection deadline: < 2000ms.
 */
export const DATA_QUALITY_LIMITS = {
  CONTINUOUS_STALE_MS: 120_000,
  BP_STALE_MS: 1_800_000,
  MAX_BP_HR_PAIRING_SKEW_MS: 1_800_000,
  SENSOR_DISCONNECT_TIMEOUT_MS: 1_800,
} as const;

export const PHYSIOLOGICAL_BOUNDS = {
  hr: { min: 25, max: 240, unit: 'bpm' },
  spo2: { min: 40, max: 100, unit: '%' },
  skinTemp: { min: 28.0, max: 43.0, unit: '°C' },
  sbp: { min: 40, max: 260, unit: 'mmHg' },
  dbp: { min: 20, max: 160, unit: 'mmHg' },
} as const;

/**
 * Clinician-reviewable deterministic threshold table.
 * All messages use cautious, non-diagnostic clinical review phrasing.
 * Priority conflict resolution: RED > AMBER > NORMAL.
 */
export const DEFAULT_RULES_CONFIG: RuleConfig[] = [
  {
    rule_id: 'R_SI_RED',
    label: 'Critical Shock Index Elevation',
    metric: 'si',
    operator: 'gte',
    threshold: 1.1,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Shock Index >= 1.10 detected; urgent bedside review for possible postpartum hemodynamic instability recommended.',
  },
  {
    rule_id: 'R_SBP_LOW_RED',
    label: 'Marked Hypotension (Low SBP)',
    metric: 'sbp',
    operator: 'lt',
    threshold: 90,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Systolic BP < 90 mmHg detected; urgent clinical review for hypotension/volume status recommended.',
  },
  {
    rule_id: 'R_MAP_LOW_RED',
    label: 'Low Mean Arterial Pressure',
    metric: 'map',
    operator: 'lt',
    threshold: 65,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Mean Arterial Pressure < 65 mmHg detected; urgent bedside perfusion review recommended.',
  },
  {
    rule_id: 'R_SPO2_LOW_RED',
    label: 'Severe Hypoxemia',
    metric: 'spo2',
    operator: 'lt',
    threshold: 90,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'SpO2 < 90% detected; urgent airway, oxygenation, and probe placement review recommended.',
  },
  {
    rule_id: 'R_HR_HIGH_RED',
    label: 'Severe Tachycardia',
    metric: 'hr',
    operator: 'gte',
    threshold: 120,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Pulse rate >= 120 bpm detected; urgent clinical review for tachycardia causes recommended.',
  },
  {
    rule_id: 'R_SBP_HIGH_RED',
    label: 'Severe Postpartum Hypertension',
    metric: 'sbp',
    operator: 'gte',
    threshold: 160,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Systolic BP >= 160 mmHg detected; urgent clinical review for severe hypertension/preeclampsia protocol recommended.',
  },
  {
    rule_id: 'R_DBP_HIGH_RED',
    label: 'Severe Diastolic Hypertension',
    metric: 'dbp',
    operator: 'gte',
    threshold: 110,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Diastolic BP >= 110 mmHg detected; urgent clinical review for severe hypertension protocol recommended.',
  },
  {
    rule_id: 'R_SKINTEMP_HIGH_RED',
    label: 'Marked Skin Temperature Elevation',
    metric: 'skinTemp',
    operator: 'gte',
    threshold: 38.0,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Non-contact skin temperature >= 38.0 °C detected; confirm with core thermometer and review for postpartum infection.',
  },
  {
    rule_id: 'R_MSI_HIGH_RED',
    label: 'Elevated Modified Shock Index',
    metric: 'msi',
    operator: 'gte',
    threshold: 1.4,
    priority: 'RED',
    enabled: true,
    clinicalReviewPrompt:
      'Modified Shock Index >= 1.40 detected; urgent bedside hemodynamic review recommended.',
  },
  // AMBER Review Thresholds
  {
    rule_id: 'R_SI_AMBER',
    label: 'Early Shock Index Elevation',
    metric: 'si',
    operator: 'gte',
    threshold: 0.9,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'Shock Index >= 0.90 observed; closer repeat vital-sign observation and bedside check advised.',
  },
  {
    rule_id: 'R_HR_HIGH_AMBER',
    label: 'Moderate Tachycardia',
    metric: 'hr',
    operator: 'gte',
    threshold: 100,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'Pulse rate >= 100 bpm observed; assess pain, hydration, and uterine tone at bedside.',
  },
  {
    rule_id: 'R_SPO2_LOW_AMBER',
    label: 'Borderline Oxygen Saturation',
    metric: 'spo2',
    operator: 'lt',
    threshold: 95,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'SpO2 < 95% observed; verify finger probe contact and perform respiratory check.',
  },
  {
    rule_id: 'R_SBP_HIGH_AMBER',
    label: 'Mild-Moderate Systolic Elevation',
    metric: 'sbp',
    operator: 'gte',
    threshold: 140,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'Systolic BP >= 140 mmHg observed; repeat oscillometric cuff check within 15 minutes.',
  },
  {
    rule_id: 'R_DBP_HIGH_AMBER',
    label: 'Mild-Moderate Diastolic Elevation',
    metric: 'dbp',
    operator: 'gte',
    threshold: 90,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'Diastolic BP >= 90 mmHg observed; repeat blood pressure check and assess symptoms.',
  },
  {
    rule_id: 'R_SKINTEMP_HIGH_AMBER',
    label: 'Elevated Skin Temperature',
    metric: 'skinTemp',
    operator: 'gte',
    threshold: 37.5,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'Non-contact skin temperature >= 37.5 °C observed; verify with core thermometer.',
  },
  {
    rule_id: 'R_SKINTEMP_LOW_AMBER',
    label: 'Low Skin Temperature',
    metric: 'skinTemp',
    operator: 'lt',
    threshold: 35.0,
    priority: 'AMBER',
    enabled: true,
    clinicalReviewPrompt:
      'Non-contact skin temperature < 35.0 °C observed; check ambient exposure, sensor distance, and peripheral perfusion.',
  },
];
