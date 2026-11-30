import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { geometryViewerVitePlugin } from './vite/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
    server: {
        host: true,
        port: 3000,
        open: false
    },
    build: {
        outDir: 'dist',
        rollupOptions: {
            input: {
                main: path.resolve(__dirname, 'index.html')
            }
        }
    },
    plugins: [
        geometryViewerVitePlugin({
            rootDir: __dirname,
            manifestStrategy: 'static'
        })
    ]
});
