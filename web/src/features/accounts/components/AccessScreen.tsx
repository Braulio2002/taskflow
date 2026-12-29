import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import city from '../../../assets/city.webp';
import { Brand, MainPane, PageTitle, WindowFrame } from '../../../shared/components/ui/index.ts';
import { accountsTexts } from '../constants/accounts.texts.ts';
import './AccessScreen.css';

interface Props {
  readonly title: string;
  readonly notice: ReactNode;
  /** Si el lector de pantalla lo dice apenas cambia. */
  readonly isNoticeAnnounced?: boolean;
  readonly children: ReactNode;
  /** El enlace a la otra pantalla de acceso. */
  readonly other: { readonly question: string; readonly text: string; readonly to: To };
}

/** Lo que comparten el ingreso y el registro. */
export function AccessScreen({ title, notice, isNoticeAnnounced = true, children, other }: Props) {
  return (
    <WindowFrame layout="access">
      <MainPane>
        <Brand />
        <div className="access">
          <PageTitle className="access__title">{title}</PageTitle>
          <div className="access__notice" role={isNoticeAnnounced ? 'alert' : undefined}>
            {notice}
          </div>
          {children}
          <p className="access__other">
            {other.question} <Link to={other.to}>{other.text}</Link>
          </p>
        </div>
      </MainPane>
      <aside className="access__aside">
        <figure className="access__city">
          {/* En el celular no se muestra, y con «lazy» tampoco se descarga. */}
          <img src={city} width={1246} height={1071} alt={accountsTexts.cityAlt} loading="lazy" />
          <figcaption>{accountsTexts.cityCaption}</figcaption>
        </figure>
      </aside>
    </WindowFrame>
  );
}
