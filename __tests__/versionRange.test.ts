import { parseAppVersion, satisfiesAppVersionRange } from '../src/utils/versionRange';

describe('versionRange', () => {
  test('parses valid version strings', () => {
    expect(parseAppVersion('1')).toEqual([1, 0, 0]);
    expect(parseAppVersion('1.2')).toEqual([1, 2, 0]);
    expect(parseAppVersion('1.2.3')).toEqual([1, 2, 3]);
    expect(parseAppVersion('invalid')).toBeNull();
  });

  test('matches supported comparators and fails closed on invalid input', () => {
    expect(satisfiesAppVersionRange('1.0.0', '*')).toBe(true);
    expect(satisfiesAppVersionRange('1.2.0', '>=1.0.0')).toBe(true);
    expect(satisfiesAppVersionRange('0.9.9', '>=1.0.0')).toBe(false);
    expect(satisfiesAppVersionRange('1.5.0', '>=1.2.0 <2.0.0')).toBe(true);
    expect(satisfiesAppVersionRange('2.0.0', '>=1.2.0 <2.0.0')).toBe(false);
    expect(satisfiesAppVersionRange('1.4.2', '1.4.2')).toBe(true);
    expect(satisfiesAppVersionRange('1.4.2', '^1.4.0')).toBe(false);
  });
});
