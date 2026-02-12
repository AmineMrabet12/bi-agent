import { memo } from 'react';
import { Handle, Position } from 'reactflow';
import { Database, Columns } from 'lucide-react';

interface TableNodeProps {
    data: {
        label: string;
        schema: Record<string, string>;
        onConnect?: (params: any) => void;
    };
}

export const TableNode = memo(({ data }: TableNodeProps) => {
    return (
        <div className="bg-white rounded-lg shadow-lg border-2 border-slate-200 min-w-[200px] overflow-hidden">
            {/* Header */}
            <div className="bg-slate-100 p-3 border-b border-slate-200 flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-600" />
                <div className="font-bold text-slate-700 text-sm truncate" title={data.label}>
                    {data.label}
                </div>
            </div>

            {/* Columns */}
            <div className="p-2 space-y-1 bg-white max-h-[300px] overflow-y-auto">
                {Object.entries(data.schema || {}).map(([col, type]) => (
                    <div key={col} className="relative group flex items-center justify-between p-1 hover:bg-slate-50 rounded text-xs transition-colors">
                        {/* Left Handle (Target) */}
                        <Handle
                            type="target"
                            position={Position.Left}
                            id={`${col}-target`}
                            className="!w-2 !h-2 !bg-slate-400 group-hover:!bg-blue-500 !-left-3 hover:!w-3 hover:!h-3 transition-all"
                            style={{ top: '50%' }}
                        />

                        <div className="flex items-center gap-2 w-full overflow-hidden mr-2">
                            <Columns className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-medium text-slate-600 truncate" title={col}>
                                {col}
                            </span>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0 uppercase">{String(type)}</span>

                        {/* Right Handle (Source) */}
                        <Handle
                            type="source"
                            position={Position.Right}
                            id={`${col}-source`}
                            className="!w-2 !h-2 !bg-slate-400 group-hover:!bg-blue-500 !-right-3 hover:!w-3 hover:!h-3 transition-all"
                            style={{ top: '50%' }}
                        />
                    </div>
                ))}
                {Object.keys(data.schema || {}).length === 0 && (
                    <div className="text-center p-2 text-xs text-slate-400 italic">
                        No columns found
                    </div>
                )}
            </div>
        </div>
    );
});
