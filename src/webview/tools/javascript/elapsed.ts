/** Time since `since` (milliseconds, Date.now()) as m:ss */
export function elapsed_text(since: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
