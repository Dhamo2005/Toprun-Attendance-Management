import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  Lock,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react';
import type { EmployeeRow, NavSection, UserRole } from '../types/attendance';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  employees: EmployeeRow[];
  userRole: UserRole;
  onNavigate: (section: NavSection) => void;
  onOpenCalendarSettings: () => void;
  onOpenEmployee: (emp: EmployeeRow) => void;
  onJumpToGridCell: (category: EmployeeRow['category'], empId: string, dayIdx: number) => void;
}

export function CommandPalette({
  open,
  onClose,
  employees,
  userRole,
  onNavigate,
  onOpenCalendarSettings,
  onOpenEmployee,
  onJumpToGridCell,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const commands = useMemo(() => {
    const base: Array<{
      id: string;
      label: string;
      hint: string;
      icon: React.ComponentType<{ className?: string }>;
      run: () => void;
    }> = [
      { id: 'nav-overview', label: 'Go to Dashboard', hint: 'Operations Overview', icon: LayoutDashboard, run: () => onNavigate('overview') },
      { id: 'nav-grid', label: 'Go to Attendance Grid', hint: 'Staff / Contract Matrix', icon: ClipboardList, run: () => onNavigate('staff') },
      { id: 'nav-rotations', label: 'Go to Shift Rotations', hint: 'Monthly Roster & Cycles', icon: CalendarClock, run: () => onNavigate('rotations') },
      { id: 'nav-closing', label: 'Go to Monthly Closing', hint: 'Sign-off & Payroll Export', icon: Lock, run: () => onNavigate('closing') },
      { id: 'nav-analysis', label: 'Go to Workforce Analytics', hint: 'Retention, Hours & OT Trends', icon: BarChart3, run: () => onNavigate('analysis') },
    ];
    if (userRole === 'admin') {
      base.push({ id: 'nav-depts', label: 'Go to Departments', hint: 'Administer Units', icon: Building2, run: () => onNavigate('departments') });
    }
    if (userRole === 'admin' || userRole === 'hr') {
      base.push({ id: 'nav-settings', label: 'Go to Central Settings', hint: 'Shifts, Hours, OT & COFF', icon: Settings, run: () => onNavigate('settings') });
      base.push({ id: 'nav-cal', label: 'Open Calendar & Weekly Offs', hint: 'Settings Tab', icon: Settings, run: onOpenCalendarSettings });
    }
    const q = query.trim().toLowerCase();
    return q ? base.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(q)) : base;
  }, [onNavigate, onOpenCalendarSettings, query, userRole]);

  const matchedEmployees = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees.slice(0, 6);
    return employees
      .filter((e) => `${e.id} ${e.name} ${e.departmentOrContractor}`.toLowerCase().includes(q))
      .slice(0, 10);
  }, [employees, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-start justify-center pt-16 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Quick navigation and search"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-black/10 dark:border-white/15 bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-3.5 py-2.5 border-b border-black/10 dark:border-white/10 flex items-center gap-2.5">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, employee name, ID, or settings..."
            className="flex-1 bg-transparent outline-none text-sm text-slate-900 dark:text-white"
          />
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-3">
          {commands.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Views & Actions
              </div>
              {commands.map((cmd) => {
                const Icon = cmd.icon;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => {
                      cmd.run();
                      onClose();
                    }}
                    className="w-full px-2.5 py-2 rounded-xl hover:bg-[#007AFF]/10 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-[#007AFF]" />
                      <span className="font-medium text-slate-900 dark:text-white">{cmd.label}</span>
                    </div>
                    <span className="text-slate-400">{cmd.hint}</span>
                  </button>
                );
              })}
            </div>
          )}

          {matchedEmployees.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Personnel ({matchedEmployees.length})
              </div>
              {matchedEmployees.map((emp) => (
                <div
                  key={emp.id}
                  className="px-2.5 py-1.5 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.06] flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onOpenEmployee(emp);
                      onClose();
                    }}
                    className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono font-semibold text-slate-500">{emp.id}</span>
                    <span className="font-medium text-slate-900 dark:text-white truncate">{emp.name}</span>
                    <span className="text-slate-400 truncate hidden sm:inline">
                      {emp.departmentOrContractor}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToGridCell(emp.category, emp.id, 0);
                      onClose();
                    }}
                    className="px-2 py-1 rounded-lg border border-black/10 dark:border-white/15 text-[11px] font-medium inline-flex items-center gap-1 hover:border-[#007AFF] cursor-pointer"
                  >
                    <span>Grid</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
