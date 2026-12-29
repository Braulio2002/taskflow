import type { RouteObject } from 'react-router';
import { TASKS_ROUTE } from './utils/task-address.ts';

export const tasksRoutes: RouteObject[] = [
  {
    path: TASKS_ROUTE,
    lazy: async () => ({ Component: (await import('./pages/TasksPage.tsx')).TasksPage }),
  },
];
