// NFR-01, NFR-02 y NFR-03: 50 personas a la vez y, mientras tanto, reportes de la cuenta grande y de las chicas.
// Son 60 en dos minutos. El límite de 30 por persona y hora deja llegar a 50 con 50 personas: se pide un poco más de
// lo que el sistema acepta en su configuración normal. Lo que aguanta en total lo mide report-ceiling.js.
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
import { BIG_ACCOUNT, requestReport, signIn, SMALL_ACCOUNTS, SMALL_REPORTERS, waitForReport } from './client.js';
import { act } from './person.js';
import { summaryTrendStats, textSummary } from './summary.js';

const RAMP_SECONDS = 10;
const STEADY_SECONDS = 120;
const BIG_REPORTS = 10;
const SMALL_REPORTS_EACH = 5;

const reportReady = new Trend('report_ready_duration', true);
// Si a alguien se le corta la prueba, las cifras serían de menos de 50 personas.
const peopleFinished = new Counter('people_finished');

// Cada usuario virtual hace una sola iteración larga: así su número de cuenta no se repite.
function once(execName, vus, startTime = '0s') {
  return { executor: 'per-vu-iterations', exec: execName, vus, iterations: 1, maxDuration: '5m', startTime };
}

export const options = {
  summaryTrendStats,
  setupTimeout: '2m',
  scenarios: {
    big_person: once('bigPerson', 1),
    small_people: once('smallPeople', SMALL_ACCOUNTS),
    big_reports: once('bigReports', 1, `${RAMP_SECONDS}s`),
    small_reports: once('smallReports', SMALL_REPORTERS, `${RAMP_SECONDS}s`),
  },
  thresholds: {
    'http_req_duration{kind:read}': ['p(95)<200'],
    'http_req_duration{kind:write}': ['p(95)<300'],
    'http_req_duration{kind:read,account:big}': ['p(95)<200'],
    'http_req_duration{kind:write,account:big}': ['p(95)<300'],
    'http_req_duration{kind:read,account:small}': [],
    'report_ready_duration{account:big}': ['p(95)<5000'],
    'report_ready_duration{account:small}': ['p(95)<5000'],
    'reports_ready{account:big}': [`count==${BIG_REPORTS}`],
    'reports_ready{account:small}': [`count==${SMALL_REPORTERS * SMALL_REPORTS_EACH}`],
    people_finished: [`count==${1 + SMALL_ACCOUNTS}`],
    http_req_failed: ['rate<0.001'],
    checks: ['rate>0.999'],
  },
};

export function setup() {
  const sessions = [];
  for (let account = 0; account <= SMALL_ACCOUNTS; account += 1) sessions.push(signIn(account));
  return { sessions };
}

function use(session, account) {
  const person = { session, account, items: [], cursor: null, path: '' };
  const endsAt = exec.scenario.startTime + (RAMP_SECONDS + STEADY_SECONDS) * 1000;
  // Entran de a pocos durante los primeros segundos.
  sleep(Math.random() * RAMP_SECONDS);
  while (Date.now() < endsAt) {
    act(person);
    sleep(0.5 + Math.random());
  }
  peopleFinished.add(1);
}

export function bigPerson({ sessions }) {
  use(sessions[BIG_ACCOUNT], 'big');
}

export function smallPeople({ sessions }) {
  use(sessions[1 + exec.scenario.iterationInTest], 'small');
}

// Cada reporte cae en cualquier momento de su turno. Así a veces se juntan varios, como pasa de verdad.
function report(session, account, times) {
  const turn = (STEADY_SECONDS / times) * 1000;
  for (let time = 0; time < times; time += 1) {
    const at = exec.scenario.startTime + (time + Math.random()) * turn;
    sleep(Math.max(0, at - Date.now()) / 1000);
    reportReady.add(waitForReport(session, requestReport(session, account), account), { account });
  }
}

export function bigReports({ sessions }) {
  report(sessions[BIG_ACCOUNT], 'big', BIG_REPORTS);
}

export function smallReports({ sessions }) {
  report(sessions[1 + exec.scenario.iterationInTest], 'small', SMALL_REPORTS_EACH);
}

export function handleSummary(data) {
  const rows = [
    ['NFR-01 read, everyone', 'http_req_duration{kind:read}'],
    ['NFR-01 read, 10 000 tasks', 'http_req_duration{kind:read,account:big}'],
    ['NFR-01 read, small accounts', 'http_req_duration{kind:read,account:small}'],
    ['NFR-02 write, everyone', 'http_req_duration{kind:write}'],
    ['NFR-02 write, 10 000 tasks', 'http_req_duration{kind:write,account:big}'],
    ['NFR-03 report, 10 000 tasks', 'report_ready_duration{account:big}'],
    ['NFR-03 report, small accounts', 'report_ready_duration{account:small}'],
  ];
  return { stdout: textSummary(data, rows) };
}
