import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { NavigationType, useNavigationType } from 'react-router';
import { IconButton, MagnifyingGlassIcon, SpinnerIcon, XIcon } from '../../../shared/components/ui/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { TITLE_LIMITS } from '../model/task-text.ts';
import './SearchBox.css';

const { close, field } = tasksTexts.search;

/** Lo que se espera después de la última letra: así no se busca por cada una. */
const TYPING_PAUSE_MS = 300;

interface Props {
  /** Lo que ya se buscó. */
  readonly searched: string;
  readonly isUpdating: boolean;
  /** La abrió la persona, que ahora va a escribir. Si se llegó con un enlace, la página se lee desde el principio. */
  readonly takesFocus: boolean;
  readonly onSearch: (text: string) => void;
  readonly onClose: () => void;
}

export function SearchBox({ searched, isUpdating, takesFocus, onSearch, onClose }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useSearchText(searched, onSearch);

  useEffect(() => {
    if (takesFocus) input.current?.focus();
  }, [takesFocus]);

  return (
    <div className="search-box">
      <label className="visually-hidden" htmlFor={id}>
        {field}
      </label>
      {isUpdating ? <SpinnerIcon className="spin" /> : <MagnifyingGlassIcon />}
      <input
        ref={input}
        id={id}
        className="search-box__input"
        type="search"
        autoComplete="off"
        maxLength={TITLE_LIMITS.codePoints}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <IconButton label={close} onClick={onClose}>
        <XIcon />
      </IconButton>
    </div>
  );
}

/** Lo que dice el campo. Se busca al dejar de escribir, y al ir atrás o adelante dice lo que se buscaba ahí. */
function useSearchText(searched: string, onSearch: (text: string) => void) {
  const [text, setText] = useState(searched);
  const [addressed, setAddressed] = useState(searched);
  const search = useEffectEvent(onSearch);
  const navigationType = useNavigationType();

  if (searched !== addressed) {
    setAddressed(searched);
    // En los demás casos la mandó el propio campo, y la persona pudo seguir escribiendo.
    if (navigationType === NavigationType.Pop) setText(searched);
  }

  useEffect(() => {
    if (text === searched) return undefined;
    const timer = setTimeout(() => {
      search(text);
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text, searched]);

  return [text, setText] as const;
}
