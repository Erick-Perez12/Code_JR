function parseHtml(source: string): Document {
  return new DOMParser().parseFromString(source, 'text/html');
}

function serializeHtml(document: Document): string {
  return '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
}

export function normalizeHtmlDocument(source: string): string {
  return serializeHtml(parseHtml(source));
}

function isFullHtmlDocument(source: string): boolean {
  return /<!doctype\s+html|<\s*(?:html|head|body)\b/i.test(source);
}

function mergeHtmlFragment(currentContent: string, fragment: string): string {
  const document = parseHtml(currentContent);
  const parsedFragment = parseHtml('<body>' + fragment + '</body>');
  const target = document.querySelector('main') ?? document.body;

  Array.from(parsedFragment.body.childNodes).forEach((node) => {
    target.append(document.importNode(node, true));
  });

  return serializeHtml(document);
}

export function applyProjectFileUpdate(
  fileName: string,
  currentContent: string,
  proposedContent: string,
  previousCode?: string
): string {
  let nextContent: string;

  if (previousCode && currentContent.includes(previousCode)) {
    nextContent = currentContent.replace(previousCode, proposedContent);
  } else if (fileName.toLowerCase() === 'index.html') {
    if (isFullHtmlDocument(proposedContent) || !currentContent.trim()) {
      nextContent = proposedContent;
    } else if (currentContent.includes(proposedContent.trim())) {
      nextContent = currentContent;
    } else {
      nextContent = mergeHtmlFragment(currentContent, proposedContent);
    }
  } else {
    nextContent = proposedContent;
  }

  return fileName.toLowerCase() === 'index.html'
    ? normalizeHtmlDocument(nextContent)
    : nextContent;
}
