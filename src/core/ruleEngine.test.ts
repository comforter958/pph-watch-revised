import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBloodPressurePair, validateVitalReading } from './dataQuality';
import { computeDerivedMetrics, evaluateClinicalRules, comparePatientPriority } from './ruleEngine';
import { DEFAULT_RULES_CONFIG, DATA_QUALITY_LIMITS } from './rulesConfig';
import { createAlertRecord, flushQueuedAlertsFifo } from './alertQueue';
import type { PatientRecord } from './types';

const NOW = 1_760_000_000_000;

function makeValidVitals(overrides?: {
  hr?: number;
  spo2?: number;
  skinTemp?: number;
  sbp?: number;
  dbp?: number;
  bpAgeMs?: number;
  hrDisconnected?: boolean;
}) {
  const hr = validateVitalReading({
    key: 'hr',
    rawValue: overrides?.hr ?? 82,
    timestamp: NOW,
    source: 'MAX30102_I2C',
    evaluatedAt: NOW,
    disconnected: overrides?.hrDisconnected,
  });
  const spo2 = validateVitalReading({
    key: 'spo2',
    rawValue: overrides?.spo2 ?? 98,
    timestamp: NOW,
    source: 'MAX30102_I2C',
    evaluatedAt: NOW,
  });
  const skinTemp = validateVitalReading({
    key: 'skinTemp',
    rawValue: overrides?.skinTemp ?? 36.6,
    timestamp: NOW,
    source: 'MLX90614_I2C',
    evaluatedAt: NOW,
  });
  const bpTs = NOW - (overrides?.bpAgeMs ?? 0);
  const rawSbp = validateVitalReading({
    key: 'sbp',
    rawValue: overrides?.sbp ?? 118,
    timestamp: bpTs,
    source: 'BP_UART',
    evaluatedAt: NOW,
  });
  const rawDbp = validateVitalReading({
    key: 'dbp',
    rawValue: overrides?.dbp ?? 74,
    timestamp: bpTs,
    source: 'BP_UART',
    evaluatedAt: NOW,
  });
  const { sbp, dbp } = validateBloodPressurePair(rawSbp, rawDbp);
  return { hr, spo2, skinTemp, sbp, dbp };
}

test('derived metrics compute SI, MAP, and MSI accurately', () => {
  const vitals = makeValidVitals({ hr: 120, sbp: 100, dbp: 70 });
  const derived = computeDerivedMetrics(vitals, NOW);
  assert.equal(derived.map.available, true);
  assert.equal(derived.map.value, 80); // (100 + 140) / 3 = 80
  assert.equal(derived.si.available, true);
  assert.equal(derived.si.value, 1.2); // 120 / 100 = 1.20
  assert.equal(derived.msi.available, true);
  assert.equal(derived.msi.value, 1.5); // 120 / 80 = 1.50
  assert.equal(derived.bpPairedWithHr, true);
});

test('missing or disconnected sensor never converts to zero and stays MISSING', () => {
  const vitals = makeValidVitals({ hrDisconnected: true, sbp: 110, dbp: 70 });
  assert.equal(vitals.hr.validity_status, 'MISSING');
  assert.equal(vitals.hr.value, null);
  const derived = computeDerivedMetrics(vitals, NOW);
  assert.equal(derived.si.available, false);
  assert.equal(derived.si.value, null);
  assert.equal(derived.msi.available, false);

  const evalRes = evaluateClinicalRules(vitals, derived, DEFAULT_RULES_CONFIG, NOW);
  assert.equal(evalRes.hasDataFault, true);
  assert.equal(evalRes.priority, 'NORMAL');
});

test('out-of-range reading and inverted BP (SBP <= DBP) become INVALID', () => {
  const badHr = validateVitalReading({
    key: 'hr',
    rawValue: 0,
    timestamp: NOW,
    source: 'MAX30102_I2C',
    evaluatedAt: NOW,
  });
  assert.equal(badHr.validity_status, 'INVALID');
  assert.equal(badHr.value, null);

  const vitals = makeValidVitals({ sbp: 80, dbp: 90 });
  assert.equal(vitals.sbp.validity_status, 'INVALID');
  assert.equal(vitals.dbp.validity_status, 'INVALID');
});

test('stale BP reading (>30m) is never silently paired with fresh HR', () => {
  const vitals = makeValidVitals({
    hr: 124,
    sbp: 85,
    dbp: 55,
    bpAgeMs: DATA_QUALITY_LIMITS.BP_STALE_MS + 60_000, // 31 min old
  });
  assert.equal(vitals.hr.validity_status, 'VALID');
  assert.equal(vitals.sbp.validity_status, 'STALE');
  const derived = computeDerivedMetrics(vitals, NOW);
  assert.equal(derived.bpPairedWithHr, false);
  assert.equal(derived.si.available, false);
  assert.equal(derived.map.available, false);
  assert.match(derived.pairingReason ?? '', /STALE/i);
});

test('boundary values trigger deterministic AMBER and RED thresholds', () => {
  // Exact SI = 0.90 -> AMBER (R_SI_AMBER)
  const amberVitals = makeValidVitals({ hr: 90, sbp: 100, dbp: 70 });
  const amberDerived = computeDerivedMetrics(amberVitals, NOW);
  assert.equal(amberDerived.si.value, 0.9);
  const amberEval = evaluateClinicalRules(amberVitals, amberDerived, DEFAULT_RULES_CONFIG, NOW);
  assert.equal(amberEval.priority, 'AMBER');
  assert.equal(amberEval.triggeringRuleId, 'R_SI_AMBER');

  // Exact SI = 1.10 -> RED (R_SI_RED) even when AMBER rules also trigger
  const redVitals = makeValidVitals({ hr: 110, sbp: 100, dbp: 70 });
  const redDerived = computeDerivedMetrics(redVitals, NOW);
  assert.equal(redDerived.si.value, 1.1);
  const redEval = evaluateClinicalRules(redVitals, redDerived, DEFAULT_RULES_CONFIG, NOW);
  assert.equal(redEval.priority, 'RED');
  assert.equal(redEval.triggeringRuleId, 'R_SI_RED');
  assert.ok(redEval.triggeredRules.some((r) => r.rule_id === 'R_HR_HIGH_AMBER'));
});

test('store-and-forward SMS queue retains FIFO order across GSM outage and keeps ack distinct', () => {
  const v1 = makeValidVitals({ hr: 128, sbp: 84, dbp: 54 });
  const d1 = computeDerivedMetrics(v1, NOW);
  const e1 = evaluateClinicalRules(v1, d1, DEFAULT_RULES_CONFIG, NOW);

  const a1 = createAlertRecord('ALT-1', { patientId: 'PT-101', bedId: 'BED-01', vitals: v1, derived: d1, evaluation: e1 }, false, NOW);
  const a2 = createAlertRecord('ALT-2', { patientId: 'PT-102', bedId: 'BED-02', vitals: v1, derived: d1, evaluation: e1 }, false, NOW + 5000);
  assert.ok(a1 && a2);
  assert.equal(a1.modemStatus, 'PENDING');
  assert.equal(a1.handsetStatus, 'PENDING');
  assert.equal(a1.ackStatus, 'UNACKNOWLEDGED');
  assert.ok(!a1.smsPayload.includes('Name'));

  // Flush while still offline -> nothing flushed
  const offlineFlush = flushQueuedAlertsFifo([a2, a1], false, NOW + 10_000);
  assert.equal(offlineFlush.flushedIds.length, 0);

  // Flush when GSM recovers -> oldest first (ALT-1 then ALT-2)
  const onlineFlush = flushQueuedAlertsFifo([a2, a1], true, NOW + 20_000);
  assert.deepEqual(onlineFlush.flushedIds, ['ALT-1', 'ALT-2']);
  const flushedA1 = onlineFlush.updatedAlerts.find((a) => a.id === 'ALT-1')!;
  assert.equal(flushedA1.modemStatus, 'SUBMITTED_TO_MODEM');
  assert.equal(flushedA1.attemptCount, 2);
  // Handset delivery and staff acknowledgement remain distinct
  assert.equal(flushedA1.handsetStatus, 'PENDING');
  assert.equal(flushedA1.ackStatus, 'UNACKNOWLEDGED');
});

test('patient priority sorting orders RED before AMBER before NORMAL', () => {
  const makePatient = (id: string, priority: 'RED' | 'AMBER' | 'NORMAL', hasFault: boolean, ts: number): PatientRecord => {
    const v = makeValidVitals();
    const d = computeDerivedMetrics(v, ts);
    return {
      patientId: id,
      bedId: 'BED',
      deviceNodeId: 'ESP32',
      deliveryMode: 'Vaginal',
      deliveryTimestamp: ts - 3600_000,
      observationWindowHours: 72,
      batteryPct: 88,
      vitals: v,
      derived: d,
      evaluation: {
        priority,
        triggeringRuleId: priority === 'NORMAL' ? null : 'R_TEST',
        triggeredRules: [],
        clinicalReviewNote: '',
        hasDataFault: hasFault,
        faultSummary: [],
        evaluatedAt: ts,
      },
      history: [],
      lastUpdated: ts,
    };
  };

  const list = [
    makePatient('PT-N', 'NORMAL', false, NOW),
    makePatient('PT-A', 'AMBER', false, NOW),
    makePatient('PT-R', 'RED', false, NOW - 5000),
  ];
  list.sort(comparePatientPriority);
  assert.deepEqual(list.map((p) => p.patientId), ['PT-R', 'PT-A', 'PT-N']);
});
