import React, { useState, useCallback, useRef } from 'react';
import ReactFlow, {
    ReactFlowProvider,
    addEdge,
    useNodesState,
    useEdgesState,
    Controls,
    Background,
    MiniMap,
    Node,
    Edge,
    Connection,
    MarkerType,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { useStore } from '../store/useStore';
import { TableNode } from './TableNode';
import { ArrowLeft, Database, Play, Loader2, GripVertical, Eye } from 'lucide-react';
import { getDataMeta, joinTables } from '../services/api';
import toast from 'react-hot-toast';

const nodeTypes = {
    tableNode: TableNode,
};

// Sidebar Component for Draggable Tables
const Sidebar = () => {
    const { tableNames } = useStore();

    const onDragStart = (event: React.DragEvent, nodeType: string, tableName: string) => {
        event.dataTransfer.setData('application/reactflow', nodeType);
        event.dataTransfer.setData('application/tableName', tableName);
        event.dataTransfer.effectAllowed = 'move';
    };

    return (
        <div className="w-64 bg-white border-r border-slate-200 flex flex-col h-full shadow-lg z-10">
            <div className="p-4 border-b border-slate-200 bg-slate-50">
                <h3 className="font-bold text-slate-700 flex items-center gap-2">
                    <Database className="w-4 h-4" />
                    Data Sources
                </h3>
                <p className="text-xs text-slate-500 mt-1">Drag tables to the canvas</p>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {tableNames.map((name) => (
                    <div
                        key={name}
                        className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm cursor-grab hover:border-blue-400 hover:shadow-md transition-all flex items-center gap-3 group"
                        onDragStart={(event) => onDragStart(event, 'tableNode', name)}
                        draggable
                    >
                        <GripVertical className="w-4 h-4 text-slate-300 group-hover:text-slate-500" />
                        <div className="flex-1 min-w-0">
                            <div className="font-medium text-slate-700 truncate">{name}</div>
                            <div className="text-xs text-slate-400">Table</div>
                        </div>
                    </div>
                ))}
                {tableNames.length === 0 && (
                    <div className="text-center p-4 text-sm text-slate-400 italic">
                        No tables available. Upload data first.
                    </div>
                )}
            </div>
        </div>
    );
};

export const ModelingView: React.FC = () => {
    const reactFlowWrapper = useRef<HTMLDivElement>(null);
    const {
        sessionId, setCurrentStep, setJoinedTable, updateStepStatus, setErrorPopup,
        modelingNodes, modelingEdges, setModelingNodes, setModelingEdges, addTable, addTableData, setSelectedTable
    } = useStore();

    const [nodes, setNodes, onNodesChange] = useNodesState(modelingNodes || []);
    const [edges, setEdges, onEdgesChange] = useEdgesState(modelingEdges || []);
    const [reactFlowInstance, setReactFlowInstance] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [outputTableName, setOutputTableName] = useState('joined_table');
    const [previewData, setPreviewData] = useState<{ columns: string[], rows: any[] } | null>(null);
    const [showPreview, setShowPreview] = useState(false);

    // Sync nodes/edges to store when they change
    React.useEffect(() => {
        setModelingNodes(nodes);
    }, [nodes, setModelingNodes]);

    React.useEffect(() => {
        setModelingEdges(edges);
    }, [edges, setModelingEdges]);

    const onConnect = useCallback(
        (params: Connection) => {
            // Prevent self-connection per edge (though valid in SQL, rare in basic joining UI)
            if (params.source === params.target) {
                toast.error("Self-joins are not supported in this wizard.");
                return;
            }

            setEdges((eds) =>
                addEdge(
                    {
                        ...params,
                        type: 'smoothstep',
                        animated: true,
                        style: { stroke: '#2563eb', strokeWidth: 2 },
                        markerEnd: { type: MarkerType.ArrowClosed, color: '#2563eb' },
                        data: { joinType: 'inner' },
                        label: 'Inner Join',
                    },
                    eds
                )
            );
        },
        [setEdges]
    );

    const onDragOver = useCallback((event: React.DragEvent) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    }, []);

    const onDrop = useCallback(
        async (event: React.DragEvent) => {
            event.preventDefault();

            const type = event.dataTransfer.getData('application/reactflow');
            const tableName = event.dataTransfer.getData('application/tableName');

            // Check if the dropped element is valid
            if (typeof type === 'undefined' || !type || !tableName) {
                return;
            }

            if (!reactFlowInstance || !reactFlowWrapper.current) return;

            const position = reactFlowInstance.screenToFlowPosition({
                x: event.clientX,
                y: event.clientY,
            });

            // Fetch Schema for the dropped table
            let schema = {};
            try {
                const meta = await getDataMeta(sessionId!, tableName);
                if (meta && meta.columns) {
                    schema = meta.columns.reduce((acc: any, col: string) => {
                        acc[col] = meta.dtypes ? meta.dtypes[col] : 'unknown';
                        return acc;
                    }, {});
                }
            } catch (e) {
                console.error('Failed to fetch schema', e);
                toast.error(`Failed to load schema for ${tableName}`);
                return;
            }

            const newNode: Node = {
                id: `${tableName}-${nodes.length + 1}`, // Unique ID allowing multiple instances of same table
                type,
                position,
                data: { label: tableName, schema: schema },
            };

            setNodes((nds) => nds.concat(newNode));
        },
        [reactFlowInstance, sessionId, nodes.length, setNodes]
    );

    const onEdgeClick = (event: React.MouseEvent, edge: Edge) => {
        event.stopPropagation();
        const types = ['inner', 'left', 'right', 'outer'];
        const currentType = edge.data?.joinType || 'inner';
        const nextType = types[(types.indexOf(currentType) + 1) % types.length];

        setEdges((eds) =>
            eds.map((e) => {
                if (e.id === edge.id) {
                    return {
                        ...e,
                        data: { ...e.data, joinType: nextType },
                        label: `${nextType.charAt(0).toUpperCase() + nextType.slice(1)} Join`,
                    };
                }
                return e;
            })
        );
        toast.success(`Join type changed to: ${nextType.toUpperCase()}`);
    };

    const getJoinConfig = () => {
        return edges.map(edge => {
            const sourceNode = nodes.find(n => n.id === edge.source);
            const targetNode = nodes.find(n => n.id === edge.target);

            const leftTable = sourceNode?.data.label || edge.source;
            const rightTable = targetNode?.data.label || edge.target;

            const leftKey = edge.sourceHandle?.replace(/-source$|-target$/, '') || '';
            const rightKey = edge.targetHandle?.replace(/-source$|-target$/, '') || '';

            return {
                left_table: leftTable,
                right_table: rightTable,
                left_key: leftKey,
                right_key: rightKey,
                join_type: edge.data?.joinType || 'inner'
            };
        });
    };

    const handlePreview = async () => {
        if (edges.length === 0) {
            toast.error('Please connect tables to create a pipeline');
            return;
        }
        setLoading(true);
        setShowPreview(true);
        try {
            const joinConfig = getJoinConfig();
            const result = await joinTables(sessionId!, joinConfig, true);
            setPreviewData({
                columns: result.columns || [],
                rows: result.sample_data || []
            });
            toast.success('Preview generated');
        } catch (error: any) {
            const msg = error.response?.data?.detail || 'Failed to generate preview';
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    const handleExecute = async () => {
        if (edges.length === 0) {
            toast.error('Please connect tables to create a pipeline');
            return;
        }

        if (!outputTableName.trim()) {
            toast.error('Please provide an output table name');
            return;
        }

        setLoading(true);
        try {
            const joinConfig = getJoinConfig();
            console.log('Executing pipeline:', joinConfig);
            const result = await joinTables(sessionId!, joinConfig, false, outputTableName);

            setJoinedTable(result);
            addTable(outputTableName);
            addTableData(outputTableName, {
                summary: result.summary,
                sample_data: result.sample_data,
                columns: result.columns,
                shape: result.shape
            });
            setSelectedTable(outputTableName);

            updateStepStatus('modeling', 'completed', result);
            toast.success('Pipeline executed successfully! Output model created.');
            setCurrentStep(-1);

        } catch (error: any) {
            const msg = error.response?.data?.detail || 'Failed to execute pipeline';
            setErrorPopup(msg);
            updateStepStatus('modeling', 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="absolute inset-0 z-50 bg-slate-50 overflow-hidden flex flex-col">
            {/* Top Bar */}
            <div className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 shadow-sm z-20">
                <div className="flex items-center gap-4">
                    <button
                        onClick={() => setCurrentStep(-1)}
                        className="p-2 hover:bg-slate-100 rounded-full text-slate-500 transition-colors"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div>
                        <h1 className="text-xl font-bold text-slate-800">Data Modeling Pipeline</h1>
                        <p className="text-xs text-slate-500">Design your data transformation flow</p>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 mr-4 bg-slate-100 rounded-lg p-1 border border-slate-200">
                        <span className="text-xs font-semibold text-slate-500 px-2">Output Name:</span>
                        <input
                            type="text"
                            value={outputTableName}
                            onChange={(e) => setOutputTableName(e.target.value)}
                            className="bg-transparent text-sm text-slate-700 outline-none w-32 focus:w-48 transition-all font-medium"
                            placeholder="joined_table"
                        />
                    </div>

                    <button
                        onClick={handlePreview}
                        disabled={loading || edges.length === 0}
                        className="px-4 py-2 bg-white text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 shadow-sm flex items-center gap-2 font-medium disabled:opacity-50 transition-all text-sm"
                    >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                        Preview
                    </button>

                    <button
                        onClick={handleExecute}
                        disabled={loading || edges.length === 0}
                        className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-md flex items-center gap-2 font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-all text-sm"
                    >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                        Run Pipeline
                    </button>
                </div>
            </div>

            {/* Main Content */}
            <div className="flex-1 flex overflow-hidden">
                <Sidebar />

                <div className="flex-1 relative h-full bg-slate-100 flex flex-col" ref={reactFlowWrapper}>
                    <ReactFlowProvider>
                        <ReactFlow
                            nodes={nodes}
                            edges={edges}
                            onNodesChange={onNodesChange}
                            onEdgesChange={onEdgesChange}
                            onConnect={onConnect}
                            onInit={setReactFlowInstance}
                            onDrop={onDrop}
                            onDragOver={onDragOver}
                            onEdgeClick={onEdgeClick}
                            nodeTypes={nodeTypes}
                            fitView
                            attributionPosition="bottom-right"
                            className="bg-slate-100 flex-1"
                        >
                            <Background color="#cbd5e1" gap={24} size={1} />
                            <Controls className="bg-white shadow-lg border border-slate-200 p-1 rounded-lg" />
                            <MiniMap
                                nodeStrokeColor="#2563eb"
                                nodeColor="#eff6ff"
                                maskColor="rgba(241, 245, 249, 0.7)"
                                className="bg-white border border-slate-200 shadow-lg rounded-lg"
                            />
                        </ReactFlow>
                    </ReactFlowProvider>

                    {nodes.length === 0 && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div className="text-center p-8 border-2 border-dashed border-slate-300 rounded-2xl bg-white/50 backdrop-blur-sm">
                                <Database className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                                <h3 className="text-lg font-medium text-slate-600">Start Building Your Pipeline</h3>
                                <p className="text-slate-500 max-w-xs mx-auto mt-2">
                                    Drag tables from the sidebar on the left and drop them here to begin modeling.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Preview Panel */}
                    {showPreview && (
                        <div className="h-64 bg-white border-t border-slate-200 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] flex flex-col z-10 transition-all">
                            <div className="flex items-center justify-between p-3 border-b border-slate-100 bg-slate-50">
                                <h3 className="font-semibold text-slate-700 text-sm flex items-center gap-2">
                                    <Eye className="w-4 h-4 text-blue-500" />
                                    Data Preview
                                </h3>
                                <button onClick={() => setShowPreview(false)} className="text-slate-400 hover:text-slate-600 text-xs">
                                    Close
                                </button>
                            </div>
                            <div className="flex-1 overflow-auto p-0">
                                {previewData ? (
                                    <table className="w-full text-xs text-left border-collapse">
                                        <thead className="text-slate-500 bg-slate-50 sticky top-0">
                                            <tr>
                                                {previewData.columns.map(col => (
                                                    <th key={col} className="px-3 py-2 font-medium border-b border-slate-200 whitespace-nowrap">{col}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody className="text-slate-700 divide-y divide-slate-100">
                                            {previewData.rows.map((row, i) => (
                                                <tr key={i} className="hover:bg-slate-50">
                                                    {previewData.columns.map(col => (
                                                        <td key={`${i}-${col}`} className="px-3 py-2 whitespace-nowrap truncate max-w-xs" title={String(row[col])}>
                                                            {row[col] !== null ? String(row[col]) : <span className="text-slate-300 italic">null</span>}
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                ) : (
                                    <div className="flex items-center justify-center h-full text-slate-400 text-sm">
                                        {loading ? <Loader2 className="w-6 h-6 animate-spin text-blue-400" /> : 'No preview data available'}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
