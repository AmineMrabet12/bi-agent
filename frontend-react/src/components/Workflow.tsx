import React, { useState, useEffect, useRef } from 'react';
import { WorkflowBox } from './WorkflowBox';
import { useStore } from '../store/useStore';
import { ModernUploadModal } from './ModernUploadModal';
import { ModelingModal } from './ModelingModal';
import { TCDModal } from './TCDModal';
import { DataQualityModal } from './DataQualityModal';
import { CleaningModal } from './CleaningModal';
import { DashboardView } from './DashboardView';
import { ReportView } from './ReportView';
import { DataSummary } from './DataSummary';
import { getDataMeta, getFullData, autoModel } from '../services/api';
import toast from 'react-hot-toast';
import { ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Table2, Loader2, Database, Sparkles, Zap } from 'lucide-react';
import { ErrorBoundary } from './ErrorBoundary';
import { AgentPowerModal } from './AgentPowerModal';
import { AgentPowerIntroModal } from './AgentPowerIntroModal';

export const Workflow: React.FC = () => {
  const { steps, currentStep, setCurrentStep, setErrorPopup, dataSummary, sampleData, fullTableData, setFullTableData, cleanedDataSummary, tablesData, cleanedTablesData, isMultiTable, selectedTable, tableNames, sessionId, hasSeenAgentPowerIntro } = useStore();
  const [showFirst5Rows, setShowFirst5Rows] = useState(false);
  const [showLoadConfirm, setShowLoadConfirm] = useState(false);
  const [loadMeta, setLoadMeta] = useState<{ row_count: number; column_count: number; memory_mb: number } | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [loadingFull, setLoadingFull] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage] = useState(50);

  // Agent Power States
  const [isAgentPowerOpen, setIsAgentPowerOpen] = useState(false);
  const [agentLogs, setAgentLogs] = useState<string[]>([]);
  const [agentComplete, setAgentComplete] = useState(false);
  const [currentAgentAction, setCurrentAgentAction] = useState<string>('');
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);

  const checkScroll = () => {
    if (scrollContainerRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(Math.ceil(scrollLeft + clientWidth) < scrollWidth);
    }
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll);
    // slight delay to allow rendering to complete
    const timeout = setTimeout(checkScroll, 100);
    return () => {
      window.removeEventListener('resize', checkScroll);
      clearTimeout(timeout);
    };
  }, [steps]);

  const tableName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;

  const { autoModelingStatus, setAutoModelingStatus, setModelingEdges, updateStepStatus, setModelSchema } = useStore();

  useEffect(() => {
    setFullTableData(null);
    setCurrentPage(1);
  }, [selectedTable, setFullTableData]);

  // Auto-modeling effect
  useEffect(() => {
    if (sessionId && isMultiTable && tableNames.length >= 2 && autoModelingStatus === 'idle') {
      const runAutoModel = async () => {
        setAutoModelingStatus('analyzing');
        updateStepStatus('modeling', 'in_progress');

        try {
          const result = await autoModel(sessionId, tableNames);

          if (result.joins && result.joins.length > 0) {
            const newEdges = result.joins.map((join: any, i: number) => ({
              id: `e-auto-${i}-${Date.now()}`,
              source: join.left_table,
              target: join.right_table,
              sourceHandle: `${join.left_key}-source`,
              targetHandle: `${join.right_key}-target`,
              type: 'smoothstep',
              animated: true,
              style: { stroke: '#2563eb', strokeWidth: 2 },
              markerEnd: { type: 'arrowclosed', color: '#2563eb' },
              data: {
                joinType: join.join_type || 'inner',
                cardinality: join.cardinality || 'many_to_one'
              },
              label: `${(join.cardinality || 'many_to_one').replace(/_/g, ':')} (${join.join_type || 'inner'})`
            }));
            setModelingEdges(newEdges);

            if (result.schema_suggestion) {
              setModelSchema(result.schema_suggestion);
              toast.success('AI Agent suggested a schema structure!', { icon: '🧠' });
            }

            toast.success(`AI Agent detected ${newEdges.length} relationships!`, { icon: '🤖' });
            updateStepStatus('modeling', 'review');
          } else {
            // No joins found
            toast('No obvious relationships detected.', { icon: 'ℹ️' });
            updateStepStatus('modeling', 'pending');
          }
          setAutoModelingStatus('completed');
        } catch (error) {
          console.error('Auto-modeling error:', error);
          setAutoModelingStatus('error');
          updateStepStatus('modeling', 'pending');
          toast.error('Auto-modeling failed. Please model manually.');
        }
      };
      runAutoModel();
    }
  }, [sessionId, isMultiTable, tableNames, autoModelingStatus]);

  const executeAgentPower = async () => {
    if (!sessionId) return;

    setIsAgentPowerOpen(true);
    setAgentComplete(false);
    setAgentLogs(['Initializing Agent Power Sequence...']);

    const addLog = (msg: string) => setAgentLogs(prev => [...prev, msg]);
    const targetTable = isMultiTable ? (selectedTable || tableNames[0]) : undefined;

    try {
      // 1. Data Quality
      setCurrentAgentAction('Analyzing Data Quality...');
      addLog('Scanning dataset for anomalies and null values...');
      updateStepStatus('data_quality', 'in_progress');
      // @ts-ignore
      const { getDataQuality, applyCleaning, suggestTcd, generateTcd, generateDashboard } = await import('../services/api');
      const dqResult = await getDataQuality(sessionId, targetTable);
      useStore.getState().setDataQualityResult(dqResult, targetTable);
      updateStepStatus('data_quality', 'completed');
      addLog('Data Quality scan complete & saved.');

      // 2. Data Cleaning
      setCurrentAgentAction('Applying Automated Cleaning...');
      addLog('Triggering default data cleansing parameters...');
      updateStepStatus('cleaning', 'in_progress');

      // @ts-ignore
      const { analyzeData } = await import('../services/api');
      const analysisData = await analyzeData(sessionId, targetTable, false, 'Auto-clean missing values and standardizations');
      const analysisPayload = analysisData?.proposal;
      const allOps = analysisPayload?.operations || analysisPayload?.cleaning_operations || [];
      const safeOps = Array.isArray(allOps) ? allOps : [];
      // Apply operations
      const cleanResult = await applyCleaning(sessionId, safeOps, targetTable);

      const store = useStore.getState();
      if (store.isMultiTable && targetTable && cleanResult.summary) {
        const currentCleanedTablesData = store.cleanedTablesData || {};
        const updatedCleanedTablesData = {
          ...currentCleanedTablesData,
          [targetTable]: {
            ...currentCleanedTablesData[targetTable],
            summary: cleanResult.summary,
            shape: cleanResult.shape,
            columns: cleanResult.columns,
          }
        };
        store.setCleanedTablesData(updatedCleanedTablesData);
        store.setCleanedDataSummary(cleanResult.summary);
      } else if (cleanResult.summary) {
        store.setCleanedDataSummary(cleanResult.summary);
      }

      store.addAppliedCleaningOperations(safeOps, targetTable);
      updateStepStatus('cleaning', 'completed', cleanResult);
      addLog(`Data successfully cleaned resulting in ${safeOps.length} operations applied.`);

      // 3. Pivot Tables (TCD)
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

      // 4. Dashboard Generate
      setCurrentAgentAction('Constructing Dashboard...');
      addLog('Assembling charts, metrics, and interactive dashboard layout...');
      updateStepStatus('dashboard', 'in_progress');

      const dashData = await generateDashboard(sessionId, targetTable);

      if (dashData && dashData.charts && Array.isArray(dashData.charts)) {
        useStore.getState().setDashboard(dashData, targetTable);
        addLog('Dashboard successfully constructed.');
        updateStepStatus('dashboard', 'completed');

        // 5. Report Generate
        setCurrentAgentAction('Writing Executive Report...');
        addLog('Synthesizing Dashboard insights into an Executive Summary...');
        updateStepStatus('report', 'in_progress');

        // @ts-ignore
        const { generateReport } = await import('../services/api');
        const reportChartsMeta = dashData.charts.map((c: any) => ({
          title: c.title || 'Untitled',
          type: c.type || 'bar'
        }));

        const repData = await generateReport(
          reportChartsMeta,
          sessionId,
          targetTable
        );
        useStore.getState().setReportCache(repData, 'auto-generated', targetTable);
        addLog('Executive Report drafted successfully.');
        updateStepStatus('report', 'completed');

      } else {
        throw new Error("Invalid Dashboard generated.");
      }

      // Finish Sequence
      setCurrentAgentAction('Sequence Complete ✨');
      addLog('Agent Power cycle finalized gracefully.');
      setAgentComplete(true);

    } catch (e: any) {
      console.error('Agent Power Failed:', e);
      addLog(`❌ Agent Power encountered an error: ${e.message || 'Unknown error'}`);
      setCurrentAgentAction('Process Terminated early.');
      // Stop the process but allow them to close it
      setAgentComplete(true);
    }
  };

  const handleLoadAllClick = async () => {
    console.log('handleLoadAllClick called', { sessionId, tableName });
    if (!sessionId) return;
    setLoadingMeta(true);
    try {
      const meta = await getDataMeta(sessionId, tableName);
      console.log('getDataMeta result:', meta);
      setLoadMeta(meta);
      setShowLoadConfirm(true);
    } catch (e: any) {
      console.error('getDataMeta failed:', e);
      setErrorPopup(e.response?.data?.detail || 'Failed to get data size');
    } finally {
      setLoadingMeta(false);
    }
  };

  const handleConfirmLoad = async () => {
    console.log('handleConfirmLoad called');
    if (!sessionId) return;
    setLoadingFull(true);
    try {
      console.log('Calling getFullData...');
      const res = await getFullData(sessionId, tableName);
      console.log('getFullData response:', res);

      if (res && res.rows && Array.isArray(res.rows)) {
        console.log(`Setting fullTableData with ${res.rows.length} rows`);
        setFullTableData(res.rows);
        toast.success(`Loaded ${res.rows.length} rows`);
      } else {
        console.warn('getFullData returned invalid data:', res);
        toast.error('Received empty or invalid data from server');
      }

      setShowLoadConfirm(false);
      setLoadMeta(null);
    } catch (e: any) {
      console.error('getFullData failed:', e);
      setErrorPopup(e.response?.data?.detail || 'Failed to load full data');
    } finally {
      setLoadingFull(false);
    }
  };

  const handleBoxClick = (index: number) => {
    // If clicking the same box that's already open, close it
    if (currentStep === index) {
      setCurrentStep(-1);
      return;
    }

    // Don't allow clicking on skipped steps (they're informational only), except Data Quality (2), Clean Data (3) and TCD (4) — user can open them to run later
    if (steps[index].status === 'skipped' && index !== 2 && index !== 3 && index !== 4) {
      toast(`${steps[index].name} was skipped (not needed for this workflow)`, { icon: 'ℹ️' });
      return;
    }

    // Exception: allow opening TCD (step 4) even when Cleaning (step 3) is pending — user can skip cleaning and generate TCD from original data
    // allow opening Dashboard (step 5) even when TCD/Cleaning are pending
    const prevStepDone = index === 0 ||
      steps[index - 1].status === 'completed' ||
      steps[index - 1].status === 'skipped' ||
      (index === 4 && steps[3].status === 'pending') ||
      (index === 5 && (steps[4].status === 'pending' || steps[3].status === 'pending'));

    if (prevStepDone || index === currentStep) {
      setCurrentStep(index);
    } else {
      setErrorPopup(`Please complete ${steps[index - 1].name} first`);
    }
  };

  // Show dashboard view when dashboard box is clicked (step 5)
  if (currentStep === 5) {
    return (
      <ErrorBoundary componentName="DashboardView">
        <DashboardView />
      </ErrorBoundary>
    );
  }

  // Show report view when report box is clicked (step 6)
  if (currentStep === 6) {
    return <ReportView />;
  }

  // If dashboard is completed but user is not on dashboard step, show workflow
  // (This allows going back from completed dashboard)

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-600 via-blue-600 to-indigo-700 p-8 pt-20 sm:pt-8 relative">
      <div className="max-w-7xl mx-auto">

        {/* Agent Power Button */}
        {steps[0].status === 'completed' && (() => {
          const isIntroOpen = !hasSeenAgentPowerIntro;
          return (
            <div className={`absolute top-6 left-6 hidden sm:block transition-all duration-500 ${isIntroOpen ? 'z-[201]' : 'z-10'}`}>
              <button
                onClick={executeAgentPower}
                className={`group flex items-center gap-2 bg-gradient-to-r from-teal-400 to-emerald-500 hover:from-teal-300 hover:to-emerald-400 text-white font-bold shadow-lg shadow-emerald-500/30 transition-all ${isIntroOpen
                    ? 'px-6 py-3 rounded-2xl ring-4 ring-emerald-400 ring-offset-4 ring-offset-purple-600 scale-105 animate-pulse'
                    : 'px-5 py-2.5 rounded-full hover:-translate-y-0.5'
                  }`}
              >
                <Zap className={`w-5 h-5 ${isIntroOpen ? '' : 'group-hover:animate-pulse'}`} />
                <span>Agent Power</span>
              </button>
            </div>
          );
        })()}

        {/* Mobile Agent Power Button */}
        {steps[0].status === 'completed' && (() => {
          const isIntroOpen = !hasSeenAgentPowerIntro;
          return (
            <div className={`absolute top-24 left-1/2 -translate-x-1/2 sm:hidden transition-all duration-500 ${isIntroOpen ? 'z-[201]' : 'z-10'}`}>
              <button
                onClick={executeAgentPower}
                className={`group flex items-center gap-2 bg-gradient-to-r from-teal-400 to-emerald-500 text-white font-bold shadow-lg shadow-emerald-500/30 transition-all ${isIntroOpen
                    ? 'px-8 py-3 rounded-2xl ring-4 ring-emerald-400 ring-offset-4 ring-offset-purple-600 scale-105 animate-pulse'
                    : 'px-6 py-2 rounded-full'
                  }`}
              >
                <Zap className="w-5 h-5" />
                <span>Agent Power</span>
              </button>
            </div>
          );
        })()}

        <div className="text-center mb-12 px-16 sm:px-0">
          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">BI Agent Pipeline</h1>
          <p className="text-base sm:text-xl text-blue-100">Transform your data into actionable insights</p>
        </div>

        <div className="relative mb-12 group">
          {canScrollLeft && (
            <div className="absolute left-0 top-1/2 -translate-y-1/2 z-20 pointer-events-none flex items-center justify-start -ml-2 sm:-ml-6">
              <button
                type="button"
                className="pointer-events-auto bg-white/20 hover:bg-white/40 text-white p-2 md:p-3 rounded-full shadow-xl backdrop-blur-md transition-all"
                onClick={() => scrollContainerRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}
              >
                <ChevronLeft className="w-5 h-5 md:w-6 md:h-6" />
              </button>
            </div>
          )}

          <div
            ref={scrollContainerRef}
            onScroll={checkScroll}
            className="flex flex-nowrap items-center w-full overflow-x-auto pb-4 pt-4 px-2 snap-x snap-mandatory [&::-webkit-scrollbar]:hidden"
            style={{
              minWidth: 0,
              scrollbarWidth: 'none',
              msOverflowStyle: 'none'
            }}
          >
            {steps.map((step, index) => (
              <React.Fragment key={step.id}>
                {index > 0 && (
                  <div className="flex-shrink-0 w-3 sm:w-4 md:w-6 flex items-center justify-center">
                    <div className="w-full h-0.5 bg-white/40 rounded" />
                  </div>
                )}
                <div className="flex-1 min-w-[120px] sm:min-w-[130px] md:min-w-[140px] max-w-[176px] flex justify-center items-center snap-center">
                  <WorkflowBox
                    step={step}
                    index={index}
                    onClick={() => handleBoxClick(index)}
                    isActive={index === currentStep}
                    totalSteps={steps.length}
                  />
                </div>
              </React.Fragment>
            ))}
          </div>

          {canScrollRight && (
            <div className="absolute right-0 top-1/2 -translate-y-1/2 z-20 pointer-events-none flex items-center justify-end -mr-2 sm:-mr-6">
              <button
                type="button"
                className="pointer-events-auto bg-white/20 hover:bg-white/40 text-white p-2 md:p-3 rounded-full shadow-xl backdrop-blur-md transition-all animate-bounce"
                onClick={() => scrollContainerRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
                style={{ animationDirection: 'alternate-reverse', animationDuration: '1s' }}
              >
                <ChevronRight className="w-5 h-5 md:w-6 md:h-6" />
              </button>
            </div>
          )}
        </div>

        {/* First 5 rows (collapsible) - Show whenever we have sample data (survives reload) */}
        {(dataSummary || tablesData) && (() => {
          const first5 = isMultiTable && tablesData && (selectedTable || tableNames[0])
            ? (tablesData[selectedTable || tableNames[0]]?.sample_data ?? null)
            : sampleData;
          if (!first5 || !Array.isArray(first5) || first5.length === 0) return null;
          const displayData = fullTableData && fullTableData.length > 0 ? fullTableData : first5;
          const columns = Object.keys(displayData[0] || {});
          if (columns.length === 0) return null;
          const isScrollable = fullTableData && fullTableData.length > 5;
          return (
            <div className="mt-8 bg-white/10 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowFirst5Rows((v) => !v)}
                className="w-full flex items-center justify-between p-4 text-left hover:bg-white/10 transition-colors"
              >
                <span className="flex items-center gap-2 text-white font-semibold">
                  <Table2 className="w-5 h-5" />
                  First 5 rows{fullTableData?.length ? ` (${fullTableData.length} total loaded)` : ''}
                </span>
                <span className="text-white/80 text-sm">
                  {showFirst5Rows ? (
                    <span className="flex items-center gap-1"><ChevronUp className="w-4 h-4" /> Hide</span>
                  ) : (
                    <span className="flex items-center gap-1"><ChevronDown className="w-4 h-4" /> Unhide</span>
                  )}
                </span>
              </button>
              {showFirst5Rows && (
                <div className="px-4 pb-4 pt-3 mt-1 border-t border-white/10">
                  <ErrorBoundary componentName="DataTable">
                    {/* Single scrollable table: first 5 when sample, all rows when full data loaded */}
                    <div className={`rounded-lg border border-white/20 overflow-x-auto bg-white/5 p-0 ${isScrollable ? 'overflow-y-auto max-h-80' : ''}`}>
                      <table className="w-full text-sm text-left border-collapse">
                        <thead className={`text-white ${isScrollable ? 'sticky top-0 z-10' : ''}`}>
                          <tr
                            className={isScrollable ? 'bg-white/25 shadow-[0_1px_0_0_rgba(255,255,255,0.1)]' : 'bg-white/10'}
                            style={isScrollable ? { backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } : undefined}
                          >
                            {columns.map((col) => (
                              <th key={col} className="px-3 py-2 font-semibold whitespace-nowrap">{col}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="text-gray-200">
                          {displayData.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage).map((row: any, i: number) => (
                            <tr key={i} className="border-t border-white/10 hover:bg-white/5">
                              {columns.map((col) => (
                                <td key={col} className="px-3 py-2 whitespace-nowrap max-w-xs truncate" title={String(row[col] ?? '')}>
                                  {row[col] != null ? String(row[col]) : '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {/* Buttons - bottom right, below the table */}
                    <div className="flex justify-between items-center mt-3">
                      {/* Pagination Controls */}
                      <div className="flex items-center gap-2 text-sm text-white/80">
                        {fullTableData?.length && (
                          <>
                            <button
                              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                              disabled={currentPage === 1}
                              className="px-2 py-1 rounded hover:bg-white/10 disabled:opacity-50"
                            >
                              Prev
                            </button>
                            <span>
                              Page {currentPage} of {Math.ceil(displayData.length / rowsPerPage)}
                            </span>
                            <button
                              onClick={() => setCurrentPage(p => Math.min(Math.ceil(displayData.length / rowsPerPage), p + 1))}
                              disabled={currentPage >= Math.ceil(displayData.length / rowsPerPage)}
                              className="px-2 py-1 rounded hover:bg-white/10 disabled:opacity-50"
                            >
                              Next
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex gap-2">
                        {!fullTableData?.length ? (
                          <button
                            type="button"
                            onClick={handleLoadAllClick}
                            disabled={loadingMeta || !sessionId}
                            className="flex items-center gap-2 bg-white/20 hover:bg-white/30 text-white border border-white/30 rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                          >
                            {loadingMeta ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                            Load all data
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setFullTableData(null); setCurrentPage(1); }}
                            className="flex items-center gap-2 bg-white/20 hover:bg-white/30 text-white border border-white/30 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
                          >
                            Show first 5 rows only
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

        {/* Load all data - confirmation popup */}
        {showLoadConfirm && loadMeta && (
          <>
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[100]" onClick={() => setShowLoadConfirm(false)} />
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 pointer-events-none">
              <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 pointer-events-auto" onClick={(e) => e.stopPropagation()}>
                <h3 className="text-lg font-semibold text-gray-800 mb-3">Load full dataset?</h3>
                <p className="text-gray-600 text-sm mb-4">
                  Size: <strong>{loadMeta.row_count.toLocaleString()} rows</strong>, <strong>{loadMeta.column_count} columns</strong>.
                </p>
                <p className="text-gray-600 text-sm mb-4">
                  Estimated RAM in browser: <strong>~{loadMeta.memory_mb} MB</strong>. Loading large data may slow down the app.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => { setShowLoadConfirm(false); setLoadMeta(null); }}
                    className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmLoad}
                    disabled={loadingFull}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium disabled:opacity-50 flex items-center gap-2"
                  >
                    {loadingFull ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    Continue
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* Original Data Summary - Show after upload */}
        {steps[0].status === 'completed' && (dataSummary || tablesData) && (
          <DataSummary
            summary={dataSummary}
            isMultiTable={isMultiTable}
            tableName={selectedTable || undefined}
            tablesData={tablesData || undefined}
            title="Original Data Summary"
          />
        )}

        {/* Cleaned Data Summary - Show after cleaning */}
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
                title="Cleaned Data Summary"
                isCleaned={true}
                onReanalyze={() => setCurrentStep(3)}
              />
            );
          } else if (isMultiTable && activeName && (cleanedDataSummary || (cleanedTablesData && Object.keys(cleanedTablesData).length > 0))) {
            // Case: Global status is completed (some table is cleaned), but THIS table is not.
            return (
              <div className="mt-8 bg-white/10 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl p-8 text-center animate-fade-in">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-white/10 mb-4">
                  <Sparkles className="w-8 h-8 text-blue-200" />
                </div>
                <h3 className="text-2xl font-bold text-white mb-2">
                  Table "{activeName}" is not cleaned yet
                </h3>
                <p className="text-blue-100 mb-6 max-w-md mx-auto">
                  You have cleaned other tables, but this one is still using the original raw data.
                </p>
                <button
                  onClick={() => setCurrentStep(3)}
                  className="px-6 py-3 bg-blue-500 hover:bg-blue-600 text-white rounded-xl font-semibold shadow-lg shadow-blue-500/30 transition-all flex items-center gap-2 mx-auto"
                >
                  <Sparkles className="w-5 h-5" />
                  Clean Data for {activeName}
                </button>
              </div>
            );
          }
          return null;
        })()}

        {/* Modals */}
        <ModernUploadModal />
        <ModelingModal />
        <TCDModal />
        <DataQualityModal />
        <CleaningModal />
        <AgentPowerIntroModal />

        {/* Agent Power Overlay Modal */}
        <AgentPowerModal
          isOpen={isAgentPowerOpen}
          onClose={() => setIsAgentPowerOpen(false)}
          logs={agentLogs}
          isComplete={agentComplete}
          currentAction={currentAgentAction}
        />
      </div>
    </div>
  );
};
