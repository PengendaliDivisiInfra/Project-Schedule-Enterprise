'use client';

import React from 'react';
import Link from 'next/link';

export interface EnterpriseTabItem {
  id: string;
  label: string;
  href?: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

interface EnterpriseTabsProps {
  items: EnterpriseTabItem[];
  activeId: string;
  onChange?: (id: string) => void;
  className?: string;
}

export function EnterpriseTabs({
  items,
  activeId,
  onChange,
  className = '',
}: EnterpriseTabsProps) {
  return (
    <div className={`executive-tabs-shell custom-scrollbar ${className}`} role="tablist">
      {items.map((tab) => {
        const isActive = tab.id === activeId;
        const classes = `executive-tab-item ${isActive ? 'executive-tab-active' : ''}`;

        const content = (
          <>
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span
                className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                  isActive ? 'badge-auto-contrast' : 'bg-slate-200/80 text-slate-600'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </>
        );

        if (tab.href) {
          return (
            <Link key={tab.id} href={tab.href} className={classes} role="tab" aria-selected={isActive}>
              {content}
            </Link>
          );
        }

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange?.(tab.id)}
            className={classes}
            role="tab"
            aria-selected={isActive}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
