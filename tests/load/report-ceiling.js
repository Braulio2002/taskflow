// Cuántos reportes por segundo salen cuando no dejan de pedir: seis personas, una con 10 000 tareas, y cada una pide
// otro apenas recibe el suyo. Es más de lo que el límite por persona permite, y no es una meta: dice cuánto margen hay.
import { Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { BIG_ACCOUNT, requestReport, signIn, waitForReport } from './client.js';
import { summaryTrendStats, textSummary } from './summary.js';

const PEOPLE = 6;
const REPORTS_EACH = 6;

const reportReady = new Trend('report_ready_duration', true);
const moments = new Trend('report_moment', true);

export const options = {
  summaryTrendStats: [...summaryTrendStats, 'min'],
  scenarios: { people: { executor: 'per-vu-iterations', vus: PEOPLE, iterations: 1, maxDuration: '3m' } },
  thresholds: {
    reports_ready: [`count==${PEOPLE * REPORTS_EACH}`],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

export function setup() {
  const sessions = [];
  for (let account = BIG_ACCOUNT; account < PEOPLE; account += 1) sessions.push(signIn(account));
  return { sessions };
}

export default function ({ sessions }) {
  const account = exec.scenario.iterationInTest;
  for (let time = 0; time < REPORTS_EACH; time += 1) {
    moments.add(Date.now());
    reportReady.add(waitForReport(sessions[account], requestReport(sessions[account], account), account));
    moments.add(Date.now());
  }
}

export function handleSummary(data) {
  const { min, max } = data.metrics.report_moment.values;
  const rate = (PEOPLE * REPORTS_EACH * 1000) / (max - min);
  const summary = textSummary(data, [['six people without a pause', 'report_ready_duration']]);
  return { stdout: `${summary}reports per second: ${rate.toFixed(2)}\n` };
}
