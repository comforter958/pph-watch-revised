import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, BatteryCharging } from 'lucide-react';
import type { AlertRecord, PatientRecord, VitalReading } from '../core/types';
import {
  formatClockTime,
  formatPostpartumHours,
  formatRelativeAge,
  getPriorityTextLabel,
  getPriorityToneClasses,
  getValidityDisplay,
} from '../utils/formatters';
import { TrendChart } from './TrendChart';

interface PatientDetailViewProps {
  patient: PatientRecord;
  patientAlerts: AlertRecord[];
  serverTime: number;
  onAcknowledgeAlert: (alertId: string, staffName: string, note: string) => Promise<void>;
  onJumpToSimulator: (patientId: string) => void;
  isBusy: boolean;
}

const VitalCard: React.FC<{
  title: string;
  subtitle?: string;
  reading: VitalReading;
  secondaryReading?: VitalReading;
  serverTime: number;
}> = ({ title, subtitle, reading, secondaryReading, serverTime }) => {
  const valStatus = getValidityDisplay(reading.validity_status);
  const isAvailable =
    reading.value !== null &&
    (reading.validity_status === 'VALID' || reading.validity_status === 'STALE');

  const displayValue = secondaryReading
    ? isAvailable &&
      secondaryReading.value !== null &&
      (secondaryReading.validity_status === 'VALID' ||
        secondaryReading.validity_status === 'STALE')
      ? `${reading.value}/${secondaryReading.value}`
      : '--/--'
    : isAvailable
    ? reading.value
    : '--';

  return (
    <div
      className={`p-4 rounded-xl border bg-white ${
        reading.validity_status === 'VALID'
          ? 'border-slate-200'
          : reading.validity_status === 'STALE'
          ? 'border-amber-300 bg-amber-50/30'
          : 'border-red-300 bg-red-50/30'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-medium text-slate-700">{title}</div>
          {subtitle && <div className="text-[11px] text-slate-500">{subtitle}</div>}
        </div>
        <span className={`text-xs font-mono ${valStatus.className}`}>
          {valStatus.label}
        </span>
      </div>

      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-3xl font-mono font-bold tabular-nums text-slate-900">
          {displayValue}
        </span>
        <span className="text-xs font-mono text-slate-500">{reading.unit}</span>
      </div>

      <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono">{reading.source}</span>
          <span className="font-mono tabular-nums">
            {formatRelativeAge(reading.timestamp, serverTime)}
          </span>
        </div>
        {reading.faultReason && (
          <div className="text-red-700 font-medium">{reading.faultReason}</div>
        )}
      </div>
    </div>
  );
};

export const PatientDetailView: React.FC<PatientDetailViewProps> = ({
  patient,
  patientAlerts,
  serverTime,
  onAcknowledgeAlert,
  onJumpToSimulator,
  isBusy,
}) => {
  const [staffName, setStaffName] = useState('Midwife Shift A');
  const [ackNote, setAckNote] = useState('');
  const [ackOpenFor, setAckOpenFor] = useState<string | null>(null);

  const tone = getPriorityToneClasses(patient.evaluation.priority);
  const unackedAlerts = patientAlerts.filter((a) => a.ackStatus === 'UNACKNOWLEDGED');
  const latestUnacked = unackedAlerts[0] ?? null;

  const handleConfirmAck = async (alertId: string) => {
    await onAcknowledgeAlert(alertId, staffName, ackNote);
    setAckOpenFor(null);
    setAckNote('');
  };

  return (
    <div className="space-y-6">
      {/* Patient Header & Priority Review Band */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 flex flex-wrap xl:flex-nowrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-baseline gap-3">
              <h1 className="text-2xl font-display font-bold text-slate-900 font-mono">
                {patient.patientId}
              </h1>
              <span className="text-sm font-mono text-slate-500">
                {patient.bedId} · {patient.deviceNodeId}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
              <span>{patient.deliveryMode} Delivery</span>
              <span aria-hidden="true">·</span>
              <span>
                {formatPostpartumHours(
                  patient.deliveryTimestamp,
                  patient.observationWindowHours,
                  serverTime
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <BatteryCharging className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                {patient.batteryPct}% Battery
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Sync {formatClockTime(patient.lastUpdated)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onJumpToSimulator(patient.patientId)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Inject Vector
            </button>
            {latestUnacked && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  setAckOpenFor(ackOpenFor === latestUnacked.id ? null : latestUnacked.id)
                }
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                Acknowledge Active Alert
              </button>
            )}
          </div>
        </div>

        {/* Non-diagnostic Clinical Review Band (hairline-separated, no nested box) */}
        <div
          className={`px-5 py-4 border-t ${
            patient.evaluation.priority === 'RED'
              ? 'bg-red-50/70 border-red-200'
              : patient.evaluation.priority === 'AMBER'
              ? 'bg-amber-50/70 border-amber-200'
              : 'bg-emerald-50/40 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={`text-sm font-semibold ${tone.text}`}>
              {getPriorityTextLabel(patient.evaluation.priority)}
            </div>
            {patient.evaluation.triggeringRuleId && (
              <div className="text-xs font-mono text-slate-700">
                Primary Rule: {patient.evaluation.triggeringRuleId}
                {patient.evaluation.triggeredRules.length > 1 &&
                  ` (+${patient.evaluation.triggeredRules.length - 1} concurrent)`}
              </div>
            )}
          </div>
          <p className={`mt-1 text-sm ${tone.strongText}`}>
            {patient.evaluation.clinicalReviewNote}
          </p>
          {patient.evaluation.triggeredRules.length > 1 && (
            <div className="mt-1.5 text-xs font-mono text-slate-600">
              Triggered Rules:{' '}
              {patient.evaluation.triggeredRules.map((r) => r.rule_id).join(', ')}
            </div>
          )}
          {patient.evaluation.hasDataFault && (
            <div className="mt-2 flex items-start gap-2 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Data quality notice: {patient.evaluation.faultSummary.join(' | ')}
              </span>
            </div>
          )}
        </div>

        {/* Inline Staff Acknowledgement Form */}
        {ackOpenFor && latestUnacked && ackOpenFor === latestUnacked.id && (
          <div className="px-5 py-4 border-t border-blue-200 bg-blue-50/60 space-y-3">
            <div className="text-sm font-semibold text-slate-900">
              Record Timestamped Staff Acknowledgement ({latestUnacked.id} ·{' '}
              {latestUnacked.triggeringRuleId})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="ack-staff-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Clinician / Midwife ID
                </label>
                <input
                  id="ack-staff-name"
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="ack-note-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Bedside Assessment Note
                </label>
                <input
                  id="ack-note-input"
                  type="text"
                  value={ackNote}
                  onChange={(e) => setAckNote(e.target.value)}
                  placeholder="e.g., Bedside check completed, repeat cuff ordered"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAckOpenFor(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleConfirmAck(latestUnacked.id)}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Confirm Acknowledgement
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 4 Primary Vital Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <VitalCard
          title="Pulse Rate (HR)"
          subtitle="MAX30102 Optical PPG"
          reading={patient.vitals.hr}
          serverTime={serverTime}
        />
        <VitalCard
          title="SpO2 Saturation"
          subtitle="MAX30102 Dual-LED"
          reading={patient.vitals.spo2}
          serverTime={serverTime}
        />
        <VitalCard
          title="Skin Temp (Surface)"
          subtitle="MLX90614 Non-Contact (Not Core)"
          reading={patient.vitals.skinTemp}
          serverTime={serverTime}
        />
        <VitalCard
          title="Blood Pressure"
          subtitle="Oscillometric Cuff (Intermittent)"
          reading={patient.vitals.sbp}
          secondaryReading={patient.vitals.dbp}
          serverTime={serverTime}
        />
      </div>

      {/* Derived Hemodynamic Indices (single-elevation hairline-divided strip) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-display font-semibold text-slate-900">
            Derived Hemodynamic Metrics (Guarded Calculation)
          </h2>
          <span className="text-xs text-slate-500">
            {patient.derived.bpPairedWithHr
              ? 'BP paired safely with valid HR'
              : `Pairing blocked: ${patient.derived.pairingReason}`}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-4">
            <div className="text-xs text-slate-600">Shock Index (SI = HR / SBP)</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900">
                {patient.derived.si.available && patient.derived.si.value !== null
                  ? patient.derived.si.value.toFixed(2)
                  : 'Unavailable'}
              </span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              {patient.derived.si.reason ? (
                <span className="text-amber-800 font-sans">{patient.derived.si.reason}</span>
              ) : (
                'Thresholds: AMBER >= 0.90 · RED >= 1.10'
              )}
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-slate-600">Mean Arterial Pressure (MAP)</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900">
                {patient.derived.map.available && patient.derived.map.value !== null
                  ? patient.derived.map.value.toFixed(1)
                  : 'Unavailable'}
              </span>
              {patient.derived.map.available && (
                <span className="text-xs font-mono text-slate-500">mmHg</span>
              )}
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              {patient.derived.map.reason ? (
                <span className="text-amber-800 font-sans">{patient.derived.map.reason}</span>
              ) : (
                'Threshold: RED < 65.0 mmHg'
              )}
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-slate-600">Modified Shock Index (HR / MAP)</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900">
                {patient.derived.msi.available && patient.derived.msi.value !== null
                  ? patient.derived.msi.value.toFixed(2)
                  : 'Unavailable'}
              </span>
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-500">
              {patient.derived.msi.reason ? (
                <span className="text-amber-800 font-sans">{patient.derived.msi.reason}</span>
              ) : (
                'Threshold: RED >= 1.40'
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 72h Observation Trend Plot */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="text-sm font-display font-semibold text-slate-900">
            Observation Window Telemetry Trend
          </h2>
          <span className="text-xs font-mono text-slate-500">
            {patient.history.length} samples logged
          </span>
        </div>
        <TrendChart history={patient.history} patientId={patient.patientId} />
      </div>

      {/* Patient Alert & Store-and-Forward History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-display font-semibold text-slate-900">
            Bed Alert Lifecycle (Modem vs Handset vs Staff Ack)
          </h2>
          <span className="text-xs text-slate-500">{patientAlerts.length} records</span>
        </div>

        {patientAlerts.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No RED or AMBER threshold alerts triggered for {patient.patientId} during this window.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Event Time</th>
                  <th className="py-2.5 px-4 font-medium">Priority / Rule</th>
                  <th className="py-2.5 px-4 font-medium">Modem Submission</th>
                  <th className="py-2.5 px-4 font-medium">Handset Delivery</th>
                  <th className="py-2.5 px-4 font-medium">Staff Acknowledgement</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {patientAlerts.map((alert) => (
                  <tr key={alert.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatClockTime(alert.eventTimestamp)}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-semibold ${
                          alert.priority === 'RED' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {alert.priority} · {alert.triggeringRuleId}
                      </div>
                      <div className="text-slate-500 font-mono text-[11px] truncate max-w-[240px]">
                        {alert.smsPayload}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div
                        className={
                          alert.modemStatus === 'SUBMITTED_TO_MODEM'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {alert.modemStatus} (x{alert.attemptCount})
                      </div>
                      <div className="text-slate-500">{formatClockTime(alert.modemSubmittedAt)}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div
                        className={
                          alert.handsetStatus === 'DELIVERED_TO_HANDSET'
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-600'
                        }
                      >
                        {alert.handsetStatus}
                      </div>
                      <div className="text-slate-500">
                        {formatClockTime(alert.handsetDeliveredAt)}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {alert.ackStatus === 'ACKNOWLEDGED' ? (
                        <div className="text-emerald-700">
                          <div className="inline-flex items-center gap-1 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>ACKNOWLEDGED</span>
                          </div>
                          <div className="text-slate-600 font-mono text-[11px]">
                            {alert.acknowledgedBy} · {formatClockTime(alert.acknowledgedAt)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-red-700 font-semibold">UNACKNOWLEDGED</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {alert.ackStatus === 'UNACKNOWLEDGED' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onAcknowledgeAlert(alert.id, staffName, 'Reviewed at bedside')}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                        >
                          Acknowledge
                        </button>
                      ) : (
                        <span className="text-slate-400">Logged</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
