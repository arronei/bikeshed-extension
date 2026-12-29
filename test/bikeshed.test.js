'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { build, findBikeshed, parseMessages } = require('../lib/bikeshed');

const fixture = path.join(__dirname, 'fixture', 'index.bs');

test('reads messages and their places', () => {
  const messages = parseMessages(`[
  {"lineNum": "15:45", "messageType": "link", "text": "a"},
  {"lineNum": "7", "messageType": "fatal", "text": "b"},
  {"lineNum": null, "messageType": "warning", "text": "c"},
  {"lineNum": "3:1 of file 'parts/a.include' (included by a block on 23:1)", "messageType": "lint", "text": "d"},
  {"lineNum": "10:33 of computed-metadata.include", "messageType": "fatal", "text": "e"},
  {"lineNum": null, "messageType": "success", "text": "f"}
]`);
  assert.deepEqual(messages, [
    { severity: 'warning', text: 'a', line: 14, column: 44, include: null },
    { severity: 'error', text: 'b', line: 6, column: 0, include: null },
    { severity: 'warning', text: 'c', line: 0, column: 0, include: null },
    { severity: 'info', text: 'd', line: 2, column: 0, include: 'parts/a.include' },
    { severity: 'error', text: 'e (line 10 of computed-metadata.include)', line: 0, column: 0, include: null },
  ]);
});

test('keeps the messages printed before a crash', () => {
  assert.equal(parseMessages('[\n  {"lineNum": "1", "messageType": "fatal", "text": "a"}, \nTraceback').length, 1);
});

test('builds unsaved text with its includes, and cleans up', async (t) => {
  const command = await findBikeshed(process.env.BIKESHED_PATH ?? '');
  if (!command) return t.skip('Bikeshed is not installed');
  const before = fs.readdirSync(path.dirname(fixture));
  const text = `${fs.readFileSync(fixture, 'utf8')}\n## Unsaved café ## {#unsaved}\n`;
  const result = await build(command, { text, file: fixture, dirty: true });
  assert.equal(result.error, null);
  assert.match(result.html, /id="unsaved"[\s\S]*café/);
  assert.match(result.html, /From an include/);
  assert.ok(result.messages.some((m) => m.include === 'parts/extra.include' && m.line === 2));
  assert.deepEqual(fs.readdirSync(path.dirname(fixture)), before);
});

test('reports a path that is not Bikeshed', async () => {
  assert.equal(await findBikeshed(process.execPath), null);
  assert.equal(await findBikeshed('/no/such/file'), null);
});
