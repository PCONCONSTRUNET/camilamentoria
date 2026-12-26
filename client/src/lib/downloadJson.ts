/** Saves data as a JSON file on the user's device. */
export function downloadJson(prefix: string, data: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `${prefix}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
