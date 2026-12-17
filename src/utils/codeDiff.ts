export function getChangedLineIndexes(previous: string, next: string): number[] {
  if (previous === next) return [];

  const oldLines = previous.split('\n');
  const newLines = next.split('\n');
  const cellCount = (oldLines.length + 1) * (newLines.length + 1);

  if (cellCount > 2_000_000) {
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
    let suffix = 0;
    while (
      suffix < oldLines.length - prefix &&
      suffix < newLines.length - prefix &&
      oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
    ) suffix += 1;
    return Array.from({ length: Math.max(0, newLines.length - prefix - suffix) }, (_, index) => prefix + index);
  }

  const columns = newLines.length + 1;
  const lcs = new Uint32Array(cellCount);
  for (let oldIndex = oldLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newLines.length - 1; newIndex >= 0; newIndex -= 1) {
      const cell = oldIndex * columns + newIndex;
      lcs[cell] = oldLines[oldIndex] === newLines[newIndex]
        ? lcs[(oldIndex + 1) * columns + newIndex + 1] + 1
        : Math.max(lcs[(oldIndex + 1) * columns + newIndex], lcs[oldIndex * columns + newIndex + 1]);
    }
  }

  const changed = new Set<number>();
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < oldLines.length && newIndex < newLines.length) {
    if (oldLines[oldIndex] === newLines[newIndex]) {
      oldIndex += 1;
      newIndex += 1;
    } else if (lcs[(oldIndex + 1) * columns + newIndex] >= lcs[oldIndex * columns + newIndex + 1]) {
      oldIndex += 1;
    } else {
      changed.add(newIndex);
      newIndex += 1;
    }
  }
  while (newIndex < newLines.length) {
    changed.add(newIndex);
    newIndex += 1;
  }

  return Array.from(changed).sort((a, b) => a - b);
}

export function getChangedLineKinds(previous: string, next: string): { added: number[]; modified: number[] } {
  if (previous === next) return { added: [], modified: [] };

  const oldLines = previous ? previous.split('\n') : [];
  const newLines = next ? next.split('\n') : [];
  const added: number[] = [];
  const modified: number[] = [];
  const cellCount = (oldLines.length + 1) * (newLines.length + 1);

  const classifyBlock = (oldStart: number, oldEnd: number, newStart: number, newEnd: number) => {
    const oldCount = oldEnd - oldStart;
    const newCount = newEnd - newStart;
    const replacedCount = Math.min(oldCount, newCount);
    for (let index = 0; index < replacedCount; index += 1) modified.push(newStart + index);
    for (let index = newStart + replacedCount; index < newEnd; index += 1) added.push(index);
  };

  if (cellCount > 2_000_000) {
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix += 1;
    classifyBlock(prefix, oldLines.length - suffix, prefix, newLines.length - suffix);
    return { added, modified };
  }

  const columns = newLines.length + 1;
  const lcs = new Uint32Array(cellCount);
  for (let oldIndex = oldLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newLines.length - 1; newIndex >= 0; newIndex -= 1) {
      const cell = oldIndex * columns + newIndex;
      lcs[cell] = oldLines[oldIndex] === newLines[newIndex]
        ? lcs[(oldIndex + 1) * columns + newIndex + 1] + 1
        : Math.max(lcs[(oldIndex + 1) * columns + newIndex], lcs[oldIndex * columns + newIndex + 1]);
    }
  }

  const matches: Array<[number, number]> = [];
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < oldLines.length && newIndex < newLines.length) {
    if (oldLines[oldIndex] === newLines[newIndex]) {
      matches.push([oldIndex, newIndex]);
      oldIndex += 1;
      newIndex += 1;
    } else if (lcs[(oldIndex + 1) * columns + newIndex] >= lcs[oldIndex * columns + newIndex + 1]) {
      oldIndex += 1;
    } else {
      newIndex += 1;
    }
  }

  let oldCursor = 0;
  let newCursor = 0;
  matches.forEach(([matchedOld, matchedNew]) => {
    classifyBlock(oldCursor, matchedOld, newCursor, matchedNew);
    oldCursor = matchedOld + 1;
    newCursor = matchedNew + 1;
  });
  classifyBlock(oldCursor, oldLines.length, newCursor, newLines.length);
  return { added, modified };
}

export function getContextualLineIndexes(
  previous: string,
  next: string,
  contextLines = 2
): Array<number | null> {
  const lines = next.split('\n');
  let changed = getChangedLineIndexes(previous, next);

  if (!changed.length && previous !== next && lines.length) {
    let anchor = 0;
    const oldLines = previous.split('\n');
    while (anchor < oldLines.length && anchor < lines.length && oldLines[anchor] === lines[anchor]) anchor += 1;
    changed = [Math.min(anchor, lines.length - 1)];
  }
  if (!changed.length) return lines.map((_, index) => index);

  const ranges: Array<[number, number]> = [];
  changed.forEach((index) => {
    const start = Math.max(0, index - contextLines);
    const end = Math.min(lines.length - 1, index + contextLines);
    const lastRange = ranges[ranges.length - 1];
    if (lastRange && start <= lastRange[1] + 1) lastRange[1] = Math.max(lastRange[1], end);
    else ranges.push([start, end]);
  });

  const visibleIndexes: Array<number | null> = [];
  ranges.forEach(([start, end], index) => {
    if (index > 0) visibleIndexes.push(null);
    for (let lineIndex = start; lineIndex <= end; lineIndex += 1) visibleIndexes.push(lineIndex);
  });
  return visibleIndexes;
}
