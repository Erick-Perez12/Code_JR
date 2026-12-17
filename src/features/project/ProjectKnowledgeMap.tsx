import { BookOpen, GitBranch, Lightbulb, Target } from 'lucide-react';
import { useState } from 'react';
import type { HistoryFileChange, Project } from '../../types';

interface JourneyEntry {
  id: string;
  kind: 'Etapa' | 'Decisión';
  title: string;
  date: string;
  summary: string;
  concepts: string[];
  files: string[];
  fileChanges: HistoryFileChange[];
  status?: string;
}

const CONCEPT_RULES: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Formularios y validación', pattern: /form|valid|correo|contrase[nñ]a|input|campo/ },
  { label: 'DOM y eventos', pattern: /dom|queryselector|event|evento|listener|click|bot[oó]n/ },
  { label: 'Estructura HTML', pattern: /html|etiqueta|estructura|sem[aá]ntic/ },
  { label: 'CSS y diseño visual', pattern: /css|dise[nñ]|estilo|color|responsive|media quer/ },
  { label: 'Depuración', pattern: /error|debug|correcci[oó]n|falla|diagn[oó]stic/ },
  { label: 'APIs y asincronía', pattern: /api|fetch|promise|async|await|dato[s]? remoto/ },
  { label: 'Accesibilidad', pattern: /accesib|a11y|contraste|teclado|aria|lector de pantalla/ }
];

function relatedConcepts(source: string, fileNames: string[], fallback: string[]): string[] {
  const normalized = source.toLowerCase();
  const matches = CONCEPT_RULES.filter(({ pattern }) => pattern.test(normalized)).map(({ label }) => label);
  if (matches.length) return matches;
  const fromFiles = fileNames.flatMap((name) => {
    if (/\.html?$/i.test(name)) return ['Estructura HTML'];
    if (/\.css$/i.test(name)) return ['CSS y diseño visual'];
    if (/\.(?:m?js|ts)$/i.test(name)) return ['JavaScript y lógica'];
    return [];
  });
  return Array.from(new Set(fromFiles.length ? fromFiles : fallback)).slice(0, 3);
}

export default function ProjectKnowledgeMap({ projectContext }: { projectContext: Project }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeConcept, setActiveConcept] = useState<string | null>(null);
  const fallbackConcept = projectContext.technologies[0] ?? 'Fundamentos web';
  const entries: JourneyEntry[] = [
    ...projectContext.history.map((item, index) => {
      const files = item.details?.files.map((file) => file.fileName) ?? [];
      const source = [item.title, item.details?.intention, item.details?.explanation, files.join(' ')].join(' ');
      return {
        id: `history-${item.step}-${index}`,
        kind: 'Etapa' as const,
        title: item.title,
        date: item.date,
        summary: item.details?.intention || item.details?.explanation || 'Etapa registrada en el historial del proyecto.',
        concepts: relatedConcepts(source, files, [fallbackConcept]),
        files,
        fileChanges: item.details?.files ?? [],
        status: item.status
      };
    }),
    ...projectContext.decisions.map((decision, index) => ({
      id: `decision-${decision.id}-${index}`,
      kind: 'Decisión' as const,
      title: decision.title,
      date: 'Decisión del proyecto',
      summary: decision.desc,
      concepts: relatedConcepts(`${decision.title} ${decision.desc}`, [], [fallbackConcept]),
      files: [],
      fileChanges: [],
      status: decision.status === 'confirmed' ? 'Aceptada' : 'Descartada'
    }))
  ];
  const concepts = Array.from(new Set(entries.flatMap((entry) => entry.concepts)));
  const visibleEntries = activeConcept
    ? entries.filter((entry) => entry.concepts.includes(activeConcept))
    : entries;
  const selectedEntry = visibleEntries.find((entry) => entry.id === selectedId) ?? visibleEntries[0];

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Mapa de conocimiento y decisiones del proyecto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-blue-800">
            <GitBranch className="h-4 w-4" aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Construcción del conocimiento</span>
          </div>
          <h2 className="mt-1 text-lg font-bold text-slate-900">Recorrido del proyecto</h2>
          <p className="mt-1 text-xs text-slate-500">Explora las etapas y decisiones; cada nodo conecta los cambios con conceptos web relacionados.</p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{entries.length} hitos</span>
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="Filtrar por concepto relacionado">
        <button type="button" aria-pressed={activeConcept === null} onClick={() => setActiveConcept(null)} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold ${activeConcept === null ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
          Todo el recorrido
        </button>
        {concepts.map((concept) => (
          <button key={concept} type="button" aria-pressed={activeConcept === concept} onClick={() => setActiveConcept(activeConcept === concept ? null : concept)} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors ${activeConcept === concept ? 'border-violet-600 bg-violet-600 text-white' : 'border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100'}`}>
            {concept}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.8fr)]">
        <div className="max-h-80 space-y-2 overflow-y-auto border-l-2 border-slate-200 py-1 pl-3">
          {visibleEntries.map((entry, index) => {
            const isSelected = selectedEntry?.id === entry.id;
            const Icon = entry.kind === 'Etapa' ? BookOpen : Target;
            return (
              <button key={entry.id} type="button" aria-pressed={isSelected} onClick={() => setSelectedId(entry.id)} className={`flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors ${isSelected ? 'border-blue-300 bg-blue-50 ring-1 ring-blue-100' : 'border-transparent bg-slate-50 hover:border-slate-200 hover:bg-white'}`}>
                <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${entry.kind === 'Etapa' ? 'bg-blue-600 text-white' : 'bg-violet-100 text-violet-800'}`}>
                  {entry.kind === 'Etapa' ? index + 1 : <Icon className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{entry.kind}</span>
                    <span className="text-[10px] text-slate-400">{entry.date}</span>
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold text-slate-800">{entry.title}</span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {entry.concepts.map((concept) => <span key={concept} className="rounded bg-white px-1.5 py-0.5 text-[9px] font-medium text-violet-700">{concept}</span>)}
                  </span>
                </span>
              </button>
            );
          })}
          {visibleEntries.length === 0 && <p className="px-2 py-4 text-xs text-slate-500">No hay hitos conectados con ese concepto todavía.</p>}
        </div>

        {selectedEntry && (
          <article className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 text-blue-800">
              <Lightbulb className="h-4 w-4" aria-hidden="true" />
              <span className="text-[10px] font-bold uppercase tracking-wide">{selectedEntry.kind} seleccionado</span>
            </div>
            <h3 className="mt-2 text-sm font-bold text-slate-900">{selectedEntry.title}</h3>
            {selectedEntry.status && <p className="mt-1 text-[10px] font-semibold text-slate-500">Estado: {selectedEntry.status}</p>}
            <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{selectedEntry.summary}</p>
            {selectedEntry.files.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-3">
                <h4 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Archivos relacionados</h4>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {selectedEntry.files.map((file) => <span key={file} className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-700">{file}</span>)}
                </div>
              </div>
            )}
            {selectedEntry.fileChanges.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                <h4 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Qué cambió</h4>
                {selectedEntry.fileChanges.map((change) => (
                  <details key={change.fileName} className="rounded-lg border border-slate-200 bg-white">
                    <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-700">{change.fileName}</summary>
                    <div className="space-y-2 border-t border-slate-100 p-3">
                      <p className="text-[11px] leading-relaxed text-slate-600">{change.explanation}</p>
                      <pre className="max-h-40 overflow-auto rounded bg-slate-950 p-2 font-mono text-[10px] leading-relaxed text-emerald-100"><code>{change.code}</code></pre>
                    </div>
                  </details>
                ))}
              </div>
            )}
            <div className="mt-3 border-t border-slate-200 pt-3">
              <h4 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Conceptos conectados</h4>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {selectedEntry.concepts.map((concept) => <button key={concept} type="button" onClick={() => setActiveConcept(concept)} className="rounded-full bg-violet-100 px-2 py-1 text-[10px] font-semibold text-violet-800 hover:bg-violet-200">{concept}</button>)}
              </div>
            </div>
          </article>
        )}
      </div>
    </section>
  );
}
