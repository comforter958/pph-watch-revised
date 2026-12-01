import type {
  AlertRecord,
  DerivedMetrics,
  PatientRecord,
  RuleEvaluationResult,
} from './types';

export function formatSmsAlertPayload(
  patientId: string,
  bedId: string,
  evaluation: RuleEvaluationResult,
  vitals: PatientRecord['vitals'],
  derived: DerivedMetrics
): string {
  const fmt = (val: number | null, status: string, fallback = '--') =>
    status === 'VALID' && val !== null ? String(val) : `${fallback}(${status})`;

  const hrStr = fmt(vitals.hr.value, vitals.hr.validity_status);
  const spo2Str = fmt(vitals.spo2.value, vitals.spo2.validity_status);
  const tempStr = fmt(vitals.skinTemp.value, vitals.skinTemp.validity_status);
  const bpStr =
    vitals.sbp.validity_status === 'VALID' &&
    vitals.dbp.validity_status === 'VALID' &&
    vitals.sbp.value !== null &&
    vitals.dbp.value !== null
      ? `${vitals.sbp.value}/${vitals.dbp.value}`
      : `--(${vitals.sbp.validity_status})`;
  const siStr = derived.si.available && derived.si.value !== null ? derived.si.value.toFixed(2) : '--';

  return `MACARE ${patientId} ${bedId} ${evaluation.priority} [${evaluation.triggeringRuleId ?? 'REVIEW'}] HR:${hrStr} SpO2:${spo2Str}% SkinT:${tempStr}C BP:${bpStr} SI:${siStr}`;
}

export function createAlertRecord(
  id: string,
  patient: Pick<PatientRecord, 'patientId' | 'bedId' | 'vitals' | 'derived' | 'evaluation'>,
  gsmOnline: boolean,
  now: number
): AlertRecord | null {
  if (patient.evaluation.priority === 'NORMAL' || !patient.evaluation.triggeringRuleId) {
    return null;
  }

  const smsPayload = formatSmsAlertPayload(
    patient.patientId,
    patient.bedId,
    patient.evaluation,
    patient.vitals,
    patient.derived
  );

  return {
    id,
    patientId: patient.patientId,
    bedId: patient.bedId,
    eventTimestamp: now,
    priority: patient.evaluation.priority,
    triggeringRuleId: patient.evaluation.triggeringRuleId,
    triggeredRuleIds: patient.evaluation.triggeredRules.map((r) => r.rule_id),
    clinicalReviewNote: patient.evaluation.clinicalReviewNote,
    smsPayload,
    snapshotSummary: {
      hr: patient.vitals.hr.validity_status === 'VALID' ? patient.vitals.hr.value : null,
      spo2: patient.vitals.spo2.validity_status === 'VALID' ? patient.vitals.spo2.value : null,
      skinTemp:
        patient.vitals.skinTemp.validity_status === 'VALID' ? patient.vitals.skinTemp.value : null,
      sbp: patient.vitals.sbp.validity_status === 'VALID' ? patient.vitals.sbp.value : null,
      dbp: patient.vitals.dbp.validity_status === 'VALID' ? patient.vitals.dbp.value : null,
      si: patient.derived.si.available ? patient.derived.si.value : null,
      map: patient.derived.map.available ? patient.derived.map.value : null,
      msi: patient.derived.msi.available ? patient.derived.msi.value : null,
    },
    attemptCount: 1,
    modemStatus: gsmOnline ? 'SUBMITTED_TO_MODEM' : 'PENDING',
    modemSubmittedAt: gsmOnline ? now : null,
    handsetStatus: 'PENDING',
    handsetDeliveredAt: null,
    ackStatus: 'UNACKNOWLEDGED',
    acknowledgedAt: null,
    acknowledgedBy: null,
    ackNote: null,
    lastError: gsmOnline ? null : 'GSM network offline — queued in non-volatile store',
  };
}

/**
 * Store-and-forward FIFO flush on GSM link recovery.
 * Preserves event order (oldest eventTimestamp first) and only marks
 * SUBMITTED_TO_MODEM when gsmOnline is true.
 * Never alters handset delivery or staff acknowledgement fields.
 */
export function flushQueuedAlertsFifo(
  alerts: AlertRecord[],
  gsmOnline: boolean,
  now: number
): { updatedAlerts: AlertRecord[]; flushedIds: string[] } {
  if (!gsmOnline) {
    return { updatedAlerts: alerts, flushedIds: [] };
  }

  // Identify pending alerts sorted strictly oldest-first
  const pendingIds = alerts
    .filter((a) => a.modemStatus === 'PENDING' || a.modemStatus === 'FAILED_RETRY')
    .sort((a, b) => a.eventTimestamp - b.eventTimestamp)
    .map((a) => a.id);

  const flushedSet = new Set(pendingIds);

  const updatedAlerts = alerts.map((alert) => {
    if (!flushedSet.has(alert.id)) return alert;
    return {
      ...alert,
      attemptCount: alert.attemptCount + 1,
      modemStatus: 'SUBMITTED_TO_MODEM' as const,
      modemSubmittedAt: now,
      lastError: null,
    };
  });

  return { updatedAlerts, flushedIds: pendingIds };
}
