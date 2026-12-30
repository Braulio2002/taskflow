// Crea por la API las 50 cuentas y sus tareas. run.sh la corre con la cola apagada, para medir después a qué velocidad
// pasan los eventos al worker.
import exec from 'k6/execution';
import { addressOf, BIG_ACCOUNT, expectStatus, send, signUp, SMALL_ACCOUNTS, WORDS } from './client.js';
import { summaryTrendStats, textSummary } from './summary.js';

const BIG_TASKS = 10000;
const SMALL_TASKS = 20;

function load(execName, vus, iterations) {
  return { executor: 'shared-iterations', exec: execName, vus, iterations, maxDuration: '8m' };
}

export const options = {
  summaryTrendStats,
  setupTimeout: '3m',
  scenarios: { big: load('big', 20, BIG_TASKS), small: load('small', 5, SMALL_ACCOUNTS * SMALL_TASKS) },
  thresholds: { http_req_failed: ['rate<0.001'], checks: ['rate>0.999'], 'http_req_duration{kind:seed}': [] },
};

export function setup() {
  const sessions = [];
  for (let account = 0; account <= SMALL_ACCOUNTS; account += 1) sessions.push(signUp(account));
  return { sessions };
}

function change(session, id, status) {
  const tags = { name: 'PUT /tasks/{id}/status', kind: 'seed' };
  expectStatus(send(session, 'PUT', `/tasks/${id}/status`, { body: { status }, tags }), 200, 'the task changes');
}

// De cada diez: una queda empezada y dos completadas, para que el reporte tenga qué calcular.
function create(session, number) {
  const body = { title: `Prepare ${WORDS[number % WORDS.length]} ${number}`, description: 'Created by the load test' };
  const tags = { name: 'POST /tasks', kind: 'seed' };
  const task = expectStatus(send(session, 'POST', '/tasks', { body, tags }), 201, 'the task is created');
  const group = number % 10;
  if (group < 3) change(session, task.id, 'in_progress');
  if (group < 2) change(session, task.id, 'completed');
}

export function big({ sessions }) {
  // Las 10 000 salen de varias direcciones: por una sola, Nginx las frenaría a 30 por segundo.
  const session = { token: sessions[BIG_ACCOUNT].token, address: addressOf(exec.vu.idInTest + 100) };
  create(session, exec.scenario.iterationInTest);
}

export function small({ sessions }) {
  const number = exec.scenario.iterationInTest;
  const { token } = sessions[1 + (number % SMALL_ACCOUNTS)];
  create({ token, address: addressOf(exec.vu.idInTest + 100) }, number);
}

export function handleSummary(data) {
  return { stdout: textSummary(data, [['seed requests', 'http_req_duration{kind:seed}']]) };
}
