import { z } from 'zod';

/** A JSON Schema (2020-12, the dialect of OpenAPI 3.1) as a plain object. */
export type JsonSchema = Record<string, unknown>;

/**
 * Converts a request schema to JSON Schema so the API reference is generated
 * from the exact Zod schemas the controllers validate with, and cannot drift.
 *
 * - `io: 'input'` describes what a client sends (before defaults and
 *   coercion), which is what an API reference needs.
 * - Dates are coerced from strings, so they are documented as `date-time`.
 * - Custom transforms have no JSON Schema equivalent and become `{}` (any).
 */
export function zodToJsonSchema(schema: z.ZodType): JsonSchema {
  const json = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type === 'date') {
        jsonSchema.type = 'string';
        jsonSchema.format = 'date-time';
      }
    },
  }) as JsonSchema;
  delete json.$schema;
  return json;
}

export interface QueryParameter {
  name: string;
  in: 'query';
  required: boolean;
  schema: JsonSchema;
  description?: string;
}

/** Turns an object schema for `req.query` into one OpenAPI parameter per property. */
export function zodToQueryParameters(schema: z.ZodType): QueryParameter[] {
  const json = zodToJsonSchema(schema);
  const properties = (json.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((json.required ?? []) as string[]);
  return Object.entries(properties).map(([name, property]) => {
    const { description, ...rest } = property;
    return {
      name,
      in: 'query',
      required: required.has(name),
      schema: rest,
      ...(typeof description === 'string' ? { description } : {}),
    };
  });
}
