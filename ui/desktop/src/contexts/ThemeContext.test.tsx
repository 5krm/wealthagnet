import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../utils/settings';
import { ThemeProvider, useTheme } from './ThemeContext';

function CurrentTheme() {
  const { userThemePreference, resolvedThemeId } = useTheme();
  return <output>{`${userThemePreference}: ${resolvedThemeId}`}</output>;
}

describe('ThemeProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { savedTheme: null, useSystemTheme: false, expected: 'dark: dark' },
    { savedTheme: undefined, useSystemTheme: false, expected: 'dark: dark' },
    { savedTheme: 'retired-theme', useSystemTheme: false, expected: 'dark: dark' },
    { savedTheme: 'constructor', useSystemTheme: false, expected: 'dark: dark' },
    { savedTheme: 'aura', useSystemTheme: false, expected: 'aura: aura' },
    { savedTheme: null, useSystemTheme: true, expected: 'system: dark' },
  ])(
    'resolves saved theme $savedTheme with useSystemTheme=$useSystemTheme',
    async ({ savedTheme, useSystemTheme, expected }) => {
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      vi.mocked(window.electron.getSetting)
        .mockResolvedValueOnce(useSystemTheme)
        .mockResolvedValueOnce(savedTheme as Settings['theme']);

      await act(async () => {
        render(<CurrentTheme />, { wrapper: ThemeProvider });
      });

      expect(screen.getByRole('status')).toHaveTextContent(expected);
    }
  );
});
