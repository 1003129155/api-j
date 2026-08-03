const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const output = __dirname;
const projects = [
  { id: 'api-j-agent', root: path.join(root, 'api-j-agent'), auditArgs: [] },
  { id: 'api-j-desktop', root: path.join(root, 'api-j-desktop'), auditArgs: ['--workspace', 'packages/bruno-app', '--workspace', 'packages/bruno-electron'] }
];

const components = [];
const licenses = [];
for (const project of projects) {
  const lock = JSON.parse(fs.readFileSync(path.join(project.root, 'package-lock.json'), 'utf8'));
  for (const [location, item] of Object.entries(lock.packages || {})) {
    if (!location || item.dev || !item.version || !location.includes('node_modules/')) continue;
    const name = location.slice(location.lastIndexOf('node_modules/') + 13);
    const license = normalizeLicense(item.license);
    const component = {
      type: 'library', name, version: item.version,
      'bom-ref': `pkg:npm/${encodeURIComponent(name)}@${item.version}?project=${project.id}`,
      purl: `pkg:npm/${encodeURIComponent(name)}@${item.version}`,
      properties: [{ name: 'api-j:project', value: project.id }]
    };
    if (item.integrity) component.hashes = [{ alg: 'SHA-512', content: item.integrity.replace(/^sha512-/, '') }];
    if (license) component.licenses = [{ license: { id: license } }];
    components.push(component);
    licenses.push({ project: project.id, name, version: item.version, license: license || 'UNKNOWN' });
  }
}
components.sort(sortPackage);
licenses.sort(sortPackage);
const serial = crypto.createHash('sha256').update(JSON.stringify(components)).digest('hex');
write('sbom.cyclonedx.json', {
  bomFormat: 'CycloneDX', specVersion: '1.5', serialNumber: `urn:uuid:${serial.slice(0, 8)}-${serial.slice(8, 12)}-4${serial.slice(13, 16)}-a${serial.slice(17, 20)}-${serial.slice(20, 32)}`,
  version: 1,
  metadata: { component: { type: 'application', name: 'api-j', version: '0.1.0' }, properties: [{ name: 'api-j:scope', value: 'production dependencies only' }] },
  components
});
write('licenses.json', { generatedAt: new Date().toISOString(), scope: 'production', packages: licenses });
fs.writeFileSync(path.join(output, 'THIRD_PARTY_NOTICES.md'), `# api-J third-party production dependencies\n\n${licenses.map((x) => `- ${x.project}: ${x.name}@${x.version} — ${x.license}`).join('\n')}\n`);

const audit = { generatedAt: new Date().toISOString(), scope: 'production', projects: [] };
let unavailable = false;
for (const project of projects) {
  const command = process.platform === 'win32' ? process.env.ComSpec : 'npm';
  const auditArgs = ['audit', '--omit=dev', ...project.auditArgs, '--json'];
  const args = process.platform === 'win32' ? ['/d', '/s', '/c', `npm.cmd ${auditArgs.join(' ')}`] : auditArgs;
  const result = spawnSync(command, args, { cwd: project.root, encoding: 'utf8', timeout: 180000, windowsHide: true });
  let report;
  try { report = JSON.parse(result.stdout || result.stderr); } catch { report = { error: { code: 'AUDIT_OUTPUT_INVALID', summary: String(result.stderr || result.error || '').slice(0, 1000) } }; }
  if (report.error) unavailable = true;
  audit.projects.push({ id: project.id, exitCode: result.status, report });
}
write('vulnerability-report.json', audit);
process.stdout.write(`SBOM components=${components.length}, license rows=${licenses.length}, audits=${unavailable ? 'unavailable' : 'completed'}\n`);
if (unavailable) process.exitCode = 2;

function write(name, value) { fs.writeFileSync(path.join(output, name), `${JSON.stringify(value, null, 2)}\n`); }
function normalizeLicense(value) { return typeof value === 'string' && value.trim() ? value.trim() : undefined; }
function sortPackage(a, b) { return `${a.project || a.properties?.[0]?.value}/${a.name}/${a.version}`.localeCompare(`${b.project || b.properties?.[0]?.value}/${b.name}/${b.version}`); }
