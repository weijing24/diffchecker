// Theme
const btnTheme = document.getElementById('btn-theme');

function getSystemTheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  btnTheme.textContent = theme === 'dark' ? '☀️' : '🌙';
}

// Init: use saved preference or follow system
const savedTheme = localStorage.getItem('theme');
applyTheme(savedTheme || getSystemTheme());

// Follow system changes when no manual preference
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  if (!localStorage.getItem('theme')) {
    applyTheme(e.matches ? 'dark' : 'light');
  }
});

btnTheme.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', next);
  applyTheme(next);
});

// Auto-resize textareas
function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, window.innerHeight * 0.8) + 'px';
}

document.querySelectorAll('textarea').forEach(ta => {
  ta.addEventListener('input', () => autoResize(ta));
  // Also handle paste (fires before input sometimes)
  ta.addEventListener('paste', () => requestAnimationFrame(() => autoResize(ta)));
});

// Tab switching
const tabs = document.querySelectorAll('.tab');
const tabContents = document.querySelectorAll('.tab-content');

function switchTab(tabName) {
  tabs.forEach(t => t.classList.remove('active'));
  tabContents.forEach(tc => tc.classList.remove('active'));
  document.querySelector(`.tab[data-tab="${tabName}"]`).classList.add('active');
  document.getElementById(`tab-${tabName}`).classList.add('active');
  location.hash = tabName;
}

tabs.forEach(tab => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

// Restore tab from URL hash
const hash = location.hash.slice(1);
if (hash && document.getElementById(`tab-${hash}`)) {
  switchTab(hash);
}

const textLeft = document.getElementById('text-left');
const textRight = document.getElementById('text-right');
const btnDiff = document.getElementById('btn-diff');
const btnSwap = document.getElementById('btn-swap');
const btnClear = document.getElementById('btn-clear');
const btnHistory = document.getElementById('btn-history');
const diffHistoryPanel = document.getElementById('diff-history');
const diffHistoryList = document.getElementById('diff-history-list');
const btnClearHistory = document.getElementById('btn-clear-history');
const chkSecretsReview = document.getElementById('chk-secrets-review');
const chkInline = document.getElementById('chk-inline');
const chkIgnoreWS = document.getElementById('chk-ignore-whitespace');
const labelInline = document.getElementById('label-inline');
const labelIgnoreWS = document.getElementById('label-ignore-whitespace');
const resultArea = document.getElementById('result-area');
const diffOutput = document.getElementById('diff-output');
const resultStats = document.getElementById('result-stats');
const resultSource = document.getElementById('result-source');
const countLeft = document.getElementById('count-left');
const countRight = document.getElementById('count-right');
const diffNavigation = document.getElementById('diff-navigation');
const diffPosition = document.getElementById('diff-position');
const btnPrevDiff = document.getElementById('btn-prev-diff');
const btnNextDiff = document.getElementById('btn-next-diff');
const secretReviewTools = document.getElementById('secret-review-tools');
const secretPathSearch = document.getElementById('secret-path-search');
const chkShowUnchanged = document.getElementById('chk-show-unchanged');
const btnCopyReview = document.getElementById('btn-copy-review');

let currentSecretReview = null;
const secretReviewValues = new Map();
let diffTargets = [];
let currentDiffIndex = -1;
let diffRunId = 0;
let historyId = 0;
const diffHistory = [];
const maxHistoryEntries = 10;

// Character counts
textLeft.addEventListener('input', () => {
  countLeft.textContent = `${textLeft.value.length} chars`;
});
textRight.addEventListener('input', () => {
  countRight.textContent = `${textRight.value.length} chars`;
});

// Keyboard shortcut
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    runDiff();
  } else if (e.key === 'F7' && !resultArea.classList.contains('hidden')) {
    e.preventDefault();
    goToDiff(e.shiftKey ? -1 : 1);
  }
});

btnDiff.addEventListener('click', () => runDiff());

btnSwap.addEventListener('click', () => {
  const tmp = textLeft.value;
  textLeft.value = textRight.value;
  textRight.value = tmp;
  textLeft.dispatchEvent(new Event('input'));
  textRight.dispatchEvent(new Event('input'));
});

btnClear.addEventListener('click', () => {
  diffRunId++;
  textLeft.value = '';
  textRight.value = '';
  resultArea.classList.add('hidden');
  diffOutput.innerHTML = '';
  currentSecretReview = null;
  secretReviewValues.clear();
  resetDiffNavigation();
  textLeft.dispatchEvent(new Event('input'));
  textRight.dispatchEvent(new Event('input'));
});

chkSecretsReview.addEventListener('change', () => {
  syncDiffModeControls();
  if (!resultArea.classList.contains('hidden')) runDiff({ recordHistory: false });
});
chkInline.addEventListener('change', () => {
  if (!resultArea.classList.contains('hidden')) runDiff({ recordHistory: false });
});
chkIgnoreWS.addEventListener('change', () => {
  if (!resultArea.classList.contains('hidden')) runDiff({ recordHistory: false });
});

btnHistory.addEventListener('click', () => {
  const isHidden = diffHistoryPanel.classList.toggle('hidden');
  btnHistory.setAttribute('aria-expanded', String(!isHidden));
});

btnClearHistory.addEventListener('click', () => {
  diffHistory.length = 0;
  renderDiffHistory();
});

diffHistoryList.addEventListener('click', (event) => {
  const item = event.target.closest('[data-history-id]');
  if (!item) return;
  const index = diffHistory.findIndex(entry => entry.id === Number(item.dataset.historyId));
  if (index < 0) return;

  if (event.target.closest('.diff-history-delete')) {
    diffHistory.splice(index, 1);
    renderDiffHistory();
  } else if (event.target.closest('.diff-history-restore')) {
    restoreDiffHistory(diffHistory[index]);
  }
});

btnPrevDiff.addEventListener('click', () => goToDiff(-1));
btnNextDiff.addEventListener('click', () => goToDiff(1));
secretPathSearch.addEventListener('input', filterSecretRows);
chkShowUnchanged.addEventListener('change', filterSecretRows);
btnCopyReview.addEventListener('click', () => {
  if (!currentSecretReview) return;
  navigator.clipboard.writeText(currentSecretReview.summary)
    .then(() => showToast('Safe review summary copied — no values included'))
    .catch(() => showToast('Unable to access clipboard'));
});

diffOutput.addEventListener('click', (event) => {
  const revealButton = event.target.closest('.secret-reveal');
  if (revealButton) {
    const valueElement = revealButton.parentElement.querySelector('.secret-revealed');
    setSecretValueVisible(revealButton, valueElement.classList.contains('hidden'));
    syncSecretStatusToggle(revealButton.closest('.secret-row'));
    return;
  }

  const statusButton = event.target.closest('.secret-status-toggle');
  if (!statusButton) return;
  const row = statusButton.closest('.secret-row');
  const revealButtons = [...row.querySelectorAll('.secret-reveal')];
  const shouldReveal = revealButtons.some(button => button.parentElement.querySelector('.secret-revealed').classList.contains('hidden'));
  revealButtons.forEach(button => setSecretValueVisible(button, shouldReveal));
  syncSecretStatusToggle(row);
});

function setSecretValueVisible(button, visible) {
  const valueElement = button.parentElement.querySelector('.secret-revealed');
  if (visible) {
    const value = secretReviewValues.get(button.dataset.valueId);
    valueElement.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  } else {
    valueElement.textContent = '';
  }
  valueElement.classList.toggle('hidden', !visible);
  button.textContent = visible ? 'Hide' : 'Reveal';
}

function syncSecretStatusToggle(row) {
  const statusButton = row.querySelector('.secret-status-toggle');
  if (!statusButton) return;
  const values = [...row.querySelectorAll('.secret-revealed')];
  const allVisible = values.every(value => !value.classList.contains('hidden'));
  statusButton.textContent = `${statusButton.dataset.statusLabel} · ${allVisible ? 'Hide both' : 'Reveal both'}`;
  statusButton.setAttribute('aria-expanded', String(allVisible));
}

function syncDiffModeControls() {
  const isSecretsReview = chkSecretsReview.checked;
  chkInline.disabled = isSecretsReview;
  chkIgnoreWS.disabled = isSecretsReview;
  labelInline.classList.toggle('control-disabled', isSecretsReview);
  labelIgnoreWS.classList.toggle('control-disabled', isSecretsReview);
  textLeft.placeholder = isSecretsReview ? 'Paste original secret JSON here...' : 'Paste original text here...';
  textRight.placeholder = isSecretsReview ? 'Paste modified secret JSON here...' : 'Paste modified text here...';
}

syncDiffModeControls();

function normalizeLines(text) {
  let lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  // Remove trailing empty line if text ends with newline
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function captureDiffSnapshot() {
  return {
    original: textLeft.value,
    modified: textRight.value,
    settings: {
      secretsReview: chkSecretsReview.checked,
      inline: chkInline.checked,
      ignoreWhitespace: chkIgnoreWS.checked
    }
  };
}

function recordDiffHistory(snapshot, mode, summary) {
  if (!snapshot.original.trim() && !snapshot.modified.trim()) return;
  const duplicateIndex = diffHistory.findIndex(entry =>
    entry.original === snapshot.original &&
    entry.modified === snapshot.modified &&
    entry.settings.secretsReview === snapshot.settings.secretsReview &&
    entry.settings.inline === snapshot.settings.inline &&
    entry.settings.ignoreWhitespace === snapshot.settings.ignoreWhitespace
  );
  if (duplicateIndex >= 0) diffHistory.splice(duplicateIndex, 1);

  diffHistory.unshift({
    id: ++historyId,
    ...snapshot,
    mode,
    summary,
    timestamp: new Date()
  });
  diffHistory.splice(maxHistoryEntries);
  renderDiffHistory();
}

function renderDiffHistory() {
  btnHistory.textContent = `History (${diffHistory.length})`;
  diffHistoryList.replaceChildren();

  if (diffHistory.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'diff-history-empty';
    empty.textContent = 'No comparisons in this tab yet';
    diffHistoryList.append(empty);
    return;
  }

  for (const entry of diffHistory) {
    const row = document.createElement('div');
    row.className = 'diff-history-entry';
    row.dataset.historyId = entry.id;

    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'diff-history-restore';
    const title = document.createElement('span');
    title.className = 'diff-history-title';
    title.textContent = `${entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${entry.mode}`;
    const summary = document.createElement('span');
    summary.className = 'diff-history-summary';
    summary.textContent = entry.summary;
    restore.append(title, summary);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'diff-history-delete';
    remove.setAttribute('aria-label', 'Delete history entry');
    remove.textContent = '×';
    row.append(restore, remove);
    diffHistoryList.append(row);
  }
}

function restoreDiffHistory(entry) {
  textLeft.value = entry.original;
  textRight.value = entry.modified;
  chkSecretsReview.checked = entry.settings.secretsReview;
  chkInline.checked = entry.settings.inline;
  chkIgnoreWS.checked = entry.settings.ignoreWhitespace;
  syncDiffModeControls();
  textLeft.dispatchEvent(new Event('input'));
  textRight.dispatchEvent(new Event('input'));
  runDiff({ recordHistory: false });
}

renderDiffHistory();

async function runDiff({ recordHistory = true } = {}) {
  const runId = ++diffRunId;
  const snapshot = captureDiffSnapshot();
  if (chkSecretsReview.checked) {
    await runSecretsReview(runId, snapshot, recordHistory);
  } else {
    runTextDiff('', snapshot, recordHistory);
  }
}

function runTextDiff(sourceNote = '', snapshot = captureDiffSnapshot(), recordHistory = true) {
  currentSecretReview = null;
  secretReviewValues.clear();
  secretReviewTools.classList.add('hidden');
  resultSource.textContent = sourceNote;
  const ignoreWS = chkIgnoreWS.checked;
  const inline = chkInline.checked;

  const oldLines = normalizeLines(snapshot.original);
  const newLines = normalizeLines(snapshot.modified);

  // For comparison, optionally normalize whitespace
  let cmpOld = oldLines;
  let cmpNew = newLines;
  if (ignoreWS) {
    cmpOld = oldLines.map(l => l.replace(/\s+/g, ' ').trim());
    cmpNew = newLines.map(l => l.replace(/\s+/g, ' ').trim());
  }

  const edits = diffLines(cmpOld, cmpNew);

  let added = 0, removed = 0, unchanged = 0;
  for (const e of edits) {
    if (e.type === 'insert') added++;
    else if (e.type === 'delete') removed++;
    else unchanged++;
  }

  resultStats.innerHTML = `
    <span class="stat-added">+${added} added</span>
    <span class="stat-removed">-${removed} removed</span>
    <span class="stat-unchanged">${unchanged} unchanged</span>
  `;

  if (added === 0 && removed === 0) {
    diffOutput.innerHTML = '<div style="padding:24px;text-align:center;color:#4caf50;font-size:16px;">No differences found</div>';
    resultArea.classList.remove('hidden');
    resetDiffNavigation();
    if (recordHistory) recordDiffHistory(snapshot, 'Text', 'No differences');
    return;
  }

  if (inline) {
    renderInline(edits, oldLines, newLines);
  } else {
    renderSideBySide(edits, oldLines, newLines);
  }

  resultArea.classList.remove('hidden');
  refreshDiffNavigation();
  resultArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (recordHistory) recordDiffHistory(snapshot, 'Text', `${added} added · ${removed} removed · ${unchanged} unchanged`);
}

async function runSecretsReview(runId, snapshot, recordHistory) {
  resultArea.classList.remove('hidden');
  secretReviewTools.classList.remove('hidden');
  resultSource.textContent = 'Values hidden by default';
  diffOutput.innerHTML = '<div class="review-loading">Reviewing secrets locally…</div>';
  resultStats.innerHTML = '';
  resetDiffNavigation();

  try {
    const review = await buildSecretReview(snapshot.original, snapshot.modified);
    if (runId !== diffRunId) return;
    currentSecretReview = review;
    renderSecretReview(review);
    resultArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (recordHistory) {
      const changed = review.stats.changed + review.stats.typeChanged;
      recordDiffHistory(snapshot, 'Secrets', `${review.stats.added} added · ${review.stats.removed} removed · ${changed} changed`);
    }
  } catch (error) {
    if (runId !== diffRunId) return;
    currentSecretReview = null;
    secretReviewValues.clear();
    if (error.code === 'SECRET_INPUT_ERROR') {
      runTextDiff('Text diff fallback · this input is not valid JSON', snapshot, recordHistory);
      showToast('Non-JSON input detected — using text diff for this comparison');
      return;
    }
    resultStats.innerHTML = '';
    diffOutput.innerHTML = `<div class="review-error"><strong>Secrets review could not run.</strong><br>${escapeHtml(error.message)}<br><span>Fix the JSON or turn off Secrets review to use text diff.</span></div>`;
  }
}

function renderSecretValueCell(row, side, rowIndex) {
  const isOld = side === 'old';
  const isPresent = isOld ? row.oldPresent : row.newPresent;
  if (!isPresent) return '<span class="secret-not-present">Not present</span>';

  const value = isOld ? row.oldValue : row.newValue;
  const description = isOld ? row.oldDescription : row.newDescription;
  const valueId = `secret-${rowIndex}-${side}`;
  secretReviewValues.set(valueId, value);
  return `<div class="secret-value">
    <span class="secret-description">${escapeHtml(description)}</span>
    <button type="button" class="secret-reveal" data-value-id="${valueId}">Reveal</button>
    <code class="secret-revealed hidden"></code>
  </div>`;
}

function renderSecretReview(review) {
  secretReviewValues.clear();
  resultSource.textContent = `${review.original.source} → ${review.modified.source} · values hidden by default`;
  resultStats.innerHTML = `
    <span class="stat-added">+${review.stats.added} added</span>
    <span class="stat-removed">-${review.stats.removed} removed</span>
    <span class="stat-changed">${review.stats.changed + review.stats.typeChanged} changed</span>
    <span class="stat-unchanged">${review.stats.unchanged} unchanged</span>
  `;

  const warnings = review.warnings.length > 0
    ? `<div class="review-warnings"><strong>Warnings</strong>${review.warnings.map(warning => `<div>• ${escapeHtml(warning)}</div>`).join('')}</div>`
    : '';
  const changedCount = review.rows.length - review.stats.unchanged;
  const noChanges = changedCount === 0
    ? '<div class="review-no-changes">No semantic secret changes found</div>'
    : '';

  let rowsHtml = '';
  review.rows.forEach((row, index) => {
    const unchangedClass = row.status === 'unchanged' && !chkShowUnchanged.checked ? ' secret-hidden' : '';
    const changeClass = row.status === 'unchanged' ? '' : ' diff-change';
    const searchValue = `${row.path} ${row.status} ${row.oldDescription} ${row.newDescription}`.toLowerCase();
    const statusLabel = secretStatusLabel(row.status);
    const status = (row.status === 'changed' || row.status === 'type-changed') && row.oldPresent && row.newPresent
      ? `<button type="button" class="secret-status-label secret-status-toggle" data-status-label="${escapeHtml(statusLabel)}" aria-expanded="false">${escapeHtml(statusLabel)} · Reveal both</button>`
      : `<span class="secret-status-label">${escapeHtml(statusLabel)}</span>`;
    rowsHtml += `<tr class="secret-row secret-status-${row.status}${unchangedClass}${changeClass}" data-search="${escapeHtml(searchValue)}">
      <td class="secret-path">${escapeHtml(row.path)}</td>
      <td>${renderSecretValueCell(row, 'old', index)}</td>
      <td>${renderSecretValueCell(row, 'new', index)}</td>
      <td class="secret-status">${status}</td>
    </tr>`;
  });

  diffOutput.classList.remove('inline-diff');
  diffOutput.innerHTML = `${warnings}${noChanges}<table class="secret-review-table">
    <thead><tr><th>JSON path</th><th>Original</th><th>Modified</th><th>Status</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>`;
  filterSecretRows();
}

function filterSecretRows() {
  if (!currentSecretReview) return;
  const query = secretPathSearch.value.trim().toLowerCase();
  const showUnchanged = chkShowUnchanged.checked;
  diffOutput.querySelectorAll('.secret-row').forEach(row => {
    const isUnchanged = row.classList.contains('secret-status-unchanged');
    const matchesSearch = !query || row.dataset.search.includes(query);
    row.classList.toggle('secret-hidden', !matchesSearch || (isUnchanged && !showUnchanged));
  });
  refreshDiffNavigation();
}

function resetDiffNavigation() {
  diffTargets.forEach(target => target.classList.remove('current-diff'));
  diffTargets = [];
  currentDiffIndex = -1;
  diffPosition.textContent = '0 / 0';
  diffNavigation.classList.add('hidden');
}

function refreshDiffNavigation() {
  resetDiffNavigation();
  diffTargets = [...diffOutput.querySelectorAll('.diff-change:not(.secret-hidden)')];
  if (diffTargets.length === 0) return;
  diffNavigation.classList.remove('hidden');
  currentDiffIndex = 0;
  diffTargets[0].classList.add('current-diff');
  diffPosition.textContent = `1 / ${diffTargets.length}`;
}

function goToDiff(direction) {
  if (diffTargets.length === 0) return;
  diffTargets[currentDiffIndex]?.classList.remove('current-diff');
  currentDiffIndex = (currentDiffIndex + direction + diffTargets.length) % diffTargets.length;
  const target = diffTargets[currentDiffIndex];
  target.classList.add('current-diff');
  diffPosition.textContent = `${currentDiffIndex + 1} / ${diffTargets.length}`;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderSideBySide(edits, oldLines, newLines) {
  let html = '<table class="diff-table"><tbody>';
  for (const group of groupLineEdits(edits, oldLines, newLines)) {
    if (group.type === 'equal') {
      const { edit } = group;
      html += `<tr>
        <td class="line-num">${edit.oldIndex + 1}</td>
        <td class="line-content">${escapeHtml(oldLines[edit.oldIndex])}</td>
        <td class="gutter"></td>
        <td class="line-num">${edit.newIndex + 1}</td>
        <td class="line-content">${escapeHtml(newLines[edit.newIndex])}</td>
      </tr>`;
    } else if (group.delete && group.insert) {
      const charDiff = diffChars(oldLines[group.delete.oldIndex], newLines[group.insert.newIndex]);
      html += `<tr class="diff-change">
        <td class="line-num diff-removed">${group.delete.oldIndex + 1}</td>
        <td class="line-content diff-removed">${charDiff.old}</td>
        <td class="gutter"></td>
        <td class="line-num diff-added">${group.insert.newIndex + 1}</td>
        <td class="line-content diff-added">${charDiff.new}</td>
      </tr>`;
    } else if (group.delete) {
      html += `<tr class="diff-change">
        <td class="line-num diff-removed">${group.delete.oldIndex + 1}</td>
        <td class="line-content diff-removed">${escapeHtml(oldLines[group.delete.oldIndex])}</td>
        <td class="gutter"></td>
        <td class="line-num diff-empty"></td>
        <td class="line-content diff-empty">&nbsp;</td>
      </tr>`;
    } else {
      html += `<tr class="diff-change">
        <td class="line-num diff-empty"></td>
        <td class="line-content diff-empty">&nbsp;</td>
        <td class="gutter"></td>
        <td class="line-num diff-added">${group.insert.newIndex + 1}</td>
        <td class="line-content diff-added">${escapeHtml(newLines[group.insert.newIndex])}</td>
      </tr>`;
    }
  }

  html += '</tbody></table>';
  diffOutput.innerHTML = html;
  diffOutput.classList.remove('inline-diff');
}

function renderInline(edits, oldLines, newLines) {
  const segments = [];
  const line = (side, content) => `<span class="inline-change-line inline-change-${side}"><span class="inline-prefix inline-prefix-${side}">${side === 'old' ? '−' : '+'}</span>${content}</span>`;
  const change = content => `<span class="inline-change-group diff-change inline-change">${content}</span>`;

  for (const group of groupLineEdits(edits, oldLines, newLines)) {
    if (group.type === 'equal') {
      segments.push(escapeHtml(newLines[group.edit.newIndex]));
    } else if (group.delete && group.insert) {
      const charDiff = diffChars(oldLines[group.delete.oldIndex], newLines[group.insert.newIndex]);
      segments.push(change(line('old', charDiff.old) + line('new', charDiff.new)));
    } else if (group.delete) {
      segments.push(change(line('old', `<span class="inline-deleted">${escapeHtml(oldLines[group.delete.oldIndex])}</span>`)));
    } else {
      segments.push(change(line('new', `<span class="char-added">${escapeHtml(newLines[group.insert.newIndex])}</span>`)));
    }
  }

  const html = `<pre class="inline-result">${segments.join('\n')}</pre>`;
  diffOutput.innerHTML = html;
  diffOutput.classList.add('inline-diff');
}
