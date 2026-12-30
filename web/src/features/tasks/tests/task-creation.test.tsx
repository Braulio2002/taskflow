import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { showOnPhone } from '../../../tests/browser.ts';
import { serveTasks, storedTask, taskId, TASKS } from '../../../tests/tasks-api.ts';
import { findDetail, findGroup, listedTitles, openTasks } from './support/open-tasks.tsx';

const demo = storedTask(1, 'in_progress', { title: 'Preparar la demo' });
const created = storedTask(2, 'pending', { title: 'Comprar pan' });

const title = () => screen.getByRole('textbox', { name: 'Nueva tarea' });
const description = () => screen.getByRole('textbox', { name: 'Descripción, opcional' });
const submit = () => screen.getByRole('button', { name: 'Crear tarea' });

/** La barra aparece cuando la página termina de cargar. */
async function openBar(path = '/tasks') {
  const opened = openTasks(path);
  await screen.findByRole('textbox', { name: 'Nueva tarea' });
  return opened;
}

/** Anota la clave de cada envío, y los responde en orden. La última respuesta se repite. */
function answerCreations(...answers: (() => Response | Promise<Response>)[]): (string | null)[] {
  const keys: (string | null)[] = [];
  api.use(
    http.post(TASKS, ({ request }) => {
      keys.push(request.headers.get('idempotency-key'));
      const answer = answers[keys.length - 1] ?? answers.at(-1);
      return answer?.();
    }),
  );
  return keys;
}

const lose = () => HttpResponse.error();
const accept = () => HttpResponse.json(created, { status: 201 });

describe('FR-05 creating a task', () => {
  test('with Enter it is saved, listed and shown', async () => {
    const { received } = serveTasks([demo]);
    const { user } = await openBar();

    await user.type(title(), 'Comprar pan{Enter}');

    expect(await screen.findByText('Creaste «Comprar pan»')).toBeVisible();
    expect(received).toMatchObject([{ method: 'POST', body: { title: 'Comprar pan', description: '' } }]);
    expect(received[0]?.idempotencyKey).toMatch(/^[\da-f-]{36}$/);
    await findGroup(/^Pendientes 1$/);
    await findDetail('Comprar pan');
  });

  test('leaves the bar empty and ready for the next one', async () => {
    serveTasks([demo]);
    const { user } = await openBar();

    await user.type(title(), 'Comprar pan{Enter}');
    await screen.findByText('Creaste «Comprar pan»');

    expect(title()).toHaveValue('');
    expect(title()).toHaveFocus();
    expect(screen.queryByRole('textbox', { name: 'Descripción, opcional' })).not.toBeInTheDocument();
    await user.keyboard('Pagar la luz{Enter}');
    await waitFor(() => {
      expect(listedTitles()).toEqual(['Preparar la demo', 'Pagar la luz', 'Comprar pan']);
    });
  });
});

describe('FR-05 creating a task with a description, or on a phone', () => {
  test('can carry a description', async () => {
    const { received } = serveTasks([]);
    const { user } = await openBar();
    await user.click(title());

    await user.keyboard('Comprar pan');
    await user.type(description(), 'Dos integrales{Enter}y uno francés');
    await user.click(submit());
    await screen.findByText('Creaste «Comprar pan»');

    expect(received).toMatchObject([{ body: { title: 'Comprar pan', description: 'Dos integrales\ny uno francés' } }]);
  });

  test('on a phone the list stays in view, to write another', async () => {
    showOnPhone();
    serveTasks([demo]);
    const { user, address } = await openBar();

    await user.type(title(), 'Comprar pan{Enter}');
    await screen.findByText('Creaste «Comprar pan»');

    expect(address()).toBe('/tasks');
    expect(listedTitles()).toEqual(['Preparar la demo', 'Comprar pan']);
  });
});

function serveTheDemoTask(): void {
  beforeEach(() => {
    serveTasks([demo]);
  });
}

describe('FR-05 the bar', () => {
  serveTheDemoTask();

  test('closes when it is left empty', async () => {
    const { user } = await openBar();
    await user.click(title());
    expect(description()).toBeVisible();

    await user.click(await screen.findByRole('link', { name: 'Preparar la demo' }));

    expect(screen.queryByRole('textbox', { name: 'Descripción, opcional' })).not.toBeInTheDocument();
  });

  test('keeps what is written while another task is seen', async () => {
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan');

    await user.click(await screen.findByRole('link', { name: 'Preparar la demo' }));

    expect(title()).toHaveValue('Comprar pan');
    expect(description()).toBeVisible();
  });

  test('keeps it on a phone too, where the task takes the place of the list', async () => {
    showOnPhone();
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan');

    await user.click(await screen.findByRole('link', { name: 'Preparar la demo' }));
    await screen.findByRole('heading', { level: 1, name: 'Preparar la demo' });
    expect(screen.queryByRole('textbox', { name: 'Nueva tarea' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Tareas' }));

    expect(title()).toHaveValue('Comprar pan');
    expect(description()).toBeVisible();
  });

  test('keeps it after an address that leads to no task', async () => {
    const { user, goBack } = openTasks('/tasks', [`/tasks/${taskId(99)}`]);
    await user.type(await screen.findByRole('textbox', { name: 'Nueva tarea' }), 'Comprar pan');

    await goBack();
    await user.click(await screen.findByRole('link', { name: 'Ir a mis tareas' }));

    expect(title()).toHaveValue('Comprar pan');
  });
});

describe('FR-05 the bar checks what is written', () => {
  serveTheDemoTask();

  test('BR-04 without a title it says so, and does not ask the API', async () => {
    const keys = answerCreations(accept);
    const { user } = await openBar();

    await user.type(title(), '   {Enter}');

    await waitFor(() => {
      expect(announced('alert')).toBe('Escribe un título para crear la tarea.');
    });
    expect(title()).toHaveAttribute('aria-invalid', 'true');
    expect(title()).toHaveAccessibleDescription('Escribe un título para crear la tarea.');
    expect(keys).toEqual([]);
    await user.type(title(), 'Comprar pan');
    expect(announced('alert')).toBe('');
  });
});

describe('FR-05 sending only once', () => {
  serveTheDemoTask();

  test('two Enter in a row are one task', async () => {
    const { untilReleased, release } = holdAnswer();
    const keys = answerCreations(async () => {
      await untilReleased;
      return accept();
    });
    const { user } = await openBar();

    await user.type(title(), 'Comprar pan{Enter}{Enter}');
    await waitFor(() => {
      expect(announced('status')).toBe('Creando la tarea');
    });
    await user.click(submit());
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    // Mientras se envía no se puede cambiar lo que ya salió.
    expect(title()).toHaveAttribute('readonly');
    release();
    await screen.findByText('Creaste «Comprar pan»');

    expect(keys).toHaveLength(1);
  });

  // En todos estos casos la tarea pudo quedar creada, por este envío o por uno anterior con la misma clave.
  test.each([
    ['a lost connection', lose],
    ['a failure of the server', () => problem(500, 'INTERNAL_ERROR')],
    ['a server that is not available', () => problem(503, 'SERVICE_UNAVAILABLE')],
    ['too many requests', () => problem(429, 'TOO_MANY_REQUESTS')],
  ])('after %s, retrying the same send repeats its key', async (_case, answer) => {
    const keys = answerCreations(answer, accept);
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan{Enter}');
    await waitFor(() => {
      expect(announced('alert')).not.toBe('');
    });

    await user.click(submit());
    await screen.findByText('Creaste «Comprar pan»');

    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });
});

describe('FR-05 sending another task', () => {
  serveTheDemoTask();

  test('another text is another task, with another key', async () => {
    const keys = answerCreations(lose, accept);
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan{Enter}');
    await waitFor(() => {
      expect(announced('alert')).not.toBe('');
    });

    await user.type(title(), ' dulce{Enter}');
    await screen.findByText('Creaste «Comprar pan»');

    expect(keys[1]).not.toBe(keys[0]);
  });

  test('the same text after it was created is another task', async () => {
    const keys = answerCreations(accept);
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan{Enter}');
    await screen.findByText('Creaste «Comprar pan»');

    await user.type(title(), 'Comprar pan{Enter}');
    await waitFor(() => {
      expect(keys).toHaveLength(2);
    });

    expect(keys[1]).not.toBe(keys[0]);
  });
});

describe('FR-05 a send that fails keeps what was written', () => {
  serveTheDemoTask();

  test.each([
    ['without connection', lose, 'No se creó la tarea. Revisa tu conexión y vuelve a enviarla.'],
    [
      'when the server fails',
      () => problem(500, 'INTERNAL_ERROR'),
      'No se creó la tarea. Revisa tu conexión y vuelve a enviarla. Código del error: 7F3A-91C2',
    ],
    [
      'after too many',
      () => problem(429, 'TOO_MANY_REQUESTS'),
      'Hiciste muchas solicitudes seguidas. Espera un momento y vuelve a intentarlo.',
    ],
    [
      'if it is not understood',
      () => problem(400, 'MALFORMED_REQUEST'),
      'Algo falló de nuestro lado. Vuelve a intentarlo en unos minutos. Código del error: 7F3A-91C2',
    ],
  ])('%s', async (_case, answer, text) => {
    answerCreations(answer);
    const { user } = await openBar();

    await user.type(title(), 'Comprar pan{Enter}');

    await waitFor(() => {
      expect(announced('alert')).toBe(text);
    });
    expect(title()).toHaveValue('Comprar pan');
    expect(title()).toHaveFocus();
  });
});

describe('FR-05 a send that the API rejects', () => {
  serveTheDemoTask();

  test('BR-04 a field that the API rejects is said on that field', async () => {
    const errors = [{ field: 'description', code: 'DESCRIPTION_TOO_LONG' }];
    answerCreations(() => problem(422, 'VALIDATION_FAILED', { errors }), accept);
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan{Enter}');

    await waitFor(() => {
      expect(announced('alert')).toBe('La descripción es muy larga. Usa 2000 caracteres o menos.');
    });
    expect(description()).toHaveFocus();
    expect(description()).toHaveAttribute('aria-invalid', 'true');
    expect(title()).toHaveAttribute('aria-invalid', 'false');
    await user.keyboard('Más corta');
    await user.click(submit());

    expect(await screen.findByText('Creaste «Comprar pan»')).toBeVisible();
  });

  test('a send rejected for its content does not use the same key again', async () => {
    const keys = answerCreations(() => problem(409, 'TASK_ALREADY_DELETED'), accept);
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan{Enter}');
    await waitFor(() => {
      expect(announced('alert')).toBe(
        'Esa tarea ya se había creado y después se eliminó. Envíala otra vez si la quieres de nuevo.',
      );
    });

    await user.click(submit());
    await screen.findByText('Creaste «Comprar pan»');

    expect(keys[1]).not.toBe(keys[0]);
  });
});

describe('FR-05 a send over the limit of tasks', () => {
  serveTheDemoTask();

  test('BR-10 with as many tasks as allowed it says what to do, and keeps the text', async () => {
    answerCreations(() => problem(409, 'TASK_LIMIT_REACHED'));
    const { user } = await openBar();

    await user.type(title(), 'Comprar pan{Enter}');

    await waitFor(() => {
      expect(announced('alert')).toBe('Llegaste al máximo de tareas. Elimina una para poder crear esta.');
    });
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(title()).toHaveValue('Comprar pan');
  });

  test('BR-10 after deleting another task, sending it again is enough', async () => {
    answerCreations(() => problem(409, 'TASK_LIMIT_REACHED'), accept);
    const { user } = await openBar();
    await user.type(title(), 'Comprar pan{Enter}');
    await waitFor(() => {
      expect(announced('alert')).toContain('Llegaste al máximo de tareas.');
    });

    await user.click(submit());

    expect(await screen.findByText('Creaste «Comprar pan»')).toBeVisible();
  });
});
