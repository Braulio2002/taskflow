import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { useTaskList } from '../hooks/useTaskQueries.ts';
import type { TaskGroup as Group } from '../model/task-groups.ts';
import type { TaskView } from '../types/task.ts';
import { toAddress } from '../utils/task-address.ts';
import { LoadMore } from './LoadMore.tsx';
import './TaskGroup.css';
import { TaskRow } from './TaskRow.tsx';

const { groups, seeAll, seeAllOf } = tasksTexts;

interface Props {
  readonly group: Group;
  readonly list: Pick<
    ReturnType<typeof useTaskList>,
    'hasNextPage' | 'fetchNextPage' | 'isFetching' | 'isFetchingNextPage' | 'isFetchNextPageError'
  >;
  readonly view: TaskView;
  readonly currentId: string | undefined;
  readonly averageMs: number | undefined;
  readonly now: Date;
}

/** Las tareas de un estado. Si no se ven todas, ofrece verlas. */
export function TaskGroup({ group, list, view, currentId, averageMs, now }: Props) {
  const { status, total, tasks, isPreview } = group;
  const { rows, loadMore } = useLoadMore(tasks.length, list.fetchNextPage);
  // Al buscar llegan varias respuestas seguidas: dibujar cientos de filas con cada una demoraba lo que se escribe.
  const items = useMemo(
    () =>
      tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          address={toAddress(view, task.id)}
          currentId={currentId}
          averageMs={averageMs}
          now={now}
        />
      )),
    [tasks, view, currentId, averageMs, now],
  );

  return (
    <section className="task-group">
      <header className="task-group__header">
        <h2 className="task-group__title">
          {groups[status]} <span className="task-group__count">{total}</span>
        </h2>
        {isPreview && (
          <Link className="task-group__all" to={toAddress({ search: undefined, status })}>
            {/* El espacio va fuera: algunos lectores de pantalla recortan el que empieza un texto oculto. */}
            {`${seeAll(total)} `}
            <span className="visually-hidden">{seeAllOf[status](total)}</span>
          </Link>
        )}
      </header>
      {tasks.length > 0 && <ul ref={rows}>{items}</ul>}
      {!isPreview && list.hasNextPage && (
        <LoadMore
          isLoading={list.isFetchingNextPage}
          isWaiting={list.isFetching}
          hasFailed={list.isFetchNextPageError}
          onLoad={loadMore}
        />
      )}
    </section>
  );
}

/** Al llegar más tareas el foco pasa a la primera de ellas, donde sigue la lectura. */
function useLoadMore(count: number, fetchNextPage: Props['list']['fetchNextPage']) {
  const rows = useRef<HTMLUListElement>(null);
  const countBefore = useRef<number>(undefined);

  useEffect(() => {
    if (countBefore.current === undefined || count <= countBefore.current) return;
    rows.current?.children[countBefore.current]?.querySelector('a')?.focus();
    countBefore.current = undefined;
  }, [count]);

  const loadMore = (): void => {
    countBefore.current = count;
    void fetchNextPage();
  };
  return { rows, loadMore };
}
