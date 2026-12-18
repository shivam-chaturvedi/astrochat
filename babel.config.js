const fs = require('fs');
const path = require('path');

function readEnvValue(key, fallback) {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return fallback;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = line.slice(0, eqIdx).trim();
    if (k !== key) continue;
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    return val || fallback;
  }
  return fallback;
}

function astroChatEnvPlugin({ types: t }) {
  return {
    visitor: {
      Identifier(nodePath) {
        if (
          nodePath.node.name === '__ASTROCHAT_ENV_FROM_DOTENV__' &&
          nodePath.isReferencedIdentifier()
        ) {
          const val = readEnvValue('APP_ENV', 'development');
          const normalized =
            val.trim().toLowerCase() === 'production'
              ? 'production'
              : 'development';
          nodePath.replaceWith(t.stringLiteral(normalized));
        }
      },
    },
  };
}

module.exports = function (api) {
  api.cache.using(() => {
    const envPath = path.join(__dirname, '.env');
    return fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  });
  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: [astroChatEnvPlugin, 'react-native-reanimated/plugin'],
  };
};
