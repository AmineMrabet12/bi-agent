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
import { GitBranch, Loader2, Save } from 'lucide-react';
import { Modal } from './Modal';
import { joinTables } from '../services/api';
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
  const { sessionId, tableNames, isMultiTable, updateStepStatus, setJoinedTable, currentStep, setCurrentStep, setErrorPopup } = useStore();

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
    setNodes([]);
    setEdges([]);

    try {
      const initialNodes: Node[] = [];

      // Fetch schema for each table
      // Note: We need connection string info which isn't directly exposed in store 
      // but assuming the backend can handle schema retrieval via stored session info or
      // we mock it for now or rely on the user having just uploaded/connected.
      // Ideally, the backend's 'get-table-schema' needs connection params.
      // Since we don't have them easily here, valid flow is:
      // 1. User connects -> Backend stores connection in session
      // 2. We request schema by session_id + table_name (need to update backend API pattern)
      // For now, we'll try to get schema via 'get-table-schema' if we have params, or 
      // we might need a new endpoint 'get-session-table-schema'.

      // WORKAROUND: For this demo without connection params, we'll assume the backend
      // can fetch schema from loaded dataframes in session.
      // We'll use a new helper function or modify existing one.
      // Let's use `getDataMeta` which returns columns and types for loaded data.

      const { getDataMeta } = await import('../services/api');

      let xPos = 50;
      for (const tableName of tableNames) {
        try {
          // Fetch metadata/schema from loaded data in session
          // We need an endpoint that returns schema from session data
          // Using DataSummary from 'get-data-summary' approach via 'analyze' logic or similar.
          // Let's try getDataMeta which we see in api.ts
          const meta = await getDataMeta(sessionId!, tableName);

          if (meta && meta.columns) {
            // Build schema object from columns and dtypes
            const schema: Record<string, string> = {};
            meta.columns.forEach((col: string) => {
              // meta might not return exact types in all cases, assume string/unknown if not provided
              // meta.dtypes is expected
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
            xPos += 300; // Spacing between nodes
          }
        } catch (err) {
          console.error(`Failed to load schema for ${tableName}`, err);
          toast.error(`Could not load schema for ${tableName}`);
        }
      }

      setNodes(initialNodes);

    } catch (error) {
      console.error('Schema loading error', error);
      setErrorPopup('Failed to initialize modeling view');
    } finally {
      setLoadingSchemas(false);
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
            data: { joinType: 'inner' }, // Default join type
            label: 'Inner Join',
          },
          eds
        )
      );
    },
    [setEdges]
  );

  // Handle edge click to change join type
  const onEdgeClick = (event: React.MouseEvent, edge: Edge) => {
    event.stopPropagation();
    // Simple toggle for now: Inner -> Left -> Right -> Outer -> Inner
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

  const handleExecute = async () => {
    if (edges.length === 0) {
      toast.error('Please connect tables to create joins');
      return;
    }

    setLoading(true);
    try {
      // Convert edges to join config
      const joinConfig = edges.map(edge => {
        // IDs are table names, Handles are 'colName-source' or 'colName-target'
        const leftTable = edge.source;
        const rightTable = edge.target;

        // Extract column name from handle ID (remove '-source' or '-target')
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

      console.log('Executing joins:', joinConfig);
      const result = await joinTables(sessionId!, joinConfig);

      setJoinedTable(result);
      updateStepStatus('modeling', 'completed', result);
      toast.success('Data model created successfully!');
      setCurrentStep(-1); // Close modal

    } catch (error: any) {
      const msg = error.response?.data?.detail || 'Failed to create data model';
      setErrorPopup(msg);
      updateStepStatus('modeling', 'error');
    } finally {
      setLoading(false);
    }
  };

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
        ) : loadingSchemas ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
            <span className="ml-3 text-lg font-medium text-gray-700">Loading table schemas...</span>
          </div>
        ) : (
          <>
            <div className="bg-blue-50 border-b border-blue-100 p-4 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-blue-900">Drag & Drop Relationship Builder</h3>
                <p className="text-sm text-blue-700">
                  Drag from a column in one table to a matching column in another to create a relationship.
                  Click on a connection line to change the join type.
                </p>
              </div>
              <div className="flex gap-3">
                <div className="text-xs text-gray-500 flex flex-col justify-center text-right mr-4">
                  <span>Active Joins: <strong>{edges.length}</strong></span>
                  <span>Tables: <strong>{nodes.length}</strong></span>
                </div>
                <button
                  onClick={onClose}
                  className="px-4 py-2 text-gray-600 hover:bg-white/50 rounded-lg transition-colors relative z-50 pointer-events-auto"
                >
                  Cancel
                </button>
                <button
                  onClick={handleExecute}
                  disabled={loading || edges.length === 0}
                  className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center gap-2 relative z-50 pointer-events-auto transition-all"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Execute & Create Model
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-50 relative">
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
          </>
        )}
      </div>
    </Modal>
  );
};

