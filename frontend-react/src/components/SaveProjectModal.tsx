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
    const { user, serializeState, currentProjectId, setCurrentProjectId, setCurrentProjectName, bumpProjects, reset, resumeUploadCallback, setResumeUploadCallback, setCurrentStep } = useStore();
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
                setCurrentProjectName(projectName.trim());
                bumpProjects();
                toast.success('Project updated');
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
                setCurrentProjectName(projectName.trim());
                bumpProjects();
                toast.success('Project saved');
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[2px]" onClick={onClose} />
            <div role="dialog" aria-modal="true" aria-label="Save project" className="relative w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl animate-rise-in">
                <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
                    <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
                        <Save className="h-4 w-4 text-accent-600" />
                        {currentProjectId ? 'Update project' : 'Save project'}
                    </h2>
                    <button onClick={onClose} className="btn-icon -mr-2" aria-label="Close">
                        <X className="h-4 w-4" />
                    </button>
                </div>
                <form onSubmit={handleSave} className="p-6">
                    <p className="mb-5 text-sm leading-relaxed text-ink-muted">
                        {currentProjectId
                            ? 'This overwrites the saved version of this project with your current work.'
                            : 'Saved projects appear in the sidebar so you can reopen them later. Your raw data file is not stored.'}
                    </p>
                    <label className="label" htmlFor="project-name">Project name</label>
                    <div className="relative">
                        <input
                            id="project-name"
                            type="text"
                            value={projectName}
                            onChange={(e) => setProjectName(e.target.value)}
                            placeholder="e.g. Sales Q3 2024"
                            disabled={fetchingName}
                            className="input"
                            autoFocus
                        />
                        {fetchingName && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-ink-faint" />}
                    </div>
                    <div className="mt-6 flex justify-end gap-2">
                        <button type="button" onClick={onClose} disabled={saving} className="btn btn-secondary">Cancel</button>
                        <button type="submit" disabled={saving || !projectName.trim()} className="btn btn-accent">
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            {currentProjectId ? 'Update' : 'Save'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
