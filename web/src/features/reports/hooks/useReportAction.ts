import {
  useMutation,
  useMutationState,
  useQueryClient,
  type MutationKey,
  type MutationState,
  type QueryClient,
} from '@tanstack/react-query';

/** Lo que falló se recuerda un momento: para quien sale y vuelve, y no minutos después, cuando ya no es cierto. */
const MEMORY_MS = 30_000;
/** Lo que puede durar un doble clic. */
const DOUBLE_CLICK_MS = 500;

interface Options {
  readonly mutationKey: MutationKey;
  readonly mutationFn: (input: string) => Promise<void>;
  /** Si solo importa lo que se intentó con un dato, cuál es. */
  readonly about?: string | undefined;
}

/** Algo que se pide hacer con el reporte. Cómo terminó queda en la caché: se sabe aunque se salga y se vuelva. */
export function useReportAction({ mutationKey, mutationFn, about }: Options) {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({ mutationKey, mutationFn, gcTime: MEMORY_MS });
  const attempts = useMutationState({
    filters: { mutationKey },
    select: ({ state: { status, error, variables } }) => ({ status, error, input: variables }),
  }).filter(({ input }) => about === undefined || input === about);

  return {
    isPending: attempts.some(({ status }) => status === 'pending'),
    /** Por qué falló la última vez. Al reintentar sigue aquí hasta que se sepa cómo terminó. */
    failure: attempts.findLast(({ status }) => status !== 'pending')?.error ?? null,
    start: (input: string): void => {
      const sameInput = queryClient
        .getMutationCache()
        .findAll({ mutationKey, predicate: ({ state }) => state.variables === input });
      const last = sameInput.at(-1);
      if (last === undefined || !isRepeated(last.state)) mutate(input);
    },
    forgetFailure: (): void => {
      forgetFailures(queryClient, mutationKey);
    },
  };
}

/** Entre los dos toques de un doble clic la pantalla no llega a cambiar, o lo que se pidió ya terminó. */
const isRepeated = ({ status, submittedAt }: MutationState): boolean =>
  status === 'pending' || (status === 'success' && Date.now() - submittedAt < DOUBLE_CLICK_MS);

export function forgetFailures(queryClient: QueryClient, mutationKey: MutationKey): void {
  const cache = queryClient.getMutationCache();
  for (const mutation of cache.findAll({ mutationKey, status: 'error' })) cache.remove(mutation);
}
