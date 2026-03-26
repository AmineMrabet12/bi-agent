import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useStore } from '../store/useStore';
import { generateDictionary } from '../services/api';
import { Loader2, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';

export const DataDictionaryModal: React.FC = () => {
    const {
        isDictionaryModalOpen,
        setIsDictionaryModalOpen,
        sessionId,
        dataDictionary,
        setDataDictionary,
        setErrorPopup
    } = useStore();

    const [loading, setLoading] = useState(false);
    const [overallDesc, setOverallDesc] = useState('');
    const [columnDescs, setColumnDescs] = useState<Record<string, string>>({});

    useEffect(() => {
        if (isDictionaryModalOpen && sessionId && !dataDictionary) {
            // Auto-generate on open if missing
            handleGenerate();
        } else if (isDictionaryModalOpen && dataDictionary) {
            // Populate from store if already exists
            setOverallDesc(dataDictionary.overall_description || '');
            setColumnDescs(dataDictionary.column_descriptions || {});
        }
    }, [isDictionaryModalOpen, sessionId, dataDictionary]);

    const handleGenerate = async () => {
        setLoading(true);
        try {
            const result = await generateDictionary(sessionId!);
            if (result) {
                setOverallDesc(result.overall_description || '');
                setColumnDescs(result.column_descriptions || {});
            }
        } catch (e: any) {
            setErrorPopup("Failed to automatically generate data dictionary. " + (e.message || ""));
            setIsDictionaryModalOpen(false); // Close if fails to prevent blocking
        } finally {
            setLoading(false);
        }
    };

    const handleSave = () => {
        if (!overallDesc.trim()) {
            toast.error('Please specify the overall dataset description.');
            return;
        }

        setDataDictionary({
            overall_description: overallDesc,
            column_descriptions: columnDescs
        });

        setIsDictionaryModalOpen(false);
        toast.success('Data context saved! The AI will use this to generate better dashboards.');
    };

    if (!isDictionaryModalOpen) return null;

    return (
        <Modal isOpen={isDictionaryModalOpen} onClose={() => { }} title="Data Context & Dictionary" size="xl">
            <div className="bg-white p-2 sm:p-6 rounded-xl flex flex-col h-[75vh]">
                <div className="mb-6">
                    <p className="text-slate-600 mb-2">
                        The AI has analyzed your dataset and inferred the meaning of your data.
                        Review and correct these descriptions below. This context will heavily improve the accuracy of generated dashboards and analysis.
                    </p>
                </div>

                {loading ? (
                    <div className="flex-1 flex flex-col items-center justify-center space-y-4">
                        <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
                        <p className="text-slate-600 font-medium text-lg">Analyzing dataset semantics...</p>
                        <p className="text-slate-400 text-sm">Building data dictionary context for the AI Agent.</p>
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto pr-2 sm:pr-4 space-y-6 custom-scrollbar">
                        <div className="space-y-3">
                            <label className="block text-sm font-semibold text-slate-700 uppercase tracking-wide">
                                Overall Dataset Description
                            </label>
                            <textarea
                                value={overallDesc}
                                onChange={(e) => setOverallDesc(e.target.value)}
                                className="w-full h-24 p-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all shadow-sm"
                                placeholder="What does this dataset represent? (e.g., E-commerce sales from 2023)"
                            />
                        </div>

                        <div className="space-y-4 pt-4 border-t border-slate-100">
                            <div className="flex items-center justify-between">
                                <label className="block text-sm font-semibold text-slate-700 uppercase tracking-wide">
                                    Column Descriptions
                                </label>
                                <div className="px-3 py-1 bg-blue-50 text-blue-700 rounded-full text-xs font-semibold">
                                    {Object.keys(columnDescs).length} Columns
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {Object.keys(columnDescs).map((colName) => (
                                    <div key={colName} className="bg-slate-50 border border-slate-200 rounded-lg p-3 shadow-sm hover:border-blue-300 transition-colors">
                                        <span className="block text-xs font-bold text-slate-800 mb-2 truncate" title={colName}>
                                            {colName}
                                        </span>
                                        <input
                                            type="text"
                                            value={columnDescs[colName] || ''}
                                            onChange={(e) => setColumnDescs((prev) => ({ ...prev, [colName]: e.target.value }))}
                                            className="w-full bg-white border border-slate-200 rounded px-3 py-2 text-sm text-slate-700 focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder-slate-400"
                                            placeholder={`Description for ${colName}...`}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                <div className="mt-6 pt-6 border-t border-slate-200 flex justify-end gap-3">
                    <button
                        onClick={() => setIsDictionaryModalOpen(false)}
                        className="px-5 py-2.5 text-slate-600 hover:bg-slate-100 font-medium rounded-lg transition-colors"
                    >
                        Skip for now
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={loading}
                        className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg shadow-md shadow-blue-500/20 transition-all flex items-center gap-2 disabled:opacity-50"
                    >
                        <CheckCircle className="w-5 h-5" />
                        Confirm & Continue
                    </button>
                </div>
            </div>
        </Modal>
    );
};
