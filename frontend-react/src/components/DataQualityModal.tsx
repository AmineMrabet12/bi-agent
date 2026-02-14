import React, { useState } from 'react';
import Plot from 'react-plotly.js';
import { Modal } from './Modal';
import { BarChart3, Loader2, SkipForward, Database, Columns, AlertCircle, Copy, HardDrive } from 'lucide-react';
import { getDataQuality } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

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
    const { title, description, data } = chart;

    const CommonContainer = ({ children }: { children: React.ReactNode }) => (
      <div className="bg-white rounded-xl border border-gray-100 p-6 shadow-sm hover:shadow-md transition-all h-[350px] flex flex-col">
        <h3 className="text-lg font-semibold text-gray-800 mb-1">{title}</h3>
        {description && <p className="text-sm text-gray-400 mb-4 truncate">{description}</p>}
        <div className="flex-1 w-full min-h-0">
          {children}
        </div>
      </div>
    );

    if (!data) {
      return (
        <CommonContainer key={index}>
          <div className="flex items-center justify-center h-full text-gray-400 text-sm">
            No data available
          </div>
        </CommonContainer>
      );
    }

    const chartData = data?.data || data;
    const chartLayout = data?.layout || {};

    return (
      <CommonContainer key={index}>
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
          }}
          useResizeHandler={true}
          style={{ width: "100%", height: "100%" }}
          config={{ displayModeBar: false, responsive: true }}
        />
      </CommonContainer>
    );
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
