declare const process:
  | { env?: Record<string, string | undefined> }
  | undefined;
declare const __ASTROCHAT_ENV_FROM_DOTENV__: string | undefined;

export type AstroChatAppEnv = 'development' | 'production';

export function resolveAppEnv(raw?: string | null): AstroChatAppEnv {
  return raw?.trim().toLowerCase() === 'production'
    ? 'production'
    : 'development';
}

const runtimeOverride =
  typeof process !== 'undefined' ? process.env?.ASTROCHAT_APP_ENV : undefined;
const bundledEnv =
  typeof __ASTROCHAT_ENV_FROM_DOTENV__ !== 'undefined'
    ? __ASTROCHAT_ENV_FROM_DOTENV__
    : undefined;

/**
 * Controlled via `.env` (`APP_ENV=development` or `APP_ENV=production`).
 * Injected at bundle time via `babel.config.js`.
 */
export const APP_ENV: AstroChatAppEnv = resolveAppEnv(
  runtimeOverride ?? bundledEnv ?? 'production',
);

export function getAppEnv(): AstroChatAppEnv {
  const dynamicRuntime =
    typeof process !== 'undefined' ? process.env?.ASTROCHAT_APP_ENV : undefined;
  return resolveAppEnv(dynamicRuntime ?? APP_ENV);
}

export function isDevelopmentEnv(): boolean {
  return getAppEnv() === 'development';
}
