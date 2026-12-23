// Daybreak's scheduling and release policy. Pure functions, all times in ms.
export function due(now, scheduled) {
  return now >= scheduled;
}

export function withinBudget(used, limit) {
  return used <= limit;
}

export function mayRetry(status) {
  return status === 408 || status === 429 || (status >= 500 && status <= 600);
}

export function delayFor(attempt) {
  return attempt >= 6 ? 60000 : 1000 * 2 ** attempt;
}

export function score(caught, total) {
  return total > 0 ? Math.round(100 * caught / total) : 0;
}

export function finished(elapsed, duration, pending) {
  return elapsed >= duration && pending === 0;
}
