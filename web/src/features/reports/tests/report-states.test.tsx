import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import {
  failedReport,
  inProgressReport,
  latest,
  noneCompleted,
  noTasks,
  readyReport,
  REPORTS,
  serveReports,
} from '../../../tests/reports-api.ts';
import { taskId } from '../../../tests/tasks-api.ts';
import { button, findButton, findTitle, openReport, steps } from './support/open-report.tsx';

const buttonTexts = () => screen.getAllByRole('button').map(({ textContent }) => textContent);
const textsOf = (elements: readonly HTMLElement[]) => elements.map(({ textContent }) => textContent);

afterEach(() => {
  vi.useRealTimers();
});

describe('FR-14 a ready report', () => {
  test('tells the progress in words, besides drawing it', async () => {
    serveReports(readyReport());
    openReport();

    const progress = within(await screen.findByRole('region', { name: 'Avance' }));

    expect(progress.getByText('de 4').textContent).toBe('2 de 4 completadas');
    expect(textsOf(progress.getAllByRole('term'))).toEqual(['Completadas', 'En curso', 'Pendientes']);
    expect(textsOf(progress.getAllByRole('definition'))).toEqual(['2', '1', '1']);
    expect(progress.getByText(/^6\sh$/)).toBeVisible();
  });

  test('says when it was requested', async () => {
    serveReports(readyReport());
    openReport();

    expect(await screen.findByText('hoy, 09:20')).toBeVisible();
  });

  test('with every task completed draws the ring in one piece', async () => {
    serveReports(readyReport(1, { changes: { completed: 4, inProgress: 0, pending: 0 } }));
    openReport();
    const progress = await screen.findByRole('region', { name: 'Avance' });

    expect(progress.querySelectorAll('.ring__arc')).toHaveLength(1);
  });

  test('BR-03 compares what each task took with the slowest one and with the average', async () => {
    serveReports(readyReport());
    openReport();
    const section = (await findTitle('Cuánto tardó cada una')).closest('section');

    const tasks = Array.from(section?.querySelectorAll('li') ?? []);
    const widths = tasks.map((task) => task.querySelector<HTMLElement>('.slowest-tasks__bar')?.style.width);
    const average = section?.querySelector<HTMLElement>('.slowest-tasks__average')?.style.left;

    expect(tasks.map(({ textContent }) => textContent)).toEqual([
      expect.stringMatching(/^Cerrar el mes8\sh$/),
      expect.stringMatching(/^Comprar pan4\sh$/),
    ]);
    expect(widths).toEqual(['100%', '50%']);
    expect(average).toBe('75%');
  });
});

describe('FR-14 the details of a ready report', () => {
  test('BR-05 with more completed tasks than the ones listed, the title says it', async () => {
    const slowest = Array.from({ length: 20 }, (_, index) => ({
      taskId: taskId(index),
      title: `Tarea ${index}`,
      resolutionSeconds: 9000 - index,
    }));
    serveReports(readyReport(1, { changes: { completed: 21, total: 23, slowest } }));
    openReport();

    expect(await findTitle('Las 20 que más tardaron')).toBeVisible();
  });

  test('BR-08 without completed tasks says in words that there is no average, and draws no bars', async () => {
    serveReports(readyReport(1, { changes: noneCompleted }));
    openReport();

    expect(await screen.findByText(/^Todavía no tienes un promedio/)).toBeVisible();
    expect(screen.queryByText('Línea: tu promedio')).not.toBeInTheDocument();
  });

  test('FR-13 shows how it was generated, step by step', async () => {
    serveReports(readyReport());
    openReport();
    await findTitle('Cómo se generó');

    expect(steps()).toEqual([
      'Hecho: Pedido recibido09:20:00',
      'Hecho: Métricas calculadas4 tareas revisadas09:20:02',
      'Hecho: Reporte listo09:20:03',
    ]);
  });

  test('FR-13 with a single task says so', async () => {
    serveReports(readyReport(1, { changes: { ...noneCompleted, total: 1, pending: 0 } }));
    openReport();

    expect(await screen.findByText('1 tarea revisada')).toBeVisible();
  });

  test('FR-17 up to date, the main thing to do is downloading it', async () => {
    serveReports(readyReport());
    openReport();

    expect(await findButton('Descargar CSV')).toHaveClass('button--primary');
    expect(buttonTexts()).toEqual(['Descargar CSV', 'Generar otro']);
  });
});

describe('FR-16 a report that is out of date', () => {
  test.each([
    [1, 'Cambiaste 1 tarea después de este reporte. Genera otro para incluirla.'],
    [2, 'Cambiaste 2 tareas después de este reporte. Genera otro para incluirlas.'],
  ])('says that %i changed', async (changedTasks, text) => {
    serveReports(readyReport(1, { changedTasks }));
    openReport();

    expect(await screen.findByText(text)).toBeVisible();
  });

  test('stays on the screen, and the main thing to do is generating another one', async () => {
    serveReports(readyReport(1, { changedTasks: 2 }));
    openReport();

    expect(await findButton('Generar otro')).toHaveClass('button--primary');
    expect(screen.getByRole('region', { name: 'Avance' })).toBeVisible();
    expect(buttonTexts()).toEqual(['Generar otro', 'Descargar CSV']);
  });
});

describe('FR-15 a report that failed', () => {
  test('because of the time says how long it was waited, with the code of the report', async () => {
    serveReports(failedReport());
    openReport();

    expect(await findTitle('No se pudo generar el reporte')).toBeVisible();
    expect(screen.getByText(/no respondió a tiempo/)).toBeVisible();
    expect(screen.getByText('Código del error: 2B8E-40D7')).toBeVisible();
    expect(steps()).toEqual([
      'Hecho: Pedido recibido09:20:00',
      'Falló: No se calcularon las métricasSin respuesta en 30 segundos09:20:30',
      'Falta: Reporte listo',
    ]);
    expect(button('Generar otra vez')).toBeVisible();
  });

  test.each([
    ['GENERATION_FAILED', /no pudo calcularlo/],
    ['COPY_INCOMPLETE', /no recibió todas tus tareas/],
  ])('%s has its own explanation, and does not blame the time', async (failureCode, text) => {
    serveReports(failedReport(failureCode));
    openReport();

    expect(await screen.findByText(text)).toBeVisible();
    expect(steps()[1]).toBe('Falló: No se calcularon las métricas09:20:30');
  });
});

describe('FR-18 without a report to show', () => {
  test('the first time it explains what it is for', async () => {
    serveReports();
    openReport();

    expect(await findTitle('Todavía no tienes un reporte')).toBeVisible();
    expect(button('Generar reporte')).toBeVisible();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  test('without tasks it says to create one first, and takes there', async () => {
    serveReports(readyReport(1, { changes: noTasks }));
    const { user } = openReport();
    expect(await findTitle('Crea una tarea primero')).toBeVisible();

    await user.click(screen.getByRole('link', { name: 'Ir a mis tareas' }));

    expect(await screen.findByText('Otra página')).toBeVisible();
  });

  test('FR-16 if the first task was created since then, a report can be generated', async () => {
    serveReports(readyReport(1, { changes: noTasks, changedTasks: 1 }));
    openReport();

    expect(await findButton('Generar reporte')).toBeVisible();
  });
});

describe('FR-18 while there is no report to show yet', () => {
  test('while it loads it says so', async () => {
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(REPORTS, async () => {
        await untilReleased;
        return latest(readyReport());
      }),
    );
    openReport();

    await waitFor(() => {
      expect(announced('status')).toBe('Cargando tu reporte');
    });
    release();
    await findTitle('Cómo se generó');
    // Lo que ya estaba listo se lee, no se anuncia.
    expect(announced('status')).toBe('');
  });

  test('in progress it shows the silhouette and what is being done', async () => {
    serveReports(inProgressReport());
    openReport();

    expect(await screen.findByText(/^Estamos preparando tu reporte/)).toBeVisible();
    expect(await findTitle('Cómo va')).toBeVisible();
    expect(steps()).toEqual([
      'Hecho: Pedido recibido09:20:00',
      'En curso: Calculando métricas',
      'Falta: Reporte listo',
    ]);
    expect(button('Generando')).toHaveAttribute('aria-disabled', 'true');
  });
});

const unavailable = () => problem(503, 'SERVICE_UNAVAILABLE');

describe('FR-18 if it could not be opened', () => {
  test('it says so, with a code', async () => {
    api.use(http.get(REPORTS, unavailable));
    openReport();

    expect(await findTitle('No se pudo abrir tu reporte')).toBeVisible();
    expect(announced('status')).toBe('No se pudo abrir tu reporte');
    expect(screen.getByText('Código del error: 7F3A-91C2')).toBeVisible();
  });

  test('it can be tried again, and the focus is not lost when its button leaves', async () => {
    api.use(http.get(REPORTS, unavailable));
    const { user } = openReport();
    const reload = await findButton('Volver a cargar');
    serveReports(readyReport());

    await user.click(reload);

    expect(await findTitle('Cómo se generó')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  test('while it is tried again nothing moves, and failing again is said again', async () => {
    api.use(http.get(REPORTS, unavailable));
    const { user } = openReport();
    const reload = await findButton('Volver a cargar');
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(REPORTS, async () => {
        await untilReleased;
        return unavailable();
      }),
    );

    await user.click(reload);

    await waitFor(() => {
      expect(announced('status')).toBe('Cargando tu reporte');
    });
    expect(reload).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Código del error: 7F3A-91C2')).toBeVisible();
    release();
    await waitFor(() => {
      expect(announced('status')).toBe('No se pudo abrir tu reporte');
    });
    expect(reload).toHaveFocus();
  });
});

describe('FR-18 if it could not be opened, without connection or once it was seen', () => {
  test('without connection there is no code to report', async () => {
    api.use(http.get(REPORTS, () => HttpResponse.error()));
    openReport();

    await findTitle('No se pudo abrir tu reporte');
    expect(screen.queryByText(/Código del error/)).not.toBeInTheDocument();
  });

  test('again, the one that was already seen stays, and that is said', async () => {
    serveReports(readyReport());
    const { user, goTo } = openReport();
    await findTitle('Cómo se generó');
    api.use(http.get(REPORTS, () => HttpResponse.error()));
    await goTo('/');
    await goTo('/report');

    expect(await screen.findByText('No se pudo poner al día tu reporte.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Avance' })).toBeVisible();
    serveReports(readyReport(1, { changedTasks: 1 }));
    await user.click(button('Reintentar'));

    expect(await screen.findByText(/^Cambiaste 1 tarea/)).toBeVisible();
    expect(announced('alert')).toBe('');
  });
});
