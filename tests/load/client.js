// Las peticiones de las pruebas de carga, por Nginx y como las hace la web.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const API = 'http://web:8080/api/v1';
// La cuenta 0 es la de 10 000 tareas. Las demás tienen pocas.
export const BIG_ACCOUNT = 0;
export const SMALL_ACCOUNTS = 49;
// De las chicas, las que piden reportes: de la 1 a la 10.
export const SMALL_REPORTERS = 10;
export const WORDS = ['proposal', 'invoice', 'meeting', 'contract', 'report', 'budget', 'review', 'delivery'];

// Cuántos reportes terminaron listos. Un tiempo que no se llegó a medir no incumple ninguna meta: contarlos, sí.
const reportsReady = new Counter('reports_ready');

export function emailOf(account) {
  return `load-user-${account}@example.com`;
}

// Cada persona, o cada usuario virtual al cargar datos, tiene su propia dirección (trusted-proxy.conf).
export function addressOf(number) {
  return `198.18.${Math.floor(number / 250)}.${(number % 250) + 1}`;
}

export function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

// send(session, method, path, { body, tags, headers })
export function send(session, method, path, { body, tags, headers } = {}) {
  const all = { 'X-Forwarded-For': session.address, 'Sec-Fetch-Site': 'same-origin', ...headers };
  if (session.token) all.Authorization = `Bearer ${session.token}`;
  if (body) all['Content-Type'] = 'application/json';
  return http.request(method, `${API}${path}`, body ? JSON.stringify(body) : null, { headers: all, tags });
}

// Detiene la prueba si algo que se necesita para medir no salió bien.
export function expectStatus(response, status, what) {
  if (!check(response, { [what]: (answer) => answer.status === status })) {
    fail(`${what}: ${response.status} ${response.body}`);
  }
  return response.json();
}

function open(account, path, body, status) {
  const session = { address: addressOf(account) };
  const response = send(session, 'POST', path, { body, tags: { name: path, kind: 'account' } });
  return { ...session, token: expectStatus(response, status, `the account enters through ${path}`).accessToken };
}

function credentialsOf(account) {
  return { email: emailOf(account), password: __ENV.LOAD_PASSWORD };
}

export function signUp(account) {
  return open(account, '/users', { name: `Load user ${account}`, ...credentialsOf(account) }, 201);
}

export function signIn(account) {
  return open(account, '/sessions', credentialsOf(account), 201);
}

export function requestReport(session, account) {
  const body = { timeZone: 'America/Lima' };
  const tags = { name: 'POST /reports', kind: 'report', account };
  const startedAt = Date.now();
  const response = send(session, 'POST', '/reports', { body, tags });
  return { id: expectStatus(response, 202, 'the report is requested').id, startedAt };
}

export function reportStatus(session, id, account) {
  const tags = { name: 'GET /reports/{id}', kind: 'report', account };
  return expectStatus(send(session, 'GET', `/reports/${id}`, { tags }), 200, 'the report is read').status;
}

// Pregunta cada segundo, como la web. Devuelve cuánto pasó desde que se pidió, en milisegundos.
export function waitForReport(session, { id, startedAt }, account) {
  let status = 'in_progress';
  while (status === 'in_progress') {
    sleep(1);
    status = reportStatus(session, id, account);
  }
  if (check(status, { 'the report ends ready': (value) => value === 'ready' })) reportsReady.add(1, { account });
  return Date.now() - startedAt;
}
