import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import {
  DARK_COLORS,
  LIGHT_COLORS,
  ThemeColors,
  ThemeMode,
  ThemePreference,
} from './tokens';

interface ThemeContextValue {
  mode: ThemeMode;
  preference: ThemePreference;
  colors: ThemeColors;
  setPreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  // Default to 'dark' matching index.html (<html data-theme="dark">), while supporting light & system
  const [preference, setPreference] = useState<ThemePreference>('dark');

  const mode: ThemeMode = useMemo(() => {
    if (preference === 'system') {
      return systemScheme === 'light' ? 'light' : 'dark';
    }
    return preference;
  }, [preference, systemScheme]);

  const colors = mode === 'light' ? LIGHT_COLORS : DARK_COLORS;

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      preference,
      colors,
      setPreference,
      toggleTheme: () =>
        setPreference(prev =>
          prev === 'dark' || (prev === 'system' && mode === 'dark')
            ? 'light'
            : 'dark',
        ),
    }),
    [mode, preference, colors],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
