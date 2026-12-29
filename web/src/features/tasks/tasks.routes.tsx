import type { RouteObject } from 'react-router';

export const TASKS_PATH = '/tasks';

export const tasksRoutes: RouteObject[] = [
  {
    path: TASKS_PATH,
    lazy: async () => ({ Component: (await import('./pages/TasksPage.tsx')).TasksPage }),
  },
];
