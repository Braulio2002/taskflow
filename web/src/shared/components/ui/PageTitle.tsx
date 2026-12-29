import { useEffect, useRef } from 'react';

interface Props {
  readonly className?: string;
  readonly children: string;
  /** El nombre de la página en la pestaña, si no es el mismo título. */
  readonly tab?: string;
  /** Recibe el foco también en la primera página: lo que se esperaba ver no llegó. */
  readonly takesFocus?: boolean;
  /** El `id` del texto que el lector dice después del título. */
  readonly describedBy?: string | undefined;
}

/** El de la página con la que se abrió TaskFlow. No recibe el foco: el lector de pantalla ya empieza por ahí. */
let firstHeading: HTMLHeadingElement | null = null;

/** El título de la página y el de la pestaña. Al llegar desde otra página recibe el foco, y el lector lo anuncia. */
export function PageTitle({ className, children, tab = children, takesFocus = false, describedBy }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    firstHeading ??= heading.current;
    if (takesFocus || heading.current !== firstHeading) heading.current?.focus();
  }, [takesFocus]);

  return (
    <>
      <title>{`${tab} | TaskFlow`}</title>
      <h1 ref={heading} tabIndex={-1} className={className} aria-describedby={describedBy}>
        {children}
      </h1>
    </>
  );
}
