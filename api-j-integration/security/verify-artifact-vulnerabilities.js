const asar = require('../../api-j-desktop/node_modules/@electron/asar');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const archive = path.join(root, 'api-j-desktop/packages/bruno-electron/out/win-unpacked/resources/app.asar');
const audit = JSON.parse(fs.readFileSync(path.join(__dirname, 'vulnerability-report.json'), 'utf8'));
const desktop = audit.projects.find((project) => project.id === 'api-j-desktop');
if (!desktop) throw new Error('ARTIFACT_AUDIT_MISSING: desktop audit not found');
const files = new Set(asar.listPackage(archive).map((item) => item.replace(/^\\/, '').replace(/\\/g, '/').toLowerCase()));
const findings = [];
for (const [name, vulnerability] of Object.entries(desktop.report.vulnerabilities || {})) {
  const reachableNodes = (vulnerability.nodes || []).filter((node) => {
    const prefix = node.replace(/\\/g, '/').toLowerCase();
    return [...files].some((file) => file === prefix || file.startsWith(`${prefix}/`));
  });
  findings.push({ name, severity: vulnerability.severity, auditedNodes: vulnerability.nodes || [], reachableNodes, reachable: reachableNodes.length > 0 });
}
const reachable = findings.filter((item) => item.reachable);
const gateFailures = reachable.filter((item) => ['high', 'critical'].includes(item.severity));
const report = {
  generatedAt: new Date().toISOString(), archive: path.relative(root, archive).replace(/\\/g, '/'),
  sourceAuditFindings: findings.length, artifactReachableFindings: reachable.length,
  highOrCriticalReachable: gateFailures.length, findings
};
fs.writeFileSync(path.join(__dirname, 'artifact-vulnerability-gate.json'), `${JSON.stringify(report, null, 2)}\n`);
if (gateFailures.length) throw new Error(`ARTIFACT_VULNERABILITY_GATE_FAILED: ${gateFailures.map((item) => `${item.name}:${item.severity}`).join(', ')}`);
process.stdout.write(`Artifact vulnerability gate passed: ${findings.length} source findings reviewed, ${reachable.length} reachable, 0 high/critical\n`);
