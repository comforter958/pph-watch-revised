import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createAlertRecord,
  flushQueuedAlertsFifo,
} from '../src/core/alertQueue';
import {
  validateBloodPressurePair,
  validateVitalReading,
} from '../src/core/dataQuality';
import {
  comparePatientPriority,
  computeDerivedMetrics,
  evaluateClinicalRules,
} from '../src/core/ruleEngine';
import { DEFAULT_RULES_CONFIG } from '../src/core/rulesConfig';
import type {
  AlertRecord,
  PatientRecord,
  RawTelemetryInput,
  RuleConfig,
  SensorSource,
  TelemetryHistoryPoint,
  VitalReading,
  WardStateSnapshot,
} from '../src/core/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'macare.db');

export class MaCareDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string = DB_PATH) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.seedIfEmpty();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS patients (
        patient_id TEXT PRIMARY KEY,
        bed_id TEXT NOT NULL,
        device_node_id TEXT NOT NULL,
        delivery_mode TEXT NOT NULL,
        delivery_timestamp INTEGER NOT NULL,
        observation_window_hours INTEGER NOT NULL,
        battery_pct INTEGER NOT NULL,
        vitals_json TEXT NOT NULL,
        last_updated INTEGER NOT NULL,
        simulated_live INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS telemetry_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        hr REAL,
        spo2 REAL,
        skin_temp REAL,
        sbp REAL,
        dbp REAL,
        si REAL,
        map_val REAL,
        priority TEXT NOT NULL,
        triggering_rule_id TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_history_patient_ts
        ON telemetry_history (patient_id, timestamp DESC);

      CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        bed_id TEXT NOT NULL,
        event_timestamp INTEGER NOT NULL,
        priority TEXT NOT NULL,
        triggering_rule_id TEXT NOT NULL,
        triggered_rule_ids_json TEXT NOT NULL,
        clinical_review_note TEXT NOT NULL,
        sms_payload TEXT NOT NULL,
        snapshot_summary_json TEXT NOT NULL,
        attempt_count INTEGER NOT NULL,
        modem_status TEXT NOT NULL,
        modem_submitted_at INTEGER,
        handset_status TEXT NOT NULL,
        handset_delivered_at INTEGER,
        ack_status TEXT NOT NULL,
        acknowledged_at INTEGER,
        acknowledged_by TEXT,
        ack_note TEXT,
        last_error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_alerts_ts ON alerts (event_timestamp DESC);

      CREATE TABLE IF NOT EXISTS rules (
        rule_id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        metric TEXT NOT NULL,
        operator TEXT NOT NULL,
        threshold REAL NOT NULL,
        priority TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        clinical_review_prompt TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS system_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  public seedIfEmpty(): void {
    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM patients')
      .get() as { cnt: number };
    if (countRow.cnt === 0) {
      this.resetDemoData();
    }
  }

  public resetDemoData(now: number = Date.now()): void {
    this.db.exec(`
      DELETE FROM patients;
      DELETE FROM telemetry_history;
      DELETE FROM alerts;
      DELETE FROM rules;
      DELETE FROM system_state;
    `);

    const insertRule = this.db.prepare(`
      INSERT INTO rules (rule_id, label, metric, operator, threshold, priority, enabled, clinical_review_prompt, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    DEFAULT_RULES_CONFIG.forEach((r, idx) => {
      insertRule.run(
        r.rule_id,
        r.label,
        r.metric,
        r.operator,
        r.threshold,
        r.priority,
        r.enabled ? 1 : 0,
        r.clinicalReviewPrompt,
        idx
      );
    });

    this.db
      .prepare('INSERT INTO system_state (key, value) VALUES (?, ?)')
      .run('gsm_online', '1');

    const rules = this.getRules();

    interface SeedSpec {
      patientId: string;
      bedId: string;
      deviceNodeId: string;
      deliveryMode: 'Vaginal' | 'Cesarean';
      hoursPostpartum: number;
      batteryPct: number;
      simulatedLive: boolean;
      vitals: {
        hr: number | null;
        hrDisconnected?: boolean;
        spo2: number | null;
        spo2Disconnected?: boolean;
        skinTemp: number | null;
        sbp: number | null;
        dbp: number | null;
        bpAgeMs?: number;
      };
      trajectory: Array<{
        minsAgo: number;
        hr: number | null;
        spo2: number | null;
        skinTemp: number | null;
        sbp: number | null;
        dbp: number | null;
      }>;
    }

    const specs: SeedSpec[] = [
      {
        patientId: 'PT-101',
        bedId: 'BED-01',
        deviceNodeId: 'ESP32-NODE-01',
        deliveryMode: 'Vaginal',
        hoursPostpartum: 4,
        batteryPct: 86,
        simulatedLive: true,
        vitals: { hr: 126, spo2: 94, skinTemp: 36.4, sbp: 84, dbp: 54 },
        trajectory: [
          { minsAgo: 180, hr: 88, spo2: 98, skinTemp: 36.6, sbp: 112, dbp: 72 },
          { minsAgo: 120, hr: 98, spo2: 97, skinTemp: 36.6, sbp: 104, dbp: 68 },
          { minsAgo: 60, hr: 112, spo2: 96, skinTemp: 36.5, sbp: 94, dbp: 60 },
          { minsAgo: 20, hr: 122, spo2: 95, skinTemp: 36.4, sbp: 88, dbp: 56 },
          { minsAgo: 0, hr: 126, spo2: 94, skinTemp: 36.4, sbp: 84, dbp: 54 },
        ],
      },
      {
        patientId: 'PT-102',
        bedId: 'BED-02',
        deviceNodeId: 'ESP32-NODE-02',
        deliveryMode: 'Cesarean',
        hoursPostpartum: 11,
        batteryPct: 92,
        simulatedLive: true,
        vitals: { hr: 96, spo2: 97, skinTemp: 37.7, sbp: 146, dbp: 94 },
        trajectory: [
          { minsAgo: 240, hr: 82, spo2: 98, skinTemp: 36.8, sbp: 126, dbp: 80 },
          { minsAgo: 150, hr: 88, spo2: 98, skinTemp: 37.1, sbp: 134, dbp: 84 },
          { minsAgo: 75, hr: 92, spo2: 97, skinTemp: 37.4, sbp: 140, dbp: 88 },
          { minsAgo: 25, hr: 94, spo2: 97, skinTemp: 37.6, sbp: 144, dbp: 92 },
          { minsAgo: 0, hr: 96, spo2: 97, skinTemp: 37.7, sbp: 146, dbp: 94 },
        ],
      },
      {
        patientId: 'PT-103',
        bedId: 'BED-03',
        deviceNodeId: 'ESP32-NODE-03',
        deliveryMode: 'Vaginal',
        hoursPostpartum: 27,
        batteryPct: 74,
        simulatedLive: true,
        vitals: {
          hr: 84,
          spo2: 98,
          skinTemp: 36.7,
          sbp: 118,
          dbp: 76,
          bpAgeMs: 42 * 60_000, // 42 min old -> STALE
        },
        trajectory: [
          { minsAgo: 240, hr: 80, spo2: 99, skinTemp: 36.6, sbp: 120, dbp: 76 },
          { minsAgo: 120, hr: 82, spo2: 98, skinTemp: 36.7, sbp: 116, dbp: 74 },
          { minsAgo: 42, hr: 83, spo2: 98, skinTemp: 36.7, sbp: 118, dbp: 76 },
          { minsAgo: 0, hr: 84, spo2: 98, skinTemp: 36.7, sbp: null, dbp: null },
        ],
      },
      {
        patientId: 'PT-104',
        bedId: 'BED-04',
        deviceNodeId: 'ESP32-NODE-04',
        deliveryMode: 'Vaginal',
        hoursPostpartum: 19,
        batteryPct: 95,
        simulatedLive: true,
        vitals: { hr: 76, spo2: 99, skinTemp: 36.5, sbp: 114, dbp: 72 },
        trajectory: [
          { minsAgo: 240, hr: 78, spo2: 99, skinTemp: 36.6, sbp: 116, dbp: 74 },
          { minsAgo: 160, hr: 74, spo2: 99, skinTemp: 36.5, sbp: 112, dbp: 70 },
          { minsAgo: 80, hr: 77, spo2: 99, skinTemp: 36.5, sbp: 114, dbp: 72 },
          { minsAgo: 0, hr: 76, spo2: 99, skinTemp: 36.5, sbp: 114, dbp: 72 },
        ],
      },
      {
        patientId: 'PT-105',
        bedId: 'BED-05',
        deviceNodeId: 'ESP32-NODE-05',
        deliveryMode: 'Cesarean',
        hoursPostpartum: 38,
        batteryPct: 68,
        simulatedLive: false,
        vitals: {
          hr: null,
          hrDisconnected: true,
          spo2: null,
          spo2Disconnected: true,
          skinTemp: 36.8,
          sbp: 120,
          dbp: 78,
        },
        trajectory: [
          { minsAgo: 180, hr: 84, spo2: 98, skinTemp: 36.7, sbp: 122, dbp: 78 },
          { minsAgo: 90, hr: 86, spo2: 98, skinTemp: 36.8, sbp: 120, dbp: 76 },
          { minsAgo: 30, hr: 85, spo2: 97, skinTemp: 36.8, sbp: 120, dbp: 78 },
          { minsAgo: 0, hr: null, spo2: null, skinTemp: 36.8, sbp: 120, dbp: 78 },
        ],
      },
      {
        patientId: 'PT-106',
        bedId: 'BED-06',
        deviceNodeId: 'ESP32-NODE-06',
        deliveryMode: 'Vaginal',
        hoursPostpartum: 61,
        batteryPct: 81,
        simulatedLive: true,
        vitals: { hr: 72, spo2: 99, skinTemp: 36.4, sbp: 110, dbp: 70 },
        trajectory: [
          { minsAgo: 360, hr: 96, spo2: 97, skinTemp: 37.5, sbp: 124, dbp: 80 },
          { minsAgo: 240, hr: 82, spo2: 98, skinTemp: 36.9, sbp: 118, dbp: 74 },
          { minsAgo: 120, hr: 74, spo2: 99, skinTemp: 36.5, sbp: 112, dbp: 72 },
          { minsAgo: 0, hr: 72, spo2: 99, skinTemp: 36.4, sbp: 110, dbp: 70 },
        ],
      },
    ];

    const insertPatient = this.db.prepare(`
      INSERT INTO patients (
        patient_id, bed_id, device_node_id, delivery_mode, delivery_timestamp,
        observation_window_hours, battery_pct, vitals_json, last_updated, simulated_live
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertHistory = this.db.prepare(`
      INSERT INTO telemetry_history (
        patient_id, timestamp, hr, spo2, skin_temp, sbp, dbp, si, map_val, priority, triggering_rule_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const spec of specs) {
      const bpTs = now - (spec.vitals.bpAgeMs ?? 12_000);
      const hr = validateVitalReading({
        key: 'hr',
        rawValue: spec.vitals.hr,
        timestamp: now - 5_000,
        source: 'MAX30102_I2C',
        evaluatedAt: now,
        disconnected: spec.vitals.hrDisconnected,
      });
      const spo2 = validateVitalReading({
        key: 'spo2',
        rawValue: spec.vitals.spo2,
        timestamp: now - 5_000,
        source: 'MAX30102_I2C',
        evaluatedAt: now,
        disconnected: spec.vitals.spo2Disconnected,
      });
      const skinTemp = validateVitalReading({
        key: 'skinTemp',
        rawValue: spec.vitals.skinTemp,
        timestamp: now - 8_000,
        source: 'MLX90614_I2C',
        evaluatedAt: now,
      });
      const rawSbp = validateVitalReading({
        key: 'sbp',
        rawValue: spec.vitals.sbp,
        timestamp: bpTs,
        source: 'BP_UART',
        evaluatedAt: now,
      });
      const rawDbp = validateVitalReading({
        key: 'dbp',
        rawValue: spec.vitals.dbp,
        timestamp: bpTs,
        source: 'BP_UART',
        evaluatedAt: now,
      });
      const { sbp, dbp } = validateBloodPressurePair(rawSbp, rawDbp);
      const vitalsObj = { hr, spo2, skinTemp, sbp, dbp };

      insertPatient.run(
        spec.patientId,
        spec.bedId,
        spec.deviceNodeId,
        spec.deliveryMode,
        now - spec.hoursPostpartum * 3_600_000,
        72,
        spec.batteryPct,
        JSON.stringify(vitalsObj),
        now,
        spec.simulatedLive ? 1 : 0
      );

      for (const pt of spec.trajectory) {
        const ptTs = now - pt.minsAgo * 60_000;
        const si = pt.hr !== null && pt.sbp !== null && pt.sbp > 0 ? Number((pt.hr / pt.sbp).toFixed(2)) : null;
        const mapVal =
          pt.sbp !== null && pt.dbp !== null ? Number(((pt.sbp + 2 * pt.dbp) / 3).toFixed(1)) : null;
        const ptVitals = {
          hr: validateVitalReading({ key: 'hr', rawValue: pt.hr, timestamp: ptTs, source: 'MAX30102_I2C', evaluatedAt: ptTs }),
          spo2: validateVitalReading({ key: 'spo2', rawValue: pt.spo2, timestamp: ptTs, source: 'MAX30102_I2C', evaluatedAt: ptTs }),
          skinTemp: validateVitalReading({ key: 'skinTemp', rawValue: pt.skinTemp, timestamp: ptTs, source: 'MLX90614_I2C', evaluatedAt: ptTs }),
          sbp: validateVitalReading({ key: 'sbp', rawValue: pt.sbp, timestamp: ptTs, source: 'BP_UART', evaluatedAt: ptTs }),
          dbp: validateVitalReading({ key: 'dbp', rawValue: pt.dbp, timestamp: ptTs, source: 'BP_UART', evaluatedAt: ptTs }),
        };
        const ptDerived = computeDerivedMetrics(ptVitals, ptTs);
        const ptEval = evaluateClinicalRules(ptVitals, ptDerived, rules, ptTs);

        insertHistory.run(
          spec.patientId,
          ptTs,
          pt.hr,
          pt.spo2,
          pt.skinTemp,
          pt.sbp,
          pt.dbp,
          si,
          mapVal,
          ptEval.priority,
          ptEval.triggeringRuleId
        );
      }
    }

    // Seed 3 realistic alerts across the store-and-forward lifecycle
    const seededAlerts: AlertRecord[] = [
      {
        id: 'ALT-1001',
        patientId: 'PT-101',
        bedId: 'BED-01',
        eventTimestamp: now - 4 * 60_000,
        priority: 'RED',
        triggeringRuleId: 'R_SI_RED',
        triggeredRuleIds: ['R_SI_RED', 'R_SBP_LOW_RED', 'R_MAP_LOW_RED', 'R_HR_HIGH_RED', 'R_MSI_HIGH_RED', 'R_SPO2_LOW_AMBER'],
        clinicalReviewNote:
          'Shock Index >= 1.10 detected; urgent bedside review for possible postpartum hemodynamic instability recommended.',
        smsPayload: 'MACARE PT-101 BED-01 RED [R_SI_RED] HR:126 SpO2:94% SkinT:36.4C BP:84/54 SI:1.50',
        snapshotSummary: { hr: 126, spo2: 94, skinTemp: 36.4, sbp: 84, dbp: 54, si: 1.5, map: 64, msi: 1.97 },
        attemptCount: 1,
        modemStatus: 'SUBMITTED_TO_MODEM',
        modemSubmittedAt: now - 3 * 60_000 - 52_000,
        handsetStatus: 'DELIVERED_TO_HANDSET',
        handsetDeliveredAt: now - 3 * 60_000 - 44_000,
        ackStatus: 'UNACKNOWLEDGED',
        acknowledgedAt: null,
        acknowledgedBy: null,
        ackNote: null,
        lastError: null,
      },
      {
        id: 'ALT-1002',
        patientId: 'PT-102',
        bedId: 'BED-02',
        eventTimestamp: now - 14 * 60_000,
        priority: 'AMBER',
        triggeringRuleId: 'R_SBP_HIGH_AMBER',
        triggeredRuleIds: ['R_SBP_HIGH_AMBER', 'R_DBP_HIGH_AMBER', 'R_SKINTEMP_HIGH_AMBER'],
        clinicalReviewNote:
          'Systolic BP >= 140 mmHg observed; repeat oscillometric cuff check within 15 minutes.',
        smsPayload: 'MACARE PT-102 BED-02 AMBER [R_SBP_HIGH_AMBER] HR:96 SpO2:97% SkinT:37.7C BP:146/94 SI:0.66',
        snapshotSummary: { hr: 96, spo2: 97, skinTemp: 37.7, sbp: 146, dbp: 94, si: 0.66, map: 111.3, msi: 0.86 },
        attemptCount: 1,
        modemStatus: 'PENDING',
        modemSubmittedAt: null,
        handsetStatus: 'PENDING',
        handsetDeliveredAt: null,
        ackStatus: 'UNACKNOWLEDGED',
        acknowledgedAt: null,
        acknowledgedBy: null,
        ackNote: null,
        lastError: 'Held in LittleFS queue during transient GSM cell handoff — ready to flush',
      },
      {
        id: 'ALT-1000',
        patientId: 'PT-106',
        bedId: 'BED-06',
        eventTimestamp: now - 360 * 60_000,
        priority: 'AMBER',
        triggeringRuleId: 'R_SKINTEMP_HIGH_AMBER',
        triggeredRuleIds: ['R_SKINTEMP_HIGH_AMBER'],
        clinicalReviewNote:
          'Non-contact skin temperature >= 37.5 °C observed; verify with core thermometer.',
        smsPayload: 'MACARE PT-106 BED-06 AMBER [R_SKINTEMP_HIGH_AMBER] HR:96 SpO2:97% SkinT:37.5C BP:124/80 SI:0.77',
        snapshotSummary: { hr: 96, spo2: 97, skinTemp: 37.5, sbp: 124, dbp: 80, si: 0.77, map: 94.7, msi: 1.01 },
        attemptCount: 1,
        modemStatus: 'SUBMITTED_TO_MODEM',
        modemSubmittedAt: now - 359 * 60_000 - 50_000,
        handsetStatus: 'DELIVERED_TO_HANDSET',
        handsetDeliveredAt: now - 359 * 60_000 - 41_000,
        ackStatus: 'ACKNOWLEDGED',
        acknowledgedAt: now - 354 * 60_000,
        acknowledgedBy: 'Midwife Shift A (RN-04)',
        ackNote: 'Core oral temp 37.2 C verified; hydration given and vitals normalized.',
        lastError: null,
      },
    ];

    for (const alert of seededAlerts) {
      this.insertAlert(alert);
    }
  }

  private insertAlert(alert: AlertRecord): void {
    this.db
      .prepare(
        `
        INSERT INTO alerts (
          id, patient_id, bed_id, event_timestamp, priority, triggering_rule_id,
          triggered_rule_ids_json, clinical_review_note, sms_payload, snapshot_summary_json,
          attempt_count, modem_status, modem_submitted_at, handset_status, handset_delivered_at,
          ack_status, acknowledged_at, acknowledged_by, ack_note, last_error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        alert.id,
        alert.patientId,
        alert.bedId,
        alert.eventTimestamp,
        alert.priority,
        alert.triggeringRuleId,
        JSON.stringify(alert.triggeredRuleIds),
        alert.clinicalReviewNote,
        alert.smsPayload,
        JSON.stringify(alert.snapshotSummary),
        alert.attemptCount,
        alert.modemStatus,
        alert.modemSubmittedAt,
        alert.handsetStatus,
        alert.handsetDeliveredAt,
        alert.ackStatus,
        alert.acknowledgedAt,
        alert.acknowledgedBy,
        alert.ackNote,
        alert.lastError
      );
  }

  public getRules(): RuleConfig[] {
    const rows = this.db
      .prepare('SELECT * FROM rules ORDER BY sort_order ASC')
      .all() as Array<{
      rule_id: string;
      label: string;
      metric: RuleConfig['metric'];
      operator: RuleConfig['operator'];
      threshold: number;
      priority: RuleConfig['priority'];
      enabled: number;
      clinical_review_prompt: string;
    }>;

    return rows.map((r) => ({
      rule_id: r.rule_id,
      label: r.label,
      metric: r.metric,
      operator: r.operator,
      threshold: r.threshold,
      priority: r.priority,
      enabled: r.enabled === 1,
      clinicalReviewPrompt: r.clinical_review_prompt,
    }));
  }

  public updateRules(rules: RuleConfig[]): RuleConfig[] {
    const updateStmt = this.db.prepare(`
      UPDATE rules
      SET threshold = ?, enabled = ?, clinical_review_prompt = ?
      WHERE rule_id = ?
    `);
    for (const rule of rules) {
      updateStmt.run(rule.threshold, rule.enabled ? 1 : 0, rule.clinicalReviewPrompt, rule.rule_id);
    }
    return this.getRules();
  }

  public getGsmOnline(): boolean {
    const row = this.db
      .prepare("SELECT value FROM system_state WHERE key = 'gsm_online'")
      .get() as { value: string } | undefined;
    return row ? row.value === '1' : true;
  }

  public setGsmOnline(online: boolean): boolean {
    this.db
      .prepare("INSERT OR REPLACE INTO system_state (key, value) VALUES ('gsm_online', ?)")
      .run(online ? '1' : '0');
    return online;
  }

  public getAlerts(): AlertRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM alerts ORDER BY event_timestamp DESC')
      .all() as Array<{
      id: string;
      patient_id: string;
      bed_id: string;
      event_timestamp: number;
      priority: AlertRecord['priority'];
      triggering_rule_id: string;
      triggered_rule_ids_json: string;
      clinical_review_note: string;
      sms_payload: string;
      snapshot_summary_json: string;
      attempt_count: number;
      modem_status: AlertRecord['modemStatus'];
      modem_submitted_at: number | null;
      handset_status: AlertRecord['handsetStatus'];
      handset_delivered_at: number | null;
      ack_status: AlertRecord['ackStatus'];
      acknowledged_at: number | null;
      acknowledged_by: string | null;
      ack_note: string | null;
      last_error: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      bedId: r.bed_id,
      eventTimestamp: r.event_timestamp,
      priority: r.priority,
      triggeringRuleId: r.triggering_rule_id,
      triggeredRuleIds: JSON.parse(r.triggered_rule_ids_json),
      clinicalReviewNote: r.clinical_review_note,
      smsPayload: r.sms_payload,
      snapshotSummary: JSON.parse(r.snapshot_summary_json),
      attemptCount: r.attempt_count,
      modemStatus: r.modem_status,
      modemSubmittedAt: r.modem_submitted_at,
      handsetStatus: r.handset_status,
      handsetDeliveredAt: r.handset_delivered_at,
      ackStatus: r.ack_status,
      acknowledgedAt: r.acknowledged_at,
      acknowledgedBy: r.acknowledged_by,
      ackNote: r.ack_note,
      lastError: r.last_error,
    }));
  }

  public acknowledgeAlert(
    alertId: string,
    acknowledgedBy: string,
    ackNote: string,
    now: number = Date.now()
  ): AlertRecord | null {
    const res = this.db
      .prepare(
        `
        UPDATE alerts
        SET ack_status = 'ACKNOWLEDGED',
            acknowledged_at = ?,
            acknowledged_by = ?,
            ack_note = ?
        WHERE id = ?
      `
      )
      .run(now, acknowledgedBy.trim() || 'Clinic Staff', ackNote.trim() || null, alertId);

    if (res.changes === 0) return null;
    return this.getAlerts().find((a) => a.id === alertId) ?? null;
  }

  public confirmHandsetDelivery(alertId: string, now: number = Date.now()): AlertRecord | null {
    const existing = this.getAlerts().find((a) => a.id === alertId);
    if (!existing || existing.modemStatus !== 'SUBMITTED_TO_MODEM') {
      return null;
    }
    this.db
      .prepare(
        `
        UPDATE alerts
        SET handset_status = 'DELIVERED_TO_HANDSET',
            handset_delivered_at = ?
        WHERE id = ?
      `
      )
      .run(now, alertId);
    return this.getAlerts().find((a) => a.id === alertId) ?? null;
  }

  public flushGsmQueue(now: number = Date.now()): { flushedIds: string[] } {
    const gsmOnline = this.getGsmOnline();
    const alerts = this.getAlerts();
    const { updatedAlerts, flushedIds } = flushQueuedAlertsFifo(alerts, gsmOnline, now);

    const updateStmt = this.db.prepare(`
      UPDATE alerts
      SET attempt_count = ?, modem_status = ?, modem_submitted_at = ?, last_error = ?
      WHERE id = ?
    `);

    for (const id of flushedIds) {
      const updated = updatedAlerts.find((a) => a.id === id);
      if (updated) {
        updateStmt.run(
          updated.attemptCount,
          updated.modemStatus,
          updated.modemSubmittedAt,
          updated.lastError,
          updated.id
        );
      }
    }

    return { flushedIds };
  }

  /**
   * Refreshes simulated live ward nodes so continuous sensors stay fresh
   * unless a user/test script explicitly injected a manual test vector for that bed.
   */
  public tickLiveSimulatedNodes(now: number = Date.now()): void {
    const rows = this.db
      .prepare('SELECT patient_id, vitals_json FROM patients WHERE simulated_live = 1')
      .all() as Array<{ patient_id: string; vitals_json: string }>;

    const updateStmt = this.db.prepare(
      'UPDATE patients SET vitals_json = ?, last_updated = ? WHERE patient_id = ?'
    );

    for (const row of rows) {
      const vitals = JSON.parse(row.vitals_json) as PatientRecord['vitals'];
      if (vitals.hr.validity_status === 'VALID') {
        vitals.hr.timestamp = now - 4_000;
      }
      if (vitals.spo2.validity_status === 'VALID') {
        vitals.spo2.timestamp = now - 4_000;
      }
      if (vitals.skinTemp.validity_status === 'VALID') {
        vitals.skinTemp.timestamp = now - 6_000;
      }
      if (vitals.sbp.validity_status === 'VALID') {
        vitals.sbp.timestamp = now - 90_000;
      }
      if (vitals.dbp.validity_status === 'VALID') {
        vitals.dbp.timestamp = now - 90_000;
      }
      updateStmt.run(JSON.stringify(vitals), now, row.patient_id);
    }
  }

  public ingestTelemetry(
    input: RawTelemetryInput,
    now: number = input.evaluatedAt ?? Date.now()
  ): { patient: PatientRecord; alertCreated: AlertRecord | null } {
    const existingRow = this.db
      .prepare('SELECT * FROM patients WHERE patient_id = ?')
      .get(input.patientId) as
      | {
          patient_id: string;
          bed_id: string;
          device_node_id: string;
          delivery_mode: 'Vaginal' | 'Cesarean';
          delivery_timestamp: number;
          observation_window_hours: number;
          battery_pct: number;
          vitals_json: string;
        }
      | undefined;

    const prevVitals: PatientRecord['vitals'] | null = existingRow
      ? JSON.parse(existingRow.vitals_json)
      : null;

    const resolveSensor = (
      key: 'hr' | 'spo2' | 'skinTemp' | 'sbp' | 'dbp',
      defaultSource: SensorSource
    ): VitalReading => {
      const patch = input[key];
      if (!patch && prevVitals) {
        // Re-validate previous reading at new evaluation time (catches staleness automatically)
        const prev = prevVitals[key];
        return validateVitalReading({
          key,
          rawValue: prev.value,
          timestamp: prev.timestamp,
          source: prev.source,
          evaluatedAt: now,
          disconnected: prev.validity_status === 'MISSING',
          explicitStatus: prev.validity_status === 'INVALID' ? 'INVALID' : undefined,
          explicitFaultReason: prev.faultReason,
        });
      }
      return validateVitalReading({
        key,
        rawValue: patch?.value ?? null,
        timestamp: patch?.timestamp ?? now,
        source: patch?.source ?? defaultSource,
        evaluatedAt: now,
        disconnected: patch?.disconnected,
        explicitStatus: patch?.validity_status,
        explicitFaultReason: patch?.faultReason,
      });
    };

    const hr = resolveSensor('hr', 'MAX30102_I2C');
    const spo2 = resolveSensor('spo2', 'MAX30102_I2C');
    const skinTemp = resolveSensor('skinTemp', 'MLX90614_I2C');
    const rawSbp = resolveSensor('sbp', 'BP_UART');
    const rawDbp = resolveSensor('dbp', 'BP_UART');
    const { sbp, dbp } = validateBloodPressurePair(rawSbp, rawDbp);

    const vitals = { hr, spo2, skinTemp, sbp, dbp };
    const rules = this.getRules();
    const derived = computeDerivedMetrics(vitals, now);
    const evaluation = evaluateClinicalRules(vitals, derived, rules, now);

    const bedId = input.bedId || existingRow?.bed_id || 'BED-NEW';
    const deviceNodeId = input.deviceNodeId || existingRow?.device_node_id || 'ESP32-SIM';
    const deliveryMode = existingRow?.delivery_mode || 'Vaginal';
    const deliveryTimestamp = existingRow?.delivery_timestamp || now - 6 * 3_600_000;
    const observationWindowHours = existingRow?.observation_window_hours || 72;
    const batteryPct = input.batteryPct ?? existingRow?.battery_pct ?? 90;

    this.db
      .prepare(
        `
        INSERT OR REPLACE INTO patients (
          patient_id, bed_id, device_node_id, delivery_mode, delivery_timestamp,
          observation_window_hours, battery_pct, vitals_json, last_updated, simulated_live
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `
      )
      .run(
        input.patientId,
        bedId,
        deviceNodeId,
        deliveryMode,
        deliveryTimestamp,
        observationWindowHours,
        batteryPct,
        JSON.stringify(vitals),
        now
      );

    this.db
      .prepare(
        `
        INSERT INTO telemetry_history (
          patient_id, timestamp, hr, spo2, skin_temp, sbp, dbp, si, map_val, priority, triggering_rule_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        input.patientId,
        now,
        vitals.hr.validity_status === 'VALID' ? vitals.hr.value : null,
        vitals.spo2.validity_status === 'VALID' ? vitals.spo2.value : null,
        vitals.skinTemp.validity_status === 'VALID' ? vitals.skinTemp.value : null,
        vitals.sbp.validity_status === 'VALID' ? vitals.sbp.value : null,
        vitals.dbp.validity_status === 'VALID' ? vitals.dbp.value : null,
        derived.si.available ? derived.si.value : null,
        derived.map.available ? derived.map.value : null,
        evaluation.priority,
        evaluation.triggeringRuleId
      );

    const gsmOnline = this.getGsmOnline();
    const alertId = `ALT-${now}-${Math.floor(Math.random() * 900 + 100)}`;
    const alertCreated = createAlertRecord(
      alertId,
      {
        patientId: input.patientId,
        bedId,
        vitals,
        derived,
        evaluation,
      },
      gsmOnline,
      now
    );

    if (alertCreated) {
      this.insertAlert(alertCreated);
    }

    const updatedState = this.getWardState(now);
    const patient = updatedState.patients.find((p) => p.patientId === input.patientId)!;
    return { patient, alertCreated };
  }

  public getWardState(now: number = Date.now()): WardStateSnapshot {
    const rules = this.getRules();
    const gsmOnline = this.getGsmOnline();
    const alerts = this.getAlerts();

    const patientRows = this.db.prepare('SELECT * FROM patients').all() as Array<{
      patient_id: string;
      bed_id: string;
      device_node_id: string;
      delivery_mode: 'Vaginal' | 'Cesarean';
      delivery_timestamp: number;
      observation_window_hours: number;
      battery_pct: number;
      vitals_json: string;
      last_updated: number;
    }>;

    const historyStmt = this.db.prepare(`
      SELECT timestamp, hr, spo2, skin_temp, sbp, dbp, si, map_val, priority, triggering_rule_id
      FROM telemetry_history
      WHERE patient_id = ?
      ORDER BY timestamp ASC
      LIMIT 48
    `);

    const patients: PatientRecord[] = patientRows.map((row) => {
      const storedVitals = JSON.parse(row.vitals_json) as PatientRecord['vitals'];

      // Re-validate stored vitals against current clock so staleness surfaces deterministically
      const hr = validateVitalReading({
        key: 'hr',
        rawValue: storedVitals.hr.value,
        timestamp: storedVitals.hr.timestamp,
        source: storedVitals.hr.source,
        evaluatedAt: now,
        disconnected: storedVitals.hr.validity_status === 'MISSING',
        explicitStatus: storedVitals.hr.validity_status === 'INVALID' ? 'INVALID' : undefined,
        explicitFaultReason: storedVitals.hr.faultReason,
      });
      const spo2 = validateVitalReading({
        key: 'spo2',
        rawValue: storedVitals.spo2.value,
        timestamp: storedVitals.spo2.timestamp,
        source: storedVitals.spo2.source,
        evaluatedAt: now,
        disconnected: storedVitals.spo2.validity_status === 'MISSING',
        explicitStatus: storedVitals.spo2.validity_status === 'INVALID' ? 'INVALID' : undefined,
        explicitFaultReason: storedVitals.spo2.faultReason,
      });
      const skinTemp = validateVitalReading({
        key: 'skinTemp',
        rawValue: storedVitals.skinTemp.value,
        timestamp: storedVitals.skinTemp.timestamp,
        source: storedVitals.skinTemp.source,
        evaluatedAt: now,
        disconnected: storedVitals.skinTemp.validity_status === 'MISSING',
        explicitStatus:
          storedVitals.skinTemp.validity_status === 'INVALID' ? 'INVALID' : undefined,
        explicitFaultReason: storedVitals.skinTemp.faultReason,
      });
      const rawSbp = validateVitalReading({
        key: 'sbp',
        rawValue: storedVitals.sbp.value,
        timestamp: storedVitals.sbp.timestamp,
        source: storedVitals.sbp.source,
        evaluatedAt: now,
        disconnected: storedVitals.sbp.validity_status === 'MISSING',
        explicitStatus: storedVitals.sbp.validity_status === 'INVALID' ? 'INVALID' : undefined,
        explicitFaultReason: storedVitals.sbp.faultReason,
      });
      const rawDbp = validateVitalReading({
        key: 'dbp',
        rawValue: storedVitals.dbp.value,
        timestamp: storedVitals.dbp.timestamp,
        source: storedVitals.dbp.source,
        evaluatedAt: now,
        disconnected: storedVitals.dbp.validity_status === 'MISSING',
        explicitStatus: storedVitals.dbp.validity_status === 'INVALID' ? 'INVALID' : undefined,
        explicitFaultReason: storedVitals.dbp.faultReason,
      });
      const { sbp, dbp } = validateBloodPressurePair(rawSbp, rawDbp);
      const vitals = { hr, spo2, skinTemp, sbp, dbp };

      const derived = computeDerivedMetrics(vitals, now);
      const evaluation = evaluateClinicalRules(vitals, derived, rules, now);

      const historyRows = historyStmt.all(row.patient_id) as Array<{
        timestamp: number;
        hr: number | null;
        spo2: number | null;
        skin_temp: number | null;
        sbp: number | null;
        dbp: number | null;
        si: number | null;
        map_val: number | null;
        priority: PatientRecord['evaluation']['priority'];
        triggering_rule_id: string | null;
      }>;

      const history: TelemetryHistoryPoint[] = historyRows.map((h) => ({
        timestamp: h.timestamp,
        hr: h.hr,
        spo2: h.spo2,
        skinTemp: h.skin_temp,
        sbp: h.sbp,
        dbp: h.dbp,
        si: h.si,
        map: h.map_val,
        priority: h.priority,
        triggeringRuleId: h.triggering_rule_id,
      }));

      return {
        patientId: row.patient_id,
        bedId: row.bed_id,
        deviceNodeId: row.device_node_id,
        deliveryMode: row.delivery_mode,
        deliveryTimestamp: row.delivery_timestamp,
        observationWindowHours: row.observation_window_hours,
        batteryPct: row.battery_pct,
        vitals,
        derived,
        evaluation,
        history,
        lastUpdated: row.last_updated,
      };
    });

    patients.sort(comparePatientPriority);

    return {
      patients,
      alerts,
      rules,
      gsmOnline,
      serverTime: now,
    };
  }
}
