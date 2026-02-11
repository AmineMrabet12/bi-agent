import React, { useState } from 'react';
import { Modal } from './Modal';
import { RefreshCw, Wrench, CheckCircle2, Send, Loader2 } from 'lucide-react';
import { chartAction } from '../services/api';
import { useStore } from '../store/useStore';
import toast from 'react-hot-toast';

interface ChartActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  chartIndex: number;
  chartTitle: string;
  sessionId: string | null;
  tableName?: string;
  onChartUpdated: (newChart: any) => void;
}

export const ChartActionModal: React.FC<ChartActionModalProps> = ({
  isOpen,
  onClose,
  chartIndex,
  chartTitle,
  sessionId,
  tableName,
  onChartUpdated,
}) => {
  const { setErrorPopup } = useStore();
  const [userRequest, setUserRequest] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAction = async (action: 'regenerate' | 'fix' | 'verify' | 'custom') => {
    if (!sessionId) {
      setErrorPopup('No session found.');
      return;
    }
    const request = action === 'custom' ? userRequest : undefined;
    if (action === 'custom' && !userRequest.trim()) {
      setErrorPopup('Please enter your request.');
      return;
    }
    setLoading(true);
    try {
      const result = await chartAction(sessionId, chartIndex, action, request, tableName);
      const newChart = result.chart;
      if (newChart) {
        onChartUpdated(newChart);
        toast.success('Chart updated successfully!');
        setUserRequest('');
        onClose();
      } else {
        setErrorPopup('No chart returned.');
      }
    } catch (error: any) {
      const msg = error.response?.data?.detail || error.message || 'Action failed';
      setErrorPopup(typeof msg === 'string' ? msg : 'Action failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Chart: ${chartTitle}`} size="md">
      <div className="space-y-4 text-gray-800">
        <p className="text-sm text-gray-600">
          Ask for something specific, regenerate this chart, fix it, or verify it.
        </p>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Your request (optional for buttons)</label>
          <textarea
            value={userRequest}
            onChange={(e) => setUserRequest(e.target.value)}
            placeholder="e.g. Show only top 10 categories, use a different color scheme, add a trend line..."
            className="w-full p-3 border border-gray-300 rounded-lg resize-none"
            rows={3}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => handleAction('regenerate')}
            disabled={loading}
            className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Regenerate
          </button>
          <button
            onClick={() => handleAction('fix')}
            disabled={loading}
            className="flex items-center gap-2 bg-amber-600 text-white px-4 py-2 rounded-lg hover:bg-amber-700 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
            Fix
          </button>
          <button
            onClick={() => handleAction('verify')}
            disabled={loading}
            className="flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            Verify
          </button>
          <button
            onClick={() => handleAction('custom')}
            disabled={loading || !userRequest.trim()}
            className="flex items-center gap-2 bg-purple-600 text-white px-4 py-2 rounded-lg hover:bg-purple-700 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Submit request
          </button>
        </div>
      </div>
    </Modal>
  );
};
