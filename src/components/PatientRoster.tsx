import React from 'react';
import { Search } from 'lucide-react';
import type { PatientRecord } from '../core/types';
import {
  formatPostpartumHours,
  formatRelativeAge,
  getPriorityShortLabel,
  getPriorityToneClasses,
} from '../utils/formatters';

export type RosterFilter = 'ALL' | 'RED' | 'AMBER' | 'FAULTS';

interface PatientRosterProps {
  patients: PatientRecord[];
  selectedPatientId: string;
  onSelectPatient: (patientId: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  filter: RosterFilter;
  onFilterChange: (f: RosterFilter) => void;
  serverTime: number;
}

export const PatientRoster: React.FC<PatientRosterProps> = ({
  patients,
  selectedPatientId,
  onSelectPatient,
  searchQuery,
  onSearchChange,
  filter,
  onFilterChange,
  serverTime,
}) => {
  const filtered = patients.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      q.length === 0 ||
      p.patientId.toLowerCase().includes(q) ||
      p.bedId.toLowerCase().includes(q) ||
      (p.evaluation.triggeringRuleId ?? '').toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (filter === 'RED') return p.evaluation.priority === 'RED';
    if (filter === 'AMBER') return p.evaluation.priority === 'AMBER';
    if (filter === 'FAULTS') return p.evaluation.hasDataFault;
    return true;
  });

  const filters: Array<{ id: RosterFilter; label: string }> = [
    { id: 'ALL', label: 'All' },
    { id: 'RED', label: 'RED' },
    { id: 'AMBER', label: 'AMBER' },
    { id: 'FAULTS', label: 'Faults' },
  ];

  return (
    <aside
      aria-label="Priority-sorted coded patient roster"
      className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden"
    >
      <div className="p-4 border-b border-slate-200 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-display font-semibold text-slate-900">
            Postpartum Ward Roster
          </h2>
          <span className="text-xs text-slate-500">Sorted by Priority</span>
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="roster-search" className="sr-only">
            Search coded patient ID, bed ID, or rule ID
          </label>
          <input
            id="roster-search"
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter PT-ID, Bed, or Rule ID..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
        </div>

        <div
          role="group"
          aria-label="Filter patients by priority or sensor fault"
          className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {filters.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onFilterChange(f.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="divide-y divide-slate-200 overflow-y-auto max-h-[680px]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm text-slate-600">No coded beds match the active filter.</p>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onFilterChange('ALL');
              }}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50"
            >
              Reset Roster Filters
            </button>
          </div>
        ) : (
          filtered.map((patient) => {
            const isSelected = patient.patientId === selectedPatientId;
            const tone = getPriorityToneClasses(patient.evaluation.priority);
            const { hr, spo2, sbp, dbp } = patient.vitals;
            const si = patient.derived.si;

            return (
              <button
                key={patient.patientId}
                type="button"
                data-testid={`roster-row-${patient.patientId}`}
                onClick={() => onSelectPatient(patient.patientId)}
                aria-current={isSelected ? 'true' : undefined}
                className={`w-full text-left p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                  isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {patient.patientId}
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      {patient.bedId}
                    </span>
                  </div>
                  <span className={`text-xs font-semibold whitespace-nowrap ${tone.text}`}>
                    {getPriorityShortLabel(patient.evaluation.priority)}
                  </span>
                </div>

                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                  <span>{patient.deliveryMode}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatPostpartumHours(
                      patient.deliveryTimestamp,
                      patient.observationWindowHours,
                      serverTime
                    )}
                  </span>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-slate-400">HR </span>
                    <span className="text-slate-900 font-medium">
                      {hr.validity_status === 'VALID' && hr.value !== null ? hr.value : '--'}
                    </span>
                    {hr.validity_status !== 'VALID' && (
                      <span className="ml-1 text-[11px] text-red-700 font-sans font-semibold">
                        {hr.validity_status}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400">BP </span>
                    <span className="text-slate-900 font-medium">
                      {sbp.value !== null && dbp.value !== null && sbp.validity_status !== 'INVALID'
                        ? `${sbp.value}/${dbp.value}`
                        : '--'}
                    </span>
                    {sbp.validity_status !== 'VALID' && (
                      <span className="ml-1 text-[11px] text-amber-700 font-sans font-semibold">
                        {sbp.validity_status}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400">SI </span>
                    <span className="text-slate-900 font-medium">
                      {si.available && si.value !== null ? si.value.toFixed(2) : 'N/A'}
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono truncate">
                    {patient.evaluation.triggeringRuleId
                      ? `Rule: ${patient.evaluation.triggeringRuleId}`
                      : patient.evaluation.hasDataFault
                      ? 'Sensor/Freshness Fault'
                      : `SpO2 ${spo2.value ?? '--'}%`}
                  </span>
                  <span className="shrink-0">
                    {formatRelativeAge(patient.lastUpdated, serverTime)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
