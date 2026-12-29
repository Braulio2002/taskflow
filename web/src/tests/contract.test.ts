import { expect, test } from 'vitest';
import { marisol, problemBody, sessionOf } from './api.ts';
import { schemaOf } from './contract.ts';
import { pageOf, storedTask, summaryOf } from './tasks-api.ts';

const tasks = [storedTask(1, 'pending'), storedTask(2, 'in_progress'), storedTask(3, 'completed')];

test.each([
  ['Session', sessionOf(marisol)],
  ['Problem', problemBody(422, 'VALIDATION_FAILED', [{ field: 'email', code: 'EMAIL_INVALID' }])],
  ['TaskPage', pageOf(tasks)],
  ['TaskPage', pageOf(tasks, 0, 1)],
  ['TaskSummary', summaryOf(tasks)],
  ['TaskSummary', summaryOf([])],
])('the %s used in the tests follows the contract of the API', (name, answer) => {
  expect(schemaOf(name).safeParse(answer).error).toBeUndefined();
});

test('an answer that the API cannot give does not pass', () => {
  expect(schemaOf('Session').safeParse({ user: marisol }).success).toBe(false);
  expect(schemaOf('Task').safeParse({ ...tasks[0], status: 'archived' }).success).toBe(false);
});
