'use strict';

const path = require('node:path');
const vscode = require('vscode');
const { build, findBikeshed, which } = require('./lib/bikeshed');
const { findAnchors } = require('./lib/source');

const VIEW_TYPE = 'bikeshed.preview';
const INSTALL_DOCS = 'https://speced.github.io/bikeshed/#installing';

let context;
let diagnostics;
let preview = null;
let command = null; // How to run Bikeshed, once found.

function config(document) {
  return vscode.workspace.getConfiguration('bikeshed', document?.uri);
}

function isSpec(document) {
  return document?.languageId === 'bikeshed' && ['file', 'untitled'].includes(document.uri.scheme);
}

/** The preview panel. There is one, and it follows the active .bs editor. */
class Preview {
  constructor(panel, document) {
    this.panel = panel;
    this.document = document;
    this.timer = null;
    this.running = false;
    this.again = false;
    this.last = null; // The last render or error, sent again when a hidden panel is shown and reloads.
    this.abort = new AbortController();
    this.quietUntil = 0;

    this.setOptions();
    panel.iconPath = new vscode.ThemeIcon('open-preview');
    panel.webview.onDidReceiveMessage((message) => this.receive(message));
    panel.onDidDispose(() => this.dispose());
    panel.webview.html = this.shell();
    this.showTitle();
    this.render();
  }

  dispose() {
    clearTimeout(this.timer);
    this.abort.abort();
    diagnostics.clear();
    if (preview === this) preview = null;
  }

  setOptions() {
    const roots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri);
    if (this.document.uri.scheme === 'file') roots.push(vscode.Uri.joinPath(this.document.uri, '..'));
    roots.push(vscode.Uri.joinPath(context.extensionUri, 'media'));
    this.panel.webview.options = { enableScripts: true, localResourceRoots: roots };
  }

  showTitle() {
    this.panel.title = `Preview ${path.basename(this.document.fileName)}`;
  }

  follow(document) {
    if (document === this.document) return;
    this.document = document;
    this.last = null;
    this.setOptions();
    this.showTitle();
    diagnostics.clear();
    this.render();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.render(), 400);
  }

  /** One build at a time. Changes made during a build start another one after it. */
  async render() {
    clearTimeout(this.timer);
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.again = false;
        await this.renderOnce();
      } while (this.again && !this.abort.signal.aborted);
    } catch (error) {
      this.show({ type: 'error', title: 'The preview could not be built', detail: String(error?.message ?? error), actions: ['retry'] });
    } finally {
      this.running = false;
    }
  }

  async renderOnce() {
    const { document } = this;
    this.post({ type: 'busy' });
    const settings = config(document);
    command ??= await findBikeshed(settings.get('path'));
    if (!command) {
      const configured = settings.get('path');
      this.show({
        type: 'error',
        title: configured ? 'Bikeshed did not run' : 'Bikeshed is not installed',
        detail: configured
          ? `The bikeshed.path setting is "${configured}", but that isn't a working Bikeshed program.`
          : 'The preview uses the Bikeshed command line tool, which needs Python.',
        actions: configured ? ['settings', 'retry'] : ['install', 'docs', 'settings', 'retry'],
      });
      return;
    }

    const text = document.getText();
    const result = await build(command, {
      text,
      file: document.uri.scheme === 'file' ? document.fileName : null,
      dirty: document.isDirty,
      allowNonlocalFiles: settings.get('allowNonlocalFiles'),
      signal: this.abort.signal,
    });
    if (this.abort.signal.aborted || document !== this.document) return;

    this.report(document, result.messages);
    if (result.html === null) {
      this.show({ type: 'error', title: 'Bikeshed could not build this spec', detail: result.error, actions: ['retry'] });
      return;
    }
    this.show({
      type: 'render',
      key: document.uri.toString(),
      html: result.html,
      base:
        document.uri.scheme === 'file'
          ? `${this.panel.webview.asWebviewUri(vscode.Uri.joinPath(document.uri, '..'))}/`
          : null,
      anchors: findAnchors(text),
      lineCount: document.lineCount,
    });
  }

  report(document, messages) {
    const byFile = new Map([[document.uri.toString(), []]]);
    for (const message of messages) {
      const uri =
        message.include && document.uri.scheme === 'file'
          ? vscode.Uri.file(path.resolve(path.dirname(document.fileName), message.include))
          : document.uri;
      const start = new vscode.Position(message.line, message.column);
      let range = new vscode.Range(start, start);
      if (uri === document.uri && message.line < document.lineCount) {
        const place = document.validatePosition(start);
        range = document.getWordRangeAtPosition(place) ?? new vscode.Range(place, document.lineAt(message.line).range.end);
      }
      const severity = {
        error: vscode.DiagnosticSeverity.Error,
        warning: vscode.DiagnosticSeverity.Warning,
        info: vscode.DiagnosticSeverity.Information,
      }[message.severity];
      const diagnostic = new vscode.Diagnostic(range, message.text, severity);
      diagnostic.source = 'bikeshed';
      const key = uri.toString();
      if (!byFile.has(key)) byFile.set(key, []);
      byFile.get(key).push(diagnostic);
    }
    diagnostics.clear();
    for (const [key, list] of byFile) diagnostics.set(vscode.Uri.parse(key), list);
  }

  editor() {
    return vscode.window.visibleTextEditors.find((e) => e.document === this.document);
  }

  editorLine() {
    const range = this.editor()?.visibleRanges[0];
    return range && config(this.document).get('preview.scrollPreviewWithEditor') ? range.start.line : null;
  }

  editorScrolled() {
    if (Date.now() < this.quietUntil) return;
    const line = this.editorLine();
    if (line !== null) this.post({ type: 'scroll', line });
  }

  async receive(message) {
    const settings = config(this.document);
    switch (message.type) {
      case 'ready':
        if (this.last) this.show(this.last);
        if (this.running) this.post({ type: 'busy' });
        break;
      case 'scrolled': {
        const editor = this.editor();
        if (!editor || !settings.get('preview.scrollEditorWithPreview')) break;
        this.quietUntil = Date.now() + 300;
        const line = this.clampLine(message.line);
        editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.AtTop);
        break;
      }
      case 'doubleClick':
        if (settings.get('preview.doubleClickToSwitchToEditor')) await this.showSource(this.clampLine(message.line));
        break;
      case 'link':
        await this.openLink(String(message.href));
        break;
      case 'install':
        await installBikeshed();
        break;
      case 'docs':
        await vscode.env.openExternal(vscode.Uri.parse(INSTALL_DOCS));
        break;
      case 'settings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'bikeshed.path');
        break;
      case 'retry':
        command = null;
        await this.render();
        break;
    }
  }

  clampLine(line) {
    return Math.min(Math.max(0, Math.floor(Number(line)) || 0), this.document.lineCount - 1);
  }

  async showSource(line) {
    const open = this.editor();
    const editor = await vscode.window.showTextDocument(this.document, open?.viewColumn ?? vscode.ViewColumn.One);
    if (line === undefined) return;
    const position = new vscode.Position(line, 0);
    editor.selection = new vscode.Selection(position, position);
    this.quietUntil = Date.now() + 300;
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  async openLink(href) {
    if (/^(?:https?|mailto):/i.test(href)) {
      await vscode.env.openExternal(vscode.Uri.parse(href));
    } else if (href.startsWith('//')) {
      await vscode.env.openExternal(vscode.Uri.parse(`https:${href}`));
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(href) && this.document.uri.scheme === 'file') {
      const target = vscode.Uri.joinPath(this.document.uri, '..', decodeURIComponent(href.replace(/[?#].*$/, '')));
      await vscode.commands.executeCommand('vscode.open', target);
    }
  }

  /** Shows a render or an error, scrolled to where the editor is. */
  show(message) {
    this.last = message;
    this.post({ ...message, line: this.editorLine() });
  }

  post(message) {
    if (!this.abort.signal.aborted) this.panel.webview.postMessage(message);
  }

  shell() {
    const { webview } = this.panel;
    const media = (name) => webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', name));
    // The spec goes in a frame that inherits this policy. Its inline scripts run
    // (dfn panels need them), and so do the ones W3C and WHATWG boilerplate loads.
    // Other remote scripts don't, and only local files can be fetched, which is
    // how preview.js gets the spec's images.
    const csp = [
      "default-src 'none'",
      `script-src ${webview.cspSource} https://www.w3.org https://resources.whatwg.org 'unsafe-inline'`,
      `connect-src ${webview.cspSource}`,
      `style-src ${webview.cspSource} https: blob: 'unsafe-inline'`,
      `img-src ${webview.cspSource} https: data: blob:`,
      `media-src ${webview.cspSource} https: data: blob:`,
      `font-src ${webview.cspSource} https: data:`,
    ].join('; ');
    const state = JSON.stringify({ uri: this.document.uri.toString() }).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${media('preview.css')}">
</head>
<body data-state="${state}">
<div id="busy" role="progressbar" aria-label="Building the preview"></div>
<div id="error" role="alert" hidden></div>
<main id="frames"><p id="first">Building the preview…</p></main>
<script src="${media('preview.js')}"></script>
</body>
</html>`;
  }
}

async function showPreview(uri, column) {
  if (!vscode.workspace.isTrusted) {
    vscode.window.showWarningMessage('The Bikeshed preview runs Bikeshed on your files, so it needs a trusted workspace.');
    return;
  }
  const document = uri instanceof vscode.Uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
  if (!isSpec(document)) {
    vscode.window.showInformationMessage('Open a .bs file to preview it.');
    return;
  }
  if (preview) {
    preview.follow(document);
    preview.panel.reveal(column, column === vscode.ViewColumn.Beside);
    return;
  }
  const panel = vscode.window.createWebviewPanel(
    VIEW_TYPE,
    'Preview',
    { viewColumn: column, preserveFocus: column === vscode.ViewColumn.Beside },
    { enableFindWidget: true },
  );
  preview = new Preview(panel, document);
}

async function runTask(name, [file, ...args]) {
  const task = new vscode.Task({ type: 'process' }, vscode.TaskScope.Global, name, 'Bikeshed', new vscode.ProcessExecution(file, args));
  const execution = await vscode.tasks.executeTask(task);
  const listener = vscode.tasks.onDidEndTaskProcess((event) => {
    if (event.execution !== execution) return;
    listener.dispose();
    if (event.exitCode !== 0) return;
    command = null;
    preview?.render();
  });
}

async function installBikeshed() {
  const pipx = which('pipx');
  const uv = which('uv');
  const python = which('py') ?? which('python3') ?? which('python');
  if (pipx) await runTask('Install Bikeshed', [pipx, 'install', 'bikeshed']);
  else if (uv) await runTask('Install Bikeshed', [uv, 'tool', 'install', 'bikeshed']);
  else if (python) await runTask('Install Bikeshed', [python, '-m', 'pip', 'install', '--user', 'bikeshed']);
  else {
    const open = 'Get Python';
    if ((await vscode.window.showWarningMessage('Bikeshed needs Python, which was not found.', open)) === open) {
      await vscode.env.openExternal(vscode.Uri.parse('https://www.python.org/downloads/'));
    }
  }
}

async function updateData() {
  if (!vscode.workspace.isTrusted) return;
  command ??= await findBikeshed(config().get('path'));
  if (command) await runTask('Update Bikeshed spec data', [...command, 'update']);
  else vscode.window.showErrorMessage('Bikeshed was not found. Open a preview to install it or set its path.');
}

function activate(extensionContext) {
  context = extensionContext;
  diagnostics = vscode.languages.createDiagnosticCollection('bikeshed');

  context.subscriptions.push(
    diagnostics,
    { dispose: () => preview?.dispose() },
    vscode.commands.registerCommand('bikeshed.showPreview', (uri) => showPreview(uri, vscode.ViewColumn.Active)),
    vscode.commands.registerCommand('bikeshed.showPreviewToSide', (uri) => showPreview(uri, vscode.ViewColumn.Beside)),
    vscode.commands.registerCommand('bikeshed.refreshPreview', () => preview?.render()),
    vscode.commands.registerCommand('bikeshed.showSource', () => preview?.showSource()),
    vscode.commands.registerCommand('bikeshed.updateData', updateData),

    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document !== preview?.document || !event.contentChanges.length) return;
      if (config(event.document).get('preview.updateOn') === 'type') preview.schedule();
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (!preview) return;
      const dir = path.dirname(preview.document.fileName) + path.sep;
      const include = document !== preview.document && document.fileName.startsWith(dir);
      const onSave = config(preview.document).get('preview.updateOn') === 'save';
      if (include || (document === preview.document && onSave)) preview.render();
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (preview && isSpec(editor?.document)) preview.follow(editor.document);
    }),
    vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
      if (event.textEditor.document === preview?.document) preview.editorScrolled();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('bikeshed.path') && !event.affectsConfiguration('bikeshed.allowNonlocalFiles')) return;
      command = null;
      preview?.render();
    }),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(panel, state) {
        try {
          if (!vscode.workspace.isTrusted || preview) throw new Error('Not restorable');
          const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(state.uri));
          preview = new Preview(panel, document);
        } catch {
          panel.dispose(); // The file is gone, or was never saved.
        }
      },
    }),
  );
}

module.exports = { activate };
