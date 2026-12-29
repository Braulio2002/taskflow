import type { ReactNode, SubmitEventHandler } from 'react';
import { Button } from '../../../shared/components/ui/index.ts';

interface Props {
  readonly onSubmit: SubmitEventHandler<HTMLFormElement>;
  readonly children: ReactNode;
  readonly submitText: string;
  readonly submittingText: string;
  readonly isBusy: boolean;
  readonly isLocked?: boolean;
  /** Un cambio que se ve en la pantalla y que el lector tiene que decir. */
  readonly status?: string | undefined;
}

/** `noValidate`: los errores los muestra cada campo, no el globo del navegador. */
export function AccessForm({ onSubmit, children, submitText, submittingText, isBusy, isLocked, status }: Props) {
  return (
    <form className="access__form" noValidate onSubmit={onSubmit}>
      {children}
      <p className="visually-hidden" role="status">
        {isBusy ? submittingText : status}
      </p>
      <Button type="submit" isBusy={isBusy} isDisabled={isLocked}>
        {isBusy ? submittingText : submitText}
      </Button>
    </form>
  );
}
