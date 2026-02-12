import { create } from 'zustand';

export interface PipelineStep {
  id: string;
  name: string;
  status: 'pending' | 'in_progress' | 'completed' | 'error' | 'skipped';
  data?: any;
}

export interface AppState {
  sessionId: string | null;
  steps: PipelineStep[];
  currentStep: number; // -1 means no modal open
  isMultiTable: boolean;
  tableNames: string[];
  selectedTable: string | null;
  joinedTable: any | null;
  dashboard: any | null;
  dataSummary: any | null; // Summary data from upload (single table)
  sampleData: any[] | null; // First 5 rows (single table upload)
  fullTableData: any[] | null; // Full dataset when user clicks "Load all data"
  tablesData: Record<string, any> | null; // Tables data with summaries + sample_data (multi-table)
  cleanedDataSummary: any | null; // Summary of clean data
  cleanedTablesData: Record<string, any> | null; // Tables data of clean tables
  reportSections: any[] | null; // Cached report sections
  reportDashboardKey: string | null; // Key of dashboard this report was generated for
  errorPopupMessage: string | null; // Message for center-screen error popup

  setSessionId: (id: string) => void;
  updateStepStatus: (stepId: string, status: PipelineStep['status'], data?: any) => void;
  setCurrentStep: (step: number) => void;
  setMultiTable: (isMulti: boolean, tables?: string[]) => void;
  setSelectedTable: (table: string) => void;
  setJoinedTable: (table: any) => void;
  setDashboard: (dashboard: any) => void;
  setDataSummary: (summary: any) => void;
  setSampleData: (rows: any[] | null) => void;
  setFullTableData: (rows: any[] | null) => void;
  setCleanedDataSummary: (summary: any) => void;
  setTablesData: (tables: Record<string, any> | null) => void;
  setCleanedTablesData: (tables: Record<string, any> | null) => void;
  setReportCache: (sections: any[], dashboardKey: string) => void;
  clearReportCache: () => void;
  setErrorPopup: (message: string | null) => void;
  reset: () => void;
}

const initialSteps: PipelineStep[] = [
  { id: 'upload', name: 'Data Upload', status: 'pending' },
  { id: 'modeling', name: 'Data Modeling', status: 'pending' },
  { id: 'data_quality', name: 'Data Quality', status: 'pending' },
  { id: 'cleaning', name: 'Data Cleaning', status: 'pending' },
  { id: 'dashboard', name: 'Dashboard', status: 'pending' },
  { id: 'report', name: 'Report', status: 'pending' },
];

export const useStore = create<AppState>((set) => ({
  sessionId: null,
  steps: initialSteps,
  currentStep: -1, // Start with no modal open
  isMultiTable: false,
  tableNames: [],
  selectedTable: null,
  joinedTable: null,
  dashboard: null,
  dataSummary: null,
  sampleData: null,
  fullTableData: null,
  cleanedDataSummary: null,
  tablesData: null,
  cleanedTablesData: null,
  reportSections: null,
  reportDashboardKey: null,
  errorPopupMessage: null,

  setSessionId: (id) => set({ sessionId: id }),

  updateStepStatus: (stepId, status, data) =>
    set((state) => ({
      steps: state.steps.map((step) =>
        step.id === stepId ? { ...step, status, data } : step
      ),
    })),

  setCurrentStep: (step) => set({ currentStep: step }),

  setMultiTable: (isMulti, tables = []) =>
    set({ isMultiTable: isMulti, tableNames: tables }),

  setSelectedTable: (table) => set({ selectedTable: table }),

  setJoinedTable: (table) => set({ joinedTable: table }),

  setDashboard: (dashboard) => set({ dashboard }),

  setDataSummary: (summary) => set({ dataSummary: summary }),
  setSampleData: (rows) => set({ sampleData: rows }),
  setFullTableData: (rows) => set({ fullTableData: rows }),
  setCleanedDataSummary: (summary) => set({ cleanedDataSummary: summary }),
  setTablesData: (tables) => set({ tablesData: tables }),

  setCleanedTablesData: (tables) => set({ cleanedTablesData: tables }),
  setReportCache: (sections, dashboardKey) => set({ reportSections: sections, reportDashboardKey: dashboardKey }),
  clearReportCache: () =>
    set((state) => ({
      reportSections: null,
      reportDashboardKey: null,
      steps: state.steps.map((s) =>
        s.id === 'report' ? { ...s, status: 'pending' as const } : s
      ),
    })),
  setErrorPopup: (message) => set({ errorPopupMessage: message }),

  reset: () =>
    set({
      sessionId: null,
      steps: initialSteps,
      currentStep: -1,
      isMultiTable: false,
      tableNames: [],
      selectedTable: null,
      joinedTable: null,
      dashboard: null,
      dataSummary: null,
      sampleData: null,
      fullTableData: null,
      cleanedDataSummary: null,
      tablesData: null,
      cleanedTablesData: null,
      reportSections: null,
      reportDashboardKey: null,
      errorPopupMessage: null,
    }),
}));

