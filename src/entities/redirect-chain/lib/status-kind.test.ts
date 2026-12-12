import { describe, expect, it } from 'vitest';
import { getStatusKind } from './status-kind';

describe('getStatusKind', () => {
  it.each([
    [200, 'success'],
    [204, 'success'],
    [301, 'redirect'],
    [308, 'redirect'],
    [404, 'client-error'],
    [410, 'client-error'],
    [500, 'server-error'],
    [503, 'server-error'],
    [101, 'other'],
    [600, 'other'],
  ])('classifies %i as %s', (status, kind) => {
    expect(getStatusKind(status)).toBe(kind);
  });
});
