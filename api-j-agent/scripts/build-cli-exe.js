const { execFileSync, spawnSync } = require('node:child_process');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');
const { inject } = require('postject');

const projectRoot = path.resolve(__dirname, '..');
const outputDirectory = path.join(projectRoot, 'resources', 'runtime', 'win32-x64');
const outputExecutable = path.join(outputDirectory, 'api-j-cli.exe');
const sentinelFuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

async function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('api-j-cli.exe can only be built on Windows x64');
  }
  const temporaryRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'api-j-sea-'));
  try {
    const bundlePath = path.join(temporaryRoot, 'api-j-cli.cjs');
    const blobPath = path.join(temporaryRoot, 'api-j-cli.blob');
    const configPath = path.join(temporaryRoot, 'sea-config.json');
    await esbuild.build({
      absWorkingDir: projectRoot,
      entryPoints: ['./src/cli/main.ts'],
      outfile: bundlePath,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node24',
      minify: true,
      keepNames: true,
      sourcemap: false,
      legalComments: 'none',
    });
    await fsp.writeFile(configPath, `${JSON.stringify({
      main: bundlePath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
    }, null, 2)}\n`);
    execFileSync(process.execPath, ['--experimental-sea-config', configPath], { stdio: 'inherit' });
    await fsp.mkdir(outputDirectory, { recursive: true });
    await fsp.copyFile(process.execPath, outputExecutable);
    await inject(outputExecutable, 'NODE_SEA_BLOB', await fsp.readFile(blobPath), { sentinelFuse });
    await verifyExecutable(outputExecutable);
    const size = (await fsp.stat(outputExecutable)).size;
    process.stdout.write(`Built ${path.relative(projectRoot, outputExecutable)} (${size} bytes)\n`);
  } finally {
    await fsp.rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function verifyExecutable(executable) {
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ].map(JSON.stringify).join('\n') + '\n';
  const help = spawnSync(executable, ['--help'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (help.status !== 0 || !help.stdout.includes('api-J CLI')) throw new Error(`standalone CLI help verification failed: ${help.stderr}`);
  const result = spawnSync(executable, ['mcp'], { input, encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`standalone MCP exited ${result.status}: ${result.stderr}`);
  const messages = result.stdout.trim().split(/\r?\n/).map(JSON.parse);
  if (messages.length !== 2 || messages[1]?.result?.tools?.length !== 7) {
    throw new Error(`standalone MCP verification failed: ${result.stdout}`);
  }
  if (result.stderr.trim()) throw new Error(`standalone MCP wrote diagnostics during verification: ${result.stderr}`);
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
