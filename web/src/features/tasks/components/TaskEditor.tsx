import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Banner, Button, FailureBanner, TextAreaField } from '../../../shared/components/ui/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { useTaskEditor } from '../hooks/useTaskEditor.ts';
import type { Task } from '../types/task.ts';
import { describeTextProblem } from '../utils/content-problems.ts';
import './TaskEditor.css';

const { editor, saving } = tasksTexts;

interface Props {
  readonly task: Task;
  readonly onClose: () => void;
}

export function TaskEditor({ task, onClose }: Props) {
  const { form, failure, conflict, isBusy, submit } = useTaskEditor(task, onClose);
  const title = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <form
      className="task-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit(event.currentTarget);
      }}
    >
      {/* Existe antes que los errores: así los lectores de pantalla los leen al aparecer. */}
      <div role="alert">
        {!isBusy && failure !== undefined && <FailureBanner failure={failure} />}
        {!isBusy && failure === undefined && conflict !== undefined && <Conflict {...conflict} />}
      </div>
      <div className="task-editor__fields">
        <TextAreaField
          label={editor.fields.title}
          rows={1}
          readOnly={isBusy}
          error={describeTextProblem(form.problems.title)}
          {...form.titleField}
          ref={title}
          onKeyDown={submitOnEnter}
        />
        <TextAreaField
          label={editor.fields.description}
          remark={editor.optional}
          rows={5}
          readOnly={isBusy}
          error={describeTextProblem(form.problems.description)}
          {...form.descriptionField}
        />
        <Button type="submit" isBusy={isBusy}>
          {isBusy ? saving : editor.submit}
        </Button>
        <Button variant="light" isDisabled={isBusy} onClick={onClose}>
          {editor.cancel}
        </Button>
      </div>
    </form>
  );
}

function Conflict({ newTitle }: { readonly newTitle: string | undefined }) {
  return (
    <Banner tone="error">
      {editor.changedMeanwhile}
      {newTitle !== undefined && ` ${editor.renamedMeanwhile(newTitle)}`}
    </Banner>
  );
}

/** El título es un solo renglón, aunque se vea en varios. Mientras se compone una letra, Enter es del teclado. */
function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}
