import { FolderPlus } from 'lucide-react';

export default function ProjectRequiredNotice({ onCreateProject, title = 'Crea un proyecto primero' }: { onCreateProject: () => void; title?: string }) {
  return (
    <section className="mx-auto flex min-h-[55vh] max-w-3xl flex-col items-center justify-center rounded-2xl border border-blue-200 bg-white p-8 text-center shadow-sm">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
        <FolderPlus className="h-7 w-7" />
      </div>
      <h1 className="mt-5 text-2xl font-bold text-slate-900">{title}</h1>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
        Crea tu primer proyecto para guardar archivos, contexto y el historial de tus cambios. Después podrás usar las tareas de CODE JR con ese proyecto.
      </p>
      <button type="button" onClick={onCreateProject} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
        <FolderPlus className="h-4 w-4" />
        Crear mi primer proyecto
      </button>
    </section>
  );
}
