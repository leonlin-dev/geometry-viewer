import assert from 'node:assert/strict';
import { BaseAdapter, CanonicalV2Adapter, AdapterRegistry } from '../src/adapters/index.js';
import { CanonicalSceneModel } from '../src/protocol/CanonicalSceneModel.js';

export const description = 'AdapterRegistry & CanonicalV2Adapter (Layer 2)';

export const tests = [
    {
        name: 'resolves custom higher-priority adapter before built-in CanonicalV2Adapter',
        fn: async () => {
            class CustomAdapter extends BaseAdapter {
                constructor() { super('CustomAdapter'); }
                canAdapt(raw) { return Boolean(raw && raw.custom_marker); }
                adapt(raw) {
                    return new CanonicalSceneModel({
                        id: 'custom_id',
                        name: 'Custom Adapted',
                        extensions: { marker: raw.custom_marker }
                    });
                }
            }
            const registry = new AdapterRegistry();
            registry.register(new CustomAdapter(), { priority: 20 });

            const custom = registry.resolve({ custom_marker: 'abc', geometry: {} });
            assert.equal(custom.name, 'CustomAdapter');
            const model = custom.adapt({ custom_marker: 'abc' });
            assert.equal(model.extensions.marker, 'abc');

            const fallback = registry.resolve({ version: '2.0', geometry: { mesh: { vertices: [] } } });
            assert.equal(fallback.name, 'CanonicalV2Adapter');
            assert.ok(fallback instanceof CanonicalV2Adapter);
        }
    },
    {
        name: 'normalizeManifest preserves canonical id across varied file extensions',
        fn: async () => {
            const adapter = new CanonicalV2Adapter();
            const entries = adapter.normalizeManifest({
                cases: [
                    { case: 'pipe_straight', output: 'nested/pipe_straight.solverA.json', verdict: 'OK' }
                ]
            });
            assert.equal(entries.length, 1);
            assert.equal(entries[0].id, 'pipe_straight');
            assert.equal(entries[0].file, 'nested/pipe_straight.solverA.json');
            assert.deepEqual(entries[0].tags, ['OK']);
        }
    }
];
