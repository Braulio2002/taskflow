import { NotFoundPane } from '../../../shared/components/ui/index.ts';
import { useNow } from '../../../shared/hooks/useNow.ts';
import { CreateBar } from '../components/CreateBar.tsx';
import { ListPane } from '../components/ListPane.tsx';
import { PageNotice } from '../components/PageNotice.tsx';
import { TaskPane } from '../components/TaskPane.tsx';
import { taskEvents } from '../hooks/taskEvents.ts';
import { taskInUse } from '../hooks/taskInUse.ts';
import { useFocusKeeper } from '../hooks/useFocusKeeper.ts';
import { useTasksScreen } from '../hooks/useTasksScreen.ts';
import { TASKS_PATH, toAddress } from '../utils/task-address.ts';
import './TasksPage.css';

type Screen = ReturnType<typeof useTasksScreen>;

/** La lista con la tarea elegida al lado. En el celular no caben juntas: se ve la lista o la tarea. */
export function TasksPage() {
  const screen = useTasksScreen();
  const { view, isPhone, list, shown } = screen;
  const now = useNow();
  useFocusKeeper(screen.latest?.event.task.id);

  const { hasList, hasTask } = toLayout(screen);
  return (
    <taskEvents.Provider value={screen.report}>
      <div className="tasks">
        {shown.isUnknownAddress && <NotFoundPane homePath={TASKS_PATH} />}
        {hasList && (
          <ListPane
            view={view}
            list={list}
            now={now}
            currentId={hasTask ? shown.id : undefined}
            isReturning={shown.isReturning}
            onSearch={(search) => {
              screen.replaceView({ search, status: undefined });
            }}
          />
        )}
        {/* Siempre está, para que lo escrito siga ahí al volver de otra tarea. */}
        <CreateBar isVisible={hasList && !list.hasFailed} />
        {hasTask && (
          <taskInUse.Provider value={screen.keepTask}>
            <TaskPane
              shown={shown}
              summary={list.summary}
              now={now}
              onEdit={screen.putInAddress}
              backAddress={isPhone ? toAddress(view) : undefined}
            />
          </taskInUse.Provider>
        )}
      </div>
      {!shown.isUnknownAddress && (
        <PageNotice reports={screen.events} onDismiss={screen.dismiss} list={list} shown={shown} />
      )}
    </taskEvents.Provider>
  );
}

function toLayout({ isPhone, list, shown }: Screen) {
  if (shown.isUnknownAddress) return { hasList: false, hasTask: false };
  if (isPhone) return { hasList: shown.id === undefined, hasTask: shown.id !== undefined };
  // Sin tareas, o si no se pudieron cargar, la lista ocupa toda la ventana.
  if (list.summary?.total === 0) return { hasList: true, hasTask: false };
  if (list.hasFailed) return { hasList: true, hasTask: shown.task !== undefined };
  return { hasList: true, hasTask: shown.id !== undefined || list.board === undefined };
}
