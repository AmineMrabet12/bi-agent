import React, { useState, useRef, useEffect } from 'react';
import { LogOut, User as UserIcon, AlertTriangle, X, Save, FolderGit2 } from 'lucide-react';
import { useStore } from '../store/useStore';
import { supabase } from '../lib/supabase';
import { SaveProjectModal } from './SaveProjectModal';
import { AuthModal } from './AuthModal';
import toast from 'react-hot-toast';

export const UserMenu: React.FC = () => {
    const { user, reset, currentView, setCurrentView, currentStep } = useStore();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
    const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
    const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);

    // Get initials from email or metadata
    const getInitials = () => {
        if (!user) return '?';
        const email = user.email || '';
        return email.substring(0, 2).toUpperCase();
    };

    // Outside click to close menu
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                setIsMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleSignOutClick = () => {
        setIsMenuOpen(false);
        setShowLogoutConfirm(true);
    };

    const confirmSignOut = async () => {
        setShowLogoutConfirm(false);
        const { error } = await supabase.auth.signOut();
        if (error) {
            toast.error(error.message);
        } else {
            toast.success('Signed out successfully');
            reset(); // Clear the entire Zustand pipeline state
        }
    };

    if (!user) {
        return (
            <>
                <button
                    onClick={() => setIsAuthModalOpen(true)}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors"
                >
                    <UserIcon className="w-4 h-4" />
                    Sign In
                </button>
                <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
            </>
        );
    }

    return (
        <div className="flex items-center gap-3 relative" ref={menuRef}>
            {user && (
                <>
                    {currentView === 'gallery' ? (
                        <button
                            onClick={() => setCurrentView('workflow')}
                            className="bg-white hover:bg-gray-50 text-gray-700 px-4 py-2 rounded-full font-medium shadow-sm border border-gray-200 transition-all flex items-center gap-2"
                        >
                            Back to Workspace
                        </button>
                    ) : currentStep === -1 ? (
                        <>
                            <button
                                onClick={() => setIsSaveModalOpen(true)}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-full font-medium shadow-sm transition-all flex items-center gap-2"
                            >
                                <Save className="w-4 h-4" />
                                Save Project
                            </button>
                            <button
                                onClick={() => setCurrentView('gallery')}
                                className="bg-white hover:bg-gray-50 text-gray-700 px-4 py-2 rounded-full font-medium shadow-sm border border-gray-200 transition-all flex items-center gap-2"
                            >
                                <FolderGit2 className="w-4 h-4 text-indigo-500" />
                                Gallery
                            </button>
                        </>
                    ) : null}
                </>
            )}

            <button
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className="flex items-center justify-center w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 text-white font-semibold hover:from-purple-600 hover:to-indigo-700 shadow-md hover:shadow-lg transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-purple-500"
            >
                {getInitials()}
            </button>

            {isMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-white rounded-lg shadow-lg py-1 z-50 border border-gray-100 animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <p className="text-sm font-medium text-gray-900 truncate">
                            {user.email}
                        </p>
                    </div>
                    <button
                        onClick={handleSignOutClick}
                        className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-red-50 hover:text-red-700 transition-colors flex items-center gap-2"
                    >
                        <LogOut className="w-4 h-4" />
                        Sign Out
                    </button>
                </div>
            )}

            {/* Logout Confirmation Modal */}
            {showLogoutConfirm && (
                <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="p-6">
                            <div className="flex items-start justify-between mb-4">
                                <div className="bg-red-100 rounded-full p-3 flex items-center justify-center">
                                    <AlertTriangle className="w-6 h-6 text-red-600" />
                                </div>
                                <button
                                    onClick={() => setShowLogoutConfirm(false)}
                                    className="text-gray-400 hover:text-gray-600 transition-colors p-1"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>

                            <h3 className="text-xl font-bold text-gray-900 mb-2">Sign Out?</h3>
                            <p className="text-sm text-gray-600 mb-6 leading-relaxed">
                                Are you sure you want to sign out? Any unsaved pipeline progress or generated dashboards will be lost.
                            </p>

                            <div className="flex gap-3 w-full">
                                <button
                                    onClick={() => setShowLogoutConfirm(false)}
                                    className="flex-1 px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium text-sm rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-gray-300"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={confirmSignOut}
                                    className="flex-1 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-medium text-sm rounded-xl transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1"
                                >
                                    Yes, Sign Out
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <SaveProjectModal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} />
        </div>
    );
};
