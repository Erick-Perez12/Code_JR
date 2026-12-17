import { Brain, Sparkles } from 'lucide-react';

export interface CoConstructionFeedbackProps {
  understanding: string;
  assumptions: string[];
  actions: string[];
  reason: string;
}

export default function CoConstructionFeedback({ understanding, assumptions, actions, reason }: CoConstructionFeedbackProps) {
  return (
    <section className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Feedback de colaboración con CODE JR">
      <article className="rounded-xl border border-violet-200 bg-violet-50/80 p-4">
        <div className="mb-2 flex items-center gap-2 text-violet-950">
          <Brain className="h-4 w-4 text-violet-700" aria-hidden="true" />
          <h2 className="text-xs font-bold uppercase tracking-wide">Cómo te entendí</h2>
        </div>
        <p className="text-sm leading-relaxed text-slate-800">{understanding}</p>
        {assumptions.length > 0 && (
          <div className="mt-3 border-t border-violet-200 pt-2.5">
            <h3 className="text-[10px] font-bold uppercase tracking-wide text-violet-800">Supuestos que puedes corregir</h3>
            <ul className="mt-1.5 space-y-1">
              {assumptions.map((assumption) => <li key={assumption} className="text-xs leading-relaxed text-violet-950">• {assumption}</li>)}
            </ul>
          </div>
        )}
      </article>

      <article className="rounded-xl border border-sky-200 bg-sky-50/80 p-4">
        <div className="mb-2 flex items-center gap-2 text-sky-950">
          <Sparkles className="h-4 w-4 text-sky-700" aria-hidden="true" />
          <h2 className="text-xs font-bold uppercase tracking-wide">Qué hace la IA</h2>
        </div>
        <ol className="space-y-1.5">
          {actions.map((action, index) => (
            <li key={action} className="flex gap-2 text-xs leading-relaxed text-slate-800">
              <span className="font-bold text-sky-700">{index + 1}.</span>
              <span>{action}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2.5 border-t border-sky-200 pt-2.5 text-xs leading-relaxed text-sky-950"><span className="font-semibold">Por qué:</span> {reason}</p>
      </article>
    </section>
  );
}
