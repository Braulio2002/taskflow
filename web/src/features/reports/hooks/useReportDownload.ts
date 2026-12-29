import { reportKeys } from '../constants/report.query-keys.ts';
import { fetchReportCsv } from '../services/reports.service.ts';
import { saveFile } from '../services/save-file.ts';
import { useReportAction } from './useReportAction.ts';

/** FR-17: guarda el CSV de un reporte en el equipo de la persona. Cómo le fue al de otro ya no se cuenta. */
export function useReportDownload(reportId: string | undefined) {
  return useReportAction({
    mutationKey: reportKeys.download,
    about: reportId,
    mutationFn: async (id) => {
      const file = await fetchReportCsv(id);
      if (file !== undefined) saveFile(file);
    },
  });
}
