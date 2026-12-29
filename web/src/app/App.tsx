import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { DataRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { createQueryClient } from './query-client.ts';

interface Props {
  readonly router: DataRouter;
}

export function App({ router }: Props) {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      {/* La página muestra un mensaje y el error queda en la consola, donde lo recoge cualquier herramienta de monitoreo. */}
      <RouterProvider router={router} onError={reportError} />
    </QueryClientProvider>
  );
}
