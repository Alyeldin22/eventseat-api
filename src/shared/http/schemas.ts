import { z } from 'zod';

/** A MongoDB ObjectId as a 24-character hex string. */
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id');

/** `?status=A,B` or repeated `?status=` both parse to a non-empty list of `item`. */
export function csvOf<S extends z.ZodType<unknown, string>>(
  item: S,
): z.ZodType<z.output<S>[], string | string[]> {
  return z
    .union([z.string(), z.array(z.string())])
    .transform((raw) => (Array.isArray(raw) ? raw : raw.split(',')).map((v) => v.trim()))
    .pipe(z.array(item).min(1).max(20));
}
