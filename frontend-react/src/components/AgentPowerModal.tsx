import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, Sparkles, CheckCircle2, ChevronRight, X } from 'lucide-react';

interface AgentPowerModalProps {
    isOpen: boolean;
    onClose: () => void;
    logs: string[];
    isComplete: boolean;
    currentAction?: string;
}

export const AgentPowerModal: React.FC<AgentPowerModalProps> = ({
    isOpen,
    onClose,
    logs,
    isComplete,
    currentAction
}) => {
    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0, backdropFilter: 'blur(0px)' }}
                animate={{ opacity: 1, backdropFilter: 'blur(24px)' }}
                exit={{ opacity: 0, backdropFilter: 'blur(0px)' }}
                transition={{ duration: 0.5 }}
                className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/40"
            >
                <motion.div
                    initial={{ scale: 0.9, opacity: 0, y: 20 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.9, opacity: 0, y: 20 }}
                    className="relative w-full max-w-2xl bg-white/10 border border-white/20 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-3xl p-8"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between mb-8">
                        <div className="flex items-center gap-4">
                            <div className="relative">
                                <div className="absolute inset-0 bg-blue-500 rounded-full blur-xl opacity-50 animate-pulse" />
                                <div className="relative bg-gradient-to-br from-indigo-500 to-purple-600 p-3 rounded-2xl shadow-lg ring-1 ring-white/20">
                                    <Bot className="w-8 h-8 text-white" />
                                </div>
                            </div>
                            <div>
                                <h2 className="text-3xl font-bold text-white tracking-tight flex items-center gap-2">
                                    Agent Power
                                    {isComplete && <Sparkles className="w-6 h-6 text-yellow-400 animate-pulse" />}
                                </h2>
                                <p className="text-blue-200 mt-1">
                                    {isComplete ? "Your pipeline is fully generated!" : "Automating your entire data pipeline"}
                                </p>
                            </div>
                        </div>

                        {isComplete && (
                            <button
                                onClick={onClose}
                                className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors group"
                                title="Close"
                            >
                                <X className="w-6 h-6 text-white group-hover:scale-110 transition-transform" />
                            </button>
                        )}
                    </div>

                    {/* Current Action / Progress Spinner */}
                    {!isComplete && currentAction && (
                        <div className="mb-8 flex flex-col items-center justify-center py-6 bg-black/20 rounded-2xl border border-white/10">
                            <div className="relative w-16 h-16 mb-4">
                                <svg className="animate-spin text-blue-500 w-full h-full" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                </svg>
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <Sparkles className="w-6 h-6 text-yellow-300 animate-pulse" />
                                </div>
                            </div>
                            <h3 className="text-xl font-semibold text-white text-center px-4 animate-pulse">
                                {currentAction}
                            </h3>
                        </div>
                    )}

                    {/* Logs Container */}
                    <div className="space-y-3 max-h-64 overflow-y-auto pr-2 custom-scrollbar">
                        <AnimatePresence>
                            {logs.map((log, index) => (
                                <motion.div
                                    key={index}
                                    initial={{ opacity: 0, x: -20, height: 0 }}
                                    animate={{ opacity: 1, x: 0, height: 'auto' }}
                                    transition={{ type: 'spring', bounce: 0.4 }}
                                    className="flex items-start gap-3 bg-white/5 rounded-xl p-4 border border-white/10 shadow-sm"
                                >
                                    <CheckCircle2 className="w-5 h-5 text-emerald-400 mt-0.5 flex-shrink-0" />
                                    <p className="text-blue-50 text-base">{log}</p>
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </div>

                    {/* Full Completion Button */}
                    {isComplete && (
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.3 }}
                            className="mt-8 pt-6 border-t border-white/20 flex justify-end"
                        >
                            <button
                                onClick={onClose}
                                className="flex items-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white px-8 py-3 rounded-xl font-bold text-lg shadow-lg hover:shadow-xl transition-all transform hover:-translate-y-1"
                            >
                                View Results
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        </motion.div>
                    )}
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
};
