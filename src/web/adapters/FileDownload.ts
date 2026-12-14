import type { DesignFile } from '#shared/contract/OfficeSnapshot';

/** Saves a file the office made, as the browser saves a download. */
export function saveFile(file: DesignFile, document: Document = window.document): void {
  const bytes = Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
