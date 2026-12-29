import { useSearchParams } from 'react-router';
import { Banner, FailureBanner, PasswordField, TextField } from '../../../shared/components/ui/index.ts';
import { AccessForm } from '../components/AccessForm.tsx';
import { AccessScreen } from '../components/AccessScreen.tsx';
import { accountsPaths, readSignInSearch } from '../constants/accounts.paths.ts';
import { accountsTexts } from '../constants/accounts.texts.ts';
import { useSignInForm } from '../hooks/useSignInForm.ts';

const { signIn, fields, notices } = accountsTexts;

export function SignInPage() {
  const [search] = useSearchParams();
  const { emailField, passwordField, errors, failure, hasTried, ...state } = useSignInForm();
  // Explica por qué se llegó aquí. Después del primer intento ya no hace falta.
  const expiredNotice = readSignInSearch(search).isExpired && !hasTried && (
    <Banner tone="notice">{notices.expired}</Banner>
  );

  return (
    <AccessScreen
      title={signIn.title}
      notice={failure === undefined ? expiredNotice : <FailureBanner failure={failure} />}
      isNoticeAnnounced={!state.isCountingDown}
      other={{
        question: signIn.question,
        text: signIn.otherPage,
        to: { pathname: accountsPaths.register, search: search.toString() },
      }}
    >
      <AccessForm
        onSubmit={state.submit}
        submitText={signIn.submit}
        submittingText={signIn.submitting}
        isBusy={state.isBusy}
        isLocked={state.isLocked}
        status={state.status}
      >
        <TextField
          {...emailField}
          label={fields.email}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
        />
        <PasswordField
          {...passwordField}
          label={fields.password}
          autoComplete="current-password"
          error={errors.password?.message}
        />
      </AccessForm>
    </AccessScreen>
  );
}
