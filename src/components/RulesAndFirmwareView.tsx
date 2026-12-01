import React, { useEffect, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import type { RuleConfig } from '../core/types';

interface RulesAndFirmwareViewProps {
  rules: RuleConfig[];
  onSaveRules: (rules: RuleConfig[]) => Promise<void>;
  isBusy: boolean;
}

interface ArtifactFile {
  path: string;
  language: string;
  content: string;
}

const WIRING_ROWS = [
  {
    module: 'MAX30102 (Pulse Rate & SpO2)',
    bus: 'I2C (0x57)',
    pins: 'SDA: GPIO21 · SCL: GPIO22 · INT: GPIO19',
    notes: '3.3V regulated; <1.8s I2C ACK/FIFO stall disconnect detection; never defaults to 0',
  },
  {
    module: 'MLX90614 (Non-Contact Skin Temp)',
    bus: 'I2C (0x5A)',
    pins: 'SDA: GPIO21 · SCL: GPIO22',
    notes: '3.3V regulated; shared I2C bus; explicitly tagged as Skin Temp (not core temp)',
  },
  {
    module: 'Oscillometric Upper-Arm BP Cuff',
    bus: 'UART2 (9600 8N1)',
    pins: 'RX2: GPIO16 · TX2: GPIO17',
    notes: 'Intermittent cuff readings; 30-minute freshness window before STALE blocks SI pairing',
  },
  {
    module: 'SIM800L GSM Cellular Modem',
    bus: 'UART1 (9600 8N1)',
    pins: 'RX1: GPIO26 · TX1: GPIO27 · RST: GPIO25',
    notes: 'Dedicated 3.7–4.2V 2A burst rail + 1000µF capacitor; plain-text SMS via AT+CMGS',
  },
  {
    module: '18650 Li-Ion + TP4056 Power',
    bus: 'ADC1',
    pins: 'VBAT_ADC: GPIO34 (100kΩ/100kΩ divider)',
    notes: 'TP4056 charger + protection IC + 3.3V low-quiescent LDO for deep-sleep duty cycling',
  },
];

export const RulesAndFirmwareView: React.FC<RulesAndFirmwareViewProps> = ({
  rules,
  onSaveRules,
  isBusy,
}) => {
  const [draftRules, setDraftRules] = useState<RuleConfig[]>(rules);
  const [artifacts, setArtifacts] = useState<ArtifactFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('firmware/src/rule_engine.cpp');
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDraftRules(rules);
  }, [rules]);

  useEffect(() => {
    fetch('/api/artifacts')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.files)) {
          setArtifacts(data.files);
        }
      })
      .catch(() => {
        // Ignore offline artifact read failure
      });
  }, []);

  const handleThresholdChange = (ruleId: string, val: number) => {
    setDraftRules((prev) =>
      prev.map((r) => (r.rule_id === ruleId ? { ...r, threshold: val } : r))
    );
    setSavedNotice(false);
  };

  const handleToggleEnabled = (ruleId: string) => {
    setDraftRules((prev) =>
      prev.map((r) => (r.rule_id === ruleId ? { ...r, enabled: !r.enabled } : r))
    );
    setSavedNotice(false);
  };

  const handleSave = async () => {
    await onSaveRules(draftRules);
    setSavedNotice(true);
  };

  const activeFile = artifacts.find((f) => f.path === selectedPath) ?? artifacts[0];

  const handleCopy = () => {
    if (!activeFile) return;
    navigator.clipboard?.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Clinician-Reviewable Threshold Rule Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-display font-bold text-slate-900">
              Clinician-Reviewable Deterministic Rule Table
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Zero machine learning. Thresholds flag conditions for bedside clinical review (RED &gt;
              AMBER &gt; NORMAL).
            </p>
          </div>
          <div className="flex items-center gap-3">
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-700">
                Rules saved &amp; ward re-evaluated
              </span>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSave}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
            >
              Save Rule Thresholds
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-medium">Enabled</th>
                <th className="py-2.5 px-4 font-medium">Rule ID</th>
                <th className="py-2.5 px-4 font-medium">Priority</th>
                <th className="py-2.5 px-4 font-medium">Condition</th>
                <th className="py-2.5 px-4 font-medium">Threshold</th>
                <th className="py-2.5 px-4 font-medium">Clinical Review Wording</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {draftRules.map((rule) => (
                <tr key={rule.rule_id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${rule.rule_id}`}
                      checked={rule.enabled}
                      onChange={() => handleToggleEnabled(rule.rule_id)}
                    />
                  </td>
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                    {rule.rule_id}
                  </td>
                  <td className="py-2.5 px-4 font-semibold whitespace-nowrap">
                    <span className={rule.priority === 'RED' ? 'text-red-700' : 'text-amber-700'}>
                      {rule.priority}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {rule.metric} {rule.operator === 'gte' ? '>=' : '<'}
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="number"
                      step={rule.metric === 'si' || rule.metric === 'msi' || rule.metric === 'skinTemp' ? '0.05' : '1'}
                      aria-label={`Threshold for ${rule.rule_id}`}
                      value={rule.threshold}
                      onChange={(e) => handleThresholdChange(rule.rule_id, Number(e.target.value))}
                      className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white tabular-nums"
                    />
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{rule.clinicalReviewPrompt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ESP32-WROOM-32D Wiring & Pinout Guide */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-display font-semibold text-slate-900">
            ESP32-WROOM-32D Hardware Wiring &amp; Pinout Reference
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-medium">Module</th>
                <th className="py-2.5 px-4 font-medium">Interface</th>
                <th className="py-2.5 px-4 font-medium">ESP32 Pins</th>
                <th className="py-2.5 px-4 font-medium">Clinical &amp; Electrical Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {WIRING_ROWS.map((row) => (
                <tr key={row.module} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    {row.module}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">{row.bus}</td>
                  <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                    {row.pins}
                  </td>
                  <td className="py-3 px-4 text-slate-600">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Firmware & Python Test Suite Browser */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              Modular ESP32 C++ Firmware &amp; Python Test Scripts
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Source files live directly in firmware/ and tests/python/ for PlatformIO, Arduino
              IDE, and CI test benches.
            </p>
          </div>
          {activeFile && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy File'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {artifacts.map((file) => (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-4 py-2.5 text-xs font-mono transition-colors ${
                  activeFile?.path === file.path
                    ? 'bg-blue-50 text-blue-800 font-semibold'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {file.path}
              </button>
            ))}
          </div>
          <div className="lg:col-span-8 bg-slate-950 text-slate-100 p-4 max-h-[420px] overflow-auto">
            <pre className="text-xs font-mono leading-relaxed">
              {activeFile?.content || 'Loading source files...'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
