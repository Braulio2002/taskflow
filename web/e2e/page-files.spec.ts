import { expect, holdAnswer, test } from './support/test.ts';

const PAGES = [
  { address: '/', file: 'SignInPage' },
  { address: '/sign-in', file: 'SignInPage' },
  { address: '/register', file: 'RegisterPage' },
  { address: '/tasks', file: 'TasksPage' },
  { address: '/report', file: 'ReportPage' },
];

for (const { address, file } of PAGES) {
  test(`NFR-05 ${address} asks for its files before running the main code, and only once`, async ({ page }) => {
    const { untilReleased, release } = holdAnswer();
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
      await untilReleased;
      await route.continue();
    });
    const pageFile = page.waitForRequest((request) => request.url().includes(`/assets/${file}-`));

    // La página no termina de cargar hasta que llegue el código principal, que está retenido.
    await page.goto(address, { waitUntil: 'commit' });
    await pageFile;

    release();
    // Sin sesión, las tareas y el reporte llevan al ingreso.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const files = requested.filter((url) => url.includes('/assets/'));
    expect(files.filter((url, index) => files.indexOf(url) !== index)).toEqual([]);
  });
}
