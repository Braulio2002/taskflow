// Lo que hace una persona con sus tareas, con la mezcla de lecturas y escrituras de un día normal.
import { check } from 'k6';
import { randomItem, send, WORDS } from './client.js';

const STATUSES = ['pending', 'pending', 'pending', 'in_progress', 'in_progress', 'completed'];
const NEXT_STATUS = { pending: 'in_progress', in_progress: 'completed', completed: 'in_progress' };

// call(person, method, path, { name, kind, body, headers })
function call(person, method, path, { name, kind, body, headers }) {
  const tags = { name, kind, account: person.account };
  const response = send(person.session, method, path, { body, headers, tags });
  // Sin respuesta, k6 pone el estado 0.
  const isExpected = check(response, {
    [`${name} answers`]: ({ status }) => status >= 200 && status < 300,
  });
  return isExpected ? response.json() : undefined;
}

function show(person, path) {
  const page = call(person, 'GET', path, { name: 'GET /tasks', kind: 'read' });
  if (!page) return;
  person.items = page.items;
  person.path = path;
  person.cursor = page.nextCursor;
}

function list(person) {
  show(person, `/tasks?status=${randomItem(STATUSES)}`);
}

function nextPage(person) {
  if (!person.cursor) return list(person);
  const [first] = person.path.split('&cursor=');
  return show(person, `${first}&cursor=${encodeURIComponent(person.cursor)}`);
}

function search(person) {
  show(person, `/tasks?status=${randomItem(STATUSES)}&search=${randomItem(WORDS)}`);
}

function view(person) {
  const { id } = randomItem(person.items);
  call(person, 'GET', `/tasks/${id}`, { name: 'GET /tasks/{id}', kind: 'read' });
}

function summarize(person) {
  call(person, 'GET', '/tasks/summary', { name: 'GET /tasks/summary', kind: 'read' });
}

function create(person) {
  const body = { title: `Follow up ${randomItem(WORDS)}` };
  const headers = { 'Idempotency-Key': crypto.randomUUID() };
  call(person, 'POST', '/tasks', { name: 'POST /tasks', kind: 'write', body, headers });
}

// La tarea cambiada reemplaza a la que se tenía, para seguir con su estado y su versión.
function keep(person, task) {
  if (task) person.items = person.items.map((item) => (item.id === task.id ? task : item));
}

function changeStatus(person) {
  const { id, status } = randomItem(person.items);
  const body = { status: NEXT_STATUS[status] };
  keep(person, call(person, 'PUT', `/tasks/${id}/status`, { name: 'PUT /tasks/{id}/status', kind: 'write', body }));
}

function edit(person) {
  const { id, version } = randomItem(person.items);
  const body = { version, title: `Edited ${randomItem(WORDS)}` };
  keep(person, call(person, 'PATCH', `/tasks/${id}`, { name: 'PATCH /tasks/{id}', kind: 'write', body }));
}

// De cada cien acciones.
const MIX = [
  [30, list],
  [15, nextPage],
  [10, search],
  [15, view],
  [10, summarize],
  [7, create],
  [8, changeStatus],
  [5, edit],
];
const NEEDS_A_TASK = [view, changeStatus, edit];

export function act(person) {
  let ticket = Math.random() * 100;
  const [, action] = MIX.find(([weight]) => (ticket -= weight) < 0) ?? MIX[0];
  if (NEEDS_A_TASK.includes(action) && person.items.length === 0) return list(person);
  return action(person);
}
