import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { AppTab, CodeInspection, DesignOption, FixDiagnosis, FixForm, FixStep, GenerateFileChange, GenerateForm, GenerateSolution, GenerateStep, GeneratedDesignOption, HistoryFileChange, LearningLevel, Project, QuizOption, ReviewItem, ToastMessage, ToastType } from './types';
import Sidebar from './components/layout/Sidebar';
import Topbar from './components/layout/Topbar';
import NewProjectModal from './components/modals/NewProjectModal';
import ContextModal from './components/modals/ContextModal';
import HciJustificationModal from './components/modals/HciJustificationModal';
import ProjectRequiredNotice from './components/ProjectRequiredNotice';
import HomeView from './features/home/HomeView';
import ProjectView from './features/project/ProjectView';
import HistoryView from './features/project/HistoryView';
import GenerateFeatureView from './features/generate/GenerateFeatureView';
import FixErrorView from './features/fix-error/FixErrorView';
import ImproveDesignView from './features/improve-design/ImproveDesignView';
import LearnConceptView from './features/learn/LearnConceptView';
import ReviewCodeView from './features/review-code/ReviewCodeView';
import { applyProjectFileUpdate, normalizeHtmlDocument } from './utils/projectFiles';
import { getChangedLineIndexes } from './utils/codeDiff';
import { shortTextSummary } from './utils/textSummary';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const projectContext = projects.find((project) => project.id === activeProjectId) ?? null;
  const [selectedProjectFile, setSelectedProjectFile] = useState<string | null>(null);
  const closeProjectFile = useCallback(() => {
    if (selectedProjectFile) {
      setProjects((currentProjects) => currentProjects.map((project) => {
        if (project.id !== activeProjectId) return project;
        const changedLines = { ...(project.changedLines ?? {}) };
        delete changedLines[selectedProjectFile];
        return { ...project, changedLines };
      }));
    }
    setSelectedProjectFile(null);
  }, [activeProjectId, selectedProjectFile]);
  useEffect(() => {
    if (!selectedProjectFile) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeProjectFile();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [closeProjectFile, selectedProjectFile]);
  const setProjectContext = (updatedContext: Project) => {
    if (!activeProjectId) return;
    setProjects((currentProjects) => currentProjects.map((project) => {
      if (project.id !== activeProjectId) return project;

      const fileContents = { ...updatedContext.fileContents };
      if (typeof fileContents['index.html'] === 'string' && fileContents['index.html'] !== project.fileContents['index.html']) {
        fileContents['index.html'] = normalizeHtmlDocument(fileContents['index.html']);
      }
      const changedFiles = Object.keys(fileContents).filter((fileName) => (
        project.fileContents[fileName] !== fileContents[fileName]
      ));
      const unreadChanges = new Set([...(project.unreadChanges ?? []), ...changedFiles]);
      const changedLines = { ...(project.changedLines ?? {}) };
      changedFiles.forEach((fileName) => {
        changedLines[fileName] = getChangedLineIndexes(
          project.fileContents[fileName] ?? '',
          fileContents[fileName] ?? ''
        );
      });
      return {
        ...updatedContext,
        id: activeProjectId,
        files: Array.from(new Set([...updatedContext.files, ...Object.keys(fileContents)])),
        fileContents,
        unreadChanges: Array.from(unreadChanges),
        changedLines
      };
    }));
  };
  const [toastMessage, setToastMessage] = useState<ToastMessage | null>(null);
  const [isContextModalOpen, setIsContextModalOpen] = useState(false);
  const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);
  const [isCreateProjectModalOpen, setIsCreateProjectModalOpen] = useState(false);
  const [isHciModalOpen, setIsHciModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingText, setLoadingText] = useState("Analizando solicitud...");

  // Task-specific persistence states
  const [generateStep, setGenerateStep] = useState<GenerateStep>('form'); // Three stages: form, confirm, result
  const [generateSolution, setGenerateSolution] = useState<GenerateSolution | null>(null);
  const [isGeneratingSolution, setIsGeneratingSolution] = useState(false);
  const [generateForm, setGenerateForm] = useState<GenerateForm>({
    objective: "",
    location: "",
    constraints: "",
    explanationLevel: "",
    additionalDetails: "",
    directMode: true,
    directRequest: "",
    requestDraft: ""
  });

  const [fixStep, setFixStep] = useState<FixStep>('form'); // 'form', 'result', 'diff'
  const [fixDiagnosis, setFixDiagnosis] = useState<FixDiagnosis | null>(null);
  const [isAnalyzingFix, setIsAnalyzingFix] = useState(false);
  const [fixForm, setFixForm] = useState<FixForm>({
    problem: "",
    expected: "",
    actual: "",
    code: "",
    errorMessage: ""
  });

  const [designOption, setDesignOption] = useState<DesignOption>(null);
  const [designOptions, setDesignOptions] = useState<GeneratedDesignOption[]>([]);
  const [designAnalyzed, setDesignAnalyzed] = useState(false);
  const [designConfirmed, setDesignConfirmed] = useState(false);
  const [learnLevel, setLearnLevel] = useState<LearningLevel>('visto_no_entiendo');
  const [quizAnswer, setQuizAnswer] = useState<QuizOption | null>(null);
  const [selectedReviewItem, setSelectedReviewItem] = useState<ReviewItem | null>(null);

  // Selected code interaction tooltip
  const [codeInspection, setCodeInspection] = useState<CodeInspection | null>(null);

  // Toast notification timer helper
  const showToast = (text: string, type: ToastType = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const resetDesignFlow = () => {
    setDesignOption(null);
    setDesignOptions([]);
    setDesignAnalyzed(false);
    setDesignConfirmed(false);
  };

  // Simulated Async AI Response wrapper
  const triggerSimulatedAi = (onComplete: () => void, text = "CODE JR procesando solicitud...") => {
    setLoadingText(text);
    setIsLoading(true);
    setTimeout(() => {
      setIsLoading(false);
      onComplete();
    }, 900);
  };

  const selectProject = (project: Project) => {
    closeProjectFile();
    resetDesignFlow();
    setActiveProjectId(project.id);
    setIsProjectDropdownOpen(false);
    showToast(`✓ Proyecto '${project.name}' seleccionado.`);
  };

  const createProject = (newProject: Project) => {
    closeProjectFile();
    resetDesignFlow();
    setProjects((currentProjects) => [...currentProjects, newProject]);
    setActiveProjectId(newProject.id);
    setIsCreateProjectModalOpen(false);
    setActiveTab('project');
    showToast(`✓ Proyecto '${newProject.name}' creado y seleccionado`);
  };

  const applyProjectCode = (changes: GenerateFileChange[], intention: string) => {
    if (!activeProjectId) {
      showToast('Crea un proyecto antes de aplicar cambios.', 'error');
      return;
    }
    setProjects((currentProjects) => currentProjects.map((project) => {
      if (project.id !== activeProjectId) return project;

      const fileContents = { ...project.fileContents };
      const updatedFiles = new Set(project.files);
      const unreadChanges = new Set(project.unreadChanges ?? []);
      const changedLines = { ...(project.changedLines ?? {}) };
      const changedFileNames: string[] = [];
      const historyFiles: HistoryFileChange[] = [];
      for (const change of changes) {
        const currentContent = fileContents[change.fileName] ?? '';
        const updatedContent = applyProjectFileUpdate(change.fileName, currentContent, change.code);
        if (updatedContent === currentContent) continue;
        fileContents[change.fileName] = updatedContent;
        changedLines[change.fileName] = getChangedLineIndexes(currentContent, updatedContent);
        updatedFiles.add(change.fileName);
        unreadChanges.add(change.fileName);
        changedFileNames.push(change.fileName);
        historyFiles.push({
          fileName: change.fileName,
          explanation: change.explanation,
          previousCode: currentContent,
          code: updatedContent
        });
      }

      if (!changedFileNames.length) return project;
      const nextHistoryStep = Math.max(0, ...project.history.map((item) => item.step)) + 1;
      const shortIntention = shortTextSummary(intention) || 'Nueva funcionalidad';
      return {
        ...project,
        files: Array.from(updatedFiles),
        fileContents,
        unreadChanges: Array.from(unreadChanges),
        changedLines,
        currentTask: shortIntention,
        history: [
          ...project.history,
          {
            step: nextHistoryStep,
            title: shortIntention,
            date: 'Ahora',
            status: 'Completado',
            details: {
              intention,
              explanation: historyFiles.map((file) => file.fileName + ': ' + file.explanation).join('\n\n'),
              files: historyFiles
            }
          }
        ]
      };
    }));
    showToast('✓ Código integrado correctamente en ' + changes.map(({ fileName }) => fileName).join(', '));
  };

  const applyProjectCorrection = (projectId: string, fileName: string, currentCode: string, proposedCode: string, details: { intention: string; explanation: string }) => {
    const targetProject = projects.find((project) => project.id === projectId);
    if (!targetProject) {
      showToast('No se encontró el proyecto que se analizó.', 'error');
      return;
    }

    const currentContent = targetProject.fileContents[fileName] ?? '';
    if (!currentCode.trim() || !currentContent.includes(currentCode)) {
      showToast(`No se encontró el fragmento original en ${fileName}; no se aplicaron cambios.`, 'error');
      return;
    }

    setProjects((currentProjects) => currentProjects.map((project) => {
      if (project.id !== projectId) return project;

      const fileContent = project.fileContents[fileName] ?? '';
      if (!fileContent.includes(currentCode)) return project;

      const nextHistoryStep = Math.max(0, ...project.history.map((item) => item.step)) + 1;
      const updatedContent = applyProjectFileUpdate(fileName, fileContent, proposedCode, currentCode);
      const shortIntention = shortTextSummary(details.intention) || 'Corrección aplicada';
      return {
        ...project,
        currentTask: shortIntention,
        files: project.files.includes(fileName) ? project.files : [...project.files, fileName],
        fileContents: {
          ...project.fileContents,
          [fileName]: updatedContent
        },
        unreadChanges: Array.from(new Set([...(project.unreadChanges ?? []), fileName])),
        changedLines: {
          ...(project.changedLines ?? {}),
          [fileName]: getChangedLineIndexes(fileContent, updatedContent)
        },
        history: [
          ...project.history,
          {
            step: nextHistoryStep,
            title: shortIntention,
            date: 'Ahora',
            status: 'Completado',
            details: {
              intention: details.intention,
              explanation: details.explanation,
              files: [{ fileName, explanation: details.explanation, previousCode: currentCode, code: proposedCode }]
            }
          }
        ]
      };
    }));
    showToast(`✓ Corrección aplicada en ${fileName} y registrada en el historial.`);
  };

  const openProjectFile = (fileName: string) => {
    setSelectedProjectFile(fileName);
    setProjects((currentProjects) => currentProjects.map((project) => project.id === activeProjectId
      ? { ...project, unreadChanges: (project.unreadChanges ?? []).filter((name) => name !== fileName) }
      : project));
  };

  return (
    <div className="flex h-screen bg-slate-100 text-slate-800 font-sans overflow-hidden">
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} projectContext={projectContext} onOpenProjectFile={openProjectFile} onCreateProject={() => setIsCreateProjectModalOpen(true)} />
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 overflow-hidden">
        <Topbar projectContext={projectContext} projects={projects} activeProjectId={activeProjectId} isProjectDropdownOpen={isProjectDropdownOpen} setIsProjectDropdownOpen={setIsProjectDropdownOpen} setIsCreateProjectModalOpen={setIsCreateProjectModalOpen} selectProject={selectProject} setIsContextModalOpen={setIsContextModalOpen} />
        <main className="flex-1 overflow-y-auto p-6 relative">
          {/* SIMULATED LOADING OVERLAY */}
          {isLoading && (
            <div className="absolute inset-0 bg-white/80 backdrop-blur-sm z-30 flex flex-col items-center justify-center space-y-3">
              <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
              <p className="font-semibold text-slate-800 text-sm tracking-wide">{loadingText}</p>
              <p className="text-xs text-slate-500">Analizando contexto y adaptando la solución para desarrollador junior...</p>
            </div>
          )}

          {/* PAGE SWITCHING */}
          {activeTab === 'home' && (
            <HomeView 
              setActiveTab={setActiveTab} 
              projectContext={projectContext}
              onCreateProject={() => setIsCreateProjectModalOpen(true)}
            />
          )}

          {!projectContext && activeTab !== 'home' && (
            <ProjectRequiredNotice onCreateProject={() => setIsCreateProjectModalOpen(true)} />
          )}

          {projectContext && activeTab === 'project' && (
            <ProjectView 
              projectContext={projectContext}
              setProjectContext={setProjectContext}
              showToast={showToast}
              onNewProject={() => setIsCreateProjectModalOpen(true)}
            />
          )}

          {projectContext && activeTab === 'generate' && (
            <GenerateFeatureView 
              projectContext={projectContext}
              step={generateStep}
              setStep={setGenerateStep}
              form={generateForm}
              setForm={setGenerateForm}
              solution={generateSolution}
              setSolution={setGenerateSolution}
              isGenerating={isGeneratingSolution}
              setIsGenerating={setIsGeneratingSolution}
              showToast={showToast}
              applyProjectCode={applyProjectCode}
              codeInspection={codeInspection}
              setCodeInspection={setCodeInspection}
            />
          )}

          {projectContext && activeTab === 'fix' && (
            <FixErrorView 
              projectContext={projectContext}
              step={fixStep}
              setStep={setFixStep}
              form={fixForm}
              setForm={setFixForm}
              diagnosis={fixDiagnosis}
              setDiagnosis={setFixDiagnosis}
              isAnalyzing={isAnalyzingFix}
              setIsAnalyzing={setIsAnalyzingFix}
              showToast={showToast}
              applyProjectCorrection={applyProjectCorrection}
            />
          )}

          {projectContext && activeTab === 'design' && (
            <ImproveDesignView 
              projectContext={projectContext}
              setProjectContext={setProjectContext}
              setActiveTab={setActiveTab}
              selectedOption={designOption}
              setSelectedOption={setDesignOption}
              options={designOptions}
              setOptions={setDesignOptions}
              analyzed={designAnalyzed}
              setAnalyzed={setDesignAnalyzed}
              confirmed={designConfirmed}
              setConfirmed={setDesignConfirmed}
              showToast={showToast}
            />
          )}

          {projectContext && activeTab === 'learn' && (
            <LearnConceptView 
              projectContext={projectContext}
              level={learnLevel}
              setLevel={setLearnLevel}
              quizAnswer={quizAnswer}
              setQuizAnswer={setQuizAnswer}
              showToast={showToast}
            />
          )}

          {projectContext && activeTab === 'review' && (
            <ReviewCodeView 
              selectedItem={selectedReviewItem}
              setSelectedItem={setSelectedReviewItem}
              triggerAi={triggerSimulatedAi}
              showToast={showToast}
            />
          )}

          {projectContext && activeTab === 'history' && (
            <HistoryView 
              projectContext={projectContext}
              showToast={showToast}
            />
          )}
        </main>
      </div>
      {selectedProjectFile && projectContext && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-6 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeProjectFile(); }}
        >
          <div role="dialog" aria-modal="true" aria-label={selectedProjectFile} className="max-h-[85vh] w-full max-w-5xl overflow-auto rounded-xl border border-slate-700 bg-slate-950 p-5 shadow-2xl">
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-100"><code>{(projectContext.fileContents[selectedProjectFile] ?? '').split('\n').map((line, index) => (
              <span key={index} className={(projectContext.changedLines?.[selectedProjectFile]?.includes(index) ?? false)
                ? 'block border-l-2 border-green-400 bg-green-500/20 pl-2 text-green-200'
                : 'block pl-2'}>{line || ' '}</span>
            ))}</code></pre>
          </div>
        </div>
      )}
      {/* SYSTEM TOAST FEEDBACK NOTIFICATION                   */}
      {/* ---------------------------------------------------- */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 animate-bounce-short">
          <div className={`flex items-center space-x-2.5 px-4 py-3 rounded-xl shadow-xl text-white font-medium text-sm border ${
            toastMessage.type === 'error' ? 'bg-rose-600 border-rose-500' : 'bg-slate-900 border-slate-700'
          }`}>
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <span>{toastMessage.text}</span>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------- */}
      {/* CONTEXT MODAL: "LO QUE CODE JR RECUERDA"             */}
      {/* ---------------------------------------------------- */}
      {isContextModalOpen && projectContext && (
        <ContextModal 
          projectContext={projectContext}
          setProjectContext={setProjectContext}
          onClose={() => setIsContextModalOpen(false)}
          showToast={showToast}
        />
      )}

      {isCreateProjectModalOpen && (
        <NewProjectModal
          onClose={() => setIsCreateProjectModalOpen(false)}
          onCreate={createProject}
        />
      )}

      {/* ---------------------------------------------------- */}
      {/* RESEARCH / HCI PAPER DESIGN JUSTIFICATION MODAL      */}
      {/* ---------------------------------------------------- */}
      {isHciModalOpen && (
        <HciJustificationModal 
          onClose={() => setIsHciModalOpen(false)} 
        />
      )}

    </div>
  );
}
