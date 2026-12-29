import { Notice } from '../../../shared/components/ui/index.ts';
import { ApiError } from '../../../shared/services/api-error.ts';
import { reportsTexts } from '../constants/reports.texts.ts';
import type { useReportScreen } from '../hooks/useReportScreen.ts';

const { actions, notices } = reportsTexts;

const SECONDS_PER_MINUTE = 60;

interface Props {
  readonly screen: ReturnType<typeof useReportScreen>;
}

/** El aviso de la página. Solo cabe uno: primero lo que se pidió y falló, y después lo que quedó sin poner al día. */
export function ReportNotice({ screen }: Props) {
  const { latest, request, download } = screen;
  if (request.failure !== null) return <RequestNotice screen={screen} error={request.failure} />;
  if (download.failure !== null) return <DownloadNotice screen={screen} error={download.failure} />;
  if (!latest.isStale) return null;
  return (
    <Notice
      tone="error"
      text={latest.isFetching ? notices.refreshing : notices.refreshFailed}
      action={{ text: notices.retry, onClick: latest.reload }}
      isBusy={latest.isFetching}
    />
  );
}

interface FailureProps extends Props {
  readonly error: Error;
}

function RequestNotice({ screen: { request, generate }, error }: FailureProps) {
  const hasReachedLimit = error instanceof ApiError && error.is('TOO_MANY_REPORTS');
  const failure = hasReachedLimit ? notices.tooMany(toMinutes(error.retryAfterSeconds)) : notices.requestFailed;
  return (
    <Notice
      tone="error"
      text={request.isPending ? notices.requesting : failure}
      action={hasReachedLimit ? undefined : { text: notices.retry, onClick: generate }}
      isBusy={request.isPending}
      onExpire={request.forgetFailure}
    />
  );
}

function DownloadNotice({ screen: { scene, download, generate, save }, error }: FailureProps) {
  // Que la API ya no tenga el archivo o el reporte no cambia al insistir.
  const isGone = error instanceof ApiError && (error.is('REPORT_FILE_GONE') || error.is('REPORT_NOT_FOUND'));
  const failure = isGone ? notices.fileGone : notices.downloadFailed;
  const retry =
    scene.kind === 'ready'
      ? {
          text: notices.retry,
          onClick: () => {
            save(scene.report.id);
          },
        }
      : undefined;
  return (
    <Notice
      tone="error"
      text={download.isPending ? notices.downloading : failure}
      action={isGone ? { text: actions.generate.ready, onClick: generate } : retry}
      isBusy={download.isPending}
      onExpire={download.forgetFailure}
    />
  );
}

/** Hacia arriba: antes de ese minuto la API lo volvería a rechazar. */
const toMinutes = (seconds: number): number => Math.max(1, Math.ceil(seconds / SECONDS_PER_MINUTE));
