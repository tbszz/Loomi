module.exports = {
  appId: 'com.resumeprotocol.desktop',
  productName: 'Loomi',
  directories: { output: 'release', buildResources: 'desktop/assets' },
  asar: true,
  // Server resources and every dependency are real files: SDK native CLI,
  // Playwright drivers and PDF workers need this.
  asarUnpack: ['server/**', 'src/*.js', 'dist/**', 'desktop/server-entry.js', 'desktop/assets/**', 'scripts/**', 'knowledge/**', 'skills/**', '.claude/**', 'node_modules/**'],
  files: [
    'dist/**', 'server/**', 'src/*.js', 'desktop/main.js', 'desktop/core.js', 'desktop/preload.cjs', 'desktop/server-entry.js', 'desktop/assets/**',
    'scripts/hiring-radar-bridge.py', 'scripts/lib/**', 'knowledge/**', 'skills/**', '.claude/skills/**', 'package.json',
    '!**/*.test.*', '!**/__tests__/**', '!**/test/**', '!**/tests/**', '!**/*.map', '!**/__pycache__/**', '!**/*.pyc',
    '!data/**', '!tmp/**', '!output/**', '!competitor-analysis/**', '!.scan/**', '!release/**', '!**/.env*',
  ],
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'desktop/assets/icon.ico', artifactName: 'Loomi-${version}-Setup-${arch}.${ext}' },
  // Unsigned local builds are ad-hoc signed ('-'), which Apple silicon requires to launch at all.
  // A distributable build needs a Developer ID identity and notarization instead.
  mac: { target: [{ target: 'dmg', arch: ['arm64'] }], icon: 'desktop/assets/icon.png', category: 'public.app-category.productivity', identity: process.env.CSC_NAME || '-', hardenedRuntime: Boolean(process.env.CSC_NAME), artifactName: 'Loomi-${version}-${arch}.${ext}' },
  dmg: { title: 'Loomi ${version}' },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true, deleteAppDataOnUninstall: false },
};
