import React from 'react';
import { WorkflowBox } from './WorkflowBox';
import { useStore } from '../store/useStore';
import { UploadModal } from './UploadModal';
import { ModelingModal } from './ModelingModal';
import { CleaningModal } from './CleaningModal';
import { DashboardView } from './DashboardView';
import { ReportView } from './ReportView';
import { DataSummary } from './DataSummary';
import toast from 'react-hot-toast';

export const Workflow: React.FC = () => {
  const { steps, currentStep, setCurrentStep, dashboard, dataSummary, cleanedDataSummary, tablesData, cleanedTablesData, isMultiTable, selectedTable } = useStore();

  const handleBoxClick = (index: number) => {
    // If clicking the same box that's already open, close it
    if (currentStep === index) {
      setCurrentStep(-1);
      return;
    }
    
    // Don't allow clicking on skipped steps (they're informational only)
    if (steps[index].status === 'skipped') {
      toast.info(`${steps[index].name} was skipped (not needed for this workflow)`);
      return;
    }
    
    // Always allow clicking on the first step (upload)
    // For other steps, allow if previous is completed/skipped or if it's the current step
    const prevStepDone = index === 0 || 
      steps[index - 1].status === 'completed' || 
      steps[index - 1].status === 'skipped';
    
    if (prevStepDone || index === currentStep) {
      setCurrentStep(index);
    } else {
      // Show toast message instead of alert
      toast.error(`Please complete ${steps[index - 1].name} first`);
    }
  };

  // Show dashboard view when dashboard box is clicked (step 3)
  if (currentStep === 3) {
    return <DashboardView />;
  }

  // Show report view when report box is clicked (step 4)
  if (currentStep === 4) {
    return <ReportView />;
  }
  
  // If dashboard is completed but user is not on dashboard step, show workflow
  // (This allows going back from completed dashboard)

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-600 via-blue-600 to-indigo-700 p-8">
      <div className="max-w-7xl mx-auto">
        <div className="text-center mb-12">
          <h1 className="text-5xl font-bold text-white mb-4">BI Agent Pipeline</h1>
          <p className="text-xl text-blue-100">Transform your data into actionable insights</p>
        </div>

        <div className="flex items-center justify-center gap-8 mb-12 flex-wrap">
          {steps.map((step, index) => (
            <React.Fragment key={step.id}>
              <WorkflowBox
                step={step}
                index={index}
                onClick={() => handleBoxClick(index)}
                isActive={index === currentStep}
              />
            </React.Fragment>
          ))}
        </div>

        {/* Original Data Summary - Show after upload */}
        {steps[0].status === 'completed' && (dataSummary || tablesData) && (
          <DataSummary 
            summary={dataSummary} 
            isMultiTable={isMultiTable}
            tableName={selectedTable || undefined}
            tablesData={tablesData || undefined}
            title="Original Data Summary"
          />
        )}

        {/* Cleaned Data Summary - Show after cleaning */}
        {steps[2].status === 'completed' && (cleanedDataSummary || cleanedTablesData) && (
          <DataSummary 
            summary={cleanedDataSummary} 
            isMultiTable={isMultiTable}
            tableName={selectedTable || undefined}
            tablesData={cleanedTablesData || undefined}
            title="Cleaned Data Summary"
            isCleaned={true}
          />
        )}

        {/* Modals */}
        <UploadModal />
        <ModelingModal />
        <CleaningModal />
      </div>
    </div>
  );
};

