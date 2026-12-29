import { useMemo, useState } from 'react';
import { toTaskGroups, type TaskGroup, type TaskGroupsOptions } from '../model/task-groups.ts';
import { TASK_STATUSES } from '../model/task-status.ts';
import { toSearchTerm } from '../model/task-text.ts';
import type { TaskStatus, TaskSummary, TaskView } from '../types/task.ts';
import { useTaskList, useTaskSummary } from './useTaskQueries.ts';

/** Todo lo que se ve en la lista, de una misma vez. */
export interface TaskBoard {
  /** Lo que se buscó para llegar a esto. Vacío, no se está buscando. */
  readonly term: string;
  readonly total: number;
  readonly groups: readonly TaskGroup[];
  /** La primera, para mostrar su detalle mientras no se elija otra. */
  readonly firstId: string | undefined;
  /** Las cifras de todas las tareas, para el detalle. */
  readonly overall: TaskSummary;
}

export function useTaskBoard(view: TaskView) {
  const { search, status: only } = view;
  const term = toSearchTerm(search ?? '');
  const isSearching = term !== '';
  // Dos resúmenes: buscar no cambia las cifras del detalle, que son de todas las tareas (FR-06).
  const overall = useTaskSummary('');
  const matches = useTaskSummary(term, isSearching);
  const summary = isSearching ? matches.data : overall.data;

  const lists = useTaskLists(term, (status) => {
    if (only !== undefined) return status === only;
    return status !== 'completed' || isSearching || hasOnlyCompleted(overall.data);
  });
  const queries = [overall, ...(isSearching ? [matches] : []), ...lists.needed];
  const isReady = queries.every((query) => query.data !== undefined);
  const board = useMemo(
    () =>
      isReady && summary && overall.data
        ? toBoard({ term, summary, only, tasks: lists.tasks, overall: overall.data })
        : undefined,
    [isReady, term, summary, only, lists.tasks, overall.data],
  );
  const isArriving = queries.some((query) => query.isFetching);
  const visibleBoard = useSteadyBoard(board, view, isArriving);
  const { hasFailures, ...failure } = toFailure(queries);

  return {
    ...failure,
    summary: visibleBoard?.overall ?? overall.data,
    lists: lists.byStatus,
    board: visibleBoard,
    isUpdating: board === undefined && !hasFailures,
    /** No hay nada que mostrar de lo que se pidió. */
    hasFailed: board === undefined && hasFailures,
    /** Se ve lo último que llegó, porque no se pudo volver a pedir. */
    isStale: board !== undefined && hasFailures,
  };
}

interface Query {
  readonly isLoadingError: boolean;
  readonly isRefetchError: boolean;
  readonly isFetching: boolean;
  readonly error: Error | null;
  readonly refetch: () => Promise<object>;
}

/** Lo que no se pudo pedir. Si falló «Ver más», lo dice la propia lista en ese lugar. */
function toFailure(queries: readonly Query[]) {
  const failed = queries.filter((query) => query.isLoadingError || query.isRefetchError);
  return {
    hasFailures: failed.length > 0,
    error: failed[0]?.error ?? null,
    isRetrying: failed.some((query) => query.isFetching),
    retry: () => {
      for (const query of failed) void query.refetch();
    },
  };
}

function hasOnlyCompleted(summary: TaskSummary | undefined): boolean {
  return summary !== undefined && summary.total > 0 && summary.total === summary.counts.completed;
}

function useTaskLists(term: string, isNeeded: (status: TaskStatus) => boolean) {
  const inProgress = useTaskList('in_progress', term, isNeeded('in_progress'));
  const pending = useTaskList('pending', term, isNeeded('pending'));
  const completed = useTaskList('completed', term, isNeeded('completed'));
  const byStatus = { in_progress: inProgress, pending, completed };
  const tasks = useMemo(
    () => ({ in_progress: inProgress.data ?? [], pending: pending.data ?? [], completed: completed.data ?? [] }),
    [inProgress.data, pending.data, completed.data],
  );
  return { byStatus, tasks, needed: TASK_STATUSES.filter(isNeeded).map((status) => byStatus[status]) };
}

interface BoardParts extends Pick<TaskGroupsOptions, 'only' | 'tasks'> {
  readonly term: string;
  readonly summary: TaskSummary;
  readonly overall: TaskSummary;
}

function toBoard({ term, summary, only, tasks, overall }: BoardParts): TaskBoard {
  const groups = toTaskGroups({ counts: summary.counts, tasks, only, isSearching: term !== '' });
  // Si todo está completado, el grupo sigue plegado y al lado se ve la última que se creó.
  const first = groups.flatMap((group) => group.tasks)[0] ?? tasks.completed[0];
  return { term, total: summary.total, groups, firstId: first?.id, overall };
}

/**
 * Lo que se ve cambia de una sola vez. Después de un cambio cada respuesta llega por su cuenta, y entre una y otra la
 * tarea no estaría en ningún grupo o estaría en dos. Al escribir una búsqueda también sigue a la vista lo anterior: nada
 * parpadea con cada letra.
 */
function useSteadyBoard(board: TaskBoard | undefined, view: TaskView, isArriving: boolean): TaskBoard | undefined {
  const [last, setLast] = useState({ board, view });
  const isSameView = last.view === view;
  const shouldWait = board === undefined ? isSameView || view.search !== undefined : isSameView && isArriving;
  const steady = (shouldWait ? last.board : undefined) ?? board;
  if (steady !== last.board || !isSameView) setLast({ board: steady, view });
  return steady;
}
