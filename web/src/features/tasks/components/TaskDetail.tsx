import { useState } from 'react';
import { PageTitle } from '../../../shared/components/ui/index.ts';
import { useReturnFocus } from '../../../shared/hooks/useReturnFocus.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { Task, TaskSummary } from '../types/task.ts';
import { CompletedSummary } from './CompletedSummary.tsx';
import { TaskActions } from './TaskActions.tsx';
import './TaskDetail.css';
import { TaskEditor } from './TaskEditor.tsx';
import { TaskFacts } from './TaskFacts.tsx';

interface Props {
  readonly task: Task;
  readonly summary: TaskSummary | undefined;
  readonly now: Date;
  readonly onEdit: () => void;
  /** Es la página completa y no lo que acompaña a la lista. */
  readonly isPage: boolean;
}

/** Una tarea con sus datos y lo que se puede hacer con ella, o su formulario mientras se edita. */
export function TaskDetail({ task, summary, now, onEdit, isPage }: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useReturnFocus(isEditing);
  const title = isEditing ? tasksTexts.editor.title : task.title;

  return (
    <article className="task-detail" data-task-id={task.id}>
      {isPage ? (
        <PageTitle className="task-detail__title">{title}</PageTitle>
      ) : (
        <h2 className="task-detail__title">{title}</h2>
      )}
      {isEditing ? (
        <TaskEditor
          task={task}
          onClose={() => {
            setIsEditing(false);
          }}
        />
      ) : (
        <>
          {task.description !== '' && <p className="task-detail__description">{task.description}</p>}
          <TaskFacts task={task} averageMs={summary?.averageMs} now={now} />
          <TaskActions
            task={task}
            editButton={editButton}
            onEdit={() => {
              setIsEditing(true);
              onEdit();
            }}
          />
          {summary !== undefined && summary.total > 0 && <CompletedSummary summary={summary} />}
        </>
      )}
    </article>
  );
}
