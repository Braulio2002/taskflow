import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, marisol, problem, sessionOf } from '../../../tests/api.ts';
import {
  failedReport,
  inProgressReport,
  latest,
  noTasks,
  readyReport,
  REPORTS,
  serveReports,
  type StoredReport,
} from '../../../tests/reports-api.ts';
import { button, findButton, findTitle, letPass, openReport } from './support/open-report.tsx';

const RENEWAL = '/api/v1/sessions/current/tokens';

afterEach(() => {
  vi.useRealTimers();
});

/** Este es el último reporte. Cuenta cuántas veces se pregunta por él, y cada vez puede responder otra cosa. */
function watchReads(report: StoredReport) {
  serveReports(report);
  const asked = vi.fn(() => latest(report));
  api.use(http.get(REPORTS, () => asked()));
  return asked;
}

const noConnection = () => HttpResponse.error();
const shownTitle = () => screen.getByRole('heading', { level: 2 });

describe('FR-13 generating a report', () => {
  test('is asked for with the time zone of the person', async () => {
    const { timeZones } = serveReports();
    const { user } = openReport();

    await user.click(await findButton('Generar reporte'));

    expect(await findTitle('Cómo va')).toBeVisible();
    expect(timeZones).toEqual([Intl.DateTimeFormat().resolvedOptions().timeZone]);
  });

  test('BR-07 two clicks in a row ask for it only once', async () => {
    const { timeZones } = serveReports(readyReport());
    const { user } = openReport();

    await user.dblClick(await findButton('Generar otro'));

    await findTitle('Cómo va');
    expect(timeZones).toHaveLength(1);
  });

  test('NFR-06 the button that was used keeps the focus from the beginning to the end', async () => {
    const { show } = serveReports(readyReport());
    const { user } = openReport();
    const generate = await findButton('Generar otro');

    await user.click(generate);
    await findTitle('Cómo va');
    expect(generate).toHaveFocus();
    show(readyReport(9));
    await letPass(1000);
    await findTitle('Cómo se generó');

    expect(generate).toHaveFocus();
    expect(generate).toHaveTextContent('Generar otro');
  });

  test('NFR-06 if it was the first one, that button goes away and the focus moves to the title', async () => {
    serveReports();
    const { user } = openReport();

    await user.click(await findButton('Generar reporte'));
    await findTitle('Cómo va');

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });
});

describe('FR-13 while it is requested', () => {
  test.each([
    ['another one', readyReport(), 'Generar otro'],
    ['the first one', undefined, 'Generar reporte'],
  ])('its button says that it is working: %s', async (_case, report, name) => {
    serveReports(report);
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.post(REPORTS, async () => {
        await untilReleased;
        return HttpResponse.json(inProgressReport(9), { status: 202 });
      }),
    );
    const { user } = openReport();
    const generate = await findButton(name);

    await user.click(generate);

    await waitFor(() => {
      expect(generate).toHaveTextContent('Generando');
    });
    expect(generate).toHaveAttribute('aria-disabled', 'true');
    release();
    await findTitle('Cómo va');
  });
});

describe('FR-13 the report before it', () => {
  test('a read that was on its way does not bring back the one before', async () => {
    serveReports(readyReport());
    const { user, goTo } = openReport();
    await findTitle('Cómo se generó');
    const { untilReleased, release } = holdAnswer();
    const { untilReleased: untilAsked, release: tellAsked } = holdAnswer();
    const read = vi.fn(async () => Promise.resolve(latest(readyReport(9, { changes: { total: 5 } }))));
    read.mockImplementationOnce(async () => {
      tellAsked();
      await untilReleased;
      return latest(readyReport());
    });
    api.use(http.get(REPORTS, () => read()));
    await goTo('/');
    await goTo('/report');
    await untilAsked;

    await user.click(button('Generar otro'));
    await findTitle('Cómo va');
    release();
    await letPass(1000);

    expect(await screen.findByText('5 tareas revisadas')).toBeVisible();
  });
});

describe('FR-13 while it is in progress', () => {
  test('it is asked for every second, until it is ready', async () => {
    const asked = watchReads(inProgressReport());
    const { untilAnswered } = openReport();
    await findTitle('Cómo va');
    expect(asked).toHaveBeenCalledTimes(1);

    await letPass(1000);
    await untilAnswered();
    expect(asked).toHaveBeenCalledTimes(2);
    asked.mockImplementation(() => latest(readyReport()));
    await letPass(1000);
    await findTitle('Cómo se generó');
    await letPass(60_000);

    expect(asked).toHaveBeenCalledTimes(3);
  });

  test.each([
    ['is ready', readyReport(), 'Tu reporte está listo'],
    ['failed', failedReport(), 'No se pudo generar el reporte'],
    ['has nothing to show', readyReport(1, { changes: noTasks }), 'Crea una tarea primero'],
    [
      'is ready, but some task changed',
      readyReport(1, { changedTasks: 1 }),
      'Tu reporte está listoCambiaste 1 tarea después de este reporte. Genera otro para incluirla.',
    ],
  ])('NFR-06 that it %s is said to who is waiting', async (_case, report, text) => {
    const { show } = serveReports(inProgressReport());
    openReport();
    await findTitle('Cómo va');

    show(report);
    await letPass(1000);

    await waitFor(() => {
      expect(announced('status')).toBe(text);
    });
  });
});

describe('FR-13 a second report is announced too', () => {
  test.each([
    {
      what: 'is ready',
      before: readyReport(),
      generate: 'Generar otro',
      next: readyReport(9),
      text: 'Tu reporte está listo',
    },
    {
      what: 'failed',
      before: failedReport(),
      generate: 'Generar otra vez',
      next: failedReport('REPORT_TIMED_OUT', 9),
      text: 'No se pudo generar el reporte',
    },
  ])('NFR-06 that it $what is said even if the one before ended the same', async ({ before, generate, next, text }) => {
    const { show } = serveReports(before);
    const { user } = openReport();
    await user.click(await findButton(generate));
    await findTitle('Cómo va');

    show(next);
    await letPass(1000);

    await waitFor(() => {
      expect(announced('status')).toBe(text);
    });
  });
});

describe('FR-13 it goes on without the person noticing', () => {
  test('it goes on after visiting another page and coming back', async () => {
    const asked = watchReads(inProgressReport());
    const { goTo } = openReport();
    await findTitle('Cómo va');

    await goTo('/');
    await letPass(5000);
    expect(asked).toHaveBeenCalledTimes(1);
    asked.mockImplementation(() => latest(readyReport()));
    await goTo('/report');

    expect(await findTitle('Cómo se generó')).toBeVisible();
  });

  test('FR-04 a permission that expired is renewed, and nobody notices', async () => {
    const asked = watchReads(inProgressReport());
    openReport();
    await findTitle('Cómo va');
    api.use(http.post(RENEWAL, () => HttpResponse.json(sessionOf(marisol))));
    asked.mockImplementation(() => latest(readyReport()));
    asked.mockImplementationOnce(() => problem(401, 'UNAUTHENTICATED'));

    await letPass(1000);

    expect(await findTitle('Cómo se generó')).toBeVisible();
    expect(announced('alert')).toBe('');
  });
});

describe('FR-13 it goes on when something is wrong', () => {
  test('FR-13 a request that fails changes nothing, and it goes on asking', async () => {
    const asked = watchReads(inProgressReport());
    openReport();
    await findTitle('Cómo va');

    asked.mockImplementation(noConnection);
    await letPass(3000);
    expect(shownTitle()).toHaveTextContent('Cómo va');
    expect(announced('alert')).toBe('');
    asked.mockImplementation(() => latest(readyReport()));
    await letPass(1000);

    expect(await findTitle('Cómo se generó')).toBeVisible();
  });

  test('it goes on although the clock of the device is ahead', async () => {
    const past = (seconds: number) => new Date(Date.parse('2026-12-28T13:00:00.000Z') + seconds * 1000).toISOString();
    const asked = watchReads({ ...inProgressReport(), requestedAt: past(0), expiresAt: past(30) });
    openReport();
    await findTitle('Cómo va');

    asked.mockImplementation(noConnection);
    await letPass(3000);

    expect(shownTitle()).toHaveTextContent('Cómo va');
  });
});

describe('FR-15 if nobody answers until its time is over', () => {
  async function loseTheConnection() {
    const asked = watchReads(inProgressReport());
    const { user } = openReport();
    await findTitle('Cómo va');
    asked.mockImplementation(noConnection);
    await letPass(29_000);
    return { asked, user };
  }

  test('it says that it could not be opened, and not before', async () => {
    await loseTheConnection();
    expect(shownTitle()).toHaveTextContent('Cómo va');

    await letPass(1000);

    expect(await findTitle('No se pudo abrir tu reporte')).toBeVisible();
  });

  test('it stops asking', async () => {
    const { asked } = await loseTheConnection();
    await letPass(1000);
    await findTitle('No se pudo abrir tu reporte');
    asked.mockClear();

    await letPass(10_000);

    expect(asked).not.toHaveBeenCalled();
  });

  test('it can be opened again', async () => {
    const { asked, user } = await loseTheConnection();
    await letPass(1000);
    const reload = await findButton('Volver a cargar');
    asked.mockImplementation(() => latest(readyReport()));

    await user.click(reload);

    expect(await findTitle('Cómo se generó')).toBeVisible();
  });
});

describe('FR-15 coming back to the window', () => {
  const comeBack = () => {
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
  };

  test('looks again at a report that ran out of time, because it could be ready late', async () => {
    const { show } = serveReports(failedReport());
    openReport();
    await findTitle('Qué pasó');
    show(readyReport());

    comeBack();

    expect(await findTitle('Cómo se generó')).toBeVisible();
    expect(announced('status')).toBe('Tu reporte está listo');
  });

  test.each([
    ['failed for another reason', failedReport('GENERATION_FAILED'), 'Qué pasó'],
    ['is ready', readyReport(), 'Cómo se generó'],
  ])('does not ask for one that %s, because it will not change', async (_case, report, title) => {
    const asked = watchReads(report);
    openReport();
    await findTitle(title);

    comeBack();
    await letPass(1000);

    expect(asked).toHaveBeenCalledTimes(1);
  });
});
