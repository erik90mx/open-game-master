import { expect, test } from 'vitest';
import { TRAITS } from '../src/shared/types.ts';

test('hay seis rasgos', () => {
  expect(TRAITS).toHaveLength(6);
});
