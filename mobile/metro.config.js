const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const root = config.projectRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Expo's development environment module matches every root file starting with .env.
const serverOnly = new RegExp("^" + root + "[/\\\\](?:server(?:[/\\\\]|$)|\\.env\\.(?:api|qa)(?:[.-]|$))");
config.resolver.blockList = config.resolver.blockList.concat(serverOnly);

module.exports = config;
