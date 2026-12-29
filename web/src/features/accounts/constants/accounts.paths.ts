import { HOME_PATH, toInternalPath } from '../model/return-path.ts';

export const accountsPaths = { signIn: '/sign-in', register: '/register' } as const;

interface SignInOptions {
  /** La página que se quería ver. */
  readonly returnTo?: string;
  readonly isExpired?: boolean;
}

export function toSignIn({ returnTo = HOME_PATH, isExpired = false }: SignInOptions = {}): string {
  const search = new URLSearchParams();
  if (isExpired) search.set('expired', 'true');
  if (returnTo !== HOME_PATH) search.set('returnTo', returnTo);
  return search.size === 0 ? accountsPaths.signIn : `${accountsPaths.signIn}?${search.toString()}`;
}

export function readSignInSearch(search: URLSearchParams): Required<SignInOptions> {
  return { returnTo: toInternalPath(search.get('returnTo')), isExpired: search.get('expired') === 'true' };
}
