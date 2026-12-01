import React, { useState } from 'react';
import type { TelemetryHistoryPoint } from '../core/types';
import { formatClockTime } from '../utils/formatters';

interface TrendChartProps {
  history: TelemetryHistoryPoint[];
  patientId: string;
}

type ChannelMode = 'hemodynamics' | 'shock_index' | 'oxy_temp';

export const TrendChart: React.FC<TrendChartProps> = ({ history, patientId }) => {
  const [channel, setChannel] = useState<ChannelMode>('hemodynamics');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 240;
  const padL = 46;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  if (history.length === 0) {
    return (
      <div className="h-[240px] flex items-center justify-center border border-slate-200 rounded-lg bg-slate-50 text-sm text-slate-500">
        No historical telemetry recorded yet for {patientId}.
      </div>
    );
  }

  const minTs = history[0].timestamp;
  const maxTs = history[history.length - 1].timestamp;
  const spanTs = Math.max(1, maxTs - minTs);

  const xForIndex = (idx: number, ts: number) => {
    if (history.length === 1) return padL + plotW / 2;
    if (spanTs > 0) return padL + ((ts - minTs) / spanTs) * plotW;
    return padL + (idx / (history.length - 1)) * plotW;
  };

  let yMin = 40;
  let yMax = 180;
  let thresholdLines: Array<{ value: number; label: string; color: string }> = [];

  if (channel === 'hemodynamics') {
    yMin = 40;
    yMax = 180;
    thresholdLines = [
      { value: 160, label: 'SBP 160 RED', color: '#dc2626' },
      { value: 120, label: 'HR 120 RED', color: '#d97706' },
      { value: 90, label: 'SBP 90 RED', color: '#dc2626' },
    ];
  } else if (channel === 'shock_index') {
    yMin = 0.4;
    yMax = 1.8;
    thresholdLines = [
      { value: 1.1, label: 'SI 1.10 RED', color: '#dc2626' },
      { value: 0.9, label: 'SI 0.90 AMBER', color: '#d97706' },
    ];
  } else {
    yMin = 34;
    yMax = 102;
    thresholdLines = [
      { value: 95, label: 'SpO2 95% AMBER', color: '#d97706' },
      { value: 90, label: 'SpO2 90% RED', color: '#dc2626' },
    ];
  }

  const yForValue = (v: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, v));
    return padT + ((yMax - clamped) / (yMax - yMin)) * plotH;
  };

  const buildPolyline = (extractor: (pt: TelemetryHistoryPoint) => number | null) => {
    const segments: string[] = [];
    let current: string[] = [];
    history.forEach((pt, idx) => {
      const val = extractor(pt);
      if (val === null) {
        if (current.length > 0) {
          segments.push(current.join(' '));
          current = [];
        }
      } else {
        current.push(`${xForIndex(idx, pt.timestamp).toFixed(1)},${yForValue(val).toFixed(1)}`);
      }
    });
    if (current.length > 0) segments.push(current.join(' '));
    return segments;
  };

  const hrSegments = channel === 'hemodynamics' ? buildPolyline((p) => p.hr) : [];
  const sbpSegments = channel === 'hemodynamics' ? buildPolyline((p) => p.sbp) : [];
  const siSegments = channel === 'shock_index' ? buildPolyline((p) => p.si) : [];
  const spo2Segments = channel === 'oxy_temp' ? buildPolyline((p) => p.spo2) : [];
  const tempScaledSegments =
    channel === 'oxy_temp'
      ? buildPolyline((p) => (p.skinTemp !== null ? 35 + (p.skinTemp - 34) * 8 : null))
      : [];

  const activePoint = hoverIdx !== null ? history[hoverIdx] : history[history.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Trend plot channel"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'hemodynamics'}
            onClick={() => setChannel('hemodynamics')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              channel === 'hemodynamics'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            HR &amp; Systolic BP
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'shock_index'}
            onClick={() => setChannel('shock_index')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              channel === 'shock_index'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Shock Index (SI)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'oxy_temp'}
            onClick={() => setChannel('oxy_temp')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              channel === 'oxy_temp'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            SpO2 &amp; Skin Temp
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-600">
          <span>Sample: {formatClockTime(activePoint.timestamp)}</span>
          {channel === 'hemodynamics' && (
            <>
              <span className="text-blue-700 font-semibold">
                HR: {activePoint.hr ?? '--'} bpm
              </span>
              <span className="text-slate-900 font-semibold">
                BP: {activePoint.sbp ?? '--'}/{activePoint.dbp ?? '--'} mmHg
              </span>
            </>
          )}
          {channel === 'shock_index' && (
            <span className="text-red-700 font-semibold">
              SI: {activePoint.si !== null ? activePoint.si.toFixed(2) : 'N/A'}
            </span>
          )}
          {channel === 'oxy_temp' && (
            <>
              <span className="text-blue-700 font-semibold">
                SpO2: {activePoint.spo2 ?? '--'}%
              </span>
              <span className="text-amber-700 font-semibold">
                Skin Temp: {activePoint.skinTemp !== null ? `${activePoint.skinTemp.toFixed(1)} °C` : '--'}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="border border-slate-200 rounded-lg bg-white p-2 overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block cursor-crosshair"
          role="img"
          aria-label={`Vital-sign trend chart for ${patientId}`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = yMin + t * (yMax - yMin);
            const y = yForValue(val);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {channel === 'shock_index' ? val.toFixed(1) : Math.round(val)}
                </text>
              </g>
            );
          })}

          {/* Threshold reference lines */}
          {thresholdLines.map((line) => {
            const y = yForValue(line.value);
            return (
              <g key={line.label}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke={line.color}
                  strokeDasharray="4 4"
                  strokeOpacity="0.45"
                  strokeWidth="1.2"
                />
                <text
                  x={width - padR - 4}
                  y={y - 4}
                  textAnchor="end"
                  fill={line.color}
                  className="text-[9px] font-mono font-semibold"
                >
                  {line.label}
                </text>
              </g>
            );
          })}

          {/* Data series polylines */}
          {hrSegments.map((pts, i) => (
            <polyline
              key={`hr-${i}`}
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="2.2"
              points={pts}
            />
          ))}
          {sbpSegments.map((pts, i) => (
            <polyline
              key={`sbp-${i}`}
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.2"
              strokeDasharray="6 3"
              points={pts}
            />
          ))}
          {siSegments.map((pts, i) => (
            <polyline
              key={`si-${i}`}
              fill="none"
              stroke="#dc2626"
              strokeWidth="2.4"
              points={pts}
            />
          ))}
          {spo2Segments.map((pts, i) => (
            <polyline
              key={`spo2-${i}`}
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="2.2"
              points={pts}
            />
          ))}
          {tempScaledSegments.map((pts, i) => (
            <polyline
              key={`temp-${i}`}
              fill="none"
              stroke="#d97706"
              strokeWidth="2.2"
              points={pts}
            />
          ))}

          {/* Interactive hover targets and point markers */}
          {history.map((pt, idx) => {
            const x = xForIndex(idx, pt.timestamp);
            const primaryVal =
              channel === 'hemodynamics'
                ? pt.hr
                : channel === 'shock_index'
                ? pt.si
                : pt.spo2;
            const isHovered = hoverIdx === idx;
            return (
              <g key={`${pt.timestamp}-${idx}`}>
                {isHovered && (
                  <line
                    x1={x}
                    y1={padT}
                    x2={x}
                    y2={height - padB}
                    stroke="#94a3b8"
                    strokeWidth="1"
                  />
                )}
                {primaryVal !== null && (
                  <circle
                    cx={x}
                    cy={yForValue(primaryVal)}
                    r={isHovered ? 5 : 3.2}
                    fill={
                      pt.priority === 'RED'
                        ? '#dc2626'
                        : pt.priority === 'AMBER'
                        ? '#d97706'
                        : '#1d4ed8'
                    }
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                )}
                {channel === 'hemodynamics' && pt.sbp !== null && (
                  <circle
                    cx={x}
                    cy={yForValue(pt.sbp)}
                    r={isHovered ? 4.5 : 3}
                    fill="#0f172a"
                    stroke="#ffffff"
                    strokeWidth="1.2"
                  />
                )}
                <rect
                  x={x - plotW / Math.max(history.length * 2, 12)}
                  y={padT}
                  width={plotW / Math.max(history.length, 6)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
                <text
                  x={x}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-slate-400 text-[9px] font-mono"
                >
                  {idx === 0 || idx === history.length - 1 || idx === Math.floor(history.length / 2)
                    ? new Date(pt.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
