import type { ReportAnswer } from '../schemas/report-answers.schema.ts';
import type { Report, ReportResult } from '../types/report.ts';

const MS_PER_SECOND = 1000;

export function toReport(answer: ReportAnswer): Report {
  const { id, correlationId } = answer;
  const base = { id, correlationId, requestedAt: new Date(answer.requestedAt) };
  switch (answer.status) {
    case 'in_progress':
      return { ...base, status: answer.status, expiresAt: new Date(answer.expiresAt) };
    case 'ready':
      return {
        ...base,
        status: answer.status,
        calculatedAt: new Date(answer.calculatedAt),
        readyAt: new Date(answer.readyAt),
        result: toResult(answer.result),
        changedTasks: answer.changedTasks,
      };
    case 'failed':
      return { ...base, status: answer.status, failedAt: new Date(answer.failedAt), failureCode: answer.failureCode };
  }
}

type ResultAnswer = Extract<ReportAnswer, { status: 'ready' }>['result'];

function toResult({ averageResolutionSeconds, slowest, ...counts }: ResultAnswer): ReportResult {
  return {
    ...counts,
    averageMs: averageResolutionSeconds === null ? undefined : averageResolutionSeconds * MS_PER_SECOND,
    slowest: slowest.map(({ taskId, title, resolutionSeconds }) => ({
      id: taskId,
      title,
      resolutionMs: resolutionSeconds * MS_PER_SECOND,
    })),
  };
}
