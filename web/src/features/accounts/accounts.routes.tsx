import type { RouteObject } from 'react-router';
import { accountsPaths } from './constants/accounts.paths.ts';

export const accountsRoutes: RouteObject[] = [
  {
    path: accountsPaths.signIn,
    lazy: async () => ({ Component: (await import('./pages/SignInPage.tsx')).SignInPage }),
  },
  {
    path: accountsPaths.register,
    lazy: async () => ({ Component: (await import('./pages/RegisterPage.tsx')).RegisterPage }),
  },
];
