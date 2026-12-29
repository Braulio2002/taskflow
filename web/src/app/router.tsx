import { replace, type RouteObject } from 'react-router';
import { accountsRoutes } from '../features/accounts/index.ts';
import { reportsRoutes } from '../features/reports/index.ts';
import { TASKS_PATH, tasksRoutes } from '../features/tasks/index.ts';
import { loadUser, requireNoSession, requireSession } from './guards/session.guards.ts';
import { AppLayout } from './layouts/AppLayout.tsx';
import { FailurePage, RootFailurePage } from './pages/FailurePage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { OpeningPage } from './pages/OpeningPage.tsx';

/** Todas las rutas. Cada feature trae las suyas, y aquí se decide quién puede entrar. */
export const routes: RouteObject[] = [
  {
    HydrateFallback: OpeningPage,
    ErrorBoundary: RootFailurePage,
    children: [
      { middleware: [requireNoSession], children: accountsRoutes },
      {
        middleware: [requireSession],
        loader: loadUser,
        Component: AppLayout,
        children: [
          {
            ErrorBoundary: FailurePage,
            children: [
              { path: '/', loader: () => replace(TASKS_PATH) },
              ...tasksRoutes,
              ...reportsRoutes,
              { path: '*', Component: NotFoundPage },
            ],
          },
        ],
      },
    ],
  },
];
