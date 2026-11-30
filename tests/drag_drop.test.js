import assert from 'node:assert/strict';
import { DragDropHandler } from '../src/ingestion/DragDropHandler.js';

export const description = 'DragDropHandler';

export const tests = [
    {
        name: 'parses dropped JSON file and rejects invalid extensions',
        fn: async () => {
            let loaded = null;
            const handler = new DragDropHandler({
                target: { addEventListener() {}, removeEventListener() {} },
                onFileLoaded: (p) => { loaded = p; }
            });
            await handler.handleFile({
                name: 'scene.json',
                text: async () => JSON.stringify({ version: '2.0', geometry: {} })
            });
            assert.equal(loaded.type, 'json');
            assert.equal(loaded.data.version, '2.0');

            await assert.rejects(() => handler.handleFile({ name: 'bad.txt', text: async () => '' }));
        }
    }
];
