import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Viewer3D } from '../src/core/Viewer3D.js';
import { CanonicalSceneModel } from '../src/protocol/CanonicalSceneModel.js';
import { buildPointCloud } from '../src/core/PrimitiveFactory.js';

export const description = 'Viewer3D Layer 0 & Generic Overlay Manager';

export const tests = [
    {
        name: 'loads canonical v2 model with mesh, scalarField, frames, and recenters bbox',
        fn: async () => {
            const viewer = new Viewer3D();
            const model = new CanonicalSceneModel({
                id: 'tri_frames',
                mesh: {
                    vertices: [10, 0, 0, 12, 0, 0, 10, 2, 0],
                    indices: [0, 1, 2]
                },
                scalarField: {
                    name: 'err',
                    range: [0, 1],
                    values: [0.0, 0.5, 1.0]
                },
                frames: {
                    type: 'RMF',
                    stations: [
                        { u: 0, origin: [10, 0, 0], tangent: [0, 0, 1], normal: [1, 0, 0], binormal: [0, 1, 0] }
                    ]
                }
            });
            const res = viewer.loadScene(model);
            assert.ok(res.surfaceLabels.includes('Frames'));
            assert.ok(viewer.mesh);
            assert.ok(viewer.mesh.geometry.getAttribute('color'));
            assert.ok(viewer.worldOffset.length() > 0);
            viewer.dispose();
        }
    },
    {
        name: 'registers, toggles, and disposes custom overlay layers cleanly',
        fn: async () => {
            const viewer = new Viewer3D();
            const model = new CanonicalSceneModel({
                id: 'layer_test',
                mesh: { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] }
            });
            viewer.loadScene(model);
            const cloud = buildPointCloud([[0, 0, 0], [1, 1, 1]], { color: 0xff00ff });
            const grp = new THREE.Group();
            grp.add(cloud);
            viewer.registerLayer('custom_cloud', grp, { label: 'Custom Cloud', visible: false });
            assert.deepEqual(viewer.getLayerKeys(), ['custom_cloud']);
            assert.equal(viewer.getLayer('custom_cloud').group.visible, false);
            assert.equal(viewer.setLayerVisibility('custom_cloud', true), true);
            assert.equal(viewer.getLayer('custom_cloud').group.visible, true);

            viewer.clearScene();
            assert.deepEqual(viewer.getLayerKeys(), []);
            viewer.dispose();
        }
    }
];
