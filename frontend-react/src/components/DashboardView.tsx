import React, { useEffect, useState } from 'react';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, AreaChart, Area, ScatterChart, Scatter,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  FunnelChart, Funnel, LabelList, Treemap
} from 'recharts';
import {
  BarChart3, Loader2, ArrowLeft, RefreshCw, FileText, PlusCircle,
  TrendingUp, Activity, PieChart as PieChartIcon
} from 'lucide-react';
import { generateDashboard, addDashboardCharts } from '../services/api';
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

export const DashboardView: React.FC = () => {
  const { sessionId, tableNames, isMultiTable, selectedTable, dashboards, setDashboard, updateStepStatus, setCurrentStep, setErrorPopup, setSelectedTable } = useStore();
  const [loading, setLoading] = useState(false);
  const [loadingMoreCharts, setLoadingMoreCharts] = useState(false);
  const [selectedTableForDashboard, setSelectedTableForDashboard] = useState(selectedTable || tableNames[0] || '');
  const [activeIndex, setActiveIndex] = useState(0); // For Pie chart interaction

  useEffect(() => {
    if (selectedTable) {
      setSelectedTableForDashboard(selectedTable);
    } else if (tableNames.length > 0 && !selectedTableForDashboard) {
      setSelectedTableForDashboard(tableNames[0]);
    } else if (!isMultiTable && !selectedTableForDashboard) {
      setSelectedTableForDashboard('default');
    }
  }, [selectedTable, tableNames, isMultiTable]);

  const handleTableChange = (newName: string) => {
    setSelectedTableForDashboard(newName);
    setSelectedTable(newName);
  };

  const activeDashboardKey = isMultiTable ? selectedTableForDashboard : (tableNames[0] || 'default');
  const currentDashboard = dashboards?.[activeDashboardKey] || dashboards?.['default'];

  const handleGenerateDashboard = async () => {
    if (!sessionId) {
      setErrorPopup('No session found. Please upload data first.');
      return;
    }

    setLoading(true);
    updateStepStatus('dashboard', 'in_progress');

    try {
      const tableName = isMultiTable ? selectedTableForDashboard : undefined;
      const result = await generateDashboard(sessionId, tableName);
      setDashboard(result, tableName);
      updateStepStatus('dashboard', 'completed', result);
      toast.success('Dashboard generated successfully!');
    } catch (error: any) {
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
        toast.success(`Added ${res.charts.length} new chart(s).`);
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

  // Pie Chart Interaction
  const onPieEnter = (_: any, index: number) => {
    setActiveIndex(index);
  };

  const renderActiveShape = (props: any) => {
    const RADIAN = Math.PI / 180;
    const { cx, cy, midAngle, outerRadius, startAngle, endAngle, fill, payload, percent, value } = props;
    const sin = Math.sin(-RADIAN * midAngle);
    const cos = Math.cos(-RADIAN * midAngle);
    const sx = cx + (outerRadius + 10) * cos;
    const sy = cy + (outerRadius + 10) * sin;
    const mx = cx + (outerRadius + 30) * cos;
    const my = cy + (outerRadius + 30) * sin;
    const ex = mx + (cos >= 0 ? 1 : -1) * 22;
    const ey = my;
    const textAnchor = cos >= 0 ? 'start' : 'end';

    return (
      <g>
        <text x={cx} y={cy} dy={8} textAnchor="middle" fill={fill} className="text-lg font-bold">
          {payload.name}
        </text>
        <path d={`M${sx},${sy}L${mx},${my}L${ex},${ey}`} stroke={fill} fill="none" />
        <circle cx={ex} cy={ey} r={2} fill={fill} stroke="none" />
        <text x={ex + (cos >= 0 ? 1 : -1) * 12} y={ey} textAnchor={textAnchor} fill="#333">{`Value ${value}`}</text>
        <text x={ex + (cos >= 0 ? 1 : -1) * 12} y={ey} dy={18} textAnchor={textAnchor} fill="#999">
          {`(Rate ${(percent * 100).toFixed(2)}%)`}
        </text>
        <path d={`M${cx},${cy}L${cx + outerRadius * Math.cos(-Math.PI * startAngle / 180)},${cy + outerRadius * Math.sin(-Math.PI * startAngle / 180)}A${outerRadius},${outerRadius},0,0,1,${cx + outerRadius * Math.cos(-Math.PI * endAngle / 180)},${cy + outerRadius * Math.sin(-Math.PI * endAngle / 180)}Z`} fill={fill} />
      </g>
    );
  };

  const renderChart = (chart: any, index: number) => {
    const { type, data, config, title, description } = chart;

    const CommonContainer = ({ children }: { children: React.ReactNode }) => (
      <div className="bg-white rounded-xl border border-gray-100 p-6 shadow-sm hover:shadow-md transition-all h-[400px] flex flex-col">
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

    const xAxisKey = config?.xAxisKey || Object.keys(data?.[0] || {})[0]; // Fallback to first key
    const yAxisKeys = config?.yAxisKeys || Object.keys(data?.[0] || {}).filter(k => k !== xAxisKey); // Fallback to other keys

    const PieComponent = Pie as any;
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
      case 'pie':
        return (
          <CommonContainer key={index}>
            <PieChart>
              <PieComponent
                data={data}
                activeIndex={activeIndex}
                activeShape={renderActiveShape}
                onMouseEnter={onPieEnter}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={80}
                paddingAngle={5}
                dataKey={yAxisKeys[0] || 'value'}
                nameKey={xAxisKey || 'name'} // Expect xAxisKey or 'name' from backend
              >
                {data.map((_entry: any, index: number) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </PieComponent>
              <Tooltip />
              <Legend iconType="circle" layout="vertical" align="right" verticalAlign="middle" />
            </PieChart>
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
        return (
          <div key={index} className="bg-red-50 p-4 rounded-lg text-red-600 text-sm">
            Unsupported chart type: {type}
          </div>
        );
    }
  };

  // Main Render Logic
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-600 mb-4" />
        <h3 className="text-xl font-semibold text-gray-800">Generating Analysis...</h3>
        <p className="text-gray-500 mt-2">Analyzing data patterns and creating visualizations</p>
      </div>
    );
  }

  if (!currentDashboard) {
    return (
      <div className="min-h-screen bg-gray-50 p-8 flex items-center justify-center">
        <div className="text-center max-w-lg">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100 mb-8">
            <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <BarChart3 className="w-8 h-8 text-blue-600" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-3">Ready to Visualize?</h2>
            <p className="text-gray-500 mb-8">
              Generate a comprehensive dashboard with interactive charts and AI-driven insights from your data.
            </p>
            <button
              onClick={handleGenerateDashboard}
              className="w-full bg-blue-600 text-white px-6 py-4 rounded-xl font-semibold hover:bg-blue-700 transition-colors shadow-lg hover:shadow-blue-500/25 flex items-center justify-center gap-2"
            >
              <TrendingUp className="w-5 h-5" />
              Generate Dashboard
            </button>
          </div>
          <button
            onClick={() => setCurrentStep(-1)}
            className="text-gray-500 hover:text-gray-700 font-medium flex items-center gap-2 mx-auto transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Workflow
          </button>
        </div>
      </div>
    );
  }

  const charts = currentDashboard.charts || [];
  const kpiCharts = charts.filter((c: any) => c.type === 'kpi');
  const otherCharts = charts.filter((c: any) => c.type !== 'kpi');

  return (
    <div className="min-h-screen bg-gray-50 p-6 md:p-8">
      <div className="max-w-7xl mx-auto space-y-8">

        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <button
              onClick={() => setCurrentStep(-1)}
              className="text-gray-500 hover:text-gray-800 text-sm font-medium flex items-center gap-1 mb-2 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Workflow
            </button>
            <h1 className="text-3xl font-bold text-gray-900">Dashboard</h1>
            <p className="text-gray-500">
              {isMultiTable ? `Visualizing: ${selectedTableForDashboard}` : 'Interactive Data Overview'}
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            {isMultiTable && tableNames.length > 0 && (
              <select
                value={selectedTableForDashboard}
                onChange={(e) => handleTableChange(e.target.value)}
                className="bg-white border border-gray-200 text-gray-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2.5"
              >
                {tableNames.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}
            <button
              onClick={handleGenerateDashboard}
              className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Regenerate
            </button>
            <button
              onClick={() => setCurrentStep(5)}
              className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              <FileText className="w-4 h-4" />
              Report
            </button>
          </div>
        </div>

        {/* KPIs Grid */}
        {kpiCharts.length > 0 && (
          <div>
            <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
              <Activity className="w-5 h-5 text-blue-600" />
              Key Metrics
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {kpiCharts.map((chart: any, i: number) => renderChart(chart, i))}
            </div>
          </div>
        )}

        {/* Main Charts Grid */}
        <div>
          <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2 mt-8">
            <PieChartIcon className="w-5 h-5 text-purple-600" />
            Visualizations
          </h2>
          {otherCharts.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {otherCharts.map((chart: any, i: number) => renderChart(chart, i))}
            </div>
          ) : (
            <div className="text-center py-12">
              <p className="text-gray-500">No charts generated yet.</p>
            </div>
          )}
        </div>

        {/* Add More Button */}
        <div className="flex justify-center py-8">
          <button
            onClick={handleAddMoreCharts}
            disabled={loadingMoreCharts}
            className="group bg-white border border-gray-200 hover:border-blue-300 hover:bg-blue-50 text-gray-700 hover:text-blue-700 font-medium py-3 px-6 rounded-xl transition-all shadow-sm hover:shadow flex items-center gap-3"
          >
            <div className="bg-blue-100 p-2 rounded-lg group-hover:bg-blue-200 transition-colors">
              {loadingMoreCharts ? <Loader2 className="w-5 h-5 text-blue-600 animate-spin" /> : <PlusCircle className="w-5 h-5 text-blue-600" />}
            </div>
            <div className="text-left">
              <span className="block text-sm font-semibold">Generate More Charts</span>
              <span className="block text-xs text-gray-500 group-hover:text-blue-600">Discover new visualizations for your data</span>
            </div>
          </button>
        </div>

        {/* Insights Section */}
        {currentDashboard.insights && currentDashboard.insights.length > 0 && (
          <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-xl p-6 border border-blue-100">
            <h2 className="text-lg font-bold text-blue-900 mb-4 flex items-center gap-2">
              <TrendingUp className="w-5 h-5" />
              AI Insights
            </h2>
            <div className="grid md:grid-cols-2 gap-4">
              {currentDashboard.insights.map((insight: string, idx: number) => (
                <div key={idx} className="bg-white/60 p-3 rounded-lg flex items-start gap-3 backdrop-blur-sm">
                  <div className="mt-1 w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
                  <p className="text-sm text-blue-800 leading-relaxed">{insight}</p>
                </div>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

