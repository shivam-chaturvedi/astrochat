const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const envPath = path.join(__dirname, '.env');
const envContents = fs.existsSync(envPath)
  ? fs.readFileSync(envPath, 'utf8').trim()
  : 'no-env';
const envHash = crypto
  .createHash('sha256')
  .update(envContents)
  .digest('hex')
  .slice(0, 12);

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  cacheVersion: `astrochat-${envHash}`,
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
