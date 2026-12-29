import { useState } from 'react';
import blockInProgress from '../../../assets/block-in-progress.webp';
import { MainPane, Message, PageTitle } from '../../../shared/components/ui/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { formatDay } from '../utils/format-day.ts';
import './TasksPage.css';

export function TasksPage() {
  const [today] = useState(() => new Date());

  return (
    <MainPane>
      <header className="page-header">
        <PageTitle className="page-header__title" tab={tasksTexts.name}>
          {formatDay(today)}
        </PageTitle>
      </header>
      <Message
        figure={{ image: blockInProgress, width: 260, height: 252 }}
        title={tasksTexts.empty.title}
        text={tasksTexts.empty.text}
      />
    </MainPane>
  );
}
