import type { ReactNode } from 'react';
import './MainPane.css';

/** El contenido principal de una página, que se desplaza dentro de la ventana. */
export function MainPane({ children }: { readonly children: ReactNode }) {
  return (
    <main className="pane">
      <Scroll>{children}</Scroll>
    </main>
  );
}

interface SideProps {
  readonly label: string;
  /** Si en la ventana no cabe nada más, y entonces es el contenido principal. */
  readonly isAlone: boolean;
  readonly children: ReactNode;
}

/**
 * Lo que acompaña al contenido principal, a su derecha y con su propio desplazamiento. Es el mismo elemento en los dos
 * casos: entre `aside` y `main`, React lo haría de nuevo al girar una tableta, y se perdería lo que se escribe dentro.
 */
export function SidePane({ label, isAlone, children }: SideProps) {
  return (
    <section
      className={isAlone ? 'pane' : 'pane pane--side'}
      role={isAlone ? 'main' : 'complementary'}
      aria-label={isAlone ? undefined : label}
    >
      <Scroll>{children}</Scroll>
    </section>
  );
}

function Scroll({ children }: { readonly children: ReactNode }) {
  return (
    <div className="pane__scroll">
      <div className="pane__content">{children}</div>
    </div>
  );
}
