// Sending files off the phone: the share sheet when there is one, otherwise download links.

type ShareApi = Navigator & { canShare?: (data: ShareData) => boolean };

export function canShareFiles(files: File[]): boolean {
  const nav = navigator as ShareApi;
  return typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files });
}

/** Opens the share sheet. Must be called straight from a tap. Resolves 'cancelled' if he closed it. */
export async function shareFiles(files: File[]): Promise<'shared' | 'cancelled'> {
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    throw err;
  }
}

/** One download link per file, a moment apart (browsers ask once and then allow the rest). */
export function downloadFiles(files: File[]): void {
  files.forEach((file, i) => {
    window.setTimeout(() => {
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    }, i * 500);
  });
}
