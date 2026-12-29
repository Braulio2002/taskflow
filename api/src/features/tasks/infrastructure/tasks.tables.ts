import type { Kysely } from 'kysely';
import type { TaskStatus } from '../domain/task.ts';

/** Las tablas y columnas que usa esta feature. Ninguna otra las ve. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Kysely no acepta una interface aquí
export type TasksTables = {
  tasks: {
    id: string;
    user_id: string;
    title: string;
    title_search: string;
    description: string;
    status: TaskStatus;
    created_at: Date;
    started_at: Date | null;
    completed_at: Date | null;
    version: number;
    updated_at: Date;
  };
  idempotency_keys: {
    user_id: string;
    idempotency_key: string;
    request_hash: Uint8Array;
    task_id: string;
    created_at: Date;
  };
};

/** Sirve para la base y para una transacción: en Kysely, una transacción también es una base. */
export type TasksDatabase = Kysely<TasksTables>;
