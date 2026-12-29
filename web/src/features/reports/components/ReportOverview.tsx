import { Ring } from '../../../shared/components/ui/index.ts';
import { formatDuration } from '../../../shared/time/format-duration.ts';
import { reportsTexts } from '../constants/reports.texts.ts';
import type { ReportResult } from '../types/report.ts';
import './ReportOverview.css';

const texts = reportsTexts.progress;

/** De más a menos avanzadas, en el anillo y en la leyenda. */
const PARTS = [
  { count: 'completed', tone: 'blue' },
  { count: 'inProgress', tone: 'blue-soft' },
  { count: 'pending', tone: 'track' },
] as const;

/** FR-14: cuántas tareas hay de cada estado y cuánto se tarda en promedio. */
export function ReportOverview({ result }: { readonly result: ReportResult }) {
  const { total, completed, averageMs } = result;
  const arcs = PARTS.map(({ count, tone }) => ({ tone, value: result[count] }));

  return (
    <section className="report-overview" aria-label={texts.title}>
      <div className="report-overview__ring">
        <Ring arcs={arcs} total={total} size={164} thickness={22} />
        <p className="report-overview__center">
          <b>{completed}</b> {texts.total(total)}
          <span className="visually-hidden"> {texts.ofTheTotal}</span>
        </p>
      </div>
      <dl className="report-overview__parts">
        {PARTS.map(({ count, tone }) => (
          <div key={count} className="report-overview__part">
            <dt>
              <span className={`report-overview__swatch report-overview__swatch--${tone}`} />
              {texts.counts[count]}
            </dt>
            <dd>{result[count]}</dd>
          </div>
        ))}
      </dl>
      <p className="report-overview__average">
        {averageMs === undefined ? (
          texts.noAverage
        ) : (
          <>
            <b>{formatDuration(averageMs)}</b> {texts.average}
          </>
        )}
      </p>
    </section>
  );
}
