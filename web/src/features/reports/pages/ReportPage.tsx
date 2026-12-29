import { focusPageTitle } from '../../../shared/focus/page-focus.ts';
import { useLostFocus } from '../../../shared/hooks/useLostFocus.ts';
import { ReportMain } from '../components/ReportMain.tsx';
import { ReportNotice } from '../components/ReportNotice.tsx';
import { ReportSide } from '../components/ReportSide.tsx';
import { reportsTexts } from '../constants/reports.texts.ts';
import { useReportScreen } from '../hooks/useReportScreen.ts';
import './ReportPage.css';

const noPlace = (): void => undefined;

/** El último reporte con sus pasos al lado. En el celular, uno debajo del otro. */
export function ReportPage() {
  const screen = useReportScreen();
  const { isPending, failure } = screen.download;
  useLostFocus(noPlace, focusPageTitle);

  return (
    <div className="report">
      <ReportMain screen={screen} />
      <ReportSide screen={screen} />
      <ReportNotice screen={screen} />
      <p className="visually-hidden" role="status">
        {/* Al reintentar lo dice el aviso. */}
        {isPending && failure === null && reportsTexts.notices.downloading}
      </p>
    </div>
  );
}
