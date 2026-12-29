import type { Branded } from './branded.ts';

/** Quién es la persona. Lo comparten todas las features: cada una guarda lo suyo bajo este identificador. */
export type UserId = Branded<string, 'UserId'>;
