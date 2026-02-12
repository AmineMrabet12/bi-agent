import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Database, Search, ArrowRight, ArrowLeft, Check, Loader2, Server, Globe, Key, HardDrive, List, Table2 } from 'lucide-react';
import { useStore } from '../store/useStore';
import { testSqlConnection, listDatabases, listTables, uploadSqlTables } from '../services/api';
import toast from 'react-hot-toast';

// Steps: 1=Connector, 2=Connection, 3=Database, 4=Tables
const STEPS = [
    { id: 1, title: "Select Connector", icon: Globe },
    { id: 2, title: "Connection Details", icon: Server },
    { id: 3, title: "Select Database", icon: Database },
    { id: 4, title: "Select Tables", icon: List },
];

const CONNECTORS = [
    { id: 'postgresql', name: 'PostgreSQL', icon: '🐘', color: 'bg-blue-600' },
    { id: 'mysql', name: 'MySQL', icon: '🐬', color: 'bg-orange-500' },
    { id: 'mssql', name: 'SQL Server', icon: '🏢', color: 'bg-red-600' },
    { id: 'sqlite', name: 'SQLite', icon: '🪶', color: 'bg-blue-400' },
];

export const SQLLoadingView: React.FC = () => {
    const { setSessionId, updateStepStatus, setMultiTable, setDataSummary, setTablesData, setErrorPopup, setModelingNodes, setModelingEdges } = useStore();
    const [step, setStep] = useState(1);
    const [loading, setLoading] = useState(false);

    // Data State
    const [connector, setConnector] = useState('');
    const [connectionDetails, setConnectionDetails] = useState({
        host: 'localhost',
        port: '',
        username: '',
        password: '',
        database: '' // For SQLite or initial DB
    });
    const [databases, setDatabases] = useState<string[]>([]);
    const [selectedDatabase, setSelectedDatabase] = useState('');
    const [tables, setTables] = useState<string[]>([]);
    const [selectedTables, setSelectedTables] = useState<string[]>([]);
    const [searchTerm, setSearchTerm] = useState('');

    // Computed connection string
    const getConnectionString = () => {
        const { host, port, username, password, database } = connectionDetails;
        const portPart = port ? `:8080` : '';
        if (connector === 'postgresql') return `postgresql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart}/postgres`;
        if (connector === 'mysql') return `mysql+pymysql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart || ':3306'}`;
        if (connector === 'mssql') return `mssql+pyodbc://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}${portPart || ':1433'}/${database || 'master'}?driver=ODBC+Driver+17+for+SQL+Server`;
        if (connector === 'sqlite') return `sqlite:///${database}`;
        return '';
    };

    const handleTestConnection = async () => {
        setLoading(true);
        try {
            const connStr = getConnectionString();
            await testSqlConnection({ connection_string: connStr, db_type: connector });

            // If successful, fetch databases
            const dbResult = await listDatabases(connStr, connector);
            setDatabases(dbResult.databases || []);
            toast.success("Connected successfully!");
            setStep(3);
        } catch (error: any) {
            toast.error(error.response?.data?.detail || "Connection failed");
        } finally {
            setLoading(false);
        }
    };

    const handleSelectDatabase = async (db: string) => {
        setSelectedDatabase(db);
        setLoading(true);
        try {
            const connStr = getConnectionString();
            const result = await listTables(connStr, db, connector);
            setTables(result.tables || []);
            setStep(4);
        } catch (error: any) {
            toast.error("Failed to list tables");
        } finally {
            setLoading(false);
        }
    };

    const handleLoadData = async () => {
        if (selectedTables.length === 0) return;
        setLoading(true);
        try {
            const result = await uploadSqlTables({
                connection_string: getConnectionString(),
                database: selectedDatabase,
                tables: selectedTables,
                db_type: connector
            });

            setSessionId(result.session_id);
            updateStepStatus('upload', 'completed', result);

            // Clear existing modeling state to force re-initialization
            setModelingNodes([]);
            setModelingEdges([]);

            if (result.is_multi_table && result.tables) {
                setTablesData(result.tables);
                const firstTableKey = Object.keys(result.tables)[0];
                if (firstTableKey) setDataSummary(result.tables[firstTableKey]?.summary);
                setMultiTable(true, result.table_names || []);

                // Skip modeling if only 1 table, otherwise ensure it's pending
                if ((result.table_names || []).length < 2) {
                    updateStepStatus('modeling', 'skipped');
                } else {
                    updateStepStatus('modeling', 'pending');
                }
            } else if (result.summary) {
                setDataSummary(result.summary);
                setTablesData(null);
                updateStepStatus('modeling', 'skipped');
            }

            // setSqlMode(false); // Close view
            toast.success(`Loaded ${selectedTables.length} tables!`);
        } catch (error: any) {
            toast.error("Failed to load data");
            setErrorPopup(error.response?.data?.detail || "Failed to load data");
        } finally {
            setLoading(false);
        }
    };

    const renderStep1 = () => (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
            {CONNECTORS.map((c) => (
                <motion.button
                    key={c.id}
                    whileHover={{ scale: 1.05, y: -5 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => { setConnector(c.id); setStep(2); }}
                    className="bg-white border border-gray-200 p-8 rounded-2xl shadow-sm flex flex-col items-center gap-4 hover:shadow-md transition-all group"
                >
                    <div className={`w-20 h-20 rounded-2xl ${c.color} flex items-center justify-center text-4xl shadow-lg group-hover:shadow-xl transition-all text-white`}>
                        {c.icon}
                    </div>
                    <span className="text-xl font-bold text-gray-800 tracking-wide">{c.name}</span>
                </motion.button>
            ))}
        </div>
    );

    const renderStep2 = () => (
        <div className="max-w-md mx-auto bg-white rounded-2xl border border-gray-200 shadow-xl p-8">
            <h3 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                <Key className="w-5 h-5 text-blue-600" /> Credentials
            </h3>
            <div className="space-y-4">
                {connector !== 'sqlite' && (
                    <>
                        <div className="grid grid-cols-3 gap-4">
                            <div className="col-span-2">
                                <label className="block text-sm text-gray-600 mb-1">Host</label>
                                <input
                                    value={connectionDetails.host}
                                    onChange={e => setConnectionDetails({ ...connectionDetails, host: e.target.value })}
                                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-4 py-2 text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                                    placeholder="localhost"
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-gray-600 mb-1">Port</label>
                                <input
                                    value={connectionDetails.port}
                                    onChange={e => setConnectionDetails({ ...connectionDetails, port: e.target.value })}
                                    className="w-full bg-gray-50 border border-gray-300 rounded-lg px-4 py-2 text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                                    placeholder="5432"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Username</label>
                            <input
                                value={connectionDetails.username}
                                onChange={e => setConnectionDetails({ ...connectionDetails, username: e.target.value })}
                                className="w-full bg-gray-50 border border-gray-300 rounded-lg px-4 py-2 text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                            />
                        </div>
                        <div>
                            <label className="block text-sm text-gray-600 mb-1">Password</label>
                            <input
                                type="password"
                                value={connectionDetails.password}
                                onChange={e => setConnectionDetails({ ...connectionDetails, password: e.target.value })}
                                className="w-full bg-gray-50 border border-gray-300 rounded-lg px-4 py-2 text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                            />
                        </div>
                    </>
                )}
                {(connector === 'sqlite' || connector === 'mssql') && (
                    <div>
                        <label className="block text-sm text-gray-600 mb-1">Database Name / Path</label>
                        <input
                            value={connectionDetails.database}
                            onChange={e => setConnectionDetails({ ...connectionDetails, database: e.target.value })}
                            className="w-full bg-gray-50 border border-gray-300 rounded-lg px-4 py-2 text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                            placeholder={connector === 'sqlite' ? '/path/to/db.sqlite' : 'MyDatabase'}
                        />
                    </div>
                )}
                <button
                    onClick={handleTestConnection}
                    disabled={loading}
                    className="w-full mt-6 bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-xl shadow-lg transition-all flex items-center justify-center gap-2"
                >
                    {loading ? <Loader2 className="animate-spin" /> : <ArrowRight />} Connect
                </button>
            </div>
        </div>
    );

    const renderStep3 = () => (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {databases.map((db) => (
                <motion.button
                    key={db}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleSelectDatabase(db)}
                    className="bg-white border border-gray-200 p-6 rounded-xl shadow-sm flex flex-col items-center gap-3 hover:shadow-md hover:border-blue-300 transition-all group"
                >
                    <HardDrive className="w-12 h-12 text-blue-500 group-hover:text-blue-600 transition-colors" />
                    <span className="text-gray-800 font-medium truncate w-full text-center">{db}</span>
                </motion.button>
            ))}
            <div className="col-span-full text-center text-gray-500 mt-4 text-sm">
                Select a database to browse tables
            </div>
        </div>
    );

    const renderStep4 = () => {
        const filteredTables = tables.filter(t => t.toLowerCase().includes(searchTerm.toLowerCase()));

        return (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xl flex flex-col h-[60vh]">
                <div className="p-6 border-b border-gray-200 flex items-center justify-between">
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                        <input
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            placeholder="Search tables..."
                            className="w-full bg-gray-50 border border-gray-300 rounded-xl pl-10 pr-4 py-2 text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                        />
                    </div>
                    <div className="text-blue-600 font-medium text-sm">
                        {selectedTables.length} selected
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 content-start">
                    {filteredTables.map(table => (
                        <motion.div
                            key={table}
                            onClick={() => {
                                setSelectedTables(prev =>
                                    prev.includes(table) ? prev.filter(t => t !== table) : [...prev, table]
                                );
                            }}
                            className={`p-4 rounded-xl border cursor-pointer flex items-center justify-between transition-all ${selectedTables.includes(table)
                                ? 'bg-blue-50 border-blue-500 shadow-sm'
                                : 'bg-white border-gray-200 hover:bg-gray-50'
                                }`}
                            whileHover={{ scale: 1.01 }}
                            layout
                        >
                            <div className="flex items-center gap-3 overflow-hidden">
                                <Table2 className={`w-5 h-5 ${selectedTables.includes(table) ? 'text-blue-600' : 'text-gray-400'}`} />
                                <span className={`truncate ${selectedTables.includes(table) ? 'text-blue-700 font-medium' : 'text-gray-600'}`}>{table}</span>
                            </div>
                            {selectedTables.includes(table) && (
                                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}>
                                    <Check className="w-5 h-5 text-blue-600" />
                                </motion.div>
                            )}
                        </motion.div>
                    ))}
                </div>

                <div className="p-6 border-t border-gray-200 flex justify-end gap-3">
                    <button
                        onClick={() => setSelectedTables(tables)}
                        className="px-4 py-2 text-gray-600 hover:text-blue-600 transition-colors font-medium"
                    >
                        Select All
                    </button>
                    <button
                        onClick={handleLoadData}
                        disabled={selectedTables.length === 0 || loading}
                        className="px-8 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                    >
                        {loading ? <Loader2 className="animate-spin" /> : <Database />}
                        Import Selected Data
                    </button>
                </div>
            </div>
        );
    };

    return (
        <div className="fixed inset-0 z-50 bg-gray-50 text-gray-800 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="h-20 border-b border-gray-200 flex items-center justify-between px-8 bg-white shadow-sm">
                <div className="flex items-center gap-4">
                    {step > 1 && (
                        <button onClick={() => setStep(step - 1)} className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-600">
                            <ArrowLeft />
                        </button>
                    )}
                    <h1 className="text-2xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">
                        Connect Data Source
                    </h1>
                </div>
                <button onClick={() => { }} className="text-gray-500 hover:text-gray-800 font-medium">Close</button>
            </div>

            {/* Progress Bar */}
            <div className="container mx-auto mt-8 mb-8 px-4">
                <div className="flex justify-between relative max-w-3xl mx-auto">
                    <div className="absolute top-1/2 left-0 w-full h-1 bg-gray-200 -z-10 -translate-y-1/2 rounded-full" />
                    <div
                        className="absolute top-1/2 left-0 h-1 bg-blue-600 -z-10 -translate-y-1/2 rounded-full transition-all duration-500"
                        style={{ width: `${((step - 1) / 3) * 100}%` }}
                    />
                    {STEPS.map((s) => (
                        <div key={s.id} className={`flex flex-col items-center gap-2 ${step >= s.id ? 'text-blue-600' : 'text-gray-400'}`}>
                            <div className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all bg-white ${step >= s.id ? 'border-blue-600 text-blue-600 shadow-md' : 'border-gray-300 text-gray-300'
                                }`}>
                                <s.icon className="w-5 h-5" />
                            </div>
                            <span className="text-sm font-semibold">{s.title}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 container mx-auto px-4 pb-8 overflow-y-auto">
                <AnimatePresence mode="wait">
                    <motion.div
                        key={step}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -20 }}
                        transition={{ duration: 0.3 }}
                        className="h-full max-w-6xl mx-auto"
                    >
                        {step === 1 && renderStep1()}
                        {step === 2 && renderStep2()}
                        {step === 3 && renderStep3()}
                        {step === 4 && renderStep4()}
                    </motion.div>
                </AnimatePresence>
            </div>
        </div>
    );
};
