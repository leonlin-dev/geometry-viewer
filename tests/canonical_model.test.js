import assert from 'node:assert/strict';
import { CanonicalSceneModel } from '../src/protocol/CanonicalSceneModel.js';

export const description = 'CanonicalSceneModel (Layer 1)';

export const tests = [
    {
        name: 'detects mesh, nurbs, frames, scalarField, layers, and streams independently',
        fn: async () => {
            const empty = new CanonicalSceneModel({ id: 'empty' });
            assert.equal(empty.hasMesh(), false);
            assert.equal(empty.hasNurbs(), false);
            assert.equal(empty.hasFrames(), false);
            assert.equal(empty.hasScalarField(), false);
            assert.equal(empty.hasCustomLayers(), false);
            assert.equal(empty.hasStreams(), false);

            const rich = new CanonicalSceneModel({
                id: 'rich',
                mesh: { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
                nurbs: { curves: [{ degree: 1, knots: [0, 0, 1, 1], control_points: [] }], surfaces: [] },
                frames: { type: 'RMF', stations: [{ u: 0, origin: [0, 0, 0], tangent: [0, 0, 1], normal: [1, 0, 0], binormal: [0, 1, 0] }] },
                scalarField: { values: [0.1, 0.2, 0.3] },
                layers: [{ id: 'custom_pts', points: [[0, 0, 0]] }],
                streams: [{ id: 'solver-a' }],
                extensions: { customKey: 42 }
            });
            assert.equal(rich.hasMesh(), true);
            assert.equal(rich.hasNurbs(), true);
            assert.equal(rich.hasFrames(), true);
            assert.equal(rich.hasScalarField(), true);
            assert.equal(rich.hasCustomLayers(), true);
            assert.equal(rich.hasStreams(), true);
            assert.equal(rich.extensions.customKey, 42);
        }
    }
];
