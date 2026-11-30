import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadViewerConfig, getRuntimeConfig, listDirectoryProfiles } from '../config/loader.js';
import { buildMergedManifest } from '../vite/plugin.js';

export const description = 'Config Loader & Vite Bridge Overlay';

export const tests = [
    {
        name: 'loads base config and merges local overlay without leaking data_root to runtime',
        fn: async () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-cfg-'));
            try {
                fs.writeFileSync(path.join(tmpDir, 'viewer.config.json'), JSON.stringify({
                    mode: 'directory',
                    profile: 'kernel-a',
                    profiles: {
                        'kernel-a': { label: 'Kernel A', url_prefix: '/ka', data_root: './ka' }
                    }
                }));
                fs.writeFileSync(path.join(tmpDir, 'viewer.config.local.json'), JSON.stringify({
                    profile: 'kernel-b',
                    profiles: {
                        'kernel-b': { label: 'Kernel B', url_prefix: '/kb', data_root: './kb' }
                    }
                }));

                const merged = loadViewerConfig({ cwd: tmpDir, force: true });
                assert.equal(merged.profile, 'kernel-b');
                assert.ok(merged.profiles['kernel-a']);
                assert.ok(merged.profiles['kernel-b']);

                const runtime = getRuntimeConfig({ cwd: tmpDir, force: true });
                assert.equal(runtime.profiles['kernel-a'].data_root, undefined);
                assert.equal(runtime.profiles['kernel-b'].label, 'Kernel B');

                const profiles = listDirectoryProfiles({ cwd: tmpDir, force: true });
                assert.equal(profiles.length, 2);
            } finally {
                fs.rmSync(tmpDir, { recursive: true, force: true });
            }
        }
    },
    {
        name: 'buildMergedManifest scans custom record extensions',
        fn: async () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gv-manifest-'));
            try {
                fs.writeFileSync(path.join(tmpDir, 'c01.solverA.json'), JSON.stringify({
                    case: 'c01',
                    verdict: 'OK',
                    detail: 'pass'
                }));
                const manifest = buildMergedManifest(tmpDir, ['.solverA.json']);
                assert.equal(manifest.summary.total, 1);
                assert.equal(manifest.cases[0].id, 'c01');
                assert.equal(manifest.cases[0].file, 'c01.solverA.json');
            } finally {
                fs.rmSync(tmpDir, { recursive: true, force: true });
            }
        }
    }
];
