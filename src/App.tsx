import { useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { Project, ToastMessage, ToastType } from './types';
import NewProjectModal from './components/modals/NewProjectModal';
import UnifiedWorkspace from './features/workspace/UnifiedWorkspace';
import { createProjectRootNode } from './features/workspace/graphModel';

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isCreateProjectModalOpen, setIsCreateProjectModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<ToastMessage | null>(null);

  const projectContext = projects.find((project) => project.id === activeProjectId) ?? null;

  const showToast = (text: string, type: ToastType = 'success') => {
    setToastMessage({ text, type });
    window.setTimeout(() => setToastMessage(null), 3500);
  };

  const createProject = (created: Project) => {
    const project = {
      ...created,
      knowledgeGraph: [createProjectRootNode(created)],
      activeKnowledgeNodeId: `root-${created.id}`
    };
    setProjects((current) => [...current, project]);
    setActiveProjectId(project.id);
    setIsCreateProjectModalOpen(false);
    showToast(`Proyecto “${project.name}” creado y seleccionado.`);
  };

  const selectProject = (selected: Project) => {
    setProjects((current) => current.map((project) => {
      if (project.id !== selected.id || project.knowledgeGraph?.length) return project;
      return {
        ...project,
        knowledgeGraph: [createProjectRootNode(project)],
        activeKnowledgeNodeId: `root-${project.id}`
      };
    }));
    setActiveProjectId(selected.id);
  };

  return (
    <>
      <UnifiedWorkspace
        projects={projects}
        activeProjectId={activeProjectId}
        projectContext={projectContext}
        setProjects={setProjects}
        onSelectProject={selectProject}
        onCreateProject={() => setIsCreateProjectModalOpen(true)}
        showToast={showToast}
      />

      {isCreateProjectModalOpen && (
        <NewProjectModal
          onClose={() => setIsCreateProjectModalOpen(false)}
          onCreate={createProject}
        />
      )}

      {toastMessage && (
        <div className="fixed bottom-36 right-6 z-[60] max-w-sm animate-fade-in" role={toastMessage.type === 'error' ? 'alert' : 'status'}>
          <div className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium text-white shadow-xl ${toastMessage.type === 'error' ? 'border-rose-500 bg-rose-600' : 'border-slate-700 bg-slate-900'}`}>
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            <span>{toastMessage.text}</span>
            <button type="button" onClick={() => setToastMessage(null)} aria-label="Cerrar mensaje" className="ml-2 rounded p-1 text-slate-300 hover:bg-white/10"><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </>
  );
}
