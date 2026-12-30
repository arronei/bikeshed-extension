'use strict';

// Runs inside VS Code. See run.js.

const assert = require('node:assert/strict');
const vscode = require('vscode');

async function until(what, check) {
  for (let i = 0; i < 120; i++) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

function previewTab() {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .find((tab) => tab.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith('bikeshed.preview'));
}

exports.run = async function run() {
  const folder = vscode.workspace.workspaceFolders[0].uri;
  const spec = vscode.Uri.joinPath(folder, 'index.bs');
  const include = vscode.Uri.joinPath(folder, 'parts', 'extra.include');

  const document = await vscode.workspace.openTextDocument(spec);
  assert.equal(document.languageId, 'bikeshed');
  await vscode.window.showTextDocument(document);
  await vscode.commands.executeCommand('bikeshed.showPreviewToSide');

  const tab = await until('the preview', previewTab);
  assert.equal(tab.label, 'Preview index.bs');
  assert.equal(tab.group.viewColumn, vscode.ViewColumn.Two);

  // Only a finished Bikeshed build puts a problem in the included file.
  const problems = await until("Bikeshed's messages", () => {
    const list = vscode.languages.getDiagnostics(include);
    return list.length && list;
  });
  assert.equal(problems[0].source, 'bikeshed');
  console.log(`VS Code ${vscode.version}: the preview opened and Bikeshed built the spec`);
};
