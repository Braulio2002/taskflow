import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { ApiError } from '../../../shared/services/api-error.ts';
import { describeFailure, type FailureDescription } from '../../../shared/services/describe-failure.ts';
import { accountsTexts } from '../constants/accounts.texts.ts';
import { registrationSchema, type Registration } from '../schemas/access-forms.schema.ts';
import { registerUser } from '../services/accounts.service.ts';
import { sessionStore } from '../store/session.store.ts';
import { describeFieldProblem } from '../utils/describe-field-problem.ts';
import { releaseFocus } from '../../../shared/focus/page-focus.ts';

const FIELDS = ['name', 'email', 'password'] as const satisfies readonly (keyof Registration)[];

/** FR-01: cada campo muestra su error, lo encuentre la web o la API. */
export function useRegistrationForm() {
  const form = useForm({
    resolver: zodResolver(registrationSchema),
    defaultValues: { name: '', email: '', password: '' },
  });
  const mutation = useMutation({
    mutationFn: registerUser,
    onSuccess: (session) => {
      sessionStore.open(session);
    },
    onError: (error, registration) => {
      const [first, ...others] = findFieldProblems(error);
      for (const { field, code } of others) {
        form.setError(field, { message: describeFieldProblem(code, registration[field]) });
      }
      if (first === undefined) return;
      const message = describeFieldProblem(first.code, registration[first.field]);
      releaseFocus();
      form.setError(first.field, { message }, { shouldFocus: true });
    },
  });

  return {
    nameField: form.register('name'),
    emailField: form.register('email'),
    passwordField: form.register('password'),
    errors: form.formState.errors,
    failure: mutation.error === null ? undefined : describeRegistrationFailure(mutation.error),
    isBusy: mutation.isPending || mutation.isSuccess,
    submit: form.handleSubmit((registration) => {
      mutation.mutate(registration);
    }, releaseFocus),
  };
}

/** En el orden en que se ven, para llevar el foco al primero. */
function findFieldProblems(error: Error) {
  const problems = error instanceof ApiError ? error.fields : [];
  return FIELDS.flatMap((field) => {
    const problem = problems.find((candidate) => candidate.field === field);
    return problem === undefined ? [] : [{ field, code: problem.code }];
  });
}

function describeRegistrationFailure(error: Error): FailureDescription | undefined {
  if (findFieldProblems(error).length > 0) return undefined;
  if (error instanceof ApiError && error.is('EMAIL_ALREADY_REGISTERED')) {
    return { text: accountsTexts.notices.emailAlreadyRegistered };
  }
  return describeFailure(error);
}
