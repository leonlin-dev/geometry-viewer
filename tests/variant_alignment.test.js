import assert from 'node:assert/strict';
import { normalizeCaseStem, matchCaseInManifest } from '../src/app/createGeometryViewerApp.js';

export const description = 'Multi-Kernel Variant Case Alignment';

export const tests = [
    {
        name: 'matches equivalent cases across different profile file extensions',
        fn: async () => {
            assert.equal(normalizeCaseStem('nested/pipe_01.solverA.json'), 'pipe_01');
            assert.equal(normalizeCaseStem('pipe_01.json'), 'pipe_01');

            const targetManifest = [
                { id: 'case_alpha', file: 'sub/case_alpha.backendB.json', name: 'Alpha' },
                { id: 'case_beta', file: 'sub/case_beta.backendB.json', name: 'Beta' }
            ];
            const matchedById = matchCaseInManifest(targetManifest, { id: 'case_beta', file: 'case_beta.backendA.json' });
            assert.equal(matchedById?.file, 'sub/case_beta.backendB.json');

            const matchedByStem = matchCaseInManifest(targetManifest, { file: 'dir/case_alpha.backendA.json' });
            assert.equal(matchedByStem?.id, 'case_alpha');
        }
    }
];
