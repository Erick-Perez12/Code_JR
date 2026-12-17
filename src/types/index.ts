import type { Dispatch, SetStateAction } from "react";

export type StateSetter<T> = Dispatch<SetStateAction<T>>;

export type AppTab = "home" | "project" | "generate" | "fix" | "design" | "learn" | "review" | "history";
export type GenerateStep = "form" | "confirm" | "result";
export type FixStep = "form" | "result" | "diff";
export type LearningLevel = "no_conozco" | "visto_no_entiendo" | "conozco_basico";
export type DesignOptionKey = "A" | "B" | "C";
export type DesignOption = DesignOptionKey | null;
export type DecisionStatus = "confirmed" | "rejected";
export type ToastType = "success" | "error" | "info";

export interface Decision {
  id: number;
  title: string;
  desc: string;
  status: DecisionStatus;
}

export interface HistoryStep {
  step: number;
  title: string;
  date: string;
  status: string;
  details?: HistoryStepDetails;
}

export interface HistoryFileChange {
  fileName: string;
  explanation: string;
  previousCode: string;
  code: string;
}

export interface HistoryStepDetails {
  intention: string;
  explanation: string;
  files: HistoryFileChange[];
}

export type KnowledgeActionType = 'project' | 'feature' | 'fix' | 'design' | 'concept' | 'review';
export type ConceptExplanationLevel = 'simple' | 'junior' | 'technical';

export interface KnowledgeQuiz {
  question: string;
  options: string[];
  correctIndex: number;
  feedbackExplanation: string;
}

export interface WorkspaceProjectSnapshot {
  files: string[];
  fileContents: Record<string, string>;
  unreadChanges: string[];
  changedLines: Record<string, number[]>;
  changeKinds: Record<string, LineChangeKinds>;
  currentTask: string;
  decisions: Decision[];
  history: HistoryStep[];
}

export interface LineChangeKinds {
  added: number[];
  modified: number[];
}

export interface KnowledgeGraphNode {
  id: string;
  parentId: string | null;
  createdAt: string;
  prompt: string;
  title: string;
  actionType: KnowledgeActionType;
  concept: string;
  understanding: string;
  assumptions: string[];
  actionSummary: string;
  explanation: string;
  conceptExample: string;
  quiz?: KnowledgeQuiz;
  explanationLevel?: ConceptExplanationLevel;
  filesModified: string[];
  proposedFiles: GenerateFileChange[];
  designOptions: GeneratedDesignOption[];
  selectedDesignOption: DesignOptionKey | null;
  committed: boolean;
  sourceSnapshot: WorkspaceProjectSnapshot;
  snapshot: WorkspaceProjectSnapshot;
}

export interface Project {
  id: string;
  name: string;
  objective: string;
  technologies: string[];
  files: string[];
  fileContents: Record<string, string>;
  unreadChanges: string[];
  changedLines: Record<string, number[]>;
  changeKinds?: Record<string, LineChangeKinds>;
  currentTask: string;
  decisions: Decision[];
  history: HistoryStep[];
  knowledgeGraph?: KnowledgeGraphNode[];
  activeKnowledgeNodeId?: string | null;
}

export interface GenerateForm {
  objective: string;
  location: string;
  constraints: string;
  explanationLevel: string;
  additionalDetails: string;
  directMode: boolean;
  directRequest: string;
  requestDraft: string;
}

export interface FixForm {
  problem: string;
  expected: string;
  actual: string;
  code: string;
  errorMessage: string;
}

export interface FixDiagnosis {
  projectId: string;
  problemTitle: string;
  diagnosis: string;
  targetFile: string;
  currentCode: string;
  proposedCode: string;
  whyItChanged: string;
}

export interface CodeInspection {
  fileName: string;
  lineIndex: number;
  text: string;
}

export interface QuizOption {
  id: string;
  text: string;
  correct?: boolean;
}

export interface LearningTopic {
  title: string;
  simpleDef: string;
  analogy: string;
  codeExample: string;
  quiz: {
    question: string;
    options: QuizOption[];
    explanationCorrect: string;
    explanationIncorrect: string;
  };
}

export interface GeneratedLearningTopic {
  title: string;
  category: string;
  adaptedExplanation: string;
  realWorldAnalogy: string;
  projectCodeExample: string;
  quiz: {
    question: string;
    options: string[];
    correctIndex: number;
    feedbackExplanation: string;
  };
}

export interface ReviewItem {
  id: string;
  severity: "yellow" | "orange" | "green";
  type: string;
  summary: string;
  juniorExp: string;
  recommendation: string;
}

export interface DesignAlternative {
  name: string;
  description: string;
  difficulty: string;
  objective: string;
  complexity: string;
  advantages: string;
  considerations: string;
}

export type DesignPreviewLayout = "single-column" | "split" | "card-based" | "step-by-step";

export interface DesignPreviewStyles {
  bg: string;
  surface: string;
  primary: string;
  text: string;
  accent: string;
  layout: DesignPreviewLayout;
}

export interface GeneratedDesignOption {
  id: DesignOptionKey;
  label: string;
  summary: string;
  pros: string[];
  considerations: string;
  previewStyles: DesignPreviewStyles;
  updatedFiles: Partial<Record<"style.css" | "index.html", string>>;
}

export interface HciCitation {
  paper: string;
  title: string;
  concept: string;
  application: string;
}

export interface GenerateMockResponse {
  problem: string;
  code: string;
  explanation: string;
}

export interface GenerateSolution {
  problem: string;
  files: GenerateFileChange[];
}

export interface GenerateFileChange {
  fileName: string;
  explanation: string;
  code: string;
}

export interface FixErrorMockResponse {
  diagnosis: string;
  currentCode: string;
  proposedCode: string;
  jsDiffCurrent: string;
  jsDiffProposed: string;
  whyChanged: string;
}

export interface MockResponses {
  generate: GenerateMockResponse;
  fixError: FixErrorMockResponse;
  reviewCode: ReviewItem[];
}

export interface ToastMessage {
  text: string;
  type: ToastType;
}

export type ShowToast = (text: string, type?: ToastType) => void;
export type SimulatedAction = (onComplete: () => void, text?: string) => void;
export type ApplyProjectCode = (changes: GenerateFileChange[], intention: string) => void;
export type ApplyProjectCorrection = (projectId: string, fileName: string, currentCode: string, proposedCode: string, details: { intention: string; explanation: string }) => void;

export interface HomeViewProps {
  setActiveTab: StateSetter<AppTab>;
  projectContext: Project | null;
  onCreateProject: () => void;
}

export interface ProjectViewProps {
  projectContext: Project;
  setProjectContext: (project: Project) => void;
  showToast: ShowToast;
  onNewProject: () => void;
}

export interface HistoryViewProps {
  projectContext: Project;
  showToast: ShowToast;
}

export interface GenerateFeatureViewProps {
  projectContext: Project;
  step: GenerateStep;
  setStep: StateSetter<GenerateStep>;
  form: GenerateForm;
  setForm: StateSetter<GenerateForm>;
  solution: GenerateSolution | null;
  setSolution: StateSetter<GenerateSolution | null>;
  isGenerating: boolean;
  setIsGenerating: StateSetter<boolean>;
  showToast: ShowToast;
  applyProjectCode: ApplyProjectCode;
  codeInspection: CodeInspection | null;
  setCodeInspection: StateSetter<CodeInspection | null>;
}

export interface FixErrorViewProps {
  projectContext: Project;
  step: FixStep;
  setStep: StateSetter<FixStep>;
  form: FixForm;
  setForm: StateSetter<FixForm>;
  diagnosis: FixDiagnosis | null;
  setDiagnosis: StateSetter<FixDiagnosis | null>;
  isAnalyzing: boolean;
  setIsAnalyzing: StateSetter<boolean>;
  showToast: ShowToast;
  applyProjectCorrection: ApplyProjectCorrection;
}

export interface ImproveDesignViewProps {
  projectContext: Project;
  setProjectContext: (project: Project) => void;
  setActiveTab: StateSetter<AppTab>;
  selectedOption: DesignOption;
  setSelectedOption: StateSetter<DesignOption>;
  options: GeneratedDesignOption[];
  setOptions: StateSetter<GeneratedDesignOption[]>;
  analyzed: boolean;
  setAnalyzed: StateSetter<boolean>;
  confirmed: boolean;
  setConfirmed: StateSetter<boolean>;
  showToast: ShowToast;
}

export interface LearnConceptViewProps {
  projectContext: Project;
  setProjectContext: (project: Project) => void;
  level: LearningLevel;
  setLevel: StateSetter<LearningLevel>;
  quizAnswer: QuizOption | null;
  setQuizAnswer: StateSetter<QuizOption | null>;
  showToast: ShowToast;
}

export interface ReviewCodeViewProps {
  projectContext: Project;
  setProjectContext: (project: Project) => void;
  selectedItem: ReviewItem | null;
  setSelectedItem: StateSetter<ReviewItem | null>;
  triggerAi: SimulatedAction;
  showToast: ShowToast;
}

export interface SidebarProps {
  activeTab: AppTab;
  setActiveTab: StateSetter<AppTab>;
  projectContext: Project | null;
  onOpenProjectFile: (fileName: string) => void;
  onCreateProject: () => void;
}

export interface TopbarProps {
  projectContext: Project | null;
  projects: Project[];
  activeProjectId: string | null;
  isProjectDropdownOpen: boolean;
  setIsProjectDropdownOpen: StateSetter<boolean>;
  setIsCreateProjectModalOpen: StateSetter<boolean>;
  selectProject: (project: Project) => void;
  setIsContextModalOpen: StateSetter<boolean>;
}

export interface NewProjectModalProps {
  onClose: () => void;
  onCreate: (project: Project) => void;
}

export interface ContextModalProps {
  projectContext: Project;
  setProjectContext: (project: Project) => void;
  onClose: () => void;
  showToast: ShowToast;
}

export interface HciJustificationModalProps {
  onClose: () => void;
}
