import { describe, expect, it } from 'vitest';

describe('vitest runner smoke test', () => {
  it('executes deterministic assertions in node environment', () => {
    expect(1280 / 720).toBeCloseTo(16 / 9, 5);
  });
});
