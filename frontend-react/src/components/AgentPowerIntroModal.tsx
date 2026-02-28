import React from 'react';
import { Sparkles, Zap, BrainCircuit, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useStore } from '../store/useStore';

export const AgentPowerIntroModal: React.FC = () => {
    const { hasSeenAgentPowerIntro, setHasSeenAgentPowerIntro, steps } = useStore();

    // The modal should only show up after data is successfully loaded (step 0 complete) and they haven't seen it yet.
    const isOpen = steps[0].status === 'completed' && !hasSeenAgentPowerIntro;

    const onClose = () => {
        setHasSeenAgentPowerIntro(true);
    };

    if (!isOpen) return null;

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-gray-900/70 backdrop-blur-sm z-[200] flex items-center justify-center p-4 sm:p-6"
                onClick={onClose}
            >
                <motion.div
                    initial={{ scale: 0.9, opacity: 0, y: 20 }}
                    animate={{ scale: 1, opacity: 1, y: 0 }}
                    exit={{ scale: 0.9, opacity: 0, y: 20 }}
                    transition={{ type: "spring", damping: 25, stiffness: 300 }}
                    className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden relative"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Decorative Background */}
                    <div className="absolute top-0 left-0 right-0 h-40 bg-gradient-to-br from-teal-400 via-emerald-500 to-teal-600 opacity-10"></div>

                    {/* Close Button */}
                    <button
                        onClick={onClose}
                        className="absolute top-4 right-4 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors z-10"
                    >
                        <X className="w-5 h-5" />
                    </button>

                    <div className="px-8 pt-10 pb-8 text-center relative z-10">
                        {/* Icon Container */}
                        <div className="mx-auto w-20 h-20 bg-gradient-to-br from-teal-400 to-emerald-500 rounded-2xl flex items-center justify-center mb-6 shadow-lg shadow-emerald-500/30 rotate-3 transform hover:rotate-6 transition-transform">
                            <Zap className="w-10 h-10 text-white" />
                        </div>

                        <h2 className="text-3xl font-bold text-gray-900 mb-4 tracking-tight">
                            Meet <span className="text-transparent bg-clip-text bg-gradient-to-r from-teal-500 to-emerald-600">Agent Power</span>
                        </h2>

                        <p className="text-gray-600 mb-8 leading-relaxed text-lg">
                            An automated AI pipeline that <strong>cleanses</strong> your data, designs <strong>Pivot Tables</strong>, and generates an <strong>Executive Dashboard</strong> entirely on its own with just one click.
                        </p>

                        <div className="grid grid-cols-2 gap-4 mb-8 text-left">
                            <div className="bg-teal-50 rounded-xl p-4 border border-teal-100/50">
                                <Sparkles className="w-6 h-6 text-teal-600 mb-2" />
                                <h4 className="font-semibold text-gray-900 mb-1">Auto-Clean</h4>
                                <p className="text-sm text-gray-600">Handles nulls and anomalies instantly.</p>
                            </div>
                            <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-100/50">
                                <BrainCircuit className="w-6 h-6 text-emerald-600 mb-2" />
                                <h4 className="font-semibold text-gray-900 mb-1">Smart Charts</h4>
                                <p className="text-sm text-gray-600">Constructs relevant visuals automatically.</p>
                            </div>
                        </div>

                        <button
                            onClick={onClose}
                            className="w-full bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-600 hover:to-emerald-700 text-white font-bold py-4 px-8 rounded-xl shadow-lg shadow-emerald-500/25 transition-all transform hover:-translate-y-0.5"
                        >
                            Got it, let's go!
                        </button>
                    </div>
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
};
