import { TASKS_PATH } from '../../features/tasks/index.ts';
import { NotFoundPane } from '../../shared/components/ui/index.ts';

export function NotFoundPage() {
  return <NotFoundPane homePath={TASKS_PATH} />;
}
