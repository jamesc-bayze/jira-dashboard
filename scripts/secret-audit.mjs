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
      'assets/move-pending.png': '7589bb4ca56d94ba2040ba582b79d60fa947593cb6b30a75d3e7e59d4e298e86',
      'assets/mapping-labels.png':
        'da6cc4a0a9fb9e84be7151a9dd9c024690dd313b723a07b8819c3197f61c414a',
      'assets/project-chooser.png':
        'a64f92559923a90efe1c564fc8f705877520ab8f8671d2eb13b0d81e7f015ff5',
      'assets/mappings.png': 'e410da509b2aa5ec3ae91e9d81e7d2b2173729f89ba4d94d41b5338a6c403ae5',
      'assets/icon.png': '2c809a274cf8d89f5587f97f60b3e4f0315bd52ccadae777c9856d066e50e677',
      'assets/dashboard.png': '109bc705a77ca667d757abecc86350d8fc3ed23c0fb822f8762bbe06c0147c25',
      'assets/details.png': '888a710aee2ce93d935f073914ab40ef749ba152ef2ef86317180372babf8eab',
      'assets/settings.png': '53b38c022850b54dbf8715008c4d1de04943f9de7205bf54f3c8cecc75331f1b',
      'assets/mobile.png': '984509895e3bc1a205671321299cabe4f5ae53c544b9a7271a742a3e5d47b030',
      'assets/appearance.png': 'a74321df14dc428f2bbce63dc12b8156299f902178670d393d1300806cb24c11',
      'assets/filters.png': '0ed86adb7fa7197198213f01a32d56ec6f6b77969add8ff86f328745a9a546cf',
      'assets/boards.png': 'f3c5d50ba9d2984e5ae8c5ddd85c9c5e69c36ad2d00a8eaa623e865c496c7f5c',
      'assets/empty-selection.png':
        '904eec86ea3bbffd2f731bfa7600b1f50a3e279c7ba62003a51668df9ecb3cb6',
      'assets/transitions.png': 'bf37d834aecf966abbdd9a17d69fd4897c05b7212b7229331ce4694011772ad4',
      'assets/agent-states.png': '65e11df37d64dfad30d3903c76ee0fd491e89d8862a68fecd5d7dbcf75e4efd6',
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
