import { useSearchParams } from 'react-router';
import { FailureBanner, PasswordField, TextField } from '../../../shared/components/ui/index.ts';
import { AccessForm } from '../components/AccessForm.tsx';
import { AccessScreen } from '../components/AccessScreen.tsx';
import { accountsPaths } from '../constants/accounts.paths.ts';
import { accountsTexts } from '../constants/accounts.texts.ts';
import { useRegistrationForm } from '../hooks/useRegistrationForm.ts';

const { register, fields } = accountsTexts;

export function RegisterPage() {
  const [search] = useSearchParams();
  const { nameField, emailField, passwordField, errors, failure, isBusy, submit } = useRegistrationForm();

  return (
    <AccessScreen
      title={register.title}
      notice={failure !== undefined && <FailureBanner failure={failure} />}
      other={{
        question: register.question,
        text: register.otherPage,
        to: { pathname: accountsPaths.signIn, search: search.toString() },
      }}
    >
      <AccessForm onSubmit={submit} submitText={register.submit} submittingText={register.submitting} isBusy={isBusy}>
        <TextField {...nameField} label={fields.name} autoComplete="name" error={errors.name?.message} />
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
          autoComplete="new-password"
          hint={fields.passwordHint}
          error={errors.password?.message}
        />
      </AccessForm>
    </AccessScreen>
  );
}
