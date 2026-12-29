'use strict';

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { usesLocalFiles } = require('./source');

const windows = process.platform === 'win32';

/**
 * Finds a program on PATH and returns its full path. Never leaves the lookup to
 * spawn(): on Windows that also searches the working directory.
 */
function which(name) {
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter);
  dirs.push(path.join(os.homedir(), '.local', 'bin')); // pipx and uv, before PATH is refreshed
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, windows ? `${name}.exe` : name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // Not here.
    }
  }
  return null;
}

function run(command, args, { signal } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command[0], [...command.slice(1), ...args], {
      // Not the spec's folder: `python -m` would import modules from it.
      cwd: os.homedir(),
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONSAFEPATH: '1' },
      windowsHide: true,
      signal,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (error) => resolve({ code: -1, stdout: '', stderr: error.message, aborted: error.name === 'AbortError' }));
    child.on('close', (code) =>
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }),
    );
  });
}

/** Returns the command line that runs Bikeshed, as an array, or null. */
async function findBikeshed(configuredPath) {
  if (configuredPath) {
    const file = configuredPath.replace(/^~(?=[\\/])/, os.homedir());
    return (await works([file])) ? [file] : null;
  }
  const candidates = [[which('bikeshed')], ...['py', 'python3', 'python'].map((n) => [which(n), '-m', 'bikeshed'])];
  for (const command of candidates) {
    if (command[0] && (await works(command))) return command;
  }
  return null;
}

async function works(command) {
  const { code, stdout } = await run(command, ['--version']);
  return code === 0 && /^\d+\.\d+/m.test(stdout);
}

/**
 * Builds a spec from the given text.
 * Resolves to { html, messages, error, aborted }; html is null if there was no output.
 */
async function build(command, { text, file, dirty, allowNonlocalFiles, signal }) {
  const work = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'bikeshed-preview-'));
  const output = path.join(work, 'out.html');
  let input = file;
  let sibling = null;
  try {
    if (!file || dirty) {
      input = path.join(work, 'index.bs');
      if (file) {
        const dir = path.dirname(file);
        const names = await fs.promises.readdir(dir).catch(() => []);
        if (usesLocalFiles(text, names)) {
          const tag = crypto.randomBytes(4).toString('hex');
          sibling = path.join(dir, `.${path.basename(file, '.bs')}.${tag}.bikeshed-preview.bs`);
        }
      }
      if (sibling) {
        try {
          await fs.promises.writeFile(sibling, text, { flag: 'wx' });
          input = sibling;
        } catch {
          sibling = null; // Read-only folder: build without the local files.
        }
      }
      if (!sibling) await fs.promises.writeFile(input, text);
    }
    const args = ['--print=json', '--no-update', '-f'];
    if (allowNonlocalFiles) args.push('--allow-nonlocal-files');
    const result = await run(command, [...args, 'spec', input, output], { signal });
    const html = await fs.promises.readFile(output, 'utf8').catch(() => null);
    const messages = parseMessages(result.stdout);
    return {
      html,
      messages,
      aborted: Boolean(result.aborted),
      error: html === null ? result.stderr.trim() || messages.map((m) => m.text).join('\n') || `Bikeshed exited with code ${result.code}.` : null,
    };
  } finally {
    if (sibling) await fs.promises.rm(sibling, { force: true }).catch(() => {});
    await fs.promises.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

const severities = { fatal: 'error', link: 'warning', warning: 'warning', lint: 'info' };

/**
 * Reads `--print=json` output: one message per line, so a crash halfway still
 * leaves the messages before it. Lines and columns come back 0-based.
 */
function parseMessages(stdout) {
  const messages = [];
  for (const raw of stdout.split('\n')) {
    let entry;
    try {
      entry = JSON.parse(raw.trim().replace(/,$/, ''));
    } catch {
      continue;
    }
    const severity = severities[entry?.messageType];
    if (!severity) continue;
    const message = { severity, text: entry.text, line: 0, column: 0, include: null };
    const place = /^(\d+)(?::(\d+))?(?:\s+of\s+(.*))?$/s.exec(entry.lineNum ?? '');
    if (place) {
      const line = Number(place[1]) - 1;
      const column = Math.max(0, Number(place[2] ?? 1) - 1);
      const include = /^file '(.+?)'/.exec(place[3] ?? '');
      if (!place[3] || include) Object.assign(message, { line: Math.max(0, line), column, include: include?.[1] ?? null });
      else message.text += ` (line ${place[1]} of ${place[3]})`;
    }
    messages.push(message);
  }
  return messages;
}

module.exports = { build, findBikeshed, parseMessages, which };
