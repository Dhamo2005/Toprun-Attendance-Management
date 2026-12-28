import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, FileSpreadsheet } from 'lucide-react';

export interface ExportOption {
  id: string;
  label: string;
  description?: string;
  onSelect: () => void | Promise<void>;
}

interface ExportMenuProps {
  label?: string;
  options: ExportOption[];
  align?: 'left' | 'right';
  variant?: 'default' | 'primary' | 'subtle';
}

export function ExportMenu({
  label = 'Export Excel',
  options,
  align = 'right',
  variant = 'default',
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (options.length === 0) return null;

  const primary = options[0];

  const runOption = async (opt: ExportOption) => {
    setOpen(false);
    setBusy(true);
    try {
      await opt.onSelect();
    } finally {
      setBusy(false);
    }
  };

  const btnTone =
    variant === 'primary'
      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
      : variant === 'subtle'
      ? 'bg-white/10 text-white border-white/25 hover:bg-white/20'
      : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800';

  const dividerTone =
    variant === 'primary'
      ? 'border-emerald-500/70'
      : variant === 'subtle'
      ? 'border-white/25'
      : 'border-slate-200 dark:border-slate-700';

  if (options.length === 1) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void runOption(primary)}
        title={primary.description || primary.label}
        className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60 ${btnTone}`}
      >
        <FileSpreadsheet
          className={`w-3.5 h-3.5 shrink-0 ${
            variant === 'primary' || variant === 'subtle'
              ? 'text-white'
              : 'text-emerald-600 dark:text-emerald-400'
          }`}
        />
        <span>{busy ? 'Exporting...' : label}</span>
      </button>
    );
  }

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <div className={`inline-flex items-center rounded-lg border overflow-hidden ${btnTone}`}>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runOption(primary)}
          title={primary.description ? `Default: ${primary.label} — ${primary.description}` : primary.label}
          className="h-8 pl-2.5 pr-2 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <FileSpreadsheet
            className={`w-3.5 h-3.5 shrink-0 ${
              variant === 'primary' || variant === 'subtle'
                ? 'text-white'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          />
          <span>{busy ? 'Exporting...' : label}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="More export formats and options"
          onClick={() => setOpen((v) => !v)}
          className={`h-8 px-1.5 border-l ${dividerTone} inline-flex items-center justify-center cursor-pointer disabled:opacity-60`}
        >
          <ChevronDown className="w-3.5 h-3.5 opacity-80" />
        </button>
      </div>

      {open && (
        <div
          role="menu"
          className={`absolute top-full ${
            align === 'left' ? 'left-0' : 'right-0'
          } mt-1.5 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 z-50`}
        >
          {options.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => void runOption(opt)}
              className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer flex flex-col gap-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                  {opt.label}
                </span>
                {idx === 0 && (
                  <span className="text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                    Default
                  </span>
                )}
              </div>
              {opt.description && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {opt.description}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
