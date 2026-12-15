import { create } from 'zustand';
import { persist, createJSONStorage, StateStorage } from 'zustand/middleware';
import { get, set, del } from 'idb-keyval';
import type { AuthUser as User, AuthSession as Session } from '../lib/auth';

const idbStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    return (await get(name)) || null;
  },
  setItem: async (name: string, value: string): Promise<void> => {
    await set(name, value);
  },
  removeItem: async (name: string): Promise<void> => {
    await del(name);
  },
};

export type DataLabTab = 'connectors' | 'agent' | 'blueprints' | 'runs' | 'resources';

export interface Workspace {
  id: string;
  name: string;
  personal: boolean;
  role: 'owner' | 'editor' | 'viewer';
  plan: 'free' | 'pro' | 'agency';
  plan_label: string;
  limits: Record<string, any>;
  subscription_status: string | null;
  current_period_end: string | null;
  brand: { name: string; accent: string; logo_url: string };
}

export interface PipelineStep {
  id: string;
  name: string;
  status: 'pending' | 'in_progress' | 'completed' | 'error' | 'skipped' | 'review';
  result?: any;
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
  dataDictionary: { overall_description: string; column_descriptions: Record<string, string> } | null;
  tablesData: Record<string, any> | null; // Tables data with summaries + sample_data (multi-table)
  cleanedDataSummary: any | null;
  cleanedTablesData: Record<string, any> | null;
  appliedCleaningOperations: Record<string, any[]>; // Persist applied cleaning history per table
  reportSections: any | null; // Cached report (full object)
  reportDashboardKey: string | null; // Key of dashboard this report was generated for
  errorPopupMessage: string | null; // Message for center-screen error popup

  modelingNodes: any[]; // Persist nodes
  modelingEdges: any[]; // Persist edges
  modelSchema: { fact_tables: string[], dimension_tables: string[], reasoning: string } | null;
  autoModelingStatus: 'idle' | 'analyzing' | 'completed' | 'error';
  setAutoModelingStatus: (status: 'idle' | 'analyzing' | 'completed' | 'error') => void;

  tcdSuggestions: any[];
  setTcdSuggestions: (suggestions: any[]) => void;
  generatedTcds: any[];
  setGeneratedTcds: (tcds: any[]) => void;

  dashboards: Record<string, any>; // Persist dashboards per table
  reports: Record<string, any>; // Persist reports per table
  dataQualityResults: Record<string, any>; // Persist data quality per table

  setSessionId: (id: string) => void;
  updateStepStatus: (stepId: string, status: PipelineStep['status'], data?: any) => void;
  setCurrentStep: (step: number) => void;
  setMultiTable: (isMulti: boolean, tables?: string[]) => void;
  addTable: (tableName: string) => void; // Add a new table (e.g. from join)
  addTableData: (tableName: string, data: any) => void; // Update/Add data for a table (summary, sample, etc)
  setSelectedTable: (table: string) => void;
  setJoinedTable: (table: any) => void;
  setDashboard: (dashboard: any, tableName?: string) => void;
  setDataSummary: (summary: any) => void;
  setSampleData: (rows: any[] | null) => void;
  setFullTableData: (rows: any[] | null) => void;
  setDataDictionary: (dict: { overall_description: string; column_descriptions: Record<string, string> } | null) => void;
  setCleanedDataSummary: (summary: any) => void;
  setTablesData: (tables: Record<string, any> | null) => void;
  setCleanedTablesData: (tables: Record<string, any> | null) => void;
  addAppliedCleaningOperations: (operations: any[], tableName?: string) => void;
  setReportCache: (report: any, dashboardKey: string, tableName?: string) => void;
  setDataQualityResult: (data: any, tableName?: string) => void;
  user: User | null;
  session: Session | null;
  setUser: (user: User | null) => void;
  setSession: (session: Session | null) => void;
  clearReportCache: () => void;
  setModelingNodes: (nodes: any[]) => void;
  setModelingEdges: (edges: any[]) => void;
  setModelSchema: (schema: { fact_tables: string[], dimension_tables: string[], reasoning: string } | null) => void;
  setErrorPopup: (message: string | null) => void;
  reset: () => void;

  // Global UI States
  // Global Modals
  isSaveModalOpen: boolean;
  setIsSaveModalOpen: (isOpen: boolean) => void;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (isOpen: boolean) => void;
  isDictionaryModalOpen: boolean;
  setIsDictionaryModalOpen: (isOpen: boolean) => void;

  // Upload Overwrite Auto-Continue
  resumeUploadCallback: (() => void) | null;
  setResumeUploadCallback: (cb: (() => void) | null) => void;

  // Agent Power Intro
  hasSeenAgentPowerIntro: boolean;
  setHasSeenAgentPowerIntro: (seen: boolean) => void;

  // --- Project Gallery Additions ---
  currentView: 'workflow' | 'gallery' | 'settings' | 'datalab';
  setCurrentView: (view: 'workflow' | 'gallery' | 'settings' | 'datalab') => void;
  dataLabTab: DataLabTab;
  openDataLab: (tab?: DataLabTab) => void;
  settingsTab: string;
  openSettings: (tab?: string) => void;
  /** Live data source the current project is connected to (refreshable). */
  dataSourceId: string | null;
  setDataSourceId: (id: string | null) => void;
  /** Industry template the project started from (guides the AI). */
  templateId: string | null;
  setTemplateId: (id: string | null) => void;
  lastRefreshedAt: string | null;
  /** Active workspace (sent as X-Workspace-Id) and the user's workspaces. */
  workspaceId: string | null;
  workspaces: Workspace[];
  setWorkspaces: (list: Workspace[]) => void;
  setWorkspaceId: (id: string | null) => void;
  currentProjectId: string | null;
  setCurrentProjectId: (id: string | null) => void;
  currentProjectName: string | null;
  setCurrentProjectName: (name: string | null) => void;
  /** Bumped after a project is saved or deleted so project lists refetch. */
  projectsVersion: number;
  bumpProjects: () => void;
  /** Mobile navigation drawer (not persisted). */
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  serializeState: () => Record<string, any>;
  restoreState: (savedState: Record<string, any>, projectId?: string, projectName?: string) => void;
  language: string;
  setLanguage: (lang: string) => void;
}

const initialSteps: PipelineStep[] = [
  { id: 'upload', name: 'Data Upload', status: 'pending' },
  { id: 'modeling', name: 'Data Modeling', status: 'pending' },
  { id: 'data_quality', name: 'Data Quality', status: 'pending' },
  { id: 'cleaning', name: 'Data Cleaning', status: 'pending' },
  { id: 'tcd', name: 'Pivot Tables', status: 'pending' },
  { id: 'dashboard', name: 'Dashboard', status: 'pending' },
  { id: 'report', name: 'Report', status: 'pending' },
];

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      sessionId: null,
      steps: initialSteps,
      currentStep: -1, // Start with no modal open
      isMultiTable: false,
      tableNames: [],
      selectedTable: null,
      joinedTable: null,
      // Default object states
      dashboard: null,
      dataSummary: null,
      sampleData: null,
      fullTableData: null,
      dataDictionary: null,
      cleanedDataSummary: null,
      tablesData: null,
      cleanedTablesData: null,
      appliedCleaningOperations: {},
      reportSections: null,
      reportDashboardKey: null,
      errorPopupMessage: null,
      modelingNodes: [],
      modelingEdges: [],
      modelSchema: null,
      dashboards: {},
      reports: {},
      dataQualityResults: {},
      autoModelingStatus: 'idle',
      user: null,
      session: null,

      tcdSuggestions: [],
      generatedTcds: [],

      currentView: 'workflow',
      settingsTab: 'workspace',
      dataLabTab: 'connectors',
      dataSourceId: null,
      templateId: null,
      lastRefreshedAt: null,
      workspaceId: null,
      workspaces: [],
      currentProjectId: null,
      currentProjectName: null,
      projectsVersion: 0,
      mobileNavOpen: false,
      isSaveModalOpen: false,
      isAuthModalOpen: false,
      isDictionaryModalOpen: false,
      resumeUploadCallback: null,
      hasSeenAgentPowerIntro: false,

      setIsSaveModalOpen: (isOpen) => set({ isSaveModalOpen: isOpen }),
      setIsAuthModalOpen: (isOpen) => set({ isAuthModalOpen: isOpen }),
      setIsDictionaryModalOpen: (isOpen) => set({ isDictionaryModalOpen: isOpen }),
      setResumeUploadCallback: (cb) => set({ resumeUploadCallback: cb }),
      setHasSeenAgentPowerIntro: (seen) => set({ hasSeenAgentPowerIntro: seen }),
      setCurrentView: (view) => set({ currentView: view }),
      openDataLab: (tab) => set((s) => ({ currentView: 'datalab', dataLabTab: tab || s.dataLabTab, mobileNavOpen: false })),
      openSettings: (tab) => set((s) => ({ currentView: 'settings', settingsTab: tab || s.settingsTab, mobileNavOpen: false })),
      setDataSourceId: (id) => set({ dataSourceId: id }),
      setTemplateId: (id) => set({ templateId: id }),
      setWorkspaces: (list) => set({ workspaces: list }),
      setWorkspaceId: (id) => set({ workspaceId: id }),
      setCurrentProjectId: (id) => set({ currentProjectId: id }),
      setCurrentProjectName: (name) => set({ currentProjectName: name }),
      bumpProjects: () => set((s) => ({ projectsVersion: s.projectsVersion + 1 })),
      setMobileNavOpen: (open) => set({ mobileNavOpen: open }),

      language: 'en',
      setLanguage: (lang) => set({ language: lang }),

      serializeState: () => {
        const state = get();
        // Return all metadata, arrays, UI states, and config objects
        // Explicitly EXCLUDE huge raw data blocks to save space.
        return {
          steps: state.steps,
          currentStep: state.currentStep,
          isMultiTable: state.isMultiTable,
          tableNames: state.tableNames,
          selectedTable: state.selectedTable,
          modelingNodes: state.modelingNodes,
          modelingEdges: state.modelingEdges,
          modelSchema: state.modelSchema,
          dashboards: state.dashboards,
          reports: state.reports,
          dataQualityResults: state.dataQualityResults,
          autoModelingStatus: state.autoModelingStatus,
          tcdSuggestions: state.tcdSuggestions,
          generatedTcds: state.generatedTcds,
          appliedCleaningOperations: state.appliedCleaningOperations,
          currentProjectId: state.currentProjectId,
          dataSourceId: state.dataSourceId,
          templateId: state.templateId,
          lastRefreshedAt: state.lastRefreshedAt,
          dataSummary: state.dataSummary,
          dataDictionary: state.dataDictionary,
          language: state.language,
        };
      },

      restoreState: (savedState, projectId, projectName) =>
        set((state) => ({
          ...state,
          ...savedState, // Inject saved configurations
          currentView: 'workflow', // Jump to workspace
          currentProjectId: projectId || null, // Set project ID from argument
          currentProjectName: projectName || null,
          currentStep: -1, // Always land on the project home
          sessionId: null, // the project's data is reloaded from its server-side snapshot
          dataSourceId: savedState.dataSourceId || null,
          templateId: savedState.templateId || null,
          lastRefreshedAt: savedState.lastRefreshedAt || null,
          // Clear data arrays during a load, so it prompts user to 'load data' when necessary
          sampleData: null,
          fullTableData: null,
          tablesData: null,
          cleanedTablesData: null,
          cleanedDataSummary: null,
          appliedCleaningOperations: savedState.appliedCleaningOperations || {},
          language: savedState.language || 'en',
        })),

      setAutoModelingStatus: (status) => set({ autoModelingStatus: status }),
      setTcdSuggestions: (suggestions) => set({ tcdSuggestions: suggestions }),
      setGeneratedTcds: (tcds) => set({ generatedTcds: tcds }),
      setUser: (user) => set({ user }),
      setSession: (session) => set({ session }),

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

      addTable: (tableName) =>
        set((state) => {
          if (state.tableNames.includes(tableName)) return state;
          return { tableNames: [...state.tableNames, tableName] };
        }),

      addTableData: (tableName, data) =>
        set((state) => ({
          tablesData: {
            ...state.tablesData,
            [tableName]: data,
          },
        })),

      setSelectedTable: (table) => set({ selectedTable: table }),

      setJoinedTable: (table) => set({ joinedTable: table }),

      setDashboard: (dashboard, tableName) =>
        set((state) => ({
          dashboard,
          dashboards: {
            ...state.dashboards,
            [tableName || state.selectedTable || (state.tableNames[0] || 'default')]: dashboard
          }
        })),

      setDataSummary: (summary) => set({ dataSummary: summary }),
      setSampleData: (rows) => set({ sampleData: rows }),
      setFullTableData: (rows) => set({ fullTableData: rows }),
      setDataDictionary: (dict) => set({ dataDictionary: dict }),
      setCleanedDataSummary: (summary) => set({ cleanedDataSummary: summary }),
      setTablesData: (tables) => set({ tablesData: tables }),

      setCleanedTablesData: (tables) => set({ cleanedTablesData: tables }),

      addAppliedCleaningOperations: (operations, tableName) => set((state) => {
        const key = tableName || 'default';
        const existingOps = state.appliedCleaningOperations[key] || [];
        return {
          appliedCleaningOperations: {
            ...state.appliedCleaningOperations,
            [key]: [...existingOps, ...operations],
          },
        };
      }),

      setReportCache: (report, dashboardKey, tableName) =>
        set((state) => ({
          reportSections: report, // Reusing this field name or update types elsewhere? Better to keep 'reportSections' as 'any' for now or rename.
          // Actually 'reportSections' in AppState interface (line 25) is `any[] | null`. Let's assume we can cast or change it.
          // Wait, the interface AppState has `reportSections: any[] | null`.
          // I should update line 25 too.
          reportDashboardKey: dashboardKey,
          reports: {
            ...state.reports,
            [tableName || state.selectedTable || (state.tableNames[0] || 'default')]: report
          }
        })),

      setDataQualityResult: (data, tableName) =>
        set((state) => ({
          dataQualityResults: {
            ...state.dataQualityResults,
            [tableName || state.selectedTable || (state.tableNames[0] || 'default')]: data
          }
        })),

      clearReportCache: () =>
        set((state) => ({
          reportSections: null,
          reportDashboardKey: null,
          steps: state.steps.map((s) =>
            s.id === 'report' ? { ...s, status: 'pending' as const } : s
          ),
        })),
      setModelingNodes: (nodes) => set({ modelingNodes: nodes }),
      setModelingEdges: (edges) => set({ modelingEdges: edges }),
      setModelSchema: (schema) => set({ modelSchema: schema }),
      setErrorPopup: (message) => set({ errorPopupMessage: message }),

      reset: () =>
        set((state) => ({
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
          dataDictionary: null,
          cleanedDataSummary: null,
          tablesData: null,
          cleanedTablesData: null,
          appliedCleaningOperations: {},
          reportSections: null,
          reportDashboardKey: null,
          errorPopupMessage: null,
          modelingNodes: [],
          modelingEdges: [],
          dashboards: {},
          reports: {},
          dataQualityResults: {},
          autoModelingStatus: 'idle',
          tcdSuggestions: [],
          generatedTcds: [],
          currentView: 'workflow',
          currentProjectId: null,
          currentProjectName: null,
          dataSourceId: null,
          templateId: null,
          lastRefreshedAt: null,
          mobileNavOpen: false,
          isSaveModalOpen: false,
          isAuthModalOpen: false,
          isDictionaryModalOpen: false,
          resumeUploadCallback: null,
          hasSeenAgentPowerIntro: state.hasSeenAgentPowerIntro, // explicitly preserve
          language: state.language, // preserve language on reset
        })),
    }),
    {
      name: 'bi-agent-storage',
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => {
        // Exclude ephemeral UI states or Auth objects that Supabase handles independently
        const { user, session, workspaces, errorPopupMessage, autoModelingStatus, isSaveModalOpen, isAuthModalOpen, isDictionaryModalOpen, resumeUploadCallback, mobileNavOpen, projectsVersion, ...persistedState } = state;
        return persistedState;
      },
    }
  )
);
