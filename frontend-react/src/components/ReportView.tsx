import React, { useEffect, useState, useMemo } from 'react';
import Plot from 'react-plotly.js';
import {
  FileText, Loader2, ArrowLeft, Lightbulb, RefreshCw,
  Printer, TrendingUp, Target, CheckCircle
} from 'lucide-react';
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
    reports,
    setReportCache,
    updateStepStatus,
    setErrorPopup,
  } = useStore();
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);

  // Identify active table and dashboard
  const activeTableName = isMultiTable ? (selectedTable || tableNames[0]) : (tableNames[0] || 'default');
  const currentDashboard = dashboards?.[activeTableName] || dashboard;
  const currentReport = reports?.[activeTableName]; // This is now a full object, not just sections

  const charts = currentDashboard?.charts || [];
  const currentDashboardKey = useMemo(() => getDashboardKey(charts), [charts]);

  const doFetchReport = (onSuccess?: () => void) => {
    if (!currentDashboard || !charts.length) return;
    updateStepStatus('report', 'in_progress');

    // Pass chart metadata to backend
    generateReport(
      charts.map((c: any) => ({ title: c.title || 'Chart', type: c.type || 'bar' })),
      sessionId || undefined,
      activeTableName
    )
      .then((res) => {
        // Backend now returns full report object
        if (res) {
          setReportCache(res, currentDashboardKey, activeTableName);
          updateStepStatus('report', 'completed');
          onSuccess?.();
        }
      })
      .catch((err) => {
        const msg = err.response?.data?.detail || 'Failed to generate report';
        setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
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
    // Check if we have cached report
    if (currentReport && (currentReport.sections || currentReport.executive_summary)) {
      setLoading(false);
      updateStepStatus('report', 'completed');
      return;
    }

    setLoading(true);
    doFetchReport();
  }, [currentDashboardKey, activeTableName]);

  const handleRegenerateReport = () => {
    setRegenerating(true);
    doFetchReport(() => toast.success('Report regenerated.'));
  };

  const handlePrint = () => {
    window.print();
  };

  const getSectionForIndex = (index: number) => {
    const sections = currentReport?.sections || [];
    return sections.find((s: any) => s.chart_index === index) || null;
  };

  const renderChart = (chart: any) => {
    const { data } = chart;

    // Check if data is valid Plotly JSON
    if (!data) return null;

    const ChartContainer = ({ children }: { children: React.ReactNode }) => (
      <div className="h-[400px] w-full bg-white rounded-xl border border-gray-100 overflow-hidden">
        {children}
      </div>
    );

    const chartData = data?.data || data;
    const chartLayout = data?.layout || {};

    // Skip KPIs in detailed analysis views usually
    const isKPI = chartData?.[0]?.type === 'indicator';
    if (isKPI) return null;

    return (
      <ChartContainer>
        <Plot
          data={chartData}
          layout={{
            ...chartLayout,
            autosize: true,
            margin: { t: 30, r: 20, l: 40, b: 40 },
            showlegend: true,
            legend: { orientation: 'h', y: -0.2 },
            font: { family: 'Inter, sans-serif', color: '#374151' },
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: 'rgba(0,0,0,0)',
            title: undefined // We render title outside
          }}
          useResizeHandler={true}
          style={{ width: "100%", height: "100%" }}
          config={{ displayModeBar: false, responsive: true }}
        />
      </ChartContainer>
    );
  };

  if (!currentDashboard) {
    return (
      <div className="min-h-screen bg-gray-50 p-8 flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-bold text-gray-800 mb-2">No dashboard yet</h2>
          <button onClick={() => setCurrentStep(5)} className="text-blue-600 hover:underline">Go to Dashboard</button>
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
          <p className="text-gray-500 mt-2">Analyzing charts and compiling insights</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6 md:p-12 print:p-0 print:bg-white">
      {/* Header / Actions - Hidden in Print */}
      <div className="max-w-5xl mx-auto mb-8 flex justify-between items-center print:hidden">
        <button
          onClick={() => setCurrentStep(5)}
          className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
          Back to Dashboard
        </button>
        <div className="flex gap-3">
          <button
            onClick={handleRegenerateReport}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-700 bg-amber-50 rounded-lg hover:bg-amber-100 transition-colors"
          >
            {regenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Regenerate
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors shadow-sm"
          >
            <Printer className="w-4 h-4" />
            Print / Save PDF
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto bg-white shadow-xl rounded-2xl overflow-hidden print:shadow-none print:rounded-none">

        {/* Report Cover */}
        <div className="bg-blue-900 text-white p-12 md:p-16 text-center print:p-12">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-blue-800 rounded-2xl mb-6">
            <FileText className="w-10 h-10 text-blue-200" />
          </div>
          <h1 className="text-4xl md:text-5xl font-bold mb-4 tracking-tight">Business Intelligence Report</h1>
          <p className="text-blue-200 text-lg">
            Generated on {new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
          </p>
          {isMultiTable && (
            <p className="text-blue-300 mt-2 text-sm font-medium uppercase tracking-wider">
              DataSource: {activeTableName}
            </p>
          )}
        </div>

        <div className="p-8 md:p-12 space-y-12">

          {/* Executive Summary */}
          {currentReport?.executive_summary && (
            <section className="space-y-4">
              <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-3">
                <Target className="w-6 h-6 text-blue-600" />
                Executive Summary
              </h2>
              <div className="prose prose-lg text-gray-600 leading-relaxed bg-gray-50 p-6 rounded-xl border-l-4 border-blue-600">
                {currentReport.executive_summary}
              </div>
            </section>
          )}

          {/* Key Findings */}
          {currentReport?.key_findings && (
            <section className="space-y-4">
              <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-3">
                <TrendingUp className="w-6 h-6 text-emerald-600" />
                Key Findings
              </h2>
              <div className="grid md:grid-cols-2 gap-4">
                {currentReport.key_findings.map((finding: string, i: number) => (
                  <div key={i} className="flex items-start gap-3 bg-white border border-gray-100 p-4 rounded-xl shadow-sm">
                    <span className="flex-shrink-0 w-8 h-8 flex items-center justify-center bg-emerald-100 text-emerald-700 rounded-full text-sm font-bold">
                      {i + 1}
                    </span>
                    <p className="text-gray-700">{finding}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Recommendations */}
          {currentReport?.recommendations && (
            <section className="space-y-4 print:break-before-page">
              <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-3">
                <CheckCircle className="w-6 h-6 text-amber-600" />
                Strategic Recommendations
              </h2>
              <ul className="space-y-3">
                {currentReport.recommendations.map((rec: string, i: number) => (
                  <li key={i} className="flex items-start gap-4 p-4 bg-amber-50 rounded-xl border border-amber-100">
                    <div className="mt-1 w-5 h-5 rounded-full border-2 border-amber-500 flex items-center justify-center flex-shrink-0">
                      <div className="w-2.5 h-2.5 bg-amber-500 rounded-full" />
                    </div>
                    <span className="text-amber-900 font-medium">{rec}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <hr className="border-gray-100 my-8" />

          {/* Detailed Analysis Section */}
          <section className="space-y-12">
            <h2 className="text-2xl font-bold text-gray-900 mb-8 border-b pb-4">Detailed Analysis</h2>

            {charts.map((chart: any, index: number) => {
              const element = renderChart(chart);
              if (!element) return null;

              const section = getSectionForIndex(index);

              return (
                <div key={index} className="break-inside-avoid print:break-inside-avoid scroll-mt-24">
                  <div className="flex flex-col md:flex-row gap-8 items-start">

                    {/* Visualization */}
                    <div className="w-full md:w-1/2">
                      <h3 className="text-lg font-bold text-gray-900 mb-4">{chart.title}</h3>
                      {element}
                      <p className="text-xs text-gray-400 mt-4 text-center italic">{chart.description}</p>
                    </div>

                    {/* Analysis Text */}
                    <div className="w-full md:w-1/2 space-y-6 pt-2">
                      <div>
                        <h4 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-2">Analysis</h4>
                        <p className="text-gray-700 leading-relaxed text-lg">
                          {section?.analysis || "Analysis pending..."}
                        </p>
                      </div>

                      {section?.insight && (
                        <div className="bg-blue-50 p-5 rounded-xl border border-blue-100">
                          <h4 className="text-blue-800 font-bold mb-2 flex items-center gap-2">
                            <Lightbulb className="w-4 h-4" />
                            Business Insight
                          </h4>
                          <p className="text-blue-900">{section.insight}</p>
                        </div>
                      )}
                    </div>
                  </div>
                  {index < charts.length - 1 && <div className="h-px bg-gray-100 my-12" />}
                </div>
              );
            })}
          </section>

          {/* Footer */}
          <div className="text-center text-gray-400 text-xs pt-12 border-t mt-12">
            <p>Generated by Intelligent BI Agent • Confidential</p>
          </div>

        </div>
      </div>
    </div>
  );
};
