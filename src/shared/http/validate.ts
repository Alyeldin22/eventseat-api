import type { z } from 'zod';
import { AppError } from '../errors/index.js';

export interface ValidationIssue {
  path: string;
  code: string;
  message: string;
}

export function toValidationIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    code: issue.code,
    message: issue.message,
  }));
}

/**
 * Parses untrusted input against a Zod schema and returns fully typed output,
 * or throws a VALIDATION_ERROR AppError listing every issue.
 */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw AppError.validation(toValidationIssues(result.error));
  }
  return result.data;
}
