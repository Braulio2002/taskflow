import * as z from 'zod/mini';

const instant = z.iso.datetime();
const base = { id: z.uuid(), requestedAt: instant, correlationId: z.uuid() };

const resultSchema = z.object({
  total: z.int(),
  pending: z.int(),
  inProgress: z.int(),
  completed: z.int(),
  averageResolutionSeconds: z.nullable(z.int()),
  slowest: z.array(z.object({ taskId: z.uuid(), title: z.string(), resolutionSeconds: z.int() })),
});

export const reportSchema = z.discriminatedUnion('status', [
  z.object({ ...base, status: z.literal('in_progress'), expiresAt: instant }),
  z.object({
    ...base,
    status: z.literal('ready'),
    calculatedAt: instant,
    readyAt: instant,
    result: resultSchema,
    changedTasks: z.int(),
  }),
  z.object({
    ...base,
    status: z.literal('failed'),
    failedAt: instant,
    failureCode: z.enum(['REPORT_TIMED_OUT', 'GENERATION_FAILED', 'COPY_INCOMPLETE']),
  }),
]);

export const reportListSchema = z.object({ items: z.array(reportSchema) });

export type ReportAnswer = z.infer<typeof reportSchema>;
