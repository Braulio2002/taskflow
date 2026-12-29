import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { readyReport, REPORTS, serveReports } from '../../../tests/reports-api.ts';
import { button, findButton, findTitle, letPass, openReport } from './support/open-report.tsx';

const REQUEST_FAILED = 'No se pudo pedir el reporte.';
const noConnection = () => HttpResponse.error();

afterEach(() => {
  vi.useRealTimers();
});

describe('FR-18 if a report could not be requested', () => {
  test('what was on the screen stays, and it can be tried again', async () => {
    const { timeZones } = serveReports(readyReport());
    api.use(http.post(REPORTS, noConnection, { once: true }));
    const { user } = openReport();

    await user.click(await findButton('Generar otro'));
    expect(await screen.findByText(REQUEST_FAILED)).toBeVisible();
    expect(screen.getByRole('region', { name: 'Avance' })).toBeVisible();
    await user.click(button('Reintentar'));

    expect(await findTitle('Cómo va')).toBeVisible();
    expect(timeZones).toHaveLength(1);
    expect(announced('alert')).toBe('');
  });

  test('NFR-06 and it fails again, that is said again', async () => {
    serveReports(readyReport());
    const { untilReleased, release } = holdAnswer();
    const failLater = async () => {
      await untilReleased;
      return HttpResponse.error();
    };
    api.use(http.post(REPORTS, noConnection, { once: true }), http.post(REPORTS, failLater));
    const { user } = openReport();
    await user.click(await findButton('Generar otro'));
    const retry = await findButton('Reintentar');

    await user.click(retry);
    expect(await screen.findByText('Pidiendo el reporte')).toBeVisible();
    expect(retry).toHaveFocus();
    release();

    expect(await screen.findByText(REQUEST_FAILED)).toBeVisible();
  });
});

describe('FR-18 how long that notice is seen', () => {
  test('the notice leaves by itself, and the button is still there', async () => {
    serveReports(readyReport());
    api.use(http.post(REPORTS, noConnection));
    const { user } = openReport();
    await user.click(await findButton('Generar otro'));
    await screen.findByText(REQUEST_FAILED);

    await letPass(10_000);

    await waitFor(() => {
      expect(screen.queryByText(REQUEST_FAILED)).not.toBeInTheDocument();
    });
    expect(button('Generar otro')).toHaveAttribute('aria-disabled', 'false');
  });
});

test.each([
  [700, '12 minutos'],
  [61, '2 minutos'],
  [60, '1 minuto'],
  [0, '1 minuto'],
])('FR-13 after too many reports, with %i seconds to wait it says %s', async (retryAfter, wait) => {
  serveReports(readyReport());
  api.use(http.post(REPORTS, () => problem(429, 'TOO_MANY_REPORTS', { retryAfter })));
  const { user } = openReport();

  await user.click(await findButton('Generar otro'));

  const text = `Generaste muchos reportes seguidos. Podrás generar otro en ${wait}.`;
  expect(await screen.findByText(text)).toBeVisible();
  // Insistir no sirve hasta entonces.
  expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
});
