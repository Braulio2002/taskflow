import { ButtonLink, CompassIcon, MainPane, Message } from '../../shared/components/ui/index.ts';
import { TASKS_PATH } from '../../features/tasks/index.ts';
import { appTexts } from '../constants/app.texts.ts';

const { title, text, goHome } = appTexts.notFound;

export function NotFoundPage() {
  return (
    <MainPane>
      <Message
        isPage
        figure={{ icon: <CompassIcon /> }}
        title={title}
        text={text}
        action={<ButtonLink to={TASKS_PATH}>{goHome}</ButtonLink>}
      />
    </MainPane>
  );
}
