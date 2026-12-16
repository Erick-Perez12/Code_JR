import { AlertTriangle, BookOpen, ChevronRight, Code2, Compass, FolderPlus, Layers, Play, RotateCcw, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { AppTab, HomeViewProps } from '../../types';

const TASK_CARDS: {
  tab: AppTab;
  title: string;
  description: string;
  action: string;
  icon: LucideIcon;
  iconStyle: string;
  accentStyle: string;
  hoverStyle: string;
}[] = [
  {
    tab: 'generate',
    title: 'Crear una funcionalidad',
    description: '"Quiero agregar algo nuevo a mi proyecto."',
    action: 'Iniciar asistente guiado',
    icon: Sparkles,
    iconStyle: 'bg-blue-100 text-blue-600',
    accentStyle: 'text-blue-600',
    hoverStyle: 'hover:border-blue-500'
  },
  {
    tab: 'fix',
    title: 'Corregir un problema',
    description: '"Algo no funciona como esperaba en mi código."',
    action: 'Analizar error y diff',
    icon: AlertTriangle,
    iconStyle: 'bg-rose-100 text-rose-600',
    accentStyle: 'text-rose-600',
    hoverStyle: 'hover:border-rose-500'
  },
  {
    tab: 'design',
    title: 'Mejorar mi diseño',
    description: '"Quiero mejorar la apariencia o experiencia visual."',
    action: 'Explorar 3 alternativas',
    icon: Layers,
    iconStyle: 'bg-cyan-100 text-cyan-600',
    accentStyle: 'text-cyan-600',
    hoverStyle: 'hover:border-cyan-500'
  },
  {
    tab: 'learn',
    title: 'Aprender un concepto',
    description: '"Quiero entender algo antes de utilizarlo."',
    action: 'Explicación + Quiz interactivo',
    icon: BookOpen,
    iconStyle: 'bg-emerald-100 text-emerald-600',
    accentStyle: 'text-emerald-600',
    hoverStyle: 'hover:border-emerald-500'
  },
  {
    tab: 'review',
    title: 'Revisar mi código',
    description: '"Quiero saber si mi código puede mejorarse."',
    action: 'Auditoría de calidad y a11y',
    icon: Code2,
    iconStyle: 'bg-purple-100 text-purple-600',
    accentStyle: 'text-purple-600',
    hoverStyle: 'hover:border-purple-500'
  }
];

export default function HomeView({ setActiveTab, projectContext, onCreateProject }: HomeViewProps) {
  const [blockedTask, setBlockedTask] = useState('');
  const hasProject = projectContext !== null;

  const handleTaskClick = (tab: AppTab, taskName: string) => {
    if (!hasProject) {
      setBlockedTask(taskName);
      return;
    }
    setActiveTab(tab);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {projectContext ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 p-8 text-white shadow-xl">
          <div className="pointer-events-none absolute -right-10 -bottom-10 h-64 w-64 rounded-full bg-white/5 blur-2xl" />
          <div className="relative z-10 space-y-2">
            <div className="inline-flex items-center space-x-2 rounded-full border border-blue-400/30 bg-blue-500/30 px-3 py-1 text-xs font-semibold text-blue-200">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Asistencia Adaptativa HCI</span>
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight">¿En qué quieres trabajar hoy?</h1>
            <p className="max-w-2xl text-sm leading-relaxed text-blue-100">
              CODE JR te acompaña paso a paso según lo que necesitas hacer. No necesitas saber escribir el prompt perfecto: la interfaz se adapta a ti.
            </p>
          </div>
        </div>
      ) : (
        <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-blue-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <FolderPlus className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Sin proyecto</span>
              <h1 className="mt-1 text-xl font-bold text-slate-900">Comienza creando tu primer proyecto</h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">Crea un espacio para guardar tus archivos y desbloquear las tareas de CODE JR.</p>
            </div>
          </div>
          <button type="button" onClick={onCreateProject} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
            <FolderPlus className="h-4 w-4" />
            Crear mi primer proyecto
          </button>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="flex items-center space-x-2 text-lg font-bold text-slate-800">
          <Compass className="h-5 w-5 text-blue-600" />
          <span>¿En qué quieres trabajar hoy?</span>
        </h2>

        {!hasProject && (
          <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-amber-950 sm:flex-row sm:items-center sm:justify-between" role="status">
            <div>
              <p className="text-sm font-semibold">Crea un proyecto para desbloquear estas tareas.</p>
              {blockedTask && <p className="mt-0.5 text-xs">Para usar “{blockedTask}”, primero crea tu proyecto.</p>}
            </div>
            <button type="button" onClick={onCreateProject} className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500">
              <FolderPlus className="h-3.5 w-3.5" />
              Crear proyecto
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {TASK_CARDS.map((task) => {
            const Icon = task.icon;
            return (
              <button
                key={task.tab}
                type="button"
                aria-disabled={!hasProject}
                title={!hasProject ? 'Crea un proyecto para desbloquear' : undefined}
                onClick={() => handleTaskClick(task.tab, task.title)}
                className={`group flex flex-col justify-between rounded-xl border bg-white p-5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${hasProject ? `border-slate-200 ${task.hoverStyle} hover:shadow-lg` : 'cursor-not-allowed border-slate-200 opacity-55 grayscale-[0.2]'}`}
              >
                <div className="space-y-3">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-lg transition-transform ${task.iconStyle} ${hasProject ? 'group-hover:scale-110' : ''}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className={`font-bold text-slate-900 ${hasProject ? task.accentStyle : ''}`}>{task.title}</h3>
                    <p className="mt-1 text-xs text-slate-500">{task.description}</p>
                  </div>
                </div>
                <div className={`mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold ${hasProject ? task.accentStyle : 'text-slate-400'}`}>
                  <span>{hasProject ? task.action : 'Crea un proyecto para desbloquear'}</span>
                  <ChevronRight className={`h-4 w-4 transition-transform ${hasProject ? 'group-hover:translate-x-1' : ''}`} />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {projectContext && (
        <section className="flex flex-col items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 p-5 text-white md:flex-row">
          <div className="flex items-center space-x-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-600/30 text-blue-400">
              <RotateCcw className="h-6 w-6 animate-spin-slow" />
            </div>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Continúa donde lo dejaste</span>
              <h4 className="text-base font-bold text-slate-100">{projectContext.currentTask}</h4>
              <p className="text-xs text-slate-400">{projectContext.history.length === 1 ? 'Proyecto creado recientemente' : `Último estado: Paso 1 completado en ${projectContext.name}`}</p>
            </div>
          </div>
          <button type="button" onClick={() => setActiveTab('generate')} className="flex w-full items-center justify-center space-x-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 md:w-auto">
            <Play className="h-4 w-4 fill-current" />
            <span>Continuar tarea</span>
          </button>
        </section>
      )}
    </div>
  );
}
