import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, FilterX, Search, X } from 'lucide-react';

export interface ColumnFilterOption {
  value: string;
  label: string;
  count: number;
}

interface ColumnFilterPopoverProps {
  columnTitle: string;
  anchorRect: DOMRect;
  options: ColumnFilterOption[];
  selectedValues: Set<string> | null;
  onApply: (next: Set<string> | null) => void;
  onClear: () => void;
  onClose: () => void;
}

const POPOVER_WIDTH = 280;
const POPOVER_EST_HEIGHT = 384;

export function ColumnFilterPopover({
  columnTitle,
  anchorRect,
  options,
  selectedValues,
  onApply,
  onClear,
  onClose,
}: ColumnFilterPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [draftSelected, setDraftSelected] = useState<Set<string>>(() => {
    if (selectedValues) {
      return new Set(selectedValues);
    }
    return new Set(options.map((o) => o.value));
  });

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [position, setPosition] = useState<{ top: number; left: number }>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const idealLeft = anchorRect.left > vw / 2 ? anchorRect.right - POPOVER_WIDTH : anchorRect.left;
    const left = Math.max(8, Math.min(idealLeft, vw - POPOVER_WIDTH - 8));
    const fitsBelow = anchorRect.bottom + 6 + POPOVER_EST_HEIGHT <= vh - 8;
    const top = fitsBelow
      ? anchorRect.bottom + 6
      : Math.max(8, anchorRect.top - POPOVER_EST_HEIGHT - 6);
    return { top, left };
  });

  useLayoutEffect(() => {
    if (isMobile) return;
    const el = popoverRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = rect.width || POPOVER_WIDTH;
    const idealLeft = anchorRect.left > vw / 2 ? anchorRect.right - w : anchorRect.left;
    const nextLeft = Math.max(8, Math.min(idealLeft, vw - w - 8));
    let nextTop = anchorRect.bottom + 6;
    if (nextTop + rect.height > vh - 8) {
      const aboveTop = anchorRect.top - rect.height - 6;
      nextTop = aboveTop >= 8 ? aboveTop : Math.max(8, vh - rect.height - 8);
    }
    if (Math.abs(nextLeft - position.left) > 1 || Math.abs(nextTop - position.top) > 1) {
      setPosition({ top: nextTop, left: nextLeft });
    }
  }, [anchorRect, isMobile, position.left, position.top]);

  useEffect(() => {
    if (!isMobile) {
      searchInputRef.current?.focus();
    }
  }, [isMobile]);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [onClose]);

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [options, searchQuery]);

  const visibleSelectedCount = useMemo(
    () => filteredOptions.reduce((acc, opt) => acc + (draftSelected.has(opt.value) ? 1 : 0), 0),
    [draftSelected, filteredOptions]
  );

  const allVisibleSelected =
    filteredOptions.length > 0 && visibleSelectedCount === filteredOptions.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < filteredOptions.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const handleToggleSelectAll = () => {
    setDraftSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const opt of filteredOptions) {
          next.delete(opt.value);
        }
      } else {
        for (const opt of filteredOptions) {
          next.add(opt.value);
        }
      }
      return next;
    });
  };

  const handleToggleOption = (val: string) => {
    setDraftSelected((prev) => {
      const next = new Set(prev);
      if (next.has(val)) {
        next.delete(val);
      } else {
        next.add(val);
      }
      return next;
    });
  };

  const handleApply = () => {
    if (draftSelected.size === options.length && options.every((o) => draftSelected.has(o.value))) {
      onApply(null);
    } else {
      onApply(new Set(draftSelected));
    }
    onClose();
  };

  const handleClearClick = () => {
    onClear();
    onClose();
  };

  const isCurrentlyFiltered = selectedValues !== null;

  return (
    <>
      {isMobile && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-[68] bg-black/40 backdrop-blur-[2px]"
        />
      )}
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal={isMobile ? 'true' : undefined}
        aria-label={`Filter ${columnTitle}`}
        style={isMobile ? undefined : { top: position.top, left: position.left, width: POPOVER_WIDTH }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className={
          isMobile
            ? 'fixed inset-x-0 bottom-0 z-[70] max-h-[82dvh] rounded-t-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl backdrop-saturate-150 border-t border-black/10 dark:border-white/15 shadow-2xl flex flex-col overflow-hidden text-[13px] tracking-tight antialiased pb-[env(safe-area-inset-bottom)]'
            : 'fixed z-[70] rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl backdrop-saturate-150 border border-white/50 dark:border-white/15 ring-1 ring-black/10 dark:ring-white/10 shadow-xl flex flex-col overflow-hidden text-[13px] tracking-tight antialiased'
        }
      >
        {isMobile && (
          <div className="pt-2 pb-0.5 flex justify-center shrink-0">
            <span className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20" />
          </div>
        )}

        {/* Header */}
        <div className="px-3.5 py-2.5 sm:px-3 sm:py-2 border-b border-black/[0.06] dark:border-white/10 flex items-center justify-between gap-2 bg-black/[0.02] dark:bg-white/[0.03] shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {columnTitle}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {options.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close column filter"
            className="w-8 h-8 sm:w-6 sm:h-6 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-all duration-150 cursor-pointer"
          >
            <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>

        {/* Compact Search Input */}
        <div className="p-2.5 sm:p-2 border-b border-black/[0.06] dark:border-white/10 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && draftSelected.size > 0) {
                  e.preventDefault();
                  handleApply();
                }
              }}
              placeholder="Search values..."
              aria-label={`Search values in ${columnTitle}`}
              className="w-full h-9 sm:h-8 pl-8 pr-8 text-[13px] sm:text-[12px] rounded-lg border border-black/10 dark:border-white/10 bg-white/80 dark:bg-slate-950/70 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF] transition-all duration-150"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Select All Toggle */}
        <div className="px-3 sm:px-2.5 py-2 sm:py-1.5 border-b border-black/[0.06] dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
          <label className="flex items-center gap-2.5 sm:gap-2 cursor-pointer select-none min-h-[36px] sm:min-h-0 min-w-0 flex-1 touch-manipulation">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allVisibleSelected}
              onChange={handleToggleSelectAll}
              className="w-4 h-4 sm:w-3.5 sm:h-3.5 rounded border-slate-300 dark:border-slate-600 accent-[#007AFF] focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer"
            />
            <span className="text-[13px] sm:text-[12px] font-medium text-slate-800 dark:text-slate-200 truncate">
              {searchQuery.trim() ? 'Select All Results' : 'Select All'}
            </span>
          </label>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            {draftSelected.size}/{options.length}
          </span>
        </div>

        {/* Unique Value Checkboxes */}
        <div className="max-h-[44dvh] sm:max-h-56 overflow-y-auto overscroll-contain p-1.5 flex flex-col gap-0.5">
          {filteredOptions.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-slate-500 dark:text-slate-400">
              No matching values
            </div>
          ) : (
            filteredOptions.map((opt) => {
              const checked = draftSelected.has(opt.value);
              const isBlank = opt.value === '';
              return (
                <label
                  key={opt.value || '__BLANK__'}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 sm:px-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer select-none transition-colors duration-150 touch-manipulation"
                >
                  <span className="flex items-center gap-2.5 sm:gap-2 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleOption(opt.value)}
                      className="w-4 h-4 sm:w-3.5 sm:h-3.5 rounded border-slate-300 dark:border-slate-600 accent-[#007AFF] focus-visible:ring-2 focus-visible:ring-[#007AFF] cursor-pointer shrink-0"
                    />
                    <span
                      className={`text-[13px] sm:text-[12px] truncate ${
                        isBlank
                          ? 'italic text-slate-400 dark:text-slate-500'
                          : 'text-slate-800 dark:text-slate-200 font-medium'
                      }`}
                    >
                      {opt.label}
                    </span>
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                    {opt.count}
                  </span>
                </label>
              );
            })
          )}
        </div>

        {/* Footer: Clear + Apply */}
        <div className="px-3 sm:px-2.5 py-2.5 sm:py-2 border-t border-black/[0.06] dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.03] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleClearClick}
            disabled={!isCurrentlyFiltered && draftSelected.size === options.length}
            className="h-9 sm:h-7 px-3 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] sm:text-[12px] font-medium text-slate-600 dark:text-slate-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-95 disabled:opacity-40 disabled:pointer-events-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-all duration-150 touch-manipulation"
          >
            <FilterX className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
          <div className="flex items-center gap-2 sm:gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="h-9 sm:h-7 px-3 sm:px-2.5 rounded-lg text-[13px] sm:text-[12px] font-medium text-slate-600 dark:text-slate-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] transition-all duration-150 touch-manipulation"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={draftSelected.size === 0}
              className="h-9 sm:h-7 px-4 sm:px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] sm:text-[12px] font-semibold bg-[#007AFF] text-white hover:bg-[#0066D6] active:scale-95 disabled:opacity-40 disabled:pointer-events-none cursor-pointer shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF] focus-visible:ring-offset-1 transition-all duration-150 touch-manipulation"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
