import type { Database } from '../core/database/database.ts';
import { UuidV7Generator } from '../core/ids/uuid-v7-generator.ts';
import { createUserRegistration, parseEmail, parseNewPassword, parsePersonName } from '../features/accounts/index.ts';
import { createTaskWriting, parseTaskDescription, parseTaskTitle, type TaskId } from '../features/tasks/index.ts';
import type { SecurityLog } from '../shared/application/security-log.ts';
import type { Parsed } from '../shared/domain/parsed.ts';
import type { UserId } from '../shared/domain/user-id.ts';
import { DEMO_DESCRIPTIONS, DEMO_TASKS, DESIGN_NOW, DESIGN_OFFSET, type DemoTask } from './demo-tasks.ts';

export interface DemoAccountOptions {
  readonly database: Database;
  readonly securityLog: SecurityLog;
  readonly masterKey: Uint8Array;
  readonly tasksPerPerson: number;
  /** El momento de ejecutar: las fechas del diseño se cuentan hacia atrás desde aquí. */
  readonly now: Date;
  readonly email: string;
  readonly password: string;
}

/** Algo que la persona hizo en un momento dado. */
interface Step {
  readonly at: Date;
  readonly run: () => Promise<void>;
}

const FIVE_MINUTES_MS = 5 * 60_000;

/**
 * Crea la cuenta y sus tareas con los mismos casos de uso que la API, así que valen las mismas reglas y salen los
 * mismos eventos. Lo único distinto es el reloj, que se pone en la hora de cada paso, y los pasos van en orden.
 */
export async function createDemoAccount(options: DemoAccountOptions): Promise<void> {
  const { database, securityLog, masterKey, tasksPerPerson, now } = options;
  // Antes de registrarla: si el tope se alcanzara a mitad del camino, quedaría una cuenta incompleta.
  if (tasksPerPerson < DEMO_TASKS.length) {
    throw new Error(
      `The demo account needs ${String(DEMO_TASKS.length)} tasks and TASKFLOW_TASKS_PER_PERSON allows ` +
        `${String(tasksPerPerson)}. Nothing was created`,
    );
  }
  const shift = now.getTime() - designTime(DESIGN_NOW);
  const moved = (local: string): Date => new Date(designTime(local) + shift);
  let current = now;
  const clock = { now: () => current };
  const ids = new UuidV7Generator(clock);

  const registerUser = await createUserRegistration({ database, clock, ids, securityLog, masterKey });
  const writing = createTaskWriting({ database, clock, ids, tasksPerPerson });
  const firstCreation = Math.min(...DEMO_TASKS.map(([, created]) => moved(created).getTime()));
  current = new Date(firstCreation - FIVE_MINUTES_MS);
  const name = valid(parsePersonName('Marisol Quispe'));
  const email = valid(parseEmail(options.email));
  const password = valid(parseNewPassword(options.password));
  const { user } = await registerUser.execute({ name, email, password });

  for (const { at, run } of stepsOf(writing, user.id, moved)) {
    current = at;
    await run();
  }
}

function stepsOf(
  { createTask, changeTaskStatus }: ReturnType<typeof createTaskWriting>,
  ownerId: UserId,
  moved: (local: string) => Date,
): Step[] {
  const stepsOfTask = ([title, created, started, completed]: DemoTask): Step[] => {
    const content = {
      title: valid(parseTaskTitle(title)),
      description: valid(parseTaskDescription(DEMO_DESCRIPTIONS[title] ?? '')),
    };
    let id: TaskId;
    const create = async (): Promise<void> => {
      id = (await createTask.execute({ ownerId, content, idempotencyKey: undefined })).task.id;
    };
    const move = (at: string, status: 'in_progress' | 'completed'): Step => ({
      at: moved(at),
      run: async () => {
        await changeTaskStatus.execute({ ownerId, id, status });
      },
    });
    return [
      { at: moved(created), run: create },
      ...(started ? [move(started, 'in_progress')] : []),
      ...(completed ? [move(completed, 'completed')] : []),
    ];
  };
  return DEMO_TASKS.flatMap(stepsOfTask).sort((a, b) => a.at.getTime() - b.at.getTime());
}

function designTime(local: string): number {
  return Date.parse(`${local}:00${DESIGN_OFFSET}`);
}

/** Los datos son fijos: si uno no cumple las reglas, es un error de este código. */
function valid<Value>(parsed: Parsed<Value, string>): Value {
  if (!parsed.ok) throw new Error(`Invalid demo data: ${parsed.code}`);
  return parsed.value;
}
