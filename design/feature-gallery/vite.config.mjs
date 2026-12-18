import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const local = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  server: { fs: { allow: [local('../../')] } },
  resolve: {
    alias: [
      { find: '@getpaseo/plugin/client/ui', replacement: local('./ui.jsx') },
      { find: '@getpaseo/plugin/client', replacement: local('./sdk.js') },
      { find: '@getpaseo/plugin', replacement: local('./sdk.js') },
      { find: 'react-native', replacement: 'react-native-web' },
    ],
    dedupe: ['react', 'react-dom', 'react-native-web', 'zod', '@noble/ciphers', '@noble/curves', '@noble/hashes', '@scure/base'],
  },
  esbuild: { jsx: 'automatic' },
});
