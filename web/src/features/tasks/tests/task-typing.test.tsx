import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http } from 'msw/http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer } from '../../../tests/api.ts';
import { showOnPhone } from '../../../tests/browser.ts';
import { serveTasks, storedTask, TASKS } from '../../../tests/tasks-api.ts';
import { taskKeys } from '../constants/task.query-keys.ts';
import { elapsedMs } from '../model/task-time.ts';
import { findDetail, findGroup, openTasks } from './support/open-tasks.tsx';

// Cada fila pregunta su tiempo una vez al dibujarse: contar esas preguntas es contar las filas dibujadas.
vi.mock(import('../model/task-time.ts'), { spy: true });
const drawnRows = (): number => vi.mocked(elapsedMs).mock.calls.length;

/** Escribe de una vez, sin esperas: entre contar antes y después no puede pasar otra cosa. */
function write(field: HTMLElement, text: string): void {
  fireEvent.input(field, { target: { value: text } });
}

beforeEach(() => {
  serveTasks([storedTask(1, 'in_progress'), storedTask(2, 'pending')]);
});

describe('FR-06 the list is not drawn again while the person writes', () => {
  test('a new task', async () => {
    openTasks();
    await findDetail('Tarea 1');
    const field = screen.getByRole('textbox', { name: 'Nueva tarea' });
    const before = drawnRows();

    write(field, 'Comprar pan');

    expect(field).toHaveValue('Comprar pan');
    expect(before).toBeGreaterThan(0);
    expect(drawnRows()).toBe(before);
  });

  test('a change to a task', async () => {
    const { user } = openTasks();
    const detail = await findDetail('Tarea 1');
    await user.click(detail.getByRole('button', { name: 'Editar' }));
    const field = screen.getByRole('textbox', { name: 'Título' });
    const before = drawnRows();

    write(field, 'Preparar la demo');

    expect(field).toHaveValue('Preparar la demo');
    expect(before).toBeGreaterThan(0);
    expect(drawnRows()).toBe(before);
  });
});

describe('FR-06 the list is not drawn more than needed with', () => {
  test('a search, until it is asked', async () => {
    const { user } = openTasks();
    await findDetail('Tarea 1');
    await user.click(screen.getByRole('button', { name: 'Buscar una tarea' }));
    const field = screen.getByRole('searchbox', { name: 'Texto que buscas' });
    const before = drawnRows();

    write(field, 'pan');

    expect(field).toHaveValue('pan');
    expect(before).toBeGreaterThan(0);
    expect(drawnRows()).toBe(before);
  });

  test('a search, once for its address and once for its results, however many answers it takes', async () => {
    // Sin el detalle al lado, que también pregunta un tiempo.
    showOnPhone();
    const { user, queryClient } = openTasks();
    await findGroup(/^Pendientes 1$/);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(TASKS, async () => {
        await untilReleased;
        return undefined;
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Buscar una tarea' }));
    const before = drawnRows();

    write(screen.getByRole('searchbox', { name: 'Texto que buscas' }), 'tarea');
    await waitFor(() => {
      expect(queryClient.getQueryState(taskKeys.summary('tarea'))?.status).toBe('success');
    });
    release();
    await waitFor(() => {
      expect(announced('status')).toBe('Tareas con «tarea»: 2');
    });

    expect(drawnRows() - before).toBe(4);
  });
});
