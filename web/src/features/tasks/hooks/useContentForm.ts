import { useRef, useState, type ChangeEvent } from 'react';
import { checkContent, NO_PROBLEMS } from '../model/task-content.ts';
import type { ContentProblems, TaskContent } from '../types/task.ts';

const FIELDS = ['title', 'description'] as const;

/**
 * Los dos textos de una tarea mientras se escriben, al crearla o al editarla. No usa la librería de formularios del
 * ingreso: para dos campos no hace falta, y con ella quien abre sus tareas descargaría más de lo permitido (NFR-05).
 * `beforeFocus` corre antes de llevar el foco al campo que hay que corregir.
 */
export function useContentForm(initial: TaskContent, beforeFocus?: () => void) {
  const [written, setWritten] = useState(initial);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const submitted = useRef<HTMLFormElement>(undefined);

  function write(field: keyof TaskContent, text: string): void {
    const next = { ...written, [field]: text };
    setWritten(next);
    // Un campo con error se vuelve a revisar mientras se corrige. Los demás no interrumpen hasta enviar.
    if (problems[field] !== undefined) setProblems({ ...problems, [field]: checkContent(next).problems[field] });
  }

  /** Lo que hay que corregir, lo haya encontrado la web o la API. El foco va al primer campo. */
  function showProblems(found: ContentProblems): void {
    setProblems(found);
    const first = FIELDS.find((field) => found[field] !== undefined);
    if (first === undefined) return;
    beforeFocus?.();
    const control = submitted.current?.elements.namedItem(first);
    if (control instanceof HTMLElement) control.focus();
  }

  const toField = (name: keyof TaskContent) => ({
    name,
    value: written[name],
    onChange: ({ currentTarget }: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
      write(name, currentTarget.value);
    },
  });

  return {
    problems,
    titleField: toField('title'),
    descriptionField: toField('description'),
    showProblems,
    /** Envía lo escrito tal como se guardará, o muestra lo que falta corregir. */
    submit: (form: HTMLFormElement, send: (content: TaskContent) => void): void => {
      submitted.current = form;
      const { content, problems: found } = checkContent(written);
      showProblems(found);
      if (found === NO_PROBLEMS) send(content);
    },
    reset: (): void => {
      setWritten(initial);
      setProblems(NO_PROBLEMS);
    },
  };
}
