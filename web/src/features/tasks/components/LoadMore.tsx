import { Banner, Button } from '../../../shared/components/ui/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import './LoadMore.css';

const { more } = tasksTexts;

interface Props {
  readonly isLoading: boolean;
  /** La lista se está poniendo al día. Pedir más lo cancelaría, y quedaría lo de antes. */
  readonly isWaiting: boolean;
  readonly hasFailed: boolean;
  readonly onLoad: () => void;
}

/** Al final de una lista que sigue: trae las tareas más antiguas. */
export function LoadMore({ isLoading, isWaiting, hasFailed, onLoad }: Props) {
  const text = hasFailed ? more.retry : more.load;
  return (
    <div className="load-more">
      {/* Existe antes que el error: así los lectores de pantalla lo leen al aparecer. */}
      <div role="alert">{hasFailed && !isLoading && <Banner tone="error">{more.failed}</Banner>}</div>
      <Button variant="light" isBusy={isLoading} isDisabled={isWaiting} onClick={onLoad}>
        {isLoading ? more.loading : text}
      </Button>
    </div>
  );
}
