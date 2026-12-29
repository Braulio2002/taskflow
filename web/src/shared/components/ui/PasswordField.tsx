import { useState } from 'react';
import { sharedTexts } from '../../constants/shared.texts.ts';
import { EyeIcon, EyeSlashIcon } from './icons.ts';
import { TextField, type TextFieldProps } from './TextField.tsx';

/** Una contraseña que se puede mostrar para revisarla. */
export function PasswordField(props: Readonly<Omit<TextFieldProps, 'type'>>) {
  const [isVisible, setIsVisible] = useState(false);
  const revealButton = (
    <button
      type="button"
      className="field__reveal"
      aria-label={isVisible ? sharedTexts.hidePassword : sharedTexts.showPassword}
      onClick={() => {
        setIsVisible(!isVisible);
      }}
    >
      {isVisible ? <EyeSlashIcon /> : <EyeIcon />}
    </button>
  );
  return (
    <TextField
      {...props}
      type={isVisible ? 'text' : 'password'}
      variant="password"
      action={revealButton}
      autoCapitalize="none"
      spellCheck={false}
    />
  );
}
