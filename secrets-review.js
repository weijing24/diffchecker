// AWS Secrets review helpers. Everything runs in browser memory only.

function secretInputError(message) {
  const error = new Error(message);
  error.code = 'SECRET_INPUT_ERROR';
  return error;
}

function secretValueType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function appendSecretPath(path, key, isArrayIndex = false) {
  if (isArrayIndex) return `${path}[${key}]`;
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}

function findDuplicateJsonKeys(text) {
  let index = 0;
  const duplicates = [];

  function skipWhitespace() {
    while (/\s/.test(text[index] || '')) index++;
  }

  function parseString() {
    const start = index;
    index++;
    while (index < text.length) {
      if (text[index] === '\\') {
        index += 2;
      } else if (text[index] === '"') {
        index++;
        return JSON.parse(text.slice(start, index));
      } else {
        index++;
      }
    }
    throw new Error('Unterminated JSON string');
  }

  function parseValue(path) {
    skipWhitespace();
    if (text[index] === '{') {
      parseObject(path);
      return;
    }
    if (text[index] === '[') {
      parseArray(path);
      return;
    }
    if (text[index] === '"') {
      parseString();
      return;
    }
    while (index < text.length && !/[\s,}\]]/.test(text[index])) index++;
  }

  function parseObject(path) {
    const keys = new Set();
    index++;
    skipWhitespace();
    if (text[index] === '}') {
      index++;
      return;
    }

    while (index < text.length) {
      skipWhitespace();
      const key = parseString();
      const keyPath = appendSecretPath(path, key);
      if (keys.has(key)) duplicates.push(keyPath);
      keys.add(key);
      skipWhitespace();
      if (text[index] !== ':') throw new Error('Expected colon after JSON key');
      index++;
      parseValue(keyPath);
      skipWhitespace();
      if (text[index] === '}') {
        index++;
        return;
      }
      if (text[index] !== ',') throw new Error('Expected comma in JSON object');
      index++;
    }
  }

  function parseArray(path) {
    index++;
    skipWhitespace();
    if (text[index] === ']') {
      index++;
      return;
    }

    let itemIndex = 0;
    while (index < text.length) {
      parseValue(appendSecretPath(path, itemIndex, true));
      itemIndex++;
      skipWhitespace();
      if (text[index] === ']') {
        index++;
        return;
      }
      if (text[index] !== ',') throw new Error('Expected comma in JSON array');
      index++;
    }
  }

  try {
    parseValue('$');
    return duplicates;
  } catch (_) {
    return [];
  }
}

function parseSecretInput(text, label) {
  if (!text.trim()) throw secretInputError(`${label} is empty`);

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw secretInputError(`${label} is not valid JSON: ${error.message}`);
  }

  let source = 'JSON value';
  let duplicateKeys = findDuplicateJsonKeys(text);
  const warnings = [];

  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    Object.prototype.hasOwnProperty.call(parsed, 'SecretString')
  ) {
    if (typeof parsed.SecretString !== 'string') {
      throw secretInputError(`${label} SecretString is not a string`);
    }
    source = 'AWS CLI SecretString';
    duplicateKeys = findDuplicateJsonKeys(parsed.SecretString);
    try {
      parsed = JSON.parse(parsed.SecretString);
    } catch (_) {
      warnings.push(`${label} SecretString contains plain text rather than JSON`);
      parsed = parsed.SecretString;
    }
  }

  if (duplicateKeys.length > 0) {
    warnings.push(`${label} contains duplicate keys: ${duplicateKeys.join(', ')}`);
  }

  return { value: parsed, source, warnings };
}

function addSecretTreeRows(rows, value, path, status, side) {
  const type = secretValueType(value);
  const isContainer = type === 'object' || type === 'array';
  const keys = type === 'array' ? value.map((_, index) => index) : type === 'object' ? Object.keys(value) : [];

  if (!isContainer || keys.length === 0) {
    rows.push({
      path,
      status,
      oldPresent: side === 'old',
      newPresent: side === 'new',
      oldValue: side === 'old' ? value : undefined,
      newValue: side === 'new' ? value : undefined
    });
    return;
  }

  for (const key of keys) {
    addSecretTreeRows(
      rows,
      value[key],
      appendSecretPath(path, key, type === 'array'),
      status,
      side
    );
  }
}

function compareSecretNodes(rows, oldPresent, oldValue, newPresent, newValue, path) {
  if (!oldPresent) {
    addSecretTreeRows(rows, newValue, path, 'added', 'new');
    return;
  }
  if (!newPresent) {
    addSecretTreeRows(rows, oldValue, path, 'removed', 'old');
    return;
  }

  const oldType = secretValueType(oldValue);
  const newType = secretValueType(newValue);
  if (oldType !== newType) {
    rows.push({
      path,
      status: 'type-changed',
      oldPresent: true,
      newPresent: true,
      oldValue,
      newValue
    });
    return;
  }

  if (oldType === 'object') {
    const keys = [...new Set([...Object.keys(oldValue), ...Object.keys(newValue)])].sort();
    if (keys.length === 0) {
      rows.push({ path, status: 'unchanged', oldPresent: true, newPresent: true, oldValue, newValue });
    }
    for (const key of keys) {
      compareSecretNodes(
        rows,
        Object.prototype.hasOwnProperty.call(oldValue, key),
        oldValue[key],
        Object.prototype.hasOwnProperty.call(newValue, key),
        newValue[key],
        appendSecretPath(path, key)
      );
    }
    return;
  }

  if (oldType === 'array') {
    const length = Math.max(oldValue.length, newValue.length);
    if (length === 0) {
      rows.push({ path, status: 'unchanged', oldPresent: true, newPresent: true, oldValue, newValue });
    }
    for (let index = 0; index < length; index++) {
      compareSecretNodes(
        rows,
        index < oldValue.length,
        oldValue[index],
        index < newValue.length,
        newValue[index],
        appendSecretPath(path, index, true)
      );
    }
    return;
  }

  rows.push({
    path,
    status: Object.is(oldValue, newValue) ? 'unchanged' : 'changed',
    oldPresent: true,
    newPresent: true,
    oldValue,
    newValue
  });
}

function sha256Fallback(value) {
  const bytes = new TextEncoder().encode(value);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(paddedLength);
  data.set(bytes);
  data[bytes.length] = 0x80;

  const view = new DataView(data.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const state = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];
  const constants = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const words = new Uint32Array(64);
  const rotateRight = (word, bits) => (word >>> bits) | (word << (32 - bits));

  for (let offset = 0; offset < data.length; offset += 64) {
    for (let index = 0; index < 16; index++) {
      words[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index++) {
      const sigma0 = rotateRight(words[index - 15], 7) ^ rotateRight(words[index - 15], 18) ^ (words[index - 15] >>> 3);
      const sigma1 = rotateRight(words[index - 2], 17) ^ rotateRight(words[index - 2], 19) ^ (words[index - 2] >>> 10);
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = state;
    for (let index = 0; index < 64; index++) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + constants[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }

  return state.map(word => word.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(value) {
  if (globalThis.crypto?.subtle) {
    try {
      const bytes = new TextEncoder().encode(value);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    } catch (_error) {
      // Some non-secure browser contexts expose crypto without a usable SubtleCrypto implementation.
    }
  }
  return sha256Fallback(value);
}

async function describeSecretValue(value) {
  const type = secretValueType(value);
  if (type === 'string') {
    const pemMatch = value.match(/^-----BEGIN ([^-]+)-----[\s\S]*-----END \1-----\s*$/);
    if (pemMatch) {
      const fingerprint = await sha256Hex(value);
      return `PEM ${pemMatch[1]} · ${value.length} chars · SHA-256 ${fingerprint.slice(0, 16)}…`;
    }
    const lineCount = value.split('\n').length;
    return lineCount > 1
      ? `string · ${value.length} chars · ${lineCount} lines`
      : `string · ${value.length} chars`;
  }
  if (type === 'array') return `array · ${value.length} items`;
  if (type === 'object') return `object · ${Object.keys(value).length} keys`;
  return type;
}

function secretStatusLabel(status) {
  return {
    added: 'Added',
    removed: 'Removed',
    changed: 'Changed',
    'type-changed': 'Type changed',
    unchanged: 'Unchanged'
  }[status];
}

function buildSecretReviewSummary(review) {
  const output = [
    'AWS Secret Review',
    '',
    `Original: ${review.original.source}`,
    `Modified: ${review.modified.source}`,
    `Added: ${review.stats.added}`,
    `Removed: ${review.stats.removed}`,
    `Changed: ${review.stats.changed}`,
    `Type changed: ${review.stats.typeChanged}`,
    `Unchanged: ${review.stats.unchanged}`
  ];

  if (review.warnings.length > 0) {
    output.push('', 'Warnings:', ...review.warnings.map(warning => `- ${warning}`));
  }

  for (const status of ['added', 'removed', 'changed', 'type-changed']) {
    const rows = review.rows.filter(row => row.status === status);
    if (rows.length === 0) continue;
    output.push('', `${secretStatusLabel(status)}:`);
    for (const row of rows) {
      if (status === 'added') {
        output.push(`- ${row.path}: ${row.newDescription}`);
      } else if (status === 'removed') {
        output.push(`- ${row.path}: ${row.oldDescription}`);
      } else {
        output.push(`- ${row.path}: ${row.oldDescription} -> ${row.newDescription}`);
      }
    }
  }

  return output.join('\n');
}

function findSecretReviewWarnings(rows) {
  const warnings = [];
  const placeholderPattern = /^(change[-_ ]?me|replace[-_ ]?me|placeholder|example|dummy|todo)$/i;
  for (const row of rows) {
    if (row.status === 'unchanged' || !row.newPresent) continue;
    if (row.newValue === null) {
      warnings.push(`${row.path} changed to null`);
    } else if (typeof row.newValue === 'string' && row.newValue.trim() === '') {
      warnings.push(`${row.path} changed to an empty string`);
    } else if (typeof row.newValue === 'string' && placeholderPattern.test(row.newValue.trim())) {
      warnings.push(`${row.path} changed to a placeholder value`);
    }
  }
  return warnings;
}

async function buildSecretReview(originalText, modifiedText) {
  const original = parseSecretInput(originalText, 'Original');
  const modified = parseSecretInput(modifiedText, 'Modified');
  const rows = [];
  compareSecretNodes(rows, true, original.value, true, modified.value, '$');

  await Promise.all(rows.map(async row => {
    row.oldDescription = row.oldPresent ? await describeSecretValue(row.oldValue) : 'not present';
    row.newDescription = row.newPresent ? await describeSecretValue(row.newValue) : 'not present';
  }));

  const stats = { added: 0, removed: 0, changed: 0, typeChanged: 0, unchanged: 0 };
  const statKey = { added: 'added', removed: 'removed', changed: 'changed', 'type-changed': 'typeChanged', unchanged: 'unchanged' };
  for (const row of rows) stats[statKey[row.status]]++;
  const review = {
    original,
    modified,
    rows,
    stats,
    warnings: [...original.warnings, ...modified.warnings, ...findSecretReviewWarnings(rows)]
  };
  review.summary = buildSecretReviewSummary(review);
  return review;
}
