/**
 * Apply imported data to the current project. Shared by file uploads, live data
 * sources, industry templates and reopened projects (server-side snapshots).
 */
import { useStore } from '../store/useStore';

export interface ImportResult {
  session_id: string;
  summary?: any;
  sample_data?: any[];
  is_multi_table?: boolean;
  table_names?: string[];
  tables?: Record<string, any>;
}

/** A new import: marks the upload step done and opens the data dictionary. */
export function applyImport(result: ImportResult, opts: { dataSourceId?: string | null; templateId?: string | null } = {}) {
  const s = useStore.getState();
  s.setSessionId(result.session_id);
  s.updateStepStatus('upload', 'completed', result);
  if (result.summary) s.setDataSummary(result.summary);
  s.setSampleData(result.sample_data && !result.is_multi_table ? result.sample_data : null);
  if (result.is_multi_table) s.setMultiTable(true, result.table_names || []);
  else {
    s.setMultiTable(false, []);
    s.updateStepStatus('modeling', 'skipped');
  }
  s.setDataSourceId(opts.dataSourceId ?? null);
  s.setTemplateId(opts.templateId ?? null);
  s.setCurrentStep(-1);
  if (!result.is_multi_table) s.setIsDictionaryModalOpen(true);
}

/** Data of a reopened project: restores the session without touching the pipeline. */
export function applySnapshot(data: {
  session_id: string; is_multi_table: boolean; table_names: string[]; tables: Record<string, any>;
}) {
  const s = useStore.getState();
  s.setSessionId(data.session_id);
  if (data.is_multi_table) {
    s.setTablesData(data.tables);
    const cleaned = Object.fromEntries(
      Object.entries(data.tables).filter(([, t]: any) => t.cleaned_summary).map(([k, t]: any) => [k, { summary: t.cleaned_summary }]),
    );
    s.setCleanedTablesData(Object.keys(cleaned).length ? cleaned : null);
    return;
  }
  const main = data.tables.__main__ || Object.values(data.tables)[0];
  if (!main) return;
  s.setDataSummary(main.summary);
  s.setSampleData(main.sample_data);
  if (main.cleaned_summary) s.setCleanedDataSummary(main.cleaned_summary);
}
