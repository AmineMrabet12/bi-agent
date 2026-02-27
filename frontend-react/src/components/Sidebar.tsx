import React, { useEffect, useState } from 'react';
import { LayoutDashboard, Table2, ChevronLeft, ChevronRight, Loader2, FileJson, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

export const Sidebar: React.FC = () => {
    const { user, setDashboard, setGeneratedTcds, setCurrentStep } = useStore();
    const [isCollapsed, setIsCollapsed] = useState(false);

    const [dashboards, setDashboards] = useState<any[]>([]);
    const [tcds, setTcds] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchData = async () => {
        if (!user) return;
        setLoading(true);
        try {
            const [dashResponse, tcdResponse] = await Promise.all([
                supabase.from('dashboards').select('*').order('created_at', { ascending: false }),
                supabase.from('tcds').select('*').order('created_at', { ascending: false })
            ]);

            if (dashResponse.error) throw dashResponse.error;
            if (tcdResponse.error) throw tcdResponse.error;

            setDashboards(dashResponse.data || []);
            setTcds(tcdResponse.data || []);
        } catch (error: any) {
            console.error('Error fetching saved items:', error);
            toast.error('Failed to load saved items');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (user) {
            fetchData();
        } else {
            setDashboards([]);
            setTcds([]);
        }
    }, [user]);

    // Restore Dashboard to global store
    const handleRestoreDashboard = (dashboardData: any) => {
        // Assume layout_data contains the full React Grid Layout array
        setDashboard(dashboardData.layout_data, dashboardData.table_name || 'default');
        setCurrentStep(5); // Jump directly to dashboard view
        toast.success(`Restored Dashboard: ${dashboardData.dashboard_name}`);
    };

    // Restore TCD to global store
    const handleRestoreTCD = (tcdData: any) => {
        // TCD Modal reads from `generatedTcds` in the store array
        setGeneratedTcds([tcdData.config_data]);
        setCurrentStep(4); // Jump directly to TCD view
        toast.success(`Restored Pivot Table: ${tcdData.tcd_name}`);
    };

    // Delete Item
    const handleDelete = async (table: 'dashboards' | 'tcds', id: string) => {
        try {
            const { error } = await supabase.from(table).delete().eq('id', id);
            if (error) throw error;

            toast.success('Item deleted');
            if (table === 'dashboards') {
                setDashboards(prev => prev.filter(d => d.id !== id));
            } else {
                setTcds(prev => prev.filter(t => t.id !== id));
            }
        } catch (error: any) {
            toast.error(error.message || 'Failed to delete item');
        }
    };

    if (!user) return null; // Don't render sidebar if not logged in

    return (
        <div
            className={`flex flex-col h-screen bg-white border-r border-gray-200 transition-all duration-300 ${isCollapsed ? 'w-16' : 'w-72'
                }`}
        >
            {/* Header / Collapse Toggle */}
            <div className="flex items-center justify-between p-4 border-b border-gray-100">
                {!isCollapsed && (
                    <span className="font-bold text-gray-800 tracking-tight">Cloud Workspace</span>
                )}
                <button
                    onClick={() => setIsCollapsed(!isCollapsed)}
                    className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors mx-auto"
                >
                    {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
                </button>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto no-scrollbar py-4">
                {loading ? (
                    <div className="flex justify-center py-8">
                        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
                    </div>
                ) : (
                    <div className="space-y-6">

                        {/* Dashboards Section */}
                        <div className="px-3">
                            {!isCollapsed ? (
                                <h3 className="px-3 mb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                                    Saved Dashboards ({dashboards.length})
                                </h3>
                            ) : (
                                <div className="flex justify-center mb-2" title="Saved Dashboards">
                                    <LayoutDashboard className="w-5 h-5 text-gray-400" />
                                </div>
                            )}

                            <div className="space-y-1">
                                {dashboards.map((dash) => (
                                    <div key={dash.id} className="group flex items-center justify-between">
                                        <button
                                            onClick={() => handleRestoreDashboard(dash)}
                                            className={`flex flex-1 items-center gap-3 px-3 py-2 rounded-lg hover:bg-blue-50 text-gray-700 hover:text-blue-700 transition-colors ${isCollapsed ? 'justify-center' : 'text-left'
                                                }`}
                                            title={dash.dashboard_name}
                                        >
                                            <LayoutDashboard size={18} className="shrink-0" />
                                            {!isCollapsed && (
                                                <div className="flex-1 truncate">
                                                    <p className="text-sm font-medium truncate">{dash.dashboard_name}</p>
                                                    <p className="text-xs text-gray-400 truncate">{new Date(dash.created_at).toLocaleDateString()}</p>
                                                </div>
                                            )}
                                        </button>
                                        {!isCollapsed && (
                                            <button
                                                onClick={() => handleDelete('dashboards', dash.id)}
                                                className="opacity-0 group-hover:opacity-100 p-2 text-gray-400 hover:text-red-500 transition-all rounded-lg hover:bg-red-50"
                                                title="Delete Dashboard"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {dashboards.length === 0 && !isCollapsed && (
                                    <p className="px-3 py-2 text-sm text-gray-400 italic">No dashboards saved yet</p>
                                )}
                            </div>
                        </div>

                        {/* TCDs Section */}
                        <div className="px-3">
                            {!isCollapsed ? (
                                <h3 className="px-3 mb-2 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                                    Pivot Tables ({tcds.length})
                                </h3>
                            ) : (
                                <div className="flex justify-center mb-2 mt-6" title="Saved Pivot Tables">
                                    <Table2 className="w-5 h-5 text-gray-400" />
                                </div>
                            )}

                            <div className="space-y-1">
                                {tcds.map((tcd) => (
                                    <div key={tcd.id} className="group flex items-center justify-between">
                                        <button
                                            onClick={() => handleRestoreTCD(tcd)}
                                            className={`flex flex-1 items-center gap-3 px-3 py-2 rounded-lg hover:bg-purple-50 text-gray-700 hover:text-purple-700 transition-colors ${isCollapsed ? 'justify-center' : 'text-left'
                                                }`}
                                            title={tcd.tcd_name}
                                        >
                                            <Table2 size={18} className="shrink-0" />
                                            {!isCollapsed && (
                                                <div className="flex-1 truncate">
                                                    <p className="text-sm font-medium truncate">{tcd.tcd_name}</p>
                                                    <p className="text-xs text-gray-400 truncate">{new Date(tcd.created_at).toLocaleDateString()}</p>
                                                </div>
                                            )}
                                        </button>
                                        {!isCollapsed && (
                                            <button
                                                onClick={() => handleDelete('tcds', tcd.id)}
                                                className="opacity-0 group-hover:opacity-100 p-2 text-gray-400 hover:text-red-500 transition-all rounded-lg hover:bg-red-50"
                                                title="Delete Pivot Table"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {tcds.length === 0 && !isCollapsed && (
                                    <p className="px-3 py-2 text-sm text-gray-400 italic">No pivot tables saved</p>
                                )}
                            </div>
                        </div>

                    </div>
                )}
            </div>

            {/* Footer */}
            {!isCollapsed && (
                <div className="p-4 border-t border-gray-100 bg-gray-50/50">
                    <div className="flex items-center gap-2 text-xs text-gray-500 justify-center">
                        <FileJson className="w-4 h-4" />
                        <span>Your configs are securely stored</span>
                    </div>
                </div>
            )}
        </div>
    );
};
