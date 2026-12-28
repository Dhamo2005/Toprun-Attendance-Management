import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Shield,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import type { UserAccount, UserRole } from '../types/attendance';
import { downloadCsv, downloadExcelWorkbook, downloadJson } from '../utils/exportUtils';
import { EmployeeAvatar, resizeImageFileToDataUrl } from './EmployeeAvatar';
import { ExportMenu } from './ExportMenu';

interface ProfileManagementViewProps {
  authToken: string;
  currentUser: UserAccount;
  onUserUpdated: (user: UserAccount) => void;
  onUnauthorized: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  hr: 'HR Manager',
  supervisor: 'Supervisor',
  viewer: 'Viewer (Read-Only)',
};

export function ProfileManagementView({
  authToken,
  currentUser,
  onUserUpdated,
  onUnauthorized,
}: ProfileManagementViewProps) {
  // My Profile state
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [photoUrl, setPhotoUrl] = useState(currentUser.photoUrl ?? '');
  const [profileMsg, setProfileMsg] = useState('');
  const [profileError, setProfileError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password Change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  // Admin User Management state
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userError, setUserError] = useState('');
  const [userMsg, setUserMsg] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resetPwdTargetId, setResetPwdTargetId] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');

  const [newUser, setNewUser] = useState({
    username: '',
    displayName: '',
    role: 'supervisor' as UserRole,
    password: '',
    employeeId: '',
    photoUrl: '',
  });

  useEffect(() => {
    setDisplayName(currentUser.displayName);
    setPhotoUrl(currentUser.photoUrl ?? '');
  }, [currentUser.displayName, currentUser.photoUrl]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${authToken}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) onUnauthorized();
      return res;
    },
    [authToken, onUnauthorized]
  );

  const loadUsers = useCallback(async () => {
    if (currentUser.role !== 'admin') return;
    setLoadingUsers(true);
    setUserError('');
    const res = await authFetch('/api/users');
    if (res.ok) {
      const data = (await res.json()) as { users: UserAccount[] };
      setUsers(data.users);
    } else if (res.status !== 401) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setUserError(body.error || 'Could not load users.');
    }
    setLoadingUsers(false);
  }, [authFetch, currentUser.role]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handlePhotoUpload = async (
    file: File | undefined,
    onDone: (dataUrl: string) => void,
    onErr: (msg: string) => void
  ) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      onDone(dataUrl);
    } catch (err) {
      onErr(err instanceof Error ? err.message : 'Photo upload failed.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileMsg('');
    setSavingProfile(true);
    const res = await authFetch('/api/profile/me', {
      method: 'PATCH',
      body: JSON.stringify({
        displayName: displayName.trim(),
        photoUrl,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { user?: UserAccount; error?: string };
    setSavingProfile(false);
    if (!res.ok || !body.user) {
      setProfileError(body.error || 'Failed to update profile.');
      return;
    }
    onUserUpdated(body.user);
    setProfileMsg('Profile saved.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdMsg('');
    if (newPassword.length < 8) {
      setPwdError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('New passwords do not match.');
      return;
    }
    setSavingPwd(true);
    const res = await authFetch('/api/profile/me', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setSavingPwd(false);
    if (!res.ok) {
      setPwdError(body.error || 'Password change failed.');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdMsg('Password updated successfully.');
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError('');
    setUserMsg('');
    const res = await authFetch('/api/users', {
      method: 'POST',
      body: JSON.stringify(newUser),
    });
    const body = (await res.json().catch(() => ({}))) as { users?: UserAccount[]; error?: string };
    if (!res.ok) {
      setUserError(body.error || 'Failed to create user.');
      return;
    }
    if (body.users) setUsers(body.users);
    setNewUser({
      username: '',
      displayName: '',
      role: 'supervisor',
      password: '',
      employeeId: '',
      photoUrl: '',
    });
    setShowCreateForm(false);
    setUserMsg('User account created.');
  };

  const handlePatchUser = async (
    targetId: string,
    patch: { role?: UserRole; isActive?: boolean; password?: string }
  ) => {
    setUserError('');
    setUserMsg('');
    const res = await authFetch(`/api/users/${encodeURIComponent(targetId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    const body = (await res.json().catch(() => ({}))) as {
      user?: UserAccount;
      users?: UserAccount[];
      error?: string;
    };
    if (!res.ok) {
      setUserError(body.error || 'Update failed.');
      return;
    }
    if (body.users) setUsers(body.users);
    if (body.user && body.user.id === currentUser.id) {
      onUserUpdated(body.user);
    }
    setResetPwdTargetId(null);
    setResetPwdValue('');
    setUserMsg('Account updated.');
  };

  const handleDeleteUser = async (targetId: string) => {
    setUserError('');
    setUserMsg('');
    const res = await authFetch(`/api/users/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
    });
    const body = (await res.json().catch(() => ({}))) as { users?: UserAccount[]; error?: string };
    if (!res.ok) {
      setUserError(body.error || 'Could not delete user.');
      return;
    }
    if (body.users) setUsers(body.users);
    setConfirmDeleteId(null);
    setUserMsg('User account removed.');
  };

  const exportMyProfileExcel = async () => {
    await downloadExcelWorkbook(`my-profile-${currentUser.username}.xlsx`, [
      {
        title: 'My Profile',
        headers: ['Field', 'Value'],
        rows: [
          ['User ID', currentUser.id],
          ['Username', currentUser.username],
          ['Display Name', currentUser.displayName],
          ['Role', ROLE_LABELS[currentUser.role]],
          ['Linked Employee ID', currentUser.employeeId ?? ''],
          ['Status', currentUser.isActive ? 'Active' : 'Disabled'],
          ['Created At', currentUser.createdAt],
          ['Last Sign-In', currentUser.lastLoginAt ?? 'Never'],
        ],
      },
    ]);
  };

  const exportMyProfileJson = () => {
    downloadJson(`my-profile-${currentUser.username}.json`, {
      id: currentUser.id,
      username: currentUser.username,
      displayName: currentUser.displayName,
      role: currentUser.role,
      employeeId: currentUser.employeeId ?? null,
      isActive: currentUser.isActive,
      createdAt: currentUser.createdAt,
      lastLoginAt: currentUser.lastLoginAt ?? null,
    });
  };

  const buildUsersTable = () => ({
    headers: ['User ID', 'Username', 'Display Name', 'Role', 'Linked Employee ID', 'Status', 'Created At', 'Last Sign-In'],
    rows: users.map((u) => [
      u.id,
      u.username,
      u.displayName,
      ROLE_LABELS[u.role],
      u.employeeId ?? '',
      u.isActive ? 'Active' : 'Disabled',
      u.createdAt,
      u.lastLoginAt ?? 'Never',
    ]),
  });

  const exportUsersExcel = async () => {
    const { headers, rows } = buildUsersTable();
    await downloadExcelWorkbook('user-accounts-directory.xlsx', [
      {
        title: 'User Directory',
        headers,
        rows,
        stickyColumnsCount: 2,
      },
    ]);
  };

  const exportUsersCsv = () => {
    const { headers, rows } = buildUsersTable();
    downloadCsv('user-accounts-directory.csv', headers, rows);
  };

  const exportUsersJson = () => {
    downloadJson(
      'user-accounts-directory.json',
      users.map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        employeeId: u.employeeId ?? null,
        isActive: u.isActive,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt ?? null,
      }))
    );
  };

  return (
    <div className="flex flex-col gap-6 overflow-y-auto pr-0.5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* My Profile Card */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-4 min-w-0">
              <EmployeeAvatar
                name={displayName || currentUser.displayName}
                photoUrl={photoUrl}
                size="lg"
              />
              <div className="min-w-0">
                <h2 className="text-base font-semibold truncate">{currentUser.displayName}</h2>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  @{currentUser.username} · {ROLE_LABELS[currentUser.role]}
                </div>
                {currentUser.lastLoginAt && (
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Last sign-in: {new Date(currentUser.lastLoginAt).toLocaleString()}
                  </div>
                )}
              </div>
            </div>
            <ExportMenu
              options={[
                {
                  id: 'my-profile-xlsx',
                  label: 'Export My Profile (.xlsx)',
                  description: 'Excel sheet with account role & login metadata',
                  onSelect: exportMyProfileExcel,
                },
                {
                  id: 'my-profile-json',
                  label: 'Export My Profile (JSON)',
                  description: 'Account metadata, role & last login summary',
                  onSelect: exportMyProfileJson,
                },
              ]}
            />
          </div>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="flex flex-col gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
            {profileError && (
              <div className="px-3 py-2 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200">
                {profileError}
              </div>
            )}
            {profileMsg && (
              <div className="px-3 py-2 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{profileMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-slate-500 mb-1">Display Name</label>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Profile Photo</label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) =>
                      void handlePhotoUpload(
                        e.target.files?.[0],
                        (url) => setPhotoUrl(url),
                        (msg) => setProfileError(msg)
                      )
                    }
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingProfile}
                className="h-9 px-4 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </section>

        {/* Change Password Card */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold">Security & Password</h2>
          </div>

          <form onSubmit={(e) => void handleChangePassword(e)} className="flex flex-col gap-3 text-xs">
            {pwdError && (
              <div className="px-3 py-2 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200">
                {pwdError}
              </div>
            )}
            {pwdMsg && (
              <div className="px-3 py-2 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{pwdMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-slate-500 mb-1">Current Password</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">New Password (min. 8 characters)</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingPwd}
                className="h-9 px-4 rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-medium hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {savingPwd ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Admin-Only User & Role Management */}
      {currentUser.role === 'admin' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-base font-semibold">User & Role Directory</h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Provision accounts for HR, Supervisors, and Viewers. Permissions apply immediately across active sessions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ExportMenu
                options={[
                  {
                    id: 'users-xlsx',
                    label: 'Export User Directory (.xlsx)',
                    description: `${users.length} accounts in styled Excel workbook`,
                    onSelect: exportUsersExcel,
                  },
                  {
                    id: 'users-csv',
                    label: 'Export User Directory (CSV)',
                    description: `${users.length} accounts with roles, status & login times`,
                    onSelect: exportUsersCsv,
                  },
                  {
                    id: 'users-json',
                    label: 'Export User Directory (JSON)',
                    description: 'Structured account directory without secrets',
                    onSelect: exportUsersJson,
                  },
                ]}
              />
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{showCreateForm ? 'Close Form' : 'New User Account'}</span>
              </button>
            </div>
          </div>

          {userError && (
            <div className="px-3 py-2 text-xs rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200">
              {userError}
            </div>
          )}
          {userMsg && (
            <div className="px-3 py-2 text-xs rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200">
              {userMsg}
            </div>
          )}

          {showCreateForm && (
            <form
              onSubmit={(e) => void handleCreateUser(e)}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs"
            >
              <div>
                <label className="block text-slate-500 mb-1">Username *</label>
                <input
                  required
                  value={newUser.username}
                  onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                  placeholder="e.g. praveen.sup"
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Display Name *</label>
                <input
                  required
                  value={newUser.displayName}
                  onChange={(e) => setNewUser({ ...newUser, displayName: e.target.value })}
                  placeholder="e.g. Praveen Kumar"
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Role *</label>
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="supervisor">Supervisor</option>
                  <option value="hr">HR Manager</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Temporary Password (8+ chars) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Linked Employee ID</label>
                <input
                  value={newUser.employeeId}
                  onChange={(e) => setNewUser({ ...newUser, employeeId: e.target.value.toUpperCase() })}
                  placeholder="Optional (e.g. S015)"
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div className="flex flex-col justify-end">
                <label className="block text-slate-500 mb-1">Photo</label>
                <div className="flex items-center gap-2">
                  <EmployeeAvatar name={newUser.displayName || '?'} photoUrl={newUser.photoUrl} size="sm" />
                  <label className="h-9 px-3 inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose Photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) =>
                        void handlePhotoUpload(
                          e.target.files?.[0],
                          (url) => setNewUser((p) => ({ ...p, photoUrl: url })),
                          (msg) => setUserError(msg)
                        )
                      }
                    />
                  </label>
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 cursor-pointer"
                >
                  Create Account
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            {loadingUsers ? (
              <div className="py-6 text-center text-xs text-slate-500">Loading accounts...</div>
            ) : (
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 text-left font-semibold">User</th>
                    <th className="py-2.5 text-left font-semibold">Username</th>
                    <th className="py-2.5 text-left font-semibold">Role</th>
                    <th className="py-2.5 text-left font-semibold">Standing</th>
                    <th className="py-2.5 text-left font-semibold">Last Sign-in</th>
                    <th className="py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <EmployeeAvatar name={u.displayName} photoUrl={u.photoUrl} size="sm" />
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {u.displayName}
                              {u.id === currentUser.id && (
                                <span className="ml-1.5 text-[11px] font-normal text-blue-600 dark:text-blue-400">
                                  (you)
                                </span>
                              )}
                            </div>
                            {u.employeeId && (
                              <div className="text-[11px] font-mono text-slate-400">Emp {u.employeeId}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-300">
                        @{u.username}
                      </td>
                      <td className="py-2.5 pr-3">
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          value={u.role}
                          onChange={(e) => void handlePatchUser(u.id, { role: e.target.value as UserRole })}
                          className="h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        >
                          <option value="admin">Administrator</option>
                          <option value="hr">HR Manager</option>
                          <option value="supervisor">Supervisor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`font-medium ${
                            u.isActive
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {u.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-500 font-mono">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleDateString()
                          : 'Never'}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {resetPwdTargetId === u.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handlePatchUser(u.id, { password: resetPwdValue });
                              }}
                              className="inline-flex items-center gap-1"
                            >
                              <input
                                type="password"
                                minLength={8}
                                required
                                placeholder="New 8+ pass"
                                value={resetPwdValue}
                                onChange={(e) => setResetPwdValue(e.target.value)}
                                className="w-28 h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                              <button
                                type="submit"
                                className="h-7 px-2 rounded bg-blue-600 text-white font-medium cursor-pointer"
                              >
                                Set
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPwdTargetId(null);
                                  setResetPwdValue('');
                                }}
                                className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              title="Reset Password"
                              onClick={() => {
                                setResetPwdTargetId(u.id);
                                setResetPwdValue('');
                              }}
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            title={u.isActive ? 'Disable account' : 'Enable account'}
                            onClick={() => void handlePatchUser(u.id, { isActive: !u.isActive })}
                            className={`p-1.5 rounded cursor-pointer ${
                              u.isActive
                                ? 'hover:bg-amber-50 dark:hover:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                                : 'hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {u.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          </button>

                          {u.id !== currentUser.id &&
                            (confirmDeleteId === u.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteUser(u.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-medium cursor-pointer"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                title="Delete account"
                                onClick={() => setConfirmDeleteId(u.id)}
                                className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
