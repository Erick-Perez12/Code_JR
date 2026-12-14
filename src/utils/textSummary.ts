const requestPrefixes = /^(?:quiero|necesito|me gustaría|me gustaria|por favor)\s+/i;
const actionPrefixes = /^(?:crear|hacer|construir|desarrollar|implementar|agregar|añadir|mejorar|corregir|arreglar)\s+(?:(?:un|una|el|la)\s+)?/i;

export function shortTextSummary(value: string, maxWords = 6): string {
  let summary = value.trim().replace(/\s+/g, ' ');
  summary = summary.replace(requestPrefixes, '');
  summary = summary.replace(actionPrefixes, '');
  summary = summary.replace(/^(?:que\s+)?(?:el|la|un|una)\s+/i, '');
  return summary.split(' ').filter(Boolean).slice(0, maxWords).join(' ').replace(/[.,;:—-]+$/, '');
}
