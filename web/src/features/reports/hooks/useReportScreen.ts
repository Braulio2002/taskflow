import { useState } from 'react';
import { toScene, type ReportScene } from '../model/report-scene.ts';
import type { Report } from '../types/report.ts';
import { useLatestReport } from './useLatestReport.ts';
import { useReportDownload } from './useReportDownload.ts';
import { useReportRequest } from './useReportRequest.ts';

/** Todo lo que necesita la página: qué se ve, qué se puede hacer y qué falló. */
export function useReportScreen() {
  const latest = useLatestReport();
  const request = useReportRequest();
  const { report } = latest;
  const download = useReportDownload(report?.id);

  const [isArriving, setIsArriving] = useState(request.isPending);
  if (isArriving && !request.isPending) setIsArriving(false);

  const [firstSeen, setFirstSeen] = useState<Report | null>();
  if (report?.id !== firstSeen?.id) setFirstSeen(report);

  return {
    latest,
    request,
    download,
    scene: toVisibleScene(latest, isArriving),
    /** Terminó delante de la persona, o estuvo listo después del límite: hay que decirlo. */
    hasChanged: report?.status !== firstSeen?.status,
    generate: request.start,
    save: (reportId: string): void => {
      request.forgetFailure();
      download.start(reportId);
    },
  };
}

function toVisibleScene({ report, failure }: ReturnType<typeof useLatestReport>, isArriving: boolean): ReportScene {
  // Quien llega con un reporte recién pedido no ve antes, por un instante, el anterior.
  if (isArriving) return { kind: 'loading' };
  if (failure !== null) return { kind: 'load-failed' };
  return report === undefined ? { kind: 'loading' } : toScene(report);
}
