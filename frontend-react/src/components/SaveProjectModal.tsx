import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../store/useStore';
import { Save, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';

interface Props {
    isOpen: boolean;
    onClose: () => void;
}

export const SaveProjectModal: React.FC<Props> = ({ isOpen, onClose }) => {
    const { user, serializeState, currentProjectId, setCurrentProjectId, reset, resumeUploadCallback, setResumeUploadCallback, setCurrentStep } = useStore();
    const [projectName, setProjectName] = useState('');
    const [saving, setSaving] = useState(false);
    const [fetchingName, setFetchingName] = useState(false);

    React.useEffect(() => {
        if (isOpen && currentProjectId) {
            const fetchName = async () => {
                setFetchingName(true);
                try {
                    const { data, error } = await supabase
                        .from('projects')
                        .select('name')
                        .eq('id', currentProjectId)
                        .single();
                    if (!error && data) {
                        setProjectName(data.name);
                    }
                } catch (e) {
                    console.error("Failed to fetch project name", e);
                } finally {
                    setFetchingName(false);
                }
            };
            fetchName();
        } else if (!isOpen) {
            setProjectName(''); // Reset when closed
        }
    }, [isOpen, currentProjectId]);

    if (!isOpen || !user) return null;

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!projectName.trim()) return;

        setSaving(true);
        try {
            const stateSnapshot = serializeState();

            if (currentProjectId) {
                // Update existing project
                const { error } = await supabase.from('projects')
                    .update({
                        name: projectName,
                        state: stateSnapshot,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', currentProjectId);

                if (error) throw error;
                toast.success('Project updated successfully');
            } else {
                // Insert new project
                const { data, error } = await supabase.from('projects')
                    .insert({
                        user_id: user.id,
                        name: projectName,
                        state: stateSnapshot
                    })
                    .select('id')
                    .single();

                if (error) throw error;
                if (data) setCurrentProjectId(data.id);
                toast.success('Workspace securely saved to Cloud');
            }

            setProjectName('');
            onClose();

            // Intercept auto-resume workflow if triggered from Upload overwrite warning
            if (resumeUploadCallback) {
                const triggerPendingUpload = resumeUploadCallback;
                setResumeUploadCallback(null);

                // Clear the pipeline first to ensure nothing blocks the incoming upload
                reset();

                // As reset zeroes out Modals, forcibly reopen the upload Modal just to be safe
                setCurrentStep(0);

                setTimeout(() => {
                    triggerPendingUpload();
                }, 100);
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to save Project');
            console.error(error);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                    <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                        <Save className="w-5 h-5 text-indigo-600" />
                        {currentProjectId ? "Update Project" : "Save Project"}
                    </h2>
                    <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleSave} className="p-6">
                    <p className="text-sm text-gray-500 mb-6">
                        {currentProjectId
                            ? "You are updating an existing project. This will overwrite the previous cloud save with your current layout."
                            : "Securely save your entire pipeline configuration to the cloud. You can restore it later from your Gallery."}
                    </p>

                    <div className="mb-6">
                        <label className="block text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide">
                            Project Name
                        </label>
                        <div className="relative">
                            <input
                                type="text"
                                value={projectName}
                                onChange={(e) => setProjectName(e.target.value)}
                                placeholder="e.g. Sales Q3 Setup"
                                disabled={fetchingName}
                                className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all font-medium text-gray-800 disabled:opacity-50 disabled:bg-gray-50"
                                autoFocus
                            />
                            {fetchingName && (
                                <div className="absolute right-3 top-1/2 -translate-y-1/2">
                                    <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="flex justify-end gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="px-5 py-2.5 text-sm font-medium text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-xl transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving || !projectName.trim()}
                            className="px-5 py-2.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-2"
                        >
                            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                            {saving
                                ? (currentProjectId ? 'Updating...' : 'Saving...')
                                : (currentProjectId ? 'Update Cloud Save' : 'Save to Cloud')}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
