import React, { useState } from 'react';
import { createProject, errorMessage, updateProject } from '../services/api';
import { useStore } from '../store/useStore';
import { Save, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';

interface Props {
    isOpen: boolean;
    onClose: () => void;
}

export const SaveProjectModal: React.FC<Props> = ({ isOpen, onClose }) => {
    const { user, serializeState, currentProjectId, currentProjectName, setCurrentProjectId, setCurrentProjectName, bumpProjects, reset, resumeUploadCallback, setResumeUploadCallback, setCurrentStep } = useStore();
    const [projectName, setProjectName] = useState('');
    const [saving, setSaving] = useState(false);
    const fetchingName = false;

    React.useEffect(() => {
        // Pre-fill with the current project's name when updating it.
        setProjectName(isOpen && currentProjectId ? currentProjectName || '' : '');
    }, [isOpen, currentProjectId, currentProjectName]);

    if (!isOpen || !user) return null;

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!projectName.trim()) return;

        setSaving(true);
        try {
            const stateSnapshot = serializeState();
            // The session's data is stored with the project so it reopens, refreshes and shares without re-import.
            const { sessionId, dataSourceId } = useStore.getState();
            const extra = { session_id: sessionId, data_source_id: dataSourceId };

            if (currentProjectId) {
                // Update existing project
                await updateProject(currentProjectId, { name: projectName.trim(), state: stateSnapshot, ...extra });
                setCurrentProjectName(projectName.trim());
                bumpProjects();
                toast.success('Project updated');
            } else {
                // Insert new project
                const data = await createProject(projectName.trim(), stateSnapshot, extra);
                setCurrentProjectId(data.id);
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
            toast.error(await errorMessage(error, 'Could not save the project'));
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
                            ? 'This updates the saved project with your current work. The previous version stays in its history.'
                            : 'Saved projects appear in the sidebar so you can reopen them later. A copy of the data is kept with the project so it can be reopened, refreshed and shared.'}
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
