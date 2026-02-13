import React, { useState } from 'react';
import { Modal } from './Modal';
import {
  BarChart, Bar, LineChart, Line, AreaChart, Area, ScatterChart, Scatter,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  FunnelChart, Funnel, LabelList, Treemap
} from 'recharts';
import { InteractivePieChart } from './InteractivePieChart';
import { BarChart3, Loader2, SkipForward, Database, Columns, AlertCircle, Copy, HardDrive, Activity } from 'lucide-react';
import { getDataQuality } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

// Professional color palette matching the modern aesthetic
const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white p-3 border border-gray-100 shadow-lg rounded-lg text-sm z-50">
        <p className="font-semibold text-gray-700 mb-1">{label}</p>
        {payload.map((entry: any, index: number) => (
          <p key={index} style={{ color: entry.color || entry.payload?.fill || '#3b82f6' }}>
            {entry.name}: {typeof entry.value === 'number' ? entry.value.toLocaleString() : entry.value}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

const KPICard = ({ title, value, description }: { title: string, value: string | number, description?: string }) => (
  <div className="bg-white rounded-xl border border-gray-100 p-6 shadow-sm hover:shadow-md transition-shadow">
    <div className="flex items-start justify-between">
      <div>
        <p className="text-sm font-medium text-gray-500 mb-1">{title}</p>
        <h3 className="text-2xl font-bold text-gray-900">{typeof value === 'number' ? value.toLocaleString() : value}</h3>
        {description && <p className="text-xs text-gray-400 mt-2">{description}</p>}
      </div>
      <div className="p-2 bg-blue-50 rounded-lg">
        <Activity className="w-5 h-5 text-blue-600" />
      </div>
    </div>
  </div>
);

export const DataQualityModal: React.FC = () => {
  const { sessionId, tableNames, isMultiTable, selectedTable, currentStep, setCurrentStep, updateStepStatus, setErrorPopup, dataQualityResults, setDataQualityResult } = useStore();
  const [loading, setLoading] = useState(false);

  const isOpen = currentStep === 2;
  const tableName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;

  // Use persistent data from store if available
  const dataKey = tableName || (tableNames[0] || 'default');
  const persistentData = dataQualityResults?.[dataKey];
  const [localData, setLocalData] = useState<{ summary: any; charts: any[] } | null>(null);

  React.useEffect(() => {
    if (persistentData) {
      setLocalData(persistentData);
    } else {
      setLocalData(null);
    }
  }, [persistentData]);

  const onClose = () => {
    setCurrentStep(-1);
  };

  const handleGenerate = async () => {
    if (!sessionId) {
      setErrorPopup('No session found. Please upload data first.');
      return;
    }
    setLoading(true);
    try {
      const result = await getDataQuality(sessionId, tableName);
      const newData = { summary: result.summary, charts: result.charts || [] };
      setLocalData(newData);
      setDataQualityResult(newData, dataKey);
      updateStepStatus('data_quality', 'completed');
      toast.success('Data quality report generated.');
    } catch (error: any) {
      const msg = error.response?.data?.detail || error.message || 'Failed to generate data quality visuals';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setLoading(false);
    }
  };

  const handleSkip = () => {
    updateStepStatus('data_quality', 'skipped');
    setCurrentStep(-1);
    toast.success('Data Quality step skipped.');
  };

  const summary = localData?.summary;
  const charts = localData?.charts || [];
  const shape = summary?.shape || [0, 0];
  const rows = Number(shape[0]) || 0;
  const cols = Number(shape[1]) || 0;
  const missingValues = summary?.missing_values || {};
  const totalMissing = Object.values(missingValues).reduce((s: number, v: any) => s + (Number(v) || 0), 0);
  const duplicates = Number(summary?.duplicates) || 0;
  const memoryBytes = Number(summary?.memory_usage) || 0;
  const memoryMB = (memoryBytes / (1024 * 1024)).toFixed(2);

  const renderChart = (chart: any, index: number) => {
    const { type, data, config, title, description } = chart;

    const CommonContainer = ({ children }: { children: React.ReactNode }) => (
      <div className="bg-white rounded-xl border border-gray-100 p-6 shadow-sm hover:shadow-md transition-all h-[350px] flex flex-col">
        <h3 className="text-lg font-semibold text-gray-800 mb-1">{title}</h3>
        {description && <p className="text-sm text-gray-400 mb-4 truncate">{description}</p>}
        <div className="flex-1 w-full min-h-0">
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      </div>
    );

    if (!data || data.length === 0) {
      return (
        <CommonContainer key={index}>
          <div className="flex items-center justify-center h-full text-gray-400 text-sm">
            No data available
          </div>
        </CommonContainer>
      );
    }

    const xAxisKey = config?.xAxisKey || Object.keys(data?.[0] || {})[0];
    const yAxisKeys = config?.yAxisKeys || Object.keys(data?.[0] || {}).filter(k => k !== xAxisKey);

    const TreemapComponent = Treemap as any;

    switch (type?.toLowerCase()) {
      case 'bar':
        return (
          <CommonContainer key={index}>
            <BarChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey={xAxisKey} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: '#f9fafb' }} />
              <Legend iconType="circle" />
              {yAxisKeys.map((key: string, i: number) => (
                <Bar key={key} dataKey={key} fill={COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} maxBarSize={60} />
              ))}
            </BarChart>
          </CommonContainer>
        );
      case 'line':
        return (
          <CommonContainer key={index}>
            <LineChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey={xAxisKey} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
              <Tooltip content={<CustomTooltip />} />
              <Legend iconType="circle" />
              {yAxisKeys.map((key: string, i: number) => (
                <Line key={key} type="monotone" dataKey={key} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} />
              ))}
            </LineChart>
          </CommonContainer>
        );
      case 'area':
        return (
          <CommonContainer key={index}>
            <AreaChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey={xAxisKey} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#6b7280' }} />
              <Tooltip content={<CustomTooltip />} />
              <Legend iconType="circle" />
              {yAxisKeys.map((key: string, i: number) => (
                <Area key={key} type="monotone" dataKey={key} stackId="1" stroke={COLORS[i % COLORS.length]} fill={COLORS[i % COLORS.length]} fillOpacity={0.2} />
              ))}
            </AreaChart>
          </CommonContainer>
        );
      // Inside renderChart switch:
      case 'pie':
        return (
          <CommonContainer key={index}>
            <InteractivePieChart data={data} xAxisKey={xAxisKey} yAxisKeys={yAxisKeys} />
          </CommonContainer>
        );
      case 'scatter':
        return (
          <CommonContainer key={index}>
            <ScatterChart margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" dataKey={xAxisKey} name={xAxisKey} unit="" />
              <YAxis type="number" dataKey={yAxisKeys[0]} name={yAxisKeys[0]} unit="" />
              <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: '3 3' }} />
              <Legend />
              <Scatter name={title} data={data} fill={COLORS[index % COLORS.length]} />
            </ScatterChart>
          </CommonContainer>
        );
      case 'radar':
        return (
          <CommonContainer key={index}>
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
          </CommonContainer>
        );
      case 'funnel':
        return (
          <CommonContainer key={index}>
            <FunnelChart>
              <Tooltip content={<CustomTooltip />} />
              <Funnel
                dataKey={yAxisKeys[0] || 'value'}
                data={data}
                isAnimationActive
              >
                <LabelList position="right" fill="#000" stroke="none" dataKey={xAxisKey || 'name'} />
              </Funnel>
            </FunnelChart>
          </CommonContainer>
        );
      case 'treemap':
        return (
          <CommonContainer key={index}>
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
          </CommonContainer>
        );
      case 'kpi':
        const kpiValue = data[0]?.value || 0;
        return <KPICard key={index} title={title} value={kpiValue} description={description} />;
      default:
        // Fallback for unknown types or if 'kpi' was missed
        return (
          <CommonContainer key={index}>
            <div className="flex items-center justify-center h-full text-red-500">
              Unsupported chart type: {type}
            </div>
          </CommonContainer>
        );
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Data Quality" size="xl">
      <div className="space-y-6">
        {!sessionId ? (
          <p className="text-gray-600">Upload data first to analyze data quality.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={loading}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <BarChart3 className="w-5 h-5" />}
                {loading ? 'Generating...' : 'Generate visuals'}
              </button>
              <button
                type="button"
                onClick={handleSkip}
                className="flex items-center gap-2 bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold px-4 py-2 rounded-lg"
              >
                <SkipForward className="w-5 h-5" />
                Skip this step
              </button>
              {isMultiTable && tableNames.length > 1 && (
                <span className="text-sm text-gray-500">
                  Table: <strong>{tableName}</strong>
                </span>
              )}
            </div>

            {loading && (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-10 h-10 animate-spin text-blue-500" />
              </div>
            )}

            {!loading && localData && (
              <>
                {/* Summary cards */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                  <div className="bg-blue-50 rounded-xl p-4 border border-blue-100 flex items-center gap-3">
                    <Database className="w-8 h-8 text-blue-600" />
                    <div>
                      <p className="text-xs font-medium text-blue-800 uppercase">Rows</p>
                      <p className="text-xl font-bold text-blue-900">{rows.toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="bg-green-50 rounded-xl p-4 border border-green-100 flex items-center gap-3">
                    <Columns className="w-8 h-8 text-green-600" />
                    <div>
                      <p className="text-xs font-medium text-green-800 uppercase">Columns</p>
                      <p className="text-xl font-bold text-green-900">{cols.toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="bg-amber-50 rounded-xl p-4 border border-amber-100 flex items-center gap-3">
                    <AlertCircle className="w-8 h-8 text-amber-600" />
                    <div>
                      <p className="text-xs font-medium text-amber-800 uppercase">Missing</p>
                      <p className="text-xl font-bold text-amber-900">{totalMissing.toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="bg-purple-50 rounded-xl p-4 border border-purple-100 flex items-center gap-3">
                    <Copy className="w-8 h-8 text-purple-600" />
                    <div>
                      <p className="text-xs font-medium text-purple-800 uppercase">Duplicates</p>
                      <p className="text-xl font-bold text-purple-900">{duplicates.toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="bg-indigo-50 rounded-xl p-4 border border-indigo-100 flex items-center gap-3">
                    <HardDrive className="w-8 h-8 text-indigo-600" />
                    <div>
                      <p className="text-xs font-medium text-indigo-800 uppercase">Memory</p>
                      <p className="text-xl font-bold text-indigo-900">{memoryMB} MB</p>
                    </div>
                  </div>
                </div>

                {/* Charts */}
                {charts.length > 0 && (
                  <div className="space-y-6">
                    <h3 className="text-lg font-semibold text-gray-800">Visualizations</h3>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      {charts.map((chart: any, idx: number) => renderChart(chart, idx))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
