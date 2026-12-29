import type { JsonObject, NewEvent } from '../../../shared/application/event-recorder.ts';
import type { ReportId } from '../domain/report.ts';
import type { TimeZone } from '../domain/time-zone.ts';

export function reportRequested(
  { id, timeZone, expiresAt }: { readonly id: ReportId; readonly timeZone: TimeZone; readonly expiresAt: Date },
  occurredAt: Date,
): NewEvent {
  const data = { reportId: id, timeZone, expiresAt: expiresAt.toISOString() };
  return { type: 'report.requested', taskId: null, data, occurredAt };
}

export interface SnapshotPart {
  readonly part: number;
  readonly parts: number;
  readonly tasks: readonly JsonObject[];
}

export function snapshotSent({ part, parts, tasks }: SnapshotPart, occurredAt: Date): NewEvent {
  return { type: 'snapshot.sent', taskId: null, data: { part, parts, tasks }, occurredAt };
}
