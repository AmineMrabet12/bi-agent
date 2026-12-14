import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { ChartCard } from './charts/Charts';
import { getPublicEmbed } from '../services/api';
import { applyAccent } from '../lib/theme';

/** Read-only dashboard rendered inside a client's website (iframe / embed.js). */
export const EmbedView: React.FC<{ embedId: string }> = ({ embedId }) => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getPublicEmbed(embedId)
      .then((d) => {
        setData(d);
        document.title = d.title || 'Dashboard';
        if (d.brand?.accent) applyAccent(d.brand.accent);
      })
      .catch(() => setError('This dashboard is unavailable.'));
  }, [embedId]);

  // Report our height to the host page so embed.js can size the iframe.
  useEffect(() => {
    if (!rootRef.current || window.parent === window) return;
    const ro = new ResizeObserver(() => {
      const height = Math.ceil(rootRef.current?.getBoundingClientRect().height || 0);
      window.parent.postMessage({ type: 'agentbi:height', id: embedId, height }, '*');
    });
    ro.observe(rootRef.current);
    return () => ro.disconnect();
  }, [embedId, data]);

  const dark = data?.theme === 'dark';
  const charts: any[] = data?.charts || [];
  const kpis = charts.filter((c) => c.type === 'kpi');
  const visuals = charts.filter((c) => c.type !== 'kpi');

  return (
    <div ref={rootRef} className={`${dark ? 'embed-dark' : ''} min-h-[200px] bg-surface-subtle`}>
      <div className="mx-auto max-w-[1400px] p-4 md:p-6">
        {error ? (
          <div className="py-16 text-center text-sm text-ink-muted">{error}</div>
        ) : !data ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[280px] rounded-xl" />)}
          </div>
        ) : (
          <div className="space-y-4">
            <h1 className="text-lg font-semibold tracking-tight text-ink">{data.title}</h1>
            {kpis.length > 0 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {kpis.map((c, i) => <ChartCard key={c.id || i} chart={c} index={i} />)}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {visuals.map((c, i) => (
                <div key={c.id || i} className={c.span === 2 ? 'lg:col-span-2' : ''}>
                  <ChartCard chart={c} index={i} height={c.type === 'table' ? 320 : 260} />
                </div>
              ))}
            </div>
            {data.insights?.length > 0 && (
              <section className="card p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-accent-600" /> Key insights
                </div>
                <ul className="grid gap-2 md:grid-cols-2">
                  {data.insights.map((t: string, i: number) => (
                    <li key={i} className="text-sm leading-relaxed text-ink-soft">{t}</li>
                  ))}
                </ul>
              </section>
            )}
            <div className="pt-1 text-right text-[11px] text-ink-faint">
              Powered by {data.brand?.name || 'Agent BI'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
