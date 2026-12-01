import React from 'react';

export type AppView = 'ward' | 'alerts' | 'simulator' | 'rules';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  unackedCount: number;
  pendingSmsCount: number;
  onResetDemo: () => void;
  isBusy: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onNavigate,
  unackedCount,
  pendingSmsCount,
  onResetDemo,
  isBusy,
}) => {
  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'ward', label: 'Ward Monitor' },
    {
      id: 'alerts',
      label:
        unackedCount > 0 || pendingSmsCount > 0
          ? `Alert Queue (${unackedCount + pendingSmsCount})`
          : 'Alert Queue',
    },
    { id: 'simulator', label: 'Test Vector Lab' },
    { id: 'rules', label: 'Rules & Firmware' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={() => onNavigate('ward')}
          className="text-base sm:text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          MaCare Watch
        </button>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-4 sm:gap-7 overflow-x-auto"
        >
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  active
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onResetDemo}
            disabled={isBusy}
            className="px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            Reset Ward Baseline
          </button>
        </div>
      </div>
    </header>
  );
};
