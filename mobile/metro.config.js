const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, "../shared")];
const root = config.projectRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Expo's development environment module matches every root file starting with .env.
const serverOnly = new RegExp("^" + root + "[/\\\\](?:server(?:[/\\\\]|$)|\\.env\\.(?:api|qa)(?:[.-]|$))");
config.resolver.blockList = config.resolver.blockList.concat(serverOnly);

module.exports = config;
