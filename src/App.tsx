import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  UserCog,
  X,
} from 'lucide-react';
import { AddEmployeeModal } from './components/AddEmployeeModal';
import { AlertsNotificationPopover } from './components/AlertsNotificationPopover';
import { AttendanceGrid } from './components/AttendanceGrid';
import { AuthScreen } from './components/AuthScreen';
import { MonthlyClosingView } from './components/closing/MonthlyClosingView';
import { CommandPalette } from './components/CommandPalette';
import { DepartmentManagementView } from './components/DepartmentManagementView';
import { EmployeeAvatar } from './components/EmployeeAvatar';
import { EmployeeProfileDrawer } from './components/EmployeeProfileDrawer';
import { OperationsOverview } from './components/OperationsOverview';
import { ProfileManagementView } from './components/ProfileManagementView';
import {
  ClAnalysisView,
  FamilyGroupView,
  OverallSummaryView,
} from './components/ReportsAndSettings';
import { ShiftRotationView } from './components/rotations/ShiftRotationView';
import { CentralSettingsHub, type SettingsTabId } from './components/settings/CentralSettingsHub';
import {
  DEFAULT_FILTER_STATE,
  isEmployeeInPeriod,
  MONTH_NAMES,
} from './data/seedDecember2026';
import { getCellShiftDetails } from './engines/attendanceParser';
import { resolveDayCalendar } from './engines/calendarEngine';
import { runPeriodValidations } from './engines/validationEngine';
import { calculateMonthlyWorkingHours } from './engines/workingHoursEngine';
import { clearCachedSnapshots, useCentralSync } from './hooks/useCentralSync';
import type {
  Category,
  EmployeeRow,
  FilterState,
  NavSection,
  SavedView,
  UserAccount,
  UserRole,
} from './types/attendance';

type SidebarNavId =
  | 'overview'
  | 'grid'
  | 'rotations'
  | 'closing'
  | 'overall'
  | 'family'
  | 'analysis'
  | 'departments'
  | 'users'
  | 'settings';

interface SidebarItemConfig {
  id: SidebarNavId;
  label: string;
  adminLabel?: string;
  target: NavSection;
  roles: UserRole[];
  icon: React.ComponentType<{ className?: string }>;
}

const SIDEBAR_ITEMS: SidebarItemConfig[] = [
  {
    id: 'overview',
    label: 'Dashboard',
    target: 'overview',
    roles: ['admin', 'hr', 'supervisor', 'viewer'],
    icon: LayoutDashboard,
  },
  {
    id: 'grid',
    label: 'Grid',
    target: 'staff',
    roles: ['admin', 'hr', 'supervisor', 'viewer'],
    icon: ClipboardList,
  },
  {
    id: 'rotations',
    label: 'Rotations',
    target: 'rotations',
    roles: ['admin', 'hr', 'supervisor', 'viewer'],
    icon: CalendarClock,
  },
  {
    id: 'closing',
    label: 'Closing',
    target: 'closing',
    roles: ['admin', 'hr', 'supervisor'],
    icon: FileCheck2,
  },
  {
    id: 'analysis',
    label: 'Analysis',
    target: 'analysis',
    roles: ['admin', 'hr', 'supervisor', 'viewer'],
    icon: BarChart3,
  },
  {
    id: 'departments',
    label: 'Depts',
    target: 'departments',
    roles: ['admin'],
    icon: Building2,
  },
  {
    id: 'users',
    label: 'Profile',
    adminLabel: 'Users',
    target: 'users',
    roles: ['admin', 'hr', 'supervisor', 'viewer'],
    icon: UserCog,
  },
  {
    id: 'settings',
    label: 'Settings',
    target: 'settings',
    roles: ['admin', 'hr'],
    icon: SettingsIcon,
  },
];

const ROLE_TITLE: Record<UserRole, string> = {
  admin: 'Admin',
  hr: 'HR Manager',
  supervisor: 'Supervisor',
  viewer: 'Viewer',
};

interface AuthState {
  token: string;
  user: UserAccount;
  stayLoggedIn: boolean;
  loginTime: number;
  lastActiveTime: number;
  expiresAt: number;
}

const SESSION_STORAGE_KEY = 'att-auth-session-v1';
const LOCAL_STORAGE_KEY = 'att-stay-logged-in-session-v1';
const NORMAL_SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour for normal sessions
const STAY_LOGGED_IN_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours for stay logged in

function loadStoredSession(): AuthState | null {
  try {
    const now = Date.now();
    // 1. Check persistent localStorage first for Stay Logged In users
    const localRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (localRaw) {
      const parsed = JSON.parse(localRaw) as AuthState;
      if (parsed?.token && parsed?.user?.id && parsed.stayLoggedIn) {
        const lastActive = parsed.lastActiveTime || parsed.loginTime || 0;
        // Inactive for more than 24h?
        if (now - lastActive > STAY_LOGGED_IN_TIMEOUT_MS || (parsed.expiresAt && now > parsed.expiresAt)) {
          localStorage.removeItem(LOCAL_STORAGE_KEY);
        } else {
          // Valid active session: refresh sliding window
          parsed.lastActiveTime = now;
          parsed.expiresAt = now + STAY_LOGGED_IN_TIMEOUT_MS;
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(parsed));
          } catch {
            // Ignore storage quota
          }
          return parsed;
        }
      } else {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      }
    }

    // 2. Check sessionStorage for normal 1-hour sessions
    const sessionRaw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw) as AuthState;
      if (parsed?.token && parsed?.user?.id) {
        const loginTime = parsed.loginTime || 0;
        const lastActive = parsed.lastActiveTime || loginTime;
        // Normal session: expires within 1 hour of login or 1 hour of inactivity
        if (
          now - loginTime > NORMAL_SESSION_TIMEOUT_MS ||
          now - lastActive > NORMAL_SESSION_TIMEOUT_MS ||
          (parsed.expiresAt && now > parsed.expiresAt)
        ) {
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
        } else {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return null;
}

function saveStoredSession(next: AuthState | null) {
  try {
    if (!next) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    } else if (next.stayLoggedIn) {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();

  const [auth, setAuth] = useState<AuthState | null>(loadStoredSession);

  const [section, setSection] = useState<NavSection>(() => {
    const path = window.location.pathname.replace('/', '');
    const validSections: NavSection[] = ['overview', 'staff', 'cl', 'all', 'rotations', 'closing', 'overall', 'family', 'analysis', 'departments', 'users', 'settings'];
    if (validSections.includes(path as NavSection)) {
      return path as NavSection;
    }
    return 'overview';
  });

  useEffect(() => {
    const path = location.pathname.replace('/', '') as NavSection;
    const validSections: NavSection[] = ['overview', 'staff', 'cl', 'all', 'rotations', 'closing', 'overall', 'family', 'analysis', 'departments', 'users', 'settings'];
    if (validSections.includes(path) && path !== section) {
      setSection(path);
    }
  }, [location.pathname, section]);

  const [lastGridScope, setLastGridScope] = useState<'staff' | 'cl' | 'all'>('staff');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTER_STATE);
  const [focusedTarget, setFocusedTarget] = useState<{ empId: string; dayIdx: number } | null>(null);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [overviewDeptFilter, setOverviewDeptFilter] = useState<string>('ALL');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [initialSettingsTab, setInitialSettingsTab] = useState<SettingsTabId>('shifts');

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const handleUnauthorized = useCallback(() => {
    saveStoredSession(null);
    clearCachedSnapshots();
    setAuth(null);
    setSelectedEmployeeId(null);
    setShowAddModal(false);
    setSection('overview');
  }, []);

  const handleAuthenticated = useCallback(
    (token: string, user: UserAccount, stayLoggedIn: boolean, expiresAt?: number) => {
      const now = Date.now();
      const ttl = stayLoggedIn ? STAY_LOGGED_IN_TIMEOUT_MS : NORMAL_SESSION_TIMEOUT_MS;
      const next: AuthState = {
        token,
        user,
        stayLoggedIn,
        loginTime: now,
        lastActiveTime: now,
        expiresAt: expiresAt || now + ttl,
      };
      saveStoredSession(next);
      setAuth(next);
      setSection('overview');
    },
    []
  );

  const handleLogout = useCallback(async () => {
    const token = auth?.token;
    saveStoredSession(null);
    clearCachedSnapshots();
    setAuth(null);
    setSelectedEmployeeId(null);
    setShowAddModal(false);
    setMobileMenuOpen(false);
    setSection('overview');
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
  }, [auth?.token]);

  // Session activity tracking & auto-logout enforcement
  useEffect(() => {
    if (!auth) return;

    let lastReportedActivity = Date.now();

    const handleUserActivity = () => {
      const now = Date.now();
      // Throttle storage updates to at most once every 15 seconds
      if (now - lastReportedActivity < 15000) return;
      lastReportedActivity = now;

      if (auth.stayLoggedIn) {
        // "It should stay for 24 hours and continues if in active" -> slide 24h window
        const updated: AuthState = {
          ...auth,
          lastActiveTime: now,
          expiresAt: now + STAY_LOGGED_IN_TIMEOUT_MS,
        };
        saveStoredSession(updated);
      } else {
        // Normal session: record activity, 1-hour total lifetime
        const updated: AuthState = {
          ...auth,
          lastActiveTime: now,
        };
        saveStoredSession(updated);
      }
    };

    const activityEvents = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    activityEvents.forEach((evt) =>
      window.addEventListener(evt, handleUserActivity, { passive: true })
    );

    // Periodic check every 10 seconds for session timeout
    const intervalId = setInterval(() => {
      const now = Date.now();
      if (auth.stayLoggedIn) {
        // Auto-logout if inactive for 24 hours or past absolute expiresAt
        const lastActive = auth.lastActiveTime || auth.loginTime;
        if (now - lastActive >= STAY_LOGGED_IN_TIMEOUT_MS || (auth.expiresAt && now >= auth.expiresAt)) {
          handleLogout();
        }
      } else {
        // "In normal it should logout within one hour"
        const loginTime = auth.loginTime;
        const lastActive = auth.lastActiveTime || loginTime;
        if (
          now - loginTime >= NORMAL_SESSION_TIMEOUT_MS ||
          now - lastActive >= NORMAL_SESSION_TIMEOUT_MS ||
          (auth.expiresAt && now >= auth.expiresAt)
        ) {
          handleLogout();
        }
      }
    }, 10000);

    return () => {
      activityEvents.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
      clearInterval(intervalId);
    };
  }, [auth, handleLogout]);

  // Re-verify persisted session against server in background (0ms non-blocking mount)
  useEffect(() => {
    const token = auth?.token;
    if (!token) return;
    let cancelled = false;
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          handleUnauthorized();
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { user?: UserAccount };
          if (data.user) {
            const refreshed: AuthState = {
              ...auth,
              token,
              user: data.user,
              lastActiveTime: Date.now(),
            };
            saveStoredSession(refreshed);
            setAuth(refreshed);
          }
        }
      })
      .catch(() => {
        // Offline / transient network error; WebSocket reconnect handles validation
      });
    return () => {
      cancelled = true;
    };
  }, [auth?.token, handleUnauthorized]);

  const {
    snapshot,
    activePeriodData,
    selectPeriod,
    operators,
    status,
    offlineQueue,
    flashKeys,
    conflictKeys,
    syncError,
    clearSyncError,
    queueCellEdits,
    addEmployee,
    bulkImportEmployees,
    bulkEmployeeAction,
    updateEmployee,
    deleteEmployee,
    createDepartment,
    updateDepartment,
    deleteDepartment,
    updateManpower,
    saveView,
    deleteView,
    togglePeriodLock,
    resetWorkspace,
    forceResync,
    addOtRecord,
    updateOtRecord,
    deleteOtRecord,
    approveOtRecord,
    updateSettings,
    addLeaveRecord,
    deleteLeaveRecord,
    addCoffAdjustment,
    saveRotationGroups,
    generateMonthlyRoster,
    overrideRosterShift,
    updateClosingWorkflow,
  } = useCentralSync(auth?.token ?? null, auth?.user ?? null, section, handleUnauthorized);

  const userRole: UserRole = auth?.user.role ?? 'viewer';

  const allowedNavItems = useMemo(
    () => SIDEBAR_ITEMS.filter((item) => item.roles.includes(userRole)),
    [userRole]
  );

  const periodOtRecords = useMemo(
    () => snapshot.otRecords[activePeriodData.periodKey] ?? [],
    [activePeriodData.periodKey, snapshot.otRecords]
  );

  const periodRosters = useMemo(
    () => snapshot.rosters[activePeriodData.periodKey] ?? [],
    [activePeriodData.periodKey, snapshot.rosters]
  );

  const activeClosing = snapshot.closings[activePeriodData.periodKey];

  const periodAlerts = useMemo(
    () =>
      runPeriodValidations({
        period: activePeriodData,
        employees: snapshot.employees,
        otRecords: periodOtRecords,
        leaveRecords: snapshot.leaveRecords,
        rosters: periodRosters,
        settings: snapshot.settings,
      }),
    [
      activePeriodData,
      periodOtRecords,
      periodRosters,
      snapshot.employees,
      snapshot.leaveRecords,
      snapshot.settings,
    ]
  );

  // Ensure active section is always permitted for the signed-in role
  useEffect(() => {
    if (!auth) return;
    const isGrid = section === 'staff' || section === 'cl' || section === 'all';
    if (section === 'overall' || section === 'family') return;
    const currentId: SidebarNavId = isGrid ? 'grid' : section;
    if (!allowedNavItems.some((item) => item.id === currentId)) {
      setSection('overview');
    }
  }, [allowedNavItems, auth, section]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (section === 'staff' || section === 'cl' || section === 'all') {
          e.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [section]);

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  const navigateTo = (next: NavSection) => {
    if (next === 'staff' || next === 'cl' || next === 'all') {
      setLastGridScope(next);
    }
    setSection(next);
    setMobileMenuOpen(false);
    navigate(`/${next}`);
  };

  const baseEmployees = useMemo(() => {
    if (section === 'staff') return snapshot.employees.filter((e) => e.category === 'STAFF');
    if (section === 'cl') return snapshot.employees.filter((e) => e.category === 'CL');
    return snapshot.employees;
  }, [section, snapshot.employees]);

  const contractors = useMemo(() => {
    const names = new Set(baseEmployees.map((e) => e.departmentOrContractor));
    for (const d of snapshot.departments) {
      if (!d.isActive) continue;
      if (section === 'cl' && d.type !== 'contractor') continue;
      if (section === 'staff' && d.type !== 'department') continue;
      names.add(d.name);
    }
    return Array.from(names).sort();
  }, [baseEmployees, section, snapshot.departments]);

  const supervisors = useMemo(
    () =>
      Array.from(
        new Set(baseEmployees.map((e) => e.supervisor).filter((s): s is string => Boolean(s)))
      ).sort(),
    [baseEmployees]
  );

  const filteredEmployees = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const safeDayIdx = Math.min(filters.statusDay, activePeriodData.daysInMonth) - 1;
    const list = baseEmployees.filter((emp) => {
      if (filters.rosterStanding === 'active_in_period') {
        if (!isEmployeeInPeriod(emp, activePeriodData.year, activePeriodData.month)) return false;
      } else if (filters.rosterStanding === 'hold') {
        if (emp.status !== 'hold') return false;
      } else if (filters.rosterStanding === 'exited') {
        if (emp.status !== 'resigned' && emp.status !== 'terminated') return false;
      }

      if (q) {
        const hay = `${emp.id} ${emp.name} ${emp.departmentOrContractor} ${emp.supervisor ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.contractor !== 'ALL' && emp.departmentOrContractor !== filters.contractor) {
        return false;
      }
      if (filters.supervisor !== 'ALL' && (emp.supervisor ?? '') !== filters.supervisor) {
        return false;
      }

      const row = activePeriodData.cells[emp.id] ?? [];
      const dayRec = row[safeDayIdx];
      const dayCode = dayRec?.code ?? '';
      const dayShifts = getCellShiftDetails(dayRec);
      const hasLeave = snapshot.leaveRecords.some(
        (l) =>
          l.periodKey === activePeriodData.periodKey &&
          l.empId === emp.id &&
          l.dayIdx === safeDayIdx
      );
      const calInfo = resolveDayCalendar(
        activePeriodData.year,
        activePeriodData.month,
        safeDayIdx + 1,
        snapshot.settings,
        { employee: emp, legacyHolidays: activePeriodData.holidays }
      );

      switch (filters.statusFilter) {
        case 'present':
          if (dayShifts.length === 0) return false;
          break;
        case 'leave':
          if (!hasLeave) return false;
          break;
        case 'off':
          if (!calInfo.isNonWorkingDay) return false;
          break;
        case 'unmarked':
          if (dayCode !== '' || hasLeave) return false;
          break;
        case 'ot': {
          const hasOt = periodOtRecords.some(
            (o) => o.empId === emp.id && o.status !== 'rejected' && o.totalHours > 0
          );
          if (!hasOt) return false;
          break;
        }
        case 'missing_ot': {
          const hasPendingOt = periodOtRecords.some(
            (o) => o.empId === emp.id && o.status === 'pending'
          );
          if (!hasPendingOt) return false;
          break;
        }
        default:
          break;
      }
      return true;
    });

    const metricsOf = (emp: EmployeeRow) => {
      const row = activePeriodData.cells[emp.id] ?? [];
      const present = row.filter((rec) => getCellShiftDetails(rec).length > 0).length;
      const leave = snapshot.leaveRecords
        .filter((l) => l.periodKey === activePeriodData.periodKey && l.empId === emp.id)
        .reduce((acc, l) => acc + (l.duration === 'half' ? 0.5 : 1), 0);
      const ot = periodOtRecords
        .filter((o) => o.empId === emp.id && o.status !== 'rejected')
        .reduce((acc, o) => acc + o.totalHours, 0);
      const hours =
        filters.sortBy === 'hours_desc'
          ? calculateMonthlyWorkingHours(
              emp,
              row,
              activePeriodData.year,
              activePeriodData.month,
              activePeriodData.daysInMonth,
              snapshot.settings,
              activePeriodData.holidays
            ).netActualWorkingHours
          : 0;
      return { present, leave, ot, hours };
    };

    if (filters.sortBy === 'id') return [...list].sort((a, b) => a.id.localeCompare(b.id));
    if (filters.sortBy === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (filters.sortBy === 'present_desc') {
      return [...list].sort((a, b) => metricsOf(b).present - metricsOf(a).present);
    }
    if (filters.sortBy === 'ot_desc') {
      return [...list].sort((a, b) => metricsOf(b).ot - metricsOf(a).ot);
    }
    if (filters.sortBy === 'hours_desc') {
      return [...list].sort((a, b) => metricsOf(b).hours - metricsOf(a).hours);
    }
    if (filters.sortBy === 'leave_desc') {
      return [...list].sort((a, b) => metricsOf(b).leave - metricsOf(a).leave);
    }
    return list;
  }, [
    activePeriodData,
    baseEmployees,
    filters,
    periodOtRecords,
    snapshot.leaveRecords,
    snapshot.settings,
  ]);

  const handleJumpToCell = (category: Category, empId: string, dayIdx: number) => {
    const scope = category === 'CL' ? 'cl' : category === 'STAFF' ? 'staff' : 'all';
    navigateTo(scope);
    setFilters(DEFAULT_FILTER_STATE);
    setFocusedTarget({ empId, dayIdx });
  };

  const handleApplySavedView = (view: SavedView) => {
    navigateTo(view.section);
    setFilters(view.filters);
  };

  const handleSaveView = (name: string) => {
    if (!auth) return;
    void saveView({
      id: `view-${Date.now()}`,
      name,
      section,
      filters,
      createdBy: auth.user.displayName,
      updatedAt: new Date().toISOString(),
    });
  };

  const selectedEmployee = useMemo(
    () => snapshot.employees.find((e) => e.id === selectedEmployeeId) ?? null,
    [selectedEmployeeId, snapshot.employees]
  );

  // Strict Authentication Gate: nothing renders before sign-in
  if (!auth) {
    return <AuthScreen onAuthenticated={handleAuthenticated} dark={dark} onToggleTheme={toggleTheme} />;
  }

  const isGridSection = section === 'staff' || section === 'cl' || section === 'all';
  const activeSidebarId: SidebarNavId = isGridSection ? 'grid' : section;

  const syncLabel =
    status === 'saving'
      ? 'Saving...'
      : status === 'offline'
      ? `Offline (${offlineQueue.length} queued)`
      : status === 'reconnecting'
      ? 'Reconnecting...'
      : status === 'connecting'
      ? 'Connecting...'
      : `Live · rev #${snapshot.revision}`;

  const syncDotClass =
    status === 'offline'
      ? 'bg-rose-500'
      : status === 'saving' || status === 'reconnecting' || status === 'connecting'
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  const canEdit = userRole !== 'viewer';
  const canEditManpower = canEdit && (!activePeriodData.locked || userRole === 'admin');
  const yearChoices = [2022, 2023, 2024, 2025, 2026, 2027, 2028];

  const activeNavConfig = allowedNavItems.find((i) => i.id === activeSidebarId);
  const activePageTitle = isGridSection
    ? 'Attendance Grid'
    : section === 'overall'
    ? 'Overall Matrix'
    : section === 'family'
    ? 'Manpower Plan'
    : userRole === 'admin' && activeNavConfig?.adminLabel
    ? activeNavConfig.adminLabel
    : activeNavConfig?.label ?? 'Dashboard';

  const openCalendarSettings = () => {
    if (userRole === 'admin' || userRole === 'hr') {
      setInitialSettingsTab('calendar');
      navigateTo('settings');
    }
  };

  const renderSidebarBody = (compact: boolean, showMobileClose: boolean) => (
    <div className="h-full flex flex-col justify-between bg-slate-900 text-slate-100 select-none">
      <div className="p-3 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
          {!compact && (
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-white truncate">
                Workforce Attendance
              </div>
              <div className="text-[11px] text-slate-400 truncate mt-0.5">
                {activePeriodData.label} · {snapshot.departments.filter((d) => d.isActive).length} depts · {snapshot.employees.length} staff
              </div>
            </div>
          )}
          {showMobileClose ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation drawer"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
              title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer mx-auto"
            >
              {compact ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        <nav aria-label="Primary navigation" className="flex flex-col gap-1">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeSidebarId === item.id;
            const targetSection = item.id === 'grid' ? lastGridScope : item.target;
            const label = userRole === 'admin' && item.adminLabel ? item.adminLabel : item.label;
            return (
              <button
                key={item.id}
                type="button"
                title={compact ? label : undefined}
                onClick={() => navigateTo(targetSection)}
                className={`w-full ${
                  compact ? 'justify-center px-2' : 'px-3'
                } py-2.5 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!compact && <span>{label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Authenticated Account Card + Logout */}
      <div className="p-3 border-t border-slate-800 flex flex-col gap-2.5 text-xs">
        {!compact ? (
          <>
            <button
              type="button"
              onClick={() => navigateTo('users')}
              className="w-full p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
            >
              <EmployeeAvatar name={auth.user.displayName} photoUrl={auth.user.photoUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-white truncate">{auth.user.displayName}</div>
                <div className="text-[11px] text-blue-300 flex items-center gap-1 truncate">
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span>{ROLE_TITLE[auth.user.role]}</span>
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full h-8 px-2.5 rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 font-medium cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              title={`${auth.user.displayName} (${ROLE_TITLE[auth.user.role]})`}
              onClick={() => navigateTo('users')}
              className="cursor-pointer"
            >
              <EmployeeAvatar name={auth.user.displayName} photoUrl={auth.user.photoUrl} size="sm" />
            </button>
            <button
              type="button"
              title="Sign Out"
              aria-label="Sign Out"
              onClick={() => void handleLogout()}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`${
        isGridSection
          ? 'h-[100dvh] overflow-hidden'
          : 'min-h-screen md:h-screen md:overflow-hidden'
      } flex bg-[#F4F6FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100`}
    >
      {/* Persistent Collapsible Left Sidebar (>= md) */}
      <aside
        className={`hidden md:flex flex-col border-r border-slate-800 shrink-0 transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-56'
        }`}
      >
        {renderSidebarBody(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Left Sidebar (< md) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-slate-950/60 flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside className="w-64 h-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Tier 1 — Slim Context & Primary Actions (h-11) */}
        <header className="h-11 border-b border-black/10 dark:border-white/10 bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl backdrop-saturate-150 px-2.5 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer shrink-0 touch-manipulation"
            >
              <Menu className="w-4 h-4" />
            </button>

            <h1 className="text-[13px] sm:text-[14px] font-semibold tracking-tight text-slate-900 dark:text-white truncate">
              {activePageTitle}
            </h1>



            {/* Compact Month / Year Pills */}
            <div
              className="inline-flex items-center gap-0.5 rounded-lg border border-black/[0.07] dark:border-white/10 bg-black/[0.04] dark:bg-white/[0.07] px-1.5 h-7 text-[12px] shrink-0"
              title="Switch active attendance month & year"
            >
              {activePeriodData.locked && (
                <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0 mr-0.5" />
              )}
              <select
                aria-label="Attendance Month"
                value={activePeriodData.month}
                onChange={(e) => void selectPeriod(activePeriodData.year, Number(e.target.value))}
                className="bg-transparent font-medium text-slate-800 dark:text-slate-100 outline-none cursor-pointer pr-0.5 focus-visible:ring-2 focus-visible:ring-[#007AFF] rounded"
              >
                {MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx + 1} className="bg-white dark:bg-slate-900">
                    {mName.slice(0, 3)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Attendance Year"
                value={activePeriodData.year}
                onChange={(e) => void selectPeriod(Number(e.target.value), activePeriodData.month)}
                className="bg-transparent font-mono font-semibold text-slate-800 dark:text-slate-100 outline-none cursor-pointer tabular-nums focus-visible:ring-2 focus-visible:ring-[#007AFF] rounded"
              >
                {yearChoices.map((yr) => (
                  <option key={yr} value={yr} className="bg-white dark:bg-slate-900">
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open quick command palette"
              title="Quick Jump (Ctrl+K)"
              className="h-8 px-2 inline-flex items-center gap-1.5 text-[12px] font-medium rounded-lg border border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-800/70 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer transition-all duration-150 touch-manipulation"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <kbd className="hidden lg:inline px-1 py-0.5 text-[10px] font-mono rounded bg-black/[0.05] dark:bg-white/10 text-slate-500 dark:text-slate-300">
                Ctrl+K
              </kbd>
            </button>
            <AlertsNotificationPopover
              alerts={periodAlerts}
              onJumpToCell={handleJumpToCell}
            />
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                aria-label="Add or import employee"
                title="Add or import employee"
                className="h-8 w-8 sm:w-auto sm:px-2.5 inline-flex items-center justify-center gap-1 text-[12px] font-semibold rounded-lg bg-[#007AFF] text-white hover:bg-[#0066D6] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] whitespace-nowrap shrink-0 cursor-pointer shadow-xs transition-all duration-150 touch-manipulation"
              >
                <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="hidden sm:inline">Import</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateTo('users')}
              title={`${auth.user.displayName} (${ROLE_TITLE[auth.user.role]})`}
              aria-label="Open my profile"
              className="h-8 pl-1 pr-1.5 lg:pr-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium rounded-lg border border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-800/70 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] whitespace-nowrap shrink-0 cursor-pointer transition-all duration-150 touch-manipulation"
            >
              <EmployeeAvatar name={auth.user.displayName} photoUrl={auth.user.photoUrl} size="xs" />
              <span className="hidden lg:inline max-w-[112px] truncate text-slate-800 dark:text-slate-100">
                {auth.user.displayName}
              </span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-800/70 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-slate-700 dark:text-slate-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] shrink-0 cursor-pointer transition-all duration-150 touch-manipulation"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Logout"
              title="Logout"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-800/70 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-300 text-slate-700 dark:text-slate-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] shrink-0 cursor-pointer transition-all duration-150 touch-manipulation"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main
          className={
            isGridSection
              ? 'flex-1 flex flex-col min-h-0 overflow-hidden'
              : 'flex-1 flex flex-col min-h-0 p-3 sm:p-4 lg:p-5 gap-3 overflow-y-auto md:overflow-hidden'
          }
        >
          {syncError && (
            <div
              role="alert"
              className={`${
                isGridSection ? 'mx-2.5 sm:mx-4 mt-2' : ''
              } px-4 py-2 text-xs font-medium text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 rounded-lg flex items-center justify-between gap-4 shrink-0`}
            >
              <span>{syncError}</span>
              <button type="button" onClick={clearSyncError} className="underline cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {section === 'overview' && (
            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
              <OperationsOverview
                period={activePeriodData}
                employees={snapshot.employees}
                departments={snapshot.departments}
                departmentFilter={overviewDeptFilter}
                onChangeDepartmentFilter={setOverviewDeptFilter}
                onManageDepartments={userRole === 'admin' ? () => navigateTo('departments') : undefined}
                onNavigateClosing={
                  userRole === 'admin' || userRole === 'hr' || userRole === 'supervisor'
                    ? () => navigateTo('closing')
                    : undefined
                }
                onNavigateRotations={() => navigateTo('rotations')}
                auditLog={snapshot.auditLog}
                operatorRole={userRole}
                settings={snapshot.settings}
                otRecords={periodOtRecords}
                leaveRecords={snapshot.leaveRecords}
                rosters={periodRosters}
                onApproveOt={approveOtRecord}
                onOpenEmployee={(emp: EmployeeRow) => setSelectedEmployeeId(emp.id)}
                onOpenAddEmployee={() => setShowAddModal(true)}
                onModerateStatus={(empId, statusVal) => void updateEmployee(empId, { status: statusVal })}
                onDeleteEmployee={(empId) => void deleteEmployee(empId)}
                onBulkAction={bulkEmployeeAction}
                onJumpToCell={handleJumpToCell}
              />
            </div>
          )}

          {isGridSection && (
            <AttendanceGrid
              section={section}
              onChangeScope={(nextScope) => navigateTo(nextScope)}
              period={activePeriodData}
              employees={filteredEmployees}
              totalCount={baseEmployees.length}
              filters={filters}
              onChangeFilters={setFilters}
              contractors={contractors}
              supervisors={supervisors}
              savedViews={snapshot.savedViews}
              onApplyView={handleApplySavedView}
              onSaveView={handleSaveView}
              onDeleteView={(id) => void deleteView(id)}
              searchInputRef={searchInputRef}
              operatorRole={userRole}
              settings={snapshot.settings}
              otRecords={periodOtRecords}
              leaveRecords={snapshot.leaveRecords}
              coffLedger={snapshot.coffLedger}
              rosters={periodRosters}
              flashKeys={flashKeys}
              conflictKeys={conflictKeys}
              focusedTarget={focusedTarget}
              onClearFocusedTarget={() => setFocusedTarget(null)}
              onCommitEdits={queueCellEdits}
              onAddOt={addOtRecord}
              onUpdateOt={updateOtRecord}
              onDeleteOt={deleteOtRecord}
              onApproveOt={approveOtRecord}
              onOpenEmployee={(emp) => setSelectedEmployeeId(emp.id)}
              onOpenCalendarSettings={
                userRole === 'admin' || userRole === 'hr' ? openCalendarSettings : undefined
              }
            />
          )}

          {section === 'rotations' && (
            <ShiftRotationView
              period={activePeriodData}
              employees={snapshot.employees}
              departments={snapshot.departments}
              rotationGroups={snapshot.rotationGroups}
              rosters={periodRosters}
              operatorRole={userRole}
              onSaveRotationGroups={saveRotationGroups}
              onGenerateMonthlyRoster={generateMonthlyRoster}
              onOverrideRosterShift={overrideRosterShift}
            />
          )}

          {section === 'closing' && (userRole === 'admin' || userRole === 'hr' || userRole === 'supervisor') && (
            <MonthlyClosingView
              period={activePeriodData}
              employees={snapshot.employees}
              otRecords={periodOtRecords}
              leaveRecords={snapshot.leaveRecords}
              coffLedger={snapshot.coffLedger}
              settings={snapshot.settings}
              closing={activeClosing}
              operatorRole={userRole}
              onUpdateClosingWorkflow={updateClosingWorkflow}
              onApproveOt={approveOtRecord}
              onJumpToGridCell={handleJumpToCell}
            />
          )}

          {section === 'overall' && (
            <OverallSummaryView
              period={activePeriodData}
              employees={snapshot.employees}
              otRecords={periodOtRecords}
              leaveRecords={snapshot.leaveRecords}
            />
          )}

          {section === 'family' && (
            <FamilyGroupView
              period={activePeriodData}
              canEdit={canEditManpower}
              onUpdateRow={(key, row) => void updateManpower(key, row)}
            />
          )}

          {section === 'analysis' && (
            <ClAnalysisView
              period={activePeriodData}
              employees={snapshot.employees}
              settings={snapshot.settings}
              otRecords={periodOtRecords}
              leaveRecords={snapshot.leaveRecords}
              coffLedger={snapshot.coffLedger}
              rosters={periodRosters}
              onOpenEmployee={(emp) => setSelectedEmployeeId(emp.id)}
            />
          )}

          {section === 'departments' && userRole === 'admin' && (
            <DepartmentManagementView
              departments={snapshot.departments}
              employees={snapshot.employees}
              period={activePeriodData}
              otRecords={periodOtRecords}
              settings={snapshot.settings}
              onCreateDepartment={createDepartment}
              onUpdateDepartment={updateDepartment}
              onDeleteDepartment={deleteDepartment}
              onInspectDepartmentInDashboard={(deptName) => {
                setOverviewDeptFilter(deptName);
                navigateTo('overview');
              }}
            />
          )}

          {section === 'users' && (
            <ProfileManagementView
              authToken={auth.token}
              currentUser={auth.user}
              onUserUpdated={(updatedUser) =>
                setAuth((prev) => {
                  const next = prev ? { ...prev, user: updatedUser } : null;
                  saveStoredSession(next);
                  return next;
                })
              }
              onUnauthorized={handleUnauthorized}
            />
          )}

          {section === 'settings' && (userRole === 'admin' || userRole === 'hr') && (
            <CentralSettingsHub
              period={activePeriodData}
              periods={snapshot.periods}
              employees={snapshot.employees}
              departments={snapshot.departments}
              settings={snapshot.settings}
              coffLedger={snapshot.coffLedger}
              revision={snapshot.revision}
              operators={operators}
              offlineQueueCount={offlineQueue.length}
              auditLog={snapshot.auditLog}
              operatorRole={userRole}
              initialTab={initialSettingsTab}
              onUpdateSettings={updateSettings}
              onAddCoffAdjustment={addCoffAdjustment}
              onSelectPeriod={(year, month) => void selectPeriod(year, month)}
              onTogglePeriodLock={(locked, reason, scope, targetKey) =>
                void togglePeriodLock(locked, reason, scope, targetKey)
              }
              onForceResync={() => void forceResync()}
              onResetWorkspace={() => void resetWorkspace()}
            />
          )}
        </main>
      </div>

      {/* Employee Profile & Portfolio Drawer */}
      {selectedEmployee && (
        <EmployeeProfileDrawer
          key={selectedEmployee.id}
          employee={selectedEmployee}
          period={activePeriodData}
          periods={snapshot.periods}
          departments={snapshot.departments}
          auditLog={snapshot.auditLog}
          operatorRole={userRole}
          settings={snapshot.settings}
          otRecords={periodOtRecords}
          allOtRecords={snapshot.otRecords}
          leaveRecords={snapshot.leaveRecords}
          coffLedger={snapshot.coffLedger}
          rosters={periodRosters}
          onClose={() => setSelectedEmployeeId(null)}
          onUpdateEmployee={updateEmployee}
          onDeleteEmployee={deleteEmployee}
          onEditDayCell={(empId, dayIdx, code) =>
            queueCellEdits([{ empId, dayIdx, code, periodKey: activePeriodData.periodKey }])
          }
          onAddLeave={addLeaveRecord}
          onDeleteLeave={deleteLeaveRecord}
          onAddOt={addOtRecord}
          onApproveOt={approveOtRecord}
          onJumpToGridCell={handleJumpToCell}
        />
      )}

      {/* Command Palette (Ctrl+K) */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        employees={snapshot.employees}
        userRole={userRole}
        onNavigate={(next) => navigateTo(next)}
        onOpenCalendarSettings={openCalendarSettings}
        onOpenEmployee={(emp) => setSelectedEmployeeId(emp.id)}
        onJumpToGridCell={handleJumpToCell}
      />

      {/* Add Employee Modal */}
      {showAddModal && canEdit && (
        <AddEmployeeModal
          defaultCategory={section === 'staff' ? 'STAFF' : 'CL'}
          departments={snapshot.departments}
          onClose={() => setShowAddModal(false)}
          onSubmit={addEmployee}
          onBulkImport={bulkImportEmployees}
        />
      )}
    </div>
  );
}
