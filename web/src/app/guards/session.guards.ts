import { createContext, replace, type LoaderFunctionArgs, type MiddlewareFunction } from 'react-router';
import { readSignInSearch, sessionStore, toSignIn, type User } from '../../features/accounts/index.ts';

const userContext = createContext<User>();

/**
 * Deja pasar solo con la sesión abierta. Es para no mostrar una página que no va a poder pedir sus datos:
 * quien autoriza cada operación es la API.
 *
 * Se usa `replace` y no `redirect`: si la dirección protegida quedara en el historial, «Atrás» volvería a ella, que
 * manda otra vez al ingreso, y no habría cómo salir.
 */
export const requireSession: MiddlewareFunction = async ({ request, context }) => {
  const session = await sessionStore.current();
  if (session.status === 'signed-in') {
    context.set(userContext, session.user);
    return;
  }
  const { pathname, search } = new URL(request.url);
  // Quien cerró su sesión empieza de nuevo. A los demás se les devuelve la página que querían ver.
  if (session.reason === 'closed') throw replace(toSignIn());
  throw replace(toSignIn({ returnTo: pathname + search, isExpired: session.reason === 'expired' }));
};

/** El ingreso y el registro son para quien todavía no ingresó. Al ingresar, esto lleva a la página que quería ver. */
export const requireNoSession: MiddlewareFunction = async ({ request }) => {
  const session = await sessionStore.current();
  if (session.status === 'signed-in') throw replace(readSignInSearch(new URL(request.url).searchParams).returnTo);
};

export function loadUser({ context }: LoaderFunctionArgs): User {
  return context.get(userContext);
}
