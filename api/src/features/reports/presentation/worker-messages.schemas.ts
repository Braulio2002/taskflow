import { z } from 'zod';
import { countCodePoints } from '../../../shared/domain/text.ts';
import type { UserId } from '../../../shared/domain/user-id.ts';
import type { ReportId } from '../domain/report.ts';

/** Lo que contesta el worker, según `contracts/events/worker-to-api.schema.json`. Un campo de más se ignora. */
const instant = z.iso.datetime().transform((text) => new Date(text));
// Mil millones de tareas, o de segundos, es más de lo que cualquier cuenta puede tener.
const count = z.int().min(0).max(1_000_000_000);
const title = z
  .string()
  .min(1)
  .refine((text) => countCodePoints(text) <= 200);

const answer = {
  reportId: z.uuid().transform((id) => id as ReportId),
  requestSequence: z.int().min(1),
};

const envelope = {
  id: z.uuid(),
  schema: z.literal(1),
  ownerId: z.uuid().transform((id) => id as UserId),
  correlationId: z.uuid(),
};

export const workerMessage = z.discriminatedUnion('type', [
  z.object({
    ...envelope,
    type: z.literal('report.generated'),
    data: z.object({
      ...answer,
      calculatedAt: instant,
      counts: z.object({ pending: count, inProgress: count, completed: count }),
      averageResolutionSeconds: count.nullable(),
      slowest: z.array(z.object({ taskId: z.uuid(), title, resolutionSeconds: count })).max(20),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('report.failed'),
    data: z.object({ ...answer, code: z.enum(['GENERATION_FAILED']) }),
  }),
  z.object({ ...envelope, type: z.literal('snapshot.requested'), data: z.object(answer) }),
]);

export type WorkerMessage = z.infer<typeof workerMessage>;
