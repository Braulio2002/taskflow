import { accountsTexts } from '../constants/accounts.texts.ts';
import { countCharacters, PASSWORD_MIN_LENGTH } from '../model/password.rules.ts';

const { fieldProblems, passwordTooShort, unknownFieldProblem } = accountsTexts;

/** El texto de un código de error, lo haya encontrado la web o la API. */
export function describeFieldProblem(code: string, value: string): string {
  if (code === 'PASSWORD_TOO_SHORT') return passwordTooShort(PASSWORD_MIN_LENGTH - countCharacters(value));
  return Object.entries(fieldProblems).find(([known]) => known === code)?.[1] ?? unknownFieldProblem;
}
