import React, { useState, useRef, useEffect } from 'react';
import { LogOut, User as UserIcon, AlertTriangle, X, Save, FolderGit2, Crown, Trash2, Map, Globe } from 'lucide-react';
import { useStore } from '../store/useStore';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { SaveProjectModal } from './SaveProjectModal';
import { AuthModal } from './AuthModal';
import { AuthPromptModal } from './AuthPromptModal';
import { PlansModal } from './PlansModal';
import toast from 'react-hot-toast';

export const UserMenu: React.FC = () => {
    const { user, reset, currentView, setCurrentView, currentStep, isSaveModalOpen, setIsSaveModalOpen, isAuthModalOpen, setIsAuthModalOpen, language, setLanguage } = useStore();
    const { t } = useTranslation();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isAuthPromptModalOpen, setIsAuthPromptModalOpen] = useState(false);
    const [isPlansModalOpen, setIsPlansModalOpen] = useState(false);
    const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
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

    const handleResetClick = () => {
        setIsMenuOpen(false);
        setShowResetConfirm(true);
    };

    const confirmReset = () => {
        setShowResetConfirm(false);
        reset(); // Clear the entire Zustand pipeline state deeply out of IndexedDB
        toast.success('Workspace eroded successfully. Ready to start fresh!');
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

    const handleAuthGatedAction = (action: () => void) => {
        if (!user) {
            setIsAuthPromptModalOpen(true);
        } else {
            action();
        }
    };
    return (
        <div data-tour="user-menu" className="flex items-center gap-2 sm:gap-3 relative" ref={menuRef}>
            {currentView === 'gallery' ? (
                <button
                    onClick={() => handleAuthGatedAction(() => setCurrentView('workflow'))}
                    className="bg-white hover:bg-gray-50 text-gray-700 p-2 md:px-4 md:py-2 rounded-full font-medium shadow-sm border border-gray-200 transition-all flex items-center justify-center gap-2"
                    title={t("backToWorkspace")}
                >
                    <FolderGit2 className="w-5 h-5 md:hidden text-indigo-500" />
                    <span className="hidden md:inline">{t("backToWorkspace")}</span>
                </button>
            ) : currentStep === -1 ? (
                <>
                    <button
                        onClick={() => handleAuthGatedAction(() => setIsSaveModalOpen(true))}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white p-2.5 md:px-4 md:py-2 rounded-full font-medium shadow-sm transition-all flex items-center justify-center gap-2"
                        title={t("saveProject")}
                    >
                        <Save className="w-4 h-4" />
                        <span className="hidden md:inline">{t("saveProject")}</span>
                    </button>
                    <button
                        onClick={() => handleAuthGatedAction(() => setCurrentView('gallery'))}
                        className="bg-white hover:bg-gray-50 text-gray-700 p-2.5 md:px-4 md:py-2 rounded-full font-medium shadow-sm border border-gray-200 transition-all flex items-center justify-center gap-2"
                        title={t("gallery")}
                    >
                        <FolderGit2 className="w-4 h-4 text-indigo-500" />
                        <span className="hidden md:inline">{t("gallery")}</span>
                    </button>
                </>
            ) : null}

            {user ? (
                <button
                    onClick={() => setIsMenuOpen(!isMenuOpen)}
                    className="flex items-center justify-center w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 text-white font-semibold hover:from-purple-600 hover:to-indigo-700 shadow-md hover:shadow-lg transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-purple-500"
                >
                    {getInitials()}
                </button>
            ) : (
                <button
                    onClick={() => setIsAuthModalOpen(true)}
                    className="flex items-center justify-center w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 font-semibold hover:bg-indigo-100 transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                >
                    <UserIcon className="w-5 h-5" />
                </button>
            )}

            {isMenuOpen && user && (
                <div className="absolute top-full right-0 mt-2 w-48 bg-white rounded-lg shadow-lg py-1 z-50 border border-gray-100 animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-4 py-3 border-b border-gray-100">
                        <p className="text-sm font-medium text-gray-900 truncate">
                            {user.email}
                        </p>
                    </div>
                    <button
                        onClick={() => {
                            setLanguage(language === 'en' ? 'fr' : 'en');
                        }}
                        className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 hover:text-indigo-600 transition-colors flex items-center gap-2"
                    >
                        <Globe className="w-4 h-4 text-indigo-500" />
                        {t('language')}: {language === 'en' ? 'English' : 'Français'}
                    </button>
                    <div className="border-t border-gray-100 my-1"></div>
                    <button
                        onClick={() => {
                            setIsMenuOpen(false);
                            setIsPlansModalOpen(true);
                        }}
                        className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 hover:text-indigo-600 transition-colors flex items-center gap-2"
                    >
                        <Crown className="w-4 h-4 text-indigo-500" />
                        {t('upgradePlan')}
                    </button>
                    <div className="border-t border-gray-100 my-1"></div>
                    <button
                        onClick={() => {
                            localStorage.removeItem('agentbi_tour_seen');
                            window.location.reload();
                        }}
                        className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 hover:text-indigo-600 transition-colors flex items-center gap-2"
                    >
                        <Map className="w-4 h-4 text-indigo-500" />
                        {t('restartGuidedTour')}
                    </button>
                    <div className="border-t border-gray-100 my-1"></div>
                    <button
                        onClick={handleResetClick}
                        className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 hover:text-orange-600 transition-colors flex items-center gap-2"
                    >
                        <Trash2 className="w-4 h-4" />
                        {t('eraseWorkspace')}
                    </button>
                    <div className="border-t border-gray-100 my-1"></div>
                    <button
                        onClick={handleSignOutClick}
                        className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-red-50 hover:text-red-700 transition-colors flex items-center gap-2"
                    >
                        <LogOut className="w-4 h-4" />
                        {t('signOut')}
                    </button>
                </div>
            )}

            {/* Reset Workspace Confirmation Modal */}
            {showResetConfirm && (
                <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="p-6">
                            <div className="flex items-start justify-between mb-4">
                                <div className="bg-orange-100 rounded-full p-3 flex items-center justify-center">
                                    <Trash2 className="w-6 h-6 text-orange-600" />
                                </div>
                                <button
                                    onClick={() => setShowResetConfirm(false)}
                                    className="text-gray-400 hover:text-gray-600 transition-colors p-1"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>

                            <h3 className="text-xl font-bold text-gray-900 mb-2">Erase Workspace?</h3>
                            <p className="text-sm text-gray-600 mb-6 leading-relaxed">
                                Are you sure you want to irrevocably erase your current workspace? This will clear all uploaded data, models, and pivot tables.
                            </p>

                            <div className="flex gap-3 w-full">
                                <button
                                    onClick={() => setShowResetConfirm(false)}
                                    className="flex-1 px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium text-sm rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-gray-300"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={confirmReset}
                                    className="flex-1 px-4 py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-medium text-sm rounded-xl transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-1"
                                >
                                    Erase Everything
                                </button>
                            </div>
                        </div>
                    </div>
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
            <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
            <PlansModal isOpen={isPlansModalOpen} onClose={() => setIsPlansModalOpen(false)} />
            <AuthPromptModal
                isOpen={isAuthPromptModalOpen}
                onClose={() => setIsAuthPromptModalOpen(false)}
                onContinueToAuth={() => {
                    setIsAuthPromptModalOpen(false);
                    setIsAuthModalOpen(true);
                }}
            />
        </div>
    );
};
