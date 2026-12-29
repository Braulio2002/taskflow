import type { JsonObject, NewEvent } from '../../../../shared/application/event-recorder.ts';
import type { UserId } from '../../../../shared/domain/user-id.ts';
import type { ReportsStores, ReportsUnitOfWork } from '../../application/reports.ports.ts';
import type { Report } from '../../domain/report.ts';

/** Los reportes de una persona en memoria, con la misma regla que la base: todo o nada. */
export class InMemoryReports implements ReportsUnitOfWork {
  reports = new Map<string, Report>();
  events: NewEvent[] = [];
  tasks: readonly JsonObject[] = [];

  async run<Result>(_ownerId: UserId, work: (stores: ReportsStores) => Promise<Result>): Promise<Result> {
    const reports = new Map(this.reports);
    const events = [...this.events];
    try {
      return await work(this.#stores());
    } catch (error) {
      Object.assign(this, { reports, events });
      throw error;
    }
  }

  #stores(): ReportsStores {
    const save = async (report: Report): Promise<void> => {
      await Promise.resolve(this.reports.set(report.id, report));
    };
    return {
      reports: {
        find: async (id) => Promise.resolve(this.reports.get(id)),
        findInProgress: async () =>
          Promise.resolve([...this.reports.values()].find(({ status }) => status === 'in_progress')),
        requestTimesSince: async (since) =>
          Promise.resolve(
            [...this.reports.values()].map((report) => report.requestedAt).filter((time) => time > since),
          ),
        add: save,
        update: save,
      },
      snapshot: {
        count: async () => Promise.resolve(this.tasks.length),
        parts: (size) => partsOf(this.tasks, size),
      },
      events: {
        record: async (event) => Promise.resolve(this.events.push(event)),
      },
    };
  }
}

async function* partsOf(tasks: readonly JsonObject[], size: number): AsyncGenerator<readonly JsonObject[]> {
  for (let start = 0; start < tasks.length; start += size) {
    yield await Promise.resolve(tasks.slice(start, start + size));
  }
}
