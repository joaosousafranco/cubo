import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { LocalStore } from '../../../adapters/local-store/LocalStore';
import { PreferencesService } from './PreferencesService';

function preferences() {
  const client = new FakeOfficeClient();
  return { client, service: new PreferencesService(new LocalStore(localStorage), client) };
}

describe('PreferencesService', () => {
  afterEach(() => localStorage.clear());

  describe('Behavior', () => {
    it('keeps a preference in the browser and tells the office', () => {
      // Arrange
      const { client, service } = preferences();

      // Act
      service.keep('elevator', 'collapsed');

      // Assert
      expect({
        stored: localStorage.getItem('cubo.rail'),
        kept: service.kept('elevator'),
        told: client.commands,
      }).toEqual({
        stored: 'collapsed',
        kept: 'collapsed',
        told: [{ name: 'preferences.set', input: { key: 'elevator', value: 'collapsed' } }],
      });
    });

    it('reads a preference kept under the old brand', () => {
      // Arrange
      localStorage.setItem('xp-office.theme', 'dark');
      const { service } = preferences();

      // Act
      const theme = service.kept('theme');

      // Assert
      expect(theme).toBe('dark');
    });

    it('fills in only what the browser has not chosen yet, without telling the office', () => {
      // Arrange
      localStorage.setItem('cubo.theme', 'dark');
      const { client, service } = preferences();

      // Act
      const filled = service.seed({ theme: 'light', language: 'pt-PT', lastFloor: 'floor-2' });
      const none = service.seed(undefined);

      // Assert
      expect({
        filled,
        none,
        theme: service.kept('theme'),
        language: service.kept('language'),
        told: client.commands,
      }).toEqual({
        filled: ['lastFloor', 'language'],
        none: [],
        theme: 'dark',
        language: 'pt-PT',
        told: [],
      });
    });

    it('remembers what only this browser keeps', () => {
      // Arrange
      const { client, service } = preferences();

      // Act
      const before = service.recall('dock');
      service.remember('dock', '{"open":true}');

      // Assert
      expect({
        before,
        after: service.recall('dock'),
        stored: localStorage.getItem('cubo.dock'),
        told: client.commands,
      }).toEqual({
        before: null,
        after: '{"open":true}',
        stored: '{"open":true}',
        told: [],
      });
    });
  });
});
