'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface EnterpriseModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  disableClose?: boolean;
  children: React.ReactNode;
}

export function EnterpriseModal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-lg',
  disableClose = false,
  children,
}: EnterpriseModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, disableClose, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
      onClick={() => !disableClose && onClose()}
    >
      <div
        className={`relative bg-white rounded-2xl shadow-modal w-full ${maxWidthClass} border border-slate-200/90 overflow-hidden animate-in zoom-in-95 slide-in-from-bottom-2 duration-200 my-auto`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="h-1.5 w-full bg-executive-gradient" />

        {title && (
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {icon && (
                <div
                  className="p-2 rounded-xl shrink-0"
                  style={{ backgroundColor: 'var(--brand-soft-bg)', color: 'var(--brand-accent)' }}
                >
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-base md:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                  {title}
                </h2>
                {subtitle && <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={disableClose}
              aria-label="Tutup dialog"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors disabled:opacity-40 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
