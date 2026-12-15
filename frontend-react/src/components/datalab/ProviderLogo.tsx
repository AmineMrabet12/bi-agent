/**
 * Provider and service marks. Letter tiles in each provider's colour until the official
 * AWS / Google Cloud / Azure architecture icons are added (their usage terms need checking).
 */
import React from 'react';

const MARKS: Record<string, { text: string; bg: string; fg: string; label: string }> = {
  aws: { text: 'aws', bg: '#232F3E', fg: '#FF9900', label: 'Amazon Web Services' },
  gcp: { text: 'GC', bg: '#E8F0FE', fg: '#1A73E8', label: 'Google Cloud' },
  azure: { text: 'Az', bg: '#E5F1FB', fg: '#0078D4', label: 'Microsoft Azure' },
  snowflake: { text: 'S', bg: '#E6F6FC', fg: '#1A9FD6', label: 'Snowflake' },
  bigquery: { text: 'BQ', bg: '#EEF3FE', fg: '#3B78E7', label: 'BigQuery' },
  sql: { text: 'Pg', bg: '#EAF0F6', fg: '#336791', label: 'PostgreSQL' },
};

export const ProviderLogo: React.FC<{ id: string; size?: 'sm' | 'md' | 'lg'; className?: string }> = ({ id, size = 'md', className = '' }) => {
  const m = MARKS[id] || { text: id.slice(0, 2).toUpperCase(), bg: '#f4f4f5', fg: '#52525b', label: id };
  const box = size === 'sm' ? 'h-7 w-7 text-[10px]' : size === 'lg' ? 'h-11 w-11 text-sm' : 'h-9 w-9 text-xs';
  return (
    <span
      role="img"
      aria-label={m.label}
      title={m.label}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg font-bold tracking-tight ${box} ${className}`}
      style={{ background: m.bg, color: m.fg }}
    >
      {m.text}
    </span>
  );
};
