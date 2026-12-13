function parsePositiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  if (number >= 1 && number <= maximum) return number;
}

export function parsePagination({ page, pageSize }) {
  const pagination = {
    page: parsePositiveInteger(page, 1),
    pageSize: parsePositiveInteger(pageSize, 20, 100),
  };
  const details = [];
  if (pagination.page === undefined) {
    details.push({ field: 'page', message: 'Must be a positive safe integer.' });
  }
  if (pagination.pageSize === undefined) {
    details.push({ field: 'pageSize', message: 'Must be an integer between 1 and 100.' });
  }
  return { pagination, details };
}

export function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
