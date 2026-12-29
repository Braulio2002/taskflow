import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { newPerson, register } from './test.ts';

/** El título más largo que se acepta: 120 letras. */
export const LONGEST_TITLE = 'Preparar la demo de los jueves '.repeat(4).slice(0, 119).concat('.');

interface StoredTask {
  readonly title: string;
  readonly description?: string;
  readonly status?: 'pending' | 'in_progress' | 'completed';
}

/** Los pasos hasta cada estado: una pendiente no se completa sin empezarla (BR-01). */
const STEPS = { pending: [], in_progress: ['in_progress'], completed: ['in_progress', 'completed'] } as const;

/** Entra una persona nueva que ya tiene esas tareas, escritas en ese orden. Las guarda por la API, que es más rápido. */
export async function registerWithTasks(page: Page, tasks: readonly StoredTask[]): Promise<void> {
  const answer = page.waitForResponse('**/api/v1/users');
  await register(page, newPerson());
  const { accessToken } = (await (await answer).json()) as { accessToken: string };
  const authorization = `Bearer ${accessToken}`;

  for (const { title, description = '', status = 'pending' } of tasks) {
    const created = await page.request.post('/api/v1/tasks', {
      headers: { authorization, 'idempotency-key': randomUUID() },
      data: { title, description },
      failOnStatusCode: true,
    });
    const { id } = (await created.json()) as { id: string };
    for (const step of STEPS[status]) {
      const options = { headers: { authorization }, data: { status: step }, failOnStatusCode: true };
      await page.request.put(`/api/v1/tasks/${id}/status`, options);
    }
  }
  await page.reload();
}

/** Escribe una tarea en la barra de abajo y la envía con Enter. */
export async function writeTask(page: Page, title: string): Promise<void> {
  const field = page.getByLabel('Nueva tarea');
  await field.fill(title);
  await field.press('Enter');
}
