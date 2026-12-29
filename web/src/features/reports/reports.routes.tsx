import type { RouteObject } from 'react-router';
import { REPORT_PATH } from './constants/reports.paths.ts';

export const reportsRoutes: RouteObject[] = [
  {
    path: REPORT_PATH,
    lazy: async () => ({ Component: (await import('./pages/ReportPage.tsx')).ReportPage }),
  },
];
