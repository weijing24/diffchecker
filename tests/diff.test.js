const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const context = {};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'diff.js'), 'utf8'), context);

const oldLines = ['{', '  "AGENT_GW": "key-a",', '  "ANNOUNCEMENT": "key-b"', '}'];
const newLines = ['{', '   "ANNOUNCEMENT": "key-b"', '}'];
const edits = context.diffLines(oldLines, newLines);
const groups = context.groupLineEdits(edits, oldLines, newLines);
const changes = groups.filter(group => group.type === 'change');

assert.strictEqual(changes.length, 2);
assert(changes[0].delete);
assert.strictEqual(changes[0].insert, undefined);
assert(changes[1].delete);
assert(changes[1].insert);

const shortDiff = context.diffChars('asdasdasdasdasdasdasdasd', 'asdasdasdasdasasdasd');
assert(shortDiff.old.includes('char-removed'));
assert(!shortDiff.new.includes('char-added'));

const escapedDiff = context.diffChars('<old>', '<new>');
assert(!escapedDiff.old.includes('<old>'));
assert(escapedDiff.old.includes('&lt;'));

const longOld = `prefix ${'a'.repeat(400)} old`;
const longNew = `prefix ${'a'.repeat(400)} new`;
const longDiff = context.diffChars(longOld, longNew);
assert(longDiff.old.includes('char-removed'));
assert(longDiff.new.includes('char-added'));

console.log('diff tests passed');
