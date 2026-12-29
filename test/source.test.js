'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { findAnchors, usesLocalFiles } = require('../lib/source');

test('finds headings in every form Bikeshed takes', () => {
  const text = [
    'Setext {#setext}',
    '================',
    'No Id Here',
    '----------',
    '## Closed ## {#closed}',
    '### Plain `thing` ###',
    '<h2 id=html>HTML</h2>',
    '<h3>HTML <em>no</em> id</h3>',
  ].join('\r\n');
  assert.deepEqual(findAnchors(text), [
    { line: 0, id: 'setext' },
    { line: 2, heading: 'No Id Here' },
    { line: 4, id: 'closed' },
    { line: 5, heading: 'Plain `thing`' },
    { line: 6, id: 'html' },
    { line: 7, heading: 'HTML no id' },
  ]);
});

test('finds ids and dfns, and skips comments, scripts and code blocks', () => {
  const text = [
    '<p id="a">x <dfn>Foo bar</dfn> <dfn id=b>B</dfn>',
    '<!-- # commented -->',
    '<!--',
    '# also commented {#no}',
    '-->',
    '<script>',
    '# no {#no}',
    '</script>',
    '<pre id=code>',
    '# not a heading',
    '</pre>',
    '# Yes',
  ].join('\n');
  assert.deepEqual(findAnchors(text), [
    { line: 0, id: 'a' },
    { line: 0, id: 'b' },
    { line: 0, dfn: 'Foo bar' },
    { line: 8, id: 'code' },
    { line: 11, heading: 'Yes' },
  ]);
});

test('knows when a build needs the files next to the spec', () => {
  assert.equal(usesLocalFiles('<pre class=include>', []), true);
  assert.equal(usesLocalFiles('<img src=a.png>', []), true);
  assert.equal(usesLocalFiles('# Hi', ['header.include']), true);
  assert.equal(usesLocalFiles('# Hi', ['index.bs', 'README.md']), false);
});
