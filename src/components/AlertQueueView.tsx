import React, { useState } from 'react';
import { Radio, RefreshCw, CheckCircle2 } from 'lucide-react';
import type { AlertRecord } from '../core/types';
import { formatClockTime } from '../utils/formatters';

interface AlertQueueViewProps {
  alerts: AlertRecord[];
  gsmOnline: boolean;
  onToggleGsm: () => Promise<void>;
  onFlushQueue: () => Promise<void>;
  onConfirmDelivery: (alertId: string) => Promise<void>;
  onAcknowledgeAlert: (alertId: string, staffName: string, note: string) => Promise<void>;
  onSelectPatient: (patientId: string) => void;
  isBusy: boolean;
}

export const AlertQueueView: React.FC<AlertQueueViewProps> = ({
  alerts,
  gsmOnline,
  onToggleGsm,
  onFlushQueue,
  onConfirmDelivery,
  onAcknowledgeAlert,
  onSelectPatient,
  isBusy,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'QUEUED' | 'UNACKED'>('ALL');
  const [staffName, setStaffName] = useState('Midwife Shift A');

  const pendingAlerts = alerts.filter(
    (a) => a.modemStatus === 'PENDING' || a.modemStatus === 'FAILED_RETRY'
  );
  const unackedAlerts = alerts.filter((a) => a.ackStatus === 'UNACKNOWLEDGED');

  const filtered = alerts.filter((a) => {
    if (statusFilter === 'QUEUED') {
      return a.modemStatus === 'PENDING' || a.modemStatus === 'FAILED_RETRY';
    }
    if (statusFilter === 'UNACKED') {
      return a.ackStatus === 'UNACKNOWLEDGED';
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900">
            Store-and-Forward SMS Alert Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Non-volatile queue persists across power loss and flushes in strict chronological FIFO
            order upon SIM800L GSM recovery. Modem submission, handset delivery, and staff
            acknowledgement are tracked independently.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onToggleGsm}
            disabled={isBusy}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              gsmOnline
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                : 'bg-red-50 border-red-200 text-red-800 hover:bg-red-100'
            }`}
          >
            <Radio className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{gsmOnline ? 'GSM Link: ONLINE' : 'GSM Link: OFFLINE (Outage)'}</span>
          </button>

          <button
            type="button"
            onClick={onFlushQueue}
            disabled={isBusy || !gsmOnline || pendingAlerts.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-45 rounded-lg whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Flush Queued Alerts ({pendingAlerts.length})</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div
            role="group"
            aria-label="Filter alert queue"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                statusFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              All Alerts ({alerts.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('QUEUED')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                statusFilter === 'QUEUED' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Queued Outbox ({pendingAlerts.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('UNACKED')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                statusFilter === 'UNACKED'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              Unacknowledged ({unackedAlerts.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="queue-staff-id" className="text-xs text-slate-600">
              Clinician ID:
            </label>
            <input
              id="queue-staff-id"
              type="text"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white text-slate-900"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No alerts match this queue filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">Alert / Coded Bed</th>
                  <th className="py-3 px-4 font-medium">Event Time</th>
                  <th className="py-3 px-4 font-medium">Priority &amp; Rule ID</th>
                  <th className="py-3 px-4 font-medium">SMS Payload</th>
                  <th className="py-3 px-4 font-medium">1. Modem Submission</th>
                  <th className="py-3 px-4 font-medium">2. Handset Delivery</th>
                  <th className="py-3 px-4 font-medium">3. Staff Ack</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((alert) => (
                  <tr key={alert.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectPatient(alert.patientId)}
                        className="font-mono font-bold text-blue-700 hover:underline"
                      >
                        {alert.patientId} · {alert.bedId}
                      </button>
                      <div className="text-[11px] font-mono text-slate-400">{alert.id}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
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
                      <div className="text-[11px] text-slate-500 max-w-[220px]">
                        {alert.clinicalReviewNote}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <code className="block max-w-[270px] text-[11px] font-mono text-slate-700 bg-slate-100 p-2 rounded border border-slate-200 break-words">
                        {alert.smsPayload}
                      </code>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div
                        className={
                          alert.modemStatus === 'SUBMITTED_TO_MODEM'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {alert.modemStatus}
                      </div>
                      <div className="text-slate-500">
                        Attempts: {alert.attemptCount} · {formatClockTime(alert.modemSubmittedAt)}
                      </div>
                      {alert.lastError && (
                        <div className="text-[11px] text-amber-800 font-sans mt-0.5">
                          {alert.lastError}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {alert.handsetStatus === 'DELIVERED_TO_HANDSET' ? (
                        <>
                          <div className="text-emerald-700 font-semibold">DELIVERED</div>
                          <div className="text-slate-500">
                            {formatClockTime(alert.handsetDeliveredAt)}
                          </div>
                        </>
                      ) : (
                        <div className="space-y-1">
                          <div className="text-slate-600">PENDING</div>
                          {alert.modemStatus === 'SUBMITTED_TO_MODEM' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onConfirmDelivery(alert.id)}
                              className="px-2 py-1 text-[11px] font-sans font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                            >
                              Simulate +CDS Receipt
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {alert.ackStatus === 'ACKNOWLEDGED' ? (
                        <div className="text-emerald-700">
                          <div className="inline-flex items-center gap-1 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>ACKNOWLEDGED</span>
                          </div>
                          <div className="text-slate-600 font-mono text-[11px]">
                            {alert.acknowledgedBy} · {formatClockTime(alert.acknowledgedAt)}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            onAcknowledgeAlert(
                              alert.id,
                              staffName,
                              'Acknowledged from SMS Queue Console'
                            )
                          }
                          className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                        >
                          Acknowledge
                        </button>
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
