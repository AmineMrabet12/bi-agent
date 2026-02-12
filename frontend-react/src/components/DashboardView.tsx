import React, { useEffect, useState } from 'react';
import Plot from 'react-plotly.js';
import { BarChart3, Loader2, Download, ArrowLeft, RefreshCw, FileText, PlusCircle } from 'lucide-react';
import { generateDashboard, addDashboardCharts } from '../services/api';
import { useStore } from '../store/useStore';
import { ChartActionModal } from './ChartActionModal';
import toast from 'react-hot-toast';

export const DashboardView: React.FC = () => {
  const { sessionId, tableNames, isMultiTable, selectedTable, dashboards, setDashboard, updateStepStatus, setCurrentStep, clearReportCache, setErrorPopup, setSelectedTable } = useStore();
  const [loading, setLoading] = useState(false);
  const [loadingMoreCharts, setLoadingMoreCharts] = useState(false);
  const [selectedTableForDashboard, setSelectedTableForDashboard] = useState(selectedTable || tableNames[0] || '');
  const [selectedChartIndex, setSelectedChartIndex] = useState<number | null>(null);

  // Sync internal state with store's selectedTable
  useEffect(() => {
    if (selectedTable) {
      setSelectedTableForDashboard(selectedTable);
    } else if (tableNames.length > 0 && !selectedTableForDashboard) {
      // If no table selected but we have tables, default to the first one
      setSelectedTableForDashboard(tableNames[0]);
    } else if (!isMultiTable && !selectedTableForDashboard) {
      // Single table mode fallback
      // If not multi-table, the key in store might be under 'default' or tableNames[0]
      // But here we just want to ensure we have a valid string for the UI state
      // The actual retrieval from store happens below using logic
      setSelectedTableForDashboard('default');
    }
  }, [selectedTable, tableNames, isMultiTable]);

  // When dropdown changes, update global selected table too
  const handleTableChange = (newName: string) => {
    setSelectedTableForDashboard(newName);
    setSelectedTable(newName);
  };

  // Logic to find the correct dashboard from the store
  // If multi-table, key is activeTableName
  // If single-table, key is likely tableNames[0] OR 'default' (backward compat)
  // We try to be robust here
  const activeDashboardKey = isMultiTable
    ? selectedTableForDashboard
    : (tableNames[0] || 'default');

  const currentDashboard = dashboards?.[activeDashboardKey] || dashboards?.['default'];

  // Debug logging
  useEffect(() => {
    console.log('DashboardView rendered', {
      sessionId,
      hasDashboard: !!currentDashboard,
      isMultiTable,
      tableNames,
      selectedTableForDashboard,
      activeDashboardKey
    });
  }, [sessionId, currentDashboard, isMultiTable, tableNames, selectedTableForDashboard, activeDashboardKey]);

  const handleGenerateDashboard = async () => {
    console.log('handleGenerateDashboard called', { sessionId, isMultiTable, selectedTableForDashboard });

    if (!sessionId) {
      setErrorPopup('No session found. Please upload data first.');
      return;
    }

    setLoading(true);
    updateStepStatus('dashboard', 'in_progress');
    // updateStepStatus('cleaning', 'skipped'); // Don't force skip cleaning, user might want to go back

    try {
      const tableName = isMultiTable ? selectedTableForDashboard : undefined;
      console.log('Calling generateDashboard API', { sessionId, tableName });

      const result = await generateDashboard(sessionId, tableName);
      console.log('Dashboard generated successfully', result);

      setDashboard(result, tableName); // Pass tableName to persist
      // clearReportCache(); // Only clear report for this table if we had one? handled by setReportCache updates?
      updateStepStatus('dashboard', 'completed', result);
      toast.success('Dashboard generated successfully!');
    } catch (error: any) {
      console.error('Error generating dashboard', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to generate dashboard';
      setErrorPopup(typeof errorMessage === 'string' ? errorMessage : JSON.stringify(errorMessage));
      updateStepStatus('dashboard', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAddMoreCharts = async () => {
    if (!sessionId || !currentDashboard?.charts?.length) return;
    setLoadingMoreCharts(true);
    try {
      const existingTitles = currentDashboard.charts.map((c: any) => c.title || '');
      const tableName = isMultiTable ? selectedTableForDashboard : undefined;
      const res = await addDashboardCharts(sessionId, existingTitles, tableName);
      if (res.charts?.length) {
        setDashboard({ ...currentDashboard, charts: [...currentDashboard.charts, ...res.charts] }, tableName);
        // clearReportCache();
        toast.success(`Added ${res.charts.length} new chart(s) to the dashboard.`);
      } else {
        setErrorPopup('No additional charts were generated.');
      }
    } catch (error: any) {
      const msg = error.response?.data?.detail || error.message || 'Failed to add more charts';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setLoadingMoreCharts(false);
    }
  };

  const handleExport = () => {
    if (!currentDashboard) return;

    const dataStr = JSON.stringify(currentDashboard, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dashboard_${selectedTableForDashboard}.json`;
    link.click();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Loader2 className="w-16 h-16 animate-spin mx-auto mb-4 text-blue-500" />
          <p className="text-xl font-semibold">Generating Dashboard...</p>
        </div>
      </div>
    );
  }

  if (!currentDashboard) {
    return (
      <div className="min-h-screen bg-gray-50 p-8">
        <div className="max-w-7xl mx-auto">
          <div className="mb-6">
            <button
              onClick={() => {
                console.log('Back to Workflow clicked (empty state)');
                setCurrentStep(-1);
              }}
              className="flex items-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition-colors relative z-50"
              style={{ pointerEvents: 'auto' }}
            >
              <ArrowLeft className="w-5 h-5" />
              Back to Workflow
            </button>
          </div>

          <div className="flex items-center justify-center min-h-[60vh]">
            <div className="text-center max-w-md bg-white p-8 rounded-lg shadow-lg border border-gray-200">
              <BarChart3 className="w-16 h-16 mx-auto mb-4 text-gray-400" />
              <h2 className="text-2xl font-bold mb-4 text-gray-800">No Dashboard Yet</h2>
              <p className="text-gray-600 mb-6">
                Generate a dashboard with visualizations and insights from your cleaned data.
              </p>

              {isMultiTable && tableNames.length > 0 && (
                <div className="mb-6">
                  <label className="block text-sm font-medium mb-2 text-gray-700">Select Table</label>
                  <select
                    value={selectedTableForDashboard}
                    onChange={(e) => handleTableChange(e.target.value)}
                    className="w-full p-2 border border-gray-300 rounded-lg bg-white text-gray-800"
                  >
                    {tableNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                onClick={handleGenerateDashboard}
                disabled={loading || !sessionId}
                className="bg-blue-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed relative z-50"
                style={{ pointerEvents: loading ? 'none' : 'auto' }}
              >
                {loading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                    Generating...
                  </>
                ) : (
                  'Generate Dashboard'
                )}
              </button>

              {!sessionId && (
                <p className="text-sm text-red-600 mt-4">
                  No session found. Please upload data first.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const charts = currentDashboard.charts || [];

  const handleChartUpdated = (newChart: any) => {
    if (selectedChartIndex === null || !currentDashboard) return;
    const newCharts = [...charts];
    newCharts[selectedChartIndex] = newChart;
    setDashboard({ ...currentDashboard, charts: newCharts }, selectedTableForDashboard);
    setSelectedChartIndex(null);
  };

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-4">
            <button
              onClick={() => {
                console.log('Back to Workflow clicked (dashboard view)');
                setCurrentStep(-1);
              }}
              className="flex items-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition-colors relative z-50"
              style={{ pointerEvents: 'auto' }}
            >
              <ArrowLeft className="w-5 h-5" />
              Back to Workflow
            </button>
            <div>
              <h1 className="text-3xl font-bold text-gray-800">Dashboard</h1>
              <p className="text-gray-600 mt-1">Data visualization and insights</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {isMultiTable && tableNames.length > 0 && (
              <select
                value={selectedTableForDashboard}
                onChange={(e) => handleTableChange(e.target.value)}
                className="p-2 border border-gray-300 rounded-lg bg-white text-gray-800"
              >
                {tableNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={handleGenerateDashboard}
              disabled={loading || !sessionId}
              className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              style={{ pointerEvents: loading ? 'none' : 'auto' }}
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Regenerating...
                </>
              ) : (
                <>
                  <RefreshCw className="w-5 h-5" />
                  Regenerate Dashboard
                </>
              )}
            </button>
            <button
              onClick={() => setCurrentStep(5)}
              className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition-colors"
            >
              <FileText className="w-5 h-5" />
              View Report
            </button>
            <button
              onClick={handleExport}
              className="flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition-colors"
            >
              <Download className="w-5 h-5" />
              Export Dashboard
            </button>
          </div>
        </div>

        {charts.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-lg border border-gray-200">
            <BarChart3 className="w-16 h-16 mx-auto mb-4 text-gray-400" />
            <p className="text-gray-600">No charts available</p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* KPI Cards Section */}
            {charts.filter((c: any) => c.type?.toLowerCase() === 'indicator').length > 0 && (
              <div className="space-y-4">
                <h2 className="text-xl font-semibold text-gray-800 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-blue-600" />
                  Key Metrics
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4">
                  {charts
                    .map((chart: any, index: number) => ({ ...chart, originalIndex: index }))
                    .filter((c: any) => c.type?.toLowerCase() === 'indicator')
                    .map((chart: any) => (
                      <div key={chart.originalIndex} className="bg-white rounded-lg border border-gray-200 p-4 shadow-sm hover:shadow-md transition-shadow">
                        <h3 className="text-sm font-semibold mb-2 text-gray-600 truncate" title={chart.title}>
                          {chart.title || `Metric ${chart.originalIndex + 1}`}
                        </h3>
                        <div className="relative w-full h-[150px] overflow-hidden">
                          {chart.figure && (
                            <Plot
                              data={chart.figure.data || []}
                              layout={{
                                ...chart.figure.layout,
                                autosize: true,
                                height: 150,
                                margin: { l: 20, r: 20, t: 20, b: 20 },
                                showlegend: false,
                              }}
                              config={{ responsive: true, displayModeBar: false }}
                              style={{ width: '100%', height: '100%' }}
                            />
                          )}
                          <div
                            className="absolute inset-0 cursor-pointer z-10"
                            onClick={() => setSelectedChartIndex(chart.originalIndex)}
                            title="Click to details"
                          />
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Standard Charts Grid */}
            <div className="space-y-4">
              <h2 className="text-xl font-semibold text-gray-800 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-indigo-600" />
                Visualizations
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {charts
                  .map((chart: any, index: number) => ({ ...chart, originalIndex: index }))
                  .filter((c: any) => c.type?.toLowerCase() !== 'indicator')
                  .map((chart: any) => (
                    <div key={chart.originalIndex} className="bg-white rounded-lg border border-gray-200 p-6 shadow-sm">
                      <h3 className="text-lg font-semibold mb-4 text-gray-800">{chart.title || `Chart ${chart.originalIndex + 1}`}</h3>
                      <div className="relative w-full min-h-[420px] rounded-lg overflow-visible border-2 border-transparent hover:border-blue-400 hover:shadow-md transition-all">
                        {chart.figure && (
                          <Plot
                            data={chart.figure.data || []}
                            layout={{
                              ...chart.figure.layout,
                              autosize: true,
                              height: 420,
                              margin: { l: 60, r: 60, t: 60, b: 90 },
                            }}
                            config={{ responsive: true, displayModeBar: true }}
                            style={{ width: '100%', minHeight: 420 }}
                          />
                        )}
                        <div
                          className="absolute inset-0 cursor-pointer z-10"
                          onClick={() => setSelectedChartIndex(chart.originalIndex)}
                          title="Click to edit, regenerate, fix or verify this chart"
                        />
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        <ChartActionModal
          isOpen={selectedChartIndex !== null}
          onClose={() => setSelectedChartIndex(null)}
          chartIndex={selectedChartIndex ?? 0}
          chartTitle={selectedChartIndex !== null ? (charts[selectedChartIndex]?.title || `Chart ${selectedChartIndex + 1}`) : ''}
          sessionId={sessionId}
          tableName={isMultiTable ? selectedTableForDashboard : undefined}
          onChartUpdated={handleChartUpdated}
        />

        <div className="mt-8 flex justify-center">
          <button
            onClick={handleAddMoreCharts}
            disabled={loadingMoreCharts || !sessionId || !charts.length}
            className="flex items-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-semibold px-6 py-3 rounded-lg shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loadingMoreCharts ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Generating more charts...
              </>
            ) : (
              <>
                <PlusCircle className="w-5 h-5" />
                Generate more charts
              </>
            )}
          </button>
        </div>

        {currentDashboard.insights && currentDashboard.insights.length > 0 && (
          <div className="mt-8 bg-blue-50 border border-blue-200 rounded-lg p-6">
            <h2 className="text-xl font-semibold text-blue-900 mb-4">Key Insights</h2>
            <ul className="space-y-2">
              {currentDashboard.insights.map((insight: string, index: number) => (
                <li key={index} className="text-blue-800 flex items-start gap-2">
                  <span className="text-blue-500">•</span>
                  <span>{insight}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {currentDashboard.code && (
          <details className="mt-8 bg-gray-50 rounded-lg p-4">
            <summary className="cursor-pointer font-semibold text-gray-700">View Generated Code</summary>
            <pre className="mt-4 p-4 bg-gray-900 text-green-400 rounded-lg overflow-x-auto text-sm">
              <code>{currentDashboard.code}</code>
            </pre>
          </details>
        )}
      </div>
    </div>
  );
};

