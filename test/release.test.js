'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { changes } = require('../scripts/release-notes');
const { version } = require('../package.json');

test('the changelog says what is new in this version', () => {
  assert.ok(changes(version), `Add a "## ${version}" section to CHANGELOG.md`);
  assert.equal(changes('0.0.0'), null);
});
