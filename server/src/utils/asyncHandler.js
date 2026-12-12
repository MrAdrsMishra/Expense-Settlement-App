/**
 * Wraps an async Express route handler to forward rejections to error middleware.
 * @param {Function} fn
 */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
