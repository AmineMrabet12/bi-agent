import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../store/useStore';
import { FolderGit2, Trash2, ArrowRight, Loader2, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';

export const GalleryView: React.FC = () => {
    const { user, restoreState } = useStore();
    const [projects, setProjects] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchProjects = async () => {
        if (!user) return;
        setLoading(true);
        try {
            const { data, error } = await supabase
                .from('projects')
                .select('*')
                .order('created_at', { ascending: false });

            if (error) throw error;
            setProjects(data || []);
        } catch (error: any) {
            console.error('Fetch error:', error);
            toast.error('Failed to load projects');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchProjects();
    }, [user]);

    const handleOpenProject = (project: any) => {
        try {
            restoreState(project.state, project.id);
            toast.success(`Loaded Project: ${project.name}`);
        } catch (e: any) {
            toast.error('Failed to parse project state');
            console.error(e);
        }
    };

    const handleDeleteProject = async (id: string) => {
        try {
            const { error } = await supabase.from('projects').delete().eq('id', id);
            if (error) throw error;

            setProjects(prev => prev.filter(p => p.id !== id));
            toast.success('Project deleted');
        } catch (error: any) {
            toast.error(error.message || 'Failed to delete project');
        }
    };

    if (!user) {
        return (
            <div className="flex items-center justify-center h-full">
                <p className="text-gray-500">Please sign in to view your Project Gallery.</p>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 p-8">
            <div className="max-w-6xl mx-auto">
                <div className="mb-8 flex items-center gap-3">
                    <div className="p-3 bg-indigo-100 rounded-xl">
                        <FolderGit2 className="w-8 h-8 text-indigo-600" />
                    </div>
                    <div>
                        <h1 className="text-3xl font-bold text-gray-900">Project Gallery</h1>
                        <p className="text-gray-500 mt-1">Pick up right where you left off</p>
                    </div>
                </div>

                <div className="mb-8 p-4 bg-blue-50/50 rounded-xl border border-blue-100 flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" />
                    <div>
                        <p className="text-sm text-blue-800 mb-1.5 leading-relaxed">
                            <strong>Note:</strong> When loading a saved project, you must <strong>re-upload your data</strong> in the first step of the workflow. Without the data file, you will face issues and the AI agent won't be able to process new tasks.
                        </p>
                        <p className="text-xs italic text-blue-600">
                            Because of security issues, we do not store, or see your data.
                        </p>
                    </div>
                </div>

                {loading ? (
                    <div className="flex justify-center items-center py-20">
                        <Loader2 className="w-10 h-10 animate-spin text-indigo-500" />
                    </div>
                ) : projects.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-gray-200 border-dashed p-12 text-center">
                        <h3 className="text-xl font-semibold text-gray-700 mb-2">No projects found</h3>
                        <p className="text-gray-500">You haven't saved any pipeline workspaces to the cloud yet.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {projects.map((project) => (
                            <div key={project.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col group">
                                <div className="p-6 flex-1">
                                    <h3 className="text-lg font-bold text-gray-900 mb-2 truncate">{project.name}</h3>
                                    <div className="flex items-center gap-2 text-sm text-gray-500 mb-4">
                                        <span>Last modified:</span>
                                        <span className="font-medium text-gray-700">{new Date(project.updated_at).toLocaleDateString()}</span>
                                    </div>
                                    <div className="flex items-center gap-2 text-sm text-gray-500">
                                        <span className="inline-block px-2 py-1 bg-gray-100 rounded-md">
                                            {project.state.dashboard ? 'Includes Dashboard' : 'Pipeline Only'}
                                        </span>
                                    </div>
                                </div>
                                <div className="border-t border-gray-100 p-4 bg-gray-50/50 flex gap-3">
                                    <button
                                        onClick={() => handleOpenProject(project)}
                                        className="flex-1 bg-indigo-600 text-white font-medium py-2 px-4 rounded-xl shadow-sm hover:bg-indigo-700 transition flex items-center justify-center gap-2"
                                    >
                                        Open Workspace <ArrowRight className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => handleDeleteProject(project.id)}
                                        className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
                                        title="Delete Project"
                                    >
                                        <Trash2 className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};
