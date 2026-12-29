import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { announced } from '../../../tests/announced.ts';
import { api, holdAnswer, problem } from '../../../tests/api.ts';
import { readyReport, REPORT_FILE, reportCsv, REPORTS, serveReports } from '../../../tests/reports-api.ts';
import { sessionStore } from '../../accounts/index.ts';
import { saveFile } from '../services/save-file.ts';
import { button, findButton, findTitle, letPass, openReport } from './support/open-report.tsx';

const ADDRESS = 'blob:taskflow';
const createAddress = vi.spyOn(URL, 'createObjectURL');
const releaseAddress = vi.spyOn(URL, 'revokeObjectURL');
let saved: { readonly name: string; readonly address: string }[] = [];

beforeEach(() => {
  saved = [];
  createAddress.mockReset().mockReturnValue(ADDRESS);
  releaseAddress.mockReset();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save(this: HTMLAnchorElement) {
    saved.push({ name: this.download, address: this.href });
  });
  serveReports(readyReport());
});

afterEach(() => {
  vi.useRealTimers();
});

const untilSaved = () =>
  waitFor(() => {
    expect(saved).toHaveLength(1);
  });

describe('FR-17 downloading a report', () => {
  test('saves the file with the name that the API gave it', async () => {
    api.use(http.get(REPORT_FILE, reportCsv));
    const { user } = openReport();

    await user.click(await findButton('Descargar CSV'));
    await untilSaved();

    expect(saved).toEqual([{ name: 'reporte-2026-12-28.csv', address: ADDRESS }]);
    const [content] = createAddress.mock.calls[0] ?? [];
    await expect((content as Blob).text()).resolves.toContain('Comprar pan;Completada');
  });

  test('says that it is working, and asks for it only once', async () => {
    const { untilReleased, release } = holdAnswer();
    const asked = vi.fn(async () => {
      await untilReleased;
      return reportCsv();
    });
    api.use(http.get(REPORT_FILE, () => asked()));
    const { user } = openReport();
    const download = await findButton('Descargar CSV');

    await user.dblClick(download);

    await waitFor(() => {
      expect(download).toHaveTextContent('Descargando');
    });
    expect(download).toHaveAttribute('aria-disabled', 'true');
    expect(announced('status')).toBe('Descargando el reporte');
    release();
    await findButton('Descargar CSV');
    expect(download).toHaveFocus();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe('FR-17 pressing the button twice', () => {
  test('a double click saves it only once, even if it arrives between the two clicks', async () => {
    const asked = vi.fn(reportCsv);
    api.use(http.get(REPORT_FILE, () => asked()));
    const { user } = openReport();
    await user.click(await findButton('Descargar CSV'));
    await untilSaved();

    await user.click(await findButton('Descargar CSV'));
    await letPass(500);
    await user.click(await findButton('Descargar CSV'));

    await waitFor(() => {
      expect(saved).toHaveLength(2);
    });
    expect(asked).toHaveBeenCalledTimes(2);
  });
});

describe('FR-17 a download that fails', () => {
  test('if it fails says so above, and it can be tried again', async () => {
    api.use(
      http.get(REPORT_FILE, () => problem(500, 'INTERNAL_ERROR'), { once: true }),
      http.get(REPORT_FILE, reportCsv),
    );
    const { user } = openReport();

    await user.click(await findButton('Descargar CSV'));
    expect(await screen.findByText('No se pudo descargar el reporte.')).toBeVisible();
    expect(saved).toEqual([]);
    await user.click(button('Reintentar'));
    await untilSaved();

    expect(screen.queryByText('No se pudo descargar el reporte.')).not.toBeInTheDocument();
  });

  test('NFR-06 while it is tried again the notice says so, and it can fail again', async () => {
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(REPORT_FILE, () => HttpResponse.error(), { once: true }),
      http.get(REPORT_FILE, async () => {
        await untilReleased;
        return HttpResponse.error();
      }),
    );
    const { user } = openReport();
    await user.click(await findButton('Descargar CSV'));
    const retry = await findButton('Reintentar');

    await user.click(retry);
    await waitFor(() => {
      expect(announced('alert')).toBe('Descargando el reporteReintentar');
    });
    // Lo dice el aviso, y no se oye dos veces.
    expect(announced('status')).toBe('');
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveFocus();
    release();

    expect(await screen.findByText('No se pudo descargar el reporte.')).toBeVisible();
  });
});

describe('FR-17 how long a failed download is said', () => {
  test('the notice that it failed leaves by itself', async () => {
    api.use(http.get(REPORT_FILE, () => HttpResponse.error()));
    const { user } = openReport();
    await user.click(await findButton('Descargar CSV'));
    const notice = await screen.findByText('No se pudo descargar el reporte.');

    await letPass(10_000);

    await waitFor(() => {
      expect(notice).not.toBeInTheDocument();
    });
  });

  test.each([
    [29, 'is still told', 'No se pudo descargar el reporte.Reintentar'],
    [30, 'is forgotten', ''],
  ])('that it failed, after %i seconds on another page, %s', async (seconds, _case, notice) => {
    api.use(http.get(REPORT_FILE, () => HttpResponse.error()));
    const { user, goTo } = openReport();
    await user.click(await findButton('Descargar CSV'));
    await screen.findByText('No se pudo descargar el reporte.');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await goTo('/');
    await letPass(seconds * 1000);
    vi.useRealTimers();
    await goTo('/report');

    await findButton('Descargar CSV');
    expect(announced('alert')).toBe(notice);
  });
});

describe('FR-17 a download that cannot be finished', () => {
  test.each([
    ['the file was taken back', 410, 'REPORT_FILE_GONE'],
    ['the report no longer exists', 404, 'REPORT_NOT_FOUND'],
  ])('if %s, offers to generate another one', async (_case, status, code) => {
    api.use(http.get(REPORT_FILE, () => problem(status, code)));
    const { user } = openReport();
    await user.click(await findButton('Descargar CSV'));
    const notice = await screen.findByText('El archivo de este reporte ya no está disponible.');
    expect(notice).toBeVisible();

    // En la página el botón es el segundo, y el aviso está encima.
    const [offer] = screen
      .getAllByRole('button', { name: 'Generar otro' })
      .filter((one) => one.closest('.notice') !== null);
    if (offer === undefined) throw new Error('The notice should offer another report');
    await user.click(offer);

    expect(await findTitle('Cómo va')).toBeVisible();
    expect(notice).not.toBeInTheDocument();
  });

  test('FR-04 is not saved if the session was closed while it arrived', async () => {
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(REPORT_FILE, async () => {
        await untilReleased;
        return reportCsv();
      }),
    );
    const { user } = openReport();
    await user.click(await findButton('Descargar CSV'));
    await findButton('Descargando');

    sessionStore.close();
    release();

    await findButton('Descargar CSV');
    expect(saved).toEqual([]);
    expect(announced('alert')).toBe('');
  });
});

describe('FR-17 a download and what happened before it', () => {
  test('what happens with the file of the report before says nothing about the new one', async () => {
    const { show } = serveReports(readyReport());
    const { untilReleased, release } = holdAnswer();
    api.use(
      http.get(REPORT_FILE, async () => {
        await untilReleased;
        return HttpResponse.error();
      }),
    );
    const { user } = openReport();
    await user.click(await findButton('Descargar CSV'));
    await user.click(button('Generar otro'));
    await findTitle('Cómo va');
    show(readyReport(9));
    await letPass(1000);
    await findTitle('Cómo se generó');

    expect(button('Descargar CSV')).toHaveAttribute('aria-disabled', 'false');
    release();
    await letPass(1000);

    expect(announced('alert')).toBe('');
  });

  test('forgets that another request had failed', async () => {
    api.use(
      http.post(REPORTS, () => HttpResponse.error()),
      http.get(REPORT_FILE, reportCsv),
    );
    const { user } = openReport();
    await user.click(await findButton('Generar otro'));
    await screen.findByText('No se pudo pedir el reporte.');

    await user.click(button('Descargar CSV'));
    await untilSaved();

    expect(screen.queryByText('No se pudo pedir el reporte.')).not.toBeInTheDocument();
  });
});

test('FR-17 the address of the file is released after the browser had time to read it', () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });

  saveFile({ name: 'reporte.csv', content: new Blob(['Tarea']) });
  expect(saved).toEqual([{ name: 'reporte.csv', address: ADDRESS }]);
  vi.advanceTimersByTime(59_999);
  expect(releaseAddress).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);

  expect(releaseAddress).toHaveBeenCalledExactlyOnceWith(ADDRESS);
});
