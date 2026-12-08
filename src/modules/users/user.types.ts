export const Role = {
  ADMIN: 'ADMIN',
  ORGANIZER: 'ORGANIZER',
  ATTENDEE: 'ATTENDEE',
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const ROLES: readonly Role[] = Object.values(Role);

/** Roles a visitor may pick when signing up. ADMIN is only ever granted by an admin. */
export const SELF_SERVICE_ROLES = [Role.ATTENDEE, Role.ORGANIZER] as const;

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** A user as the rest of the app sees it. Never carries the password hash. */
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserCredentials {
  user: User;
  passwordHash: string;
}

export interface NewUser {
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
}

/** Persistence port for users. Implemented by MongoUserRepository and in-memory fakes. */
export interface UserRepository {
  /** Throws AppError EMAIL_TAKEN when the email already exists. */
  create(data: NewUser): Promise<User>;
  findById(id: string): Promise<User | null>;
  /** The only read that returns the password hash; used by login. */
  findCredentialsByEmail(email: string): Promise<UserCredentials | null>;
  updateRole(id: string, role: Role): Promise<User | null>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
}

/** Emails are compared case-insensitively everywhere. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
