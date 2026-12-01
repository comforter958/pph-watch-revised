import { useCallback, useEffect, useState } from 'react';
import { TopBar, type AppView } from './components/TopBar';
import { WardSummaryStrip } from './components/WardSummaryStrip';
import { PatientRoster, type RosterFilter } from './components/PatientRoster';
import { PatientDetailView } from './components/PatientDetailView';
import { AlertQueueView } from './components/AlertQueueView';
import { TestVectorLab } from './components/TestVectorLab';
import { RulesAndFirmwareView } from './components/RulesAndFirmwareView';
import type { RawTelemetryInput, RuleConfig, WardStateSnapshot } from './core/types';

export default function App() {
  const [state, setState] = useState<WardStateSnapshot | null>(null);
  const [activeView, setActiveView] = useState<AppView>('ward');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('PT-101');
  const [searchQuery, setSearchQuery] = useState('');
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('ALL');
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as WardStateSnapshot;
      setState(data);
      setErrorMsg(null);
      setSelectedPatientId((prev) =>
        data.patients.some((p) => p.patientId === prev)
          ? prev
          : data.patients[0]?.patientId ?? prev
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Unable to reach local clinic server: ${err.message}`
          : 'Unable to reach local clinic server'
      );
    }
  }, []);

  useEffect(() => {
    fetchState();
    const timer = setInterval(fetchState, 5000);
    return () => clearInterval(timer);
  }, [fetchState]);

  const runMutation = async (url: string, method: string, body?: unknown) => {
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      if (json.state) {
        setState(json.state as WardStateSnapshot);
      } else {
        await fetchState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setIsBusy(false);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string, staffName: string, note: string) => {
    await runMutation(`/api/alerts/${encodeURIComponent(alertId)}/ack`, 'POST', {
      acknowledgedBy: staffName,
      ackNote: note,
    });
  };

  const handleConfirmDelivery = async (alertId: string) => {
    await runMutation(`/api/alerts/${encodeURIComponent(alertId)}/confirm-delivery`, 'POST', {});
  };

  const handleToggleGsm = async () => {
    if (!state) return;
    await runMutation('/api/gsm/status', 'POST', { online: !state.gsmOnline });
  };

  const handleFlushQueue = async () => {
    await runMutation('/api/gsm/flush', 'POST', {});
  };

  const handleInjectVector = async (payload: RawTelemetryInput) => {
    await runMutation('/api/telemetry', 'POST', payload);
    setSelectedPatientId(payload.patientId);
  };

  const handleSaveRules = async (rules: RuleConfig[]) => {
    await runMutation('/api/rules', 'PUT', { rules });
  };

  const handleResetDemo = async () => {
    await runMutation('/api/reset-demo', 'POST', {});
  };

  const unackedCount =
    state?.alerts.filter((a) => a.ackStatus === 'UNACKNOWLEDGED').length ?? 0;
  const pendingSmsCount =
    state?.alerts.filter(
      (a) => a.modemStatus === 'PENDING' || a.modemStatus === 'FAILED_RETRY'
    ).length ?? 0;

  const selectedPatient =
    state?.patients.find((p) => p.patientId === selectedPatientId) ?? state?.patients[0] ?? null;

  const selectedPatientAlerts = selectedPatient
    ? state?.alerts.filter((a) => a.patientId === selectedPatient.patientId) ?? []
    : [];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        unackedCount={unackedCount}
        pendingSmsCount={pendingSmsCount}
        onResetDemo={handleResetDemo}
        isBusy={isBusy}
      />

      {state && (
        <WardSummaryStrip
          patients={state.patients}
          alerts={state.alerts}
          gsmOnline={state.gsmOnline}
          onToggleGsm={handleToggleGsm}
          onFlushQueue={handleFlushQueue}
          isBusy={isBusy}
        />
      )}

      {errorMsg && (
        <div
          role="alert"
          className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4"
        >
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-4">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {!state ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
            <div className="lg:col-span-4 h-[520px] bg-white border border-slate-200 rounded-xl" />
            <div className="lg:col-span-8 h-[520px] bg-white border border-slate-200 rounded-xl" />
          </div>
        ) : activeView === 'ward' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4">
              <PatientRoster
                patients={state.patients}
                selectedPatientId={selectedPatient?.patientId ?? ''}
                onSelectPatient={setSelectedPatientId}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filter={rosterFilter}
                onFilterChange={setRosterFilter}
                serverTime={state.serverTime}
              />
            </div>

            <div className="lg:col-span-8">
              {selectedPatient ? (
                <PatientDetailView
                  patient={selectedPatient}
                  patientAlerts={selectedPatientAlerts}
                  serverTime={state.serverTime}
                  onAcknowledgeAlert={handleAcknowledgeAlert}
                  onJumpToSimulator={(pid) => {
                    setSelectedPatientId(pid);
                    setActiveView('simulator');
                  }}
                  isBusy={isBusy}
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  Select a coded postpartum bed from the roster to inspect vitals and alert history.
                </div>
              )}
            </div>
          </div>
        ) : activeView === 'alerts' ? (
          <AlertQueueView
            alerts={state.alerts}
            gsmOnline={state.gsmOnline}
            onToggleGsm={handleToggleGsm}
            onFlushQueue={handleFlushQueue}
            onConfirmDelivery={handleConfirmDelivery}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            onSelectPatient={(pid) => {
              setSelectedPatientId(pid);
              setActiveView('ward');
            }}
            isBusy={isBusy}
          />
        ) : activeView === 'simulator' ? (
          <TestVectorLab
            patients={state.patients}
            initialPatientId={selectedPatientId}
            onInjectVector={handleInjectVector}
            onJumpToWard={(pid) => {
              setSelectedPatientId(pid);
              setActiveView('ward');
            }}
            isBusy={isBusy}
          />
        ) : (
          <RulesAndFirmwareView
            rules={state.rules}
            onSaveRules={handleSaveRules}
            isBusy={isBusy}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            MaCare Watch · Local Offline Maternity Telemetry Console (72h Postpartum Observation)
          </span>
          <span>
            Clinical Review Aid Only — Threshold flags do not constitute autonomous medical diagnosis
          </span>
        </div>
      </footer>
    </div>
  );
}
