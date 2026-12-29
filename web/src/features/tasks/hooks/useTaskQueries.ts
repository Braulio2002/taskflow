import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { taskKeys } from '../constants/task.query-keys.ts';
import { fetchTask, fetchTasks, fetchTaskSummary } from '../services/tasks.service.ts';
import type { Task, TaskPage, TaskStatus } from '../types/task.ts';

/** Lo que se acaba de pedir no se vuelve a pedir. Después, al volver a la pestaña se pone al día. */
const FRESH_MS = 5000;

const joinPages = ({ pages }: InfiniteData<TaskPage>): readonly Task[] => pages.flatMap((page) => page.tasks);

const listOptions = (status: TaskStatus, search: string) =>
  infiniteQueryOptions({
    queryKey: taskKeys.list(status, search),
    queryFn: ({ pageParam, signal }) => fetchTasks({ status, search, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    select: joinPages,
    staleTime: FRESH_MS,
  });

const summaryOptions = (search: string) =>
  queryOptions({
    queryKey: taskKeys.summary(search),
    queryFn: ({ signal }) => fetchTaskSummary(search, signal),
    staleTime: FRESH_MS,
  });

const detailOptions = (id: string) =>
  queryOptions({
    queryKey: taskKeys.detail(id),
    queryFn: ({ signal }) => fetchTask(id, signal),
    staleTime: FRESH_MS,
  });

/** Las tareas de un estado, por páginas, de la más nueva a la más antigua. */
export function useTaskList(status: TaskStatus, search: string, isEnabled = true) {
  return useInfiniteQuery({ ...listOptions(status, search), enabled: isEnabled });
}

export function useTaskSummary(search: string, isEnabled = true) {
  return useQuery({ ...summaryOptions(search), enabled: isEnabled });
}

/** Una tarea. Si ya vino en una lista se ve al instante, y se vuelve a pedir solo si aquella respuesta ya es vieja. */
export function useTask(id: string | undefined) {
  const queryClient = useQueryClient();
  const taskId = id ?? '';
  return useQuery({
    ...detailOptions(taskId),
    enabled: id !== undefined,
    initialData: () => findInLists(queryClient, taskId)?.task,
    initialDataUpdatedAt: () => findInLists(queryClient, taskId)?.updatedAt,
  });
}

/** La copia más reciente: una búsqueda anterior puede tener otra más vieja. */
function findInLists(queryClient: QueryClient, id: string) {
  const lists = queryClient.getQueryCache().findAll({ queryKey: taskKeys.lists });
  const copies = lists.flatMap(({ queryKey, state }) => {
    const data = queryClient.getQueryData<InfiniteData<TaskPage>>(queryKey);
    const task = data && joinPages(data).find((candidate) => candidate.id === id);
    return task === undefined ? [] : [{ task, updatedAt: state.dataUpdatedAt }];
  });
  return copies.toSorted((one, other) => other.updatedAt - one.updatedAt)[0];
}
