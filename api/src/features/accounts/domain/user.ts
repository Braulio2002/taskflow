import type { UserId } from '../../../shared/domain/user-id.ts';
import type { Email } from './email.ts';
import type { PersonName } from './person-name.ts';

export interface User {
  readonly id: UserId;
  readonly name: PersonName;
  readonly email: Email;
  readonly passwordHash: string;
  readonly createdAt: Date;
}
