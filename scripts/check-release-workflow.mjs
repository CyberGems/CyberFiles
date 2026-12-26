// Release workflow hardening guard (SUITE-SECURITY.md section 6).
// Fails when the release workflow stops pinning actions by commit SHA, drops
// the build provenance attestation or the SBOM, publishes an SBOM it never
// generated, or when any workflow floats a reusable shared workflow on @main.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflowsDir = path.join(root, '.github', 'workflows');
const problems = [];

const release = fs.readFileSync(path.join(workflowsDir, 'release.yml'), 'utf8');
const releaseLines = release.split(/\r?\n/);

let pinnedUses = 0;
for (const line of releaseLines) {
  if (/^\s*#/.test(line)) continue;
  const match = /^\s*-?\s*uses:\s*(\S+)/.exec(line);
  if (!match) continue;
  const ref = match[1];
  if (ref.startsWith('./')) continue; // local composite actions ship with the checkout
  if (!/@[0-9a-f]{40}$/.test(ref)) {
    problems.push(`release.yml uses a mutable ref instead of a commit SHA: ${ref}`);
    continue;
  }
  pinnedUses += 1;
}
if (pinnedUses === 0) problems.push('release.yml has no SHA-pinned uses: lines to check');

if (!/uses:\s*actions\/attest-build-provenance@[0-9a-f]{40}\b/.test(release)) {
  problems.push('release.yml does not attest build provenance with actions/attest-build-provenance');
}
if (!/^\s*id-token:\s*write\s*$/m.test(release)) {
  problems.push('release.yml does not grant id-token: write for provenance');
}
if (!/^\s*attestations:\s*write\s*$/m.test(release)) {
  problems.push('release.yml does not grant attestations: write for provenance');
}
if (!/^\s*subject-path:\s*\|?\s*$/m.test(release)) {
  problems.push('the provenance step has no subject-path');
}

if (!/uses:\s*anchore\/sbom-action@[0-9a-f]{40}\b/.test(release)) {
  problems.push('release.yml does not generate an SBOM with anchore/sbom-action');
}
if (!/output-file:\s*\S*sbom\.spdx\.json/.test(release)) {
  problems.push('the SBOM step does not write sbom.spdx.json');
}
const sbomMentions = (release.match(/sbom\.spdx\.json/g) ?? []).length;
if (sbomMentions < 2) {
  problems.push('sbom.spdx.json is generated but never uploaded with the release');
}

// Portable builds fetch the archive directly from the release and verify its
// minisign signature before replacing it, so the workflow has to sign it with
// the app version and publish the .sig beside the archive.
if (!/npx\s+tauri\s+signer\s+sign\b[^\n]*--app-version/.test(release)) {
  problems.push('release.yml does not sign the portable archive with the Tauri minisign signer and --app-version');
}
if (!/Test-Path\s+-LiteralPath\s+\$portableSignaturePath/.test(release)) {
  problems.push('release.yml does not verify that the portable update signature exists');
}
const portableSignatureMentions = (release.match(/CyberFiles_\*_x64-portable\.zip\.sig/g) ?? []).length;
if (portableSignatureMentions < 2) {
  problems.push('release.yml does not attest and publish the portable update signature');
}

// Stable 0.x releases are eligible for winget like any other version, so only
// prerelease tags (the ones carrying a hyphen) may be published as prerelease.
if (/startsWith\(\s*github\.ref_name\s*,\s*'v0\.'\s*\)/.test(release)) {
  problems.push('release.yml treats every v0.x tag as a prerelease, which keeps winget unreachable');
}
if (!/prerelease:\s*\$\{\{\s*contains\(github\.ref_name,\s*'-'\)\s*\}\}/.test(release)) {
  problems.push('release.yml must publish a prerelease only for tags containing a hyphen');
}
const submitWinget = fs.readFileSync(path.join(workflowsDir, 'submit-winget.yml'), 'utf8');
if (!/if:\s*github\.event_name == 'workflow_dispatch' \|\| !github\.event\.release\.prerelease/.test(submitWinget)) {
  problems.push('submit-winget.yml no longer submits published stable releases automatically');
}
if (!/if \(\$release\.isDraft -or \$release\.isPrerelease\)/.test(submitWinget)) {
  problems.push('submit-winget.yml does not reject draft or prerelease submissions explicitly');
}

for (const name of fs.readdirSync(workflowsDir).filter((entry) => /\.ya?ml$/.test(entry))) {
  const text = fs.readFileSync(path.join(workflowsDir, name), 'utf8');
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const match = /^\s*-?\s*uses:\s*(\S+@main)\b/.exec(line);
    if (match) problems.push(`${name} floats a reusable workflow on @main: ${match[1]}`);
  }
}

if (problems.length > 0) {
  console.error('SMOKE FAIL release workflow hardening (SUITE-SECURITY.md section 6):');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `SMOKE PASS release workflow pins ${pinnedUses} action refs, attests provenance, publishes an SBOM and pins shared workflows`,
);
