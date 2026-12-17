import { CheckCircle2, Info, Layers, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import type { DesignOptionKey, DesignPreviewLayout, GeneratedDesignOption, ImproveDesignViewProps } from '../../types';
import { callCodeJRAI } from '../../services/aiService';
import { shortTextSummary } from '../../utils/textSummary';
import CoConstructionFeedback from '../../components/CoConstructionFeedback';

const OPTION_KEYS: DesignOptionKey[] = ['A', 'B', 'C'];
const BASE_FILES = ['index.html', 'style.css', 'script.js'] as const;
const DESIGN_ASPECTS = [
  'Colores y contraste',
  'Orden y distribución',
  'Botones y formularios',
  'Adaptable a móvil'
];

function describeSelectedAspects(aspects: string[]): string {
  if (!aspects.length) return '';
  const lowercaseAspects = aspects.map((aspect) => aspect.charAt(0).toLowerCase() + aspect.slice(1));
  return 'Mejorar ' + lowercaseAspects.join('; ') + '.';
}

const LAYOUT_LABELS: Record<DesignPreviewLayout, string> = {
  'single-column': 'Columna sencilla',
  split: 'Distribución dividida',
  'card-based': 'Tarjetas agrupadas',
  'step-by-step': 'Flujo por pasos'
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
}

function formatCss(source: string): string {
  let output = '';
  let token = '';
  let indent = 0;
  let quote = '';
  let inComment = false;
  let parenthesisDepth = 0;

  const flush = (ending: string) => {
    const line = token.trim();
    if (line) output += '  '.repeat(indent) + line + ending;
    token = '';
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    const nextCharacter = source[index + 1];

    if (inComment) {
      token += character;
      if (character === '*' && nextCharacter === '/') {
        token += nextCharacter;
        index += 1;
        inComment = false;
      }
      continue;
    }

    if (quote) {
      token += character;
      if (character === '\\' && nextCharacter) {
        token += nextCharacter;
        index += 1;
      } else if (character === quote) {
        quote = '';
      }
      continue;
    }

    if (character === '/' && nextCharacter === '*') {
      token += '/*';
      index += 1;
      inComment = true;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      token += character;
      continue;
    }
    if (character === '(') parenthesisDepth += 1;
    if (character === ')') parenthesisDepth = Math.max(0, parenthesisDepth - 1);

    if (character === '{' && parenthesisDepth === 0) {
      flush(' {\n');
      indent += 1;
      continue;
    }
    if (character === ';' && parenthesisDepth === 0) {
      flush(';\n');
      continue;
    }
    if (character === '}' && parenthesisDepth === 0) {
      flush('\n');
      indent = Math.max(0, indent - 1);
      output = output.replace(/[ \t]+$/, '');
      output += '  '.repeat(indent) + '}\n';
      if (indent === 0) output += '\n';
      continue;
    }
    token += character;
  }

  flush('\n');
  return output.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

function createPreviewDocument(html: string, css: string, projectName: string): string {
  const source = html.trim() || `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(projectName)}</title></head><body><main><h1>${escapeHtml(projectName)}</h1></main></body></html>`;
  const document = new DOMParser().parseFromString(source, 'text/html');

  document.querySelectorAll('script, style, link[rel~="stylesheet"], base, meta[http-equiv="refresh"]').forEach((element) => element.remove());
  document.querySelectorAll('*').forEach((element) => {
    Array.from(element.attributes)
      .filter((attribute) => attribute.name.toLowerCase().startsWith('on'))
      .forEach((attribute) => element.removeAttribute(attribute.name));
  });

  const previewStyles = document.createElement('style');
  previewStyles.textContent = css.replace(/<\/style/gi, '<\\/style');
  document.head.append(previewStyles);

  return '<!doctype html>\n' + document.documentElement.outerHTML;
}

function parseDesignOptions(rawResponse: string): GeneratedDesignOption[] {
  const trimmed = rawResponse.trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('CODE JR no devolvió una propuesta JSON válida.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    throw new Error('CODE JR no devolvió un JSON válido. Inténtalo de nuevo.');
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.options) || parsed.options.length !== 3) {
    throw new Error('La respuesta debe incluir exactamente las opciones A, B y C.');
  }
  const rawOptions = parsed.options;

  const options = OPTION_KEYS.map((id) => {
    const rawOption = rawOptions.find((item) => isRecord(item) && item.id === id);
    if (!isRecord(rawOption) || !isRecord(rawOption.previewStyles) || !isRecord(rawOption.updatedFiles)) {
      throw new Error('Una de las alternativas recibidas está incompleta.');
    }

    const styles = rawOption.previewStyles;
    const files = rawOption.updatedFiles;
    const layout = styles.layout;
    const allowedLayouts: DesignPreviewLayout[] = ['single-column', 'split', 'card-based', 'step-by-step'];
    const pros = rawOption.pros;
    const updatedFiles: GeneratedDesignOption['updatedFiles'] = {};
    if (typeof files['style.css'] === 'string' && files['style.css'].trim()) {
      updatedFiles['style.css'] = formatCss(files['style.css']);
    }
    if (typeof files['index.html'] === 'string' && files['index.html'].trim()) {
      updatedFiles['index.html'] = files['index.html'];
    }

    if (
      !isText(rawOption.label) ||
      !isText(rawOption.summary) ||
      !Array.isArray(pros) ||
      pros.length === 0 ||
      !pros.every(isText) ||
      !isText(rawOption.considerations) ||
      !isHexColor(styles.bg) ||
      !isHexColor(styles.surface) ||
      !isHexColor(styles.primary) ||
      !isHexColor(styles.text) ||
      !isHexColor(styles.accent) ||
      typeof layout !== 'string' ||
      !allowedLayouts.includes(layout as DesignPreviewLayout) ||
      !updatedFiles['style.css']
    ) {
      throw new Error('Una de las alternativas tiene campos inválidos o no incluye una hoja style.css completa.');
    }

    return {
      id,
      label: rawOption.label.trim(),
      summary: rawOption.summary.trim(),
      pros: pros.map((pro) => pro.trim()),
      considerations: rawOption.considerations.trim(),
      previewStyles: {
        bg: styles.bg,
        surface: styles.surface,
        primary: styles.primary,
        text: styles.text,
        accent: styles.accent,
        layout: layout as DesignPreviewLayout
      },
      updatedFiles
    };
  });

  return options;
}

function hasDevelopedInterface(html: string, css: string): boolean {
  const hasStructuredMarkup = /<(form|input|label|select|textarea|nav|header|footer|section|article|aside|table|ul|ol|a|img)\b/i.test(html);
  const hasCustomClass = /\bclass=["'](?!btn-primary["'])[^"']+["']/i.test(html);
  const rules = css.match(/[^{}]+\{[^{}]*\}/g) ?? [];
  const hasCustomStyles = rules.some((rule) => {
    const selector = rule.slice(0, rule.indexOf('{')).trim();
    return !/^(:root|html|body|button|\.btn-primary)$/i.test(selector) && !selector.startsWith('@');
  });
  return hasStructuredMarkup || hasCustomClass || hasCustomStyles;
}

function DesignPreview({ option, html, projectName, large = false }: { option: GeneratedDesignOption; html: string; projectName: string; large?: boolean }) {
  const previewDocument = createPreviewDocument(html, option.updatedFiles['style.css'] ?? '', projectName);
  const fitPreview = (event: SyntheticEvent<HTMLIFrameElement>) => {
    const frame = event.currentTarget;
    const previewWindow = frame.contentWindow;
    const previewDocument = frame.contentDocument;
    if (!previewWindow || !previewDocument?.body) return;

    previewWindow.requestAnimationFrame(() => {
      const { body, documentElement } = previewDocument;
      body.style.transform = '';
      const contentWidth = Math.max(body.scrollWidth, body.offsetWidth, documentElement.scrollWidth, 1);
      const contentHeight = Math.max(body.scrollHeight, body.offsetHeight, documentElement.scrollHeight, 1);
      const scale = Math.min(1, frame.clientWidth / contentWidth, frame.clientHeight / contentHeight);
      documentElement.style.overflow = 'hidden';
      body.style.overflow = 'visible';
      body.style.transformOrigin = 'top center';
      body.style.transform = scale < 1 ? `scale(${scale})` : '';
    });
  };

  return (
    <div className="w-full overflow-hidden rounded-lg bg-white" style={{ height: large ? 300 : 190 }}>
      <iframe
        title={'Previsualización de ' + option.label}
        srcDoc={previewDocument}
        sandbox="allow-same-origin"
        scrolling="no"
        onLoad={fitPreview}
        className="block border-0"
        style={large
          ? { width: '100%', height: 300, overflow: 'hidden' }
          : { width: '263.16%', height: 500, transform: 'scale(0.38)', transformOrigin: 'top left', overflow: 'hidden' }}
      />
    </div>
  );
}

export default function ImproveDesignView({
  projectContext,
  setProjectContext,
  setActiveTab,
  selectedOption,
  setSelectedOption,
  options,
  setOptions,
  analyzed,
  setAnalyzed,
  confirmed,
  setConfirmed,
  showToast
}: ImproveDesignViewProps) {
  const [selectedAspects, setSelectedAspects] = useState<string[]>([]);
  const [designNotes, setDesignNotes] = useState('');
  const [suggestedNotes, setSuggestedNotes] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [previewOption, setPreviewOption] = useState<DesignOptionKey | null>(null);
  const [showComparison, setShowComparison] = useState(false);
  const [allowInitialProposal, setAllowInitialProposal] = useState(false);
  const analysisRequestId = useRef(0);
  const html = projectContext.fileContents['index.html'] ?? '';
  const css = projectContext.fileContents['style.css'] ?? '';
  const hasInterface = hasDevelopedInterface(html, css);
  const visibleDesignNotes = designNotes || suggestedNotes;
  const hasDesignRequest = selectedAspects.length > 0 || visibleDesignNotes.trim().length > 0;
  const getOptionPreviewHtml = (option: GeneratedDesignOption) =>
    option.updatedFiles['index.html'] ?? html;

  const updateAnalysisInput = () => {
    analysisRequestId.current += 1;
    setIsAnalyzing(false);
    setAnalysisError('');
    setOptions([]);
    setAnalyzed(false);
    setConfirmed(false);
    setSelectedOption(null);
  };

  const toggleAspect = (aspect: string) => {
    updateAnalysisInput();
    const nextAspects = selectedAspects.includes(aspect)
      ? selectedAspects.filter((item) => item !== aspect)
      : [...selectedAspects, aspect];
    setSelectedAspects(nextAspects);
    if (!designNotes.trim()) setSuggestedNotes(describeSelectedAspects(nextAspects));
  };

  const analyzeDesign = async () => {
    if (!selectedAspects.length && !visibleDesignNotes.trim()) {
      setAnalysisError('Selecciona al menos un criterio o describe qué quieres cambiar.');
      return;
    }
    if (!hasInterface && !allowInitialProposal) return;

    const requestId = ++analysisRequestId.current;
    setIsAnalyzing(true);
    setAnalysisError('');
    setOptions([]);
    setAnalyzed(false);
    setConfirmed(false);
    setSelectedOption(null);

    const projectFiles = BASE_FILES.map((name) => ({
      name,
      content: projectContext.fileContents[name] ?? ''
    }));
    const prompt = [
      'Propón tres alternativas diferentes para mejorar o crear la interfaz del proyecto y responde únicamente con un objeto JSON válido.',
      'Usa exactamente esta estructura: {"options":[{"id":"A","label":"Opción A — ...","summary":"...","pros":["...","..."],"considerations":"...","previewStyles":{"bg":"#hex","surface":"#hex","primary":"#hex","text":"#hex","accent":"#hex","layout":"single-column|split|card-based|step-by-step"},"updatedFiles":{"style.css":"contenido CSS completo actualizado","index.html":"contenido HTML completo actualizado"}},{"id":"B","label":"...","summary":"...","pros":["...","..."],"considerations":"...","previewStyles":{"bg":"#hex","surface":"#hex","primary":"#hex","text":"#hex","accent":"#hex","layout":"single-column|split|card-based|step-by-step"},"updatedFiles":{"style.css":"..."}},{"id":"C","label":"...","summary":"...","pros":["...","..."],"considerations":"...","previewStyles":{"bg":"#hex","surface":"#hex","primary":"#hex","text":"#hex","accent":"#hex","layout":"single-column|split|card-based|step-by-step"},"updatedFiles":{"style.css":"..."}}]}.',
      'CRITERIOS PRIORITARIOS OBLIGATORIOS seleccionados por el usuario: ' + (selectedAspects.length ? selectedAspects.join(', ') : 'no seleccionó chips') + '. Cada una de las tres alternativas debe atender todos los criterios seleccionados; considéralos requisitos prioritarios.',
      'Solicitud visible del usuario: ' + (visibleDesignNotes.trim() || 'Sin nota adicional.'),
      'Contexto del proyecto: ' + projectContext.name + '. Objetivo: ' + projectContext.objective + '.',
      'Ya recibes el contenido completo actual de index.html, style.css y script.js en el contexto. Inspecciona el index.html completo para identificar los formularios, etiquetas, controles, ids, clases y nombres que existen antes de proponer los cambios.',
      'Las tres alternativas deben ser distintas y viables para una persona junior. Para cada opción usa un id A, B o C único; pros debe contener ventajas breves; considerations debe explicar un trade-off.',
      'El label debe comenzar exactamente con "Opción A —", "Opción B —" u "Opción C —", según el id correspondiente.',
      'previewStyles debe usar colores hexadecimales válidos y layout debe ser exactamente uno de: single-column, split, card-based, step-by-step.',
      'updatedFiles debe incluir siempre style.css con la hoja completa lista para reemplazar y, solo si hace falta cambiar estructura, index.html completo. No incluyas script.js ni otros archivos.',
      'Formatea cada hoja CSS con saltos de línea e indentación estándar de dos espacios: selector y llave de apertura, una declaración por línea, llave de cierre en su propia línea y una línea en blanco entre reglas. Nunca entregues CSS minificado ni compacto en una sola línea. Conserva las reglas útiles actuales.',
      'Mantén el CSS alineado con el HTML real: reutiliza selectores, ids y clases que existan; cada selector de clase nuevo debe aparecer en el HTML actualizado. Si necesitas .form-group y no existe, puedes envolver mínimamente cada label y control en index.html e incluir ambos archivos en updatedFiles. Si no hace falta alterar el marcado, estiliza los label, input, select, textarea y button que ya existan. Preserva ids, name, action, method y cualquier gancho que use script.js.',
      !hasInterface
        ? 'El proyecto aún tiene una interfaz inicial. Sugiere una interfaz visual inicial completa y amable, manteniendo el objetivo del proyecto.'
        : 'Respeta la estructura y objetivo de la interfaz existente; cambia únicamente lo necesario para aplicar cada propuesta.',
      'No incluyas Markdown, bloques de código ni propiedades adicionales.'
    ].join('\n\n');

    try {
      const rawResponse = await callCodeJRAI(prompt, {
        name: projectContext.name,
        objective: projectContext.objective,
        files: projectFiles
      });
      if (requestId !== analysisRequestId.current) return;
      const generatedOptions = parseDesignOptions(rawResponse);
      setOptions(generatedOptions);
      setAnalyzed(true);
      showToast('✓ Análisis completado. Puedes previsualizar y elegir una propuesta.');
    } catch (error) {
      if (requestId !== analysisRequestId.current) return;
      const message = error instanceof Error ? error.message : 'No se pudieron preparar las propuestas. Inténtalo de nuevo.';
      setAnalysisError(message);
      showToast(message, 'error');
    } finally {
      if (requestId === analysisRequestId.current) setIsAnalyzing(false);
    }
  };

  const applyOption = (optionId: DesignOptionKey) => {
    const option = options.find((item) => item.id === optionId);
    if (!option) return;

    setSelectedOption(optionId);
    setConfirmed(false);
    const changedEntries = Object.entries(option.updatedFiles)
      .filter(([fileName, contents]) => projectContext.fileContents[fileName] !== contents);
    if (!changedEntries.length) {
      showToast('La opción ' + optionId + ' ya está aplicada en los archivos del proyecto.', 'info');
      return;
    }

    const updatedContents = { ...projectContext.fileContents };
    const updatedFiles = [...projectContext.files];
    for (const [fileName, contents] of changedEntries) {
      updatedContents[fileName] = contents;
      if (!updatedFiles.includes(fileName)) updatedFiles.push(fileName);
    }
    const nextHistoryStep = Math.max(0, ...projectContext.history.map((item) => item.step)) + 1;
    const intention = visibleDesignNotes.trim() || 'Criterios seleccionados: ' + selectedAspects.join(', ');
    const shortIntention = visibleDesignNotes.trim()
      ? shortTextSummary(visibleDesignNotes.replace(/\s+/g, ' ')) || 'Mejora de diseño'
      : shortTextSummary('Diseño ' + selectedAspects.join(' ')) || 'Mejora de diseño';
    setProjectContext({
      ...projectContext,
      fileContents: updatedContents,
      files: updatedFiles,
      currentTask: shortIntention,
      decisions: [
        ...projectContext.decisions,
        {
          id: Math.max(0, ...projectContext.decisions.map((decision) => decision.id)) + 1,
          title: shortTextSummary('Elegir ' + option.label) || 'Diseño seleccionado',
          desc: `${intention} ${option.summary}`,
          status: 'confirmed' as const
        }
      ],
      history: [
        ...projectContext.history,
        {
          step: nextHistoryStep,
          title: shortIntention,
          date: 'Ahora',
          status: 'Completado',
          details: {
            intention,
            explanation: option.summary + '\n\nOpción elegida: ' + option.label + '\n\nCriterios seleccionados: ' + (selectedAspects.join(', ') || 'ninguno') + '\n\nConsideraciones: ' + option.considerations,
            files: changedEntries.map(([fileName, contents]) => ({
              fileName,
              explanation: option.summary,
              previousCode: projectContext.fileContents[fileName] ?? '',
              code: contents
            }))
          }
        }
      ]
    });
    showToast('✓ Diseño integrado en ' + changedEntries.map(([fileName]) => fileName).join(', ') + ' y registrado en el historial.');
  };

  const previewData = previewOption ? options.find((option) => option.id === previewOption) : undefined;
  const selectedData = selectedOption ? options.find((option) => option.id === selectedOption) : undefined;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <CoConstructionFeedback
        understanding={selectedData?.summary || visibleDesignNotes.trim() || (selectedAspects.length ? `Quieres mejorar: ${selectedAspects.join(', ')}.` : `Quieres adaptar el diseño de ${projectContext.name} a su objetivo: ${projectContext.objective}`)}
        assumptions={[
          'Mantendré la estructura y los comportamientos actuales salvo que tu solicitud pida cambiarlos.',
          'Alinearé los estilos con los elementos que existen en index.html.'
        ]}
        actions={selectedData
          ? [`Comparé tres propuestas y seleccionaste ${selectedData.label}.`, selectedData.summary]
          : analyzed
            ? ['Generé tres alternativas para comparar en esta sesión.', 'Puedes previsualizarlas antes de aplicar una.']
            : ['Reviso tus criterios y los archivos HTML y CSS.', 'Prepararé alternativas que puedas comparar antes de aplicar cambios.']}
        reason="Comparar alternativas hace visibles los efectos de cada decisión de diseño antes de modificar los archivos."
      />
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-900">¿Qué quieres mejorar en tu diseño?</h2>
          <p className="text-xs text-slate-500">Selecciona uno o más aspectos y describe qué te gustaría lograr.</p>
        </div>

        {!hasInterface && (
          <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sky-950" role="note">
            <div className="flex items-start gap-3">
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-bold">Tu proyecto todavía tiene una interfaz inicial</h3>
                <p className="mt-1 text-xs leading-relaxed">
                  Puedes crear primero una pantalla sencilla en Crear Funcionalidad, o pedir aquí una propuesta visual inicial para empezar.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pl-8">
              <button type="button" onClick={() => setActiveTab('generate')} className="rounded-lg border border-sky-300 bg-white px-3 py-2 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
                Crear interfaz en Crear Funcionalidad
              </button>
              <button
                type="button"
                aria-pressed={allowInitialProposal}
                onClick={() => setAllowInitialProposal(true)}
                className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                {allowInitialProposal ? 'Propuesta inicial habilitada' : 'Generar propuesta inicial de todas formas'}
              </button>
            </div>
          </div>
        )}

        <p className="text-xs text-slate-500">Elige lo que quieres mejorar; CODE JR lo reflejará en tu solicitud. Puedes editarla con tus propias palabras.</p>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {DESIGN_ASPECTS.map((aspect) => {
            const isSelected = selectedAspects.includes(aspect);
            return (
              <button key={aspect} type="button" aria-pressed={isSelected} onClick={() => toggleAspect(aspect)} className={'rounded-lg border p-2.5 text-center text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98] ' + (isSelected ? 'border-cyan-700 bg-cyan-600 text-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50')}>
                {isSelected ? '✓ ' : ''}{aspect}
              </button>
            );
          })}
        </div>

        <div>
          <label htmlFor="design-notes" className="mb-1.5 block text-xs font-semibold text-slate-700">Cuéntame qué te gustaría cambiar <span className="font-normal text-slate-500">(opcional si seleccionas criterios)</span></label>
          <textarea id="design-notes" rows={3} value={visibleDesignNotes} onChange={(event) => { const value = event.target.value; setDesignNotes(value); setSuggestedNotes(value.trim() ? '' : describeSelectedAspects(selectedAspects)); updateAnalysisInput(); }} placeholder="Ej. Quiero que el formulario sea más fácil de completar." className="w-full rounded-lg border border-slate-300 p-3 text-sm focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500" />
        </div>

        {analysisError && !isAnalyzing && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900" role="alert">
            <p className="text-sm">{analysisError}</p>
            <button type="button" onClick={() => { void analyzeDesign(); }} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">
              Reintentar
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={isAnalyzing || analyzed || !hasDesignRequest || (!hasInterface && !allowInitialProposal)}
          onClick={() => { void analyzeDesign(); }}
          className="flex items-center gap-2 rounded-lg bg-cyan-600 px-6 py-2.5 text-sm font-semibold text-white transition-all hover:bg-cyan-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
        >
          <Layers className="h-4 w-4" />
          <span>{isAnalyzing ? 'Analizando diseño...' : analyzed ? '✓ Análisis completado' : 'Analizar diseño'}</span>
        </button>

        {isAnalyzing && (
          <div className="flex items-center gap-3 rounded-lg border border-cyan-200 bg-cyan-50 p-3.5 text-cyan-900" role="status" aria-live="polite">
            <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-cyan-600 border-t-transparent" aria-hidden="true" />
            <p className="text-sm">CODE JR está comparando el contexto del proyecto y preparando tres alternativas...</p>
          </div>
        )}
      </div>

      {analyzed && options.length === 3 && (
        <div className="animate-fade-in space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-800">Tres propuestas para comparar</h3>
              <p className="mt-1 text-xs text-slate-500">Previsualiza las alternativas con sus estilos y distribución, y elige la que mejor se ajuste al proyecto.</p>
            </div>
            <button type="button" aria-expanded={showComparison} onClick={() => setShowComparison(!showComparison)} className="rounded-lg border border-cyan-300 bg-white px-4 py-2 text-xs font-semibold text-cyan-800 transition-colors hover:bg-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98]">
              {showComparison ? 'Ocultar comparación' : 'Comparar alternativas'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {options.map((option) => {
              const isSelected = selectedOption === option.id;
              return (
                <article key={option.id} className={'flex flex-col rounded-xl border-2 bg-white p-4 transition-all ' + (isSelected ? 'border-cyan-500 shadow-md ring-2 ring-cyan-200' : option.id === 'B' ? 'border-cyan-300 shadow-sm' : 'border-slate-200')}>
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{option.label}</h4>
                      {option.id === 'B' && <span className="mt-1 inline-block rounded-full bg-cyan-100 px-2 py-0.5 text-[9px] font-bold text-cyan-800">RECOMENDADO JR</span>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {isSelected && <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800">✓ Seleccionada</span>}
                    </div>
                  </div>
                  <p className="min-h-10 text-xs leading-relaxed text-slate-600">{option.summary}</p>
                  <div className="my-3 overflow-hidden rounded-lg border border-slate-200" aria-label={'Previsualización de ' + option.label}>
                    <DesignPreview option={option} html={getOptionPreviewHtml(option)} projectName={projectContext.name} />
                  </div>
                  <dl className="mb-3 space-y-2 text-[11px]">
                    <div><dt className="font-bold text-slate-700">Ventajas</dt><dd className="text-slate-600">{option.pros.join(' · ')}</dd></div>
                    <div><dt className="font-bold text-slate-700">Consideraciones</dt><dd className="text-slate-600">{option.considerations}</dd></div>
                  </dl>
                  <div className="mt-auto grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setPreviewOption(option.id)} className="rounded-lg border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98]">Ver propuesta</button>
                    <button type="button" aria-pressed={isSelected} onClick={() => applyOption(option.id)} className={'rounded-lg py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98] ' + (isSelected ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'bg-cyan-600 text-white hover:bg-cyan-500')}>
                      {isSelected ? '✓ Seleccionada' : 'Elegir ' + option.id}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {showComparison && (
            <section id="design-comparison" className="animate-fade-in space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div>
                <h3 className="text-base font-bold text-slate-900">Comparación de alternativas</h3>
                <p className="text-xs text-slate-500">Compara la apariencia, ventajas y consideraciones de cada propuesta.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                {options.map((option) => (
                  <div key={option.id} className={'space-y-3 rounded-lg border p-3 ' + (selectedOption === option.id ? 'border-cyan-400 bg-cyan-50/40' : 'border-slate-200 bg-slate-50')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">{option.label}</span>
                      <span className="text-[10px] text-slate-500">{LAYOUT_LABELS[option.previewStyles.layout]}</span>
                    </div>
                    <div className="overflow-hidden rounded-md border border-slate-200"><DesignPreview option={option} html={getOptionPreviewHtml(option)} projectName={projectContext.name} /></div>
                    <dl className="space-y-2 text-[11px]">
                      <div><dt className="font-bold text-slate-700">Ventajas</dt><dd className="text-slate-600">{option.pros.join(' · ')}</dd></div>
                      <div><dt className="font-bold text-slate-700">Posibles inconvenientes</dt><dd className="text-slate-600">{option.considerations}</dd></div>
                    </dl>
                  </div>
                ))}
              </div>
            </section>
          )}

          {selectedOption && selectedData && (
            <section className="animate-fade-in space-y-4 rounded-xl border-2 border-cyan-400 bg-white p-5 shadow-sm" aria-live="polite">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">Tu elección</h3>
                  <p className="mt-1 text-sm font-semibold text-emerald-800">✓ {selectedData.label}</p>
                  <p className="mt-2 text-xs text-slate-600">{selectedData.summary}</p>
                </div>
              </div>
              {confirmed && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">✓ Diseño confirmado y aplicado a los archivos del proyecto.</div>}
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2">
                <button type="button" onClick={() => setShowComparison(true)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98]">Comparar nuevamente</button>
                <button type="button" disabled={confirmed} onClick={() => { setConfirmed(true); showToast('✓ Elección confirmada: ' + selectedData.label + '.'); }} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-default disabled:opacity-70">
                  {confirmed ? '✓ Elección confirmada' : 'Confirmar elección'}
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewOption(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="design-preview-title" className="flex max-h-[90vh] w-full max-w-3xl animate-fade-in flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex shrink-0 items-start justify-between gap-3 p-5 pb-3 sm:px-6 sm:pt-5">
              <div>
                <h2 id="design-preview-title" className="text-xl font-bold text-slate-900">Así se vería tu página</h2>
                <p className="mt-1 text-xs text-slate-500">{previewData.label}</p>
              </div>
              <button type="button" aria-label="Cerrar previsualización" onClick={() => setPreviewOption(null)} className="rounded p-1 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"><X className="h-5 w-5" /></button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4 sm:px-6">
              <DesignPreview option={previewData} html={getOptionPreviewHtml(previewData)} projectName={projectContext.name} large />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950"><span className="mb-1 block font-bold">Ventajas</span>{previewData.pros.join(' · ')}</div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"><span className="mb-1 block font-bold">Consideraciones</span>{previewData.considerations}</div>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 p-4 sm:px-6">
              <button type="button" onClick={() => setPreviewOption(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98]">Volver a comparar</button>
              <button type="button" onClick={() => { applyOption(previewData.id); setPreviewOption(null); }} className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 active:scale-[0.98]">Elegir esta opción</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
