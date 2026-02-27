import React, { useState, useEffect } from 'react';
import { Modal } from './Modal';
import { TableProperties, Loader2, SkipForward, CheckSquare, Square, Play, UploadCloud } from 'lucide-react';
import { suggestTcd, generateTcd } from '../services/api';
import { useStore } from '../store/useStore';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export const TCDModal: React.FC = () => {
    const {
        sessionId,
        tableNames,
        isMultiTable,
        selectedTable,
        currentStep,
        setCurrentStep,
        updateStepStatus,
        setErrorPopup,
        tcdSuggestions,
        setTcdSuggestions,
        generatedTcds,
        setGeneratedTcds,
        steps,
        cleanedTablesData,
        user
    } = useStore();

    const [loadingSuggestions, setLoadingSuggestions] = useState(false);
    const [loadingGeneration, setLoadingGeneration] = useState(false);
    const [savingTcd, setSavingTcd] = useState<number | null>(null);
    const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());

    const isOpen = currentStep === 4;
    const tableName = isMultiTable ? (selectedTable || tableNames[0]) : undefined;

    // Decide whether to use cleaned data based on if the cleaning step was completed
    const hasCleanedData = isMultiTable
        ? !!(tableName && cleanedTablesData && cleanedTablesData[tableName])
        : steps[3].status === 'completed';

    const onClose = () => {
        setCurrentStep(-1);
    };

    const loadSuggestions = async () => {
        if (!sessionId) return;
        setLoadingSuggestions(true);
        try {
            const result = await suggestTcd(sessionId, tableName, hasCleanedData);
            setTcdSuggestions(result.suggestions || []);
            // Select all by default
            setSelectedIndices(new Set((result.suggestions || []).map((_: any, i: number) => i)));
        } catch (error: any) {
            const msg = error.response?.data?.detail || error.message || 'Failed to get TCD suggestions';
            setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
        } finally {
            setLoadingSuggestions(false);
        }
    };

    // Load suggestions when modal opens if we don't have them yet or if we have none for this table
    useEffect(() => {
        if (isOpen) {
            // Auto-skip cleaning step if we're opening TCD without having cleaned data
            if (!hasCleanedData && steps[3].status === 'pending') {
                updateStepStatus('cleaning', 'skipped');
            }

            if (sessionId && tcdSuggestions.length === 0 && !loadingSuggestions) {
                loadSuggestions();
            }
        }
    }, [isOpen, sessionId]);

    const toggleSelection = (index: number) => {
        const newSet = new Set(selectedIndices);
        if (newSet.has(index)) {
            newSet.delete(index);
        } else {
            newSet.add(index);
        }
        setSelectedIndices(newSet);
    };

    const handleGenerate = async () => {
        if (!sessionId) return;
        if (selectedIndices.size === 0) {
            toast.error('Please select at least one Pivot Table to generate.');
            return;
        }

        const configsToGenerate = Array.from(selectedIndices).map(idx => tcdSuggestions[idx]);

        setLoadingGeneration(true);
        try {
            const result = await generateTcd(sessionId, configsToGenerate, tableName, hasCleanedData);
            setGeneratedTcds(result.tcds || []);
            updateStepStatus('tcd', 'completed');
            toast.success('Pivot tables generated successfully.');
        } catch (error: any) {
            const msg = error.response?.data?.detail || error.message || 'Failed to generate TCDs';
            setErrorPopup(typeof msg === 'string' ? msg : JSON.stringify(msg));
        } finally {
            setLoadingGeneration(false);
        }
    };

    const handleSkip = () => {
        updateStepStatus('tcd', 'skipped');
        setCurrentStep(-1);
        toast.success('Pivot Tables step skipped.');
    };

    const handleSaveTCD = async (tcd: any, index: number) => {
        if (!user) {
            toast.error("Please sign in to save TCDs");
            return;
        }

        setSavingTcd(index);
        try {
            const { error } = await supabase.from('tcds').insert({
                user_id: user.id,
                tcd_name: tcd.name || 'Untitled Pivot Table',
                table_name: tableName || 'Unknown Table',
                config_data: tcd
            });

            if (error) throw error;
            toast.success("Pivot table saved to cloud!");
        } catch (error: any) {
            toast.error(error.message || "Failed to save TCD");
        } finally {
            setSavingTcd(null);
        }
    };

    const renderTable = (tcd: any, index: number) => {
        if (tcd.error) {
            return (
                <div key={index} className="bg-red-50 p-4 rounded-xl border border-red-200 mb-6">
                    <h4 className="font-semibold text-red-800 mb-2">{tcd.name}</h4>
                    <p className="text-sm text-red-600">Failed to generate: {tcd.error}</p>
                </div>
            );
        }

        const cols = tcd.columns || [];
        const rows = tcd.data || [];

        return (
            <div key={index} className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-6 shadow-sm group">
                <div className="bg-gray-50 px-4 py-3 border-b border-gray-200 flex justify-between items-center">
                    <div className="flex items-center gap-3">
                        <h4 className="font-semibold text-gray-800">{tcd.name}</h4>
                        <span className="text-xs text-gray-500 bg-gray-200 px-2 py-1 rounded-full">{rows.length} rows</span>
                    </div>
                    {user && (
                        <button
                            onClick={() => handleSaveTCD(tcd, index)}
                            disabled={savingTcd === index}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors text-sm font-medium border border-blue-200 disabled:opacity-50"
                        >
                            {savingTcd === index ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                            Save to Cloud
                        </button>
                    )}
                </div>
                <div className="overflow-x-auto p-0 max-h-80 overflow-y-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="text-gray-700 bg-gray-50 sticky top-0 z-10 shadow-sm">
                            <tr>
                                {cols.map((col: string, i: number) => (
                                    <th key={i} className="px-4 py-2 font-semibold whitespace-nowrap border-b border-gray-200">{col}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row: any, i: number) => (
                                <tr key={i} className="border-b border-gray-100 hover:bg-blue-50/50 transition-colors">
                                    {cols.map((col: string, j: number) => (
                                        <td key={j} className="px-4 py-2 whitespace-nowrap">{row[col] != null ? String(row[col]) : '—'}</td>
                                    ))}
                                </tr>
                            ))}
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={cols.length} className="px-4 py-8 text-center text-gray-500">No data found</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        );
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Pivot Tables (TCD)" size="xl">
            <div className="space-y-6">
                {!sessionId ? (
                    <p className="text-gray-600">Upload data first to generate pivot tables.</p>
                ) : (
                    <>
                        <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 p-4 rounded-xl border border-gray-200">
                            <div>
                                <h3 className="text-md font-semibold text-gray-800 flex items-center gap-2">
                                    <TableProperties className="w-5 h-5 text-blue-600" />
                                    AI Suggested Pivot Tables
                                </h3>
                                <p className="text-sm text-gray-500 mt-1">Select the insights you want to generate.</p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleGenerate}
                                    disabled={loadingGeneration || selectedIndices.size === 0 || tcdSuggestions.length === 0}
                                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-lg disabled:opacity-50 transition-colors shadow-sm"
                                >
                                    {loadingGeneration ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                                    Generate Selected
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSkip}
                                    className="flex items-center gap-2 bg-white hover:bg-gray-100 border border-gray-300 text-gray-700 font-semibold px-4 py-2 rounded-lg transition-colors shadow-sm"
                                >
                                    <SkipForward className="w-4 h-4" />
                                    Skip
                                </button>
                            </div>
                        </div>

                        {loadingSuggestions ? (
                            <div className="flex flex-col items-center justify-center py-16 space-y-4">
                                <div className="relative">
                                    <div className="w-16 h-16 rounded-full border-4 border-blue-100 animate-pulse"></div>
                                    <Loader2 className="w-16 h-16 text-blue-600 animate-spin absolute top-0 left-0" />
                                </div>
                                <p className="text-gray-500 font-medium">Analyzing data to suggest Pivot Tables...</p>
                            </div>
                        ) : generatedTcds.length > 0 ? (
                            <div className="mt-6 animation-fade-in">
                                <div className="flex items-center justify-between mb-4">
                                    <h3 className="text-lg font-bold text-gray-800">Generated Results</h3>
                                    <button
                                        onClick={() => setGeneratedTcds([])}
                                        className="text-sm text-blue-600 hover:text-blue-800 underline"
                                    >
                                        Back to Suggestions
                                    </button>
                                </div>
                                <div className="space-y-4">
                                    {generatedTcds.map((tcd, idx) => renderTable(tcd, idx))}
                                </div>
                            </div>
                        ) : tcdSuggestions.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
                                {tcdSuggestions.map((suggestion, idx) => {
                                    const isSelected = selectedIndices.has(idx);
                                    return (
                                        <div
                                            key={idx}
                                            onClick={() => toggleSelection(idx)}
                                            className={`cursor-pointer rounded-xl border p-4 transition-all duration-200 shadow-sm
                        ${isSelected ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/30'}`}
                                        >
                                            <div className="flex items-start gap-3">
                                                <div className={`mt-0.5 flex-shrink-0 ${isSelected ? 'text-blue-600' : 'text-gray-400'}`}>
                                                    {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                                                </div>
                                                <div className="flex-1">
                                                    <h4 className={`font-semibold text-md mb-1 ${isSelected ? 'text-blue-900' : 'text-gray-800'}`}>
                                                        {suggestion.name}
                                                    </h4>
                                                    <p className="text-xs text-gray-500 mb-3">{suggestion.description}</p>

                                                    <div className="text-[11px] bg-white rounded-md border border-gray-100 p-2 space-y-1">
                                                        {suggestion.rows && suggestion.rows.length > 0 && (
                                                            <div className="flex items-center gap-1.5 overflow-hidden">
                                                                <span className="font-medium text-gray-500 w-12 flex-shrink-0">Rows:</span>
                                                                <span className="text-gray-700 truncate bg-gray-100 px-1.5 py-0.5 rounded">{suggestion.rows.join(', ')}</span>
                                                            </div>
                                                        )}
                                                        {suggestion.columns && suggestion.columns.length > 0 && (
                                                            <div className="flex items-center gap-1.5 overflow-hidden">
                                                                <span className="font-medium text-gray-500 w-12 flex-shrink-0">Cols:</span>
                                                                <span className="text-gray-700 truncate bg-gray-100 px-1.5 py-0.5 rounded">{suggestion.columns.join(', ')}</span>
                                                            </div>
                                                        )}
                                                        <div className="flex items-center gap-1.5 overflow-hidden">
                                                            <span className="font-medium text-blue-500 w-12 flex-shrink-0">Values:</span>
                                                            <span className="text-blue-700 truncate bg-blue-100 px-1.5 py-0.5 rounded font-medium">
                                                                {suggestion.aggfunc?.toUpperCase()} ({suggestion.values?.join(', ')})
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="text-center py-12 text-gray-500">
                                <p>No suggestions found. You can try skipping this step.</p>
                            </div>
                        )}
                    </>
                )}
            </div>
        </Modal>
    );
};
