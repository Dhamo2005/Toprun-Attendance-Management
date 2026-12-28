import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import type { UserAccount } from '../types/attendance';

interface AuthScreenProps {
  onAuthenticated: (
    token: string,
    user: UserAccount,
    stayLoggedIn: boolean,
    expiresAt?: number
  ) => void;
  dark?: boolean;
  onToggleTheme?: () => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [requiresPasscode, setRequiresPasscode] = useState(false);

  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem('att_remembered_username') || '';
    } catch {
      return '';
    }
  });

  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupPasscode, setSetupPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [stayLoggedIn, setStayLoggedIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data: { needsSetup?: boolean; requiresPasscode?: boolean }) => {
        if (cancelled) return;
        setNeedsSetup(Boolean(data.needsSetup));
        setRequiresPasscode(Boolean(data.requiresPasscode));
        setLoadingStatus(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError('Unable to reach the authentication server.');
        setLoadingStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError('Please enter your username and password.');
      return;
    }
    setSubmitting(true);

    try {
      localStorage.setItem('att_remembered_username', cleanUser);
    } catch {
      // Ignore storage errors
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUser,
          password,
          stayLoggedIn,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: UserAccount;
        stayLoggedIn?: boolean;
        expiresInMs?: number;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Invalid credentials. Please verify your username and password.');
        setSubmitting(false);
        return;
      }
      onAuthenticated(data.token, data.user, Boolean(data.stayLoggedIn ?? stayLoggedIn), data.expiresAt);
    } catch {
      setError('Network connection error. Please verify the server is running and try again.');
      setSubmitting(false);
    }
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter your password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          displayName: displayName.trim(),
          password,
          setupPasscode: requiresPasscode ? setupPasscode : undefined,
          stayLoggedIn: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: UserAccount;
        stayLoggedIn?: boolean;
        expiresInMs?: number;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Could not initialize primary administrator account.');
        setSubmitting(false);
        return;
      }
      onAuthenticated(data.token, data.user, true, data.expiresAt);
    } catch {
      setError('Network connection error while initializing administrator account.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full relative flex items-center justify-center p-4 sm:p-6 select-none overflow-hidden bg-[#F8F9FD] text-slate-800">
      {/* Liquid Organic Gradient Orbs matching reference image */}
      <div
        className="pointer-events-none absolute -bottom-16 -left-16 w-[560px] h-[560px] rounded-full bg-gradient-to-tr from-indigo-500/35 via-blue-500/25 to-purple-400/20 blur-[90px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -top-16 -right-16 w-[580px] h-[580px] rounded-full bg-gradient-to-bl from-pink-400/30 via-rose-300/20 to-purple-200/25 blur-[100px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-white/20 backdrop-blur-[1px]"
        aria-hidden="true"
      />

      {/* Floating Modern Liquid Glass Card */}
      <main className="relative z-10 w-full max-w-[430px]">
        <div className="rounded-[28px] bg-white/60 backdrop-blur-2xl border border-white/85 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(255,255,255,0.9),inset_0_1px_2px_rgba(255,255,255,1)] p-8 sm:p-9 flex flex-col transition-all">
          {/* Title Header matching reference image */}
          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 drop-shadow-sm">
              {needsSetup ? 'Set Up Account' : 'Welcome Back'}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {needsSetup
                ? 'Create your primary administrator account'
                : 'Sign in to your account to continue'}
            </p>
          </div>

          {loadingStatus ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3">
              <div className="w-6 h-6 border-2 border-[#0E1738] border-t-transparent rounded-full animate-spin" />
              <span className="text-xs text-slate-400">Loading...</span>
            </div>
          ) : needsSetup ? (
            /* First-Run Setup Form */
            <form onSubmit={(e) => void handleSetupAdmin(e)} className="flex flex-col gap-3.5 text-xs">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50/90 border border-rose-200 text-rose-700 text-xs flex items-start gap-2 shadow-sm"
                >
                  <span className="font-semibold">Notice:</span>
                  <span className="flex-1">{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="setup-name"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="setup-name"
                  required
                  autoFocus
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full h-11 px-4 rounded-xl bg-white/70 border border-white/90 focus:bg-white focus:border-slate-300 focus:ring-2 focus:ring-slate-900/5 text-slate-800 placeholder-slate-400 text-sm outline-none transition-all shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-user"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Username
                </label>
                <input
                  id="setup-user"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  className="w-full h-11 px-4 rounded-xl bg-white/70 border border-white/90 focus:bg-white focus:border-slate-300 focus:ring-2 focus:ring-slate-900/5 text-slate-800 placeholder-slate-400 text-sm outline-none transition-all shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-pass"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="setup-pass"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 pl-4 pr-11 rounded-xl bg-white/70 border border-white/90 focus:bg-white focus:border-slate-300 focus:ring-2 focus:ring-slate-900/5 text-slate-800 placeholder-slate-400 text-sm outline-none transition-all shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-confirm"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="setup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full h-11 px-4 rounded-xl bg-white/70 border border-white/90 focus:bg-white focus:border-slate-300 focus:ring-2 focus:ring-slate-900/5 text-slate-800 placeholder-slate-400 text-sm outline-none transition-all shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
                />
              </div>

              {requiresPasscode && (
                <div>
                  <label
                    htmlFor="setup-code"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Passcode
                  </label>
                  <input
                    id="setup-code"
                    type="password"
                    required
                    value={setupPasscode}
                    onChange={(e) => setSetupPasscode(e.target.value)}
                    className="w-full h-11 px-4 rounded-xl bg-white/70 border border-white/90 text-slate-800 text-sm outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 w-full h-11 rounded-xl bg-[#0E1738] hover:bg-[#090F26] active:scale-[0.99] text-white font-semibold text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Creating...' : 'Create Account'}
              </button>
            </form>
          ) : (
            /* Login Form with Username, Password, Stay Logged In Option */
            <form onSubmit={(e) => void handleLogin(e)} className="flex flex-col text-xs">
              {error && (
                <div
                  role="alert"
                  className="mb-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start justify-between gap-2 shadow-sm"
                >
                  <div className="flex-1">{error}</div>
                  <button
                    type="button"
                    onClick={() => setError('')}
                    aria-label="Dismiss error"
                    className="text-rose-400 hover:text-rose-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {infoNotice && (
                <div
                  role="status"
                  className="mb-3.5 p-2.5 rounded-xl bg-blue-50/90 border border-blue-200/80 text-blue-800 text-xs flex items-center justify-between gap-2 shadow-sm"
                >
                  <div className="flex-1">{infoNotice}</div>
                  <button
                    type="button"
                    onClick={() => setInfoNotice('')}
                    className="text-blue-500 hover:text-blue-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Username Field */}
              <div className="mb-3.5">
                <label
                  htmlFor="login-user"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Username
                </label>
                <input
                  id="login-user"
                  required
                  autoFocus
                  autoComplete="username"
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  className="w-full h-11 px-4 rounded-xl bg-white/70 border border-white/90 focus:bg-white focus:border-slate-300 focus:ring-2 focus:ring-slate-900/5 text-slate-800 placeholder-slate-400 text-sm outline-none transition-all shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
                />
              </div>

              {/* Password Field */}
              <div className="mb-3.5">
                <label
                  htmlFor="login-pass"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-pass"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 pl-4 pr-11 rounded-xl bg-white/70 border border-white/90 focus:bg-white focus:border-slate-300 focus:ring-2 focus:ring-slate-900/5 text-slate-800 placeholder-slate-400 text-sm outline-none transition-all shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Stay Logged In Option & Forgot Password Link */}
              <div className="flex items-center justify-between mb-5 mt-1 px-0.5">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-600 hover:text-slate-900 select-none transition-colors">
                  <input
                    type="checkbox"
                    checked={stayLoggedIn}
                    onChange={(e) => setStayLoggedIn(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#0E1738] focus:ring-slate-400 accent-[#0E1738] cursor-pointer"
                  />
                  <span className="font-medium">Stay logged in</span>
                </label>

                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice('To reset your password, contact your system administrator.')
                  }
                  className="text-xs text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              {/* Sign In Button (Dark Navy) */}
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#0E1738] hover:bg-[#090F26] active:scale-[0.99] text-white font-medium text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <span>Sign In</span>
                )}
              </button>

              {/* Subtle session duration notice */}
              <div className="text-center mt-3 text-[11px] text-slate-400">
                {stayLoggedIn
                  ? 'Active session extends for 24 hours while in use'
                  : 'Standard session logs out automatically after 1 hour'}
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
