import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { signOut } from '../services/accounts.service.ts';
import { sessionStore } from '../store/session.store.ts';

/** FR-04: si la API no llegó a cerrarla, la sesión sigue abierta y se dice. */
export function useSignOut() {
  // La mutación olvida su error al repetirse, y el aviso con el botón que tiene el foco desaparecería.
  const [hasFailed, setHasFailed] = useState(false);
  const { mutate, isPending, isSuccess } = useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      sessionStore.close();
    },
    onError: () => {
      setHasFailed(true);
    },
  });

  return {
    closeSession: () => {
      mutate();
    },
    // Después de cerrarla sigue ocupado: falta un momento para que aparezca el ingreso.
    isClosing: isPending || isSuccess,
    hasFailed,
  };
}
