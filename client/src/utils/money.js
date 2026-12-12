const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPaise(paise = 0) {
  const numeric = Number(paise) || 0;
  const absRupees = Math.abs(numeric) / 100;
  const formatted = inrFormatter.format(absRupees);
  return numeric < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

export function formatSignedPaise(paise = 0) {
  const numeric = Number(paise) || 0;
  if (numeric > 0) return `+${formatPaise(numeric)}`;
  return formatPaise(numeric);
}

export function rupeesToPaise(rupeesInput) {
  if (rupeesInput === '' || rupeesInput === null || rupeesInput === undefined) {
    return 0;
  }
  const num = Number(rupeesInput);
  if (!Number.isFinite(num)) return NaN;
  return Math.round(num * 100);
}

export function paiseToRupeesInput(paise = 0) {
  return ((Number(paise) || 0) / 100).toFixed(2);
}
