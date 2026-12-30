'use strict';

// Prints the GitHub Release notes for a version: its section of CHANGELOG.md, then how to install.
//   node scripts/release-notes.js 0.1.0

const fs = require('node:fs');
const path = require('node:path');

/** The text under `## <version>` in CHANGELOG.md, or null. */
function changes(version) {
  const text = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  for (const section of text.split(/^## /m).slice(1)) {
    const [heading, ...body] = section.split(/\r?\n/);
    if (heading.trim() === version) return body.join('\n').trim() || null;
  }
  return null;
}

function notes(version) {
  const text = changes(version);
  if (!text) throw new Error(`CHANGELOG.md has no "## ${version}" section with text in it.`);
  return `${text}

## Install

From the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=arronei.bikeshed-extension): search for **Bikeshed Preview** in the Extensions view, or run \`code --install-extension arronei.bikeshed-extension\`. VS Code then keeps it up to date.

Or download the \`.vsix\` from **Assets** below. Don't double-click it: Windows opens \`.vsix\` files with Visual Studio's installer, which can't install VS Code extensions. In VS Code, open the Extensions view, click **⋯** (Views and More Actions), choose **Install from VSIX…** and pick the file.`;
}

if (require.main === module) console.log(notes(process.argv[2]));

module.exports = { changes };
