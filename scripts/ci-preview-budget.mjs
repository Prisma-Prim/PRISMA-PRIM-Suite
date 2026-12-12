// The canonical preview servers have 180 seconds including compilation.
export function previewBudget(value) {
  const ms = Number(value);
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > 180_000)
    throw new Error('Invalid or exhausted Playwright preview startup budget.');
  return ms;
}
