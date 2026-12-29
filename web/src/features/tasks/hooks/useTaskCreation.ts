import { useMutation, useQueryClient } from '@tanstack/react-query';
import { use, useRef, useState } from 'react';
import { ApiError } from '../../../shared/services/api-error.ts';
import { describeFailure, type FailureDescription } from '../../../shared/services/describe-failure.ts';
import { taskKeys } from '../constants/task.query-keys.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { createTask } from '../services/tasks.service.ts';
import type { ContentProblems, Task, TaskContent } from '../types/task.ts';
import { describeTextProblem, findContentProblems } from '../utils/content-problems.ts';
import { taskEvents } from './taskEvents.ts';
import { useContentForm } from './useContentForm.ts';
import { useTaskAddress } from './useTaskAddress.ts';
import { useTaskCache } from './useTaskCache.ts';

interface Submission {
  readonly content: TaskContent;
  readonly key: string;
}

const BLANK: TaskContent = { title: '', description: '' };

/** FR-05: lo escrito se queda hasta que la tarea exista, aunque falle el envío o se vaya a ver otra tarea. */
export function useTaskCreation() {
  const report = use(taskEvents);
  const [isOpen, setIsOpen] = useState(false);
  const cache = useTaskCache();
  const form = useContentForm(BLANK);
  const { send, isPending, error, reset } = useSubmission({
    onRejected: form.showProblems,
    onCreated: async (task, from) => {
      await cache.refresh([task.status]);
      await cache.store(task);
      close();
      report({ kind: 'created', task, from });
    },
  });

  function close(): void {
    form.reset();
    setIsOpen(false);
  }

  const { problems, titleField, descriptionField } = form;
  return {
    isOpen,
    isBusy: isPending,
    titleField,
    descriptionField,
    isTitleInvalid: problems.title !== undefined,
    isDescriptionInvalid: problems.description !== undefined,
    problem: describeProblem(problems.title ?? problems.description, error),
    open: () => {
      setIsOpen(true);
    },
    /** Al salir de la barra. Con algo escrito sigue abierta. */
    leave: () => {
      const isBlank = titleField.value === '' && descriptionField.value === '';
      if (!isBlank || isPending) return;
      reset();
      close();
    },
    submit: (element: HTMLFormElement) => {
      form.submit(element, send);
    },
  };
}

interface SubmissionOptions {
  readonly onRejected: (problems: ContentProblems) => void;
  readonly onCreated: (task: Task, from: string) => Promise<void>;
}

function useSubmission({ onRejected, onCreated }: SubmissionOptions) {
  const last = useRef<Submission>(undefined);
  const queryClient = useQueryClient();
  const { address } = useTaskAddress();
  const { mutate, isPending, error, reset } = useMutation({
    mutationKey: taskKeys.creation,
    mutationFn: ({ content, key }: Submission & { readonly from: string }) => createTask(content, key),
    onSuccess: async (task, { from }) => {
      last.current = undefined;
      await onCreated(task, from);
    },
    onError: (failure) => {
      if (isRejected(failure)) last.current = undefined;
      const problems = findContentProblems(failure);
      if (problems !== undefined) onRejected(problems);
    },
  });

  function send(content: TaskContent): void {
    // Se pregunta por el envío en curso y no por lo que se ve: entre dos Enter seguidos la pantalla no llega a cambiar.
    if (queryClient.isMutating({ mutationKey: taskKeys.creation }) > 0) return;
    last.current = toSubmission(content, last.current);
    mutate({ ...last.current, from: address });
  }

  return { send, isPending, error, reset };
}

/** La clave nace con lo escrito: reintentar el mismo envío la repite, y otro texto es otra tarea. */
function toSubmission(content: TaskContent, last: Submission | undefined): Submission {
  const isRetry = last?.content.title === content.title && last.content.description === content.description;
  return isRetry ? last : { content, key: crypto.randomUUID() };
}

/**
 * La API leyó el envío y contestó que no: su clave ya no sirve. Si la respuesta se perdió, o si ni lo leyó por exceso de
 * solicitudes, la tarea puede existir desde un intento anterior, y otra clave la duplicaría.
 */
function isRejected(error: Error): boolean {
  if (!(error instanceof ApiError) || error.failure.kind !== 'problem') return false;
  return !error.isTemporary && !error.is('TOO_MANY_REQUESTS');
}

function describeProblem(code: string | undefined, error: Error | null): FailureDescription | undefined {
  const { creation } = tasksTexts;
  const text = code === 'TITLE_REQUIRED' ? creation.titleRequired : describeTextProblem(code);
  if (text !== undefined) return { text };
  // Un campo que se corrigió ya no tiene error, aunque el último envío haya fallado por él.
  if (error === null || findContentProblems(error) !== undefined) return undefined;
  const failure = describeFailure(error);
  if (!(error instanceof ApiError)) return failure;
  if (error.is('TASK_ALREADY_DELETED')) return { text: creation.alreadyDeleted };
  if (error.is('TASK_LIMIT_REACHED')) return { text: creation.limitReached };
  return error.isTemporary ? { ...failure, text: creation.failed } : failure;
}
