import type { HistoryViewProps } from '../../types';
import { useState } from 'react';
import type { HistoryStep } from '../../types';
import ProjectKnowledgeMap from './ProjectKnowledgeMap';

export default function HistoryView({ projectContext, showToast }: HistoryViewProps) {
  const [selectedStep, setSelectedStep] = useState<HistoryStep | null>(null);

  return (
    <div className="max-w-4xl mx-auto space-y-6">

      <ProjectKnowledgeMap projectContext={projectContext} />

      <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4">
        <div>
          <span className="text-xs text-slate-400 uppercase font-bold">Evolución de Decisiones</span>
          <h1 className="text-2xl font-bold text-slate-900">{projectContext.name}</h1>
          <p className="text-xs text-slate-500">Historial continuo de cambios y decisiones tomadas en el proyecto.</p>
        </div>

        {/* Timeline */}
        <div className="space-y-4 pt-2">
          {projectContext.history.map((item) => (
            <div key={item.step} className="flex items-start space-x-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs flex-shrink-0 mt-0.5">
                {item.step}
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-slate-800">{item.title}</h4>
                  <span className="text-[10px] text-slate-400">{item.date}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Estado: {item.status}</p>
              </div>
              <button 
                onClick={() => { setSelectedStep(item); showToast(`Detalle de la etapa ${item.step}.`, "info"); }}
                className="px-3 py-1 bg-white border border-slate-300 text-slate-700 rounded text-xs font-semibold hover:bg-slate-100"
              >
                Ver etapa
              </button>
            </div>
          ))}
        </div>
      </div>

      {selectedStep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedStep(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="history-detail-title" className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">Etapa {selectedStep.step} · {selectedStep.date}</span>
                <h2 id="history-detail-title" className="mt-1 text-xl font-bold text-slate-900">{selectedStep.title}</h2>
              </div>
              <button type="button" onClick={() => setSelectedStep(null)} aria-label="Cerrar detalle de etapa" className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">×</button>
            </div>

            {selectedStep.details ? (
              <div className="mt-5 space-y-5">
                <section className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-blue-900">Intención o recordatorio</h3>
                  <p className="mt-1 text-sm text-blue-950">{selectedStep.details.intention}</p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Explicación</h3>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{selectedStep.details.explanation}</p>
                </section>

                <section className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Archivos y cambios aplicados</h3>
                  {selectedStep.details.files.map((file) => (
                    <article key={file.fileName} className="overflow-hidden rounded-xl border border-slate-200">
                      <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                        <h4 className="font-mono text-sm font-semibold text-slate-800">{file.fileName}</h4>
                        <p className="mt-1 text-xs text-slate-600">{file.explanation}</p>
                      </div>
                      <div className="grid grid-cols-1 gap-px bg-slate-200 lg:grid-cols-2">
                        <div className="min-w-0 bg-slate-950 p-3">
                          <span className="mb-2 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Antes</span>
                          {file.previousCode ? (
                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-rose-200"><code>{file.previousCode}</code></pre>
                          ) : <p className="text-xs italic text-slate-500">Archivo nuevo</p>}
                        </div>
                        <div className="min-w-0 bg-slate-950 p-3">
                          <span className="mb-2 block text-[10px] font-bold uppercase tracking-wide text-emerald-400">Después</span>
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-emerald-100"><code>{file.code}</code></pre>
                        </div>
                      </div>
                    </article>
                  ))}
                </section>
              </div>
            ) : (
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Esta etapa no tiene un snapshot de código guardado. {selectedStep.title}</p>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}

// ==========================================================
// MODAL: CONTEXTO "LO QUE CODE JR RECUERDA" (CHEN ET AL. 2026)
// ==========================================================
