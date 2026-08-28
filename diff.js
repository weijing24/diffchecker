// Myers diff algorithm implementation
function diffLines(oldLines, newLines) {
  const N = oldLines.length;
  const M = newLines.length;
  const MAX = N + M;
  const V = new Array(2 * MAX + 1);
  const trace = [];

  V[MAX + 1] = 0;

  for (let d = 0; d <= MAX; d++) {
    const newV = V.slice();
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && V[MAX + k - 1] < V[MAX + k + 1])) {
        x = V[MAX + k + 1];
      } else {
        x = V[MAX + k - 1] + 1;
      }
      let y = x - k;

      while (x < N && y < M && oldLines[x] === newLines[y]) {
        x++;
        y++;
      }

      newV[MAX + k] = x;

      if (x >= N && y >= M) {
        trace.push(newV);
        return backtrack(trace, MAX, N, M);
      }
    }
    trace.push(newV);
    V.splice(0, V.length, ...newV);
  }
  return [];
}

function backtrack(trace, MAX, N, M) {
  const edits = [];
  let x = N;
  let y = M;

  for (let d = trace.length - 1; d >= 0; d--) {
    const V = trace[d];
    const k = x - y;

    let prevK;
    if (k === -d || (k !== d && V[MAX + k - 1] < V[MAX + k + 1])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }

    const prevX = V[MAX + prevK];
    const prevY = prevX - prevK;

    // Diagonal moves (equal lines)
    while (x > prevX && y > prevY) {
      x--;
      y--;
      edits.unshift({ type: 'equal', oldIndex: x, newIndex: y });
    }

    if (d > 0) {
      if (x === prevX) {
        // Insert
        y--;
        edits.unshift({ type: 'insert', newIndex: y });
      } else {
        // Delete
        x--;
        edits.unshift({ type: 'delete', oldIndex: x });
      }
    }
  }

  return edits;
}

// Align deleted and inserted lines inside one change block. Whitespace-only
// variants act as anchors so an earlier deletion does not get paired with the
// wrong inserted line.
function alignChangeBlock(deletes, inserts, oldLines, newLines) {
  const oldValues = deletes.map(edit => oldLines[edit.oldIndex].replace(/\s+/g, ' ').trim());
  const newValues = inserts.map(edit => newLines[edit.newIndex].replace(/\s+/g, ' ').trim());
  const pairs = [];

  // Avoid building an unexpectedly large matrix. Positional pairing is the
  // same fallback used before whitespace-aware alignment was added.
  if (deletes.length * inserts.length > 100000) {
    const count = Math.max(deletes.length, inserts.length);
    for (let i = 0; i < count; i++) {
      pairs.push({ delete: deletes[i], insert: inserts[i] });
    }
    return pairs;
  }

  // Find unchanged lines after whitespace normalization and use them as
  // anchors. Remaining lines between anchors are paired positionally.
  const lcs = Array.from(
    { length: deletes.length + 1 },
    () => new Array(inserts.length + 1).fill(0)
  );

  for (let i = deletes.length - 1; i >= 0; i--) {
    for (let j = inserts.length - 1; j >= 0; j--) {
      lcs[i][j] = oldValues[i] === newValues[j]
        ? lcs[i + 1][j + 1] + 1
        : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const anchors = [];
  let deleteIndex = 0;
  let insertIndex = 0;
  while (deleteIndex < deletes.length && insertIndex < inserts.length) {
    if (oldValues[deleteIndex] === newValues[insertIndex]) {
      anchors.push([deleteIndex, insertIndex]);
      deleteIndex++;
      insertIndex++;
    } else if (lcs[deleteIndex + 1][insertIndex] >= lcs[deleteIndex][insertIndex + 1]) {
      deleteIndex++;
    } else {
      insertIndex++;
    }
  }

  deleteIndex = 0;
  insertIndex = 0;
  for (const [anchorDelete, anchorInsert] of [...anchors, [deletes.length, inserts.length]]) {
    while (deleteIndex < anchorDelete || insertIndex < anchorInsert) {
      pairs.push({
        delete: deleteIndex < anchorDelete ? deletes[deleteIndex++] : undefined,
        insert: insertIndex < anchorInsert ? inserts[insertIndex++] : undefined
      });
    }

    if (anchorDelete < deletes.length && anchorInsert < inserts.length) {
      pairs.push({ delete: deletes[anchorDelete], insert: inserts[anchorInsert] });
      deleteIndex = anchorDelete + 1;
      insertIndex = anchorInsert + 1;
    }
  }

  return pairs;
}

function groupLineEdits(edits, oldLines, newLines) {
  const groups = [];
  let index = 0;

  while (index < edits.length) {
    if (edits[index].type === 'equal') {
      groups.push({ type: 'equal', edit: edits[index++] });
      continue;
    }

    const deletes = [];
    const inserts = [];
    while (index < edits.length && edits[index].type === 'delete') deletes.push(edits[index++]);
    while (index < edits.length && edits[index].type === 'insert') inserts.push(edits[index++]);
    for (const pair of alignChangeBlock(deletes, inserts, oldLines, newLines)) {
      groups.push({ type: 'change', ...pair });
    }
  }

  return groups;
}

function renderSequenceSide(edits, values, indexKey, changeType, className) {
  let html = '';
  let buffer = '';
  let bufferChanged = null;

  function flush() {
    if (!buffer) return;
    html += bufferChanged
      ? `<span class="${className}">${escapeHtml(buffer)}</span>`
      : escapeHtml(buffer);
    buffer = '';
  }

  for (const edit of edits) {
    if (edit.type !== 'equal' && edit.type !== changeType) continue;
    const changed = edit.type === changeType;
    if (bufferChanged !== null && changed !== bufferChanged) flush();
    bufferChanged = changed;
    buffer += values[edit[indexKey]];
  }
  flush();
  return html;
}

function diffSequences(oldValues, newValues) {
  const edits = diffLines(oldValues, newValues);
  return {
    old: renderSequenceSide(edits, oldValues, 'oldIndex', 'delete', 'char-removed'),
    new: renderSequenceSide(edits, newValues, 'newIndex', 'insert', 'char-added')
  };
}

// Character-level diff for highlighting within changed lines
function diffChars(oldStr, newStr) {
  const oldChars = Array.from(oldStr);
  const newChars = Array.from(newStr);

  // For very long lines, use a word-level diff instead of char-level
  if (oldChars.length * newChars.length > 100000) {
    return diffWords(oldStr, newStr);
  }
  return diffSequences(oldChars, newChars);
}

// Word-level diff for long lines (e.g. JSON)
function diffWords(oldStr, newStr) {
  // Split into tokens: words, punctuation, whitespace
  const tokenize = s => s.match(/\s+|[{}[\]:,"]+|[^\s{}[\]:,"]+/g) || [];
  return diffSequences(tokenize(oldStr), tokenize(newStr));
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
