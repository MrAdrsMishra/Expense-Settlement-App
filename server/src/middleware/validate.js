import { Errors } from '../utils/errors.js';

/**
 * Validates req[source] against a Zod schema and assigns parsed data back.
 * @param {import('zod').ZodTypeAny} schema
 * @param {'body'|'query'|'params'} [source='body']
 */
export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message,
      }));
      return next(Errors.unprocessable('Validation failed', details, 'VALIDATION_ERROR'));
    }
    req[source] = result.data;
    return next();
  };
}
