import React, { useState } from 'react';
import { FileSpreadsheet, Upload, UserPlus, X } from 'lucide-react';
import type { Category, DepartmentRecord, EmployeeRow } from '../types/attendance';
import { EmployeeAvatar, resizeImageFileToDataUrl } from './EmployeeAvatar';

interface AddEmployeeModalProps {
  defaultCategory?: Category;
  departments: DepartmentRecord[];
  onClose: () => void;
  onSubmit: (employee: Partial<EmployeeRow>) => Promise<{ ok: boolean; error?: string }>;
  onBulkImport?: (
    employees: Partial<EmployeeRow>[]
  ) => Promise<{ ok: boolean; addedCount?: number; skippedIds?: string[]; error?: string }>;
}

const SAMPLE_CSV = `ID,Name,Category,DeptOrContractor,Supervisor,Shift,DOJ,Mobile
A601,RAVI KUMAR,CL,ANNAI ENTERPRISES,PRAVEEN KUMAR,A,2026-12-01,9842100601
S150,DIVYA S,STAFF,QUALITY,,G,2026-12-05,9842100150`;

export function AddEmployeeModal({
  defaultCategory = 'CL',
  departments,
  onClose,
  onSubmit,
  onBulkImport,
}: AddEmployeeModalProps) {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');

  const activeDepts = departments.filter((d) => d.isActive);
  const firstInternalDept =
    activeDepts.find((d) => d.type === 'department')?.name ?? 'GENERAL';
  const firstContractor =
    activeDepts.find((d) => d.type === 'contractor')?.name ??
    activeDepts[0]?.name ??
    'GENERAL';

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>(defaultCategory);
  const [departmentOrContractor, setDepartmentOrContractor] = useState(
    defaultCategory === 'CL' ? firstContractor : firstInternalDept
  );
  const [customDeptMode, setCustomDeptMode] = useState(false);
  const [supervisor, setSupervisor] = useState('');
  const [shiftDefault, setShiftDefault] = useState<'A' | 'B' | 'C' | 'G'>('A');
  const [mobile, setMobile] = useState('');
  const [doj, setDoj] = useState(new Date().toISOString().slice(0, 10));
  const [photoUrl, setPhotoUrl] = useState('');

  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const handlePhotoSelect = async (file?: File) => {
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      setPhotoUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    const res = await onSubmit({
      id: id.trim().toUpperCase(),
      name: name.trim().toUpperCase(),
      category,
      departmentOrContractor: departmentOrContractor.trim().toUpperCase(),
      supervisor: supervisor.trim().toUpperCase() || undefined,
      shiftDefault,
      mobile: mobile.trim() || undefined,
      doj,
      photoUrl: photoUrl || undefined,
      status: 'active',
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not create employee.');
      return;
    }
    onClose();
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onBulkImport) return;
    setError('');
    setInfoMsg('');
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setError('Paste at least one employee row.');
      return;
    }

    const rows: Partial<EmployeeRow>[] = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(/[,\t]/).map((c) => c.trim());
      if (i === 0 && cols[0].toLowerCase() === 'id') continue;
      if (!cols[0] || !cols[1]) continue;
      const rawCat = (cols[2] || 'CL').toUpperCase();
      const cat: Category = ['STAFF', 'DET', 'TRAINEE', 'CL'].includes(rawCat)
        ? (rawCat as Category)
        : 'CL';
      const rawShift = (cols[5] || 'A').toUpperCase();
      const shift = ['A', 'B', 'C', 'G'].includes(rawShift)
        ? (rawShift as 'A' | 'B' | 'C' | 'G')
        : 'A';
      rows.push({
        id: cols[0].toUpperCase(),
        name: cols[1].toUpperCase(),
        category: cat,
        departmentOrContractor: (cols[3] || firstInternalDept).toUpperCase(),
        supervisor: cols[4] ? cols[4].toUpperCase() : undefined,
        shiftDefault: shift,
        doj: cols[6] || new Date().toISOString().slice(0, 10),
        mobile: cols[7] || undefined,
      });
    }

    if (rows.length === 0) {
      setError('No valid rows found. Format: ID,Name,Category,DeptOrContractor,Supervisor,Shift,DOJ,Mobile');
      return;
    }

    setSaving(true);
    const res = await onBulkImport(rows);
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? 'Bulk import failed.');
      return;
    }
    if ((res.addedCount ?? 0) === 0) {
      setError(`All ${rows.length} row(s) already exist in the directory.`);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Add employees"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold">Employee Onboarding</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {onBulkImport && (
          <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('single');
                setError('');
              }}
              className={`pb-2.5 px-2 font-medium border-b-2 cursor-pointer ${
                mode === 'single'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              Single Joiner
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('bulk');
                setError('');
              }}
              className={`pb-2.5 px-2 font-medium border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                mode === 'bulk'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Bulk CSV Import</span>
            </button>
          </div>
        )}

        {mode === 'single' ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {error && (
              <div className="sm:col-span-2 px-3 py-2 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}

            <div>
              <label className="block text-slate-500 mb-1">Employee ID *</label>
              <input
                required
                autoFocus
                value={id}
                onChange={(e) => setId(e.target.value.toUpperCase())}
                placeholder="e.g. S140 or A550"
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Category *</label>
              <select
                value={category}
                onChange={(e) => {
                  const c = e.target.value as Category;
                  setCategory(c);
                  if (!customDeptMode) {
                    setDepartmentOrContractor(c === 'CL' ? firstContractor : firstInternalDept);
                  }
                }}
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="STAFF">STAFF</option>
                <option value="DET">DET</option>
                <option value="TRAINEE">TRAINEE</option>
                <option value="CL">CL (Contract Labour)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-slate-500 mb-1">Full Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                placeholder="e.g. KARTHIKEYAN M"
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-500">
                  {category === 'CL' ? 'Contractor / Dept *' : 'Department *'}
                </label>
                <button
                  type="button"
                  onClick={() => setCustomDeptMode((v) => !v)}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {customDeptMode ? 'Select managed' : 'Custom name'}
                </button>
              </div>
              {customDeptMode || activeDepts.length === 0 ? (
                <input
                  required
                  value={departmentOrContractor}
                  onChange={(e) => setDepartmentOrContractor(e.target.value.toUpperCase())}
                  placeholder="Enter department name"
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              ) : (
                <select
                  required
                  value={departmentOrContractor}
                  onChange={(e) => setDepartmentOrContractor(e.target.value)}
                  className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {activeDepts.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name} ({d.type === 'contractor' ? 'Contractor' : 'Dept'})
                    </option>
                  ))}
                  {!activeDepts.some((d) => d.name === departmentOrContractor) && departmentOrContractor && (
                    <option value={departmentOrContractor}>{departmentOrContractor}</option>
                  )}
                </select>
              )}
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Supervisor</label>
              <input
                value={supervisor}
                onChange={(e) => setSupervisor(e.target.value.toUpperCase())}
                placeholder="Optional"
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Default Shift</label>
              <select
                value={shiftDefault}
                onChange={(e) => setShiftDefault(e.target.value as 'A' | 'B' | 'C' | 'G')}
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="A">Shift A</option>
                <option value="B">Shift B</option>
                <option value="C">Shift C</option>
                <option value="G">General (G)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Mobile Number</label>
              <input
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="10-digit number"
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Date of Joining</label>
              <input
                type="date"
                value={doj}
                onChange={(e) => setDoj(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">Employee Photo</label>
              <div className="flex items-center gap-2">
                <EmployeeAvatar name={name || id || '?'} photoUrl={photoUrl} size="sm" />
                <label className="h-9 px-2.5 inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => void handlePhotoSelect(e.target.files?.[0])}
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-3 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Adding...' : 'Add Employee'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleBulkSubmit(e)} className="p-5 flex flex-col gap-3 text-xs">
            {error && (
              <div className="px-3 py-2 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200">
                {error}
              </div>
            )}
            {infoMsg && (
              <div className="px-3 py-2 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200">
                {infoMsg}
              </div>
            )}
            <div className="text-slate-500 dark:text-slate-400">
              Paste CSV or tab-separated rows from Excel: <span className="font-mono">ID, Name, Category, Dept/Contractor, Supervisor, Shift, DOJ (YYYY-MM-DD), Mobile</span>
            </div>
            <textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px]"
            />
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Load .CSV File</span>
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void f.text().then((t) => setCsvText(t));
                    }
                  }}
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-3 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Importing...' : 'Import Batch'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
