import { ChevronRight, X, Check, Info } from 'lucide-react';
import { useRef, useState } from 'react';
import type { CodeInspection, GenerateFeatureViewProps, GenerateFileChange, GenerateSolution } from '../../types';
import { callCodeJRAI } from '../../services/aiService';
import { getChangedLineIndexes, getContextualLineIndexes } from '../../utils/codeDiff';
import CoConstructionFeedback from '../../components/CoConstructionFeedback';

function resolveProjectFile(requestedFile: string, code: string, projectFiles: string[], language = '') {
  const normalizedRequestedFile = requestedFile.trim().replace(/\\/g, '/').split('/').pop() ?? '';
  if (projectFiles.includes(normalizedRequestedFile)) return normalizedRequestedFile;
  if (/^[\w.-]+\.(?:html?|css|m?js|ts|json)$/i.test(normalizedRequestedFile)) return normalizedRequestedFile;

  if (/html|xml/i.test(language) && projectFiles.includes('index.html')) return 'index.html';
  if (/css/i.test(language) && projectFiles.includes('style.css')) return 'style.css';
  if (/javascript|typescript|\bjs\b|\bts\b/i.test(language) && projectFiles.includes('script.js')) return 'script.js';
  if (/<(!doctype|html|head|body|main|section|div|form|button)\b/i.test(code) && projectFiles.includes('index.html')) {
    return 'index.html';
  }
  if (/(^|\n)\s*(@media|:[\w-]+\s*\{|[.#][\w-]+\s*\{)/.test(code) && projectFiles.includes('style.css')) {
    return 'style.css';
  }
  return projectFiles.includes('script.js') ? 'script.js' : projectFiles[0] ?? 'script.js';
}

function uniqueFileChanges(files: GenerateFileChange[]): GenerateFileChange[] {
  const byFileName = new Map<string, GenerateFileChange>();
  files.forEach((file) => byFileName.set(file.fileName, file));
  return Array.from(byFileName.values());
}

function parseLineExplanation(response: string): string {
  const trimmed = response.trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed: unknown = JSON.parse(trimmed.slice(start, end + 1));
      if (parsed && typeof parsed === 'object') {
        const explanation = (parsed as Record<string, unknown>).explanation;
        if (typeof explanation === 'string' && explanation.trim()) return explanation.trim();
      }
    } catch {
      // Keep the readable response if the model did not return the requested JSON.
    }
  }
  return trimmed;
}

function parseGenerateResponse(rawResponse: string, request: string, projectFiles: string[]): GenerateSolution {
  const trimmedResponse = rawResponse.trim();
  const unfencedResponse = trimmedResponse
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const jsonStart = unfencedResponse.indexOf('{');
  const jsonEnd = unfencedResponse.lastIndexOf('}');
  const jsonCandidate = jsonStart >= 0 && jsonEnd > jsonStart
    ? unfencedResponse.slice(jsonStart, jsonEnd + 1)
    : unfencedResponse;

  try {
    const parsed: unknown = JSON.parse(jsonCandidate);
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const summary = typeof record.summary === 'string' && record.summary.trim() ? record.summary.trim() : request;
      const responseFiles = Array.isArray(record.files) ? record.files : [];
      const files: GenerateFileChange[] = responseFiles.flatMap((entry) => {
        if (!entry || typeof entry !== 'object') return [];
        const file = entry as Record<string, unknown>;
        const code = typeof file.code === 'string' ? file.code.trim() : '';
        if (!code) return [];
        const requestedFile = typeof file.fileName === 'string'
          ? file.fileName
          : typeof file.targetFile === 'string' ? file.targetFile : '';
        return [{
          fileName: resolveProjectFile(requestedFile, code, projectFiles),
          explanation: typeof file.juniorExplanation === 'string'
            ? file.juniorExplanation.trim()
            : typeof file.explanation === 'string' ? file.explanation.trim() : '',
          code
        }];
      });

      if (!files.length && typeof record.code === 'string' && record.code.trim()) {
        const code = record.code.trim();
        files.push({
          fileName: resolveProjectFile(typeof record.targetFile === 'string' ? record.targetFile : '', code, projectFiles),
          explanation: typeof record.juniorExplanation === 'string' ? record.juniorExplanation.trim() : '',
          code
        });
      }

      if (files.length) {
        return { problem: summary, files: uniqueFileChanges(files) };
      }
    }
  } catch {
    // If the model returns readable Markdown instead of JSON, parse its code fence below.
  }

  const codeBlocks = Array.from(trimmedResponse.matchAll(/```([\w.+-]*)\s*\r?\n([\s\S]*?)```/g));
  if (!codeBlocks.length) {
    throw new Error('CODE JR no devolvió un bloque de código. Inténtalo de nuevo.');
  }

  const explanation = trimmedResponse.replace(/```[\w.+-]*\s*\r?\n[\s\S]*?```/g, '').trim();
  const files = codeBlocks.map((codeBlock) => ({
    fileName: resolveProjectFile('', codeBlock[2].trim(), projectFiles, codeBlock[1]),
    explanation,
    code: codeBlock[2].trim()
  }));
  return {
    problem: request,
    files: uniqueFileChanges(files)
  };
}

interface RequestInterpretation {
  objective: string;
  expectedBehavior: string;
  elementsAndInteraction: string[];
  assumptions: string[];
  probableFiles: string[];
}

function inferProbableFiles(request: string, projectFiles: string[]): string[] {
  const normalized = request.toLowerCase();
  const probable = new Set<string>();
  if (/html|form|formulario|p[aá]gina|interfaz|campo|bot[oó]n|elemento/.test(normalized)) probable.add('index.html');
  if (/css|estil|color|dise[nñ]o|responsive|visual/.test(normalized)) probable.add('style.css');
  if (/javascript|\bjs\b|valid|clic|click|interacci[oó]n|funci[oó]n|calcular|mostrar|guardar|buscar|filtrar|comport/.test(normalized)) probable.add('script.js');
  if (!probable.size) probable.add('script.js');
  const existingFiles = Array.from(probable).filter((name) => projectFiles.includes(name));
  return existingFiles.length ? existingFiles : [projectFiles[0] ?? 'script.js'];
}

function parseRequestInterpretation(rawResponse: string, request: string, projectFiles: string[]): RequestInterpretation {
  const firstBrace = rawResponse.indexOf('{');
  const lastBrace = rawResponse.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) throw new Error('La respuesta no contiene JSON.');
  const parsed: unknown = JSON.parse(rawResponse.slice(firstBrace, lastBrace + 1));
  if (!parsed || typeof parsed !== 'object') throw new Error('La interpretación no es válida.');
  const record = parsed as Record<string, unknown>;
  const asText = (value: unknown, fallback: string) => typeof value === 'string' && value.trim() ? value.trim() : fallback;
  const elements = Array.isArray(record.elementsAndInteraction)
    ? record.elementsAndInteraction.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : [];
  const allowedNames = new Set(projectFiles);
  const probableFiles = Array.isArray(record.probableFiles)
    ? record.probableFiles.flatMap((item) => {
      if (typeof item !== 'string') return [];
      const fileName = item.trim().replace(/\\/g, '/').split('/').pop() ?? '';
      return allowedNames.has(fileName) || /^[\w.-]+\.(?:html?|css|m?js|ts|json)$/i.test(fileName) ? [fileName] : [];
    })
    : [];
  const assumptions = Array.isArray(record.assumptions)
    ? record.assumptions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : [];
  return {
    objective: asText(record.objective, request),
    expectedBehavior: asText(record.expectedBehavior, 'Cumplir el comportamiento descrito en la solicitud.'),
    elementsAndInteraction: elements.length ? elements : [request],
    assumptions: assumptions.length ? assumptions : ['Se conservará la estructura actual y solo se cambiará lo necesario para cumplir la solicitud.'],
    probableFiles: probableFiles.length ? Array.from(new Set(probableFiles)) : inferProbableFiles(request, projectFiles)
  };
}

function formatRequestInterpretation(interpretation: RequestInterpretation): string {
  return [
    'Objetivo: ' + interpretation.objective,
    'Comportamiento esperado: ' + interpretation.expectedBehavior,
    'Elementos e interacción: ' + interpretation.elementsAndInteraction.join('; '),
    'Supuestos de la IA por confirmar (no son requisitos): ' + interpretation.assumptions.join('; '),
    'Archivos probables: ' + interpretation.probableFiles.join(', ')
  ].join('\n\n');
}

function GenerateLoadingStatus({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-blue-900" role="status" aria-live="polite">
      <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" aria-hidden="true" />
      <p className="text-sm">{message}</p>
    </div>
  );
}

function FileChangeProposal({ file, currentContent, onInspectLine, codeInspection, lineExplanation, lineExplanationError, isExplainingLine, onExplainLine, onCloseLineInspection }: {
  file: GenerateFileChange;
  currentContent: string;
  onInspectLine: (inspection: CodeInspection) => void;
  codeInspection: CodeInspection | null;
  lineExplanation: string;
  lineExplanationError: string;
  isExplainingLine: boolean;
  onExplainLine: () => void;
  onCloseLineInspection: () => void;
}) {
  const [showFullFile, setShowFullFile] = useState(false);
  const changedLines = new Set(getChangedLineIndexes(currentContent, file.code));
  const visibleLines = showFullFile
    ? file.code.split('\n').map((_, index) => index)
    : getContextualLineIndexes(currentContent, file.code);
  const codeLines = file.code.split('\n');

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <h5 className="font-mono text-xs font-semibold text-slate-100">{file.fileName}</h5>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-medium text-slate-400">{changedLines.size} líneas modificadas</span>
          <button
            type="button"
            aria-pressed={!showFullFile}
            onClick={() => setShowFullFile(false)}
            className={!showFullFile ? 'rounded bg-slate-700 px-2 py-1 text-[10px] font-semibold text-white' : 'rounded px-2 py-1 text-[10px] font-medium text-slate-400 hover:bg-slate-800 hover:text-white'}
          >
            Fragmento modificado
          </button>
          <button
            type="button"
            aria-pressed={showFullFile}
            onClick={() => setShowFullFile(true)}
            className={showFullFile ? 'rounded bg-slate-700 px-2 py-1 text-[10px] font-semibold text-white' : 'rounded px-2 py-1 text-[10px] font-medium text-slate-400 hover:bg-slate-800 hover:text-white'}
          >
            Archivo completo
          </button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-auto bg-slate-950 p-4 font-mono text-xs text-slate-200 shadow-inner">
        {visibleLines.map((lineIndex, rowIndex) => lineIndex === null ? (
          <div key={'gap-' + rowIndex} className="select-none px-2 py-1 text-center text-slate-600">···</div>
        ) : (
          <div
            key={lineIndex}
            onClick={() => onInspectLine({ fileName: file.fileName, lineIndex, text: codeLines[lineIndex] ?? '' })}
            className={'group flex cursor-pointer items-start rounded border-l-2 px-2 py-0.5 transition-colors ' + (changedLines.has(lineIndex) ? 'border-emerald-400 bg-emerald-500/15 text-emerald-100' : 'border-transparent hover:bg-slate-800/80')}
          >
            <span className="w-8 shrink-0 select-none pt-0.5 text-right text-[10px] text-slate-600">{lineIndex + 1}</span>
            <span className="whitespace-pre pl-3 group-hover:text-amber-300">{codeLines[lineIndex] || ' '}</span>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-200 bg-blue-50 p-4">
        <h6 className="mb-1 text-[11px] font-bold uppercase text-blue-900">Explicación para desarrollador junior</h6>
        <p className="text-xs leading-relaxed text-blue-800">{file.explanation || 'Este archivo contiene una parte de la solución solicitada.'}</p>
      </div>
      {codeInspection?.fileName === file.fileName && (
        <div className="space-y-3 border-t border-indigo-200 bg-indigo-50 p-4 animate-fade-in">
          <div className="flex items-start justify-between gap-3 text-xs font-bold text-indigo-900">
            <span className="min-w-0">{codeInspection.fileName} · línea #{codeInspection.lineIndex + 1}: <code className="break-all rounded bg-indigo-100 px-1.5 py-0.5 text-indigo-800">{codeInspection.text.trim()}</code></span>
            <button type="button" aria-label="Cerrar explicación de línea" onClick={onCloseLineInspection} className="shrink-0 text-indigo-400 hover:text-indigo-700">
              <X className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={onExplainLine}
            disabled={isExplainingLine}
            className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-wait disabled:opacity-60"
          >
            {isExplainingLine ? 'Preparando explicación...' : 'Explicarme esta línea'}
          </button>
          {isExplainingLine && <p className="text-xs text-indigo-800" role="status" aria-live="polite">CODE JR está revisando esta línea y el código que la rodea...</p>}
          {lineExplanationError && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">No se pudo preparar la explicación: {lineExplanationError}</p>}
          {lineExplanation && (
            <div className="space-y-1 rounded-lg border border-indigo-200 bg-white p-3.5">
              <h3 className="text-xs font-bold text-indigo-900">Qué hace esta línea</h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{lineExplanation}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function getFriendlyAiError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/\b(?:503|429)\b|network|failed to fetch|fetch failed|load failed|no se pudo conectar|timeout/i.test(message)) {
    return 'El servicio de IA está temporalmente saturado o no disponible. Espera unos segundos y vuelve a intentarlo.';
  }
  return message || 'No se pudo generar la respuesta. Inténtalo de nuevo.';
}

export default function GenerateFeatureView({ projectContext, step, setStep, form, setForm, solution, setSolution, isGenerating, setIsGenerating, showToast, applyProjectCode, codeInspection, setCodeInspection }: GenerateFeatureViewProps) {
  const [isRequestEdited, setIsRequestEdited] = useState(false);
  const [isStructuringRequest, setIsStructuringRequest] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [requestInterpretation, setRequestInterpretation] = useState<RequestInterpretation | null>(null);
  const [lineExplanation, setLineExplanation] = useState('');
  const [lineExplanationError, setLineExplanationError] = useState('');
  const [isExplainingLine, setIsExplainingLine] = useState(false);
  const [isSolutionApplied, setIsSolutionApplied] = useState(false);
  const [refinementRequest, setRefinementRequest] = useState('');
  const [isRefining, setIsRefining] = useState(false);
  const [refinementError, setRefinementError] = useState('');
  const [iterations, setIterations] = useState<Array<{ request: string; solution: GenerateSolution }>>([]);
  const [activeIteration, setActiveIteration] = useState(0);
  const lineExplanationRequestId = useRef(0);

  const updateForm = (updates) => {
    setForm({ ...form, ...updates });
    setIsRequestEdited(false);
    setRequestInterpretation(null);
  };
  
  const buildPrompt = () => {
    const parts = [];
    const objective = (form.directMode ? (form.directRequest.trim() || form.objective) : form.objective).trim();

    if (objective) parts.push(objective);
    if (form.location === '__new_file__') parts.push('Crear un archivo nuevo para esta funcionalidad si hace falta.');
    else if (form.location) parts.push(`Se utilizará en ${form.location}.`);
    if (form.constraints.trim()) parts.push(`Ten en cuenta esta restricción: ${form.constraints.trim()}.`);
    if (form.explanationLevel) parts.push(`Explícame la solución ${form.explanationLevel.toLowerCase()}.`);
    if (form.additionalDetails.trim()) parts.push(form.additionalDetails.trim());

    return parts.join(" ");
  };

  const handleInspectLine = (inspection: CodeInspection) => {
    lineExplanationRequestId.current += 1;
    setCodeInspection(inspection);
    setLineExplanation('');
    setLineExplanationError('');
    setIsExplainingLine(false);
  };

  const closeLineInspection = () => {
    lineExplanationRequestId.current += 1;
    setCodeInspection(null);
    setLineExplanation('');
    setLineExplanationError('');
    setIsExplainingLine(false);
  };

  const startNewFeatureRequest = () => {
    setForm({
      ...form,
      objective: '',
      location: '',
      constraints: '',
      explanationLevel: '',
      additionalDetails: '',
      directMode: true,
      directRequest: '',
      requestDraft: ''
    });
    setIsRequestEdited(false);
    setIsStructuringRequest(false);
    setRequestError('');
    setRequestInterpretation(null);
    setSolution(null);
    setIterations([]);
    setActiveIteration(0);
    setRefinementRequest('');
    setRefinementError('');
    setIsRefining(false);
    setIsGenerating(false);
    setIsSolutionApplied(false);
    lineExplanationRequestId.current += 1;
    setCodeInspection(null);
    setLineExplanation('');
    setLineExplanationError('');
    setIsExplainingLine(false);
    setStep('form');
  };

  const explainSelectedLine = async () => {
    if (!codeInspection) return;

    const requestId = ++lineExplanationRequestId.current;
    const selectedFile = solution?.files.find((file) => file.fileName === codeInspection.fileName);
    const selectedCode = selectedFile?.code ?? projectContext.fileContents[codeInspection.fileName] ?? '';
    const selectedLines = selectedCode.split('\n');
    const excerptStart = Math.max(0, codeInspection.lineIndex - 3);
    const excerptEnd = Math.min(selectedLines.length, codeInspection.lineIndex + 4);
    const excerpt = selectedLines.slice(excerptStart, excerptEnd).map((line, index) =>
      `${excerptStart + index + 1}: ${line}`
    ).join('\n');

    setLineExplanation('');
    setLineExplanationError('');
    setIsExplainingLine(true);
    try {
      const response = await callCodeJRAI(
        `Explica de forma clara, detallada y pedagógica la línea seleccionada para una persona que está aprendiendo. Usa el contexto para describir qué hace, cómo se relaciona con las líneas cercanas y qué significan las partes importantes. Si hay términos técnicos, defínelos brevemente. No inventes comportamientos que el código no tenga. Devuelve únicamente JSON válido con la forma {"explanation":"explicación en lenguaje sencillo"}.\n\nArchivo: ${codeInspection.fileName}\nLínea seleccionada (${codeInspection.lineIndex + 1}): ${codeInspection.text}\nCódigo cercano de la propuesta que se está revisando:\n${excerpt}`,
        {
          name: projectContext.name,
          objective: projectContext.objective,
          files: projectContext.files.map((name) => ({
            name,
            content: name === codeInspection.fileName ? selectedCode : projectContext.fileContents[name] ?? ''
          }))
        }
      );
      if (requestId === lineExplanationRequestId.current) setLineExplanation(parseLineExplanation(response));
    } catch (error) {
      if (requestId === lineExplanationRequestId.current) {
        setLineExplanationError(error instanceof Error ? error.message : 'No se pudo preparar la explicación de esta línea.');
      }
    } finally {
      if (requestId === lineExplanationRequestId.current) setIsExplainingLine(false);
    }
  };

  const startRequestReview = async () => {
    const request = (isRequestEdited ? form.requestDraft : buildPrompt()).trim();
    if (!request) {
      showToast('Cuéntale a CODE JR qué quieres construir antes de continuar.', 'error');
      return;
    }

    setIsStructuringRequest(true);
    setRequestError('');
    setRequestInterpretation(null);
    let interpretation: RequestInterpretation;
    try {
      const prompt = `Interpreta la solicitud de una persona desarrolladora junior usando la solicitud y el contexto de su proyecto. No agregues requisitos que no se desprendan de lo que pidió. Expón las suposiciones que estás haciendo para resolver ambigüedades. Devuelve únicamente JSON válido con esta forma: {"objective":"objetivo concreto","expectedBehavior":"comportamiento que debería tener","elementsAndInteraction":["elemento o interacción relevante"],"assumptions":["suposición explícita que el usuario puede corregir"],"probableFiles":["archivo exacto que conviene modificar"]}. Incluye todos los elementos y comportamientos de la solicitud. probableFiles puede incluir archivos existentes (${projectContext.files.join(', ')}) y solo archivos nuevos si son realmente necesarios.\n\nSolicitud del usuario:\n${request}`;
      const response = await callCodeJRAI(prompt, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: projectContext.files.map((name) => ({
          name,
          content: projectContext.fileContents[name] ?? ''
        }))
      });
      interpretation = parseRequestInterpretation(response, request, projectContext.files);
    } catch (error) {
      setRequestError(getFriendlyAiError(error));
      return;
    } finally {
      setIsStructuringRequest(false);
    }

    setForm((current) => ({ ...current, requestDraft: formatRequestInterpretation(interpretation) }));
    setRequestInterpretation(interpretation);
    setIsRequestEdited(false);
    setStep('confirm');
  };

  const generateSolution = async () => {
    const confirmedRequest = form.requestDraft.trim();
    if (!confirmedRequest) {
      showToast('Escribe o confirma tu solicitud antes de generar la solución.', 'error');
      return;
    }

    setIsGenerating(true);
    setRequestError('');
    setSolution(null);
    setIsSolutionApplied(false);
    setIterations([]);
    setActiveIteration(0);
    setRefinementError('');
    setRefinementRequest('');
    const allowedFiles = projectContext.files;

    try {
      const structuredPrompt = `Implementa todos los requisitos confirmados de esta solicitud; puede requerir cambios coordinados en varios archivos. Las líneas marcadas como supuestos por confirmar son contexto, no requisitos, salvo que el usuario las haya confirmado explícitamente. Revisa el contenido actual del proyecto y evita omitir partes de la solicitud.\n\nSolicitud confirmada por el usuario:\n${confirmedRequest}\n\nDevuelve únicamente JSON válido, sin Markdown ni texto fuera del JSON, con esta forma: {"summary":"resumen breve","files":[{"fileName":"nombre exacto del archivo","juniorExplanation":"qué cambia en este archivo, explicado para una persona junior","code":"contenido completo final del archivo, listo para reemplazar el actual"}]}. Incluye todos los archivos necesarios, cada uno una sola vez. El código debe ser el contenido completo final de cada archivo, no un fragmento para concatenar. Puedes usar los archivos existentes (${allowedFiles.join(', ')}) y crear un archivo adicional solo si hace falta; si creas uno, inclúyelo en files y actualiza también cualquier archivo que lo referencie. Conserva las partes útiles del contenido existente que no deban cambiar.`;
      const response = await callCodeJRAI(structuredPrompt, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: allowedFiles.map((name) => ({
          name,
          content: projectContext.fileContents[name] ?? ''
        }))
      });
      const initialSolution = parseGenerateResponse(response, confirmedRequest, allowedFiles);
      setSolution(initialSolution);
      setIterations([{ request: confirmedRequest, solution: initialSolution }]);
      setActiveIteration(0);
      setStep('result');
      showToast('✓ Solución generada correctamente.');
    } catch (error) {
      const message = getFriendlyAiError(error);
      setRequestError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  const refineSolution = async () => {
    const feedback = refinementRequest.trim();
    if (!solution || !feedback) return;

    setIsRefining(true);
    setRefinementError('');
    const contextFileNames = Array.from(new Set([
      ...projectContext.files,
      ...solution.files.map((file) => file.fileName)
    ]));
    const currentProposal = solution.files.map((file) => ({
      fileName: file.fileName,
      explanation: file.explanation,
      code: file.code
    }));
    const prompt = `Continúa este trabajo como una co-construcción iterativa. Conserva los requisitos que el usuario ya confirmó y modifica la propuesta según su nuevo comentario. Si el comentario es una pregunta, responde a ella y ajusta la propuesta solo cuando lo pida. Devuelve únicamente JSON válido con la misma estructura: {"summary":"interpretación actualizada de la solución","files":[{"fileName":"nombre exacto","juniorExplanation":"qué hace este archivo y por qué, explicado para una persona junior","code":"contenido final completo del archivo"}]}. Incluye todos los archivos necesarios para que la solución siga funcionando y conserva las partes que no necesitan cambios.\n\nSolicitud original confirmada:\n${form.requestDraft}\n\nPropuesta actual:\n${JSON.stringify(currentProposal)}\n\nComentario para esta iteración:\n${feedback}`;

    try {
      const response = await callCodeJRAI(prompt, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: contextFileNames.map((name) => ({
          name,
          content: solution.files.find((file) => file.fileName === name)?.code ?? projectContext.fileContents[name] ?? ''
        }))
      });
      const refinedSolution = parseGenerateResponse(response, feedback, contextFileNames);
      const nextIterations = [
        ...iterations.slice(0, activeIteration + 1),
        { request: feedback, solution: refinedSolution }
      ];
      setIterations(nextIterations);
      setActiveIteration(nextIterations.length - 1);
      setSolution(refinedSolution);
      setIsSolutionApplied(false);
      setRefinementRequest('');
      setCodeInspection(null);
      setLineExplanation('');
      setLineExplanationError('');
      showToast('La propuesta se actualizó con tu comentario. Puedes seguir refinándola.');
    } catch (error) {
      setRefinementError(getFriendlyAiError(error));
    } finally {
      setIsRefining(false);
    }
  };

  const currentUnderstanding = step === 'result'
    ? solution?.problem || form.requestDraft || projectContext.objective
    : step === 'confirm'
      ? form.requestDraft || projectContext.objective
      : (form.directMode ? form.directRequest : form.objective).trim() || projectContext.objective;
  const currentAssumptions = step !== 'form' && requestInterpretation
    ? requestInterpretation.assumptions
    : [
      form.location === '__new_file__'
        ? 'Se podrá crear un archivo nuevo si la funcionalidad lo necesita.'
        : form.location
          ? `Tomaré ${form.location} como ubicación principal.`
          : 'Usaré los archivos actuales como base y conservaré lo que ya funciona.',
      form.constraints.trim() ? `Respetaré esta restricción: ${form.constraints.trim()}` : 'No añadiré restricciones técnicas que no hayas pedido.'
    ];
  const currentActions = step === 'form'
    ? ['Leo tu petición abierta y los detalles que quieras añadir.', 'La comparo con el objetivo y los archivos del proyecto.']
    : step === 'confirm'
      ? ['Organicé tu idea para que puedas corregirla.', 'Espero tu confirmación antes de proponer código.']
      : [
        `Preparé el borrador ${activeIteration === 0 ? 'inicial' : `de la iteración ${activeIteration}`}.`,
        activeIteration > 0 ? `Incorporé tu ajuste: ${iterations[activeIteration]?.request ?? 'tu último comentario'}` : 'Puedes inspeccionar cada cambio y pedirme ajustes antes de aplicarlo.'
      ];

  return (
    <div className="max-w-4xl mx-auto space-y-6">

      {/* STEP INDICATOR HEADER */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2 text-sm">
          <span className="font-bold text-slate-800">Tarea:</span>
          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-xs font-semibold">Generar Funcionalidad</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] sm:text-xs font-medium text-slate-500">
          <span className={step === 'form' ? 'text-blue-600 font-bold' : ''}>1. Definir solicitud</span>
          <span>→</span>
          <span className={step === 'confirm' ? 'text-blue-600 font-bold' : ''}>2. Revisa y confirma</span>
          <span>→</span>
          <span className={step === 'result' ? 'text-blue-600 font-bold' : ''}>3. Solución CODE JR</span>
        </div>
      </div>

      <CoConstructionFeedback
        understanding={currentUnderstanding}
        assumptions={currentAssumptions}
        actions={currentActions}
        reason="Hacer visibles la interpretación y los pasos permite corregir el rumbo antes de integrar el código."
      />

      {/* STEP 1: GUIDED FORM */}
      {step === 'form' && (
        <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-6">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-xl font-bold text-slate-900">Cuéntame qué quieres hacer</h2>
            <p className="text-xs text-slate-500 mt-1">Si quieres, podemos ayudarte a completar los detalles. Puedes escribirlo con tus propias palabras.</p>
            <p className="text-xs text-slate-500 mt-1">Estas preguntas son opcionales y ayudan a CODE JR a entender mejor tu solicitud.</p>
          </div>

          <div className="space-y-5">
            <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${form.directMode ? 'bg-blue-50 border-blue-300' : 'bg-slate-50 border-slate-200 hover:bg-slate-100'}`}>
              <input
                type="checkbox"
                checked={form.directMode}
                onChange={(e) => updateForm({ directMode: e.target.checked })}
                className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">Prefiero escribir mi solicitud directamente</span>
                <span className="block text-xs text-slate-500 mt-0.5">Puedes continuar sin completar las preguntas guiadas.</span>
              </span>
            </label>

            {form.directMode && (
              <div className="space-y-1.5">
                <label htmlFor="direct-request" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">Tu solicitud</label>
                <textarea
                  id="direct-request"
                  value={form.directRequest}
                  onChange={(e) => updateForm({ directRequest: e.target.value })}
                  className="w-full min-h-32 px-3.5 py-2.5 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm resize-y"
                  placeholder="Cuéntame con tus propias palabras qué quieres crear o resolver."
                />
              </div>
            )}

            <details
              open={!form.directMode}
              onToggle={(event) => {
                const nextDirectMode = !event.currentTarget.open;
                if (form.directMode !== nextDirectMode) updateForm({ directMode: nextDirectMode });
              }}
              className="rounded-lg border border-slate-200"
            >
              <summary className="px-4 py-3 text-sm font-semibold text-slate-700 cursor-pointer hover:bg-slate-50 rounded-lg">
                {form.directMode ? "Si quieres, completa los detalles guiados (opcional)" : "Preguntas para completar tu solicitud (todas opcionales)"}
              </summary>
              <div className="p-4 pt-1 space-y-5">
                <div className="space-y-1.5">
                  <label htmlFor="generate-objective" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">¿Qué quieres conseguir? (opcional)</label>
                  <textarea
                    id="generate-objective"
                    value={form.objective}
                    onChange={(e) => updateForm({ objective: e.target.value })}
                    className="w-full min-h-24 px-3.5 py-2.5 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm resize-y"
                    placeholder="Ej. Quiero crear un formulario de registro que valide el correo y la contraseña."
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="generate-location" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">¿Dónde se utilizará? (opcional)</label>
                  <select id="generate-location" value={form.location} onChange={(e) => updateForm({ location: e.target.value })} className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm bg-white">
                    <option value="">Sin especificar</option>
                    {projectContext.files.map((file) => <option key={file} value={file}>{file}</option>)}
                    <option value="__new_file__">Crear un archivo nuevo</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="generate-constraints" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">Restricciones (opcional)</label>
                  <input id="generate-constraints" type="text" value={form.constraints} onChange={(e) => updateForm({ constraints: e.target.value })} className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm" placeholder="Ej. No utilizar React ni librerías externas." />
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider block">¿Cómo quieres que te explique la solución? (opcional)</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {["Muy sencillo", "Para desarrollador junior", "Técnico"].map((lvl) => (
                      <button key={lvl} type="button" onClick={() => updateForm({ explanationLevel: form.explanationLevel === lvl ? "" : lvl })} className={`p-2.5 rounded-lg text-xs font-semibold border text-center transition-all ${form.explanationLevel === lvl ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}>
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </details>

              <div className="space-y-1.5">
                <label htmlFor="generate-additional" className="text-xs font-bold text-slate-700 uppercase tracking-wider block">¿Hay algo más que quieras contarle a CODE JR? <span className="font-normal normal-case text-slate-500">(opcional)</span></label>
                <textarea
                  id="generate-additional"
                  value={form.additionalDetails}
                  onChange={(e) => updateForm({ additionalDetails: e.target.value })}
                  className="w-full min-h-24 px-3.5 py-2.5 rounded-lg border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm resize-y"
                  placeholder="Por ejemplo: quiero que el mensaje aparezca debajo del campo y que el diseño sea sencillo."
                />
              </div>
          </div>

          {requestError && !isStructuringRequest && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900" role="alert">
              <p className="text-sm">{requestError}</p>
              <button type="button" onClick={() => { void startRequestReview(); }} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">
                Reintentar
              </button>
            </div>
          )}

          {isStructuringRequest && <GenerateLoadingStatus message="CODE JR está estructurando tu solicitud..." />}

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <button
              onClick={() => { void startRequestReview(); }}
              disabled={isStructuringRequest}
              aria-busy={isStructuringRequest}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 disabled:cursor-wait text-white rounded-lg font-semibold text-sm transition-colors flex items-center space-x-2"
            >
              <span>{isStructuringRequest ? 'Interpretando solicitud...' : 'Continuar a revisión'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: REVIEW AND CONFIRM THE EDITABLE REQUEST */}
      {step === 'confirm' && (
        <div className="bg-white rounded-xl p-6 border-2 border-blue-400 shadow-md space-y-5 animate-fade-in">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Revisa y confirma tu solicitud</h2>
            <p className="text-xs text-slate-500 mt-1">CODE JR estructuró tu idea. Puedes editar el texto directamente antes de generar la solución si deseas ajustar algún detalle.</p>
          </div>

          <div id="request-draft-guidance" className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-blue-950" role="note">
            <Info className="w-5 h-5 shrink-0 text-blue-600 mt-0.5" aria-hidden="true" />
            <p className="text-sm leading-relaxed">CODE JR estructuró tu solicitud. Revisa si la interpretación es correcta o edita el texto libremente.</p>
          </div>

          <textarea
            id="request-draft"
            value={form.requestDraft}
            onChange={(e) => {
              setForm({ ...form, requestDraft: e.target.value });
              setIsRequestEdited(true);
              setRequestInterpretation(null);
            }}
            className="w-full min-h-48 px-4 py-3 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm leading-relaxed placeholder:text-slate-400 resize-y transition-colors focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-200"
            placeholder="Escribe aquí lo que quieres pedirle a CODE JR."
            aria-label="Solicitud para confirmar"
            aria-describedby="request-draft-guidance"
          />

          {isGenerating && <GenerateLoadingStatus message="CODE JR está analizando tus archivos y generando la solución..." />}

          {requestError && !isGenerating && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900" role="alert">
              <p className="text-sm">{requestError}</p>
              <button type="button" onClick={() => { void generateSolution(); }} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">
                Reintentar
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <button disabled={isGenerating} onClick={() => { setRequestError(''); setStep('form'); }} className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-60 disabled:cursor-wait rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
              ← Volver a la guía / editar formulario
            </button>
            <button
              onClick={() => { void generateSolution(); }}
              disabled={isGenerating}
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-wait text-white rounded-lg text-sm font-semibold transition-colors flex items-center gap-2 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 active:scale-[0.98]"
            >
              {isGenerating ? 'Generando solución...' : 'Generar solución CODE JR →'}
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: MOCK SOLUTION WITH DIRECT CODE INTERACTION */}
      {step === 'result' && solution && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-xl font-bold text-slate-900">Solución propuesta para tu proyecto</h2>
              <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-full">
                Solución Adaptada Junior
              </span>
            </div>

            {/* Problema / Diagnóstico */}
            <div className="space-y-1">
              <h4 className="text-xs font-bold text-slate-500 uppercase">Problema a resolver</h4>
              <p className="text-sm text-slate-700">{solution.problem}</p>
            </div>

            <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
              <div>
                <h3 className="text-sm font-bold text-indigo-950">Borrador y refinamientos</h3>
                <p className="mt-1 text-xs text-indigo-800">Puedes volver a una versión anterior o seguir construyendo sobre esta propuesta.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {iterations.map((iteration, index) => (
                  <button
                    key={`${index}-${iteration.request}`}
                    type="button"
                    title={index === 0 ? 'Propuesta inicial' : iteration.request}
                    aria-pressed={activeIteration === index}
                    disabled={isRefining}
                    onClick={() => {
                      setActiveIteration(index);
                      setSolution(iteration.solution);
                      setIsSolutionApplied(false);
                      setCodeInspection(null);
                      setLineExplanation('');
                      setLineExplanationError('');
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${activeIteration === index ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100'}`}
                  >
                    {index === 0 ? 'Propuesta inicial' : `Refinamiento ${index}`}
                  </button>
                ))}
              </div>
              {iterations[activeIteration] && activeIteration > 0 && (
                <p className="text-xs text-indigo-900"><span className="font-semibold">Tu último ajuste:</span> {iterations[activeIteration].request}</p>
              )}
            </section>

            <div className="space-y-4">
              <h4 className="text-xs font-bold text-slate-500 uppercase">Archivos propuestos</h4>
              {solution.files.map((file) => (
                <FileChangeProposal
                  key={file.fileName}
                  file={file}
                  currentContent={projectContext.fileContents[file.fileName] ?? ''}
                  onInspectLine={handleInspectLine}
                  codeInspection={codeInspection}
                  lineExplanation={lineExplanation}
                  lineExplanationError={lineExplanationError}
                  isExplainingLine={isExplainingLine}
                  onExplainLine={() => { void explainSelectedLine(); }}
                  onCloseLineInspection={closeLineInspection}
                />
              ))}
            </div>

            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div>
                <label htmlFor="generate-refinement" className="text-sm font-bold text-slate-900">¿Qué te gustaría cambiar o entender?</label>
                <p className="mt-1 text-xs text-slate-500">Pide una mejora, señala algo que no encaja o haz una pregunta. La propuesta seguirá siendo un borrador hasta que apliques los cambios.</p>
              </div>
              <textarea
                id="generate-refinement"
                value={refinementRequest}
                onChange={(event) => setRefinementRequest(event.target.value)}
                rows={3}
                placeholder="Ej. Mantén el formulario, pero añade un mensaje de éxito y explícame cómo funciona la validación."
                className="w-full resize-y rounded-lg border border-slate-300 p-3 text-sm text-slate-800 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
              {refinementError && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">{refinementError}</p>}
              {isRefining && <GenerateLoadingStatus message="CODE JR está incorporando tu comentario al borrador..." />}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => { void refineSolution(); }}
                  disabled={isRefining || !refinementRequest.trim()}
                  className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isRefining ? 'Refinando borrador...' : 'Refinar propuesta'}
                </button>
              </div>
            </section>

            {/* Action Toolbar */}
            <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
              <button 
                onClick={() => {
                  const appliedIntention = [
                    solution.problem,
                    `Solicitud inicial: ${form.requestDraft}`,
                    ...iterations.slice(1, activeIteration + 1).map((iteration, index) => `Refinamiento ${index + 1}: ${iteration.request}`)
                  ].filter(Boolean).join('\n\n');
                  applyProjectCode(solution.files, appliedIntention);
                  setIsSolutionApplied(true);
                }}
                disabled={isSolutionApplied || isRefining}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:cursor-default disabled:opacity-70 text-white rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isSolutionApplied ? 'Cambios aplicados' : `Aplicar cambios (${solution.files.length} ${solution.files.length === 1 ? 'archivo' : 'archivos'})`}</span>
              </button>
              <button 
                onClick={() => { setRequestError(''); setStep('confirm'); }}
                disabled={isRefining}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-60 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
              >
                Ajustar solicitud
              </button>
            </div>

            {isSolutionApplied && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-950" role="status" aria-live="polite">
                <p className="text-sm font-medium">✓ La solución se aplicó al proyecto. ¿Qué quieres construir ahora?</p>
                <button
                  type="button"
                  onClick={startNewFeatureRequest}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                >
                  Crear otra funcionalidad
                </button>
              </div>
            )}

          </div>
        </div>
      )}

    </div>
  );
}

// ==========================================================
// TAREA 2 — CORREGIR UN ERROR (FORM + CODE DIFF VIEWER)
// ==========================================================
