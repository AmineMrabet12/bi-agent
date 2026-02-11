import React, { useEffect, useState, useMemo } from 'react';
import Plot from 'react-plotly.js';
import { FileText, Loader2, ArrowLeft, Lightbulb, BarChart3, RefreshCw } from 'lucide-react';
import { useStore } from '../store/useStore';
import { generateReport } from '../services/api';
import toast from 'react-hot-toast';

function getDashboardKey(charts: any[]): string {
  if (!charts?.length) return '';
  return JSON.stringify(charts.map((c: any) => ({ title: c.title || 'Chart', type: c.type || 'bar' })));
}

export const ReportView: React.FC = () => {
  const {
    dashboard,
    dashboards,
    setCurrentStep,
    sessionId,
    isMultiTable,
    selectedTable,
    tableNames,
    reports, // Using the new per-table reports
    setReportCache,
    updateStepStatus,
    setErrorPopup,
    setSelectedTable,
  } = useStore();
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);

  // Identify active table and dashboard
  const activeTableName = isMultiTable ? (selectedTable || tableNames[0]) : (tableNames[0] || 'default');
  const currentDashboard = dashboards?.[activeTableName] || dashboard; // Fallback to global if missing (backward compat)
  const currentReportSections = reports?.[activeTableName];

  const charts = currentDashboard?.charts || [];
  const currentDashboardKey = useMemo(() => getDashboardKey(charts), [charts]);

  const doFetchReport = (onSuccess?: () => void) => {
    if (!currentDashboard || !charts.length) return;
    updateStepStatus('report', 'in_progress');
    generateReport(
      charts.map((c: any) => ({ title: c.title || 'Chart', type: c.type || 'bar' })),
      sessionId || undefined,
      activeTableName
    )
      .then((res) => {
        if (res.sections) {
          setReportCache(res.sections, currentDashboardKey, activeTableName);
          updateStepStatus('report', 'completed');
          onSuccess?.();
        }
      })
      .catch((err) => {
        const msg = err.response?.data?.detail || 'Failed to generate report';
        setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
        // clearReportCache(); // Don't clear global cache
        updateStepStatus('report', 'error');
      })
      .finally(() => {
        setLoading(false);
        setRegenerating(false);
      });
  };

  useEffect(() => {
    if (!currentDashboard || !charts.length) {
      setLoading(false);
      return;
    }
    // Check if we have cached report sections for this table
    if (currentReportSections && currentReportSections.length > 0) {
      // We could also check dashboardKey matching if we stored it per table, 
      // but for now existence of report sections for this table is a good enough cache hit
      setLoading(false);
      updateStepStatus('report', 'completed');
      return;
    }

    setLoading(true);
    doFetchReport();
  }, [currentDashboardKey, activeTableName]); // Re-run if dashboard changes or table changes

  const handleRegenerateReport = () => {
    setRegenerating(true);
    doFetchReport(() => toast.success('Report regenerated.'));
  };

  if (!currentDashboard) {
    return (
      <div className="min-h-screen bg-gray-50 p-8">
        <div className="max-w-7xl mx-auto">
          <button
            onClick={() => setCurrentStep(-1)}
            className="flex items-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 mb-6"
          >
            <ArrowLeft className="w-5 h-5" />
            Back to Workflow
          </button>
          <div className="text-center py-16 bg-white rounded-lg border border-gray-200">
            <FileText className="w-16 h-16 mx-auto mb-4 text-gray-400" />
            <h2 className="text-xl font-bold text-gray-800 mb-2">No dashboard yet</h2>
            <p className="text-gray-600 mb-4">Generate a dashboard first, then open the Report.</p>
            <button
              onClick={() => setCurrentStep(4)}
              className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
            >
              Go to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-8 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-16 h-16 animate-spin mx-auto mb-4 text-blue-500" />
          <p className="text-xl font-semibold text-gray-700">Generating report...</p>
        </div>
      </div>
    );
  }

  const getSectionForIndex = (index: number) =>
    currentReportSections?.find((s) => s.chart_index === index) || null;

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setCurrentStep(-1)}
              className="flex items-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300"
            >
              <ArrowLeft className="w-5 h-5" />
              Back to Workflow
            </button>
            <button
              onClick={() => setCurrentStep(4)}
              className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
            >
              <BarChart3 className="w-5 h-5" />
              Dashboard
            </button>
            <button
              onClick={handleRegenerateReport}
              disabled={regenerating || !charts.length}
              className="flex items-center gap-2 bg-amber-600 text-white px-4 py-2 rounded-lg hover:bg-amber-700 disabled:opacity-50"
            >
              {regenerating ? <Loader2 className="w-5 h-5 animate-spin" /> : <RefreshCw className="w-5 h-5" />}
              Regenerate report
            </button>

            {isMultiTable && tableNames.length > 1 && (
              <select
                value={activeTableName}
                onChange={(e) => setSelectedTable(e.target.value)}
                className="bg-white border border-gray-300 text-gray-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2.5 outline-none"
              >
                {tableNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center gap-2">
            <FileText className="w-8 h-8 text-indigo-600" />
            <h1 className="text-3xl font-bold text-gray-800">Report</h1>
          </div>
        </div>

        <p className="text-gray-600 mb-8">
          Interactive report with each visualization, analyses, insights, and explanations.
        </p>

        {charts.length === 0 ? (
          <div className="bg-white rounded-lg border border-gray-200 p-12 text-center text-gray-600">
            No charts in the dashboard.
          </div>
        ) : (
          <div className="space-y-10">
            {charts.map((chart: any, index: number) => {
              const section = getSectionForIndex(index);
              return (
                <div
                  key={index}
                  className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden"
                >
                  <div className="p-6 border-b border-gray-100 bg-gray-50/50">
                    <h2 className="text-xl font-bold text-gray-800">
                      {chart.title || `Chart ${index + 1}`}
                    </h2>
                    {section?.explanation && (
                      <p className="mt-2 text-gray-600 text-sm">{section.explanation}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6">
                    <div className="lg:col-span-2">
                      {chart.figure && (
                        <Plot
                          data={chart.figure.data || []}
                          layout={{
                            ...chart.figure.layout,
                            autosize: true,
                            height: 380,
                            margin: { l: 60, r: 40, t: 40, b: 80 },
                          }}
                          config={{ responsive: true, displayModeBar: true }}
                          style={{ width: '100%', minHeight: 380 }}
                        />
                      )}
                    </div>
                    <div className="space-y-4">
                      {section?.analysis && (
                        <div>
                          <h3 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                            <FileText className="w-4 h-4" />
                            Analysis
                          </h3>
                          <p className="text-sm text-gray-600 leading-relaxed">{section.analysis}</p>
                        </div>
                      )}
                      {section?.key_insights && section.key_insights.length > 0 && (
                        <div>
                          <h3 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                            <Lightbulb className="w-4 h-4" />
                            Key insights
                          </h3>
                          <ul className="space-y-1.5">
                            {section.key_insights.map((insight: string, i: number) => (
                              <li key={i} className="text-sm text-gray-600 flex items-start gap-2">
                                <span className="text-amber-500 mt-0.5">•</span>
                                <span>{insight}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {!section && (
                        <p className="text-sm text-gray-500 italic">
                          No analysis generated for this chart.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {currentDashboard.insights && currentDashboard.insights.length > 0 && (
          <div className="mt-10 bg-indigo-50 border border-indigo-200 rounded-xl p-6">
            <h2 className="text-lg font-semibold text-indigo-900 mb-4">Overall insights</h2>
            <ul className="space-y-2">
              {currentDashboard.insights.map((insight: string, i: number) => (
                <li key={i} className="text-indigo-800 flex items-start gap-2">
                  <span className="text-indigo-500">•</span>
                  <span>{insight}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
