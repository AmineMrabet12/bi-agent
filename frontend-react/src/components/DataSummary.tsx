import React, { useState, useEffect } from 'react';
import { Database, Columns, AlertCircle, Copy, TrendingUp, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { useStore } from '../store/useStore';

interface DataSummaryProps {
  summary: any;
  isMultiTable?: boolean;
  tableName?: string;
  tablesData?: Record<string, any>; // For multi-table: { tableName: { summary, ... } }
  title?: string; // Custom title for the summary
  isCleaned?: boolean; // Whether this is the cleaned data summary
  onReanalyze?: () => void; // When set, show "Re-analyze for cleaning" button (used for cleaned summary)
}

export const DataSummary: React.FC<DataSummaryProps> = ({ summary, isMultiTable, tableName, tablesData, title = 'Data Summary', isCleaned = false, onReanalyze }) => {
  const { tableNames, selectedTable, setSelectedTable } = useStore();
  const [selectedTableForSummary, setSelectedTableForSummary] = useState(selectedTable || tableNames[0] || '');
  
  // Update selected table when store changes
  useEffect(() => {
    if (selectedTable && selectedTable !== selectedTableForSummary) {
      setSelectedTableForSummary(selectedTable);
    } else if (!selectedTable && tableNames.length > 0) {
      setSelectedTableForSummary(tableNames[0]);
    }
  }, [selectedTable, tableNames]);
  
  // For multi-table, get summary from selected table
  let displaySummary = summary;
  if (isMultiTable && tablesData && selectedTableForSummary) {
    const tableData = tablesData[selectedTableForSummary];
    if (tableData?.summary) {
      displaySummary = tableData.summary;
    }
  }
  
  if (!displaySummary) return null;

  const shape = displaySummary.shape || [0, 0];
  const rows = shape[0] || 0;
  const columns = shape[1] || 0;
  
  // Calculate total missing values
  const missingValues = displaySummary.missing_values || {};
  const totalMissing = Object.values(missingValues).reduce((sum: number, val: any) => sum + (val || 0), 0);
  
  // Calculate duplicates
  const duplicates = displaySummary.duplicates || 0;
  
  // Memory usage (in MB)
  const memoryUsage = displaySummary.memory_usage || 0;
  const memoryMB = (memoryUsage / (1024 * 1024)).toFixed(2);

  const stats = [
    {
      label: 'Rows',
      value: rows.toLocaleString(),
      icon: Database,
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
    },
    {
      label: 'Columns',
      value: columns.toLocaleString(),
      icon: Columns,
      color: 'text-green-600',
      bgColor: 'bg-green-50',
    },
    {
      label: 'Missing Values',
      value: totalMissing.toLocaleString(),
      icon: AlertCircle,
      color: 'text-orange-600',
      bgColor: 'bg-orange-50',
    },
    {
      label: 'Duplicates',
      value: duplicates.toLocaleString(),
      icon: Copy,
      color: 'text-purple-600',
      bgColor: 'bg-purple-50',
    },
    {
      label: 'Memory Usage',
      value: `${memoryMB} MB`,
      icon: TrendingUp,
      color: 'text-indigo-600',
      bgColor: 'bg-indigo-50',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-8 bg-white/10 backdrop-blur-md rounded-2xl p-6 border border-white/20 shadow-xl"
    >
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-bold text-white">{title}</h2>
          {isCleaned && (
            <span className="px-3 py-1 bg-green-500/30 text-green-200 rounded-full text-xs font-semibold border border-green-400/50">
              ✓ Cleaned
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {isMultiTable && tableNames && tableNames.length > 1 && (
            <select
              value={selectedTableForSummary}
              onChange={(e) => {
                setSelectedTableForSummary(e.target.value);
                setSelectedTable(e.target.value);
              }}
              className="bg-white/20 text-white border border-white/30 rounded-lg px-4 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-white/50"
            >
              {tableNames.map((name) => (
                <option key={name} value={name} className="text-gray-800">
                  {name}
                </option>
              ))}
            </select>
          )}
          {isCleaned && onReanalyze && (
            <button
              onClick={onReanalyze}
              className="flex items-center gap-2 bg-white/20 hover:bg-white/30 text-white border border-white/30 rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              Re-analyze for cleaning
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {stats.map((stat, index) => {
          const Icon = stat.icon;
          return (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: index * 0.1 }}
              className={`${stat.bgColor} rounded-xl p-4 border-2 border-white/20`}
            >
              <div className="flex items-center gap-3 mb-2">
                <Icon className={`w-6 h-6 ${stat.color}`} />
                <span className="text-sm font-medium text-gray-700">{stat.label}</span>
              </div>
              <p className="text-2xl font-bold text-gray-800">{stat.value}</p>
            </motion.div>
          );
        })}
      </div>

      {/* Additional details */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
        {displaySummary.missing_percentage && Object.keys(displaySummary.missing_percentage).length > 0 && (
          <div className="bg-white/5 rounded-lg p-4 border border-white/10">
            <h3 className="text-sm font-semibold text-white mb-2">Columns with Missing Values</h3>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {Object.entries(displaySummary.missing_percentage)
                .filter(([_, percentage]: [string, any]) => percentage > 0)
                .map(([col, percentage]: [string, any]) => (
                  <div key={col} className="flex justify-between text-sm text-gray-200">
                    <span className="truncate">{col}</span>
                    <span className="text-orange-400 font-semibold">{percentage.toFixed(1)}%</span>
                  </div>
                ))}
            </div>
          </div>
        )}

        {displaySummary.columns && (
          <div className="bg-white/5 rounded-lg p-4 border border-white/10">
            <h3 className="text-sm font-semibold text-white mb-2">Column Types</h3>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {Object.entries(displaySummary.dtypes || {})
                .map(([col, dtype]: [string, any]) => (
                  <div key={col} className="flex justify-between text-sm text-gray-200">
                    <span className="truncate">{col}</span>
                    <span className="text-blue-400 font-mono text-xs">{String(dtype)}</span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
};

