import { act, screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { showOnDesktop, showOnPhone } from '../../../tests/browser.ts';
import { serveTasks, storedTask, TASK } from '../../../tests/tasks-api.ts';
import { findDetail, listedTitles, openTasks } from './support/open-tasks.tsx';

const bread = storedTask(1, 'pending', { title: 'Comprar pan', description: 'Dos integrales', version: 4 });
const demo = storedTask(2, 'pending', { title: 'Preparar la demo' });

const title = () => screen.getByRole('textbox', { name: 'Título' });
const description = () => screen.getByRole('textbox', { name: /^Descripción/ });
const save = () => screen.getByRole('button', { name: 'Guardar cambios' });
const conflict = /^Esta tarea cambió en otro lugar mientras la editabas\. Lo que escribiste sigue aquí/;

async function openEditor() {
  const opened = openTasks();
  await opened.user.click(await screen.findByRole('button', { name: 'Editar' }));
  return opened;
}

async function rewrite(user: UserEvent, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

describe('FR-09 editing', () => {
  test('starts on the title, with what the task has', async () => {
    serveTasks([bread]);
    await openEditor();

    expect(screen.getByRole('heading', { level: 2, name: 'Editar tarea' })).toBeVisible();
    expect(title()).toHaveValue('Comprar pan');
    expect(title()).toHaveFocus();
    expect(description()).toHaveValue('Dos integrales');
  });

  test('saves the text with the version that was open, and goes back to the button', async () => {
    const { received } = serveTasks([bread]);
    const { user } = await openEditor();

    await rewrite(user, title(), 'Comprar pan dulce');
    await user.click(save());

    const detail = await findDetail('Comprar pan dulce');
    expect(received).toMatchObject([
      { method: 'PATCH', body: { version: 4, title: 'Comprar pan dulce', description: 'Dos integrales' } },
    ]);
    expect(listedTitles()).toEqual(['Comprar pan dulce']);
    expect(announced('status')).toBe('Cambios guardados');
    expect(detail.getByRole('button', { name: 'Editar' })).toHaveFocus();
  });

  test('Enter in the title saves, and in the description writes another line', async () => {
    const { received } = serveTasks([bread]);
    const { user } = await openEditor();

    await user.type(description(), '{Enter}Uno francés');
    expect(received).toEqual([]);
    await user.type(title(), '{Enter}');

    await findDetail('Comprar pan');
    expect(received).toMatchObject([{ body: { description: 'Dos integrales\nUno francés' } }]);
  });
});

describe('FR-09 leaving the editor, and while it saves', () => {
  test('cancelling changes nothing and goes back to the button', async () => {
    const { received } = serveTasks([bread]);
    const { user } = await openEditor();
    await rewrite(user, title(), 'Otra cosa');

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    const detail = await findDetail('Comprar pan');
    expect(detail.getByRole('button', { name: 'Editar' })).toHaveFocus();
    expect(received).toEqual([]);
  });

  test('seeing another task leaves the editor', async () => {
    serveTasks([bread, demo]);
    const { user } = await openEditor();

    await user.click(screen.getByRole('link', { name: 'Preparar la demo' }));

    await findDetail('Preparar la demo');
    expect(screen.queryByRole('textbox', { name: 'Título' })).not.toBeInTheDocument();
  });

  test('while it saves nothing can be changed nor sent again', async () => {
    serveTasks([bread]);
    const { untilReleased, release } = holdAnswer();
    let sent = 0;
    api.use(
      http.patch(TASK, async () => {
        sent += 1;
        await untilReleased;
        return HttpResponse.json({ ...bread, version: 5 });
      }),
    );
    const { user } = await openEditor();

    await user.type(title(), '{Enter}');
    await screen.findByRole('button', { name: 'Guardando' });
    await user.type(title(), ' dulce{Enter}');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(title()).toHaveValue('Comprar pan');
    release();
    await findDetail('Comprar pan');
    expect(sent).toBe(1);
  });
});

describe('BR-04 what cannot be saved is said on its field', () => {
  test('before asking the API', async () => {
    const { received } = serveTasks([bread]);
    const { user } = await openEditor();
    await user.clear(title());

    await user.click(save());

    await waitFor(() => {
      expect(title()).toHaveAccessibleDescription('Escribe un título.');
    });
    expect(title()).toHaveFocus();
    expect(received).toEqual([]);
  });

  test('NFR-06 and announced even if the focus was already on that field', async () => {
    serveTasks([bread]);
    const { user } = await openEditor();
    await user.clear(title());
    const onFocus = vi.fn();
    title().addEventListener('focus', onFocus);

    await user.keyboard('{Enter}');

    expect(title()).toHaveAccessibleDescription('Escribe un título.');
    expect(onFocus).toHaveBeenCalledOnce();
    expect(title()).toHaveFocus();
  });

  test('and also when it is the API that finds it, starting by the first field', async () => {
    serveTasks([bread]);
    const errors = [
      { field: 'description', code: 'DESCRIPTION_TOO_LONG' },
      { field: 'title', code: 'TITLE_TOO_LONG' },
    ];
    api.use(http.patch(TASK, () => problem(422, 'VALIDATION_FAILED', { errors })));
    const { user } = await openEditor();

    await user.click(save());

    await waitFor(() => {
      expect(title()).toHaveAccessibleDescription('El título es muy largo. Usa 120 caracteres o menos.');
    });
    expect(description()).toHaveAccessibleDescription('La descripción es muy larga. Usa 2000 caracteres o menos.');
    expect(title()).toHaveFocus();
    expect(announced('alert')).toBe('');
  });
});

describe('FR-09 if the task changed in another place', () => {
  test('it warns, what was written stays, and saving again replaces it on purpose', async () => {
    const { shelf, received } = serveTasks([bread]);
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce');
    shelf.change(bread.id, { title: 'Comprar galletas' });

    await user.click(save());

    await waitFor(() => {
      expect(announced('alert')).toMatch(conflict);
    });
    expect(announced('alert')).toContain('Ahora se llama «Comprar galletas».');
    expect(title()).toHaveValue('Comprar pan dulce');
    expect(listedTitles()).toEqual(['Comprar galletas']);

    await user.click(save());

    await findDetail('Comprar pan dulce');
    expect(received.map(({ body }) => body)).toMatchObject([{ version: 4 }, { version: 5 }]);
  });

  test('a new status alone does not interrupt: nobody loses a text', async () => {
    const { shelf, received } = serveTasks([bread, demo]);
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce');
    shelf.change(bread.id, { status: 'in_progress', startedAt: bread.createdAt });

    await user.click(save());

    const detail = await findDetail('Comprar pan dulce');
    expect(detail.getByRole('button', { name: 'Completar tarea' })).toBeVisible();
    expect(received).toHaveLength(2);
    // Está solo en su grupo nuevo, y no también en el que dejó.
    expect(listedTitles()).toEqual(['Comprar pan dulce', 'Preparar la demo']);
  });
});

describe('FR-09 how a change in another place is said', () => {
  test('it does not name the title if what changed is the description', async () => {
    const { shelf } = serveTasks([bread]);
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce');
    shelf.change(bread.id, { description: 'Tres integrales' });

    await user.click(save());

    await waitFor(() => {
      expect(announced('alert')).toMatch(conflict);
    });
    expect(announced('alert')).not.toContain('Ahora se llama');
  });

  test('it warns too if the page already knew: the version sent is the one that was open', async () => {
    const { shelf, received } = serveTasks([bread]);
    const { user, queryClient } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce');
    shelf.change(bread.id, { title: 'Comprar galletas' });
    await act(async () => queryClient.invalidateQueries({ queryKey: ['tasks'] }));
    await waitFor(() => {
      expect(listedTitles()).toEqual(['Comprar galletas']);
    });

    await user.click(save());

    await waitFor(() => {
      expect(announced('alert')).toContain('Ahora se llama «Comprar galletas».');
    });
    expect(received).toMatchObject([{ body: { version: 4 } }]);
    expect(title()).toHaveValue('Comprar pan dulce');
  });
});

describe('FR-09 if the answer was lost or the task was deleted', () => {
  test('if the answer was lost, sending the same again ends well', async () => {
    const { shelf } = serveTasks([bread]);
    api.use(
      http.patch(
        TASK,
        () => {
          shelf.change(bread.id, { title: 'Comprar pan dulce' });
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce');
    await user.click(save());
    await waitFor(() => {
      expect(announced('alert')).toBe('No hay conexión con TaskFlow. Revisa tu internet y vuelve a intentarlo.');
    });

    await user.click(save());

    await findDetail('Comprar pan dulce');
  });

  test('if it was deleted, it is said and the next one is shown', async () => {
    const { shelf } = serveTasks([bread, demo]);
    const { user } = await openEditor();
    shelf.remove(bread.id);

    await user.click(save());

    await waitFor(() => {
      expect(announced('alert')).toBe('«Comprar pan» ya no existe');
    });
    await findDetail('Preparar la demo');
    expect(listedTitles()).toEqual(['Preparar la demo']);
  });
});

describe('FR-09 the window becomes narrow or wide while editing, as when a tablet is turned', () => {
  test.each([
    ['narrow', showOnDesktop, showOnPhone, '/tasks'],
    ['wide', showOnPhone, showOnDesktop, `/tasks/${bread.id}`],
  ])('%s: the person goes on writing where they were', async (_case, showBefore, showAfter, path) => {
    showBefore();
    const { received } = serveTasks([bread, demo]);
    const { user } = openTasks(path);
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    await user.type(description(), ' y uno francés');

    act(showAfter);

    expect(description()).toHaveValue('Dos integrales y uno francés');
    expect(description()).toHaveFocus();
    await user.click(save());
    await waitFor(() => {
      expect(announced('status')).toBe('Cambios guardados');
    });
    expect(received).toMatchObject([{ body: { version: 4, description: 'Dos integrales y uno francés' } }]);
  });

  test('a save on its way is still said, and so is its failure', async () => {
    serveTasks([bread]);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.patch(TASK, async () => {
        await untilReleased;
        return problem(500, 'INTERNAL_ERROR');
      }),
    );
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce{Enter}');

    act(showOnPhone);
    expect(screen.getByRole('button', { name: 'Guardando' })).toHaveAttribute('aria-disabled', 'true');
    release();

    await waitFor(() => {
      expect(announced('alert')).toContain('Algo falló de nuestro lado.');
    });
    expect(title()).toHaveValue('Comprar pan dulce');
  });
});

describe('FR-09 a save that fails when another task is already seen', () => {
  test.each([
    ['the server fails', () => problem(500, 'INTERNAL_ERROR')],
    ['it changed in another place', () => undefined],
  ])('if %s, the page says that it was not saved', async (_case, answer) => {
    const { shelf } = serveTasks([bread, demo]);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.patch(TASK, async () => {
        await untilReleased;
        return answer();
      }),
    );
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce{Enter}');
    shelf.change(bread.id, { title: 'Comprar galletas' });

    await user.click(screen.getByRole('link', { name: 'Preparar la demo' }));
    release();

    expect(await screen.findByText('No se guardaron los cambios de «Comprar pan».')).toBeVisible();
  });
});

describe('FR-09 a save that fails', () => {
  test('does not say again that the one before was saved', async () => {
    serveTasks([bread]);
    const { user } = await openEditor();
    await user.type(title(), '{Enter}');
    await waitFor(() => {
      expect(announced('status')).toBe('Cambios guardados');
    });
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.patch(TASK, async () => {
        await untilReleased;
        return problem(500, 'INTERNAL_ERROR');
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await user.type(title(), '{Enter}');
    await waitFor(() => {
      expect(announced('status')).toBe('Guardando el cambio');
    });
    release();
    await waitFor(() => {
      expect(announced('alert')).not.toBe('');
    });

    expect(announced('status')).toBe('');
  });

  test('keeps what was written, with the code of the server', async () => {
    serveTasks([bread]);
    api.use(http.patch(TASK, () => problem(500, 'INTERNAL_ERROR'), { once: true }));
    const { user } = await openEditor();
    await rewrite(user, title(), 'Comprar pan dulce');

    await user.click(save());

    await waitFor(() => {
      expect(announced('alert')).toBe(
        'Algo falló de nuestro lado. Vuelve a intentarlo en unos minutos.Código del error: 7F3A-91C2',
      );
    });
    expect(title()).toHaveValue('Comprar pan dulce');
    await user.click(save());
    await findDetail('Comprar pan dulce');
  });
});
