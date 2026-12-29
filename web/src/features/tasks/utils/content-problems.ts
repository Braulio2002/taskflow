import { ApiError } from '../../../shared/services/api-error.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import type { ContentProblems } from '../types/task.ts';

/** Lo que la API rechazó de lo escrito, o nada si falló por otra razón. */
export function findContentProblems(error: Error): ContentProblems | undefined {
  const fields = error instanceof ApiError ? error.fields : [];
  const codeOf = (name: keyof ContentProblems) => fields.find(({ field }) => field === name)?.code;
  const problems = { title: codeOf('title'), description: codeOf('description') };
  return problems.title === undefined && problems.description === undefined ? undefined : problems;
}

/** El texto de un código de error, lo haya encontrado la web o la API. */
export function describeTextProblem(code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  const known = Object.entries(tasksTexts.textProblems).find(([candidate]) => candidate === code);
  return known?.[1] ?? tasksTexts.unknownTextProblem;
}
