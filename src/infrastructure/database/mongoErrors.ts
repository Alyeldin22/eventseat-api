import mongoose from 'mongoose';

const DUPLICATE_KEY = 11_000;

/** True when a write failed because it violated a unique index. */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'code' in error && error.code === DUPLICATE_KEY
  );
}

/** Ids from URLs are untrusted; an invalid one simply matches nothing. */
export function isValidObjectId(id: string): boolean {
  return mongoose.isObjectIdOrHexString(id);
}
