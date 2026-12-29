import { useEffect, useEffectEvent, useRef } from 'react';
import { isFocusInForm } from '../../focus/page-focus.ts';

interface Props {
  readonly className?: string;
  readonly children: string;
  /** El nombre de la página en la pestaña, si no es el mismo título. */
  readonly tab?: string;
  /**
   * Cuándo recibe el foco. Con `always`, también en la primera página: lo que se esperaba ver no llegó. Con `never`, lo
   * recibe otro: al volver de una tarea, la persona sigue en la lista donde estaba.
   */
  readonly focus?: 'on-arrival' | 'always' | 'never';
  /** El `id` del texto que el lector dice después del título. */
  readonly describedBy?: string | undefined;
}

/** El de la página con la que se abrió TaskFlow. No recibe el foco: el lector de pantalla ya empieza por ahí. */
let firstHeading: HTMLHeadingElement | null = null;

/** El título de la página y el de la pestaña. Al llegar desde otra página recibe el foco, y el lector lo anuncia. */
export function PageTitle({ className, children, tab = children, focus = 'on-arrival', describedBy }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);

  const arrive = useEffectEvent(() => {
    firstHeading ??= heading.current;
    // El título también aparece porque la ventana cambió de ancho: quien llena un formulario sigue en él.
    if (focus === 'never' || isFocusInForm()) return;
    if (focus === 'always' || heading.current !== firstHeading) heading.current?.focus();
  });

  // Solo al llegar. Después la persona ya está en otra parte de la página, y no se le quita el foco.
  useEffect(() => {
    arrive();
  }, []);

  return (
    <>
      <title>{`${tab} | TaskFlow`}</title>
      <h1 ref={heading} tabIndex={-1} className={className} aria-describedby={describedBy}>
        {children}
      </h1>
    </>
  );
}
