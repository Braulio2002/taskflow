import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { CONTRACT_FILE, createContract } from '../scripts/contract.ts';

describe('contracts/openapi.json', () => {
  it('describes the routes that exist now. If this fails, run: npm run contract', async () => {
    const published = await readFile(CONTRACT_FILE, 'utf8');
    expect(await createContract()).toBe(published.replaceAll('\r\n', '\n'));
  });
});
