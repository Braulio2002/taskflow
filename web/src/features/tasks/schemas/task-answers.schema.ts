import * as z from 'zod/mini';

const instant = z.iso.datetime();
const base = { id: z.uuid(), title: z.string(), description: z.string(), createdAt: instant, version: z.int() };

export const taskSchema = z.discriminatedUnion('status', [
  z.object({ ...base, status: z.literal('pending') }),
  z.object({ ...base, status: z.literal('in_progress'), startedAt: instant }),
  z.object({ ...base, status: z.literal('completed'), completedAt: instant }),
]);

export const taskPageSchema = z.object({ items: z.array(taskSchema), nextCursor: z.nullable(z.string()) });

export const taskSummarySchema = z.object({
  total: z.int(),
  pending: z.int(),
  inProgress: z.int(),
  completed: z.int(),
  averageResolutionSeconds: z.nullable(z.int()),
});

export type TaskAnswer = z.infer<typeof taskSchema>;
export type TaskPageAnswer = z.infer<typeof taskPageSchema>;
export type TaskSummaryAnswer = z.infer<typeof taskSummarySchema>;
