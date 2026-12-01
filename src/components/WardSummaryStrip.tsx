import React from 'react';
import { Radio, RefreshCw } from 'lucide-react';
import type { AlertRecord, PatientRecord } from '../core/types';

interface WardSummaryStripProps {
  patients: PatientRecord[];
  alerts: AlertRecord[];
  gsmOnline: boolean;
  onToggleGsm: () => void;
  onFlushQueue: () => void;
  isBusy: boolean;
}

export const WardSummaryStrip: React.FC<WardSummaryStripProps> = ({
  patients,
  alerts,
  gsmOnline,
  onToggleGsm,
  onFlushQueue,
  isBusy,
}) => {
  const redCount = patients.filter((p) => p.evaluation.priority === 'RED').length;
  const amberCount = patients.filter((p) => p.evaluation.priority === 'AMBER').length;
  const faultCount = patients.filter((p) => p.evaluation.hasDataFault).length;
  const pendingSmsCount = alerts.filter(
    (a) => a.modemStatus === 'PENDING' || a.modemStatus === 'FAILED_RETRY'
  ).length;
  const unackedCount = alerts.filter((a) => a.ackStatus === 'UNACKNOWLEDGED').length;

  return (
    <section
      aria-label="Ward summary metrics"
      className="bg-white border-b border-slate-200"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-6 sm:gap-8 items-center">
          <div>
            <div className="text-xs text-slate-500">Monitored Beds (72h)</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
              {patients.length} active
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">RED Review Priority</div>
            <div
              className={`text-lg font-mono font-semibold tabular-nums ${
                redCount > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {redCount} {redCount === 1 ? 'bed' : 'beds'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">AMBER / Sensor Faults</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
              <span className={amberCount > 0 ? 'text-amber-700' : ''}>{amberCount} amber</span>
              <span className="text-slate-300 mx-1.5">/</span>
              <span className={faultCount > 0 ? 'text-purple-700' : ''}>{faultCount} fault</span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">Unacknowledged Alerts</div>
            <div
              className={`text-lg font-mono font-semibold tabular-nums ${
                unackedCount > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {unackedCount} pending
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">SMS Outbox Queue</div>
            <div
              className={`text-lg font-mono font-semibold tabular-nums ${
                pendingSmsCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {pendingSmsCount} queued
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleGsm}
            disabled={isBusy}
            aria-pressed={!gsmOnline}
            className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              gsmOnline
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                : 'bg-red-50 border-red-200 text-red-800 hover:bg-red-100'
            }`}
          >
            <Radio className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{gsmOnline ? 'GSM Modem: ONLINE' : 'GSM Modem: OFFLINE (Outage)'}</span>
          </button>

          {pendingSmsCount > 0 && (
            <button
              type="button"
              onClick={onFlushQueue}
              disabled={isBusy || !gsmOnline}
              title={
                gsmOnline
                  ? 'Transmit queued alerts in chronological FIFO order'
                  : 'Restore GSM Modem to flush queue'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Flush SMS Queue ({pendingSmsCount})</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
