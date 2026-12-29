import { useId } from 'react';
import { SignOutIcon, SpinnerIcon } from '../../../shared/components/ui/index.ts';
import { useDisclosure } from '../../../shared/hooks/useDisclosure.ts';
import { accountsTexts } from '../constants/accounts.texts.ts';
import { toInitials } from '../model/initials.ts';
import type { User } from '../types/user.ts';
import './AccountMenu.css';

interface Props {
  readonly user: User;
  readonly onSignOut: () => void;
  readonly isSigningOut: boolean;
}

export function AccountMenu({ user, onSignOut, isSigningOut }: Props) {
  const panelId = useId();
  const { isOpen, container, trigger, toggle } = useDisclosure();
  const [mailbox, domain] = user.email.split('@');

  return (
    <div className="account" ref={container}>
      <button
        type="button"
        ref={trigger}
        className="account__button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={toggle}
      >
        <span className="account__initials">{toInitials(user.name)}</span>
        <span className="account__name">
          <span className="visually-hidden">{accountsTexts.accountOf}</span> {user.name}
        </span>
      </button>
      {isOpen && (
        <div className="account__panel" id={panelId}>
          {/* Si no entra en un renglón, se parte después de la arroba. */}
          <p className="account__email">
            {mailbox}@<wbr />
            {domain}
          </p>
          <button
            type="button"
            className="account__sign-out"
            aria-disabled={isSigningOut}
            onClick={isSigningOut ? undefined : onSignOut}
          >
            {isSigningOut ? <SpinnerIcon className="spin" /> : <SignOutIcon />}
            {isSigningOut ? accountsTexts.signingOut : accountsTexts.signOut}
          </button>
        </div>
      )}
    </div>
  );
}
