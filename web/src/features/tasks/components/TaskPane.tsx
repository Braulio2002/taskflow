import { Link } from 'react-router';
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  Button,
  Message,
  PageTitle,
  SidePane,
  WifiSlashIcon,
} from '../../../shared/components/ui/index.ts';
import { describeFailure } from '../../../shared/services/describe-failure.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { useShownTask } from '../hooks/useShownTask.ts';
import type { TaskSummary } from '../types/task.ts';
import { DetailSkeleton } from './Skeletons.tsx';
import { TaskDetail } from './TaskDetail.tsx';
import './TaskPane.css';

interface Props {
  readonly shown: ReturnType<typeof useShownTask>;
  readonly summary: TaskSummary | undefined;
  readonly now: Date;
  readonly onEdit: () => void;
  /** A dónde se vuelve, si la tarea es la página completa. Al lado de la lista no hace falta. */
  readonly backAddress: string | undefined;
}

/** Una tarea al lado de la lista o, en el celular, como página propia. */
export function TaskPane({ backAddress, ...content }: Props) {
  const isPage = backAddress !== undefined;
  return (
    <SidePane label={tasksTexts.detail} isAlone={isPage}>
      {/* Dice de qué tarea se vuelve: en la lista, el foco sigue en su fila. */}
      {isPage && (
        <Link className="task-pane__back" to={backAddress} data-task-id={content.shown.id}>
          <ArrowLeftIcon />
          {tasksTexts.name}
        </Link>
      )}
      <TaskContent {...content} isPage={isPage} />
    </SidePane>
  );
}

interface ContentProps extends Omit<Props, 'backAddress'> {
  readonly isPage: boolean;
}

function TaskContent({ shown: { task, error, refetch }, isPage, ...rest }: ContentProps) {
  if (task !== undefined) return <TaskDetail key={task.id} task={task} isPage={isPage} {...rest} />;
  if (error === null) {
    return (
      <>
        {isPage && <PageTitle className="visually-hidden">{tasksTexts.loadingTask}</PageTitle>}
        <DetailSkeleton />
      </>
    );
  }
  return (
    <Message
      isPage={isPage}
      takesFocus={isPage}
      figure={{ icon: <WifiSlashIcon /> }}
      title={tasksTexts.taskLoadFailed.title}
      text={tasksTexts.taskLoadFailed.text}
      errorCode={describeFailure(error).errorCode}
      action={
        <Button
          icon={<ArrowClockwiseIcon />}
          onClick={() => {
            void refetch();
          }}
        >
          {tasksTexts.loadFailed.reload}
        </Button>
      }
    />
  );
}
