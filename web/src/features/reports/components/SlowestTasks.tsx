import { formatDuration } from '../../../shared/time/format-duration.ts';
import { reportsTexts } from '../constants/reports.texts.ts';
import { toShare } from '../model/share.ts';
import type { ReportResult } from '../types/report.ts';
import './SlowestTasks.css';

const texts = reportsTexts.slowest;

/** Con un decimal alcanza: la barra más larga no llega a medir mil píxeles. */
const toWidth = (share: number): string => `${share.toFixed(1)}%`;

/** Cuánto tardó cada tarea, comparada con la que más tardó y con el promedio (BR-05). */
export function SlowestTasks({ result: { completed, averageMs, slowest } }: { readonly result: ReportResult }) {
  const largest = slowest[0]?.resolutionMs;
  if (largest === undefined || averageMs === undefined) return null;
  const average = toWidth(toShare(averageMs, largest));

  return (
    <section className="slowest-tasks">
      <header className="slowest-tasks__header">
        <h2 className="slowest-tasks__title">{completed > slowest.length ? texts.some(slowest.length) : texts.all}</h2>
        <p>{texts.averageLine}</p>
      </header>
      <ul>
        {slowest.map(({ id, title, resolutionMs }) => (
          <li key={id} className="slowest-tasks__task">
            <span className="slowest-tasks__name">{title}</span>
            <span className="slowest-tasks__scale">
              <span className="slowest-tasks__bar" style={{ width: toWidth(toShare(resolutionMs, largest)) }} />
              <span className="slowest-tasks__average" style={{ left: average }} />
            </span>
            <b className="slowest-tasks__time">{formatDuration(resolutionMs)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
