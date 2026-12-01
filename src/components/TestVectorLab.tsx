import React, { useState } from 'react';
import type { PatientRecord, RawTelemetryInput } from '../core/types';

interface TestVectorLabProps {
  patients: PatientRecord[];
  initialPatientId: string;
  onInjectVector: (payload: RawTelemetryInput) => Promise<void>;
  onJumpToWard: (patientId: string) => void;
  isBusy: boolean;
}

interface PresetSpec {
  id: string;
  label: string;
  description: string;
  hr: number | null;
  spo2: number | null;
  skinTemp: number | null;
  sbp: number | null;
  dbp: number | null;
  hrDisconnected: boolean;
  spo2Disconnected: boolean;
  tempDisconnected: boolean;
  bpAgeMinutes: number;
}

const PRESETS: PresetSpec[] = [
  {
    id: 'normal',
    label: 'Normal Baseline',
    description: 'Stable postpartum vitals (SI 0.67)',
    hr: 76,
    spo2: 99,
    skinTemp: 36.5,
    sbp: 114,
    dbp: 72,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
  {
    id: 'early_shock',
    label: 'Early PPH Amber (SI 0.96)',
    description: 'Boundary SI >= 0.90 review flag',
    hr: 102,
    spo2: 96,
    skinTemp: 36.4,
    sbp: 106,
    dbp: 68,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
  {
    id: 'critical_shock',
    label: 'Hemorrhagic Shock RED (SI 1.61)',
    description: 'HR 132, SBP 82/50, urgent RED escalation',
    hr: 132,
    spo2: 93,
    skinTemp: 36.1,
    sbp: 82,
    dbp: 50,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
  {
    id: 'preeclampsia',
    label: 'Severe Hypertension RED',
    description: 'SBP 166 / DBP 112 mmHg',
    hr: 94,
    spo2: 98,
    skinTemp: 36.8,
    sbp: 166,
    dbp: 112,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
  {
    id: 'skin_fever',
    label: 'Skin Temp Elevation RED',
    description: 'MLX90614 skin temp 38.2 °C (verify core)',
    hr: 108,
    spo2: 97,
    skinTemp: 38.2,
    sbp: 118,
    dbp: 74,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
  {
    id: 'missing_max30102',
    label: 'Fault: MAX30102 Disconnected (<2s)',
    description: 'Missing HR/SpO2 must stay MISSING, never 0',
    hr: null,
    spo2: null,
    skinTemp: 36.7,
    sbp: 118,
    dbp: 76,
    hrDisconnected: true,
    spo2Disconnected: true,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
  {
    id: 'stale_bp',
    label: 'Fault: Stale BP (45m) + Live HR',
    description: 'Blocks SI/MSI pairing; prevents silent stale merge',
    hr: 118,
    spo2: 98,
    skinTemp: 36.7,
    sbp: 118,
    dbp: 76,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 45,
  },
  {
    id: 'invalid_bounds',
    label: 'Fault: Invalid Zero / Inverted BP',
    description: 'HR=0 and SBP<=DBP flagged INVALID',
    hr: 0,
    spo2: 98,
    skinTemp: 36.6,
    sbp: 75,
    dbp: 90,
    hrDisconnected: false,
    spo2Disconnected: false,
    tempDisconnected: false,
    bpAgeMinutes: 0,
  },
];

export const TestVectorLab: React.FC<TestVectorLabProps> = ({
  patients,
  initialPatientId,
  onInjectVector,
  onJumpToWard,
  isBusy,
}) => {
  const [targetId, setTargetId] = useState(
    patients.some((p) => p.patientId === initialPatientId)
      ? initialPatientId
      : patients[0]?.patientId ?? 'PT-104'
  );
  const [hr, setHr] = useState<string>('132');
  const [spo2, setSpo2] = useState<string>('93');
  const [skinTemp, setSkinTemp] = useState<string>('36.1');
  const [sbp, setSbp] = useState<string>('82');
  const [dbp, setDbp] = useState<string>('50');
  const [hrDisconnected, setHrDisconnected] = useState(false);
  const [spo2Disconnected, setSpo2Disconnected] = useState(false);
  const [tempDisconnected, setTempDisconnected] = useState(false);
  const [bpAgeMinutes, setBpAgeMinutes] = useState<number>(0);
  const [lastResultMsg, setLastResultMsg] = useState<string | null>(null);

  const selectedPatient = patients.find((p) => p.patientId === targetId) ?? patients[0];

  const applyPreset = (p: PresetSpec) => {
    setHr(p.hr !== null ? String(p.hr) : '');
    setSpo2(p.spo2 !== null ? String(p.spo2) : '');
    setSkinTemp(p.skinTemp !== null ? String(p.skinTemp) : '');
    setSbp(p.sbp !== null ? String(p.sbp) : '');
    setDbp(p.dbp !== null ? String(p.dbp) : '');
    setHrDisconnected(p.hrDisconnected);
    setSpo2Disconnected(p.spo2Disconnected);
    setTempDisconnected(p.tempDisconnected);
    setBpAgeMinutes(p.bpAgeMinutes);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    const bpTs = now - bpAgeMinutes * 60_000;
    const parseNum = (s: string) => (s.trim() === '' ? null : Number(s));

    const payload: RawTelemetryInput = {
      patientId: targetId,
      bedId: selectedPatient?.bedId ?? 'BED-04',
      evaluatedAt: now,
      hr: {
        value: hrDisconnected ? null : parseNum(hr),
        disconnected: hrDisconnected,
        source: 'SIM_JSON',
        timestamp: now,
      },
      spo2: {
        value: spo2Disconnected ? null : parseNum(spo2),
        disconnected: spo2Disconnected,
        source: 'SIM_JSON',
        timestamp: now,
      },
      skinTemp: {
        value: tempDisconnected ? null : parseNum(skinTemp),
        disconnected: tempDisconnected,
        source: 'SIM_JSON',
        timestamp: now,
      },
      sbp: {
        value: parseNum(sbp),
        source: 'SIM_JSON',
        timestamp: bpTs,
      },
      dbp: {
        value: parseNum(dbp),
        source: 'SIM_JSON',
        timestamp: bpTs,
      },
    };

    await onInjectVector(payload);
    setLastResultMsg(`Vector dispatched to ${targetId} at ${new Date(now).toLocaleTimeString()}`);
  };

  const previewPayload = {
    patientId: targetId,
    hr: hrDisconnected ? null : Number(hr || 0),
    hr_missing: hrDisconnected,
    spo2: spo2Disconnected ? null : Number(spo2 || 0),
    skin_temp: tempDisconnected ? null : Number(skinTemp || 0),
    sbp: sbp.trim() ? Number(sbp) : null,
    dbp: dbp.trim() ? Number(dbp) : null,
    bp_age_ms: bpAgeMinutes * 60_000,
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Presets Column */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900">
            Synthetic Test-Vector &amp; Fault Lab
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inject ESP32 sensor packets, boundary values, disconnected probe faults, and stale BP
            timestamps without physical hardware attached.
          </p>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700">Clinical &amp; Fault Presets</div>
          <div className="grid grid-cols-1 gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className="text-left p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
              >
                <div className="text-xs font-semibold text-slate-900">{p.label}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{p.description}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Custom Vector Builder & Live Evaluation Result */}
      <div className="lg:col-span-7 space-y-6">
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <label
                htmlFor="vector-patient-select"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Target Coded Patient / Bed
              </label>
              <select
                id="vector-patient-select"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {patients.map((p) => (
                  <option key={p.patientId} value={p.patientId}>
                    {p.patientId} · {p.bedId} ({p.evaluation.priority})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onJumpToWard(targetId)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Inspect in Ward Monitor
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
              >
                Inject Vector Now
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="vec-hr" className="text-xs font-semibold text-slate-700">
                  Pulse Rate (bpm)
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={hrDisconnected}
                    onChange={(e) => setHrDisconnected(e.target.checked)}
                  />
                  Disconnected
                </label>
              </div>
              <input
                id="vec-hr"
                type="number"
                step="1"
                disabled={hrDisconnected}
                value={hr}
                onChange={(e) => setHr(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100"
              />
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="vec-spo2" className="text-xs font-semibold text-slate-700">
                  SpO2 (%)
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={spo2Disconnected}
                    onChange={(e) => setSpo2Disconnected(e.target.checked)}
                  />
                  Disconnected
                </label>
              </div>
              <input
                id="vec-spo2"
                type="number"
                step="1"
                disabled={spo2Disconnected}
                value={spo2}
                onChange={(e) => setSpo2(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100"
              />
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="vec-temp" className="text-xs font-semibold text-slate-700">
                  Skin Temp (°C, non-contact)
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={tempDisconnected}
                    onChange={(e) => setTempDisconnected(e.target.checked)}
                  />
                  Disconnected
                </label>
              </div>
              <input
                id="vec-temp"
                type="number"
                step="0.1"
                disabled={tempDisconnected}
                value={skinTemp}
                onChange={(e) => setSkinTemp(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100"
              />
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
              <label htmlFor="vec-bp-age" className="block text-xs font-semibold text-slate-700">
                Oscillometric BP Age (minutes ago)
              </label>
              <input
                id="vec-bp-age"
                type="number"
                min="0"
                max="240"
                value={bpAgeMinutes}
                onChange={(e) => setBpAgeMinutes(Number(e.target.value) || 0)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
              />
              <div className="text-[11px] text-slate-500">
                BP staleness limit: 30 min. Values &gt; 30m trigger STALE &amp; block SI pairing.
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
              <label htmlFor="vec-sbp" className="block text-xs font-semibold text-slate-700">
                Systolic BP (mmHg)
              </label>
              <input
                id="vec-sbp"
                type="number"
                step="1"
                value={sbp}
                onChange={(e) => setSbp(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div className="p-3.5 rounded-lg border border-slate-200 space-y-2">
              <label htmlFor="vec-dbp" className="block text-xs font-semibold text-slate-700">
                Diastolic BP (mmHg)
              </label>
              <input
                id="vec-dbp"
                type="number"
                step="1"
                value={dbp}
                onChange={(e) => setDbp(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
          </div>

          {lastResultMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
              <span>{lastResultMsg}</span>
              <span className="font-mono font-semibold">
                Current State: {selectedPatient?.evaluation.priority}
                {selectedPatient?.evaluation.triggeringRuleId
                  ? ` (${selectedPatient.evaluation.triggeringRuleId})`
                  : ''}
              </span>
            </div>
          )}
        </form>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-semibold text-slate-700">
            ESP32 Serial / JSON Equivalent Packet
          </div>
          <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto">
            {JSON.stringify(previewPayload, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
};
