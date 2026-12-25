import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const HANDOFF_PATH = path.join(ROOT, 'docs', 'HANDOFF.md');
const REVIEW_PACKET_PATH = path.join(ROOT, 'docs', 'REVIEW_PACKET.md');
const AI_SHOWCASE_PATH = path.join(ROOT, 'docs', 'AI_SHOWCASE.md');
const RENDER_DIR = path.join(ROOT, 'src', 'render');
const MAX_HANDOFF_LINES = 40;
const MAX_REVIEW_PACKET_LINES = 60;

function countLines(text) {
  if (!text) return 0;
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length;
}

function parseMilestoneArg(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--log') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing milestone value for --log');
      }
      return next.trim();
    }
    if (arg && arg.startsWith('--log=')) {
      const value = arg.slice('--log='.length).trim();
      if (!value) {
        throw new Error('Missing milestone value for --log=');
      }
      return value;
    }
  }
  return null;
}

function runCommand(label, cmd, args) {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { label, ok: true, output: stdout.trim() };
  } catch (err) {
    const out = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
    return { label, ok: false, output: out };
  }
}

function collectFiles(dir) {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function checkNoShadowBlur() {
  const hits = [];
  for (const file of collectFiles(RENDER_DIR)) {
    const lines = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes('ctx.shadowBlur')) {
        hits.push(`${path.relative(ROOT, file)}:${i + 1}`);
      }
    }
  }
  if (hits.length > 0) {
    return {
      label: 'no ctx.shadowBlur in src/render/',
      ok: false,
      output: `Forbidden ctx.shadowBlur found at: ${hits.join(', ')}`,
    };
  }
  return {
    label: 'no ctx.shadowBlur in src/render/',
    ok: true,
    output: '0 hits in src/render/',
  };
}

function checkHandoffLimit() {
  if (!existsSync(HANDOFF_PATH)) {
    return {
      label: 'docs/HANDOFF.md <= 40 lines',
      ok: false,
      lines: 0,
      output: 'docs/HANDOFF.md not found',
    };
  }
  const lines = countLines(readFileSync(HANDOFF_PATH, 'utf8'));
  return {
    label: 'docs/HANDOFF.md <= 40 lines',
    ok: lines <= MAX_HANDOFF_LINES,
    lines,
    output: `${lines}/${MAX_HANDOFF_LINES} lines`,
  };
}

function extractTestSummary(output) {
  const lines = output.split('\n').map((l) => l.trim()).filter(Boolean);
  const summary = lines.filter((l) => /Test Files|Tests\s+\d|passed|failed/i.test(l));
  return summary.length > 0 ? summary.slice(-3).join(' | ') : (lines.slice(-1)[0] ?? 'no output');
}

function getGitValue(args, fallback) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || fallback;
  } catch {
    return fallback;
  }
}

function writeReviewPacket({ timestamp, checks, vitestSummary, handoffLines, milestone }) {
  const allOk = checks.every((c) => c.ok);
  const branch = getGitValue(['rev-parse', '--abbrev-ref', 'HEAD'], 'unknown');
  const head = getGitValue(['rev-parse', '--short', 'HEAD'], 'none');
  const statusRaw = getGitValue(['status', '--short'], 'clean');
  const statusLines = statusRaw.split('\n').slice(0, 12);

  const lines = [
    '# MIRROR BREACH — Review Packet (Auto-Generated, Gitignored)',
    `- **Generated:** ${timestamp}`,
    `- **Milestone Arg:** ${milestone ?? 'none'}`,
    `- **Git:** \`${branch}\` @ \`${head}\``,
    `- **Overall Status:** ${allOk ? 'PASS' : 'FAIL'}`,
    `- **HANDOFF Lines:** ${handoffLines}/${MAX_HANDOFF_LINES}`,
    '',
    '## Checks',
    ...checks.map((c) => `- [${c.ok ? 'x' : ' '}] ${c.label}: ${c.ok ? 'PASS' : 'FAIL'}`),
    '',
    '## Test Summary',
    `- ${vitestSummary}`,
    '',
    '## Working Tree (`git status --short`)',
    ...statusLines.map((l) => `- \`${l}\``),
  ];

  const failures = checks.filter((c) => !c.ok);
  if (failures.length > 0) {
    lines.push('', '## Failure Details');
    for (const fail of failures) {
      const snippet = fail.output.split('\n').slice(0, 5).join(' / ');
      lines.push(`- ${fail.label}: ${snippet}`);
    }
  }

  const trimmed = lines.slice(0, MAX_REVIEW_PACKET_LINES);
  mkdirSync(path.dirname(REVIEW_PACKET_PATH), { recursive: true });
  writeFileSync(REVIEW_PACKET_PATH, `${trimmed.join('\n')}\n`, 'utf8');
}

function appendShowcaseEntry({ milestone, timestamp, vitestSummary, handoffLines }) {
  const header = '# MIRROR BREACH — AI Workflow Showcase Log\n\n';
  const existing = existsSync(AI_SHOWCASE_PATH) ? readFileSync(AI_SHOWCASE_PATH, 'utf8') : header;
  const branch = getGitValue(['rev-parse', '--abbrev-ref', 'HEAD'], 'unknown');
  const head = getGitValue(['rev-parse', '--short', 'HEAD'], 'none');
  const entry = [
    `## ${milestone} — ${timestamp}`,
    `- **Branch / Commit:** \`${branch}\` @ \`${head}\``,
    `- **Relay Checks:** \`tsc --noEmit\` PASS, \`vitest\` PASS, \`vite build\` PASS, \`shadowBlur\` 0 hits, \`HANDOFF.md\` ${handoffLines}/${MAX_HANDOFF_LINES} lines`,
    `- **Tests:** ${vitestSummary}`,
    '',
  ].join('\n');

  const prefix = existing.endsWith('\n') ? existing : `${existing}\n`;
  writeFileSync(AI_SHOWCASE_PATH, `${prefix}\n${entry}`, 'utf8');
}

function main() {
  const milestone = parseMilestoneArg(process.argv.slice(2));
  const timestamp = new Date().toISOString();

  const tscCheck = runCommand('npx tsc --noEmit', 'npx', ['tsc', '--noEmit']);
  const vitestCheck = runCommand('npx vitest run --reporter=dot', 'npx', ['vitest', 'run', '--reporter=dot']);
  const buildCheck = runCommand('npm run build', 'npm', ['run', 'build']);
  const shadowBlurCheck = checkNoShadowBlur();
  const handoffCheck = checkHandoffLimit();

  const checks = [tscCheck, vitestCheck, buildCheck, shadowBlurCheck, handoffCheck];
  const vitestSummary = extractTestSummary(vitestCheck.output);

  writeReviewPacket({
    timestamp,
    checks,
    vitestSummary,
    handoffLines: handoffCheck.lines,
    milestone,
  });

  for (const check of checks) {
    console.log(`[${check.ok ? 'PASS' : 'FAIL'}] ${check.label}`);
    if (!check.ok && check.output) {
      console.error(check.output);
    }
  }
  console.log(`[INFO] Tests: ${vitestSummary}`);
  console.log(`[INFO] HANDOFF.md: ${handoffCheck.lines}/${MAX_HANDOFF_LINES} lines`);
  console.log('[INFO] Wrote docs/REVIEW_PACKET.md');

  const failed = checks.some((c) => !c.ok);
  if (failed) {
    process.exitCode = 1;
    return;
  }

  if (milestone) {
    appendShowcaseEntry({
      milestone,
      timestamp,
      vitestSummary,
      handoffLines: handoffCheck.lines,
    });
    console.log(`[INFO] Appended ${milestone} to docs/AI_SHOWCASE.md`);
  }
}

main();
