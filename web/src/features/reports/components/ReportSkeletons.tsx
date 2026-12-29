import { Bone } from '../../../shared/components/ui/index.ts';
import './ReportOverview.css';
import './ReportSkeletons.css';

/** Lo que ocupa cada barra, de la más larga a la más corta. */
const BAR_WIDTHS = ['88%', '76%', '70%', '58%', '46%', '34%', '26%'];
/** Lo que ocupa el nombre de cada paso. */
const STEP_WIDTHS = ['58%', '72%', '50%'];

/** La silueta del reporte mientras se genera o llega. */
export function ReportSkeleton() {
  return (
    <div className="report-skeleton" aria-hidden="true">
      <div className="report-overview">
        <Bone shape="bone--ring" />
        <div className="report-skeleton__lines">
          <Bone width="150px" />
          <Bone width="130px" />
          <Bone width="140px" />
        </div>
        <div className="report-skeleton__lines">
          <Bone shape="bone--average" />
          <Bone width="190px" />
        </div>
      </div>
      <div className="report-skeleton__bars">
        {BAR_WIDTHS.map((width) => (
          <Bone key={width} width={width} />
        ))}
      </div>
    </div>
  );
}

/** La silueta de los pasos y los botones mientras llega el reporte. */
export function StepsSkeleton() {
  return (
    <div aria-hidden="true">
      <Bone shape="bone--side-heading" />
      <div className="steps-skeleton">
        {STEP_WIDTHS.map((width) => (
          <div key={width} className="steps-skeleton__step">
            <Bone shape="bone--mark" />
            <Bone width={width} />
          </div>
        ))}
      </div>
      <Bone shape="bone--action" />
    </div>
  );
}
