// Read-only pre-commit audit. Reports paths/categories, never matching values.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, lstatSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const temp = mkdtempSync(join(tmpdir(), 'jira-secret-audit-'));
const findings = [];
try {
  const gitDir = existsSync(join(root, '.git')) ? join(root, '.git') : join(temp, '.git');
  if (!existsSync(join(root, '.git'))) execFileSync('git', ['init', '--quiet', temp]);
  const git = (args) =>
    execFileSync('git', [`--git-dir=${gitDir}`, `--work-tree=${root}`, ...args], {
      encoding: 'utf8',
    });
  const files = [
    ...new Set(
      git(['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
        .split('\0')
        .filter(Boolean),
    ),
  ];
  let secrets = [];
  const env = join(root, '.local/jira.env');
  if (existsSync(env)) {
    const text = readFileSync(env, 'utf8');
    const token = text
      .match(/^JIRA_API_TOKEN\s*=\s*(.+)$/m)?.[1]
      ?.trim()
      .replace(/^['"]|['"]$/g, '');
    const email = text
      .match(/^JIRA_EMAIL\s*=\s*(.+)$/m)?.[1]
      ?.trim()
      .replace(/^['"]|['"]$/g, '');
    if (token && token.length > 12)
      secrets = [token, ...(email ? [Buffer.from(`${email}:${token}`).toString('base64')] : [])];
  }
  const patterns = [
    ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
    ['Atlassian token', /ATATT3x[A-Za-z0-9_=-]{20,}/],
    ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/],
    ['AWS access key', /AKIA[0-9A-Z]{16}/],
    [
      'literal credential',
      /(?:api[_-]?token|client[_-]?secret|password|authorization)\s*[:=]\s*['"][A-Za-z0-9_+\/=.-]{32,}['"]/i,
    ],
  ];
  for (const file of files) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    if (lstatSync(path).isSymbolicLink()) {
      findings.push([file, 'symlink requires review']);
      continue;
    }
    const data = readFileSync(path);
    const text = data.toString('utf8');
    // Exact digests of visually reviewed public media; replacements require review again.
    const reviewedMedia = {
      'assets/move-pending.png': '24687434a7d165c82564cb4a8e3aae1e041d7c207de67fd2107227c24901ed7e',
      'assets/mapping-labels.png':
        'c5a45bb744d05eb06a1e85eef3d2592d49240dea6db43f71dca50ca407478e5b',
      'assets/project-chooser.png':
        'b9a6d367f7066b5a4e1e1a03a090926fb03843c4ef5837dfdfd286195797f8a0',
      'assets/mappings.png': 'e410da509b2aa5ec3ae91e9d81e7d2b2173729f89ba4d94d41b5338a6c403ae5',
      'assets/bulk-review.png': '4ff0fabd20b182f7d238c002262cbefc44cba22b023cd8d90df10bd85ac3b92a',
      'assets/attention-inbox.png':
        '1bb27d426243b8891a00b92e87657407e9389731c282b5835f950c6049f3d0a4',
      'assets/worklog-review.png':
        '5c969f23a978e2c93bb7fc696b17dc9fb6e14bb833645f83f59be2ffe6a07c25',
      'assets/icon.png': '2c809a274cf8d89f5587f97f60b3e4f0315bd52ccadae777c9856d066e50e677',
      'assets/dashboard.png': '0b2bef9103b6cf43f83dc886a377c4f71439b877e091575977139f15f7afce17',
      'assets/details.png': 'c0bf0c5e5722d7c9ee1dff799824b0c2bbe39f71d3db97c7dd579917c45f56fe',
      'assets/settings.png': 'fb2a5643cf774f94fe9e2c82ab029650246836aaecd4df3ea95e87821e444d37',
      'assets/mobile.png': '8250531e325d51d2502da68fe9fa01796449bdd13b1ee0f425ae470371dcb31b',
      'assets/appearance.png': 'a74321df14dc428f2bbce63dc12b8156299f902178670d393d1300806cb24c11',
      'assets/filters.png': '25d776c612dda47839bf3b44a158b2511fa500eab25a906c4b6e0a6dec60e9a8',
      'assets/boards.png': '95f08a8f8f0484022744cca180fb7df51990086188ed01358d1f4cea46008665',
      'assets/empty-selection.png':
        '444f95610d328e943f84d210a1c31f3f2d9b95361fa6174967678d5fd544cf2f',
      'assets/transitions.png': '85411d07e7155f1ada37d247adf6b7ea24b84e708b4e23c8b17ed9bf376331fd',
      'assets/agent-states.png': '1d58cc1783f8fcd2ff4d4a52da466ad0e2b27edbcb4086b5ef3c9b059d2e8c34',
    };
    if (reviewedMedia[file] === createHash('sha256').update(data).digest('hex')) continue;
    if (/(?:^|\/)\.local\/|(?:^|\/)jira\.env$|\.(?:png|jpe?g|webp|zip|pdf|tgz)$/i.test(file))
      findings.push([file, 'private artifact or binary requires review']);
    if (secrets.some((secret) => text.includes(secret)))
      findings.push([file, 'matches local Jira credential']);
    for (const [label, pattern] of patterns) if (pattern.test(text)) findings.push([file, label]);
  }
  console.log(
    `Scanned ${files.length} Git candidate files (tracked files included even if ignored).`,
  );
  for (const [path, kind] of findings) console.log(`${path}: ${kind}`);
  console.log(
    findings.length
      ? `${findings.length} finding(s) require review.`
      : 'No credential-pattern or private-artifact findings.',
  );
  console.log(
    'Point-in-time heuristic scan; not a guarantee. Review staged changes before committing.',
  );
  process.exitCode = findings.length ? 1 : 0;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
