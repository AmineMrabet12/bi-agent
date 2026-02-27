import React from 'react';
import { User as UserIcon, X, Shield, ArrowRight } from 'lucide-react';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onContinueToAuth: () => void;
}

export const AuthPromptModal: React.FC<Props> = ({ isOpen, onClose, onContinueToAuth }) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                    <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                        <Shield className="w-5 h-5 text-indigo-600" />
                        Authentication Required
                    </h2>
                    <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-6">
                    <div className="bg-indigo-50 text-indigo-800 p-4 rounded-xl mb-6 flex gap-3 text-sm border border-indigo-100">
                        <UserIcon className="w-5 h-5 flex-shrink-0 text-indigo-600" />
                        <p>
                            You must be signed in to access the cloud Gallery and securely save your project work.
                        </p>
                    </div>

                    <p className="text-gray-600 text-sm mb-8 leading-relaxed">
                        Creating an account is completely free and allows you to seamlessly save, load, and manage your data pipelines across different devices without losing any progress.
                    </p>

                    <div className="flex justify-end gap-3 mt-4">
                        <button
                            onClick={onClose}
                            className="px-5 py-2.5 text-sm font-medium text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={onContinueToAuth}
                            className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md hover:shadow-lg transition-all"
                        >
                            Continue to Sign In
                            <ArrowRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
