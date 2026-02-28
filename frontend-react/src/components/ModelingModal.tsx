import React, { useState, useCallback, useEffect } from 'react';
import ReactFlow, {
  addEdge,
  Background,
  Controls,
  Connection,
  Edge,
  Node,
  useNodesState,
  useEdgesState,
  MarkerType,
  Handle,
  Position,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { GitBranch, Loader2, Save, Sparkles, Wand2 } from 'lucide-react';
import { Modal } from './Modal';
import { saveModel, autoModel } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

// Custom Table Node Component
const TableNode = ({ data }: { data: any }) => {
  return (
    <div className="bg-white rounded-lg shadow-xl border-2 border-slate-200 min-w-[220px] overflow-hidden">
      {/* Header */}
      <div className="bg-slate-100 p-3 border-b border-slate-200 flex items-center justify-between">
        <div className="font-bold text-slate-700 text-sm truncate" title={data.label}>
          {data.label}
        </div>
      </div>

      {/* Columns List */}
      <div className="p-2 space-y-1 bg-white max-h-[300px] overflow-y-auto">
        {Object.entries(data.schema || {}).map(([col, type]: [string, any]) => (
          <div key={col} className="relative group flex items-center justify-between p-1.5 hover:bg-blue-50 rounded text-xs transition-colors">
            {/* Left Handle (Target) */}
            <Handle
              type="target"
              position={Position.Left}
              id={`${col}-target`}
              className="!w-3 !h-3 !bg-slate-300 hover:!bg-blue-500 !-left-3 !border-2 !border-white"
              style={{ top: '50%' }}
            />

            <span className="font-medium text-slate-600 truncate flex-1 mr-2" title={col}>
              {col}
            </span>
            <span className="text-[10px] text-slate-400 shrink-0 uppercase tracking-wider">{String(type)}</span>

            {/* Right Handle (Source) */}
            <Handle
              type="source"
              position={Position.Right}
              id={`${col}-source`}
              className="!w-3 !h-3 !bg-slate-300 hover:!bg-blue-500 !-right-3 !border-2 !border-white"
              style={{ top: '50%' }}
            />
          </div>
        ))}
        {Object.keys(data.schema || {}).length === 0 && (
          <div className="text-center p-4 text-xs text-slate-400 italic">
            No columns found
          </div>
        )}
      </div>
    </div>
  );
};

const nodeTypes = {
  tableNode: TableNode,
};

export const ModelingModal: React.FC = () => {
  const {
    sessionId, tableNames, isMultiTable, updateStepStatus, currentStep,
    setCurrentStep, setErrorPopup, autoModelingStatus, setAutoModelingStatus,
    modelingEdges, setModelingEdges, modelSchema, setModelSchema
  } = useStore();

  // React Flow State
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  const [loadingSchemas, setLoadingSchemas] = useState(false);
  const [loading, setLoading] = useState(false);

  const isOpen = currentStep === 1;

  // Initialize nodes when modal opens
  useEffect(() => {
    if (isOpen && isMultiTable && tableNames.length >= 2) {
      loadSchemasAndInitNodes();
    }
  }, [isOpen, isMultiTable, tableNames]);

  const loadSchemasAndInitNodes = async () => {
    setLoadingSchemas(true);
    // Start fresh
    setNodes([]);
    // Do NOT clear edges if we have modelingEdges, but we should probably set them later
    // or set immediately. The issue might be nodes not being ready when edges are set.
    // ReactFlow handles edges to non-existent nodes by just not showing them usually.

    try {
      const initialNodes: Node[] = [];

      // Import getDataMeta
      const { getDataMeta } = await import('../services/api');

      let xPos = 50;
      for (const tableName of tableNames) {
        try {
          const meta = await getDataMeta(sessionId!, tableName);

          if (meta && meta.columns) {
            const schema: Record<string, string> = {};
            meta.columns.forEach((col: string) => {
              schema[col] = meta.dtypes ? meta.dtypes[col] : 'unknown';
            });

            initialNodes.push({
              id: tableName,
              type: 'tableNode',
              position: { x: xPos, y: 50 },
              data: {
                label: tableName,
                schema: schema
              },
            });
            xPos += 300;
          }
        } catch (err) {
          console.error(`Failed to load schema for ${tableName}`, err);
          toast.error(`Could not load schema for ${tableName}`);
        }
      }

      console.log('Initialized nodes:', initialNodes);
      setNodes(initialNodes);

      // Now set edges from store if available
      if (modelingEdges && modelingEdges.length > 0) {
        console.log('Setting edges from store:', modelingEdges);
        setEdges(modelingEdges);
      } else {
        setEdges([]);
      }

    } catch (error) {
      console.error('Schema loading error', error);
      setErrorPopup('Failed to initialize modeling view');
    } finally {
      setLoadingSchemas(false);
    }
  };

  const handleAutoModel = async () => {
    if (!sessionId || !isMultiTable || tableNames.length < 2) return;

    setAutoModelingStatus('analyzing');
    try {
      const result = await autoModel(sessionId, tableNames);

      if (result.joins && result.joins.length > 0) {
        const newEdges = result.joins.map((join: any, i: number) => ({
          id: `e-auto-${i}-${Date.now()}`,
          source: join.left_table,
          target: join.right_table,
          sourceHandle: `${join.left_key}-source`,
          targetHandle: `${join.right_key}-target`,
          type: 'smoothstep',
          animated: true,
          style: { stroke: '#2563eb', strokeWidth: 2 },
          markerEnd: { type: 'arrowclosed', color: '#2563eb' },
          data: {
            joinType: join.join_type || 'inner',
            cardinality: join.cardinality || 'many_to_one'
          },
          label: `${(join.cardinality || 'many_to_one').replace(/_/g, ':')} (${join.join_type || 'inner'})`
        }));

        setEdges(newEdges);
        setModelingEdges(newEdges);

        if (result.schema_suggestion) {
          setModelSchema(result.schema_suggestion);
          toast.success('AI Agent suggested a schema structure!', { icon: '🧠' });
        }

        toast.success(`AI Agent detected ${newEdges.length} relationships!`, { icon: '🤖' });
      } else {
        toast('No obvious relationships detected.', { icon: 'ℹ️' });
      }
      setAutoModelingStatus('completed');
    } catch (error) {
      console.error('Auto-modeling error:', error);
      setAutoModelingStatus('error');
      toast.error('Auto-modeling failed. Please model manually.');
    }
  };

  const onConnect = useCallback(
    (params: Connection) => {
      // Create an edge
      // Ensure we're connecting source to target
      if (!params.source || !params.target) return;

      // Check if self-connection (optional: prevent or allow self-joins)
      if (params.source === params.target) {
        toast.error("Self-joins are not supported in this wizard.");
        return;
      }

      // Add edge
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            type: 'smoothstep',
            animated: true,
            style: { stroke: '#2563eb', strokeWidth: 2 },
            markerEnd: { type: MarkerType.ArrowClosed, color: '#2563eb' },
            data: { joinType: 'inner', cardinality: 'many_to_one' }, // Default join type and cardinality
            label: 'N:1 (Inner)',
          },
          eds
        )
      );
    },
    [setEdges]
  );

  // Custom Edge Label/Style based on Cardinality
  // Only update labels/styles if edges change

  // Handle edge click to change join type AND cardinality
  const onEdgeClick = (event: React.MouseEvent, edge: Edge) => {
    event.stopPropagation();
    // Rotate join types
    const joinTypes = ['inner', 'left', 'right', 'outer', 'full'];
    const currentJoinType = edge.data?.joinType || 'inner';
    const nextJoinType = joinTypes[(joinTypes.indexOf(currentJoinType) + 1) % joinTypes.length];

    // Rotate cardinalities (optional, maybe distinct click or modifier key?)
    // For now, let's just cycle join types on click.
    // Cardinality cycling: 1:1 -> 1:N -> N:1 -> N:N
    const cardinalities = ['one_to_one', 'one_to_many', 'many_to_one', 'many_to_many'];
    const currentCardinality = edge.data?.cardinality || 'many_to_one';
    const nextCardinality = cardinalities[(cardinalities.indexOf(currentCardinality) + 1) % cardinalities.length];

    setEdges((eds) =>
      eds.map((e) => {
        if (e.id === edge.id) {
          // Check if shift key was pressed to toggle cardinality instead
          if (event.shiftKey) {
            return {
              ...e,
              data: { ...e.data, cardinality: nextCardinality },
              label: `${nextCardinality.replace(/_/g, ':')} (${currentJoinType})` // Update label
            }
          }
          return {
            ...e,
            data: { ...e.data, joinType: nextJoinType },
            label: `${currentCardinality.replace(/_/g, ':')} (${nextJoinType})` // Update label
          };
        }
        return e;
      })
    );
    toast(event.shiftKey ? `Cardinality: ${nextCardinality.replace(/_/g, ':')}` : `Join Type: ${nextJoinType}`, { icon: '🔄' });
  };

  const handleSaveModel = async () => {
    if (edges.length === 0 && tableNames.length > 1) {
      toast.error('Please define at least one relationship.');
      return;
    }

    setLoading(true);
    try {
      // Construct model config
      const modelConfig = {
        edges: edges.map(e => ({
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
          joinType: e.data?.joinType || 'inner',
          cardinality: e.data?.cardinality || 'many_to_one'
        })),
        roles: modelSchema || { fact_tables: [], dimension_tables: [], reasoning: '' }
      };

      await saveModel(sessionId!, modelConfig);

      toast.success('Data Model Saved Successfully!');
      updateStepStatus('modeling', 'completed');
      setCurrentStep(-1); // Close modal
    } catch (error: any) {
      console.error('Save model error:', error);
      setErrorPopup(error.response?.data?.detail || 'Failed to save model');
    } finally {
      setLoading(false);
    }
  };

  // Helper to color nodes based on role
  useEffect(() => {
    if (modelSchema && nodes.length > 0) {
      setNodes(nds => nds.map(n => {
        const isFact = modelSchema.fact_tables.includes(n.id);
        const isDim = modelSchema.dimension_tables.includes(n.id);
        // We can pass this data to TableNode to style it
        return {
          ...n,
          data: { ...n.data, role: isFact ? 'fact' : isDim ? 'dimension' : 'unknown' },
          style: isFact ? { border: '2px solid #8b5cf6' } : isDim ? { border: '2px solid #3b82f6' } : {}
        };
      }));
    }
  }, [modelSchema, JSON.stringify(nodes.map(n => n.id))]);

  const onClose = () => setCurrentStep(-1);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Data Modeling - Relationship Builder" size="xl">
      <div className="h-[80vh] flex flex-col">
        {!isMultiTable || tableNames.length < 2 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-500">
            <GitBranch className="w-16 h-16 mb-4 text-gray-300" />
            <p className="text-lg font-semibold">Multiple tables required</p>
            <p>Please upload at least two tables to use the modeling tool.</p>
            <button onClick={onClose} className="mt-4 px-4 py-2 bg-gray-200 rounded hover:bg-gray-300">Close</button>
          </div>
        ) : loadingSchemas || autoModelingStatus === 'analyzing' ? (
          <div className="flex-1 flex flex-col items-center justify-center">
            <Loader2 className="w-10 h-10 animate-spin text-blue-600 mb-4" />
            <span className="text-lg font-medium text-gray-700">
              {autoModelingStatus === 'analyzing' ? 'AI Agent is detecting relationships...' : 'Loading table schemas...'}
            </span>
            {autoModelingStatus === 'analyzing' && (
              <span className="text-sm text-gray-500 mt-2">Analyzing column names and types to find joins</span>
            )}
          </div>
        ) : (
          <>
            <div className="bg-blue-50 border-b border-blue-100 p-4 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-blue-900">Drag & Drop Relationship Builder</h3>
                <p className="text-sm text-blue-700">
                  Drag from a column in one table to a matching column in another to create a relationship.
                  Click on a connection line to change the join type. Shift + Click to change cardinality.
                </p>
              </div>
              <div className="flex gap-3">
                <div className="text-xs text-gray-500 flex flex-col justify-center text-right mr-4">
                  {autoModelingStatus === 'completed' && edges.length > 0 && (
                    <span className="text-green-600 font-medium mb-1 flex items-center justify-end">
                      <Sparkles className="w-3 h-3 mr-1" /> Auto-detected
                    </span>
                  )}
                  <span>Active Joins: <strong>{edges.length}</strong></span>
                  <span>Tables: <strong>{nodes.length}</strong></span>
                </div>
                <button
                  onClick={handleAutoModel}
                  className="px-4 py-2 bg-purple-100 text-purple-700 hover:bg-purple-200 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors shadow-sm"
                >
                  <Wand2 className="w-4 h-4" /> Auto-Detect Joins
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-50 relative h-full">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onEdgeClick={onEdgeClick}
                nodeTypes={nodeTypes} // Register custom table node
                fitView
                className="bg-slate-50"
              >
                <Background color="#cbd5e1" gap={20} size={1} />
                <Controls />
              </ReactFlow>
            </div>

            <div className="flex justify-between items-center bg-slate-50 p-4 border-t border-slate-200">
              <div className="text-sm text-slate-500">
                {modelSchema?.reasoning && (
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-purple-500" />
                    <span className="italic">{modelSchema.reasoning}</span>
                  </span>
                )}
                {!modelSchema && "Shift + Click an edge to toggle cardinality"}
              </div>
              <div className="flex gap-3">
                <button onClick={onClose} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium">
                  Cancel
                </button>
                <button
                  onClick={handleSaveModel}
                  disabled={loading}
                  className="px-6 py-2 bg-blue-600 text-white rounded-lg shadow-lg hover:bg-blue-700 hover:shadow-blue-500/25 transition-all flex items-center gap-2 text-sm font-medium disabled:opacity-50"
                >
                  {loading ? <Loader2 className="animate-spin w-4 h-4" /> : <><Save className="w-4 h-4" /> Save Data Model</>}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

