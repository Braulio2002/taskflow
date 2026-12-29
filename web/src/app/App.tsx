import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { DataRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { sessionStore } from '../features/accounts/index.ts';
import { createQueryClient } from './query-client.ts';

interface Props {
  readonly router: DataRouter;
}

export function App({ router }: Props) {
  const [queryClient] = useState(createQueryClient);

  useEffect(() => {
    const stopFollowing = sessionStore.followOtherTabs();
    const unsubscribe = sessionStore.subscribe(() => {
      // Aquí queda lo que se envió para ingresar, con la contraseña. Lo de cada persona está en su propia caché.
      queryClient.clear();
      // Las rutas vuelven a decidir si dejan pasar.
      void router.revalidate();
    });
    return () => {
      unsubscribe();
      stopFollowing();
    };
  }, [queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* La página muestra un mensaje y el error queda en la consola, donde lo recoge cualquier herramienta de monitoreo. */}
      <RouterProvider router={router} onError={reportError} />
    </QueryClientProvider>
  );
}
