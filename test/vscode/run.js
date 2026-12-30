'use strict';

// Opens a spec and its preview in real VS Code stable (downloaded by @vscode/test-electron), with a throwaway
// profile, and checks what suite.js expects. Needs Bikeshed. On Linux without a display: xvfb-run -a npm run test:vscode

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

delete process.env.ELECTRON_RUN_AS_NODE; // Set in VS Code's own terminal; makes the test VS Code start as plain Node.

async function main() {
  const { runTests } = await import('@vscode/test-electron');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-')); // Short: the IPC socket path has a length limit.
  const workspace = path.join(temp, 'ws');
  fs.cpSync(path.join(__dirname, '..', 'fixture'), workspace, { recursive: true });
  try {
    await runTests({
      extensionDevelopmentPath: path.join(__dirname, '..', '..'),
      extensionTestsPath: path.join(__dirname, 'suite.js'),
      launchArgs: [
        workspace,
        `--user-data-dir=${path.join(temp, 'user')}`,
        `--extensions-dir=${path.join(temp, 'ext')}`,
        '--disable-workspace-trust',
        '--no-sandbox',
        '--disable-gpu',
      ],
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
