import React, { useState, useEffect } from 'react';
import { GitBranch, Plus, Trash2, Loader2 } from 'lucide-react';
import { Modal } from './Modal';
import { getTableSchema, joinTables } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

export const ModelingModal: React.FC = () => {
  const { sessionId, tableNames, isMultiTable, updateStepStatus, setJoinedTable, currentStep, setCurrentStep, setErrorPopup } = useStore();
  const [schemas, setSchemas] = useState<Record<string, Record<string, string>>>({});
  const [loadingSchemas, setLoadingSchemas] = useState(false);
  const [joinConfig, setJoinConfig] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const isOpen = currentStep === 1;
  
  const onClose = () => {
    // Close the modal by setting currentStep to -1
    setCurrentStep(-1);
  };
  
  // Check if modeling is available (requires multiple tables)
  const canModel = isMultiTable && tableNames.length >= 2;

  const handleLoadSchemas = async () => {
    setLoadingSchemas(true);
    try {
      // Note: This requires connection info stored in session
      // For now, we'll skip schema loading and let users type column names
      toast.info('Please enter column names manually');
      setLoadingSchemas(false);
    } catch (error: any) {
      setErrorPopup('Failed to load schemas');
      setLoadingSchemas(false);
    }
  };

  const handleAddJoin = () => {
    if (tableNames.length < 2) return;
    setJoinConfig([
      ...joinConfig,
      {
        left_table: tableNames[0],
        right_table: tableNames[1] || tableNames[0],
        left_key: '',
        right_key: '',
        join_type: 'inner',
      },
    ]);
  };

  const handleRemoveJoin = (index: number) => {
    setJoinConfig(joinConfig.filter((_, i) => i !== index));
  };

  const handleUpdateJoin = (index: number, field: string, value: any) => {
    const updated = [...joinConfig];
    updated[index] = { ...updated[index], [field]: value };
    setJoinConfig(updated);
  };

  const handleExecuteJoin = async () => {
    if (!sessionId) {
      setErrorPopup('No session found');
      return;
    }

    // Validate
    for (const join of joinConfig) {
      if (!join.left_key || !join.right_key) {
        setErrorPopup('Please specify join keys for all operations');
        return;
      }
    }

    setLoading(true);
    try {
      const result = await joinTables(sessionId, joinConfig);
      setJoinedTable(result);
      updateStepStatus('modeling', 'completed', result);
      toast.success('Tables joined successfully!');
      setCurrentStep(-1); // Close modal
    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Failed to join tables';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
      updateStepStatus('modeling', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Data Modeling - Join Tables" size="xl">
      <div className="space-y-6 text-gray-800">
        {!canModel ? (
          <div className="text-center py-12">
            <GitBranch className="w-16 h-16 mx-auto mb-4 text-gray-400" />
            <h3 className="text-xl font-semibold text-gray-800 mb-2">Data Modeling Not Available</h3>
            <p className="text-gray-600 mb-4">
              Data Modeling (table joining) is only available when you have uploaded 2 or more tables from a SQL database.
            </p>
            <p className="text-sm text-gray-500">
              {isMultiTable 
                ? `You currently have ${tableNames.length} table(s). Need at least 2 tables to join.`
                : 'You uploaded a single file. To use data modeling, please upload multiple tables from a SQL database.'}
            </p>
            <button
              onClick={onClose}
              className="mt-6 bg-blue-600 text-white px-6 py-2 rounded-lg font-semibold hover:bg-blue-700 relative z-50"
              style={{ pointerEvents: 'auto' }}
            >
              Close
            </button>
          </div>
        ) : (
          <>
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <p className="text-sm text-blue-800">
                You have {tableNames.length} table(s) loaded. Configure joins to create a unified dataset.
              </p>
            </div>

        <div>
          <button
            onClick={handleLoadSchemas}
            disabled={loadingSchemas}
            className="mb-4 px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-semibold flex items-center gap-2 relative z-50"
            style={{ pointerEvents: loadingSchemas ? 'none' : 'auto' }}
          >
            {loadingSchemas ? <Loader2 className="w-4 h-4 animate-spin" /> : '📋 Load Table Schemas'}
          </button>

          {Object.keys(schemas).length > 0 && (
            <div className="space-y-2 mb-4">
              {Object.entries(schemas).map(([table, schema]) => (
                <details key={table} className="border border-gray-200 rounded-lg p-2">
                  <summary className="font-semibold cursor-pointer">{table}</summary>
                  <div className="mt-2 text-sm text-gray-600">
                    {Object.entries(schema).map(([col, type]) => (
                      <div key={col} className="flex justify-between">
                        <span>{col}</span>
                        <span className="text-gray-400">{type}</span>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Join Operations</h3>
            <button
              onClick={handleAddJoin}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center gap-2 relative z-50"
              style={{ pointerEvents: 'auto' }}
            >
              <Plus className="w-4 h-4" />
              Add Join
            </button>
          </div>

          {joinConfig.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              No join operations configured. Click "Add Join" to get started.
            </div>
          ) : (
            <div className="space-y-4">
              {joinConfig.map((join, index) => (
                <div key={index} className="border border-gray-200 rounded-lg p-4">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="font-semibold">Join {index + 1}</h4>
                    <button
                      onClick={() => handleRemoveJoin(index)}
                      className="text-red-600 hover:text-red-700 relative z-50"
                      style={{ pointerEvents: 'auto' }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1">Left Table</label>
                      <select
                        value={join.left_table}
                        onChange={(e) => handleUpdateJoin(index, 'left_table', e.target.value)}
                        className="w-full p-2 border border-gray-300 rounded-lg"
                      >
                        {tableNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Right Table</label>
                      <select
                        value={join.right_table}
                        onChange={(e) => handleUpdateJoin(index, 'right_table', e.target.value)}
                        className="w-full p-2 border border-gray-300 rounded-lg"
                      >
                        {tableNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Left Join Key</label>
                      <input
                        type="text"
                        value={join.left_key}
                        onChange={(e) => handleUpdateJoin(index, 'left_key', e.target.value)}
                        className="w-full p-2 border border-gray-300 rounded-lg"
                        placeholder="Column name"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium mb-1">Right Join Key</label>
                      <input
                        type="text"
                        value={join.right_key}
                        onChange={(e) => handleUpdateJoin(index, 'right_key', e.target.value)}
                        className="w-full p-2 border border-gray-300 rounded-lg"
                        placeholder="Column name"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium mb-1">Join Type</label>
                      <select
                        value={join.join_type}
                        onChange={(e) => handleUpdateJoin(index, 'join_type', e.target.value)}
                        className="w-full p-2 border border-gray-300 rounded-lg"
                      >
                        <option value="inner">Inner Join</option>
                        <option value="left">Left Join</option>
                        <option value="right">Right Join</option>
                        <option value="outer">Outer Join</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

            {joinConfig.length > 0 && (
              <button
                onClick={handleExecuteJoin}
                disabled={loading}
                className="w-full bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 relative z-50"
                style={{ pointerEvents: loading ? 'none' : 'auto' }}
              >
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : '🔗 Execute Join'}
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

