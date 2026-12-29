import type { ReactNode } from 'react';
import blockInProgress from '../../../assets/block-in-progress.webp';
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  Button,
  ButtonLink,
  MagnifyingGlassIcon,
  MainPane,
  Message,
  WifiSlashIcon,
} from '../../../shared/components/ui/index.ts';
import { describeFailure } from '../../../shared/services/describe-failure.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { TaskBoard, useTaskBoard } from '../hooks/useTaskBoard.ts';
import type { TaskView } from '../types/task.ts';
import { TASKS_PATH } from '../utils/task-address.ts';
import { ListHeader } from './ListHeader.tsx';
import './ListPane.css';
import { ListSkeleton } from './Skeletons.tsx';
import { TaskGroup } from './TaskGroup.tsx';

const { empty, loadFailed, search } = tasksTexts;

interface Props {
  readonly view: TaskView;
  readonly list: ReturnType<typeof useTaskBoard>;
  readonly now: Date;
  /** La tarea que se ve al lado, si hay una. */
  readonly currentId: string | undefined;
  readonly isReturning: boolean;
  readonly onSearch: (text: string | undefined) => void;
}

/** El día, la búsqueda y las tareas, en cualquiera de sus estados. */
export function ListPane({ view, list, now, currentId, isReturning, onSearch }: Props) {
  const { board, summary } = list;
  return (
    <MainPane>
      <ListHeader
        today={now}
        search={view.search}
        isUpdating={list.isUpdating}
        isReturning={isReturning}
        onSearch={onSearch}
      />
      <p className="visually-hidden" role="status">
        {describeProgress(list)}
      </p>
      <ListContent
        list={list}
        onClearSearch={() => {
          onSearch(undefined);
        }}
      >
        {board?.groups.map((group) => (
          <TaskGroup
            key={group.status}
            group={group}
            list={list.lists[group.status]}
            view={view}
            currentId={currentId}
            averageMs={summary?.averageMs}
            now={now}
          />
        ))}
        {view.status !== undefined && (
          <p className="list-pane__back">
            <ButtonLink to={TASKS_PATH} variant="text" icon={<ArrowLeftIcon />}>
              {tasksTexts.backToAll}
            </ButtonLink>
          </p>
        )}
      </ListContent>
    </MainPane>
  );
}

/** Lo que cambió en la lista, para quien no la ve. */
function describeProgress({ board, hasFailed }: Props['list']): string | undefined {
  if (hasFailed) return loadFailed.title;
  if (board === undefined) return tasksTexts.loading;
  return board.term === '' ? undefined : search.results(board.term, board.total);
}

interface ContentProps {
  readonly list: Props['list'];
  readonly onClearSearch: () => void;
  readonly children: ReactNode;
}

/** Los grupos o, si no se pueden mostrar, por qué. */
function ListContent({ list: { board, summary, hasFailed, error, retry }, onClearSearch, children }: ContentProps) {
  if (hasFailed) return <LoadFailure error={error} onReload={retry} />;
  if (board === undefined) return <ListSkeleton />;
  if (summary?.total === 0) {
    return (
      <Message figure={{ image: blockInProgress, width: 260, height: 252 }} title={empty.title} text={empty.text} />
    );
  }
  if (board.term !== '' && board.total === 0) return <NoResults term={board.term} onClear={onClearSearch} />;
  return <>{children}</>;
}

function NoResults({ term, onClear }: { readonly term: TaskBoard['term']; readonly onClear: () => void }) {
  return (
    <Message
      figure={{ icon: <MagnifyingGlassIcon /> }}
      title={search.noResults(term)}
      text={search.noResultsHint}
      action={
        <Button variant="light" onClick={onClear}>
          {search.clear}
        </Button>
      }
    />
  );
}

function LoadFailure({ error, onReload }: { readonly error: Error | null; readonly onReload: () => void }) {
  return (
    <Message
      figure={{ icon: <WifiSlashIcon /> }}
      title={loadFailed.title}
      text={loadFailed.text}
      errorCode={describeFailure(error).errorCode}
      action={
        <Button icon={<ArrowClockwiseIcon />} onClick={onReload}>
          {loadFailed.reload}
        </Button>
      }
    />
  );
}
