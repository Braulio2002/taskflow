import blockCompleted from '../../../assets/block-completed.webp';
import {
  ArrowClockwiseIcon,
  Banner,
  Button,
  ButtonLink,
  ChartBarIcon,
  MainPane,
  Message,
  PageTitle,
  WifiSlashIcon,
} from '../../../shared/components/ui/index.ts';
import { useNow } from '../../../shared/hooks/useNow.ts';
import { describeFailure } from '../../../shared/services/describe-failure.ts';
import { toErrorCode } from '../../../shared/services/error-code.ts';
import { formatMoment } from '../../../shared/time/format-moment.ts';
import { reportsTexts } from '../constants/reports.texts.ts';
import type { useReportScreen } from '../hooks/useReportScreen.ts';
import type { ReportScene } from '../model/report-scene.ts';
import './ReportMain.css';
import { ReportOverview } from './ReportOverview.tsx';
import { ReportSkeleton } from './ReportSkeletons.tsx';
import { SlowestTasks } from './SlowestTasks.tsx';

const { actions, failed, loadFailed, none, noTasks } = reportsTexts;
const BLOCK = { image: blockCompleted, width: 250, height: 260 };

interface Props {
  readonly screen: ReturnType<typeof useReportScreen>;
}

/** El título y el reporte, en cualquiera de sus estados (FR-18). */
export function ReportMain({ screen }: Props) {
  const { scene } = screen;
  const now = useNow();
  return (
    <MainPane>
      <header className="report-header">
        <PageTitle className="pane__title">{reportsTexts.name}</PageTitle>
        {/* La hora del pedido: lo que se cuenta es como estaban las tareas en ese momento. */}
        {scene.kind === 'ready' && (
          <p className="report-header__moment">{formatMoment(scene.report.requestedAt, now)}</p>
        )}
      </header>
      {/* Existe antes que lo que dice: así los lectores de pantalla lo leen al aparecer. */}
      <div className="report-status" role="status">
        <ReportStatus screen={screen} />
      </div>
      <ReportContent screen={screen} />
    </MainPane>
  );
}

/** Lo que solo oye quien no ve la pantalla. */
const ANNOUNCEMENTS: Readonly<Record<Exclude<ReportScene['kind'], 'generating'>, string | undefined>> = {
  loading: reportsTexts.loading,
  'load-failed': loadFailed.title,
  none: undefined,
  'no-tasks': noTasks.title,
  ready: reportsTexts.isReady,
  failed: failed.title,
};

/** En qué está el reporte. */
function ReportStatus({ screen }: Props) {
  const { scene } = screen;
  if (scene.kind === 'generating') return <p className="report-wait">{reportsTexts.generating}</p>;
  return (
    <>
      <span className="visually-hidden">{announcementOf(screen)}</span>
      {scene.kind === 'ready' && scene.report.changedTasks > 0 && (
        <Banner tone="notice">{reportsTexts.outdated(scene.report.changedTasks)}</Banner>
      )}
    </>
  );
}

/** Lo que ya estaba al llegar se lee en la página. Solo se anuncia lo que cambió después. */
function announcementOf({ scene, hasChanged, latest }: Props['screen']): string | undefined {
  if (scene.kind === 'generating') return undefined;
  if (scene.kind === 'load-failed' && latest.isFetching) return ANNOUNCEMENTS.loading;
  const isNews = hasChanged || scene.kind === 'loading' || scene.kind === 'load-failed';
  return isNews ? ANNOUNCEMENTS[scene.kind] : undefined;
}

function ReportContent({ screen }: Props) {
  const { scene } = screen;
  switch (scene.kind) {
    case 'loading':
    case 'generating':
      return <ReportSkeleton />;
    case 'load-failed':
      return <LoadFailure screen={screen} />;
    case 'none':
      return <FirstTime screen={screen} />;
    case 'no-tasks':
      return (
        <Message
          figure={BLOCK}
          title={noTasks.title}
          text={noTasks.text}
          action={<ButtonLink to="/">{noTasks.goToTasks}</ButtonLink>}
        />
      );
    case 'ready':
      return (
        <>
          <ReportOverview result={scene.report.result} />
          <SlowestTasks result={scene.report.result} />
        </>
      );
    case 'failed':
      return (
        <Message
          figure={{ icon: <ChartBarIcon /> }}
          title={failed.title}
          text={failed.text[scene.report.failureCode]}
          errorCode={toErrorCode(scene.report.correlationId)}
        />
      );
  }
}

function FirstTime({ screen: { request, generate } }: Props) {
  return (
    <Message
      figure={BLOCK}
      title={none.title}
      text={none.text}
      action={
        <Button isBusy={request.isPending} onClick={generate}>
          {request.isPending ? actions.generating : actions.generateFirst}
        </Button>
      }
    />
  );
}

function LoadFailure({ screen: { latest } }: Props) {
  return (
    <Message
      figure={{ icon: <WifiSlashIcon /> }}
      title={loadFailed.title}
      text={loadFailed.text}
      errorCode={describeFailure(latest.failure).errorCode}
      action={
        <Button icon={<ArrowClockwiseIcon />} isBusy={latest.isFetching} onClick={latest.reload}>
          {loadFailed.reload}
        </Button>
      }
    />
  );
}
