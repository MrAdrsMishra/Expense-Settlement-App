/**
 * Standard application error with HTTP status code, machine-readable code,
 * and optional validation/domain details.
 */
export class AppError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} code
   * @param {string} message
   * @param {Array} [details]
   */
  constructor(statusCode, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  badRequest: (message = 'Bad request', details = [], code = 'BAD_REQUEST') =>
    new AppError(400, code, message, details),
  unauthorized: (message = 'Authentication required', code = 'UNAUTHORIZED') =>
    new AppError(401, code, message),
  forbidden: (message = 'Access denied', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Resource not found', code = 'NOT_FOUND') =>
    new AppError(404, code, message),
  conflict: (message = 'Resource conflict', details = [], code = 'CONFLICT') =>
    new AppError(409, code, message, details),
  unprocessable: (message = 'Validation failed', details = [], code = 'VALIDATION_ERROR') =>
    new AppError(422, code, message, details),
};
