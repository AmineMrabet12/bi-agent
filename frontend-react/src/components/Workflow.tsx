import React, { useState, useEffect } from 'react';
import { ModernUploadModal } from './ModernUploadModal';
import { ModelingModal } from './ModelingModal';
import { TCDModal } from './TCDModal';
import { DataQualityModal } from './DataQualityModal';
import { CleaningModal } from './CleaningModal';
import { DashboardView } from './DashboardView';
import { ReportView } from './ReportView';
import { DataSummary } from './DataSummary';
import { ProjectHome } from './ProjectHome';
import { AnimatePresence, motion } from 'framer-motion';
import { getDataMeta, getFullData } from '../services/api';
import toast from 'react-hot-toast';
import { ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Table2, Loader2, Database, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './ErrorBoundary';
import { AgentPowerModal } from './AgentPowerModal';
import { AgentPowerIntroModal } from './AgentPowerIntroModal';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/useStore';
import { LayoutContext } from '../contexts/LayoutContext';

export const Workflow: React.FC = () => {
  const { t } = useTranslation();
  const {
    steps, currentStep, setCurrentStep, setErrorPopup,
    dataSummary, sampleData, fullTableData, setFullTableData,
    cleanedDataSummary, tablesData, cleanedTablesData,
    isMultiTable, selectedTable, tableNames, sessionId,
  } = useStore();

  const [showFirst5Rows, setShowFirst5Rows] = useState(false);
  const [showLoadConfirm, setShowLoadConfirm] = useState(false);
  const [loadMeta, setLoadMeta] = useState<{ row_count: number; column_count: number; memory_mb: number } | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [loadingFull, setLoadingFull] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage] = useState(50);

  const [isAgentPowerOpen, setIsAgentPowerOpen] = useState(false);
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [agentComplete, setAgentComplete] = useState(false);
  const [currentAgentAction, setCurrentAgentAction] = useState<string>('');

  const tableName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;
  const { updateStepStatus } = useStore();

  useEffect(() => {
    setFullTableData(null);
    setCurrentPage(1);
  }, [selectedTable, setFullTableData]);

  const executeAgentPower = async () => {
    if (!sessionId) return;

    setIsAgentPowerOpen(true);
    setAgentComplete(false);
    setAgentLogs(['Initializing Agent Power Sequence...']);

    const addLog = (msg: string) => setAgentLogs(prev => [...prev, msg]);
    const targetTable = isMultiTable ? (selectedTable || tableNames[0]) : undefined;

    try {
      setCurrentAgentAction('Analyzing Data Quality...');
      addLog('Scanning dataset for anomalies and null values...');
      updateStepStatus('data_quality', 'in_progress');
      // @ts-ignore
      const { getDataQuality, applyCleaning, suggestTcd, generateTcd, generateDashboard } = await import('../services/api');
      const dqResult = await getDataQuality(sessionId, targetTable, useStore.getState().dataDictionary);
      useStore.getState().setDataQualityResult(dqResult, targetTable);
      updateStepStatus('data_quality', 'completed');
      addLog('Data Quality scan complete & saved.');

      setCurrentAgentAction('Applying Automated Cleaning...');
      addLog('Triggering default data cleansing parameters...');
      updateStepStatus('cleaning', 'in_progress');
      // @ts-ignore
      const { analyzeData } = await import('../services/api');
      const analysisData = await analyzeData(sessionId, targetTable, false, 'Auto-clean missing values and standardizations');
      const analysisPayload = analysisData?.proposal;
      const allOps = analysisPayload?.operations || analysisPayload?.cleaning_operations || [];
      const safeOps = Array.isArray(allOps) ? allOps : [];
      const cleanResult = await applyCleaning(sessionId, safeOps, targetTable);

      const store = useStore.getState();
      if (store.isMultiTable && targetTable && cleanResult.summary) {
        const currentCleanedTablesData = store.cleanedTablesData || {};
        store.setCleanedTablesData({
          ...currentCleanedTablesData,
          [targetTable]: {
            ...currentCleanedTablesData[targetTable],
            summary: cleanResult.summary,
            shape: cleanResult.shape,
            columns: cleanResult.columns,
          },
        });
        store.setCleanedDataSummary(cleanResult.summary);
      } else if (cleanResult.summary) {
        store.setCleanedDataSummary(cleanResult.summary);
      }
      store.addAppliedCleaningOperations(safeOps, targetTable);
      updateStepStatus('cleaning', 'completed', cleanResult);
      addLog(`Data successfully cleaned — ${safeOps.length} operations applied.`);

      setCurrentAgentAction('Designing Pivot Tables...');
      addLog('Generating AI-suggested TCD layouts...');
      updateStepStatus('tcd', 'in_progress');
      const tcdRes = await suggestTcd(sessionId, targetTable, true);
      const tcdSuggestions = tcdRes?.suggestions || [];
      useStore.getState().setTcdSuggestions(tcdSuggestions);
      if (tcdSuggestions.length > 0) {
        addLog(`Found ${tcdSuggestions.length} Pivot strategies. Generating all...`);
        const tcdResult = await generateTcd(sessionId, tcdSuggestions, targetTable, true);
        useStore.getState().setGeneratedTcds(tcdResult?.tcds || []);
        addLog('Pivot Table generated and saved.');
      } else {
        addLog('No ideal Pivot Table layouts found. Skipping...');
      }
      updateStepStatus('tcd', 'completed');

      setCurrentAgentAction('Constructing Dashboard...');
      addLog('Assembling charts, metrics, and interactive dashboard layout...');
      updateStepStatus('dashboard', 'in_progress');
      const dashData = await generateDashboard(sessionId, targetTable, useStore.getState().dataDictionary);

      if (dashData && dashData.charts && Array.isArray(dashData.charts)) {
        useStore.getState().setDashboard(dashData, targetTable);
        addLog('Dashboard successfully constructed.');
        updateStepStatus('dashboard', 'completed');

        setCurrentAgentAction('Writing Executive Report...');
        addLog('Synthesizing Dashboard insights into an Executive Summary...');
        updateStepStatus('report', 'in_progress');
        // @ts-ignore
        const { generateReport } = await import('../services/api');
        const repKey = JSON.stringify(dashData.charts.map((c: any) => [c.id, c.title, c.type]));
        const repData = await generateReport(dashData.charts, sessionId, targetTable);
        useStore.getState().setReportCache({ ...repData, key: repKey }, repKey, targetTable);
        addLog('Executive Report drafted successfully.');
        updateStepStatus('report', 'completed');
      } else {
        throw new Error('Invalid Dashboard generated.');
      }

      setCurrentAgentAction('Sequence complete');
      addLog('Agent Power cycle finalized gracefully.');
      setAgentComplete(true);
    } catch (e: any) {
      console.error('Agent Power Failed:', e);
      addLog(`Agent Power stopped: ${e?.response?.data?.detail || e.message || 'Unknown error'}`);
      setCurrentAgentAction('Process Terminated early.');
      setAgentComplete(true);
    }
  };

  const handleLoadAllClick = async () => {
    if (!sessionId) return;
    setLoadingMeta(true);
    try {
      const meta = await getDataMeta(sessionId, tableName);
      setLoadMeta(meta);
      setShowLoadConfirm(true);
    } catch (e: any) {
      setErrorPopup(e.response?.data?.detail || 'Failed to get data size');
    } finally {
      setLoadingMeta(false);
    }
  };

  const handleConfirmLoad = async () => {
    if (!sessionId) return;
    setLoadingFull(true);
    try {
      const res = await getFullData(sessionId, tableName);
      if (res && res.rows && Array.isArray(res.rows)) {
        setFullTableData(res.rows);
        toast.success(`Loaded ${res.rows.length} rows`);
      } else {
        toast.error('Received empty or invalid data from server');
      }
      setShowLoadConfirm(false);
      setLoadMeta(null);
    } catch (e: any) {
      setErrorPopup(e.response?.data?.detail || 'Failed to load full data');
    } finally {
      setLoadingFull(false);
    }
  };

  const drawerOpen = currentStep >= 0 && currentStep <= 4;
  const lang = useStore.getState().language === 'fr' ? 'fr' : 'en';
  const stepTitles = lang === 'fr'
    ? ['Importer les données', 'Modéliser les tables', 'Qualité des données', 'Nettoyer les données', 'Tableaux croisés']
    : ['Import data', 'Model tables', 'Data quality', 'Clean data', 'Pivot tables'];
  // Wide steps (relationship canvas, cleaning plan, pivot previews) get a wider panel.
  const drawerWidth = ['min(720px, 100vw)', 'min(1200px, 100vw)', 'min(880px, 100vw)', 'min(960px, 100vw)', 'min(1000px, 100vw)'][Math.max(0, currentStep)] || 'min(720px, 100vw)';

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) setCurrentStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, setCurrentStep]);

  // Dashboard and report are full pages inside the project.
  if (currentStep === 5) {
    return (
      <ErrorBoundary componentName="DashboardView">
        <div className="h-full overflow-y-auto">
          <DashboardView />
        </div>
      </ErrorBoundary>
    );
  }
  if (currentStep === 6) {
    return (
      <div className="h-full overflow-y-auto">
        <ReportView />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
        {/* Project home: next step, pipeline checklist and data details */}
        <div className="flex-1 overflow-y-auto">
          <ProjectHome onRunAll={executeAgentPower} />
          {(dataSummary || tablesData) && (
            <div className="mx-auto max-w-6xl space-y-5 px-4 pb-10 md:px-8">
              <h2 className="pt-2 text-sm font-semibold text-ink">{lang === 'fr' ? 'Détails des données' : 'Data details'}</h2>
                  {/* Data table preview */}
                  {(() => {
                    const first5 = isMultiTable && tablesData && (selectedTable || tableNames[0])
                      ? (tablesData[selectedTable || tableNames[0]]?.sample_data ?? null)
                      : sampleData;
                    if (!first5 || !Array.isArray(first5) || first5.length === 0) return null;
                    const displayData = fullTableData && fullTableData.length > 0 ? fullTableData : first5;
                    const columns = Object.keys(displayData[0] || {});
                    if (columns.length === 0) return null;
                    const isScrollable = fullTableData && fullTableData.length > 5;
                    return (
                      <div className="card overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setShowFirst5Rows(v => !v)}
                          className="w-full flex items-center justify-between px-5 py-3.5 text-left hover:bg-zinc-50 transition-colors"
                        >
                          <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                            <Table2 className="w-4 h-4 text-ink-muted" />
                            {t('showFirst5')}
                            {fullTableData?.length ? (
                              <span className="text-xs font-normal text-gray-400 ml-1">({fullTableData.length} rows loaded)</span>
                            ) : null}
                          </span>
                          <span className="text-gray-400">
                            {showFirst5Rows ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                        </button>
                        {showFirst5Rows && (
                          <div className="border-t border-gray-100 px-6 pb-5 pt-4">
                            <ErrorBoundary componentName="DataTable">
                              <div className={`rounded-lg border border-gray-100 overflow-x-auto bg-gray-50 ${isScrollable ? 'overflow-y-auto max-h-80' : ''}`}>
                                <table className="w-full text-sm text-left border-collapse">
                                  <thead className={`text-gray-600 ${isScrollable ? 'sticky top-0 z-10 bg-gray-50' : ''}`}>
                                    <tr className="bg-gray-50">
                                      {columns.map(col => (
                                        <th key={col} className="px-4 py-2.5 font-semibold whitespace-nowrap border-b border-gray-200">{col}</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="text-gray-700 divide-y divide-gray-100">
                                    {displayData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage).map((row: any, i: number) => (
                                      <tr key={i} className="hover:bg-white transition-colors">
                                        {columns.map(col => (
                                          <td key={col} className="px-4 py-2 whitespace-nowrap max-w-xs truncate" title={String(row[col] ?? '')}>
                                            {row[col] != null ? String(row[col]) : <span className="text-gray-300">—</span>}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              <div className="flex justify-between items-center mt-3">
                                <div className="flex items-center gap-2 text-sm text-gray-500">
                                  {fullTableData?.length && (
                                    <>
                                      <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="px-2 py-1 rounded hover:bg-gray-100 disabled:opacity-40 flex items-center gap-1">
                                        <ChevronLeft className="w-3.5 h-3.5" /> Prev
                                      </button>
                                      <span className="text-xs">Page {currentPage} of {Math.ceil(displayData.length / rowsPerPage)}</span>
                                      <button onClick={() => setCurrentPage(p => Math.min(Math.ceil(displayData.length / rowsPerPage), p + 1))} disabled={currentPage >= Math.ceil(displayData.length / rowsPerPage)} className="px-2 py-1 rounded hover:bg-gray-100 disabled:opacity-40 flex items-center gap-1">
                                        Next <ChevronRight className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                                <div className="flex gap-2">
                                  {!fullTableData?.length ? (
                                    <button type="button" onClick={handleLoadAllClick} disabled={loadingMeta || !sessionId} className="flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50">
                                      {loadingMeta ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                                      {t('loadAllData')}
                                    </button>
                                  ) : (
                                    <button type="button" onClick={() => { setFullTableData(null); setCurrentPage(1); }} className="flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors">
                                      {t('showFirst5')}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </ErrorBoundary>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Original Data Summary */}
                  {steps[0].status === 'completed' && (dataSummary || tablesData) && (
                    <DataSummary
                      summary={dataSummary}
                      isMultiTable={isMultiTable}
                      tableName={selectedTable || undefined}
                      tablesData={tablesData || undefined}
                      title={t('originalDataSummary')}
                    />
                  )}

                  {/* Cleaned Data Summary */}
                  {steps[3].status === 'completed' && (() => {
                    const activeName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;
                    const hasCleanedData = isMultiTable && activeName && cleanedTablesData
                      ? !!cleanedTablesData[activeName]
                      : !!cleanedDataSummary;

                    if (hasCleanedData) {
                      return (
                        <DataSummary
                          summary={cleanedDataSummary}
                          isMultiTable={isMultiTable}
                          tableName={selectedTable || undefined}
                          tablesData={cleanedTablesData || undefined}
                          title={t('cleanedDataSummary')}
                          isCleaned={true}
                          onReanalyze={() => setCurrentStep(3)}
                        />
                      );
                    } else if (isMultiTable && activeName && (cleanedDataSummary || (cleanedTablesData && Object.keys(cleanedTablesData).length > 0))) {
                      return (
                        <div className="card p-8 text-center">
                          <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-accent-50 mb-4">
                            <Sparkles className="w-5 h-5 text-accent-600" />
                          </div>
                          <h3 className="text-lg font-bold text-gray-900 mb-2">"{activeName}" is not cleaned yet</h3>
                          <p className="text-gray-500 mb-5 max-w-sm mx-auto text-sm">You've cleaned other tables, but this one still uses the original raw data.</p>
                          <button onClick={() => setCurrentStep(3)} className="btn btn-accent mx-auto">
                            <Sparkles className="w-4 h-4" />
                            Clean "{activeName}"
                          </button>
                        </div>
                      );
                    }
                    return null;
                  })()}
            </div>
          )}
        </div>

        {/* Step side panel: steps 0–4 stay mounted so their state survives closing the panel */}
        <AnimatePresence>
          {drawerOpen && (
            <motion.div
              key="scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setCurrentStep(-1)}
              className="fixed inset-0 z-40 bg-zinc-950/25 backdrop-blur-[1px]"
            />
          )}
        </AnimatePresence>
        <motion.aside
          data-tour="step-panel"
          role="dialog"
          aria-label={drawerOpen ? stepTitles[currentStep] : undefined}
          aria-hidden={!drawerOpen}
          initial={false}
          animate={{ x: drawerOpen ? 0 : '104%' }}
          transition={{ type: 'tween', duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          style={{ width: drawerWidth }}
          className={`fixed inset-y-0 right-0 z-[45] flex flex-col bg-white shadow-[-12px_0_40px_-12px_rgba(0,0,0,0.18)] ${drawerOpen ? '' : 'pointer-events-none'}`}
        >
          <LayoutContext.Provider
            value={{
              panelMode: true,
              eyebrow: drawerOpen ? (lang === 'fr' ? `Étape ${currentStep + 1} sur 7` : `Step ${currentStep + 1} of 7`) : undefined,
              fallbackTitle: drawerOpen ? stepTitles[currentStep] : undefined,
            }}
          >
            <ModernUploadModal />
            <ModelingModal />
            <DataQualityModal />
            <CleaningModal />
            <TCDModal />
          </LayoutContext.Provider>
        </motion.aside>

        {/* Load all data confirmation */}
        {showLoadConfirm && loadMeta && (
          <>
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[100]" onClick={() => setShowLoadConfirm(false)} />
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 pointer-events-none">
              <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 pointer-events-auto" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-semibold text-gray-800 mb-3">Load full dataset?</h3>
                <p className="text-gray-600 text-sm mb-2">Size: <strong>{loadMeta.row_count.toLocaleString()} rows</strong>, <strong>{loadMeta.column_count} columns</strong>.</p>
                <p className="text-gray-600 text-sm mb-5">Estimated RAM: <strong>~{loadMeta.memory_mb} MB</strong>. Large data may slow down the browser.</p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => { setShowLoadConfirm(false); setLoadMeta(null); }} className="btn btn-secondary">Cancel</button>
                  <button type="button" onClick={handleConfirmLoad} disabled={loadingFull} className="btn btn-accent">
                    {loadingFull ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    Continue
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        <AgentPowerIntroModal />
        <AgentPowerModal
          isOpen={isAgentPowerOpen}
          onClose={() => setIsAgentPowerOpen(false)}
          logs={agentLogs}
          isComplete={agentComplete}
          currentAction={currentAgentAction}
        />
      </div>
  );
};
