import assert from 'node:assert/strict';
import { StateStore } from '../src/workspace/StateStore.js';
import { WorkspaceManager } from '../src/workspace/WorkspaceManager.js';
import { CanonicalSceneModel } from '../src/protocol/CanonicalSceneModel.js';

export const description = 'WorkspaceManager & StateStore (Layer 3)';

function createMockTabStrip() {
    const children = [];
    return {
        children,
        appendChild(el) { el.parentNode = this; children.push(el); },
        insertBefore(el, ref) {
            el.parentNode = this;
            const idx = children.indexOf(ref);
            if (idx >= 0) children.splice(idx, 0, el);
            else children.push(el);
        },
        removeChild(el) {
            const idx = children.indexOf(el);
            if (idx >= 0) { children.splice(idx, 1); el.parentNode = null; }
        },
        querySelectorAll(sel) {
            if (sel === '.workspace-tab') return children.filter((c) => c.className?.includes('workspace-tab'));
            return [];
        },
        querySelector(sel) {
            if (sel === '#data-variant-toggle') return children.find((c) => c.id === 'data-variant-toggle') || null;
            return null;
        }
    };
}

export const tests = [
    {
        name: 'StateStore publishes reactive change events',
        fn: async () => {
            const store = new StateStore();
            let observed = null;
            store.subscribe('change:activeTab', ({ value }) => { observed = value; });
            store.set('activeTab', 'frames');
            assert.equal(observed, 'frames');
        }
    },
    {
        name: 'WorkspaceManager activates registered panels conditionally by model capability',
        fn: async () => {
            const store = new StateStore();
            const tabStrip = createMockTabStrip();
            const manager = new WorkspaceManager({ tabStrip, store });
            manager.registerPanel({
                id: 'frames',
                title: 'Frames',
                containerId: 'frames-container',
                isApplicable: (m) => m && m.hasFrames()
            });

            const meshOnly = new CanonicalSceneModel({ id: 'm1', mesh: { vertices: [0, 0, 0] } });
            manager.syncTabs(meshOnly);
            assert.deepEqual(tabStrip.querySelectorAll('.workspace-tab').map((t) => t.dataset.tab), ['scene']);

            const withFrames = new CanonicalSceneModel({
                id: 'm2',
                frames: { type: 'RMF', stations: [{ u: 0, origin: [0, 0, 0], tangent: [0, 0, 1], normal: [1, 0, 0], binormal: [0, 1, 0] }] }
            });
            manager.syncTabs(withFrames);
            assert.deepEqual(tabStrip.querySelectorAll('.workspace-tab').map((t) => t.dataset.tab), ['scene', 'frames']);
        }
    }
];
