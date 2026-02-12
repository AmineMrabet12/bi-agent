import React, { useState } from 'react';
import { Modal } from './Modal';
import { BarChart3, Loader2, SkipForward, Database, Columns, AlertCircle, Copy, HardDrive } from 'lucide-react';
import { getDataQuality } from '../services/api';
import { useStore } from '../store/useStore';
import Plot from 'react-plotly.js';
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

  // Sync local data with persistent data on mount/change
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
    // setLocalData(null); // Don't clear immediately to avoid flickering if we want
    try {
      const result = await getDataQuality(sessionId, tableName);
      const newData = { summary: result.summary, charts: result.charts || [] };
      setLocalData(newData);
      setDataQualityResult(newData, dataKey); // Persist to store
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
                      {charts.map((chart: any, idx: number) => (
                        <div key={idx} className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                          <h4 className="text-sm font-semibold text-gray-700 mb-2">{chart.title}</h4>
                          {chart.figure && (
                            <Plot
                              data={chart.figure.data || []}
                              layout={{
                                ...chart.figure.layout,
                                autosize: true,
                                height: 320,
                                margin: { l: 50, r: 30, t: 40, b: 80 },
                              }}
                              config={{ responsive: true, displayModeBar: true }}
                              style={{ width: '100%', minHeight: 320 }}
                            />
                          )}
                        </div>
                      ))}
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
