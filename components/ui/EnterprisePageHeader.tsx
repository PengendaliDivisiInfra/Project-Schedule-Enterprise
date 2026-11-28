'use client';

import React from 'react';

interface EnterprisePageHeaderProps {
  title: string;
  subtitle?: string;
  badge?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function EnterprisePageHeader({
  title,
  subtitle,
  badge,
  icon,
  actions,
  className = '',
}: EnterprisePageHeaderProps) {
  return (
    <div className={`executive-hero p-5 md:p-6 ${className}`}>
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          {icon && (
            <div className="p-3 rounded-2xl badge-auto-contrast shrink-0 flex items-center justify-center">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            {badge && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider badge-auto-contrast mb-1.5">
                {badge}
              </span>
            )}
            <h1 className="text-xl md:text-2xl font-extrabold tracking-tight text-auto-contrast leading-tight">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs md:text-sm text-auto-muted mt-1 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
