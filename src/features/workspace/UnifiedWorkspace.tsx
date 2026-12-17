import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowRight, BookOpen, Check, ChevronDown, CircleHelp, Code2, Eye, GitBranch, Layers3, LoaderCircle, Maximize2, MessageSquareText, Minimize2, Pencil, Plus, Send, Sparkles, X } from 'lucide-react';
import type { FormEvent, PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { ConceptExplanationLevel, GeneratedDesignOption, KnowledgeActionType, KnowledgeGraphNode, KnowledgeQuiz, Project, StateSetter, WorkspaceProjectSnapshot } from '../../types';
import { callCodeJRAI } from '../../services/aiService';
import { applyProjectFileUpdate } from '../../utils/projectFiles';
import { getChangedLineKinds } from '../../utils/codeDiff';
import { shortTextSummary } from '../../utils/textSummary';
import { actionLabel, classifyPrompt, createProjectRootNode } from './graphModel';
import logo from '../../assets/icons/icono.jpeg';

interface UnifiedWorkspaceProps {
  projects: Project[];
  activeProjectId: string | null;
  projectContext: Project | null;
  setProjects: StateSetter<Project[]>;
  onSelectProject: (project: Project) => void;
  onCreateProject: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface FileChange { fileName: string; explanation: string; code: string }
interface AssistantResponse {
  title?: string;
  understanding?: string;
  assumptions?: string[];
  actionSummary?: string;
  explanation?: string;
  concept?: string;
  conceptExample?: string;
  quiz?: unknown;
  files?: FileChange[];
  options?: GeneratedDesignOption[];
  lineExplanation?: string;
}
type Overlay = 'files' | 'preview' | null;
interface GraphView { x: number; y: number; zoom: number }
interface FileAnimation { fileName: string; changedIndexes: number[]; revealedCount: number; active: boolean }

const ACTION_COLORS: Record<KnowledgeActionType, string> = {
  project: 'border-slate-300 bg-white text-slate-700',
  feature: 'border-sky-300 bg-white text-sky-700',
  fix: 'border-rose-300 bg-white text-rose-700',
  design: 'border-violet-300 bg-white text-violet-700',
  concept: 'border-amber-300 bg-white text-amber-800',
  review: 'border-emerald-300 bg-white text-emerald-700'
};

const ACTION_NODE_SURFACES: Record<KnowledgeActionType, string> = {
  project: 'border-slate-300',
  feature: 'border-sky-300',
  fix: 'border-rose-300',
  design: 'border-violet-300',
  concept: 'border-amber-300',
  review: 'border-emerald-300'
};

const ACTION_SELECTED_RINGS: Record<KnowledgeActionType, string> = {
  project: 'border-slate-400 ring-slate-200',
  feature: 'border-sky-500 ring-sky-100',
  fix: 'border-rose-500 ring-rose-100',
  design: 'border-violet-500 ring-violet-100',
  concept: 'border-amber-500 ring-amber-100',
  review: 'border-emerald-500 ring-emerald-100'
};

const ACTION_PANEL_SURFACES: Record<KnowledgeActionType, string> = {
  project: 'border-slate-300 border-t-4',
  feature: 'border-sky-300 border-t-4',
  fix: 'border-rose-300 border-t-4',
  design: 'border-violet-300 border-t-4',
  concept: 'border-amber-300 border-t-4',
  review: 'border-emerald-300 border-t-4'
};

const ACTION_COUNT_NAMES: Record<Exclude<KnowledgeActionType, 'project'>, { singular: string; plural: string }> = {
  feature: { singular: 'funcionalidad', plural: 'funcionalidades' },
  fix: { singular: 'corrección', plural: 'correcciones' },
  design: { singular: 'diseño', plural: 'diseños' },
  concept: { singular: 'concepto', plural: 'conceptos' },
  review: { singular: 'revisión', plural: 'revisiones' }
};

function parseResponse(raw: string): AssistantResponse {
  const value: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('CODE JR devolvió una respuesta con un formato inesperado. Intenta de nuevo.');
  return value as AssistantResponse;
}

function parseFiles(value: unknown): FileChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): FileChange[] => {
    if (!entry || typeof entry !== 'object') return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.fileName !== 'string' || typeof item.code !== 'string') return [];
    return [{ fileName: item.fileName, code: item.code, explanation: typeof item.explanation === 'string' ? item.explanation : 'Cambio preparado para esta solicitud.' }];
  });
}

function filesWithChanges(files: FileChange[], snapshot: WorkspaceProjectSnapshot): FileChange[] {
  return files.filter((file) => {
    const previousCode = snapshot.fileContents[file.fileName] ?? '';
    const updatedCode = applyProjectFileUpdate(file.fileName, previousCode, file.code);
    const changedLines = getChangedLineKinds(previousCode, updatedCode);
    return changedLines.added.length > 0 || changedLines.modified.length > 0;
  });
}

function parseQuiz(value: unknown): KnowledgeQuiz | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const quiz = value as Record<string, unknown>;
  if (typeof quiz.question !== 'string' || !Array.isArray(quiz.options) || quiz.options.length !== 3 ||
      !quiz.options.every((option) => typeof option === 'string') ||
      typeof quiz.correctIndex !== 'number' || !Number.isInteger(quiz.correctIndex) ||
      quiz.correctIndex < 0 || quiz.correctIndex > 2 ||
      typeof quiz.feedbackExplanation !== 'string') return null;
  return {
    question: quiz.question,
    options: quiz.options as string[],
    correctIndex: quiz.correctIndex,
    feedbackExplanation: quiz.feedbackExplanation
  };
}

function hasGeneratedCode(node: KnowledgeGraphNode): boolean {
  return node.actionType !== 'concept' && (node.proposedFiles.length > 0 || (node.actionType === 'design' && node.designOptions.length > 0));
}

function isPendingNode(node: KnowledgeGraphNode): boolean {
  return hasGeneratedCode(node) && !node.committed;
}

function resolveEffectiveParent(node: KnowledgeGraphNode, graph: KnowledgeGraphNode[]): KnowledgeGraphNode | null {
  const isValidParent = (candidate: KnowledgeGraphNode) =>
    candidate.actionType === 'project' || candidate.actionType === 'concept' || candidate.committed;
  if (isValidParent(node)) return node;

  const byId = new Map(graph.map((candidate) => [candidate.id, candidate]));
  let parent = node.parentId ? byId.get(node.parentId) : undefined;
  while (parent) {
    if (isValidParent(parent)) return parent;
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return graph.find((candidate) => candidate.actionType === 'project' && !candidate.parentId) ?? null;
}

function parseOptions(value: unknown): GeneratedDesignOption[] {
  if (!Array.isArray(value)) return [];
  const parsed = value.flatMap((entry): GeneratedDesignOption[] => {
    if (!entry || typeof entry !== 'object') return [];
    const item = entry as Record<string, unknown>;
    const styles = item.previewStyles && typeof item.previewStyles === 'object' ? item.previewStyles as Record<string, unknown> : {};
    const files = item.updatedFiles && typeof item.updatedFiles === 'object' ? item.updatedFiles as Record<string, unknown> : {};
    const id = item.id === 'A' || item.id === 'B' || item.id === 'C' ? item.id : null;
    if (!id) return [];
    return [{
      id,
      label: typeof item.label === 'string' ? item.label : `Opción ${id}`,
      summary: typeof item.summary === 'string' ? item.summary : '',
      pros: Array.isArray(item.pros) ? item.pros.filter((part): part is string => typeof part === 'string') : [],
      considerations: typeof item.considerations === 'string' ? item.considerations : '',
      previewStyles: {
        bg: typeof styles.bg === 'string' ? styles.bg : '#f8fafc',
        surface: typeof styles.surface === 'string' ? styles.surface : '#ffffff',
        primary: typeof styles.primary === 'string' ? styles.primary : '#2563eb',
        text: typeof styles.text === 'string' ? styles.text : '#1e293b',
        accent: typeof styles.accent === 'string' ? styles.accent : '#38bdf8',
        layout: styles.layout === 'split' || styles.layout === 'card-based' || styles.layout === 'step-by-step' ? styles.layout : 'single-column'
      },
      updatedFiles: {
        ...(typeof files['style.css'] === 'string' ? { 'style.css': files['style.css'] } : {}),
        ...(typeof files['index.html'] === 'string' ? { 'index.html': files['index.html'] } : {})
      }
    }];
  });
  return ['A', 'B', 'C'].map((id) => parsed.find((option) => option.id === id)).filter((item): item is GeneratedDesignOption => Boolean(item));
}

function previewDocument(snapshot: WorkspaceProjectSnapshot, cssOverride?: string, htmlOverride?: string, fitToViewport = false): string {
  let html = htmlOverride ?? snapshot.fileContents['index.html'] ?? '<!doctype html><html><head></head><body><main></main></body></html>';
  html = html.replace(/<link\b[^>]*href=["'][^"']*style\.css[^"']*["'][^>]*>/i, '').replace(/<script\b[^>]*src=["'][^"']*script\.js[^"']*["'][^>]*>\s*<\/script>/i, '');
  const css = cssOverride ?? snapshot.fileContents['style.css'] ?? '';
  const js = snapshot.fileContents['script.js'] ?? '';
  const fitStyles = fitToViewport ? 'html,body{overflow:hidden!important}body{transform-origin:top left!important}' : '';
  const style = `<style>${css.replace(/<\/style/gi, '<\\/style')}${fitStyles}</style>`;
  const fitScript = fitToViewport ? `<script>(()=>{const fit=()=>{const body=document.body;if(!body)return;body.style.transform='none';const width=Math.max(body.scrollWidth,document.documentElement.clientWidth,1);const height=Math.max(body.scrollHeight,document.documentElement.clientHeight,1);const scale=Math.min(1,(window.innerWidth-16)/width,(window.innerHeight-16)/height);body.style.transformOrigin='top left';body.style.transform='scale('+scale+')'};window.addEventListener('load',()=>setTimeout(fit,80));window.addEventListener('resize',fit);setTimeout(fit,120);setTimeout(fit,450)})()</script>` : '';
  const script = `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>${fitScript}`;
  html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${style}</head>`) : `${style}${html}`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${script}</body>`) : `${html}${script}`;
}

function graphLayout(nodes: KnowledgeGraphNode[]) {
  const children = new Map<string | null, KnowledgeGraphNode[]>();
  nodes.forEach((node) => children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]));
  const positions = new Map<string, { x: number; y: number }>();
  let row = 0;
  const place = (node: KnowledgeGraphNode, depth: number): number => {
    const rows = (children.get(node.id) ?? []).map((child) => place(child, depth + 1));
    const y = rows.length ? (rows[0] + rows[rows.length - 1]) / 2 : row++;
    positions.set(node.id, { x: depth * 310 + 28, y: y * 174 + 24 });
    return y;
  };
  nodes.filter((node) => !node.parentId).forEach((node) => place(node, 0));
  return { positions, width: Math.max(500, ...[...positions.values()].map((point) => point.x + 285)), height: Math.max(200, row * 174 + 30) };
}

export default function UnifiedWorkspace({ projects, activeProjectId, projectContext, setProjects, onSelectProject, onCreateProject, showToast }: UnifiedWorkspaceProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [inspectionFile, setInspectionFile] = useState('index.html');
  const [lineHelp, setLineHelp] = useState<{ index: number; explanation: string } | null>(null);
  const [lineHelpLoading, setLineHelpLoading] = useState(false);
  const [designChoice, setDesignChoice] = useState<'A' | 'B' | 'C'>('A');
  const [applyingOption, setApplyingOption] = useState(false);
  const [rightTab, setRightTab] = useState<'guide' | 'proposal'>('guide');
  const [explanationLevel, setExplanationLevel] = useState<ConceptExplanationLevel>('junior');
  const [quizAnswer, setQuizAnswer] = useState<number | null>(null);
  const [adaptingConcept, setAdaptingConcept] = useState(false);
  const [editingUnderstanding, setEditingUnderstanding] = useState(false);
  const [proposalFileName, setProposalFileName] = useState('');
  const [reviewedProposalFiles, setReviewedProposalFiles] = useState<Record<string, string[]>>({});
  const [proposalReviewNotice, setProposalReviewNotice] = useState('');
  const [showFullProposal, setShowFullProposal] = useState(false);
  const [expandedComparison, setExpandedComparison] = useState(false);
  const [updatingProposal, setUpdatingProposal] = useState(false);
  const [proposalLine, setProposalLine] = useState<{ fileName: string; index: number } | null>(null);
  const [proposalLineExplanation, setProposalLineExplanation] = useState('');
  const [proposalLineLoading, setProposalLineLoading] = useState(false);
  const [showLearningHint, setShowLearningHint] = useState(false);
  const [isNodePanelOpen, setIsNodePanelOpen] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [graphView, setGraphView] = useState<GraphView>({ x: 32, y: 32, zoom: 1 });
  const [fileAnimation, setFileAnimation] = useState<FileAnimation | null>(null);
  const graphCanvasRef = useRef<HTMLDivElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const promptSelectionRef = useRef<number | null>(null);
  const panDragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);

  useEffect(() => {
    if (!projectContext || projectContext.knowledgeGraph?.length) return;
    setProjects((all) => all.map((project) => project.id === projectContext.id ? { ...project, knowledgeGraph: [createProjectRootNode(project)], activeKnowledgeNodeId: `root-${project.id}` } : project));
  }, [projectContext, setProjects]);

  const graph = projectContext?.knowledgeGraph ?? [];
  const selectedNode = graph.find((node) => node.id === projectContext?.activeKnowledgeNodeId) ?? graph[0] ?? null;
  const isDebuggingPrompt = /\b(error|falla|fallo|bug|problema|depurar|debug|consola|exception|rompe|incorrecto)\b|no funciona|no sirve|no carga|no aparece/i.test(prompt);
  const showDiagnosticStarter = selectedNode?.actionType === 'fix' || isDebuggingPrompt;
  const promptGuidance = selectedNode?.actionType === 'concept'
    ? 'Puedes pedir una analogía o relacionar el concepto con el código actual del proyecto.'
    : selectedNode?.actionType === 'fix'
      ? 'Cuenta qué esperabas y qué ocurrió al probarlo para orientar mejor el diagnóstico.'
      : selectedNode?.actionType === 'design'
        ? 'Indica qué elemento o archivo quieres cambiar y cómo esperas que se vea.'
        : selectedNode?.actionType === 'review'
          ? 'Señala qué parte del código quieres revisar o qué duda te genera.'
          : 'Describe el resultado esperado y qué elemento o archivo debería cambiar.';
  const changedProposalFiles = useMemo(
    () => selectedNode ? filesWithChanges(selectedNode.proposedFiles, selectedNode.sourceSnapshot) : [],
    [selectedNode?.proposedFiles, selectedNode?.sourceSnapshot]
  );
  const reviewedFilesForNode = selectedNode ? reviewedProposalFiles[selectedNode.id] ?? [] : [];
  const reviewedFileSet = new Set(reviewedFilesForNode);
  const unreviewedProposalFiles = changedProposalFiles.filter((file) => !reviewedFileSet.has(file.fileName));
  const allProposalFilesReviewed = changedProposalFiles.length > 0 && unreviewedProposalFiles.length === 0;
  const layout = useMemo(() => graphLayout(graph), [graph]);
  const lastActiveBranchNode = useMemo(() => {
    if (!selectedNode) return null;
    const children = new Map<string, KnowledgeGraphNode[]>();
    graph.forEach((node) => {
      if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
    });
    const branchIds = new Set<string>();
    const pending = [selectedNode.id];
    while (pending.length) {
      const id = pending.pop()!;
      if (branchIds.has(id)) continue;
      branchIds.add(id);
      pending.push(...(children.get(id) ?? []).map((node) => node.id));
    }
    const leaves = graph.filter((node) => branchIds.has(node.id) && (children.get(node.id)?.length ?? 0) === 0);
    return leaves.reduce<KnowledgeGraphNode | null>((latest, node) =>
      !latest || node.createdAt.localeCompare(latest.createdAt) > 0 ? node : latest, null) ?? selectedNode;
  }, [graph, selectedNode?.id]);
  const selectedPath = useMemo(() => {
    if (!selectedNode) return [];
    const byId = new Map(graph.map((node) => [node.id, node]));
    const path: KnowledgeGraphNode[] = [];
    let current: KnowledgeGraphNode | undefined = selectedNode;
    while (current) {
      path.push(current);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return path.reverse();
  }, [graph, selectedNode?.id]);
  const selectedNodeIsLeaf = Boolean(selectedNode && !graph.some((node) => node.parentId === selectedNode.id));
  const selectedHasPendingChanges = Boolean(selectedNode && isPendingNode(selectedNode));
  const showRouteSummary = selectedNodeIsLeaf && hoveredNodeId === selectedNode?.id;
  const routeFiles = [...new Set(selectedPath.filter((node) => node.actionType !== 'project').flatMap((node) => node.filesModified))];
  const routeSteps = Math.max(0, selectedPath.length - 1);
  const previousRouteStep = selectedPath.length > 1 ? selectedPath[selectedPath.length - 2] : null;
  const routeActionCounts = selectedPath.reduce<Partial<Record<KnowledgeActionType, number>>>((counts, node) => {
    if (node.actionType !== 'project') counts[node.actionType] = (counts[node.actionType] ?? 0) + 1;
    return counts;
  }, {});
  const routeDecisionSummary = (['feature', 'fix', 'design', 'concept', 'review'] as const)
    .flatMap((type) => {
      const count = routeActionCounts[type] ?? 0;
      const name = ACTION_COUNT_NAMES[type];
      return [String(count) + ' ' + (count === 1 ? name.singular : name.plural)];
    })
    .join(' · ');
  const routePoint = showRouteSummary && selectedNode ? layout.positions.get(selectedNode.id) : undefined;
  const canvasWidth = graphCanvasRef.current?.clientWidth ?? 0;
  const canvasHeight = graphCanvasRef.current?.clientHeight ?? 0;
  const routeCardWidth = Math.min(288, Math.max(176, canvasWidth - 24));
  const routeNodeLeft = routePoint ? graphView.x + routePoint.x * graphView.zoom : 0;
  const routeNodeTop = routePoint ? graphView.y + routePoint.y * graphView.zoom : 0;
  const routeRightLimit = isNodePanelOpen && !(expandedComparison && selectedNode?.actionType === 'design') ? canvasWidth - 480 : canvasWidth;
  const routeCardFitsRight = routeNodeLeft + 262 * graphView.zoom + routeCardWidth + 24 < routeRightLimit;
  const routeCardLeft = routeCardFitsRight
    ? routeNodeLeft + 262 * graphView.zoom + 12
    : Math.max(12, routeNodeLeft - routeCardWidth - 12);
  const routeCardTop = Math.max(12, Math.min(routeNodeTop, canvasHeight - 190));
  const activeFiles = Object.entries(selectedNode?.snapshot.fileContents ?? {}).map(([name, content]) => ({ name, content }));
  const shownFiles = selectedNode?.snapshot.files ?? projectContext?.files ?? [];
  const inspectionContent = selectedNode?.snapshot.fileContents[inspectionFile] ?? '';
  const inspectionLineKinds = selectedNode?.snapshot.changeKinds[inspectionFile] ?? { added: [], modified: [] };
  const inspectionChanged = selectedNode?.snapshot.changedLines[inspectionFile] ?? [];
  const isInspectionAnimating = fileAnimation?.active === true && fileAnimation.fileName === inspectionFile;
  const animationRevealedCount = fileAnimation?.revealedCount ?? 0;
  const animationTotal = fileAnimation?.changedIndexes.length ?? 0;
  const revealedAnimationIndexes = new Set(fileAnimation?.changedIndexes.slice(0, fileAnimation.revealedCount) ?? []);
  const selectedDesign = selectedNode?.designOptions.find((option) => option.id === designChoice);
  const isExpandedComparison = expandedComparison && rightTab === 'proposal' && selectedNode?.actionType === 'design';

  const patchProject = (projectId: string, update: (project: Project) => Project) => setProjects((all) => all.map((project) => project.id === projectId ? update(project) : project));

  const insertPromptStarter = (starter: string) => {
    const input = promptInputRef.current;
    const value = prompt;
    const insertionIndex = input === document.activeElement
      ? input.selectionStart
      : Math.min(promptSelectionRef.current ?? value.length, value.length);
    const before = value.slice(0, insertionIndex);
    const after = value.slice(insertionIndex);
    const prefix = before && !before.endsWith('\n') ? `${before}\n` : before;
    const suffix = after && !after.startsWith('\n') ? `\n${after}` : after;
    const nextValue = `${prefix}${starter}${suffix}`;
    const caretPosition = prefix.length + starter.length;
    promptSelectionRef.current = caretPosition;
    setPrompt(nextValue);
    window.requestAnimationFrame(() => {
      const textarea = promptInputRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(caretPosition, caretPosition);
    });
  };

  const centerGraph = (nodeId?: string) => {
    const bounds = graphCanvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    if (nodeId) {
      const point = layout.positions.get(nodeId);
      if (!point) return;
      const panelOffset = isNodePanelOpen && !isExpandedComparison ? Math.min(230, bounds.width * 0.22) : 0;
      setGraphView((current) => ({ ...current, x: bounds.width / 2 - panelOffset - (point.x + 131) * current.zoom, y: bounds.height / 2 - (point.y + 79) * current.zoom }));
      return;
    }
    const zoom = Math.min(1.15, (bounds.width - 80) / layout.width, (bounds.height - 80) / layout.height);
    const safeZoom = Math.max(0.25, zoom);
    setGraphView({
      zoom: safeZoom,
      x: (bounds.width - layout.width * safeZoom) / 2,
      y: (bounds.height - layout.height * safeZoom) / 2
    });
  };

  const zoomAtPoint = (clientX: number, clientY: number, multiplier: number) => {
    const bounds = graphCanvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const cursorX = clientX - bounds.left;
    const cursorY = clientY - bounds.top;
    setGraphView((current) => {
      const zoom = Math.min(2.8, Math.max(0.25, current.zoom * multiplier));
      const scale = zoom / current.zoom;
      return { zoom, x: cursorX - (cursorX - current.x) * scale, y: cursorY - (cursorY - current.y) * scale };
    });
  };

  const handleGraphWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-floating-panel]')) return;
    event.preventDefault();
    zoomAtPoint(event.clientX, event.clientY, event.deltaY < 0 ? 1.1 : 0.9);
  };

  const handleGraphPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-floating-panel]')) return;
    if (event.button !== 2 && (event.button !== 0 || target.closest('button'))) return;
    event.preventDefault();
    panDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: graphView.x, originY: graphView.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleGraphPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setGraphView((current) => ({ ...current, x: drag.originX + event.clientX - drag.startX, y: drag.originY + event.clientY - drag.startY }));
  };

  const stopGraphPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panDragRef.current?.pointerId === event.pointerId) panDragRef.current = null;
  };

  const handleGraphDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-floating-panel]')) return;
    zoomAtPoint(event.clientX, event.clientY, 1.4);
  };

  useEffect(() => {
    if (!selectedNode) return;
    const frame = window.requestAnimationFrame(() => centerGraph(selectedNode.id));
    return () => window.cancelAnimationFrame(frame);
  }, [selectedNode?.id]);

  useEffect(() => {
    if (!fileAnimation?.active) return;
    if (fileAnimation.revealedCount >= fileAnimation.changedIndexes.length) {
      setFileAnimation((current) => current ? { ...current, active: false } : current);
      return;
    }
    const timer = window.setTimeout(() => setFileAnimation((current) => current ? { ...current, revealedCount: current.revealedCount + 1 } : current), 85);
    return () => window.clearTimeout(timer);
  }, [fileAnimation]);

  const selectNode = (node: KnowledgeGraphNode) => {
    if (!projectContext) return;
    patchProject(projectContext.id, (project) => ({ ...project, ...node.snapshot, knowledgeGraph: project.knowledgeGraph ?? graph, activeKnowledgeNodeId: node.id }));
    setDesignChoice(node.selectedDesignOption ?? 'A');
    setExplanationLevel(node.explanationLevel ?? 'junior');
    setQuizAnswer(null);
    setRightTab('guide');
    setEditingUnderstanding(false);
    setShowFullProposal(false);
    setExpandedComparison(false);
    setProposalLine(null);
    setProposalLineExplanation('');
    setShowLearningHint(false);
    setProposalReviewNotice('');
    setLineHelp(null);
    setError('');
    setIsNodePanelOpen(true);
  };

  const submitPrompt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!projectContext || !selectedNode || !prompt.trim() || loading) return;
    const effectiveParent = resolveEffectiveParent(selectedNode, graph);
    if (!effectiveParent) {
      setError('No se encontro un paso aplicado desde el que iniciar esta rama.');
      return;
    }
    const startsFromEarlierParent = effectiveParent.id !== selectedNode.id;
    const userPrompt = prompt.trim();
    const kind = classifyPrompt(userPrompt);
    const designMode = kind.type === 'design';
    const conceptMode = kind.type === 'concept';
    const baseSchema = designMode
      ? '{"title":"...","understanding":"...","assumptions":["..."],"actionSummary":"...","explanation":"...","concept":"...","conceptExample":"...","options":[{"id":"A","label":"Opción A — ...","summary":"...","pros":["..."],"considerations":"...","previewStyles":{"bg":"#f8fafc","surface":"#fff","primary":"#2563eb","text":"#1e293b","accent":"#38bdf8","layout":"single-column"},"updatedFiles":{"style.css":"CSS legible completo","index.html":"HTML completo solo si cambia"}},{"id":"B",...},{"id":"C",...}]}'
      : '{"title":"...","understanding":"...","assumptions":["..."],"actionSummary":"...","explanation":"...","concept":"...","conceptExample":"...","files":[{"fileName":"index.html|style.css|script.js|archivo nuevo","explanation":"...","code":"contenido final completo del archivo"}]}';
    const schema = conceptMode
      ? '{"title":"...","understanding":"...","assumptions":["..."],"actionSummary":"...","explanation":"...","concept":"...","conceptExample":"...","quiz":{"question":"...","options":["...","...","..."],"correctIndex":0,"feedbackExplanation":"..."},"files":[]}'
      : baseSchema;
    const draftContext = startsFromEarlierParent ? `\n\nEl nodo seleccionado contiene una propuesta pendiente y no se integra a esta rama. Usa como base el ultimo paso aplicado: ${effectiveParent.title}.` : '';
    const request = `Petición del usuario:\n${userPrompt}\n\nTipo de acción sugerido: ${actionLabel(kind.type)}.\nInterpretación previa de esta rama: ${effectiveParent.understanding}${draftContext}\n\nDevuelve únicamente JSON válido siguiendo este esquema: ${schema}\n\nConserva lo que ya funciona. Atiende todos los aspectos solicitados y devuelve todos los archivos necesarios con contenido completo. Usa los archivos actuales como base. En una pregunta conceptual o revisión sin cambios solicitados, deja files vacío. No crees archivos innecesarios. Si es diseño, crea exactamente tres opciones A/B/C, con CSS legible, basadas en la página real. No hagas llamadas adicionales ni incluyas Markdown.`;
    setLoading(true);
    setError('');
    setPrompt('');
    try {
      const raw = await callCodeJRAI(conceptMode ? `${request}\n\nNivel de explicacion: ${explanationLevel === 'simple' ? 'Muy sencillo' : explanationLevel === 'technical' ? 'Tecnico' : 'Desarrollador junior'}. Devuelve una pregunta de comprobacion con exactamente tres opciones y su feedback.` : request, { name: projectContext.name, objective: projectContext.objective, files: Object.entries(effectiveParent.snapshot.fileContents).map(([name, content]) => ({ name, content })) });
      const result = parseResponse(raw);
      const quiz = conceptMode ? parseQuiz(result.quiz) : null;
      if (conceptMode && !quiz) throw new Error('No se recibio una pregunta de comprobacion valida. Puedes volver a intentarlo.');
      const proposedFiles = conceptMode ? [] : filesWithChanges(parseFiles(result.files), effectiveParent.snapshot);
      const designOptions = parseOptions(result.options);
      if (designMode && designOptions.length !== 3) throw new Error('No se recibieron las tres propuestas de diseño. Puedes volver a intentarlo.');
      const node: KnowledgeGraphNode = {
        id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        parentId: effectiveParent.id,
        createdAt: new Date().toISOString(),
        prompt: userPrompt,
        title: (result.title || shortTextSummary(userPrompt)).slice(0, 72),
        actionType: kind.type,
        concept: result.concept || 'Desarrollo web',
        understanding: result.understanding || `Entendí que quieres: ${userPrompt}`,
        assumptions: Array.isArray(result.assumptions) ? result.assumptions.filter((item): item is string => typeof item === 'string') : [],
        actionSummary: result.actionSummary || 'Preparé una propuesta a partir de tu solicitud.',
        explanation: result.explanation || 'La propuesta toma como contexto los archivos y objetivo de esta rama.',
        conceptExample: result.conceptExample || '',
        ...(quiz ? { quiz, explanationLevel } : {}),
        filesModified: proposedFiles.map((file) => file.fileName),
        proposedFiles,
        designOptions,
        selectedDesignOption: null,
        committed: false,
        sourceSnapshot: { ...effectiveParent.snapshot, fileContents: { ...effectiveParent.snapshot.fileContents } },
        snapshot: { ...effectiveParent.snapshot, fileContents: { ...effectiveParent.snapshot.fileContents } }
      };
      patchProject(projectContext.id, (project) => ({ ...project, ...effectiveParent.snapshot, knowledgeGraph: [...(project.knowledgeGraph ?? graph), node], activeKnowledgeNodeId: node.id }));
      setDesignChoice('A');
      setExplanationLevel(explanationLevel);
      setQuizAnswer(null);
      setRightTab('guide');
      setIsNodePanelOpen(true);
      setProposalReviewNotice('');
      setProposalFileName(proposedFiles[0]?.fileName ?? '');
      setShowFullProposal(false);
      setExpandedComparison(false);
      setProposalLine(null);
      setProposalLineExplanation('');
      setShowLearningHint(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo preparar la respuesta.');
      setPrompt(userPrompt);
    } finally {
      setLoading(false);
    }
  };

  const updateProposalFromUnderstanding = async () => {
    if (!projectContext || !selectedNode?.parentId || updatingProposal) return;
    const revisedUnderstanding = selectedNode.understanding.trim();
    if (!revisedUnderstanding) {
      setError('Agrega una interpretación antes de actualizar la propuesta.');
      return;
    }
    const isDesign = selectedNode.actionType === 'design';
    const isConcept = selectedNode.actionType === 'concept';
    const baseSchema = isDesign
      ? '{"title":"...","understanding":"...","assumptions":["..."],"actionSummary":"...","explanation":"...","concept":"...","conceptExample":"...","options":[{"id":"A","label":"...","summary":"...","pros":["..."],"considerations":"...","previewStyles":{"bg":"#f8fafc","surface":"#fff","primary":"#2563eb","text":"#1e293b","accent":"#38bdf8","layout":"single-column"},"updatedFiles":{"style.css":"CSS completo legible","index.html":"HTML completo si cambia"}},{"id":"B",...},{"id":"C",...}]}'
      : '{"title":"...","understanding":"...","assumptions":["..."],"actionSummary":"...","explanation":"...","concept":"...","conceptExample":"...","files":[{"fileName":"...","explanation":"...","code":"contenido final completo"}]}';
    const schema = isConcept
      ? '{"title":"...","understanding":"...","assumptions":["..."],"actionSummary":"...","explanation":"...","concept":"...","conceptExample":"...","quiz":{"question":"...","options":["...","...","..."],"correctIndex":0,"feedbackExplanation":"..."},"files":[]}'
      : baseSchema;
    const currentDraft = selectedNode.actionType === 'design'
      ? Object.entries(selectedNode.designOptions.find((option) => option.id === (selectedNode.selectedDesignOption ?? designChoice))?.updatedFiles ?? {}).map(([fileName, code]) => `--- ${fileName} ---\n${code}`).join('\n\n')
      : selectedNode.proposedFiles.map((file) => `--- ${file.fileName} ---\n${file.code}`).join('\n\n');
    const request = `Actualiza la propuesta de esta misma etapa.\nPetición original: ${selectedNode.prompt}\nInterpretación editada por el usuario (esta versión es prioritaria): ${revisedUnderstanding}\n${currentDraft ? `Propuesta anterior que debes revisar:\n${currentDraft}\n` : ''}Ten en cuenta la interpretación editada como requisito, no la sustituyas por la anterior. Conserva lo que ya funciona y entrega todos los archivos completos que necesite el cambio. Para diseño devuelve exactamente tres opciones A/B/C. Responde únicamente con JSON válido y sigue este esquema: ${schema}`;

    setUpdatingProposal(true);
    setError('');
    try {
      const contextFiles = Object.entries(selectedNode.snapshot.fileContents).map(([name, content]) => ({ name, content }));
      const raw = await callCodeJRAI(isConcept ? `${request}\n\nExplanation level: ${explanationLevel === 'simple' ? 'Muy sencillo' : explanationLevel === 'technical' ? 'T\u00e9cnico' : 'Desarrollador junior'}. Include a three-option quiz and its feedback.` : request, { name: projectContext.name, objective: projectContext.objective, files: contextFiles });
      const response = parseResponse(raw);
      const quiz = isConcept ? parseQuiz(response.quiz) : null;
      if (isConcept && !quiz) throw new Error('No se recibio una pregunta de comprobacion valida.');
      const proposedFiles = isConcept ? [] : filesWithChanges(parseFiles(response.files), selectedNode.sourceSnapshot);
      const designOptions = parseOptions(response.options);
      if (isDesign && designOptions.length !== 3) throw new Error('No llegaron las tres alternativas actualizadas. Puedes volver a intentarlo.');
      const filesModified = isDesign
        ? [...new Set(designOptions.flatMap((option) => Object.keys(option.updatedFiles)))]
        : proposedFiles.map((file) => file.fileName);

      patchProject(projectContext.id, (project) => ({
        ...project,
        knowledgeGraph: (project.knowledgeGraph ?? graph).map((node) => node.id === selectedNode.id ? {
          ...node,
          title: response.title || node.title,
          understanding: revisedUnderstanding,
          assumptions: Array.isArray(response.assumptions) ? response.assumptions.filter((item): item is string => typeof item === 'string') : node.assumptions,
          actionSummary: response.actionSummary || node.actionSummary,
          explanation: response.explanation || node.explanation,
          concept: response.concept || node.concept,
          conceptExample: response.conceptExample || node.conceptExample,
          ...(quiz ? { quiz, explanationLevel } : {}),
          filesModified,
          proposedFiles,
          designOptions,
          selectedDesignOption: null,
          committed: false
        } : node)
      }));
      setDesignChoice('A');
      setEditingUnderstanding(false);
      setQuizAnswer(null);
      setRightTab(isConcept || (!isDesign && proposedFiles.length === 0) ? 'guide' : 'proposal');
      setProposalFileName(proposedFiles[0]?.fileName ?? '');
      setReviewedProposalFiles((current) => ({
        ...current,
        [selectedNode.id]: proposedFiles.length > 0 ? [proposedFiles[0].fileName] : []
      }));
      setProposalReviewNotice('');
      setShowFullProposal(false);
      setExpandedComparison(false);
      setProposalLine(null);
      setProposalLineExplanation('');
      setShowLearningHint(false);
      showToast('Interpretación guardada y propuesta actualizada.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo actualizar la propuesta.');
    } finally {
      setUpdatingProposal(false);
    }
  };

  const adaptConceptExplanation = async () => {
    if (!projectContext || !selectedNode || selectedNode.actionType !== 'concept' || adaptingConcept) return;
    const levelLabel = explanationLevel === 'simple' ? 'Muy sencillo' : explanationLevel === 'technical' ? 'Técnico' : 'Desarrollador junior';
    setAdaptingConcept(true);
    setError('');
    try {
      const request = `Adapta la explicación del concepto al nivel "${levelLabel}". Conserva la pregunta original del usuario y el concepto ${selectedNode.concept}.
Petición: ${selectedNode.prompt}
Explicación actual: ${selectedNode.explanation}
Ejemplo actual: ${selectedNode.conceptExample}
Devuelve únicamente JSON válido con esta estructura: {"explanation":"...","conceptExample":"...","quiz":{"question":"...","options":["...","...","..."],"correctIndex":0,"feedbackExplanation":"..."}}. La pregunta debe comprobar el concepto, tener exactamente tres opciones y feedback inmediato claro.`;
      const raw = await callCodeJRAI(request, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: Object.entries(selectedNode.snapshot.fileContents).map(([name, content]) => ({ name, content }))
      });
      const response = parseResponse(raw);
      const quiz = parseQuiz(response.quiz);
      if (!quiz || !response.explanation) throw new Error('No se pudo adaptar la lección. Puedes volver a intentarlo.');
      patchProject(projectContext.id, (project) => ({
        ...project,
        knowledgeGraph: (project.knowledgeGraph ?? graph).map((node) => node.id === selectedNode.id
          ? { ...node, explanation: response.explanation || node.explanation, conceptExample: response.conceptExample || node.conceptExample, quiz, explanationLevel }
          : node)
      }));
      setQuizAnswer(null);
      showToast('Explicación adaptada al nivel seleccionado.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo adaptar la explicación.');
    } finally {
      setAdaptingConcept(false);
    }
  };

  const explainProposalLine = async (fileName: string, lineIndex: number, line: string, fileCode: string) => {
    if (!projectContext || !selectedNode) return;
    setProposalLine({ fileName, index: lineIndex });
    setProposalLineExplanation('');
    setProposalLineLoading(true);
    try {
      const raw = await callCodeJRAI(`Explica para una persona desarrolladora junior la línea ${lineIndex + 1} de ${fileName}.\nLínea: ${line}\nCódigo propuesto:\n${fileCode}\nExplica qué hace, por qué se añadió o cambió y cómo se conecta con el proyecto. Devuelve únicamente JSON: {"lineExplanation":"..."}.`, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: Object.entries(selectedNode.snapshot.fileContents).map(([name, content]) => ({ name, content }))
      });
      const response = parseResponse(raw);
      setProposalLineExplanation(response.lineExplanation || response.explanation || 'Esta línea participa en el comportamiento de la propuesta.');
    } catch (caught) {
      setProposalLineExplanation(caught instanceof Error ? caught.message : 'No se pudo explicar la línea seleccionada.');
    } finally {
      setProposalLineLoading(false);
    }
  };

  const commitFiles = (changes: FileChange[], explanation: string, title: string, option?: 'A' | 'B' | 'C') => {
    if (!projectContext || !selectedNode) return;
    const source = selectedNode.sourceSnapshot;
    const fileContents = { ...source.fileContents };
    const files = new Set(source.files);
    const changedLines = { ...source.changedLines };
    const changeKinds = { ...source.changeKinds };
    const unread = new Set(source.unreadChanges);
    const fileRecords: Array<{ fileName: string; explanation: string; previousCode: string; code: string }> = [];
    changes.forEach((change) => {
      const previousCode = fileContents[change.fileName] ?? '';
      const code = applyProjectFileUpdate(change.fileName, previousCode, change.code);
      if (code === previousCode) return;
      fileContents[change.fileName] = code;
      files.add(change.fileName);
      unread.add(change.fileName);
      const kinds = getChangedLineKinds(previousCode, code);
      changeKinds[change.fileName] = kinds;
      changedLines[change.fileName] = [...kinds.added, ...kinds.modified].sort((a, b) => a - b);
      fileRecords.push({ fileName: change.fileName, explanation: change.explanation, previousCode, code });
    });
    const snapshot: WorkspaceProjectSnapshot = {
      ...source,
      files: [...files],
      fileContents,
      unreadChanges: [...unread],
      changedLines,
      changeKinds,
      currentTask: shortTextSummary(title),
      decisions: [...source.decisions, { id: Date.now(), title: shortTextSummary(title), desc: explanation, status: 'confirmed' }],
      history: [...source.history, {
        step: source.history.length + 1,
        title: shortTextSummary(title),
        date: new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date()),
        status: 'Completado',
        details: { intention: selectedNode.prompt || selectedNode.understanding, explanation, files: fileRecords }
      }]
    };
    patchProject(projectContext.id, (project) => ({
      ...project,
      ...snapshot,
      knowledgeGraph: (project.knowledgeGraph ?? graph).map((node) => node.id === selectedNode.id ? { ...node, filesModified: fileRecords.map((item) => item.fileName), selectedDesignOption: option ?? node.selectedDesignOption, committed: true, snapshot } : node),
      activeKnowledgeNodeId: selectedNode.id
    }));
    showToast(fileRecords.length ? `Cambios integrados en ${fileRecords.map((item) => item.fileName).join(', ')}` : 'Etapa guardada en el grafo');
    if (fileRecords.length > 0) {
      const focusFile = fileRecords[0].fileName;
      const changedIndexes = [...(changeKinds[focusFile]?.added ?? []), ...(changeKinds[focusFile]?.modified ?? [])].sort((a, b) => a - b);
      setIsNodePanelOpen(false);
      setInspectionFile(focusFile);
      setFileAnimation({ fileName: focusFile, changedIndexes, revealedCount: 0, active: changedIndexes.length > 0 });
      setOverlay('files');
    }
  };

  const markProposalFileReviewed = (fileName: string) => {
    if (!selectedNode) return;
    setReviewedProposalFiles((current) => ({
      ...current,
      [selectedNode.id]: [...new Set([...(current[selectedNode.id] ?? []), fileName])]
    }));
    setProposalReviewNotice('');
  };

  const openProposalTab = () => {
    if (!selectedNode) return;
    setRightTab('proposal');
    const visibleFile = changedProposalFiles.find((file) => file.fileName === proposalFileName) ?? changedProposalFiles[0];
    if (visibleFile) markProposalFileReviewed(visibleFile.fileName);
  };

  const applyProposedFiles = () => {
    if (!selectedNode || changedProposalFiles.length === 0) return;
    if (unreviewedProposalFiles.length > 0) {
      setProposalReviewNotice(`Antes de aplicar, revisa cada archivo modificado. Pendientes: ${unreviewedProposalFiles.map((file) => file.fileName).join(', ')}.`);
      return;
    }
    setProposalReviewNotice('');
    commitFiles(changedProposalFiles, selectedNode.explanation, selectedNode.title);
  };

  const applyDesign = () => {
    if (!selectedNode || !selectedDesign || applyingOption) return;
    setApplyingOption(true);
    try {
      const changes = Object.entries(selectedDesign.updatedFiles).flatMap(([fileName, code]) => typeof code === 'string' ? [{ fileName, code, explanation: `${selectedDesign.label}: ${selectedDesign.summary}` }] : []);
      commitFiles(changes, `${selectedDesign.summary} ${selectedDesign.considerations}`.trim(), `${selectedNode.title} — ${selectedDesign.label}`, selectedDesign.id);
    } finally { setApplyingOption(false); }
  };

  const explainLine = async (line: string, index: number) => {
    if (!projectContext || !selectedNode) return;
    setLineHelpLoading(true);
    setLineHelp({ index, explanation: '' });
    try {
      const raw = await callCodeJRAI(`Explica para un desarrollador junior esta línea ${index + 1} de ${inspectionFile}:\n${line}\nResponde únicamente JSON: {"lineExplanation":"explicación concreta y pedagógica"}.`, { name: projectContext.name, objective: projectContext.objective, files: activeFiles });
      const parsed = parseResponse(raw);
      setLineHelp({ index, explanation: parsed.lineExplanation || parsed.explanation || 'Esta línea participa en la lógica del archivo.' });
    } catch (caught) { setLineHelp({ index, explanation: caught instanceof Error ? caught.message : 'No se pudo explicar esta línea.' }); }
    finally { setLineHelpLoading(false); }
  };

  const openFiles = () => { setInspectionFile(shownFiles[0] ?? 'index.html'); setLineHelp(null); setFileAnimation(null); setOverlay('files'); };
  const closeOverlay = () => {
    if (overlay === 'files' && projectContext && selectedNode) {
      patchProject(projectContext.id, (project) => ({
        ...project,
        unreadChanges: (project.unreadChanges ?? []).filter((file) => file !== inspectionFile),
        knowledgeGraph: (project.knowledgeGraph ?? graph).map((node) => node.id === selectedNode.id ? { ...node, snapshot: { ...node.snapshot, unreadChanges: node.snapshot.unreadChanges.filter((file) => file !== inspectionFile) } } : node)
      }));
    }
    setOverlay(null);
    setLineHelp(null);
    setFileAnimation(null);
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-[#f5f7fb] text-slate-900">
      <header className="z-30 shrink-0 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 md:px-8">
          <div className="flex w-full min-w-0 items-center gap-3 rounded-2xl bg-[#041329] px-3 py-2 sm:w-auto">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#041329] shadow-sm"><img src={logo} alt="CODE JR" className="h-full w-full rounded-xl object-cover" /></div>
            <div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-[.2em] text-sky-300">CODE JR</p><h1 className="truncate text-sm font-bold text-white sm:text-base">Co-construye tu proyecto</h1></div>
          </div>
          <div className="ml-auto flex w-full items-center justify-end gap-2 sm:w-auto">
            <div className="relative">
              <label htmlFor="workspace-project" className="sr-only">Proyecto activo</label>
              <select id="workspace-project" value={activeProjectId ?? ''} onChange={(event) => { const selected = projects.find((project) => project.id === event.target.value); if (selected) onSelectProject(selected); }} className="max-w-[42vw] appearance-none rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-9 text-xs font-semibold text-slate-700 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100 sm:max-w-52 sm:text-sm">
                <option value="" disabled>Sin proyecto</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select><ChevronDown className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            </div>
            <button type="button" onClick={onCreateProject} className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100"><Plus className="h-4 w-4" /><span className="hidden sm:inline">Nuevo proyecto</span></button>
            <button type="button" disabled={!projectContext} onClick={openFiles} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><Code2 className="h-4 w-4" /><span className="hidden md:inline">Archivos</span></button>
            <button type="button" disabled={!projectContext} onClick={() => setOverlay('preview')} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><Eye className="h-4 w-4" /><span className="hidden md:inline">Vista previa</span></button>
          </div>
        </div>
      </header>

      <main className="flex min-h-0 w-full flex-1 flex-col px-3 py-2 md:px-4">
        {!projectContext ? (
          <section className="mx-auto my-auto max-w-3xl rounded-3xl border border-blue-100 bg-white p-8 text-center shadow-sm md:p-12">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600"><Sparkles className="h-8 w-8" /></div>
            <p className="mt-6 text-xs font-extrabold uppercase tracking-[.2em] text-blue-600">Tu espacio de construcción</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-slate-900">Una idea puede tomar muchos caminos.</h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-slate-600">Describe lo que quieres crear, resolver o aprender. CODE JR te acompaña con propuestas explicadas, y tú decides cómo evoluciona tu proyecto.</p>
            <button type="button" onClick={onCreateProject} className="mt-7 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700"><Plus className="h-4 w-4" />Crear mi proyecto</button>
          </section>
        ) : <>
          <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2"><Activity className="h-4 w-4 shrink-0 text-blue-600" /><h2 className="truncate text-sm font-bold text-slate-800">Piensa, prueba y aprende en cada paso</h2><span className="hidden text-xs text-slate-400 sm:inline">· {projectContext.name} · Describe, crea, corrige o aprende</span></div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500"><GitBranch className="h-3.5 w-3.5 text-violet-500" />Cada idea abre una rama</div>
          </div>

          <div className="relative min-h-0 flex-1">
            <section className="absolute inset-0 flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Grafo de conocimiento del proyecto">
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-2"><div><h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900"><GitBranch className="h-4 w-4 text-violet-600" />Mapa de decisiones</h3><p className="mt-0.5 text-[11px] text-slate-500"></p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">{graph.length} {graph.length === 1 ? 'etapa' : 'etapas'}</span></div>
              <div ref={graphCanvasRef} className="relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-[radial-gradient(#dbe3ef_1px,transparent_1px)] [background-size:22px_22px]" onPointerDown={handleGraphPointerDown} onPointerMove={handleGraphPointerMove} onPointerUp={stopGraphPan} onPointerCancel={stopGraphPan} onWheel={handleGraphWheel} onDoubleClick={handleGraphDoubleClick} onContextMenu={(event) => { if (!(event.target as HTMLElement).closest('[data-floating-panel]')) event.preventDefault(); }}>
                <div className="absolute left-0 top-0" style={{ width: layout.width, height: layout.height, transform: `translate(${graphView.x}px, ${graphView.y}px) scale(${graphView.zoom})`, transformOrigin: 'top left' }}>
                <svg className="pointer-events-none absolute inset-0" width={layout.width} height={layout.height} aria-hidden="true"><defs><marker id="graph-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#94a3b8" /></marker></defs>{graph.filter((node) => node.parentId).map((node) => { const parent = layout.positions.get(node.parentId!); const child = layout.positions.get(node.id); if (!parent || !child) return null; const pending = isPendingNode(node); const x1 = parent.x + 260; const y1 = parent.y + 79; const x2 = child.x - 8; const y2 = child.y + 79; const bend = Math.max(45, (x2 - x1) / 2); return <path key={node.id} d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`} fill="none" stroke="#aab7ca" strokeWidth="2" strokeDasharray={pending ? '6 5' : undefined} markerEnd="url(#graph-arrow)" />; })}</svg>
                {graph.map((node) => { const point = layout.positions.get(node.id); if (!point) return null; const selected = selectedNode?.id === node.id; const pending = isPendingNode(node); const hasCode = hasGeneratedCode(node); return <button key={node.id} type="button" onMouseEnter={() => setHoveredNodeId(node.id)} onMouseLeave={() => setHoveredNodeId((current) => current === node.id ? null : current)} onClick={() => selectNode(node)} aria-pressed={selected} className={`absolute flex h-[158px] w-[262px] flex-col justify-between gap-2 rounded-2xl border bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${ACTION_NODE_SURFACES[node.actionType]} ${pending ? 'border-dashed' : 'border-solid'} ${selected ? `ring-4 ${ACTION_SELECTED_RINGS[node.actionType]}` : 'hover:brightness-[.99]'}`} style={{ left: point.x, top: point.y }}>
                  <div className="flex min-h-0 flex-1 flex-col justify-between gap-1.5">
                    <div className="flex items-center justify-between gap-2"><span className={`rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${ACTION_COLORS[node.actionType]}`}>{actionLabel(node.actionType)}</span><span className="truncate text-[10px] text-slate-400">{node.filesModified.length ? node.filesModified.join(', ') : 'sin archivos'}</span></div>
                    <p className="line-clamp-2 text-sm font-bold leading-5 text-slate-900">{node.title}</p>
                    <div className="flex min-h-5 items-center gap-1.5 truncate text-[10px] font-semibold text-violet-700"><BookOpen className="h-3 w-3 shrink-0" /><span className="truncate">{node.concept || 'Concepto por descubrir'}</span></div>
                  </div>
                  <div className="flex min-h-7 shrink-0 items-center justify-between gap-2 border-t border-slate-100 pt-1.5">
                    {pending && <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2 py-1 text-[9px] font-extrabold text-amber-800"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Pendiente</span>}
                    {hasCode && node.committed && <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-extrabold text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Integrado</span>}
                    {!hasCode && <span aria-hidden="true" className="h-5" />}
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${selected ? ACTION_COLORS[node.actionType] : 'bg-slate-100 text-slate-400'}`}>{node.parentId ? <ArrowRight className="h-3 w-3" /> : <Layers3 className="h-3 w-3" />}</span>
                  </div>
                </button>; })}

              </div>
                {showRouteSummary && selectedNode && routePoint && <div role="status" aria-live="polite" className={`pointer-events-none absolute z-30 w-[min(288px,calc(100%-1.5rem))] rounded-xl border bg-white p-3 shadow-xl ${ACTION_NODE_SURFACES[selectedNode.actionType]}`} style={{ left: routeCardLeft, top: routeCardTop }}>
                  <p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-slate-500">Resumen de la rama</p>
                  <p className="mt-1 text-[11px] font-semibold leading-4 text-slate-800">{routeDecisionSummary}</p>
                  <p className="mt-2 break-words text-[10px] leading-4 text-slate-700"><span className="font-bold">Hito anterior:</span> {previousRouteStep?.title ?? 'Inicio del proyecto'}</p>
                  <p className="mt-1 text-[10px] font-semibold text-slate-700">{routeSteps} pasos | {routeFiles.length} {routeFiles.length === 1 ? 'archivo tocado' : 'archivos tocados'}</p>
                  <p className="mt-2 whitespace-normal break-words text-[11px] leading-4 text-slate-700"><span className="font-bold">Aporta:</span> {selectedNode.actionSummary}</p>
                </div>}
                <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur">
                  <button type="button" aria-label="Alejar grafo" onClick={() => { const bounds = graphCanvasRef.current?.getBoundingClientRect(); if (bounds) zoomAtPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, 0.85); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-lg font-semibold text-slate-600 hover:bg-slate-100">−</button>
                  <span className="min-w-12 text-center text-[10px] font-bold tabular-nums text-slate-500">{Math.round(graphView.zoom * 100)}%</span>
                  <button type="button" aria-label="Acercar grafo" onClick={() => { const bounds = graphCanvasRef.current?.getBoundingClientRect(); if (bounds) zoomAtPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, 1.18); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-lg font-semibold text-slate-600 hover:bg-slate-100">+</button>
                  <span className="mx-0.5 h-5 border-l border-slate-200" />
                  <button type="button" onClick={() => centerGraph()} className="rounded-lg px-2.5 py-2 text-[10px] font-bold text-blue-700 hover:bg-blue-50">Centrar mapa</button>
                  <button type="button" disabled={!selectedNode} onClick={() => selectedNode && centerGraph(selectedNode.id)} className="whitespace-nowrap rounded-lg px-2.5 py-2 text-[10px] font-bold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40">Ir al nodo activo</button>
                  <button type="button" disabled={!lastActiveBranchNode} onClick={() => { if (lastActiveBranchNode) { selectNode(lastActiveBranchNode); centerGraph(lastActiveBranchNode.id); } }} className="whitespace-nowrap rounded-lg px-2.5 py-2 text-[10px] font-bold text-violet-700 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-40">Ir al último nodo</button>
                </div>
              </div>
            </section>

            {isNodePanelOpen && selectedNode && <aside data-floating-panel className={`absolute bottom-3 top-3 z-20 flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl ${ACTION_PANEL_SURFACES[selectedNode.actionType]} ${isExpandedComparison ? 'left-3 right-3' : 'right-3 w-[min(460px,calc(100%-1.5rem))]'}`} aria-label="Detalle de la etapa seleccionada">
              {selectedNode ? <>
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-2"><div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-blue-600">Nodo seleccionado</p><h3 className="truncate text-sm font-extrabold leading-5 text-slate-900">{selectedNode.title}</h3></div><div className="flex shrink-0 items-center gap-2"><span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${ACTION_COLORS[selectedNode.actionType]}`}>{actionLabel(selectedNode.actionType)}</span>{selectedNode.actionType === 'design' && rightTab === 'proposal' && <button type="button" onClick={() => setExpandedComparison((expanded) => !expanded)} className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3 py-2 text-[10px] font-extrabold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-violet-800 hover:shadow-md active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2">{expandedComparison ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}{expandedComparison ? 'Reducir panel' : 'Ampliar comparación'}</button>}<button type="button" onClick={() => { setIsNodePanelOpen(false); setExpandedComparison(false); }} aria-label="Cerrar panel del nodo" title="Cerrar panel" className="ml-1 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button></div></div>
                <div className="flex shrink-0 gap-1 border-b border-slate-100 px-3 pt-2" role="tablist" aria-label="Información del nodo">
                  <button type="button" role="tab" aria-selected={rightTab === 'guide'} onClick={() => setRightTab('guide')} className={`rounded-t-lg px-3 py-2 text-xs font-bold ${rightTab === 'guide' ? 'border-b-2 border-blue-600 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>Comprensión y guía</button>
                  {selectedNode.actionType !== 'concept' && (selectedNode.actionType === 'design' || changedProposalFiles.length > 0) && <button type="button" role="tab" aria-selected={rightTab === 'proposal'} onClick={openProposalTab} className={`inline-flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-xs font-bold ${rightTab === 'proposal' ? 'border-b-2 border-blue-600 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>{selectedNode.actionType === 'design' ? `Opciones de diseño (${selectedNode.designOptions.length})` : `Propuesta de código (${changedProposalFiles.length})`}{isPendingNode(selectedNode) && unreviewedProposalFiles.length > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />{unreviewedProposalFiles.length} por revisar</span>}</button>}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-3" role="tabpanel">
                  {rightTab === 'guide' || selectedNode.actionType === 'concept' ? <div className="space-y-3">
                    <section className="rounded-xl border border-slate-200 bg-white p-3"><div className="flex items-center justify-between gap-2"><h4 className="flex items-center gap-2 text-xs font-extrabold text-violet-900"><MessageSquareText className="h-4 w-4" />Cómo te entendí</h4><button type="button" onClick={() => setEditingUnderstanding((editing) => !editing)} disabled={updatingProposal} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-50"><Pencil className="h-3 w-3" />{editingUnderstanding ? 'Cerrar edición' : 'Editar'}</button></div>
                      {editingUnderstanding ? <><textarea autoFocus disabled={updatingProposal} value={selectedNode.understanding} onChange={(event) => patchProject(projectContext.id, (project) => ({ ...project, knowledgeGraph: (project.knowledgeGraph ?? graph).map((node) => node.id === selectedNode.id ? { ...node, understanding: event.target.value } : node) }))} className="mt-2 min-h-[72px] w-full rounded-lg border border-violet-200 bg-white p-2.5 text-xs leading-5 text-slate-700 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 disabled:opacity-60" aria-label="Editar cómo CODE JR entendió la solicitud" /><button type="button" disabled={updatingProposal || !selectedNode.understanding.trim()} onClick={() => { if (selectedNode.parentId) void updateProposalFromUnderstanding(); else setEditingUnderstanding(false); }} className="mt-2 inline-flex items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">{updatingProposal ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}{selectedNode.parentId ? 'Guardar y actualizar propuesta' : 'Guardar interpretación'}</button></> : <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-700">{selectedNode.understanding}</p>}
                      {selectedNode.assumptions.length > 0 && <div className="mt-2 border-t border-violet-200 pt-2"><p className="text-[10px] font-bold uppercase tracking-wide text-violet-800">Supuestos</p><ul className="mt-1 space-y-0.5">{selectedNode.assumptions.map((assumption) => <li key={assumption} className="text-xs leading-5 text-slate-700">• {assumption}</li>)}</ul></div>}
                    </section>
                    <section className="rounded-xl border border-slate-200 bg-white p-3"><h4 className="flex items-center gap-2 text-xs font-extrabold text-sky-900"><Sparkles className="h-4 w-4" />Qué hice y por qué</h4><p className="mt-2 text-xs font-semibold leading-5 text-slate-800">{selectedNode.actionSummary}</p><p className="mt-1 text-xs leading-5 text-slate-600">{selectedNode.explanation}</p><div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-sky-200 pt-2"><span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[10px] font-bold text-sky-800"><BookOpen className="h-3 w-3" />{selectedNode.concept}</span>{selectedNode.filesModified.map((file) => <span key={file} className="rounded-full bg-white px-2 py-1 font-mono text-[10px] text-slate-600">{file}</span>)}</div>{selectedNode.conceptExample && <details className="mt-2"><summary className="cursor-pointer text-[11px] font-bold text-sky-800">Ver ejemplo del concepto</summary><pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-950 p-3 text-[11px] leading-5 text-slate-100">{selectedNode.conceptExample}</pre></details>}</section>
                    {selectedNode.actionType === 'concept' && <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div><h4 className="text-xs font-extrabold text-amber-950">Ajusta y comprueba lo aprendido</h4><p className="mt-0.5 text-[10px] text-amber-900/75">Elige un nivel y CODE JR adapta la explicación y la pregunta.</p></div>
                        <div className="flex items-center gap-2">
                          <label htmlFor="concept-explanation-level" className="sr-only">Nivel de explicación</label>
                          <select id="concept-explanation-level" value={explanationLevel} onChange={(event) => { setExplanationLevel(event.target.value as ConceptExplanationLevel); setQuizAnswer(null); }} className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-amber-950 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100">
                            <option value="simple">Muy sencillo</option><option value="junior">Desarrollador junior</option><option value="technical">Técnico</option>
                          </select>
                          <button type="button" onClick={() => void adaptConceptExplanation()} disabled={adaptingConcept} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-2.5 py-1.5 text-[10px] font-bold text-white transition hover:bg-amber-800 disabled:opacity-50">{adaptingConcept ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}{adaptingConcept ? 'Adaptando...' : 'Adaptar explicación'}</button>
                        </div>
                      </div>
                      {selectedNode.quiz ? <div className="mt-3 border-t border-amber-200 pt-3">
                        <p className="text-xs font-bold leading-5 text-slate-800">{selectedNode.quiz.question}</p>
                        <div className="mt-2 grid gap-1.5">{selectedNode.quiz.options.map((option, index) => {
                          const answered = quizAnswer !== null;
                          const isCorrect = index === selectedNode.quiz?.correctIndex;
                          const isChosen = quizAnswer === index;
                          const optionStyle = !answered ? 'border-amber-200 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50' : isCorrect ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : isChosen ? 'border-rose-300 bg-rose-50 text-rose-900' : 'border-slate-200 bg-white/70 text-slate-500';
                          return <button key={`${index}-${option}`} type="button" onClick={() => setQuizAnswer(index)} aria-pressed={isChosen} className={`rounded-lg border px-2.5 py-2 text-left text-[11px] leading-4 transition ${optionStyle}`}><span className="mr-2 font-extrabold">{String.fromCharCode(65 + index)}.</span>{option}{answered && isCorrect && <span className="ml-2 text-[9px] font-extrabold uppercase">Correcta</span>}</button>;
                        })}</div>
                        {quizAnswer !== null && <p role="status" className={`mt-2 rounded-lg px-2.5 py-2 text-[11px] leading-5 ${quizAnswer === selectedNode.quiz.correctIndex ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900'}`}><strong>{quizAnswer === selectedNode.quiz.correctIndex ? '¡Muy bien!' : 'Revisa la idea:'}</strong> {selectedNode.quiz.feedbackExplanation}{quizAnswer !== selectedNode.quiz.correctIndex && <span className="block font-semibold">La respuesta correcta es: {selectedNode.quiz.options[selectedNode.quiz.correctIndex]}</span>}</p>}
                      </div> : <p className="mt-3 rounded-lg bg-white/75 px-3 py-2 text-[11px] text-amber-900">Adapta la explicación para generar una pregunta breve sobre este concepto.</p>}
                    </section>}
                    {selectedNode.committed && selectedNode.parentId && <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"><Check className="h-4 w-4" />Cambios integrados en esta rama.</div>}
                    {isPendingNode(selectedNode) && changedProposalFiles.length > 0 && <button type="button" onClick={openProposalTab} className="inline-flex w-fit items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 transition hover:border-blue-300 hover:bg-blue-100"><Eye className="h-4 w-4" />Revisar cambios ({changedProposalFiles.length} archivos)</button>}
                    {selectedNode.actionType === 'design' && <button type="button" onClick={() => setRightTab('proposal')} className="text-xs font-bold text-violet-700 hover:underline">Comparar propuestas visuales →</button>}
                  </div> : <div className="space-y-3">
                    {selectedNode.actionType === 'design' ? <>
                      {expandedComparison ? <div className="grid grid-cols-1 gap-2 md:grid-cols-3">{selectedNode.designOptions.map((option) => <article key={option.id} className={`min-w-0 overflow-hidden rounded-xl border ${designChoice === option.id ? 'border-violet-400 ring-2 ring-violet-100' : 'border-slate-200'}`}>
                        <button type="button" onClick={() => setDesignChoice(option.id)} aria-pressed={designChoice === option.id} className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left"><span className="truncate text-xs font-extrabold text-slate-800">{option.label}</span><span className="shrink-0 rounded-md bg-violet-50 px-2 py-1 text-[10px] font-bold text-violet-800">{designChoice === option.id ? 'Seleccionada' : `Opción ${option.id}`}</span></button>
                        <iframe title={`Vista previa ${option.label}`} className="h-[min(48vh,500px)] w-full border-y border-slate-100 bg-white" sandbox="allow-scripts" scrolling="no" srcDoc={previewDocument(selectedNode.sourceSnapshot, option.updatedFiles['style.css'], option.updatedFiles['index.html'], true)} />
                        <div className="p-2.5"><p className="line-clamp-2 text-[11px] leading-4 text-slate-600">{option.summary}</p>{option.pros.length > 0 && <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-emerald-700">{option.pros.slice(0, 2).join(' · ')}</p>}</div>
                      </article>)}</div> : <>
                        <div className="flex gap-2" role="tablist" aria-label="Alternativas de diseño">{selectedNode.designOptions.map((option) => <button key={option.id} type="button" role="tab" aria-selected={designChoice === option.id} onClick={() => setDesignChoice(option.id)} className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-bold ${designChoice === option.id ? 'border-violet-300 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-500'}`}>Opción {option.id}</button>)}</div>
                        {selectedDesign && <><div className="flex items-center justify-between gap-2"><h4 className="truncate text-xs font-bold text-slate-800">{selectedDesign.label}</h4><span className="shrink-0 text-[10px] font-semibold text-violet-700">Vista previa escalada</span></div><iframe title={`Vista previa ${selectedDesign.label}`} className="h-[min(36vh,360px)] w-full rounded-lg border border-slate-200 bg-white" sandbox="allow-scripts" scrolling="no" srcDoc={previewDocument(selectedNode.sourceSnapshot, selectedDesign.updatedFiles['style.css'], selectedDesign.updatedFiles['index.html'], true)} /><p className="line-clamp-2 text-[11px] leading-4 text-slate-600">{selectedDesign.summary}</p>{selectedDesign.pros.length > 0 && <p className="line-clamp-2 text-[10px] leading-4 text-emerald-700">Ventajas: {selectedDesign.pros.slice(0, 2).join(' · ')}</p>}{selectedDesign.considerations && <p className="line-clamp-1 text-[10px] leading-4 text-slate-500">A considerar: {selectedDesign.considerations}</p>}</>}
                      </>}
                      {!selectedNode.committed && selectedDesign && <button type="button" onClick={applyDesign} disabled={applyingOption} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">{applyingOption ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Consolidar opción {designChoice}</button>}
                    </> : changedProposalFiles.length > 0 ? <>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-[11px] font-extrabold text-slate-800">Revisión de archivos</strong><span className={`text-[10px] font-bold ${allProposalFilesReviewed ? 'text-emerald-700' : 'text-amber-800'}`}>{reviewedFilesForNode.filter((name) => changedProposalFiles.some((file) => file.fileName === name)).length} de {changedProposalFiles.length} revisados</span></div><p className="mt-1 text-[10px] leading-4 text-slate-600">{allProposalFilesReviewed ? 'Ya revisaste todos los cambios. Puedes aplicarlos al proyecto.' : 'Abre cada archivo modificado y revisa sus líneas antes de aplicar.'}</p></div>
                      {proposalReviewNotice && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-950">{proposalReviewNotice}</p>}
                      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Archivos modificados en esta propuesta">{changedProposalFiles.map((file) => { const isReviewed = reviewedFileSet.has(file.fileName); const isSelected = (changedProposalFiles.find((entry) => entry.fileName === proposalFileName)?.fileName ?? changedProposalFiles[0].fileName) === file.fileName; return <button key={file.fileName} type="button" role="tab" aria-selected={isSelected} onClick={() => { setProposalFileName(file.fileName); markProposalFileReviewed(file.fileName); setShowFullProposal(false); setProposalLine(null); setProposalLineExplanation(''); setShowLearningHint(false); }} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-bold ${isSelected ? 'border-blue-300 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{file.fileName}{isReviewed && <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Revisado" />}</button>; })}</div>
                      {(() => {
                        const file = changedProposalFiles.find((entry) => entry.fileName === proposalFileName) ?? changedProposalFiles[0];
                        const previousCode = selectedNode.sourceSnapshot.fileContents[file.fileName] ?? '';
                        const finalCode = applyProjectFileUpdate(file.fileName, previousCode, file.code);
                        const lines = finalCode.split('\n');
                        const lineKinds = getChangedLineKinds(previousCode, finalCode);
                        const changedIndexes = [...lineKinds.added, ...lineKinds.modified].sort((a, b) => a - b);
                        const shownIndexes = showFullProposal ? lines.map((_, index) => index) : changedIndexes;
                        const currentLineIndex = proposalLine?.fileName === file.fileName && changedIndexes.includes(proposalLine.index) ? proposalLine.index : changedIndexes[0];
                        const selectedLine = typeof currentLineIndex === 'number' ? lines[currentLineIndex] ?? '' : '';
                        const hasLineExplanation = proposalLine?.fileName === file.fileName && proposalLine.index === currentLineIndex && proposalLineExplanation;
                        return <>
                          <div className="flex items-center justify-between gap-2"><p className="text-xs leading-5 text-slate-600">{file.explanation}</p>{changedIndexes.length < lines.length && <button type="button" onClick={() => { setShowFullProposal((shown) => !shown); setProposalLine(null); setProposalLineExplanation(''); }} className="shrink-0 text-[10px] font-bold text-blue-700 hover:underline">{showFullProposal ? 'Ver solo cambios' : 'Ver código completo'}</button>}</div>
                          <div className="flex gap-3 px-1 text-[9px] font-semibold uppercase tracking-wide"><span className="text-emerald-700">● Nueva</span><span className="text-amber-700">● Sobrescrita</span></div>
                          <div className="max-h-[min(30vh,260px)] overflow-y-auto rounded-lg bg-slate-950 p-2 font-mono text-[11px] leading-5 text-slate-100" aria-label={showFullProposal ? `Código completo de ${file.fileName}` : `Líneas nuevas o modificadas de ${file.fileName}`}>
                            {shownIndexes.map((index) => { const isAdded = lineKinds.added.includes(index); const isModified = lineKinds.modified.includes(index); return <div key={index} className={`flex gap-3 whitespace-pre-wrap break-words rounded px-1 ${isAdded ? 'border-l-2 border-emerald-400 bg-emerald-500/20 text-emerald-200' : isModified ? 'border-l-2 border-amber-400 bg-amber-500/20 text-amber-200' : 'text-slate-400'}`}><span className="w-8 shrink-0 select-none text-right text-slate-500">{index + 1}</span><span>{lines[index] || ' '}</span></div>; })}
                          </div>
                          {!showFullProposal && changedIndexes.length > 0 && <section className="rounded-lg border border-sky-100 bg-sky-50/70 p-2.5"><div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-extrabold uppercase tracking-wide text-sky-900">Aprendizaje rápido</span><label htmlFor="proposal-line-select" className="sr-only">Línea del cambio para explicar</label><select id="proposal-line-select" value={currentLineIndex ?? ''} onChange={(event) => { const index = Number(event.target.value); setProposalLine({ fileName: file.fileName, index }); setProposalLineExplanation(''); }} className="min-w-0 flex-1 rounded-md border border-sky-200 bg-white px-2 py-1 text-[10px] text-slate-700">{changedIndexes.map((index) => <option key={index} value={index}>Línea {index + 1}: {(lines[index] ?? '').trim().slice(0, 58)}</option>)}</select><button type="button" disabled={proposalLineLoading} onClick={() => typeof currentLineIndex === 'number' && explainProposalLine(file.fileName, currentLineIndex, selectedLine, finalCode)} className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-2 py-1.5 text-[10px] font-bold text-white hover:bg-sky-800 disabled:opacity-50">{proposalLineLoading ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <CircleHelp className="h-3 w-3" />}Explicar línea</button></div>
                            <p className="mt-1.5 text-[10px] leading-4 text-slate-600">Este fragmento se conecta con {selectedNode.concept} en {file.fileName}{selectedNode.filesModified.length > 1 ? ` y ${selectedNode.filesModified.filter((name) => name !== file.fileName).join(', ')}` : ''}.</p>
                            {hasLineExplanation && <p className="mt-2 rounded-md bg-white px-2.5 py-2 text-[11px] leading-5 text-slate-700">{proposalLineExplanation}</p>}
                            <button type="button" onClick={() => setShowLearningHint((shown) => !shown)} className="mt-1 text-[10px] font-semibold text-sky-800 hover:underline">{showLearningHint ? 'Ocultar pregunta' : 'Pregunta rápida: ¿qué cambiaría si editas esta línea?'}</button>{showLearningHint && <p className="mt-1 text-[10px] leading-4 text-slate-600">Observa el valor o la condición de la línea y piensa qué comportamiento del proyecto depende de ella.</p>}
                          </section>}
                        </>;
                      })()}
                      {!selectedNode.committed && <button type="button" onClick={applyProposedFiles} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-blue-800 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"><Check className="h-4 w-4" />Aplicar al proyecto</button>}
                    </> : <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">Esta etapa no incluye una propuesta de código. Puedes continuar la conversación o volver a la guía.</p>}
                  </div>}
                </div>
              </> : <p className="p-4 text-sm text-slate-500">Selecciona un nodo del mapa.</p>}
            </aside>}
          </div>

        </>}
      </main>

      <div className="z-20 shrink-0 border-t border-slate-200 bg-white/95 px-4 py-2 backdrop-blur-xl md:px-8">
        <form onSubmit={submitPrompt} className="mx-auto max-w-[1300px]">
          {selectedHasPendingChanges && <p role="status" className="mb-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">Este paso aún no se aplica. Si envías otra idea, se creará una nueva rama desde el paso anterior aplicado.</p>}
          <p title={promptGuidance} className="mb-1 truncate text-[10px] leading-4 text-slate-500">{promptGuidance}</p>
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5" aria-label="Frases de inicio rápido">
            <span className="mr-0.5 text-[10px] font-semibold text-slate-400">Puedes empezar con:</span>
            <button type="button" disabled={!projectContext || loading} onClick={() => insertPromptStarter('Quiero agregar ')} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-medium text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-50">Quiero agregar...</button>
            <button type="button" disabled={!projectContext || loading} onClick={() => insertPromptStarter('Cuando pruebo ..., pasa que ')} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-medium text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-50">Algo falla cuando...</button>
            <button type="button" disabled={!projectContext || loading} onClick={() => insertPromptStarter('Quiero mejorar el diseño visual para que ')} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-medium text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-50">Mejorar diseño...</button>
            <button type="button" disabled={!projectContext || loading} onClick={() => insertPromptStarter('Explícame cómo funciona ')} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-medium text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-50">Aprender concepto...</button>
            {showDiagnosticStarter && <button type="button" disabled={!projectContext || loading} onClick={() => insertPromptStarter('Esperaba que ..., pero ocurrió que ')} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800 transition hover:border-amber-300 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50">Detallar qué esperaba vs. qué ocurrió</button>}
          </div>
          <div className={`flex items-center gap-2 rounded-xl border bg-white px-2 py-1 shadow-sm transition focus-within:border-blue-300 focus-within:ring-4 focus-within:ring-blue-100 ${!projectContext ? 'border-slate-200 opacity-70' : 'border-slate-300'}`}>
            <label htmlFor="workspace-prompt" className="sr-only">Cuéntale a CODE JR qué quieres hacer</label>
            <textarea ref={promptInputRef} id="workspace-prompt" value={prompt} onChange={(event) => { setPrompt(event.target.value); promptSelectionRef.current = event.currentTarget.selectionStart; }} onSelect={(event) => { promptSelectionRef.current = event.currentTarget.selectionStart; }} onBlur={(event) => { promptSelectionRef.current = event.currentTarget.selectionStart; }} disabled={!projectContext || loading} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={projectContext ? 'Cuéntale a CODE JR qué quieres hacer, corregir, diseñar o aprender…' : 'Crea un proyecto para comenzar a conversar'} rows={1} className="max-h-20 min-h-[42px] flex-1 resize-y border-0 bg-transparent px-2 py-2 text-sm leading-5 text-slate-800 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed" />
            <button type="submit" disabled={!projectContext || !prompt.trim() || loading} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45">{loading ? <><LoaderCircle className="h-4 w-4 animate-spin" /><span className="hidden sm:inline">CODE JR está pensando</span></> : <>Enviar idea <Send className="h-3.5 w-3.5" /></>}</button>
          </div>
          <p className="mt-1 text-[10px] text-slate-400">Enter para enviar · Shift + Enter para nueva línea</p>
        </form>
      </div>

      {error && <div role="alert" className="fixed bottom-36 left-1/2 z-40 flex max-w-[min(680px,90vw)] -translate-x-1/2 items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-xl"><CircleHelp className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="Cerrar error"><X className="h-4 w-4" /></button></div>}

      {overlay && projectContext && selectedNode && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-sm md:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeOverlay(); }}><section role="dialog" aria-modal="true" aria-label={overlay === 'files' ? 'Archivos del proyecto' : 'Vista previa del proyecto'} className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ${overlay === 'files' ? 'max-w-5xl' : 'max-w-6xl'}`}>
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3 md:px-5"><div><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-blue-600">{projectContext.name} · {selectedNode.title}</p><h3 className="mt-0.5 text-base font-extrabold text-slate-900">{overlay === 'files' ? 'Archivos en esta etapa' : 'Vista previa real'}</h3></div><div className="flex items-center gap-2">{isInspectionAnimating && <div className="flex items-center gap-2"><span className="hidden text-[10px] text-slate-500 sm:inline">Revelando líneas {animationRevealedCount}/{animationTotal}</span><button type="button" onClick={() => setFileAnimation((current) => current ? { ...current, active: false, revealedCount: current.changedIndexes.length } : current)} className="rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50">Mostrar todo al instante</button></div>}<button type="button" onClick={closeOverlay} aria-label="Cerrar ventana" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div></header>
        {overlay === 'files' ? <><div className="flex min-h-12 flex-wrap items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-3 py-2">{shownFiles.map((file) => <button key={file} type="button" onClick={() => { setInspectionFile(file); setLineHelp(null); setFileAnimation(null); patchProject(projectContext.id, (project) => ({ ...project, unreadChanges: (project.unreadChanges ?? []).filter((item) => item !== file) })); }} className={`shrink-0 rounded-lg px-3 py-2 font-mono text-xs font-semibold ${inspectionFile === file ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-white'}`}>{file}{selectedNode.snapshot.unreadChanges.includes(file) && <span className="ml-2 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />}</button>)}</div><div className="flex items-center gap-3 border-b border-slate-800 bg-slate-900 px-4 py-1.5 text-[9px] font-semibold uppercase tracking-wide"><span className="text-emerald-300">● Nueva línea</span><span className="text-amber-300">● Línea sobrescrita</span></div><div className="min-h-0 flex-1 overflow-auto bg-[#0b1220] p-2 font-mono text-xs leading-6 md:p-4"><div className="min-w-max">{inspectionContent.split('\n').map((line, index) => { const isNew = inspectionLineKinds.added.includes(index) || (!inspectionLineKinds.modified.includes(index) && inspectionChanged.includes(index)); const isOverwritten = inspectionLineKinds.modified.includes(index); const revealIndex = fileAnimation?.fileName === inspectionFile ? fileAnimation.changedIndexes.indexOf(index) : -1; const hiddenUntilRevealed = isInspectionAnimating && revealIndex >= animationRevealedCount; return <div key={index} className={`group flex min-h-6 transition-opacity duration-300 ${hiddenUntilRevealed ? 'opacity-0' : 'opacity-100'} ${isNew ? 'border-l-2 border-emerald-400 bg-emerald-500/15 text-emerald-200' : isOverwritten ? 'border-l-2 border-amber-400 bg-amber-500/15 text-amber-200' : 'text-slate-200'} ${lineHelp?.index === index ? 'ring-1 ring-sky-400' : ''}`}><span className="sticky left-0 w-12 shrink-0 select-none bg-[#0b1220] pr-3 text-right text-slate-500">{index + 1}</span><button type="button" onClick={() => explainLine(line, index)} className="whitespace-pre pr-6 text-left hover:text-sky-200" title="Pedir explicación de esta línea">{hiddenUntilRevealed ? ' ' : (line || ' ')}</button></div>; })}</div></div>{lineHelp && <div className="border-t border-slate-700 bg-slate-900 px-5 py-3 text-sm text-sky-100"><p className="text-[10px] font-extrabold uppercase tracking-wide text-sky-300">{inspectionFile} · línea {lineHelp.index + 1}</p><p className="mt-1 leading-6">{lineHelpLoading ? 'CODE JR está preparando una explicación…' : lineHelp.explanation}</p></div>}</> : <div className="min-h-0 flex-1 bg-slate-100 p-3 md:p-5"><iframe title={`Vista previa de ${projectContext.name}`} className="h-full min-h-[60vh] w-full rounded-xl border border-slate-200 bg-white shadow-sm" sandbox="allow-scripts" srcDoc={previewDocument(selectedNode.snapshot)} /></div>}
        <footer className="flex items-center justify-between border-t border-slate-200 px-4 py-3"><span className="text-xs text-slate-500">{overlay === 'files' ? 'Pulsa una línea para pedir una explicación.' : 'Vista renderizada con los archivos de esta rama.'}</span><button type="button" onClick={closeOverlay} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-700">Cerrar</button></footer>
      </section></div>}
    </div>
  );
}
