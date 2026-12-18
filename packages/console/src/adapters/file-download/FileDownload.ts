import type { DesignFile } from '@cubo/contract/contract/OfficeSnapshot';

/** Saves files the office made, as the browser saves a download. */
export class FileDownload {
  constructor(private readonly document: Document) {}

  save(file: DesignFile): void {
    const bytes = Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
    const link = this.document.createElement('a');
    link.href = url;
    link.download = file.fileName;
    link.rel = 'noopener';
    this.document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
