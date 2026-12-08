const DUPLICATE_KEY = 11_000;
const OBJECT_ID = /^[a-f\d]{24}$/i;

/** True for MongoDB E11000 duplicate-key errors (unique index violations). */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === DUPLICATE_KEY
  );
}

/** Strict 24-hex check (Mongoose's own helper also accepts any 12-char string). */
export function isObjectIdString(value: string): boolean {
  return OBJECT_ID.test(value);
}
