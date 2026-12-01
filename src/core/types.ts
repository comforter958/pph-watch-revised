export type ValidityStatus = 'VALID' | 'MISSING' | 'INVALID' | 'STALE';

export type ReviewPriority = 'RED' | 'AMBER' | 'NORMAL';

export type SensorSource =
  | 'MAX30102_I2C'
  | 'MLX90614_I2C'
  | 'BP_UART'
  | 'SIM_JSON'
  | 'MANUAL_ENTRY';

export type VitalMetricKey = 'hr' | 'spo2' | 'skinTemp' | 'sbp' | 'dbp' | 'si' | 'map' | 'msi';

export interface VitalReading {
  value: number | null;
  unit: string;
  timestamp: number; // Unix ms
  source: SensorSource;
  validity_status: ValidityStatus;
  faultReason?: string;
}

export interface RawTelemetryInput {
  patientId: string;
  bedId: string;
  evaluatedAt?: number;
  hr?: Partial<VitalReading> & { disconnected?: boolean };
  spo2?: Partial<VitalReading> & { disconnected?: boolean };
  skinTemp?: Partial<VitalReading> & { disconnected?: boolean };
  sbp?: Partial<VitalReading> & { disconnected?: boolean };
  dbp?: Partial<VitalReading> & { disconnected?: boolean };
  batteryPct?: number;
  deviceNodeId?: string;
}

export interface DerivedMetricValue {
  value: number | null;
  unit: string;
  available: boolean;
  reason?: string;
}

export interface DerivedMetrics {
  si: DerivedMetricValue; // Shock Index = HR / SBP
  map: DerivedMetricValue; // Mean Arterial Pressure = (SBP + 2 * DBP) / 3
  msi: DerivedMetricValue; // Modified Shock Index = HR / MAP
  bpPairedWithHr: boolean;
  pairingReason?: string;
}

export type RuleOperator = 'gte' | 'gt' | 'lte' | 'lt';

export interface RuleConfig {
  rule_id: string;
  label: string;
  metric: VitalMetricKey;
  operator: RuleOperator;
  threshold: number;
  priority: Exclude<ReviewPriority, 'NORMAL'>;
  enabled: boolean;
  clinicalReviewPrompt: string; // Cautious non-diagnostic wording
}

export interface TriggeredRule {
  rule_id: string;
  label: string;
  metric: VitalMetricKey;
  observedValue: number;
  threshold: number;
  operator: RuleOperator;
  priority: Exclude<ReviewPriority, 'NORMAL'>;
  clinicalReviewPrompt: string;
}

export interface RuleEvaluationResult {
  priority: ReviewPriority;
  triggeringRuleId: string | null;
  triggeredRules: TriggeredRule[];
  clinicalReviewNote: string;
  hasDataFault: boolean;
  faultSummary: string[];
  evaluatedAt: number;
}

export type ModemSubmissionStatus = 'PENDING' | 'SUBMITTED_TO_MODEM' | 'FAILED_RETRY';
export type HandsetDeliveryStatus = 'PENDING' | 'DELIVERED_TO_HANDSET';
export type StaffAckStatus = 'UNACKNOWLEDGED' | 'ACKNOWLEDGED';

export interface AlertRecord {
  id: string;
  patientId: string;
  bedId: string;
  eventTimestamp: number;
  priority: Exclude<ReviewPriority, 'NORMAL'>;
  triggeringRuleId: string;
  triggeredRuleIds: string[];
  clinicalReviewNote: string;
  smsPayload: string;
  snapshotSummary: {
    hr: number | null;
    spo2: number | null;
    skinTemp: number | null;
    sbp: number | null;
    dbp: number | null;
    si: number | null;
    map: number | null;
    msi: number | null;
  };
  attemptCount: number;
  modemStatus: ModemSubmissionStatus;
  modemSubmittedAt: number | null;
  handsetStatus: HandsetDeliveryStatus;
  handsetDeliveredAt: number | null;
  ackStatus: StaffAckStatus;
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
  ackNote: string | null;
  lastError: string | null;
}

export interface TelemetryHistoryPoint {
  timestamp: number;
  hr: number | null;
  spo2: number | null;
  skinTemp: number | null;
  sbp: number | null;
  dbp: number | null;
  si: number | null;
  map: number | null;
  priority: ReviewPriority;
  triggeringRuleId: string | null;
}

export interface PatientRecord {
  patientId: string; // Coded only (e.g. PT-101) — never patient names
  bedId: string;
  deviceNodeId: string;
  deliveryMode: 'Vaginal' | 'Cesarean';
  deliveryTimestamp: number;
  observationWindowHours: number; // 72h default
  batteryPct: number;
  vitals: {
    hr: VitalReading;
    spo2: VitalReading;
    skinTemp: VitalReading; // Explicitly skin temperature, never core
    sbp: VitalReading;
    dbp: VitalReading;
  };
  derived: DerivedMetrics;
  evaluation: RuleEvaluationResult;
  history: TelemetryHistoryPoint[];
  lastUpdated: number;
}

export interface WardStateSnapshot {
  patients: PatientRecord[];
  alerts: AlertRecord[];
  rules: RuleConfig[];
  gsmOnline: boolean;
  serverTime: number;
}
