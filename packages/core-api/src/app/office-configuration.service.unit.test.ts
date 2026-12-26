import { OfficeConfigSchema } from './office-configuration.service';

const BASE = {
  CUBO_DATA_DIR: '/data',
  CUBO_HOST: '0.0.0.0',
  CUBO_DEV: 'false',
  CUBO_OPEN: 'false',
};

describe('OfficeConfigSchema', () => {
  describe('CUBO_ORIGINS', () => {
    it.each([
      [undefined, []],
      ['', []],
      ['https://office.example', ['https://office.example']],
      [
        ' https://a.example , http://b.example:8080,',
        ['https://a.example', 'http://b.example:8080'],
      ],
    ])('reads %j as the list %j', (value, expected) => {
      // Arrange
      const input = { ...BASE, CUBO_ORIGINS: value };

      // Act
      const parsed = OfficeConfigSchema.parse(input);

      // Assert
      expect(parsed.CUBO_ORIGINS).toEqual(expected);
    });

    it.each([
      'office.example',
      'https://office.example/',
      'https://office.example/path',
      'not a url',
    ])('refuses %j, which is not an exact origin', (value) => {
      // Arrange
      const input = { ...BASE, CUBO_ORIGINS: value };

      // Act
      const parsed = OfficeConfigSchema.safeParse(input);

      // Assert
      expect(parsed.success).toBe(false);
    });
  });
});
