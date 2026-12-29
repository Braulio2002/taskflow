import { useMutation } from '@tanstack/react-query';
import { use, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../shared/services/api-error.ts';
import { describeFailure } from '../../../shared/services/describe-failure.ts';
import { releaseFocus } from '../../../shared/focus/page-focus.ts';
import { TASK_STATUSES } from '../model/task-status.ts';
import { fetchTask, updateTask } from '../services/tasks.service.ts';
import type { Task, TaskContent } from '../types/task.ts';
import { findContentProblems } from '../utils/content-problems.ts';
import { taskEvents } from './taskEvents.ts';
import { useKeepTask } from './taskInUse.ts';
import { useContentForm } from './useContentForm.ts';
import { changesOf, useTaskCache } from './useTaskCache.ts';

type Outcome =
  { readonly kind: 'saved'; readonly task: Task } | { readonly kind: 'changed-meanwhile'; readonly latest: Task };

/** FR-09: si la tarea cambió en otro lugar, avisa sin tocar lo escrito, y guardar otra vez reemplaza lo nuevo. */
export function useTaskEditor(task: Task, onSaved: () => void) {
  const [opened] = useState(task);
  /** Lo que hay ahora, si alguien cambió el texto mientras se editaba. */
  const [latest, setLatest] = useState<Task>();
  const isOpen = useIsOpen();
  const report = use(taskEvents);
  const cache = useTaskCache();
  const form = useContentForm({ title: opened.title, description: opened.description }, releaseFocus);

  const { mutate, isPending, error } = useMutation({
    ...changesOf(task),
    mutationFn: (content: TaskContent) => save(latest ?? opened, content),
    onSuccess: async (outcome) => {
      if (outcome.kind === 'changed-meanwhile') {
        if (isOpen.current) setLatest(outcome.latest);
        else report({ kind: 'edit-failed', task });
        await cache.reload(task);
        return;
      }
      // En todas las listas: al guardar pudo verse que su estado también cambió, y ya no está en la que estaba.
      await cache.refresh(TASK_STATUSES);
      await cache.store(outcome.task);
      report({ kind: 'edited', task: outcome.task });
      onSaved();
    },
    onError: async (failure) => {
      if (failure instanceof ApiError && failure.is('TASK_NOT_FOUND')) {
        await cache.refresh(TASK_STATUSES);
        report({ kind: 'missing', task });
        return;
      }
      if (!isOpen.current) {
        report({ kind: 'edit-failed', task });
        return;
      }
      const problems = findContentProblems(failure);
      if (problems !== undefined) form.showProblems(problems);
    },
  });

  return {
    form,
    failure: error === null || findContentProblems(error) !== undefined ? undefined : describeFailure(error),
    conflict: latest && { newTitle: latest.title === opened.title ? undefined : latest.title },
    isBusy: isPending,
    submit: (element: HTMLFormElement) => {
      if (!cache.isBusy(task.id)) form.submit(element, mutate);
    },
  };
}

/**
 * Con el editor abierto la página no pasa a otra tarea por su cuenta. La persona sí puede elegir otra mientras se guarda,
 * y lo que falle después ya no se vería en el formulario.
 */
function useIsOpen() {
  const isOpen = useRef(true);
  useKeepTask();
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  return isOpen;
}

const hasSameText = (one: TaskContent, other: TaskContent): boolean =>
  one.title === other.title && one.description === other.description;

/** Guarda sobre la versión que la persona conoce. Si hay otra, solo sigue cuando no se pierde el texto de nadie. */
async function save(known: Task, content: TaskContent): Promise<Outcome> {
  try {
    return { kind: 'saved', task: await updateTask(known.id, known.version, content) };
  } catch (error) {
    if (!(error instanceof ApiError && error.is('TASK_CHANGED_MEANWHILE'))) throw error;
  }
  const latest = await fetchTask(known.id);
  // Cambió su estado y no su texto, o ya tiene este mismo texto porque la respuesta anterior se perdió.
  if (hasSameText(latest, known) || hasSameText(latest, content)) return save(latest, content);
  return { kind: 'changed-meanwhile', latest };
}
