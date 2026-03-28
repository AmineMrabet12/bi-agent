import React, { useEffect, useState } from 'react';
import Plot from 'react-plotly.js';
import {
  BarChart3, Loader2, ArrowLeft, RefreshCw, FileText, PlusCircle,
  TrendingUp, Activity, PieChart as PieChartIcon, MoreVertical, Trash2, Edit
} from 'lucide-react';
import { ChartActionModal } from './ChartActionModal';
import { generateDashboard, addDashboardCharts } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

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


const CommonContainer = ({
  children,
  title,
  description,
  index,
  openMenuIndex,
  onToggleMenu,
  onModify,
  onDelete
}: {
  children: React.ReactNode;
  title: string;
  description?: string;
  index: number;
  openMenuIndex: number | null;
  onToggleMenu: (index: number, e: React.MouseEvent) => void;
  onModify: (index: number) => void;
  onDelete: (index: number) => void;
}) => (
  <div className="bg-white rounded-xl border border-gray-100 p-6 shadow-sm hover:shadow-md transition-all h-[400px] flex flex-col relative group">
    <div className="flex justify-between items-start mb-1">
      <h3 className="text-lg font-semibold text-gray-800 pr-8">{title}</h3>
      <div className="relative">
        <button
          onClick={(e) => onToggleMenu(index, e)}
          className="p-1 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
        >
          <MoreVertical className="w-5 h-5" />
        </button>

        {openMenuIndex === index && (
          <div className="absolute right-0 top-full mt-1 w-32 bg-white rounded-lg shadow-lg border border-gray-100 py-1 z-10 animate-in fade-in zoom-in-95 duration-100">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onModify(index);
              }}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 flex items-center gap-2"
            >
              <Edit className="w-4 h-4" />
              Modify
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(index);
              }}
              className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          </div>
        )}
      </div>
    </div>
    {description && <p className="text-sm text-gray-400 mb-4 truncate">{description}</p>}
    {/* Invisible backdrop to close menu when clicking outside */}
    {openMenuIndex === index && (
      <div
        className="fixed inset-0 z-0"
        onClick={(e) => onToggleMenu(index, e)}
      />
    )}
    <div className="flex-1 w-full min-h-0 relative z-0">
      {children}
    </div>
  </div>
);

export const DashboardView: React.FC = () => {
  const { sessionId, tableNames, isMultiTable, selectedTable, dashboards, dashboard: legacyDashboard, setDashboard, updateStepStatus, setCurrentStep, setErrorPopup, setSelectedTable, dataDictionary } = useStore();
  const [loading, setLoading] = useState(false);
  const [loadingMoreCharts, setLoadingMoreCharts] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [isRegenerating, setIsRegenerating] = useState(false);

  // Use a local state for the dashboard being viewed/edited
  const [currentDashboard, setCurrentDashboard] = useState<any>(null);

  // When selectedTable changes or dashboards update, update local currentDashboard
  useEffect(() => {
    // Determine which dashboard to show
    if (isMultiTable && selectedTable && dashboards[selectedTable]) {
      setCurrentDashboard(dashboards[selectedTable]);
    } else if (!isMultiTable) {
      if (dashboards['default']) {
        // Single table mode -> default dashboard
        setCurrentDashboard(dashboards['default']);
      } else if (Object.keys(dashboards).length > 0) {
        // Fallback for single table if 'default' key isn't explicitly used
        setCurrentDashboard(Object.values(dashboards)[0]);
      } else if (legacyDashboard) {
        // Fallback for VERY old projects saved before the `dashboards` map existed
        setCurrentDashboard(legacyDashboard);
      } else {
        setCurrentDashboard(null);
      }
    } else {
      // No dashboard found for current selection
      setCurrentDashboard(null);
    }
  }, [selectedTable, dashboards, isMultiTable, legacyDashboard]);

  // Ensure a table is selected in multi-table mode
  useEffect(() => {
    if (isMultiTable && tableNames.length > 0 && !selectedTable) {
      setSelectedTable(tableNames[0]);
    }
  }, [isMultiTable, tableNames, selectedTable, setSelectedTable]);

  const [activeChartIndex, setActiveChartIndex] = useState<number | null>(null);
  const [showActionModal, setShowActionModal] = useState(false);
  const [openMenuIndex, setOpenMenuIndex] = useState<number | null>(null);


  const handleGenerateDashboard = async () => {
    const targetTable = isMultiTable ? (selectedTable || undefined) : undefined;

    // In multi-table, user must select a table first. 
    // Ideally selectedTable is already set by the effect above, but double check.
    if (isMultiTable && !targetTable) {
      toast.error("Please select a table to generate a dashboard for.");
      return;
    }

    setLoading(true);
    try {
      const res = await generateDashboard(sessionId!, targetTable, dataDictionary, customPrompt);

      // Update store
      setDashboard(res, targetTable);
      setIsRegenerating(false); // Go back to viewing dashboard
      setCustomPrompt(""); // Clear the prompt for the next generation
      // Local state update happens via useEffect when 'dashboards' changes in store

      updateStepStatus('dashboard', 'completed');
      toast.success('Dashboard generated successfully!');
    } catch (error: any) {
      console.error('Dashboard generation error:', error);
      setErrorPopup(error.response?.data?.detail || 'Failed to generate dashboard');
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
      const tableName = isMultiTable ? (selectedTable || undefined) : undefined;
      const res = await addDashboardCharts(sessionId, existingTitles, tableName, dataDictionary);

      if (res.charts?.length) {
        const updatedDashboard = { ...currentDashboard, charts: [...currentDashboard.charts, ...res.charts] };

        // Update store
        setDashboard(updatedDashboard, tableName);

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

  const handleDeleteChart = (index: number) => {
    if (!currentDashboard) return;
    const updatedCharts = [...currentDashboard.charts];
    updatedCharts.splice(index, 1);

    const updatedDashboard = {
      ...currentDashboard,
      charts: updatedCharts
    };

    const targetTable = isMultiTable ? (selectedTable || undefined) : undefined;
    setDashboard(updatedDashboard, targetTable);

    toast.success('Chart deleted successfully');
    setOpenMenuIndex(null);
  };

  const handleChartUpdate = (newChart: any) => {
    if (!currentDashboard || activeChartIndex === null) return;
    const updatedCharts = [...currentDashboard.charts];
    updatedCharts[activeChartIndex] = newChart;

    const updatedDashboard = {
      ...currentDashboard,
      charts: updatedCharts
    };

    const targetTable = isMultiTable ? (selectedTable || undefined) : undefined;
    setDashboard(updatedDashboard, targetTable);
    setShowActionModal(false);
  };

  const openModifyModal = (index: number) => {
    setActiveChartIndex(index);
    setShowActionModal(true);
    setOpenMenuIndex(null);
  };

  const toggleMenu = (index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuIndex(openMenuIndex === index ? null : index);
  };

  const renderChart = (chart: any, globalIndex: number) => {
    const { title, description, data } = chart;

    // Helper to render CommonContainer with standard props
    const renderContainer = (children: React.ReactNode) => (
      <CommonContainer
        key={`${title}-${globalIndex}`}
        title={title}
        description={description}
        index={globalIndex}
        openMenuIndex={openMenuIndex}
        onToggleMenu={toggleMenu}
        onModify={openModifyModal}
        onDelete={handleDeleteChart}
      >
        {children}
      </CommonContainer>
    );

    if (!data) {
      return renderContainer(
        <div className="flex items-center justify-center h-full text-gray-400 text-sm">
          No data available
        </div>
      );
    }

    const chartData = data?.data || data; // Handle both simplified and full objects (if legacy)
    const chartLayout = data?.layout || {};

    // Detect if this is a KPI (an indicator chart)
    const isKPI = chartData?.[0]?.type === 'indicator';

    if (isKPI) {
      // Use our custom KPI card for consistency
      const kpiValue = chartData[0].value;
      return (
        <KPICard
          key={`${title}-${globalIndex}`}
          title={title}
          value={kpiValue}
          description={description}
        />
      );
    }

    return renderContainer(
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
          hoverlabel: { bgcolor: '#FFF', bordercolor: '#E5E7EB', font: { color: '#374151' } }
        }}
        useResizeHandler={true}
        style={{ width: "100%", height: "100%" }}
        config={{ displayModeBar: false, responsive: true }}
      />
    );
  };

  // Main Render Logic
  if (loading && !currentDashboard) { // Only show full screen loader if no dashboard is present
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-600 mb-4" />
        <h3 className="text-xl font-semibold text-gray-800">Generating Analysis...</h3>
        <p className="text-gray-500 mt-2">Analyzing data patterns and creating visualizations</p>
      </div>
    );
  }

  // Determine chart elements first to avoid rendering empty containers incorrectly when mixed logic existed before
  const chartConfigs = currentDashboard?.charts || [];
  const kpiElements: JSX.Element[] = [];
  const otherElements: JSX.Element[] = [];

  chartConfigs.forEach((chart: any, index: number) => {
    const isKPI = chart.data?.data?.[0]?.type === 'indicator';
    const element = renderChart(chart, index);
    if (isKPI) {
      kpiElements.push(element);
    } else {
      otherElements.push(element);
    }
  });

  if (!currentDashboard || isRegenerating) {
    return (
      <div className="min-h-screen bg-gray-50 p-8 flex items-center justify-center">
        <div className="text-center max-w-lg">
          <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100 mb-8">
            <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <BarChart3 className="w-8 h-8 text-blue-600" />
            </div>
            <div className="flex flex-col gap-6">
              <div>
                <h2 className="text-2xl font-bold text-gray-900 mb-2">Dashboard</h2>
                <p className="text-gray-500">
                  {isMultiTable ? "Select a table to generate insights." : "Ready to generate insights from your data."}
                </p>
              </div>

              {isMultiTable && (
                <div className="w-full">
                  <label className="block text-sm font-medium text-gray-700 mb-1 text-left">Target Table</label>
                  <select
                    value={selectedTable || ''}
                    onChange={(e) => setSelectedTable(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-gray-700"
                  >
                    {tableNames.map(name => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="w-full text-left">
                <label className="block text-sm font-medium text-gray-700 mb-1">Custom Requirements (Optional)</label>
                <textarea
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="E.g., Focus on revenue trends and highlight the lowest performing regions."
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-gray-700 resize-none h-24"
                />
              </div>

              <button
                onClick={handleGenerateDashboard}
                disabled={loading}
                className="w-full bg-blue-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-blue-700 transition-colors shadow-lg hover:shadow-blue-500/25 flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <TrendingUp className="w-5 h-5" />}
                {isRegenerating ? "Regenerate Dashboard" : "Generate Dashboard"}
              </button>

              {isRegenerating && (
                <button
                  onClick={() => setIsRegenerating(false)}
                  disabled={loading}
                  className="w-full bg-gray-200 text-gray-800 px-6 py-3 rounded-xl font-semibold hover:bg-gray-300 transition-colors shadow-sm mt-2"
                >
                  Cancel
                </button>
              )}
            </div>

            {!isRegenerating && (
              <button
                onClick={() => setCurrentStep(-1)}
                className="text-gray-500 hover:text-gray-700 font-medium flex items-center gap-2 mx-auto mt-6 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Workflow
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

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
              {isMultiTable ? `Visualizing Table: ${selectedTable}` : 'Interactive Data Overview'}
            </p>
          </div>

          <div className="flex flex-wrap gap-3 items-center">
            {isMultiTable && (
              <select
                value={selectedTable || ''}
                onChange={(e) => setSelectedTable(e.target.value)}
                className="bg-white border border-gray-200 text-gray-700 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-2.5 min-w-[150px]"
              >
                {tableNames.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}

            <button
              onClick={() => setIsRegenerating(true)}
              className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Regenerate
            </button>
            <button
              onClick={() => setCurrentStep(6)} // Go to Report
              className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              <FileText className="w-4 h-4" />
              Report
            </button>
          </div>
        </div>

        {/* KPIs Grid */}
        {kpiElements.length > 0 && (
          <div>
            <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
              <Activity className="w-5 h-5 text-blue-600" />
              Key Metrics
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {kpiElements}
            </div>
          </div>
        )}

        {/* Main Charts Grid */}
        <div>
          <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2 mt-8">
            <PieChartIcon className="w-5 h-5 text-purple-600" />
            Visualizations
          </h2>
          {otherElements.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {otherElements}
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
        {
          currentDashboard.insights && currentDashboard.insights.length > 0 && (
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
          )
        }

      </div >

      {/* Chart Action Modal */}
      {
        activeChartIndex !== null && currentDashboard && (
          <ChartActionModal
            isOpen={showActionModal}
            onClose={() => setShowActionModal(false)}
            chartIndex={activeChartIndex}
            chartTitle={currentDashboard.charts?.[activeChartIndex]?.title || 'Chart'}
            sessionId={sessionId}
            tableName={isMultiTable ? (selectedTable || undefined) : undefined}
            onChartUpdated={handleChartUpdate}
          />
        )
      }
    </div >
  );
};
