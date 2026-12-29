import type { Clock } from '../../shared/application/clock.ts';

export const systemClock: Clock = { now: () => new Date() };
