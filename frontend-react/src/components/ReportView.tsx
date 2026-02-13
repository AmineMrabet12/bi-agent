import React, { useEffect, useState, useMemo } from 'react';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, AreaChart, Area, ScatterChart, Scatter,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  FunnelChart, Funnel, LabelList, Treemap
} from 'recharts';
import {
  FileText, Loader2, ArrowLeft, Lightbulb, RefreshCw,
  Printer, TrendingUp, Target, CheckCircle
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { generateReport } from '../services/api';
import toast from 'react-hot-toast';

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

function getDashboardKey(charts: any[]): string {
  if (!charts?.length) return '';
  return JSON.stringify(charts.map((c: any) => ({ title: c.title || 'Chart', type: c.type || 'bar' })));
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white p-3 border border-gray-100 shadow-lg rounded-lg text-sm">
        <p className="font-semibold text-gray-700 mb-1">{label}</p>
        {payload.map((entry: any, index: number) => (
          <p key={index} style={{ color: entry.color }}>
            {entry.name}: {typeof entry.value === 'number' ? entry.value.toLocaleString() : entry.value}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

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
    const { type, data, config, title } = chart;

    if (!type && chart.figure) return null; // Skip old Plotly charts if any

    const ChartContainer = ({ children }: { children: React.ReactNode }) => (
      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    );

    if (!data || !Array.isArray(data) || data.length === 0) {
      return (
        <div className="h-[300px] w-full flex items-center justify-center bg-gray-50 rounded-xl border border-gray-100">
          <p className="text-gray-400 text-sm italic">No data available for this chart</p>
        </div>
      );
    }

    const xAxisKey = config?.xAxisKey || Object.keys(data?.[0] || {})[0];
    const yAxisKeys = config?.yAxisKeys || Object.keys(data?.[0] || {}).filter((k: string) => k !== xAxisKey);

    const PieComponent = Pie as any;
    const TreemapComponent = Treemap as any;

    switch (type?.toLowerCase()) {
      case 'bar':
        return (
          <ChartContainer>
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey={xAxisKey} axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <Tooltip content={<CustomTooltip />} />
              <Legend iconType="circle" />
              {yAxisKeys.map((key: string, i: number) => (
                <Bar key={key} dataKey={key} fill={COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} />
              ))}
            </BarChart>
          </ChartContainer>
        );
      case 'line':
        return (
          <ChartContainer>
            <LineChart data={data}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey={xAxisKey} axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <Tooltip content={<CustomTooltip />} />
              <Legend iconType="circle" />
              {yAxisKeys.map((key: string, i: number) => (
                <Line key={key} type="monotone" dataKey={key} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 3 }} />
              ))}
            </LineChart>
          </ChartContainer>
        );
      case 'area':
        return (
          <ChartContainer>
            <AreaChart data={data}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey={xAxisKey} axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <Tooltip content={<CustomTooltip />} />
              <Legend iconType="circle" />
              {yAxisKeys.map((key: string, i: number) => (
                <Area key={key} type="monotone" dataKey={key} stackId="1" stroke={COLORS[i % COLORS.length]} fill={COLORS[i % COLORS.length]} fillOpacity={0.2} />
              ))}
            </AreaChart>
          </ChartContainer>
        );
      case 'pie':
        return (
          <ChartContainer>
            <PieChart>
              <PieComponent
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={5}
                dataKey={yAxisKeys[0] || 'value'}
                nameKey={xAxisKey || 'name'}
                label
              >
                {data.map((_entry: any, index: number) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </PieComponent>
              <Tooltip content={<CustomTooltip />} />
              <Legend iconType="circle" layout="vertical" align="right" verticalAlign="middle" />
            </PieChart>
          </ChartContainer>
        );
      case 'scatter':
        return (
          <ChartContainer>
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" dataKey={xAxisKey} name={xAxisKey} unit="" />
              <YAxis type="number" dataKey={yAxisKeys[0]} name={yAxisKeys[0]} unit="" />
              <Tooltip content={<CustomTooltip />} />
              <Legend />
              <Scatter name={title} data={data} fill={COLORS[0]} />
            </ScatterChart>
          </ChartContainer>
        );
      case 'radar':
        return (
          <ChartContainer>
            <RadarChart cx="50%" cy="50%" outerRadius="80%" data={data}>
              <PolarGrid />
              <PolarAngleAxis dataKey={xAxisKey} tick={{ fill: '#6b7280', fontSize: 12 }} />
              <PolarRadiusAxis angle={30} domain={[0, 'auto']} />
              {yAxisKeys.map((key: string, i: number) => (
                <Radar key={key} name={key} dataKey={key} stroke={COLORS[i % COLORS.length]} fill={COLORS[i % COLORS.length]} fillOpacity={0.4} />
              ))}
              <Legend />
              <Tooltip content={<CustomTooltip />} />
            </RadarChart>
          </ChartContainer>
        );
      case 'funnel':
        return (
          <ChartContainer>
            <FunnelChart>
              <Tooltip content={<CustomTooltip />} />
              <Funnel
                dataKey={yAxisKeys[0] || 'value'}
                data={data}
                isAnimationActive={false}
              >
                <LabelList position="right" fill="#000" stroke="none" dataKey={xAxisKey || 'name'} />
              </Funnel>
            </FunnelChart>
          </ChartContainer>
        );
      case 'treemap':
        return (
          <ChartContainer>
            <TreemapComponent
              data={data}
              dataKey={yAxisKeys[0] || 'size'}
              ratio={4 / 3}
              stroke="#fff"
              fill="#8884d8"
              content={(props: any) => {
                const { root, depth, x, y, width, height, index, name } = props;
                return (
                  <g>
                    <rect
                      x={x}
                      y={y}
                      width={width}
                      height={height}
                      style={{
                        fill: depth < 2 ? COLORS[Math.floor(index / root.children.length * 6)] : 'none',
                        stroke: '#fff',
                        strokeWidth: 2 / (depth + 1e-10),
                        strokeOpacity: 1 / (depth + 1e-10),
                      }}
                    />
                    {depth === 1 ? (
                      <text
                        x={x + width / 2}
                        y={y + height / 2 + 7}
                        textAnchor="middle"
                        fill="#fff"
                        fontSize={14}
                      >
                        {name}
                      </text>
                    ) : null}
                  </g>
                );
              }}
            >
              <Tooltip content={<CustomTooltip />} />
            </TreemapComponent>
          </ChartContainer>
        );
      default:
        return null;
    }
  };

  if (!currentDashboard) {
    return (
      <div className="min-h-screen bg-gray-50 p-8 flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-bold text-gray-800 mb-2">No dashboard yet</h2>
          <button onClick={() => setCurrentStep(4)} className="text-blue-600 hover:underline">Go to Dashboard</button>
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
          onClick={() => setCurrentStep(4)}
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
              if (chart.type === 'kpi') return null; // Skip KPI cards in detailed report for now

              const section = getSectionForIndex(index);

              return (
                <div key={index} className="break-inside-avoid print:break-inside-avoid scroll-mt-24">
                  <div className="flex flex-col md:flex-row gap-8 items-start">

                    {/* Visualization */}
                    <div className="w-full md:w-1/2 bg-gray-50 rounded-2xl p-6 border border-gray-100">
                      <h3 className="text-lg font-bold text-gray-900 mb-4">{chart.title}</h3>
                      {renderChart(chart)}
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
