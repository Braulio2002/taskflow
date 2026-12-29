import { replace, type RouteObject } from 'react-router';
import { TASKS_PATH, tasksRoutes } from '../features/tasks/index.ts';
import { AppLayout } from './layouts/AppLayout.tsx';
import { FailurePage, RootFailurePage } from './pages/FailurePage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { OpeningPage } from './pages/OpeningPage.tsx';

/** Todas las rutas. Cada feature trae las suyas. */
export const routes: RouteObject[] = [
  {
    HydrateFallback: OpeningPage,
    ErrorBoundary: RootFailurePage,
    Component: AppLayout,
    children: [
      {
        ErrorBoundary: FailurePage,
        children: [
          { path: '/', loader: () => replace(TASKS_PATH) },
          ...tasksRoutes,
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
];
