import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ChevronRight, ChevronLeft, Sparkles, Map } from 'lucide-react';

interface TourStep {
    target: string;
    title: string;
    content: string;
    position: 'bottom' | 'top' | 'left' | 'right';
}

const TOUR_STEPS: TourStep[] = [
    {
        target: '[data-tour="box-upload"]',
        title: 'Start Here: Data Upload',
        content: 'Click here to upload your dataset (CSV, Excel, JSON). Once uploaded, the AI immediately analyzes its structure and contents.',
        position: 'bottom'
    },
    {
        target: '[data-tour="box-modeling"]',
        title: 'AI Data Modeling',
        content: 'The Agent calculates the schema, inferring exact datatypes, discovering primary/foreign keys, and mapping relationships automatically.',
        position: 'bottom'
    },
    {
        target: '[data-tour="box-data_quality"]',
        title: 'Data Quality Assessment',
        content: 'Spot missing values, outliers, and inconsistencies instantly before they ruin your analysis.',
        position: 'bottom'
    },
    {
        target: '[data-tour="box-cleaning"]',
        title: 'Automated Cleaning',
        content: 'One-click fixes for messy data! The AI can interpolate missing rows, drop bad columns, and normalize formats for you.',
        position: 'bottom'
    },
    {
        target: '[data-tour="box-tcd"]',
        title: 'Smart Pivot Tables',
        content: 'Need quick analytical insights? The AI suggests and generates instant Pivot Tables based specifically on your datasets columns and goals!',
        position: 'bottom'
    },
    {
        target: '[data-tour="box-dashboard"]',
        title: 'Dynamic Dashboards',
        content: 'Generate beautiful, interactive React-Plotly charts. Edit layouts simply by dragging and dropping!',
        position: 'bottom'
    },
    {
        target: '[data-tour="box-report"]',
        title: 'Executive Reporting',
        content: 'Turn your pipeline computations and visualizations into a beautiful, exportable Executive Report summary.',
        position: 'bottom'
    },
    {
        target: '[data-tour="user-menu"]',
        title: 'Cloud Projects & Savings',
        content: 'Access your Gallery to smoothly load, save, or manage your Cloud Projects across multiple devices without losing an inch of progress.',
        position: 'left'
    }
];

export const GuidedTour: React.FC = () => {
    const [mounted, setMounted] = useState(false);
    const [status, setStatus] = useState<'prompt' | 'tour' | 'finished'>('prompt');
    const [currentStepIndex, setCurrentStepIndex] = useState(0);
    const [rect, setRect] = useState<DOMRect | null>(null);

    // Initial check to see if user has seen tour
    useEffect(() => {
        const hasSeenTour = localStorage.getItem('agentbi_tour_seen');
        if (!hasSeenTour) {
            // Slight delay before prompting, so main UI settles
            const timer = setTimeout(() => setMounted(true), 1500);
            return () => clearTimeout(timer);
        }
    }, []);

    const updateRect = () => {
        if (status !== 'tour') return;
        const step = TOUR_STEPS[currentStepIndex];
        const el = document.querySelector(step.target);
        if (el) {
            setRect(el.getBoundingClientRect());
        } else {
            // Target not found right now, maybe handle elegantly
            setRect(null);
        }
    };

    // Recalculate spotlight whenever step changes, or window scrolls/resizes
    useEffect(() => {
        updateRect();
        window.addEventListener('scroll', updateRect, true);
        window.addEventListener('resize', updateRect);

        // Polling fallback to catch lazy rendered elements
        const interval = setInterval(updateRect, 300);

        return () => {
            window.removeEventListener('scroll', updateRect, true);
            window.removeEventListener('resize', updateRect);
            clearInterval(interval);
        };
    }, [status, currentStepIndex]);

    const handleSkip = () => {
        localStorage.setItem('agentbi_tour_seen', 'true');
        setStatus('finished');
        setMounted(false);
    };

    const handleStart = () => {
        setStatus('tour');
    };

    const nextStep = () => {
        if (currentStepIndex < TOUR_STEPS.length - 1) {
            setCurrentStepIndex(i => i + 1);
        } else {
            handleSkip(); // Finish
        }
    };

    const prevStep = () => {
        if (currentStepIndex > 0) {
            setCurrentStepIndex(i => i - 1);
        }
    };

    if (!mounted) return null;

    return (
        <AnimatePresence>
            {/* The Welcome Prompt */}
            {status === 'prompt' && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-sm pointer-events-auto">
                    <motion.div
                        initial={{ opacity: 0, scale: 0.9, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.9, y: 20 }}
                        className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden relative"
                    >
                        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500 rounded-full blur-3xl opacity-10 -mr-20 -mt-20 pointer-events-none"></div>
                        <div className="absolute bottom-0 left-0 w-64 h-64 bg-purple-500 rounded-full blur-3xl opacity-10 -ml-20 -mb-20 pointer-events-none"></div>

                        <div className="px-6 py-5 border-b border-gray-100 flex justify-between items-center relative z-10 bg-white/50">
                            <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                                <Sparkles className="w-5 h-5 text-indigo-500" />
                                Welcome to Agent BI!
                            </h2>
                            <button onClick={handleSkip} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors">
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-8 relative z-10 text-center">
                            <div className="mx-auto w-16 h-16 bg-gradient-to-br from-indigo-100 to-purple-100 rounded-full flex items-center justify-center mb-6 shadow-inner text-indigo-600">
                                <Map className="w-8 h-8" />
                            </div>
                            <h3 className="text-2xl font-bold text-gray-900 mb-2">New Here?</h3>
                            <p className="text-gray-600 mb-8 leading-relaxed">
                                We notice this is your first time. Would you like a quick 8-step guided tour of the pipeline UI to help you get started?
                            </p>

                            <div className="flex gap-3">
                                <button
                                    onClick={handleSkip}
                                    className="flex-1 px-5 py-3 text-sm font-semibold text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors focus:ring-2 focus:ring-gray-300"
                                >
                                    Skip Tour
                                </button>
                                <button
                                    onClick={handleStart}
                                    className="flex-1 flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 rounded-xl shadow-lg transition-transform hover:-translate-y-0.5 focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
                                >
                                    Start Guided Tour
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </div>
            )}

            {/* The Actual Guided Tour Overlay */}
            {status === 'tour' && (
                <div className="fixed inset-0 z-[200] pointer-events-auto">
                    {/* SVG Mask for Spotlight rendering */}
                    <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" className="absolute inset-0 pointer-events-none">
                        <defs>
                            <mask id="tour-spotlight">
                                <rect width="100%" height="100%" fill="white" />
                                {rect && (
                                    <motion.rect
                                        initial={false}
                                        animate={{
                                            x: rect.left - 12,
                                            y: rect.top - 12,
                                            width: rect.width + 24,
                                            height: rect.height + 24,
                                        }}
                                        transition={{ type: "spring", stiffness: 300, damping: 30 }}
                                        rx="16"
                                        fill="black"
                                    />
                                )}
                            </mask>
                        </defs>
                        <rect width="100%" height="100%" fill="rgba(0,0,0,0.6)" mask="url(#tour-spotlight)" />
                    </svg>

                    {/* Floating Info Card */}
                    {rect && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.9 }}
                            transition={{ delay: 0.1 }}
                            className="absolute bg-white rounded-2xl shadow-2xl w-80 overflow-hidden pointer-events-auto border border-indigo-100"
                            style={{
                                top: calculateTooltipPosition(rect, TOUR_STEPS[currentStepIndex].position).top,
                                left: calculateTooltipPosition(rect, TOUR_STEPS[currentStepIndex].position).left
                            }}
                        >
                            <div className="p-5">
                                <div className="flex justify-between items-start mb-3">
                                    <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">
                                        Step {currentStepIndex + 1} of {TOUR_STEPS.length}
                                    </span>
                                    <button onClick={handleSkip} className="text-gray-400 hover:text-gray-600 transition-colors">
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                                <h3 className="text-lg font-bold text-gray-900 mb-2">{TOUR_STEPS[currentStepIndex].title}</h3>
                                <p className="text-sm text-gray-600 leading-relaxed mb-6">
                                    {TOUR_STEPS[currentStepIndex].content}
                                </p>

                                <div className="flex items-center justify-between mt-2 pt-4 border-t border-gray-100">
                                    <button
                                        onClick={prevStep}
                                        disabled={currentStepIndex === 0}
                                        className="p-1.5 text-gray-500 hover:text-gray-800 disabled:opacity-30 disabled:hover:text-gray-500 rounded-md hover:bg-gray-100 transition-colors"
                                    >
                                        <ChevronLeft className="w-5 h-5" />
                                    </button>

                                    <div className="flex gap-1.5 mx-2">
                                        {TOUR_STEPS.map((_, i) => (
                                            <div
                                                key={i}
                                                className={`w-1.5 h-1.5 rounded-full transition-colors ${i === currentStepIndex ? 'bg-indigo-600' : 'bg-gray-200'}`}
                                            />
                                        ))}
                                    </div>

                                    <button
                                        onClick={nextStep}
                                        className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg shadow-sm transition-colors"
                                    >
                                        {currentStepIndex === TOUR_STEPS.length - 1 ? 'Finish' : 'Next'}
                                        {currentStepIndex !== TOUR_STEPS.length - 1 && <ChevronRight className="w-4 h-4" />}
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    )}
                </div>
            )}
        </AnimatePresence>
    );
};

// Helper to determine where to place the tooltip next to the spotlight hole
function calculateTooltipPosition(rect: DOMRect, position: TourStep['position']) {
    const PADDING = 24; // Space between target and tooltip
    const TOOLTIP_WIDTH = 320;
    const TOOLTIP_HEIGHT = 220; // Approx height

    let top = 0;
    let left = 0;

    switch (position) {
        case 'bottom':
            top = rect.bottom + PADDING;
            left = rect.left + (rect.width / 2) - (TOOLTIP_WIDTH / 2);
            break;
        case 'top':
            top = rect.top - TOOLTIP_HEIGHT - PADDING;
            left = rect.left + (rect.width / 2) - (TOOLTIP_WIDTH / 2);
            break;
        case 'left':
            top = rect.top + (rect.height / 2) - (TOOLTIP_HEIGHT / 2);
            left = rect.left - TOOLTIP_WIDTH - PADDING;
            break;
        case 'right':
            top = rect.top + (rect.height / 2) - (TOOLTIP_HEIGHT / 2);
            left = rect.right + PADDING;
            break;
    }

    // Rough boundary checks to keep tooltip on screen
    if (left < 16) left = 16;
    if (left + TOOLTIP_WIDTH > window.innerWidth - 16) left = window.innerWidth - TOOLTIP_WIDTH - 16;
    if (top < 16) top = 16;
    if (top + TOOLTIP_HEIGHT > window.innerHeight - 16) top = window.innerHeight - TOOLTIP_HEIGHT - 16;

    return { top, left };
}
