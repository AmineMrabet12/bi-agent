import React, { useRef, useState } from 'react';
import { LayoutTemplate, Plug } from 'lucide-react';
import { LiveSourcePicker, TemplatePicker } from './ImportSources';
import { Upload, Database, FileText, Loader2, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Modal } from './Modal';
import { uploadFile, testSqlConnection, listDatabases, listTables, uploadSqlTables, applyCleaning, getCleaningConfig } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

export const ModernUploadModal: React.FC = () => {
    const { currentStep, sessionId, setSessionId, updateStepStatus, setMultiTable, setCurrentStep, setErrorPopup, setSampleData, user, reset, setIsSaveModalOpen, setResumeUploadCallback } = useStore();
    const isOpen = currentStep === 0;

    const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
    const [pendingAction, setPendingAction] = useState<'file' | 'sql' | 'other' | null>(null);
    // Live sources and templates pass their import here so the same 'replace current work?' check applies.
    const pendingOther = useRef<(() => Promise<void>) | null>(null);
    const runImport = (action: () => Promise<void>) => {
        if (sessionId) {
            pendingOther.current = action;
            setPendingAction('other');
            setShowOverwriteConfirm(true);
            return;
        }
        action();
    };

    const [uploadType, setUploadType] = useState<'file' | 'sql' | 'live' | 'template'>('file');
    const [file, setFile] = useState<File | null>(null);
    const [loading, setLoading] = useState(false);
    const [dragActive, setDragActive] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);

    // SQL connection state
    const [dbType, setDbType] = useState('postgresql');
    const [host, setHost] = useState('localhost');
    const [port, setPort] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [database] = useState('');
    const [connectionString, setConnectionString] = useState('');
    const [databases, setDatabases] = useState<string[]>([]);
    const [selectedDatabase, setSelectedDatabase] = useState('');
    const [tables, setTables] = useState<string[]>([]);
    const [selectedTables, setSelectedTables] = useState<string[]>([]);
    const [connectionTested, setConnectionTested] = useState(false);

    const onClose = () => setCurrentStep(-1);

    // Drag & Drop handlers
    const handleDrag = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'dragenter' || e.type === 'dragover') {
            setDragActive(true);
        } else if (e.type === 'dragleave') {
            setDragActive(false);
        }
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(false);
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            setFile(e.dataTransfer.files[0]);
        }
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            setFile(e.target.files[0]);
        }
    };

    // Upload Logic (Reused from UploadModal but with progress simulation)
    const handleFileUpload = async (force: boolean = false) => {
        if (!file) return;

        if (sessionId && !force) {
            setPendingAction('file');
            setShowOverwriteConfirm(true);
            return;
        }

        setLoading(true);
        // Simulate progress
        const interval = setInterval(() => {
            setUploadProgress(prev => Math.min(prev + 10, 90));
        }, 200);

        try {
            const result = await uploadFile(file);
            clearInterval(interval);
            setUploadProgress(100);

            setSessionId(result.session_id);
            updateStepStatus('upload', 'completed', result);

            if (result.summary) useStore.getState().setDataSummary(result.summary);
            if (result.sample_data && !result.is_multi_table) setSampleData(result.sample_data);

            if (result.is_multi_table) {
                setMultiTable(true, result.table_names || []);
            } else {
                updateStepStatus('modeling', 'skipped');
            }

            // --- Auto-Appy Cloud Cleaning Rules ---
            if (user && !result.is_multi_table) { // Simplifies application, auto-clean is just for single files for now
                try {
                    const savedSteps = await getCleaningConfig(file.name);

                    if (savedSteps && savedSteps.length) {
                        toast.success('Re-applying your saved cleaning rules for this file…');
                        const cleanResult = await applyCleaning(result.session_id, savedSteps);

                        useStore.getState().setCleanedDataSummary(cleanResult.summary);
                        updateStepStatus('cleaning', 'completed', cleanResult);
                        toast.success("Auto-cleared data based on your saved rules!");
                    }
                } catch (e) {
                    console.error("Auto-clean search failed:", e);
                }
            }
            // --- End Auto-Appy Cloud Cleaning Rules ---

            toast.success('Upload complete!');

            if (!result.is_multi_table) {
                useStore.getState().setIsDictionaryModalOpen(true);
            }
            setTimeout(() => setCurrentStep(-1), 500); // Slight delay for animation
        } catch (error: any) {
            clearInterval(interval);
            setUploadProgress(0);
            const msg = error.response?.data?.detail || error.message || 'Upload failed';
            setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
            updateStepStatus('upload', 'error');
        } finally {
            setLoading(false);
        }
    };

    // SQL Logic (Reused from UploadModal)
    const handleTestConnection = async () => {
        setLoading(true);
        try {
            let connString = connectionString;
            if (!connString) {
                const portPart = port ? `:${port}` : ''; // Fix port logic slightly
                if (dbType === 'postgresql') connString = `postgresql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart}/postgres`;
                else if (dbType === 'mysql') connString = `mysql+pymysql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart || ':3306'}`;
                else if (dbType === 'mssql') connString = `mssql+pyodbc://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart || ':1433'}/${database}?driver=ODBC+Driver+17+for+SQL+Server`;
                else if (dbType === 'sqlite') connString = `sqlite:///${database}`;
            }

            await testSqlConnection({ connection_string: connString, db_type: dbType });
            const dbResult = await listDatabases(connString, dbType);
            setDatabases(dbResult.databases || []);
            setConnectionString(connString);
            setConnectionTested(true);
            toast.success('Connected successfully!');
        } catch (error: any) {
            setErrorPopup(error.response?.data?.detail || 'Connection failed');
        } finally {
            setLoading(false);
        }
    };

    const handleLoadTables = async () => {
        if (!selectedDatabase) return;
        setLoading(true);
        try {
            const result = await listTables(connectionString, selectedDatabase, dbType);
            setTables(result.tables || []);
            toast.success('Tables loaded');
        } catch (error: any) {
            setErrorPopup(error.response?.data?.detail || 'Failed to load tables');
        } finally {
            setLoading(false);
        }
    };

    const handleSqlUpload = async (force: boolean = false) => {
        if (!selectedDatabase || selectedTables.length === 0) return;

        if (sessionId && !force) {
            setPendingAction('sql');
            setShowOverwriteConfirm(true);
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

            if (result.is_multi_table && result.tables) {
                useStore.getState().setTablesData(result.tables);
                const tableKeys = Object.keys(result.tables);
                if (tableKeys.length > 0 && result.tables[tableKeys[0]]?.summary) {
                    useStore.getState().setDataSummary(result.tables[tableKeys[0]].summary);
                }
            } else if (result.summary) {
                useStore.getState().setDataSummary(result.summary);
                useStore.getState().setTablesData(null);
            }

            if (result.is_multi_table) {
                setMultiTable(true, result.table_names || []);
                setSampleData(null);
                if ((result.table_names || []).length < 2) updateStepStatus('modeling', 'skipped');
            } else {
                updateStepStatus('modeling', 'skipped');
                useStore.getState().setIsDictionaryModalOpen(true);
            }

            toast.success('Tables imported successfully!');
            setCurrentStep(-1);
        } catch (error: any) {
            setErrorPopup(error.response?.data?.detail || 'Failed to import tables');
            updateStepStatus('upload', 'error');
        } finally {
            setLoading(false);
        }
    };


    return (
        <Modal isOpen={isOpen} onClose={onClose} title="" size="xl">
            <div className="flex flex-col h-[70vh] bg-white rounded-xl overflow-hidden">
                {/* Header / Tabs */}
                <div className="bg-slate-50 border-b border-slate-200">
                    <div className="p-6 pb-0">
                        <h2 className="text-2xl font-bold text-slate-800 mb-2">Add Data Source</h2>
                        <p className="text-slate-500 mb-6">Connect your data to start generating insights.</p>
                    </div>
                    <div className="flex px-6 space-x-6">
                        <button
                            onClick={() => setUploadType('file')}
                            className={`pb-4 px-2 text-sm font-medium transition-colors relative ${uploadType === 'file' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
                                }`}
                        >
                            <span className="flex items-center gap-2"><FileText className="w-4 h-4" /> File Upload</span>
                            {uploadType === 'file' && (
                                <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600" />
                            )}
                        </button>
                        <button
                            onClick={() => setUploadType('sql')}
                            className={`pb-4 px-2 text-sm font-medium transition-colors relative ${uploadType === 'sql' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
                                }`}
                        >
                            <span className="flex items-center gap-2"><Database className="w-4 h-4" /> SQL Database</span>
                            {uploadType === 'sql' && (
                                <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600" />
                            )}
                        </button>
                        <button
                            onClick={() => setUploadType('live')}
                            className={`pb-4 px-2 text-sm font-medium transition-colors relative ${uploadType === 'live' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            <span className="flex items-center gap-2"><Plug className="w-4 h-4" /> Connected sources</span>
                            {uploadType === 'live' && (
                                <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600" />
                            )}
                        </button>
                        <button
                            onClick={() => setUploadType('template')}
                            className={`pb-4 px-2 text-sm font-medium transition-colors relative ${uploadType === 'template' ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            <span className="flex items-center gap-2"><LayoutTemplate className="w-4 h-4" /> Templates</span>
                            {uploadType === 'template' && (
                                <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600" />
                            )}
                        </button>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto p-8 relative">
                    {uploadType === 'live' && <LiveSourcePicker run={runImport} />}
                    {uploadType === 'template' && <TemplatePicker run={runImport} />}
                    <AnimatePresence mode="wait">
                        {uploadType === 'live' || uploadType === 'template' ? null : uploadType === 'file' ? (
                            <motion.div
                                key="file"
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 20 }}
                                className="h-full flex flex-col items-center justify-center max-w-lg mx-auto"
                            >
                                <div
                                    className={`w-full aspect-[4/3] rounded-2xl border-2 border-dashed transition-all duration-300 flex flex-col items-center justify-center relative bg-slate-50/50 ${dragActive ? 'border-blue-500 bg-blue-50 scale-105' : 'border-slate-300 hover:border-slate-400'
                                        }`}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                >
                                    <input type="file" className="hidden" id="file-upload" onChange={handleFileChange} accept=".csv,.xlsx,.xls" />

                                    {!file ? (
                                        <label htmlFor="file-upload" className="flex flex-col items-center cursor-pointer w-full h-full justify-center p-8">
                                            <div className="w-20 h-20 bg-white rounded-full shadow-lg flex items-center justify-center mb-6">
                                                <Upload className="w-10 h-10 text-blue-500" />
                                            </div>
                                            <h3 className="text-lg font-semibold text-slate-700 mb-2">Click or Drag file to upload</h3>
                                            <p className="text-slate-500 text-sm mb-6">Support for CSV, Excel (xlsx, xls)</p>
                                            <span className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition shadow-md">
                                                Browse Files
                                            </span>
                                        </label>
                                    ) : (
                                        <div className="flex flex-col items-center w-full p-8">
                                            <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center mb-4 text-blue-600">
                                                <FileText className="w-8 h-8" />
                                            </div>
                                            <h4 className="font-semibold text-slate-800 text-lg mb-1">{file.name}</h4>
                                            <p className="text-slate-500 text-sm mb-6">{(file.size / 1024 / 1024).toFixed(2)} MB</p>

                                            {loading ? (
                                                <div className="w-full max-w-xs">
                                                    <div className="flex justify-between text-xs mb-1 font-medium text-slate-600">
                                                        <span>Uploading...</span>
                                                        <span>{uploadProgress}%</span>
                                                    </div>
                                                    <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                                                        <motion.div
                                                            className="h-full bg-blue-500"
                                                            initial={{ width: 0 }}
                                                            animate={{ width: `${uploadProgress}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="flex gap-3">
                                                    <button onClick={() => setFile(null)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium">Remove</button>
                                                    <button onClick={() => handleFileUpload(false)} className="px-6 py-2 bg-blue-600 text-white rounded-lg shadow-lg hover:bg-blue-700 hover: transition-all text-sm font-medium">
                                                        Process File
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </motion.div>
                        ) : (
                            <motion.div
                                key="sql"
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -20 }}
                                className="space-y-6"
                            >
                                {!connectionTested ? (
                                    <div className="max-w-2xl mx-auto space-y-6">
                                        <div className="grid grid-cols-2 gap-6">
                                            <div className="col-span-2">
                                                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Database Type</label>
                                                <select value={dbType} onChange={(e) => setDbType(e.target.value)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm">
                                                    <option value="postgresql">PostgreSQL</option>
                                                    <option value="mysql">MySQL</option>
                                                    <option value="mssql">SQL Server</option>
                                                    <option value="sqlite">SQLite</option>
                                                </select>
                                            </div>
                                            <div><label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Host</label><input value={host} onChange={e => setHost(e.target.value)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="localhost" /></div>
                                            <div><label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Port</label><input value={port} onChange={e => setPort(e.target.value)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" placeholder="5432" /></div>
                                            <div><label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Username</label><input value={username} onChange={e => setUsername(e.target.value)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" /></div>
                                            <div><label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm" /></div>
                                        </div>
                                        <button onClick={handleTestConnection} disabled={loading} className="w-full bg-blue-600 text-white font-semibold rounded-lg shadow-lg hover:bg-blue-700 hover: transition-all flex items-center justify-center gap-2 py-3">
                                            {loading ? <Loader2 className="animate-spin" /> : 'Connect & List Databases'}
                                        </button>
                                    </div>
                                ) : (
                                    <div className="max-w-2xl mx-auto space-y-6">
                                        <div className="flex items-center justify-between bg-green-50 p-4 rounded-lg border border-green-200">
                                            <div className="flex items-center gap-3">
                                                <div className="p-2 bg-green-100 rounded-full text-green-600"><CheckCircle2 className="w-5 h-5" /></div>
                                                <div>
                                                    <p className="font-semibold text-green-900">Connected to {host}</p>
                                                    <p className="text-xs text-green-700">{dbType}</p>
                                                </div>
                                            </div>
                                            <button onClick={() => { setConnectionTested(false); setTables([]); setSelectedDatabase(''); }} className="text-sm text-slate-500 hover:text-slate-800 underline">Change Connection</button>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Select Database</label>
                                            <select value={selectedDatabase} onChange={(e) => { setSelectedDatabase(e.target.value); handleLoadTables(); }} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm mb-4">
                                                <option value="">Select Database...</option>
                                                {databases.map(db => <option key={db} value={db}>{db}</option>)}
                                            </select>
                                            <button onClick={handleLoadTables} className="text-sm text-blue-600 hover:underline">Refresh Tables</button>
                                        </div>

                                        {tables.length > 0 && (
                                            <div className="border border-slate-200 rounded-xl overflow-hidden">
                                                <div className="bg-slate-50 p-3 border-b border-slate-200 font-medium text-slate-700 flex justify-between">
                                                    <span>Available Tables ({tables.length})</span>
                                                    <span className="text-xs text-slate-500">{selectedTables.length} selected</span>
                                                </div>
                                                <div className="max-h-60 overflow-y-auto p-2 bg-white space-y-1">
                                                    {tables.map(table => (
                                                        <label key={table} className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-colors ${selectedTables.includes(table) ? 'bg-blue-50 border-blue-200' : 'hover:bg-slate-50'}`}>
                                                            <input type="checkbox" checked={selectedTables.includes(table)} onChange={(e) => {
                                                                if (e.target.checked) setSelectedTables([...selectedTables, table]);
                                                                else setSelectedTables(selectedTables.filter(t => t !== table));
                                                            }} className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500" />
                                                            <span className="text-sm font-medium text-slate-700">{table}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        <button onClick={() => handleSqlUpload(false)} disabled={loading || selectedTables.length === 0} className="w-full bg-blue-600 text-white font-semibold rounded-lg shadow-lg hover:bg-blue-700 hover: transition-all flex items-center justify-center gap-2 py-3">
                                            {loading ? <Loader2 className="animate-spin" /> : `Import ${selectedTables.length} Tables`}
                                        </button>
                                    </div>
                                )}
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            {/* Overwrite Confirmation Modal (Absolute layered on top of the generic Modal layer) */}
            <AnimatePresence>
                {showOverwriteConfirm && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[150] flex items-center justify-center p-4 sm:p-6"
                    >
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="p-6">
                                <h3 className="text-xl font-bold text-gray-900 mb-2">Unsaved Progress Detected</h3>
                                <p className="text-sm text-gray-600 mb-6 leading-relaxed">
                                    You have an active session! Uploading new data will erase your current Dashboards, Pivot Tables, and progress. Do you want to save your current project first?
                                </p>

                                <div className="flex flex-col gap-3 w-full">
                                    <button
                                        onClick={() => {
                                            // Configure the auto-resume callback before booting up the save modal
                                            setResumeUploadCallback(() => {
                                                // When the project successfully saves, forcibly pass the pending upload
                                                if (pendingAction === 'file') handleFileUpload(true);
                                                if (pendingAction === 'sql') handleSqlUpload(true);
                                                if (pendingAction === 'other') { reset(); pendingOther.current?.(); }
                                                setPendingAction(null);
                                            });

                                            setShowOverwriteConfirm(false);
                                            setCurrentStep(-1);
                                            setIsSaveModalOpen(true);
                                        }}
                                        className="w-full px-4 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm rounded-xl transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 flex items-center justify-center gap-2"
                                    >
                                        Save Project First
                                    </button>
                                    <button
                                        onClick={() => {
                                            // 1. Reset everything to kill the old pipeline state
                                            reset();
                                            // 2. We must keep the modal open manually because reset drops it to -1
                                            setCurrentStep(0);
                                            setShowOverwriteConfirm(false);
                                            // 3. Force trigger cached upload asynchronously to allow React to repaint modal flag
                                            setTimeout(() => {
                                                if (pendingAction === 'file') handleFileUpload(true);
                                                if (pendingAction === 'sql') handleSqlUpload(true);
                                                if (pendingAction === 'other') pendingOther.current?.();
                                                setPendingAction(null);
                                            }, 50);
                                        }}
                                        className="w-full px-4 py-3 bg-red-50 hover:bg-red-100 text-red-600 font-medium text-sm rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-red-500"
                                    >
                                        Upload Anyway (Delete Old Work)
                                    </button>
                                    <button
                                        onClick={() => {
                                            setShowOverwriteConfirm(false);
                                            setPendingAction(null);
                                        }}
                                        className="w-full px-4 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium text-sm rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-gray-300"
                                    >
                                        Cancel Upload
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </Modal>
    );
};
