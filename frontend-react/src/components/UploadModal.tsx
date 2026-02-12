import React, { useState } from 'react';
import { Upload, Database, FileText, Loader2 } from 'lucide-react';
import { Modal } from './Modal';
import { uploadFile, testSqlConnection, listDatabases, listTables, uploadSqlTables } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

export const UploadModal: React.FC = () => {
  const { currentStep, setSessionId, updateStepStatus, setMultiTable, setCurrentStep, setErrorPopup, setSampleData } = useStore();
  const isOpen = currentStep === 0;
  const onClose = () => {
    // Close the modal by setting currentStep to -1 (no step selected)
    // User can click the box again to reopen
    setCurrentStep(-1);
  };

  const [uploadType, setUploadType] = useState<'file' | 'sql'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);

  // SQL connection state
  const [dbType, setDbType] = useState('postgresql');
  const [host, setHost] = useState('localhost');
  const [port, setPort] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [database, setDatabase] = useState('');
  const [connectionString, setConnectionString] = useState('');
  const [databases, setDatabases] = useState<string[]>([]);
  const [selectedDatabase, setSelectedDatabase] = useState('');
  const [tables, setTables] = useState<string[]>([]);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [connectionTested, setConnectionTested] = useState(false);

  const handleFileUpload = async () => {
    if (!file) {
      setErrorPopup('Please select a file');
      return;
    }

    setLoading(true);
    try {
      const result = await uploadFile(file);
      setSessionId(result.session_id);
      updateStepStatus('upload', 'completed', result);

      // Store data summary and first 5 rows (single table)
      if (result.summary) {
        useStore.getState().setDataSummary(result.summary);
      }
      if (result.sample_data && !result.is_multi_table) {
        setSampleData(result.sample_data);
      }
      if (result.is_multi_table) {
        setMultiTable(true, result.table_names || []);
      } else {
        // Single file upload - skip modeling step
        updateStepStatus('modeling', 'skipped');
      }

      toast.success('File uploaded successfully!');
      // Move to next step (cleaning) or close modal
      setCurrentStep(-1);
    } catch (error: any) {
      let msg = 'Failed to upload file';
      if (error.response) {
        // Backend replied with an error
        msg = error.response.data?.detail || `Error ${error.response.status}: ${error.response.statusText}`;
      } else if (error.request) {
        // Request made but no response (Network Error)
        msg = 'Network Error: Cannot reach the backend. Please check your connection.';
      } else {
        msg = error.message;
      }
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
      updateStepStatus('upload', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleTestConnection = async () => {
    setLoading(true);
    try {
      let connString = connectionString;

      if (!connString) {
        const portPart = port ? `:${port}` : '';
        if (dbType === 'postgresql') {
          connString = `postgresql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart}/postgres`;
        } else if (dbType === 'mysql') {
          connString = `mysql+pymysql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart || ':3306'}`;
        } else if (dbType === 'mssql') {
          connString = `mssql+pyodbc://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart || ':1433'}/${database}?driver=ODBC+Driver+17+for+SQL+Server`;
        } else if (dbType === 'sqlite') {
          connString = `sqlite:///${database}`;
        }
      }

      await testSqlConnection({
        connection_string: connString,
        db_type: dbType,
      });

      // List databases
      const dbResult = await listDatabases(connString, dbType);
      setDatabases(dbResult.databases || []);
      setConnectionString(connString);
      setConnectionTested(true);
      toast.success('Connection successful!');
    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Connection failed';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setLoading(false);
    }
  };

  const handleLoadTables = async () => {
    if (!selectedDatabase) {
      setErrorPopup('Please select a database');
      return;
    }

    setLoading(true);
    try {
      const result = await listTables(connectionString, selectedDatabase, dbType);
      setTables(result.tables || []);
      toast.success('Tables loaded!');
    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Failed to load tables';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setLoading(false);
    }
  };

  const handleSqlUpload = async () => {
    if (!selectedDatabase || selectedTables.length === 0) {
      setErrorPopup('Please select database and tables');
      return;
    }

    setLoading(true);
    try {
      const result = await uploadSqlTables({
        connection_string: connectionString,
        database: selectedDatabase,
        tables: selectedTables,
        db_type: dbType,
      });

      setSessionId(result.session_id);
      updateStepStatus('upload', 'completed', result);

      // Store data summary (for multi-table, store all tables data)
      if (result.is_multi_table && result.tables) {
        // Store all tables data for multi-table scenario
        useStore.getState().setTablesData(result.tables);
        // Also store first table's summary as default
        const tableKeys = Object.keys(result.tables);
        if (tableKeys.length > 0) {
          const firstTable = result.tables[tableKeys[0]];
          if (firstTable?.summary) {
            useStore.getState().setDataSummary(firstTable.summary);
          }
        }
      } else if (result.summary) {
        // Single table/file upload
        useStore.getState().setDataSummary(result.summary);
        useStore.getState().setTablesData(null);
      }

      if (result.is_multi_table) {
        setMultiTable(true, result.table_names || []);
        useStore.getState().setSampleData(null);
        // If only one table, skip modeling
        if ((result.table_names || []).length < 2) {
          updateStepStatus('modeling', 'skipped');
        }
      } else {
        // Single file upload - skip modeling step
        updateStepStatus('modeling', 'skipped');
      }

      toast.success('Tables loaded successfully!');
      // Move to next step (cleaning) or close modal
      setCurrentStep(-1);
    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Failed to load tables';
      setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
      updateStepStatus('upload', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Data Upload" size="lg">
      <div className="space-y-6 text-gray-800">
        {/* Upload Type Selection */}
        <div className="flex gap-4">
          <button
            onClick={() => setUploadType('file')}
            className={`flex-1 p-4 rounded-lg border-2 transition-all ${uploadType === 'file'
              ? 'border-blue-500 bg-blue-50'
              : 'border-gray-200 hover:border-gray-300'
              }`}
          >
            <FileText className="w-8 h-8 mx-auto mb-2 text-gray-700" />
            <span className="font-semibold text-gray-800">File Upload</span>
          </button>
          <button
            onClick={() => setUploadType('sql')}
            className={`flex-1 p-4 rounded-lg border-2 transition-all ${uploadType === 'sql'
              ? 'border-blue-500 bg-blue-50'
              : 'border-gray-200 hover:border-gray-300'
              }`}
          >
            <Database className="w-8 h-8 mx-auto mb-2 text-gray-700" />
            <span className="font-semibold text-gray-800">SQL Database</span>
          </button>
        </div>

        {/* File Upload */}
        {uploadType === 'file' && (
          <div className="space-y-4">
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center">
              <Upload className="w-12 h-12 mx-auto mb-4 text-gray-400" />
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="hidden"
                id="file-upload"
              />
              <label
                htmlFor="file-upload"
                className="cursor-pointer text-blue-600 hover:text-blue-700 font-semibold"
              >
                Click to upload or drag and drop
              </label>
              {file && <p className="mt-2 text-sm text-gray-600">{file.name}</p>}
            </div>
            <button
              onClick={handleFileUpload}
              disabled={!file || loading}
              className="w-full bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 relative z-50"
              style={{ pointerEvents: loading ? 'none' : 'auto' }}
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Upload File'}
            </button>
          </div>
        )}

        {/* SQL Upload */}
        {uploadType === 'sql' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Database Type
                </label>
                <select
                  value={dbType}
                  onChange={(e) => setDbType(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg"
                >
                  <option value="postgresql">PostgreSQL</option>
                  <option value="mysql">MySQL</option>
                  <option value="mssql">SQL Server</option>
                  <option value="sqlite">SQLite</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Host</label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg"
                  placeholder="localhost"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Port</label>
                <input
                  type="text"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg"
                  placeholder="5432"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Database Name</label>
                <input
                  type="text"
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg"
                  placeholder="postgres"
                />
              </div>
            </div>

            <button
              onClick={handleTestConnection}
              disabled={loading}
              className="w-full bg-green-600 text-white py-2 rounded-lg font-semibold hover:bg-green-700 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : 'Test Connection'}
            </button>

            {connectionTested && (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Select Database
                  </label>
                  <select
                    value={selectedDatabase}
                    onChange={(e) => {
                      setSelectedDatabase(e.target.value);
                      setTables([]);
                      setSelectedTables([]);
                    }}
                    className="w-full p-2 border border-gray-300 rounded-lg"
                  >
                    <option value="">Select a database</option>
                    {databases.map((db) => (
                      <option key={db} value={db}>
                        {db}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedDatabase && (
                  <>
                    <button
                      onClick={handleLoadTables}
                      disabled={loading}
                      className="w-full bg-blue-600 text-white py-2 rounded-lg font-semibold hover:bg-blue-700 relative z-50"
                      style={{ pointerEvents: loading ? 'none' : 'auto' }}
                    >
                      Load Tables
                    </button>

                    {tables.length > 0 && (
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Select Tables
                        </label>
                        <div className="max-h-40 overflow-y-auto border border-gray-300 rounded-lg p-2">
                          {tables.map((table) => (
                            <label key={table} className="flex items-center gap-2 p-2 hover:bg-gray-50">
                              <input
                                type="checkbox"
                                checked={selectedTables.includes(table)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedTables([...selectedTables, table]);
                                  } else {
                                    setSelectedTables(selectedTables.filter((t) => t !== table));
                                  }
                                }}
                              />
                              <span>{table}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    <button
                      onClick={handleSqlUpload}
                      disabled={selectedTables.length === 0 || loading}
                      className="w-full bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 relative z-50"
                      style={{ pointerEvents: loading ? 'none' : 'auto' }}
                    >
                      {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Load Selected Tables'}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};


