/**
 * Sends a standardized success JSON response.
 * @param {import('express').Response} res
 * @param {any} data
 * @param {number} [statusCode=200]
 */
export function sendSuccess(res, data, statusCode = 200) {
  return res.status(statusCode).json({
    success: true,
    data,
  });
}

/**
 * Builds standard pagination metadata.
 * @param {{ page: number, limit: number, totalItems: number }} params
 */
export function buildPagination({ page, limit, totalItems }) {
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);
  return {
    page,
    limit,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1 && totalPages > 0,
  };
}
