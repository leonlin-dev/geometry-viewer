import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STPImporter } from '../src/ingestion/STPImporter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const description = 'STPImporter (STEP B-Rep Triangulation)';

export const tests = [
    {
        name: 'parses test_box.stp into valid vertices, normals, and triangle indices',
        fn: async () => {
            const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'test_box.stp'), 'utf-8');
            const parsed = STPImporter.parse(text);
            assert.ok(parsed.vertices.length > 0);
            assert.equal(parsed.vertices.length % 3, 0);
            assert.equal(parsed.indices.length % 3, 0);
            assert.equal(parsed.normals.length, parsed.vertices.length);
            const geom = STPImporter.toBufferGeometry(parsed);
            assert.ok(geom.getAttribute('position'));
        }
    },
    {
        name: 'handles empty input gracefully',
        fn: async () => {
            const parsed = STPImporter.parse('');
            assert.deepEqual(parsed.vertices, []);
            assert.deepEqual(parsed.indices, []);
        }
    }
];
