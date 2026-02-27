import React from 'react';
import { X, Check, Star, Zap, Crown } from 'lucide-react';

interface Props {
    isOpen: boolean;
    onClose: () => void;
}

export const PlansModal: React.FC<Props> = ({ isOpen, onClose }) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-8">

                {/* Header */}
                <div className="relative bg-gradient-to-r from-indigo-900 via-purple-900 to-indigo-900 px-8 py-12 text-center overflow-hidden">
                    <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
                    <button
                        onClick={onClose}
                        className="absolute right-4 top-4 p-2 text-white/70 hover:text-white rounded-full hover:bg-white/10 transition-colors z-10"
                    >
                        <X className="w-6 h-6" />
                    </button>

                    <h2 className="text-3xl md:text-4xl font-extrabold text-white mb-4 relative z-10 drop-shadow-md">
                        Upgrade Your Intelligence
                    </h2>
                    <p className="text-indigo-100 text-lg max-w-2xl mx-auto relative z-10">
                        Choose the perfect plan to scale your AI-powered data analytics. From individual explorers to enterprise teams.
                    </p>
                </div>

                {/* Pricing Cards */}
                <div className="px-8 py-10 bg-gray-50">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">

                        {/* Freemium */}
                        <div className="bg-white rounded-2xl p-8 border border-gray-100 shadow-sm hover:shadow-xl transition-all flex flex-col relative group">
                            <div className="mb-6">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-sm font-semibold text-gray-600 bg-gray-100 rounded-full mb-4">
                                    <Star className="w-4 h-4" /> Freemium
                                </span>
                                <h3 className="text-4xl font-bold text-gray-900 mb-2">$0</h3>
                                <p className="text-gray-500 text-sm">Forever free, perfect for getting started.</p>
                            </div>

                            <ul className="space-y-4 mb-8 flex-1">
                                {[
                                    'Up to 10MB file uploads',
                                    'Basic AI Modeling',
                                    '3 Cloud Projects',
                                    'Community Support'
                                ].map((feature, i) => (
                                    <li key={i} className="flex items-start gap-3 text-gray-600">
                                        <Check className="w-5 h-5 text-green-500 shrink-0" />
                                        <span className="text-sm">{feature}</span>
                                    </li>
                                ))}
                            </ul>

                            <button className="w-full py-3 px-4 rounded-xl font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 transition-colors">
                                Current Plan
                            </button>
                        </div>

                        {/* Premium */}
                        <div className="bg-white rounded-2xl p-8 border-2 border-indigo-500 shadow-xl transform md:-translate-y-4 flex flex-col relative">
                            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-gradient-to-r from-indigo-500 to-purple-500 text-white px-4 py-1 rounded-full text-xs font-bold tracking-wider uppercase shadow-md">
                                Most Popular
                            </div>

                            <div className="mb-6">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-full mb-4">
                                    <Zap className="w-4 h-4" /> Premium
                                </span>
                                <div className="flex items-baseline gap-1 mb-2">
                                    <h3 className="text-4xl font-bold text-gray-900">$29</h3>
                                    <span className="text-gray-500 font-medium">/mo</span>
                                </div>
                                <p className="text-gray-500 text-sm">Unlock advanced capabilities for power users.</p>
                            </div>

                            <ul className="space-y-4 mb-8 flex-1">
                                {[
                                    'Up to 100MB file uploads',
                                    'Advanced Deep Learning Models',
                                    'Unlimited Cloud Projects',
                                    'Automated Data Cleaning',
                                    'Priority Support'
                                ].map((feature, i) => (
                                    <li key={i} className="flex items-start gap-3 text-gray-800 font-medium">
                                        <Check className="w-5 h-5 text-indigo-500 shrink-0" />
                                        <span className="text-sm">{feature}</span>
                                    </li>
                                ))}
                            </ul>

                            <button className="w-full py-3 px-4 rounded-xl font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md hover:shadow-lg transition-all focus:ring-4 focus:ring-indigo-100">
                                Upgrade to Premium
                            </button>
                        </div>

                        {/* Premium Pro Max */}
                        <div className="bg-gradient-to-b from-gray-900 to-gray-800 rounded-2xl p-8 border border-gray-700 shadow-lg hover:shadow-2xl transition-all flex flex-col relative">
                            <div className="mb-6">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-sm font-semibold text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-full mb-4">
                                    <Crown className="w-4 h-4" /> Premium Pro Max
                                </span>
                                <div className="flex items-baseline gap-1 mb-2">
                                    <h3 className="text-4xl font-bold text-white">$99</h3>
                                    <span className="text-gray-400 font-medium">/mo</span>
                                </div>
                                <p className="text-gray-400 text-sm">The ultimate enterprise analytics suite.</p>
                            </div>

                            <ul className="space-y-4 mb-8 flex-1">
                                {[
                                    'Unlimited file uploads',
                                    'Custom Fine-Tuned LLMs',
                                    'API Access & Webhooks',
                                    'White-label Dashboards',
                                    '24/7 Dedicated Account Manager'
                                ].map((feature, i) => (
                                    <li key={i} className="flex items-start gap-3 text-gray-300">
                                        <Check className="w-5 h-5 text-yellow-500 shrink-0" />
                                        <span className="text-sm">{feature}</span>
                                    </li>
                                ))}
                            </ul>

                            <button className="w-full py-3 px-4 rounded-xl font-bold text-gray-900 bg-gradient-to-r from-yellow-400 to-yellow-500 hover:from-yellow-300 hover:to-yellow-400 shadow-lg hover:shadow-xl transition-all">
                                Go Pro Max
                            </button>
                        </div>

                    </div>
                </div>

            </div>
        </div>
    );
};
