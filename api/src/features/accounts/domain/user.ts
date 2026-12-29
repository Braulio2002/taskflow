import type { Branded } from '../../../shared/domain/branded.ts';
import type { Email } from './email.ts';
import type { PersonName } from './person-name.ts';

export type UserId = Branded<string, 'UserId'>;

export interface User {
  readonly id: UserId;
  readonly name: PersonName;
  readonly email: Email;
  readonly passwordHash: string;
  readonly createdAt: Date;
}
