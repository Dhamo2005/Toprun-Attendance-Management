import React, { useMemo, useRef, useState, useEffect } from 'react';
import { AlertCircle, AlertTriangle, Bell, Info, X } from 'lucide-react';
import type { ValidationAlert, ValidationSeverity } from '../engines/validationEngine';
import type { Category } from '../types/attendance';

interface AlertsNotificationPopoverProps {
  alerts: ValidationAlert[];
  onJumpToCell: (category: Category, empId: string, dayIdx: number) => void;
}

export function AlertsNotificationPopover({
  alerts,
  onJumpToCell,
}: AlertsNotificationPopoverProps) {
  const [open, setOpen] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | ValidationSeverity>('all');
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const urgentCount = useMemo(
    () => alerts.filter((a) => a.severity === 'error' || a.severity === 'warning').length,
    [alerts]
  );

  const visibleAlerts = useMemo(
    () =>
      severityFilter === 'all'
        ? alerts
        : alerts.filter((a) => a.severity === severityFilter),
    [alerts, severityFilter]
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Validation alerts (${urgentCount} important)`}
        title="Validation & Approval Alerts"
        className="relative h-8 w-8 inline-flex items-center justify-center rounded-lg border border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-800/70 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-slate-700 dark:text-slate-200 cursor-pointer transition-all"
      >
        <Bell className="w-4 h-4" />
        {urgentCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
            {urgentCount > 99 ? '99+' : urgentCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px] sm:hidden"
          />
          <div className="fixed inset-x-2 top-14 sm:inset-auto sm:absolute sm:right-0 sm:mt-2 sm:w-96 rounded-2xl border border-black/10 dark:border-white/15 bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl shadow-2xl z-50 overflow-hidden text-xs max-h-[82dvh] flex flex-col antialiased">
          <div className="px-3.5 py-2.5 border-b border-black/10 dark:border-white/10 flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-white">
              Validation Alerts ({alerts.length})
            </span>
            <button type="button" onClick={() => setOpen(false)} className="cursor-pointer text-slate-400 hover:text-slate-700">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-3 py-1.5 border-b border-black/[0.06] dark:border-white/10 flex items-center gap-1 bg-slate-50/70 dark:bg-slate-950/50">
            {(['all', 'error', 'warning', 'info'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-2 py-0.5 rounded-md capitalize font-medium cursor-pointer ${
                  severityFilter === sev
                    ? 'bg-[#007AFF] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-black/5'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/10">
            {visibleAlerts.length === 0 ? (
              <div className="p-6 text-center text-slate-500">
                No {severityFilter === 'all' ? '' : severityFilter} validation alerts right now.
              </div>
            ) : (
              visibleAlerts.slice(0, 50).map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => {
                    onJumpToCell(alert.category, alert.empId, alert.dayIdx ?? 0);
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] flex items-start gap-2.5 cursor-pointer"
                >
                  {alert.severity === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : alert.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  ) : (
                    <Info className="w-4 h-4 text-[#007AFF] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {alert.title}
                      </span>
                      {alert.dateLabel && (
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {alert.dateLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
                      {alert.empId} · {alert.empName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {alert.detail}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
        </>
      )}
    </div>
  );
}
