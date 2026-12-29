import { useState } from 'react';
import { IconButton, MagnifyingGlassIcon, PageTitle } from '../../../shared/components/ui/index.ts';
import { useReturnFocus } from '../../../shared/hooks/useReturnFocus.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { formatDay } from '../utils/format-day.ts';
import './ListHeader.css';
import { SearchBox } from './SearchBox.tsx';

interface Props {
  readonly today: Date;
  /** Lo que se busca. Sin definir, la búsqueda está cerrada. */
  readonly search: string | undefined;
  readonly isUpdating: boolean;
  /** Se vuelve de ver una tarea: el foco va a su fila y no al título. */
  readonly isReturning: boolean;
  readonly onSearch: (text: string | undefined) => void;
}

/** El día y la búsqueda, que ocupa su lugar al abrirse. */
export function ListHeader({ today, search, isUpdating, isReturning, onSearch }: Props) {
  const isSearching = search !== undefined;
  const openButton = useReturnFocus(isSearching);
  const [hasOpenedSearch, setHasOpenedSearch] = useState(false);

  return (
    <header className="list-header">
      <PageTitle
        className={isSearching ? 'visually-hidden' : 'list-header__title'}
        tab={tasksTexts.name}
        focus={isReturning ? 'never' : 'on-arrival'}
      >
        {isSearching ? tasksTexts.search.open : formatDay(today)}
      </PageTitle>
      {isSearching ? (
        <SearchBox
          searched={search}
          isUpdating={isUpdating}
          takesFocus={hasOpenedSearch}
          onSearch={onSearch}
          onClose={() => {
            onSearch(undefined);
          }}
        />
      ) : (
        <IconButton
          ref={openButton}
          label={tasksTexts.search.open}
          onClick={() => {
            setHasOpenedSearch(true);
            onSearch('');
          }}
        >
          <MagnifyingGlassIcon />
        </IconButton>
      )}
    </header>
  );
}
