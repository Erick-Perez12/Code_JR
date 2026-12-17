import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import type { FixDiagnosis, FixErrorViewProps } from '../../types';
import { callCodeJRAI } from '../../services/aiService';
import CoConstructionFeedback from '../../components/CoConstructionFeedback';

function parseFixDiagnosis(rawResponse: string, allowedFiles: string[]): Omit<FixDiagnosis, 'projectId'> {
  const cleanedResponse = rawResponse.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const firstBrace = cleanedResponse.indexOf('{');
  const lastBrace = cleanedResponse.lastIndexOf('}');
  const jsonText = firstBrace >= 0 && lastBrace > firstBrace
    ? cleanedResponse.slice(firstBrace, lastBrace + 1)
    : cleanedResponse;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('CODE JR no devolvió un diagnóstico JSON válido. Inténtalo de nuevo.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('CODE JR no devolvió un diagnóstico válido. Inténtalo de nuevo.');
  }

  const response = parsed as Record<string, unknown>;
  const targetFile = typeof response.targetFile === 'string'
    ? response.targetFile.trim().replace(/\\/g, '/').split('/').pop() ?? ''
    : '';
  const requiredFields = ['problemTitle', 'diagnosis', 'currentCode', 'proposedCode', 'whyItChanged'] as const;
  if (requiredFields.some((field) => typeof response[field] !== 'string' || !(response[field] as string).trim())) {
    throw new Error('El diagnóstico recibido está incompleto. Inténtalo de nuevo.');
  }
  if (!allowedFiles.includes(targetFile)) {
    throw new Error('CODE JR indicó un archivo que no pertenece al proyecto. Inténtalo de nuevo.');
  }

  return {
    problemTitle: response.problemTitle as string,
    diagnosis: response.diagnosis as string,
    targetFile,
    currentCode: response.currentCode as string,
    proposedCode: response.proposedCode as string,
    whyItChanged: response.whyItChanged as string
  };
}

export default function FixErrorView({ projectContext, step, setStep, form, setForm, diagnosis, setDiagnosis, isAnalyzing, setIsAnalyzing, showToast, applyProjectCorrection }: FixErrorViewProps) {
  const [isGuidedDetailsOpen, setIsGuidedDetailsOpen] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const guidedDetails = [
    form.expected.trim() ? `¿Qué esperabas? ${form.expected.trim()}` : "",
    form.actual.trim() ? `¿Qué ocurre realmente? ${form.actual.trim()}` : "",
    form.code.trim() ? `Código relacionado:\n${form.code.trim()}` : "",
    form.errorMessage.trim() ? `Mensaje de consola: ${form.errorMessage.trim()}` : ""
  ].filter(Boolean);
  const completedProblem = [form.problem.trim(), ...guidedDetails].filter(Boolean).join("\n\n");

  const analyzeProblem = async () => {
    if (!completedProblem.trim()) {
      showToast('Describe el problema o completa alguno de los detalles antes de analizarlo.', 'error');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError('');
    setDiagnosis(null);
    try {
      const fileNames = projectContext.files;
      const prompt = `Analiza esta falla reportada por un desarrollador junior y compara con los archivos del proyecto incluidos en el contexto.\n\nDescripción de la falla:\n${completedProblem}\n\nDevuelve únicamente un objeto JSON válido con estas propiedades: {"problemTitle":"título breve del error","diagnosis":"explicación clara, causal y adaptada para un desarrollador junior","targetFile":"nombre exacto del archivo afectado","currentCode":"fragmento exacto y contiguo del archivo actual que contiene el error","proposedCode":"fragmento corregido para reemplazar currentCode","whyItChanged":"explicación pedagógica del cambio"}. targetFile debe ser uno de: ${fileNames.join(', ')}. currentCode debe coincidir exactamente con un fragmento de ese archivo para permitir la sustitución segura. No incluyas Markdown ni texto fuera del JSON.`;
      const rawResponse = await callCodeJRAI(prompt, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: fileNames.map((name) => ({
          name,
          content: projectContext.fileContents[name] ?? ''
        }))
      });
      const parsedDiagnosis = parseFixDiagnosis(rawResponse, fileNames);
      setDiagnosis({ ...parsedDiagnosis, projectId: projectContext.id });
      setStep('diff');
      showToast('✓ Análisis finalizado. Error localizado.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo conectar con CODE JR. Inténtalo de nuevo.';
      setAnalysisError(message);
      showToast(message, 'error');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">

      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div className="flex items-center space-x-2 text-sm">
          <span className="font-bold text-slate-800">Tarea:</span>
          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-xs font-semibold">Corregir un Problema</span>
        </div>
        <div className="flex items-center space-x-2 text-xs font-medium text-slate-500">
          <span className={step === 'form' ? 'text-rose-600 font-bold' : ''}>1. Descripción de la falla</span>
          <span>→</span>
          <span className={step === 'diff' ? 'text-rose-600 font-bold' : ''}>2. Diagnóstico y Diff Visual</span>
        </div>
      </div>

      <CoConstructionFeedback
        understanding={diagnosis ? `${diagnosis.problemTitle}: ${diagnosis.diagnosis}` : completedProblem || 'Quieres encontrar la causa de un problema en tu proyecto.'}
        assumptions={[
          'Asumo que el comportamiento esperado es el que describes en el reporte.',
          'La corrección debe conservar el comportamiento que ya funciona y limitarse al fragmento necesario.'
        ]}
        actions={diagnosis
          ? [`Localicé el fragmento relacionado en ${diagnosis.targetFile}.`, diagnosis.whyItChanged]
          : ['Contrasto el error con el código y los mensajes que compartiste.', 'Prepararé una explicación y un cambio pequeño que puedas revisar.']}
        reason="Ver la causa junto con el fragmento que cambia ayuda a aprender a depurar y a evaluar la corrección antes de aplicarla."
      />

      {step === 'form' && (
        <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Cuéntame qué está pasando</h2>
            <p className="text-xs text-slate-500 mt-1">Cuéntalo con tus propias palabras. Si quieres, puedes agregar más detalles en las preguntas opcionales.</p>
          </div>

          {!isGuidedDetailsOpen && (
            <div className="space-y-1.5">
              <label htmlFor="fix-problem" className="text-xs font-bold text-slate-700 uppercase tracking-wider">Describe tu problema o pega tu código/error aquí</label>
              <textarea
                id="fix-problem"
                rows={8}
                value={form.problem}
                onChange={(e) => setForm({ ...form, problem: e.target.value })}
                className="w-full min-h-48 px-3.5 py-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 leading-relaxed font-mono focus:outline-none focus:ring-2 focus:ring-rose-300 focus:border-rose-400 resize-y"
                placeholder={'Describe qué sucede, pega el código relacionado o copia aquí el mensaje de error.\n\nEjemplo: Al hacer clic en el botón no sucede nada. La consola muestra un error en addEventListener.'}
              />
            </div>
          )}

          <details
            open={isGuidedDetailsOpen}
            onToggle={(event) => {
              const isOpen = event.currentTarget.open;
              if (isGuidedDetailsOpen !== isOpen) setIsGuidedDetailsOpen(isOpen);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50"
          >
            <summary className="px-4 py-3 text-sm font-semibold text-slate-700 cursor-pointer hover:bg-slate-100 rounded-lg">
              🔍 Ayúdame a detallar el problema (Opcional)
            </summary>
            <div className="p-4 pt-1 space-y-4">
              <p className="text-xs text-slate-500">Completa solo lo que ayude a explicar el problema. Estos detalles se agregarán a tu descripción.</p>

              <div className="space-y-1.5">
                <label htmlFor="fix-expected" className="text-xs font-bold text-slate-700 uppercase">¿Qué esperabas?</label>
                <input
                  id="fix-expected"
                  type="text"
                  value={form.expected}
                  onChange={(e) => setForm({ ...form, expected: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-rose-300 focus:border-rose-400"
                  placeholder="Ej. Al hacer clic, debía abrirse el menú."
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="fix-actual" className="text-xs font-bold text-slate-700 uppercase">¿Qué ocurre realmente?</label>
                <input
                  id="fix-actual"
                  type="text"
                  value={form.actual}
                  onChange={(e) => setForm({ ...form, actual: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-rose-300 focus:border-rose-400"
                  placeholder="Ej. Al hacer clic no sucede nada."
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="fix-code" className="text-xs font-bold text-slate-700 uppercase">Código relacionado</label>
                <textarea
                  id="fix-code"
                  rows={4}
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono focus:ring-2 focus:ring-rose-300 focus:border-rose-400"
                  placeholder={'Pega aquí el fragmento relacionado.\nEj. boton.addEventListener("click", abrirMenu);'}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="fix-console" className="text-xs font-bold text-slate-700 uppercase">Mensaje de consola</label>
                <input
                  id="fix-console"
                  type="text"
                  value={form.errorMessage}
                  onChange={(e) => setForm({ ...form, errorMessage: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono text-rose-700 focus:ring-2 focus:ring-rose-300 focus:border-rose-400"
                  placeholder="Pega el mensaje de error si aparece uno."
                />
              </div>
            </div>
          </details>

          {guidedDetails.length > 0 && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4 space-y-1.5 animate-fade-in">
              <span className="block text-xs font-bold uppercase tracking-wider text-indigo-800">Descripción complementada</span>
              <p className="text-sm leading-relaxed text-indigo-950 whitespace-pre-wrap">{completedProblem}</p>
            </div>
          )}

          {isAnalyzing && (
            <div className="flex items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900" role="status" aria-live="polite">
              <div className="w-5 h-5 shrink-0 border-2 border-rose-600 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
              <p className="text-sm">CODE JR está revisando tus archivos y diagnosticando el error...</p>
            </div>
          )}

          {analysisError && !isAnalyzing && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900" role="alert">
              <p className="text-sm">{analysisError}</p>
              <button type="button" onClick={() => { void analyzeProblem(); }} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">
                Reintentar
              </button>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              onClick={() => { void analyzeProblem(); }}
              disabled={isAnalyzing}
              className="px-6 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-60 disabled:cursor-wait text-white rounded-lg font-semibold text-sm transition-colors flex items-center space-x-2"
            >
              <AlertTriangle className="w-4 h-4" />
              <span>{isAnalyzing ? 'Analizando...' : 'Analizar problema'}</span>
            </button>
          </div>
        </div>
      )}

      {step === 'diff' && diagnosis && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4">
            
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-xl font-bold text-slate-900">{diagnosis.problemTitle}</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {diagnosis.diagnosis}
              </p>
            </div>

            {/* Visual Code Diff Viewer */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-500 uppercase">Comparación visual de código (Diff)</h4>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Current Code Side */}
                <div className="bg-rose-950/20 border border-rose-300 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-rose-800 border-b border-rose-200 pb-1">
                    <span>Código Actual (Con error)</span>
                    <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                  </div>
                  <pre className="font-mono text-xs text-slate-800 bg-white p-2.5 rounded border border-rose-200 overflow-x-auto">
                    <code>{diagnosis.currentCode}</code>
                  </pre>
                </div>

                {/* Proposed Code Side */}
                <div className="bg-emerald-950/20 border border-emerald-300 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-800 border-b border-emerald-200 pb-1">
                    <span>Código Propuesto (Corregido)</span>
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  </div>
                  <pre className="font-mono text-xs text-slate-800 bg-white p-2.5 rounded border border-emerald-200 overflow-x-auto">
                    <code>{diagnosis.proposedCode}</code>
                  </pre>
                </div>
              </div>
            </div>

            {/* Why changed explanation */}
            <div className="p-3.5 bg-slate-100 rounded-lg border border-slate-200 text-xs text-slate-700 space-y-1">
              <span className="font-bold text-slate-900 block">¿Por qué cambió esto?</span>
              <p>{diagnosis.whyItChanged}</p>
            </div>

            {/* Buttons */}
            <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
              <button 
                onClick={() => applyProjectCorrection(
                  diagnosis.projectId,
                  diagnosis.targetFile,
                  diagnosis.currentCode,
                  diagnosis.proposedCode,
                  {
                    intention: diagnosis.problemTitle,
                    explanation: diagnosis.diagnosis + '\n\n' + diagnosis.whyItChanged
                  }
                )}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold transition-colors"
              >
                Aplicar corrección
              </button>
              <button 
                onClick={() => {
                  setStep('form');
                  showToast("↩ Cambio rechazado.", "error");
                }}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
              >
                Rechazar
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}

// ==========================================================
// TAREA 3 — MEJORAR DISEÑO (3 ALTERNATIVES EXPLORATION)
// ==========================================================
