import type { KnowledgeGraphNode, KnowledgeActionType, Project, WorkspaceProjectSnapshot } from '../../types';

export function createWorkspaceSnapshot(project: Project): WorkspaceProjectSnapshot {
  return {
    files: [...project.files],
    fileContents: { ...project.fileContents },
    unreadChanges: [...(project.unreadChanges ?? [])],
    changedLines: Object.fromEntries(Object.entries(project.changedLines ?? {}).map(([name, lines]) => [name, [...lines]])),
    changeKinds: Object.fromEntries(Object.entries(project.changeKinds ?? {}).map(([name, kinds]) => [name, { added: [...kinds.added], modified: [...kinds.modified] }])),
    currentTask: project.currentTask,
    decisions: [...project.decisions],
    history: [...project.history]
  };
}

export function createProjectRootNode(project: Project): KnowledgeGraphNode {
  const snapshot = createWorkspaceSnapshot(project);
  return {
    id: `root-${project.id}`,
    parentId: null,
    createdAt: new Date().toISOString(),
    prompt: project.objective,
    title: project.name,
    actionType: 'project',
    concept: 'Estructura del proyecto',
    understanding: project.objective,
    assumptions: ['Usaremos los archivos iniciales del proyecto como punto de partida.'],
    actionSummary: 'Se prepararon los archivos base para empezar a construir.',
    explanation: 'HTML define la estructura, CSS su apariencia y JavaScript la interacción.',
    conceptExample: '',
    filesModified: [...project.files],
    proposedFiles: [],
    designOptions: [],
    selectedDesignOption: null,
    committed: true,
    sourceSnapshot: snapshot,
    snapshot
  };
}

export function classifyPrompt(prompt: string): { type: KnowledgeActionType; label: string } {
  const text = prompt.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/\b(error|falla|fallo|bug|correg|arregl|no funciona|problema|diagnostic)/i.test(text)) return { type: 'fix', label: 'Correcci\u00f3n' };
  if (/\b(explica|aprender|aprende|entiend|que es|concepto|como funciona|por que)/i.test(text)) return { type: 'concept', label: 'Concepto' };

  const createsFeature = /\b(crea|crear|constru\w*|implement\w*|desarroll\w*|program\w*|gener\w*|hacer|haz)\b/i.test(text);
  const asksForNewFeature = /\b(quiero|necesito)\b.{0,32}\b(un|una|nuevo|nueva)\b/i.test(text);
  const addsNamedFeature = /\b(agrega|anade|incluye)\s+(?:un|una|nuevo|nueva)\b/i.test(text);
  const namesFeature = /\b(formulari|calculador|componente|funcionalidad|boton|tarjeta|menu|modal|pagina|seccion|widget|validacion|busqueda|carrito|registro|login)\w*/i.test(text);
  if (namesFeature && (createsFeature || asksForNewFeature || addsNamedFeature)) return { type: 'feature', label: 'Funcionalidad' };
  if (/\b(revis|auditor|calidad|seguridad|accesibilidad|analiza el codigo)\b/i.test(text)) return { type: 'review', label: 'Revisi\u00f3n' };
  if (/\b(diseno|color|estilo|css|apariencia|visual|responsive|movil|interfaz|tipografia|espaciado)\b/i.test(text)) return { type: 'design', label: 'Dise\u00f1o' };
  return { type: 'feature', label: 'Funcionalidad' };
}

export function actionLabel(type: KnowledgeActionType): string {
  return ({ project: 'Proyecto', feature: 'Funcionalidad', fix: 'Corrección', design: 'Diseño', concept: 'Concepto', review: 'Revisión' })[type];
}
