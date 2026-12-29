import { act, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../tests/announced.ts';
import { api, holdAnswer, marisol, sessionOf } from '../../tests/api.ts';
import { inProgressReport, latest, readyReport, REPORT_FILE, REPORTS, serveReports } from '../../tests/reports-api.ts';
import { serveTasks, storedTask } from '../../tests/tasks-api.ts';
import { openApp } from './support/render-app.tsx';

const MARKER = 'taskflow.session';
const RENEWAL = '/api/v1/sessions/current/tokens';
const OUTDATED = /^Cambiaste 1 tarea/;
const joaquin = { ...marisol, id: '019a5b1e-0000-7e8f-9a0b-1c2d3e4f5a6b', name: 'Joaquín Ríos' };

const title = (name: string) => screen.findByRole('heading', { level: 2, name });
const section = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Secciones' })).getByRole('link', { name });

beforeEach(() => {
  serveTasks([storedTask(1, 'in_progress')]);
  localStorage.setItem(MARKER, marisol.id);
  api.use(http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))));
});

test('the report is a section of its own', async () => {
  serveReports();
  const { user, address } = openApp('/tasks');
  await title('Tarea 1');

  await user.click(section('Reporte'));

  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: 'Reporte' })).toHaveFocus();
  });
  expect(address()).toBe('/report');
  expect(section('Reporte')).toHaveAttribute('aria-current', 'page');
  expect(section('Tareas')).not.toHaveAttribute('aria-current');
});

describe('FR-13 from the tasks', () => {
  test('a report is requested and followed on its page', async () => {
    const { timeZones } = serveReports();
    const { user, address } = openApp('/tasks');

    await user.click(await screen.findByRole('link', { name: 'Generar reporte' }));

    expect(await title('Cómo va')).toBeVisible();
    expect(address()).toBe('/report');
    expect(timeZones).toHaveLength(1);
  });

  test('the report before it is not seen in the meantime', async () => {
    serveReports(readyReport());
    const { untilReleased, release } = holdAnswer();
    const read = vi.fn(() => latest(readyReport()));
    api.use(
      http.get(REPORTS, () => read()),
      http.post(REPORTS, async () => {
        await untilReleased;
        return HttpResponse.json(inProgressReport(2), { status: 202 });
      }),
    );
    const { user } = openApp('/tasks');
    await user.click(await screen.findByRole('link', { name: 'Generar reporte' }));
    await waitFor(() => {
      expect(read).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(announced('status')).toBe('Cargando tu reporte');
    });
    expect(screen.queryByRole('region', { name: 'Avance' })).not.toBeInTheDocument();
    release();

    expect(await title('Cómo va')).toBeVisible();
  });
});

describe('FR-13 from the tasks, without a new report', () => {
  test('if it could not be requested, its page says so', async () => {
    serveReports();
    api.use(http.post(REPORTS, () => HttpResponse.error()));
    const { user } = openApp('/tasks');

    await user.click(await screen.findByRole('link', { name: 'Generar reporte' }));

    expect(await screen.findByText('No se pudo pedir el reporte.')).toBeVisible();
    expect(await title('Todavía no tienes un reporte')).toBeVisible();
  });

  test('opening its page in another tab does not ask for one here', async () => {
    const { timeZones } = serveReports();
    openApp('/tasks');
    const link = await screen.findByRole('link', { name: 'Generar reporte' });

    // Es lo que hace el navegador con Ctrl. En jsdom no hay otra pestaña que abrir.
    const click = createEvent.click(link, { ctrlKey: true });
    fireEvent(link, click);
    await act(async () => Promise.resolve());

    expect(click.defaultPrevented).toBe(false);
    expect(timeZones).toEqual([]);
  });
});

test('FR-17 a download that failed is not remembered with the next report', async () => {
  serveReports(readyReport());
  api.use(http.get(REPORT_FILE, () => HttpResponse.error()));
  const { user } = openApp('/report');
  await user.click(await screen.findByRole('button', { name: 'Descargar CSV' }));
  await screen.findByText('No se pudo descargar el reporte.');

  await user.click(section('Tareas'));
  await user.click(await screen.findByRole('link', { name: 'Generar reporte' }));

  expect(await title('Cómo va')).toBeVisible();
  expect(screen.queryByText('No se pudo descargar el reporte.')).not.toBeInTheDocument();
});

describe('FR-16 the report is asked for again', () => {
  async function leaveTheReport() {
    serveReports(readyReport());
    const app = openApp('/report');
    await title('Cómo se generó');
    await app.user.click(section('Tareas'));
    await screen.findByRole('button', { name: 'Completar tarea' });
    const read = vi.fn(() => latest(readyReport(1, { changedTasks: 1 })));
    api.use(http.get(REPORTS, () => read()));
    return { ...app, read };
  }

  test('BR-06 after creating a task', async () => {
    const { user, read } = await leaveTheReport();

    await user.type(screen.getByRole('textbox', { name: 'Nueva tarea' }), 'Comprar pan{Enter}');

    await waitFor(() => {
      expect(read).toHaveBeenCalled();
    });
  });

  test('after a change whose answer was lost, because the change could be done', async () => {
    const { user, read } = await leaveTheReport();
    api.use(http.put('/api/v1/tasks/:id/status', () => HttpResponse.error()));

    await user.click(screen.getByRole('button', { name: 'Completar tarea' }));

    await waitFor(() => {
      expect(read).toHaveBeenCalled();
    });
  });
});

test('FR-16 after changing a task, the report already says that it is out of date', async () => {
  const { show } = serveReports(readyReport());
  const { user } = openApp('/report');
  await title('Cómo se generó');
  await user.click(section('Tareas'));
  const read = vi.fn(() => latest(readyReport(1, { changedTasks: 1 })));
  show(readyReport(1, { changedTasks: 1 }));
  api.use(http.get(REPORTS, () => read()));

  await user.click(await screen.findByRole('button', { name: 'Completar tarea' }));
  // Se pidió sin esperar a que se abra la página.
  await waitFor(() => {
    expect(read).toHaveBeenCalledTimes(1);
  });
  api.use(http.get(REPORTS, () => new Promise<never>(() => undefined)));
  await user.click(section('Reporte'));

  expect(await screen.findByText(OUTDATED)).toBeVisible();
});

test('FR-04 the report of a person is not shown to the next one', async () => {
  serveReports(readyReport());
  openApp('/report');
  await title('Cómo se generó');
  serveTasks([storedTask(2, 'pending')]);
  serveReports();

  api.use(http.post(RENEWAL, () => HttpResponse.json(sessionOf(joaquin))));
  localStorage.setItem(MARKER, joaquin.id);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: MARKER }));
  });

  expect(await title('Todavía no tienes un reporte')).toBeVisible();
  expect(screen.queryByText('Cómo se generó')).not.toBeInTheDocument();
});

test('FR-04 a link to the report asks for the account first', async () => {
  localStorage.clear();

  const { address } = openApp('/report');

  await screen.findByRole('heading', { level: 1, name: 'Ingresa a tu cuenta' });
  expect(address()).toBe('/sign-in?returnTo=%2Freport');
});
