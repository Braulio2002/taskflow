// El peor caso de un reporte: al worker le falta un cambio de la cuenta grande y necesita todas sus tareas de nuevo.
// Mientras tanto, otra persona pide reportes uno tras otro. run.sh estropea la copia antes de cada corrida. No es una
// meta: se mide cuánto tarda, y se exige que los dos terminen listos.
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import { BIG_ACCOUNT, reportStatus, requestReport, signIn, waitForReport } from './client.js';
import { summaryTrendStats, textSummary } from './summary.js';

const OTHER_ACCOUNT = 10;

const fullCopy = new Trend('full_copy_report_duration', true);
const otherWait = new Trend('other_person_report_duration', true);

export const options = {
  summaryTrendStats,
  scenarios: { copy: { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: '2m' } },
  thresholds: {
    full_copy_report_duration: [],
    other_person_report_duration: [],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

export function setup() {
  return { big: signIn(BIG_ACCOUNT), other: signIn(OTHER_ACCOUNT) };
}

export default function ({ big, other }) {
  const report = requestReport(big, 'big');
  let status = 'in_progress';
  while (status === 'in_progress') {
    otherWait.add(waitForReport(other, requestReport(other, 'small'), 'small'));
    status = reportStatus(big, report.id, 'big');
  }
  // Se mira después de cada reporte de la otra persona: esta medida puede pasarse en lo que dura uno de esos.
  fullCopy.add(Date.now() - report.startedAt);
  check(status, { 'the report that needs a full copy ends ready': (last) => last === 'ready' });
}

export function handleSummary(data) {
  const rows = [
    ['report that needs a full copy', 'full_copy_report_duration'],
    ['another person, meanwhile', 'other_person_report_duration'],
  ];
  return { stdout: textSummary(data, rows) };
}
