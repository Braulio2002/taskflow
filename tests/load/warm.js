// Un reporte de cada cuenta que los pide en las otras pruebas, uno tras otro. run.sh la corre dos veces: antes de
// medir, para que el worker rehaga las copias a las que les faltan eventos (ADR 0003), y después de la carga, para
// saber cuánto tarda un reporte con el sistema tranquilo.
import { Trend } from 'k6/metrics';
import { BIG_ACCOUNT, requestReport, signIn, SMALL_REPORTERS, waitForReport } from './client.js';
import { summaryTrendStats, textSummary } from './summary.js';

const REPORTS = 1 + SMALL_REPORTERS;

const reportReady = new Trend('report_ready_duration', true);

export const options = {
  summaryTrendStats,
  thresholds: { reports_ready: [`count==${REPORTS}`], http_req_failed: ['rate==0'], checks: ['rate==1'] },
};

export default function () {
  for (let account = BIG_ACCOUNT; account < REPORTS; account += 1) {
    const session = signIn(account);
    reportReady.add(waitForReport(session, requestReport(session, account), account));
  }
}

export function handleSummary(data) {
  return { stdout: textSummary(data, [['one report at a time', 'report_ready_duration']]) };
}
