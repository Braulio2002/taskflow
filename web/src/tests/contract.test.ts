import { expect, test } from 'vitest';
import { z } from 'zod';
import openapi from '../../../contracts/openapi.json' with { type: 'json' };
import { marisol, problemBody, sessionOf } from './api.ts';

const contract = z
  .object({ components: z.object({ schemas: z.record(z.string(), z.record(z.string(), z.json())) }) })
  .parse(openapi);

function schemaOf(name: string) {
  const schema = contract.components.schemas[name];
  if (schema === undefined) throw new Error(`The contract has no ${name}`);
  return z.fromJSONSchema(schema);
}

test('the answers used in the tests follow the contract of the API', () => {
  const problem = problemBody(422, 'VALIDATION_FAILED', [{ field: 'email', code: 'EMAIL_INVALID' }]);

  expect(schemaOf('Session').safeParse(sessionOf(marisol)).error).toBeUndefined();
  expect(schemaOf('Problem').safeParse(problem).error).toBeUndefined();
  expect(schemaOf('Session').safeParse({ user: marisol }).success).toBe(false);
});
