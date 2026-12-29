import type { ContentProblems, TaskContent } from '../types/task.ts';
import { findDescriptionProblem, findTitleProblem, normalizeDescription, normalizeTitle } from './task-text.ts';

export const NO_PROBLEMS: ContentProblems = { title: undefined, description: undefined };

/** Lo escrito tal como se guardará y lo que falta corregir. Adelanta los errores que encontraría la API (BR-04). */
export function checkContent(written: TaskContent): { content: TaskContent; problems: ContentProblems } {
  const content = { title: normalizeTitle(written.title), description: normalizeDescription(written.description) };
  const title = findTitleProblem(content.title);
  const description = findDescriptionProblem(content.description);
  const isValid = title === undefined && description === undefined;
  return { content, problems: isValid ? NO_PROBLEMS : { title, description } };
}
