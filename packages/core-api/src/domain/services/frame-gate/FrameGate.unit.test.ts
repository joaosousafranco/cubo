import type { BrowserFrame } from '../../models/Browser';
import { FrameGate } from './FrameGate';

const frame = (data: string): BrowserFrame => ({ data, width: 800, height: 600 });

function setup() {
  const sent: string[] = [];
  const gate = new FrameGate((next) => sent.push(next.data));
  return { sent, gate };
}

describe('FrameGate', () => {
  describe('happy path', () => {
    it('sends the first picture at once', () => {
      // Arrange
      const { sent, gate } = setup();

      // Act
      gate.push(frame('one'));

      // Assert
      expect(sent).toEqual(['one']);
    });

    it('keeps only the newest picture while the viewer has not shown the last, and sends it when it has', () => {
      // Arrange
      const { sent, gate } = setup();
      gate.push(frame('one'));

      // Act
      gate.push(frame('two'));
      gate.push(frame('three'));
      const waiting = [...sent];
      gate.shown();

      // Assert
      expect([waiting, sent]).toEqual([['one'], ['one', 'three']]);
    });

    it('sends the next picture at once when the viewer showed the last and nothing waited', () => {
      // Arrange
      const { sent, gate } = setup();
      gate.push(frame('one'));
      gate.shown();

      // Act
      gate.push(frame('two'));

      // Assert
      expect(sent).toEqual(['one', 'two']);
    });

    it('holds the viewer to one picture at a time', () => {
      // Arrange
      const { sent, gate } = setup();
      gate.push(frame('one'));
      gate.push(frame('two'));
      gate.shown();

      // Act
      gate.push(frame('three'));
      gate.shown();
      gate.shown();

      // Assert
      expect(sent).toEqual(['one', 'two', 'three']);
    });
  });

  describe('error handling', () => {
    it('sends nothing after it closes, nor the picture that waited', () => {
      // Arrange
      const { sent, gate } = setup();
      gate.push(frame('one'));
      gate.push(frame('two'));

      // Act
      gate.close();
      gate.shown();
      gate.push(frame('three'));

      // Assert
      expect(sent).toEqual(['one']);
    });
  });
});
