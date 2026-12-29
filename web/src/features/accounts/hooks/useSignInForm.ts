import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useCountdown } from '../../../shared/hooks/useCountdown.ts';
import { ApiError } from '../../../shared/services/api-error.ts';
import { describeFailure, type FailureDescription } from '../../../shared/services/describe-failure.ts';
import { accountsTexts } from '../constants/accounts.texts.ts';
import { signInSchema } from '../schemas/access-forms.schema.ts';
import { signIn } from '../services/accounts.service.ts';
import { sessionStore } from '../store/session.store.ts';
import { releaseFocus } from '../../../shared/focus/page-focus.ts';

const { notices } = accountsTexts;

/** FR-02 y FR-03: el ingreso conserva el correo escrito y dice cuánto falta para volver a probar. */
export function useSignInForm() {
  const form = useForm({ resolver: zodResolver(signInSchema), defaultValues: { email: '', password: '' } });
  const lock = useCountdown();
  const mutation = useMutation({
    mutationFn: signIn,
    onSuccess: (session) => {
      sessionStore.open(session);
    },
    onError: (error) => {
      form.resetField('password');
      if (isTooManyAttempts(error)) lock.start(error.retryAfterSeconds);
      else form.setFocus('password');
    },
  });

  const isLocked = lock.secondsLeft > 0;
  const hasLockEnded = !isLocked && mutation.error !== null && isTooManyAttempts(mutation.error);

  // Pasó un minuto y el texto cambia solo. Se ve, pero el lector no tiene que interrumpir otra vez para decirlo.
  const isCountingDown =
    isLocked &&
    mutation.error !== null &&
    isTooManyAttempts(mutation.error) &&
    toMinutes(lock.secondsLeft) < toMinutes(mutation.error.retryAfterSeconds);

  return {
    // El límite es de cada correo. Al cambiarlo se puede probar otra vez, y la API decide.
    emailField: form.register('email', { onChange: lock.stop }),
    passwordField: form.register('password'),
    errors: form.formState.errors,
    failure: mutation.error === null ? undefined : describeSignInFailure(mutation.error, lock.secondsLeft),
    isLocked,
    isCountingDown,
    hasTried: !mutation.isIdle,
    status: hasLockEnded ? notices.canTryAgain : undefined,
    // Después de ingresar sigue ocupado: falta un momento para que aparezca la página siguiente.
    isBusy: mutation.isPending || mutation.isSuccess,
    submit: form.handleSubmit((credentials) => {
      mutation.mutate(credentials);
    }, releaseFocus),
  };
}

/** Hacia arriba: decir menos haría volver antes de tiempo. */
function toMinutes(seconds: number): number {
  return Math.ceil(seconds / 60);
}

function isTooManyAttempts(error: Error): error is ApiError {
  return error instanceof ApiError && error.is('TOO_MANY_ATTEMPTS');
}

function describeSignInFailure(error: Error, secondsLeft: number): FailureDescription | undefined {
  if (isTooManyAttempts(error)) {
    return secondsLeft > 0 ? { text: notices.tooManyAttempts(toMinutes(secondsLeft)) } : undefined;
  }
  if (error instanceof ApiError && error.is('INVALID_CREDENTIALS')) return { text: notices.invalidCredentials };
  return describeFailure(error);
}
