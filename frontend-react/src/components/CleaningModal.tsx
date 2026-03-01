import React, { useState, useEffect } from 'react';
import { Sparkles, Loader2, CheckCircle2, MessageSquarePlus, X } from 'lucide-react';
import { Modal } from './Modal';
import { analyzeData, applyCleaning } from '../services/api';
import { useStore } from '../store/useStore';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export const CleaningModal: React.FC = () => {
  const { sessionId, tableNames, isMultiTable, selectedTable, updateStepStatus, currentStep, setCurrentStep, cleanedDataSummary, cleanedTablesData, appliedCleaningOperations, addAppliedCleaningOperations, setErrorPopup, user } = useStore();
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<any>(null);
  const [selectedOperations, setSelectedOperations] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [userRequest, setUserRequest] = useState('');
  const [useCleanedData, setUseCleanedData] = useState(false);
  const [isAnalyzingCleaned, setIsAnalyzingCleaned] = useState(false);
  const [isCustomRequestOpen, setIsCustomRequestOpen] = useState(false);

  const isOpen = currentStep === 3;

  const currentTargetTable = isMultiTable ? (selectedTable || tableNames[0]) : 'default';
  const previouslyAppliedOps = appliedCleaningOperations[currentTargetTable] || [];

  // Check if cleaned data exists
  const hasCleanedData = isMultiTable
    ? (!!cleanedTablesData && Object.keys(cleanedTablesData).length > 0)
    : !!cleanedDataSummary;

  // Initialize useCleanedData based on whether cleaned data exists when modal opens
  useEffect(() => {
    if (isOpen && hasCleanedData && !useCleanedData && !analysis) {
      // If cleaned data exists and modal just opened, default to analyzing cleaned data
      setUseCleanedData(true);
    }
  }, [isOpen, hasCleanedData]);

  const onClose = () => {
    // Close the modal by setting currentStep to -1
    setCurrentStep(-1);
    // Reset user request but keep useCleanedData preference if cleaned data exists
    setUserRequest('');
    setIsAnalyzingCleaned(false);
    // Don't reset useCleanedData - keep it so next time we analyze cleaned data by default
  };

  const handleAnalyze = async (isCustomRequest: boolean = false) => {
    if (!sessionId) {
      setErrorPopup('No session found');
      return;
    }

    // Determine if we should analyze cleaned data
    const shouldUseCleaned = useCleanedData && hasCleanedData;

    if (shouldUseCleaned && !hasCleanedData) {
      setErrorPopup('No cleaned data found. Please apply cleaning operations first.');
      return;
    }

    setLoading(true);
    setIsAnalyzingCleaned(shouldUseCleaned);
    updateStepStatus('cleaning', 'in_progress');

    try {
      const tableName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;

      let finalUserRequest: string | undefined = undefined;
      if (isCustomRequest && userRequest.trim()) {
        finalUserRequest = `CRITICAL INSTRUCTION: Generate operations EXCLUSIVELY answering the following user request. Do not include any general data quality suggestions. Request: ${userRequest.trim()}`;
      }

      const result = await analyzeData(sessionId, tableName, shouldUseCleaned, finalUserRequest);
      setAnalysis(result.proposal);
      toast.success(`Analysis complete! (${shouldUseCleaned ? 'Cleaned data' : 'Original data'})`);
      setIsCustomRequestOpen(false); // Close the popup upon success
    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Failed to analyze data';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
      updateStepStatus('cleaning', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleApplyCleaning = async () => {
    if (!sessionId || !analysis) {
      setErrorPopup('Please analyze data first');
      return;
    }

    setApplying(true);
    try {
      // Get operations from either 'operations' or 'cleaning_operations' key
      const allOperations = analysis.operations || analysis.cleaning_operations || [];
      const operations = allOperations.filter((_: any, idx: number) =>
        selectedOperations.includes(`op_${idx}`)
      );

      if (operations.length === 0) {
        setErrorPopup('Please select at least one cleaning operation');
        setApplying(false);
        return;
      }

      const tableName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;
      const result = await applyCleaning(sessionId, operations, tableName);

      // Store cleaned data summary
      if (isMultiTable && tableName && result.summary) {
        // For multi-table: update cleanedTablesData
        const store = useStore.getState();
        const currentCleanedTablesData = store.cleanedTablesData || {};
        const updatedCleanedTablesData = {
          ...currentCleanedTablesData,
          [tableName]: {
            ...currentCleanedTablesData[tableName],
            summary: result.summary,
            shape: result.shape,
            columns: result.columns,
          }
        };
        store.setCleanedTablesData(updatedCleanedTablesData);
        // Also set as the current cleaned summary for display
        store.setCleanedDataSummary(result.summary);
      } else if (result.summary) {
        // Single table: store cleaned summary
        useStore.getState().setCleanedDataSummary(result.summary);
      }

      updateStepStatus('cleaning', 'completed', result);
      addAppliedCleaningOperations(operations, tableName || 'default');
      toast.success('Data cleaning applied successfully!');

      // 1. Silent Save to Supabase Cloud if user is authenticated
      if (user && tableName) {
        try {
          // We use UPSERT to overwrite any existing config for this file
          await supabase.from('cleaning_configs').upsert({
            user_id: user.id,
            file_name: tableName,
            cleaning_steps: operations
          }, { onConflict: 'user_id, file_name' });
          console.log("Cleaning configuration securely synced to cloud.");
        } catch (e) {
          console.error("Failed to sync cleaning configuration to Supabase", e);
        }
      }

      // 2. Clear existing dashboard to force regeneration with cleaned data
      useStore.getState().setDashboard(null, tableName);

      // 3. Reset analysis to allow re-analysis of cleaned data
      setAnalysis(null);
      setSelectedOperations([]);
      setUseCleanedData(true); // Set to analyze cleaned data next time
      // Don't close modal - allow user to re-analyze cleaned data
    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Failed to apply cleaning';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setApplying(false);
    }
  };

  const toggleOperation = (index: number) => {
    const key = `op_${index}`;
    if (selectedOperations.includes(key)) {
      setSelectedOperations(selectedOperations.filter((op) => op !== key));
    } else {
      setSelectedOperations([...selectedOperations, key]);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Data Cleaning" size="xl">
      <div className="space-y-6 text-gray-800">
        {isMultiTable && (
          <div>
            <label className="block text-sm font-medium mb-2">Select Table</label>
            <select
              value={selectedTable || ''}
              onChange={(e) => useStore.getState().setSelectedTable(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded-lg"
            >
              {tableNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}

        {!analysis && (
          <div className="space-y-4">
            {/* User Request Input removed to be put inside popup */}

            {/* Previously Applied Operations */}
            {previouslyAppliedOps.length > 0 && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                <h3 className="font-semibold text-green-800 mb-3 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5" />
                  Already Applied Cleaning
                </h3>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-2">
                  {previouslyAppliedOps.map((op: any, i: number) => (
                    <div key={i} className="bg-white border border-green-100 p-2 rounded text-sm text-green-900 shadow-sm flex items-start gap-2">
                      <Sparkles className="w-4 h-4 text-green-500 mt-0.5" />
                      <div>
                        <strong>{op.operation_type || op.operation || `Operation ${i + 1}`}</strong>
                        <p className="text-xs text-green-700 mt-0.5">{op.description || op.reason}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Data Source Selection */}
            {hasCleanedData && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useCleanedData}
                    onChange={(e) => setUseCleanedData(e.target.checked)}
                    className="w-4 h-4"
                  />
                  <span className="text-sm font-medium text-blue-800">
                    Check cleaned data (instead of original data)
                  </span>
                </label>
                <p className="text-xs text-blue-600 mt-1 ml-6">
                  Check this to analyze the data after cleaning operations have been applied
                </p>
              </div>
            )}

            <div className="text-center py-4 relative">
              <Sparkles className="w-16 h-16 mx-auto mb-4 text-blue-500" />
              <p className="text-gray-600 mb-4">
                {hasCleanedData && useCleanedData
                  ? 'Click the button below to analyze your cleaned data and get additional cleaning suggestions.'
                  : 'Click the button below to analyze your data and get cleaning suggestions.'}
              </p>

              {isCustomRequestOpen && (
                <div className="bg-white border border-gray-200 shadow-md rounded-xl p-4 mb-4 text-left transition-all">
                  <div className="flex justify-between items-center mb-2">
                    <label className="block text-sm font-medium text-gray-700">
                      Custom Request
                    </label>
                    <button onClick={() => setIsCustomRequestOpen(false)} className="text-gray-400 hover:text-gray-600">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <textarea
                    value={userRequest}
                    onChange={(e) => setUserRequest(e.target.value)}
                    placeholder="E.g., 'Remove all rows with missing values' or 'Format dates logically'"
                    className="w-full p-3 border border-gray-300 rounded-lg resize-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    rows={3}
                    autoFocus
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Describe specific cleaning operations you'd like the AI to suggest.
                  </p>
                  <div className="flex justify-end gap-2 mt-3">
                    <button
                      onClick={() => handleAnalyze(true)}
                      disabled={loading || !userRequest.trim()}
                      className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {loading && isCustomRequestOpen ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      Generate Custom Suggestions
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto mt-4 sm:mt-0">
                <button
                  onClick={() => setIsCustomRequestOpen(!isCustomRequestOpen)}
                  className={`p-3 px-4 rounded-lg font-semibold transition-colors flex items-center justify-center border gap-2 ${userRequest || isCustomRequestOpen ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                  title="Add Custom Request"
                >
                  <MessageSquarePlus className="w-5 h-5" />
                  <span>Custom Cleaning</span>
                </button>
                <button
                  onClick={() => handleAnalyze(false)}
                  disabled={loading}
                  className="bg-blue-600 text-white px-6 py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2 relative z-50"
                  style={{ pointerEvents: loading ? 'none' : 'auto' }}
                >
                  {loading && !isCustomRequestOpen ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Analyzing...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" />
                      {hasCleanedData && useCleanedData ? 'Analyze Cleaned Data' : 'Analyze Data'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {analysis && (
          <>
            {/* Show which data was analyzed */}
            {isAnalyzingCleaned && (
              <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 mb-4">
                <p className="text-sm text-purple-800 font-medium">
                  ✓ Analyzing cleaned data (after previous cleaning operations)
                </p>
              </div>
            )}

            <div className="bg-green-50 border border-green-200 rounded-lg p-4">
              <h3 className="font-semibold text-green-800 mb-2">Analysis Summary</h3>
              <p className="text-sm text-green-700 mb-2">
                {analysis.reasoning || analysis.summary || 'Analysis completed successfully.'}
              </p>
              {analysis.expected_impact && (
                <p className="text-sm text-green-600 mt-2">
                  <strong>Expected Impact:</strong> {analysis.expected_impact}
                </p>
              )}
            </div>

            {/* Check for operations (backend returns 'operations', not 'cleaning_operations') */}
            {(() => {
              const operations = analysis.operations || analysis.cleaning_operations || [];

              if (operations.length === 0) {
                return (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-6 text-center">
                    <Sparkles className="w-12 h-12 mx-auto mb-3 text-blue-500" />
                    <h3 className="font-semibold text-blue-800 mb-2">No Cleaning Needed</h3>
                    <p className="text-sm text-blue-700">
                      Your data appears to be clean! No cleaning operations are suggested at this time.
                    </p>
                    <p className="text-xs text-blue-600 mt-2">
                      You can proceed directly to dashboard generation.
                    </p>
                  </div>
                );
              }

              return (
                <div>
                  <h3 className="font-semibold mb-4">Suggested Cleaning Operations</h3>
                  <div className="space-y-3 max-h-96 overflow-y-auto">
                    {operations.map((op: any, index: number) => (
                      <div
                        key={index}
                        className={`border-2 rounded-lg p-4 cursor-pointer transition-all ${selectedOperations.includes(`op_${index}`)
                          ? 'border-blue-500 bg-blue-50'
                          : 'border-gray-200 hover:border-gray-300'
                          }`}
                        onClick={() => toggleOperation(index)}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={selectedOperations.includes(`op_${index}`)}
                            onChange={() => toggleOperation(index)}
                            className="mt-1"
                          />
                          <div className="flex-1">
                            <h4 className="font-semibold">
                              {op.operation_type || op.operation || `Operation ${index + 1}`}
                            </h4>
                            <p className="text-sm text-gray-600 mt-1">
                              {op.description || op.reason || 'No description available'}
                            </p>
                            {op.columns_affected && op.columns_affected.length > 0 && (
                              <p className="text-xs text-gray-500 mt-1">
                                <strong>Columns:</strong> {op.columns_affected.join(', ')}
                              </p>
                            )}
                            {op.parameters && Object.keys(op.parameters).length > 0 && (
                              <div className="mt-2 text-xs text-gray-500">
                                <strong>Parameters:</strong> {JSON.stringify(op.parameters)}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* User Request Input removed to be put inside popup */}

            {/* Data Source Toggle (shown when cleaned data exists) */}
            {hasCleanedData && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useCleanedData}
                    onChange={(e) => setUseCleanedData(e.target.checked)}
                    className="w-4 h-4"
                  />
                  <span className="text-sm font-medium text-blue-800">
                    Check cleaned data (instead of original data)
                  </span>
                </label>
              </div>
            )}

            {isCustomRequestOpen && (
              <div className="bg-white border border-gray-200 shadow-md rounded-xl p-4 mb-4 text-left transition-all">
                <div className="flex justify-between items-center mb-2">
                  <label className="block text-sm font-medium text-gray-700">
                    Custom Request
                  </label>
                  <button onClick={() => setIsCustomRequestOpen(false)} className="text-gray-400 hover:text-gray-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <textarea
                  value={userRequest}
                  onChange={(e) => setUserRequest(e.target.value)}
                  placeholder="E.g., 'Remove all rows with missing values' or 'Format dates logically'"
                  className="w-full p-3 border border-gray-300 rounded-lg resize-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  rows={3}
                  autoFocus
                />
                <div className="flex justify-end gap-2 mt-3">
                  <button
                    onClick={() => handleAnalyze(true)}
                    disabled={loading || !userRequest.trim()}
                    className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2 w-full"
                  >
                    {loading && isCustomRequestOpen ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Generate Custom Suggestions
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => setIsCustomRequestOpen(!isCustomRequestOpen)}
                className={`flex-none px-4 py-3 sm:py-2 rounded-lg font-semibold transition-colors flex items-center justify-center border gap-2 ${userRequest || isCustomRequestOpen ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}
                title="Add Custom Request"
              >
                <MessageSquarePlus className="w-5 h-5" />
                <span className="text-sm">Custom Cleaning</span>
              </button>

              <button
                onClick={() => handleAnalyze(false)}
                disabled={loading}
                className="flex-[0.5] bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-semibold hover:bg-gray-300 relative z-50 flex justify-center items-center"
                style={{ pointerEvents: loading ? 'none' : 'auto' }}
              >
                {loading && !isCustomRequestOpen ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                    Analyzing...
                  </>
                ) : (
                  `Re-analyze ${hasCleanedData && useCleanedData ? 'Cleaned Data' : 'Data'}`
                )}
              </button>
              {(() => {
                const operations = analysis.operations || analysis.cleaning_operations || [];
                const hasOperations = operations.length > 0;

                if (!hasOperations) {
                  // No operations needed - allow skipping to dashboard
                  return (
                    <button
                      onClick={() => {
                        // Mark cleaning as completed (skipped) and proceed
                        updateStepStatus('cleaning', 'completed');
                        toast.success('No cleaning needed. Proceeding to Pivot Tables.');
                        setCurrentStep(-1);
                      }}
                      className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-blue-700 flex items-center justify-center gap-2 relative z-50"
                      style={{ pointerEvents: 'auto' }}
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      Proceed to Pivot Tables
                    </button>
                  );
                }

                return (
                  <button
                    onClick={handleApplyCleaning}
                    disabled={applying || selectedOperations.length === 0}
                    className="flex-1 bg-green-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-2 relative z-50"
                    style={{ pointerEvents: applying ? 'none' : 'auto' }}
                  >
                    {applying ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        Applying...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-5 h-5" />
                        Apply Selected Operations
                      </>
                    )}
                  </button>
                );
              })()}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

