import type { MouseEvent } from 'react';
import { Link } from 'react-router';
import { Ring } from '../../../shared/components/ui/index.ts';
import { REPORT_PATH, useReportRequest } from '../../reports/index.ts';
import { tasksTexts } from '../constants/tasks.texts.ts';
import { progressPercent } from '../model/task-time.ts';
import type { TaskSummary } from '../types/task.ts';
import './CompletedSummary.css';

/** Cuántas tareas se completaron, de todas las que hay, y cómo pedir el reporte que lo cuenta mejor. */
export function CompletedSummary({ summary: { total, counts } }: { readonly summary: TaskSummary }) {
  const { start } = useReportRequest();
  const arcs = [{ tone: 'blue', value: progressPercent(counts.completed, total) }] as const;
  return (
    <div className="completed-summary">
      <Ring arcs={arcs} total={100} size={58} thickness={8} />
      <div className="completed-summary__lines">
        <p className="completed-summary__text">{tasksTexts.progress(counts.completed, total)}</p>
        {/* Se pide al salir: al llegar a su página ya está en marcha. */}
        <Link
          className="completed-summary__report"
          to={REPORT_PATH}
          onClick={(event) => {
            if (!opensElsewhere(event)) start();
          }}
        >
          {tasksTexts.generateReport}
        </Link>
      </div>
    </div>
  );
}

/** Con una de estas teclas el navegador abre el enlace en otro lado, y aquí no pasa nada. */
const opensElsewhere = ({ ctrlKey, metaKey, shiftKey, altKey }: MouseEvent): boolean =>
  ctrlKey || metaKey || shiftKey || altKey;
