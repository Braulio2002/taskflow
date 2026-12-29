import type { ReactNode } from 'react';
import { sharedTexts } from '../../constants/shared.texts.ts';
import type { FailureDescription } from '../../services/describe-failure.ts';
import './Banner.css';
import { ClockIcon, WarningCircleIcon } from './icons.ts';

interface Props {
  readonly tone: 'notice' | 'error';
  readonly children: ReactNode;
}

/** Un aviso fijo dentro de una pantalla. */
export function Banner({ tone, children }: Props) {
  return (
    <div className={`banner banner--${tone}`}>
      {tone === 'error' ? <WarningCircleIcon /> : <ClockIcon />}
      <p>{children}</p>
    </div>
  );
}

export function FailureBanner({ failure }: { readonly failure: FailureDescription }) {
  return (
    <Banner tone="error">
      {failure.text}
      {failure.errorCode !== undefined && (
        <span className="banner__code">{sharedTexts.errorCode(failure.errorCode)}</span>
      )}
    </Banner>
  );
}
