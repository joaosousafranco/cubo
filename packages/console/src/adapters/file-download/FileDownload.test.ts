import { FileDownload } from './FileDownload';

describe('FileDownload', () => {
  describe('Behavior', () => {
    it('saves a file as a download, then lets its address go', async () => {
      // Arrange
      vi.useFakeTimers();
      const made: Blob[] = [];
      URL.createObjectURL = vi.fn((blob: Blob) => {
        made.push(blob);
        return 'blob:plan';
      });
      URL.revokeObjectURL = vi.fn();
      const clicked: [string, string][] = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push([this.getAttribute('href') ?? '', this.download]);
      });

      // Act
      new FileDownload(document).save({
        fileName: 'plan.pdf',
        mimeType: 'application/pdf',
        data: btoa('%PDF'),
      });
      vi.runAllTimers();

      // Assert
      expect({
        clicked,
        content: [made[0]?.type, await made[0]?.text()],
        left: document.querySelectorAll('a').length,
        revoked: vi.mocked(URL.revokeObjectURL).mock.calls,
      }).toEqual({
        clicked: [['blob:plan', 'plan.pdf']],
        content: ['application/pdf', '%PDF'],
        left: 0,
        revoked: [['blob:plan']],
      });
      click.mockRestore();
      vi.useRealTimers();
    });
  });
});
