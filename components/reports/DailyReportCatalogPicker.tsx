'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { Search, X, Check, HardHat, Wrench, Package, ListChecks, ShieldAlert } from 'lucide-react';

export type CatalogPickerKind = 'wbs' | 'equipment' | 'material' | 'worker';

export interface CatalogPickerItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate';
  isHighRisk?: boolean;
  meta?: any;
}

interface DailyReportCatalogPickerProps {
  isOpen: boolean;
  kind: CatalogPickerKind;
  title: string;
  items: CatalogPickerItem[];
  onClose: () => void;
  onSelect: (item: CatalogPickerItem) => void;
}

const BADGE_CLASS_MAP: Record<string, string> = {
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function DailyReportCatalogPicker({
  isOpen,
  kind,
  title,
  items,
  onClose,
  onSelect,
}: DailyReportCatalogPickerProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (isOpen) setQuery('');
  }, [isOpen, kind]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        String(it.subtitle || '').toLowerCase().includes(q) ||
        String(it.badge || '').toLowerCase().includes(q)
    );
  }, [items, query]);

  if (!isOpen) return null;

  const HeaderIcon =
    kind === 'wbs'
      ? ListChecks
      : kind === 'equipment'
      ? Wrench
      : kind === 'material'
      ? Package
      : HardHat;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150 print:hidden"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[86vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle (Mobile) */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="w-12 h-1.5 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <HeaderIcon size={18} />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">{title}</h3>
              <p className="text-[11px] text-slate-500">
                Ketuk item untuk mengisi otomatis ({filtered.length} tersedia)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
            aria-label="Tutup pemilih katalog"
          >
            <X size={20} />
          </button>
        </div>

        {/* Search Input */}
        <div className="p-4 border-b border-slate-100 bg-slate-50/70">
          <div className="relative">
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                kind === 'wbs'
                  ? 'Cari kode WBS atau nama pekerjaan...'
                  : kind === 'equipment'
                  ? 'Cari kode unit atau jenis alat berat...'
                  : kind === 'material'
                  ? 'Cari nama material atau satuan...'
                  : 'Cari jabatan atau posisi tenaga kerja...'
              }
              autoFocus
              className="w-full pl-10 pr-4 py-3 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-800 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Scrollable Cards */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              Tidak ada item yang cocok dengan &ldquo;{query}&rdquo;.
              <p className="text-xs text-slate-400 mt-1">
                Anda tetap dapat menutup jendela ini dan mengetik manual di form.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const badgeCls = BADGE_CLASS_MAP[item.badgeTone || 'indigo'] || BADGE_CLASS_MAP.indigo;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                  className="w-full text-left p-3.5 rounded-2xl border border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/40 active:scale-[0.99] transition-all flex items-center justify-between gap-3 min-h-[56px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm text-slate-800 leading-snug">
                        {item.title}
                      </span>
                      {item.isHighRisk && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-100 text-rose-700 border border-rose-200">
                          <ShieldAlert size={11} /> K3 Tinggi
                        </span>
                      )}
                    </div>
                    {item.subtitle && (
                      <p className="text-xs text-slate-500 mt-0.5 truncate">{item.subtitle}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${badgeCls}`}
                      >
                        {item.badge}
                      </span>
                    )}
                    <span className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
                      <Check size={14} />
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
