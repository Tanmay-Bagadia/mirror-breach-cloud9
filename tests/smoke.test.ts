import { describe, expect, it } from 'vitest';
// @ts-expect-error Node built-in types are intentionally not installed.
import { readFileSync } from 'node:fs';

it.each(['ci', 'deploy'])('runs the %s workflow on Node 26', (name) => {
  const workflow: string = readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8');
  expect(workflow).toMatch(/node-version: 26\s/);
});

it('gates the Pages build on a successful test run', () => {
  const workflow: string = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const build = workflow.split('  deploy:')[0]!;
  expect(build).toMatch(/run: npm ci\s+.*\s+run: npm test\s+.*\s+run: npm run build\s/);
  expect(build).not.toContain('continue-on-error: true');
});

describe('vitest runner smoke test', () => {
  it('executes deterministic assertions in node environment', () => {
    expect(1280 / 720).toBeCloseTo(16 / 9, 5);
  });
});
