'use client';

import React from 'react';
import Link from 'next/link';
import { FolderOpen } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
  actionHref,
  secondaryLabel,
  onSecondaryAction,
  compact = false,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'py-10 px-4' : 'py-16 px-6'
      } ${className}`}
    >
      <div
        className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4 border shadow-sm"
        style={{
          backgroundColor: 'var(--brand-soft-bg)',
          borderColor: 'var(--brand-soft-border)',
          color: 'var(--brand-accent)',
        }}
      >
        {icon || <FolderOpen size={28} />}
      </div>

      <h3 className="text-base md:text-lg font-extrabold text-slate-800 tracking-tight mb-1.5">
        {title}
      </h3>

      {description && (
        <p className="text-xs md:text-sm text-slate-500 max-w-md leading-relaxed mb-5">
          {description}
        </p>
      )}

      {(actionLabel || secondaryLabel) && (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {actionLabel && actionHref ? (
            <Link
              href={actionHref}
              className="btn-executive-gradient px-5 py-2.5 rounded-xl text-xs md:text-sm font-bold inline-flex items-center gap-2"
            >
              {actionLabel}
            </Link>
          ) : actionLabel && onAction ? (
            <button
              type="button"
              onClick={onAction}
              className="btn-executive-gradient px-5 py-2.5 rounded-xl text-xs md:text-sm font-bold inline-flex items-center gap-2"
            >
              {actionLabel}
            </button>
          ) : null}

          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="px-4 py-2.5 rounded-xl text-xs md:text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition-colors"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
