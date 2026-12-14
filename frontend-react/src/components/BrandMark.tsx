import React from 'react';
import { useBrand } from '../lib/theme';

export const BrandMark: React.FC<{ className?: string }> = ({ className = '' }) => {
  const brand = useBrand();
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {brand.logo_url ? (
        <img src={brand.logo_url} alt={brand.name} className="h-7 w-auto max-w-[140px] object-contain" />
      ) : (
        <>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white">
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
              <rect x="1" y="8" width="3.5" height="7" rx="1" />
              <rect x="6.25" y="4" width="3.5" height="11" rx="1" />
              <rect x="11.5" y="1" width="3.5" height="14" rx="1" style={{ fill: 'rgb(var(--accent-400))' }} />
            </svg>
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-ink">{brand.name}</span>
        </>
      )}
    </div>
  );
};
