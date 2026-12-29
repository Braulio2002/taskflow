import { useQueryClient } from '@tanstack/react-query';
import { reportKeys } from '../constants/report.query-keys.ts';
import { requestReport } from '../services/reports.service.ts';
import { forgetFailures, useReportAction } from './useReportAction.ts';

/** FR-13: pide un reporte. Desde cualquier página: al llegar a la suya ya está en marcha. */
export function useReportRequest() {
  const queryClient = useQueryClient();
  const action = useReportAction({
    mutationKey: reportKeys.request,
    mutationFn: async (timeZone) => {
      const report = await requestReport(timeZone);
      // Una lectura que venía en camino traería el anterior.
      await queryClient.cancelQueries({ queryKey: reportKeys.latest });
      queryClient.setQueryData(reportKeys.latest, report);
    },
  });

  return {
    ...action,
    start: (): void => {
      // Lo que no se pudo descargar era el anterior.
      forgetFailures(queryClient, reportKeys.download);
      action.start(Intl.DateTimeFormat().resolvedOptions().timeZone);
    },
  };
}
