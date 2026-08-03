const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const testRoot = path.join(root, '.test-hosts', 'wp80-lifecycle');
const baseline = path.join(testRoot, 'api-j-0.1.0.vsix');
const current = path.join(root, 'api-j-agent', 'api-j-win32-x64.vsix');
const extensionId = 'api-j-internal.api-j-agent';
const evidence = [];

if (!fs.existsSync(current)) throw new Error(`LIFECYCLE_ARTIFACT_MISSING: ${current}`);
fs.mkdirSync(testRoot, { recursive: true });
if (!fs.existsSync(baseline)) createBaselineVsix(current, baseline);

const workspace = path.join(testRoot, 'project');
const assets = {
  collection: path.join(workspace, 'api-tests', 'opencollection.yml'),
  config: path.join(workspace, '.api-testing', 'config.json'),
  report: path.join(workspace, '.api-testing', 'reports', 'preserved.json')
};
write(assets.collection, 'opencollection: 1.0.0\ninfo:\n  name: lifecycle-preservation\n');
write(assets.config, '{"environment":"local","secretRef":"{{apiToken}}"}\n');
write(assets.report, '{"status":"completed","passed":1}\n');
const originalHashes = hashes(assets);

for (const host of ['code.cmd', 'kiro.cmd']) {
  const cli = locate(host);
  const name = path.basename(host, '.cmd');
  const extensionsDir = path.join(testRoot, `${name}-extensions`);
  const userDataDir = path.join(testRoot, `${name}-data`);
  fs.mkdirSync(extensionsDir, { recursive: true });
  fs.mkdirSync(userDataDir, { recursive: true });

  run(cli, ['--install-extension', baseline, '--force', '--extensions-dir', extensionsDir, '--user-data-dir', userDataDir]);
  assertVersion(cli, extensionsDir, userDataDir, '0.1.0');
  assertPreserved(originalHashes, assets, `${name} install`);

  run(cli, ['--install-extension', current, '--force', '--extensions-dir', extensionsDir, '--user-data-dir', userDataDir]);
  assertVersion(cli, extensionsDir, userDataDir, '0.2.0');
  assertPreserved(originalHashes, assets, `${name} upgrade`);

  run(cli, ['--uninstall-extension', extensionId, '--extensions-dir', extensionsDir, '--user-data-dir', userDataDir]);
  const listed = run(cli, ['--list-extensions', '--show-versions', '--extensions-dir', extensionsDir, '--user-data-dir', userDataDir]);
  if (listed.toLowerCase().includes(extensionId)) throw new Error(`${name} uninstall left the extension installed`);
  assertPreserved(originalHashes, assets, `${name} uninstall`);
  evidence.push({ host: name, baseline: '0.1.0', upgraded: '0.2.0', uninstalled: true, projectAssetsPreserved: true });
}

const report = { generatedAt: new Date().toISOString(), extensionId, assets: originalHashes, hosts: evidence };
const reportFile = path.join(root, 'api-j-integration', 'packaging', 'install-lifecycle-report.json');
fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`WP80 install -> upgrade -> uninstall passed for ${evidence.map((x) => x.host).join(', ')}; project collection/config/report preserved\n`);

function locate(command) {
  const result = spawnSync('where.exe', [command], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`LIFECYCLE_HOST_MISSING: ${command}`);
  const commandFile = result.stdout.trim().split(/\r?\n/)[0];
  const directory = path.dirname(commandFile);
  const matches = [...fs.readFileSync(commandFile, 'utf8').matchAll(/"(%~dp0[^\"]+)"/g)].map((item) => path.resolve(directory, item[1].replace(/^%~dp0/, '')));
  if (matches.length < 2) throw new Error(`LIFECYCLE_HOST_INVALID: ${commandFile}`);
  return { executable: matches[0], script: matches[1] };
}
function run(cli, args) {
  const command = [quote(cli.executable), quote(cli.script), ...args.map(quote)].join(' ');
  const result = spawnSync(cli.executable, [cli.script, ...args], {
    encoding: 'utf8', timeout: 120000, windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' }
  });
  if (result.status !== 0) throw new Error(`LIFECYCLE_COMMAND_FAILED (${result.status}): ${command}\n${result.stdout}\n${result.stderr}`);
  return `${result.stdout || ''}\n${result.stderr || ''}`;
}
function assertVersion(cli, extensionsDir, userDataDir, version) {
  const output = run(cli, ['--list-extensions', '--show-versions', '--extensions-dir', extensionsDir, '--user-data-dir', userDataDir]);
  if (!output.toLowerCase().includes(`${extensionId}@${version}`)) throw new Error(`LIFECYCLE_VERSION_MISMATCH: expected ${extensionId}@${version}\n${output}`);
}
function assertPreserved(expected, files, stage) {
  const actual = hashes(files);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`PROJECT_ASSET_CHANGED: ${stage}`);
}
function hashes(files) { return Object.fromEntries(Object.entries(files).map(([name, file]) => [name, sha(file)])); }
function sha(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function write(file, content) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); }
function quote(value) { return `"${String(value).replace(/"/g, '""')}"`; }
function createBaselineVsix(source, destination) {
  const AdmZip = require('../../api-j-desktop/node_modules/adm-zip');
  const zip = new AdmZip(source);
  const packageEntry = zip.getEntry('extension/package.json');
  const manifestEntry = zip.getEntry('extension.vsixmanifest');
  if (!packageEntry || !manifestEntry) throw new Error('LIFECYCLE_VSIX_INVALID: expected manifests are missing');
  const packageJson = JSON.parse(packageEntry.getData().toString('utf8'));
  packageJson.version = '0.1.0';
  zip.updateFile('extension/package.json', Buffer.from(`${JSON.stringify(packageJson, null, 2)}\n`));
  const manifest = manifestEntry.getData().toString('utf8').replace(/(<Identity\b[^>]*\bVersion=")[^"]+("[^>]*>)/, (_match, before, after) => `${before}0.1.0${after}`);
  zip.updateFile('extension.vsixmanifest', Buffer.from(manifest));
  zip.writeZip(destination);
}
