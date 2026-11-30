/**
 * viewer.config loader (domain-agnostic).
 *
 * Supports two runtime modes:
 *   - mode = "directory": serve manifest & scene files from configured directories
 *   - mode = "protocol":  WebSocket server accepting pushed envelopes from apps
 *
 * Supports an optional local overlay file (default: viewer.config.local.json)
 * so machine-specific or private profile paths can be injected at runtime
 * without polluting tracked repository config.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

export const DEFAULT_CONFIG = Object.freeze({
    $schema_version: '1.0',
    mode: 'directory',
    profile: 'sample-gallery',
    profiles: {
        'sample-gallery': {
            label: 'Sample Gallery',
            description: 'Built-in neutral v2 canonical geometry samples.',
            url_prefix: '/sample-data',
            manifest_path: 'manifest.json',
            data_root: './sample-data'
        },
        'mock-demo': {
            label: 'Mock Fixtures',
            description: 'Built-in parametric surface and moving-frame mock fixtures.',
            url_prefix: '/mock-data',
            manifest_path: 'manifest.json',
            data_root: './src/mock'
        }
    },
    server: {
        host: '127.0.0.1',
        port: 8090,
        ingest_path: '/ingest',
        viewer_path: '/viewer'
    }
});

let _cached = null;

function mergeConfig(base, overlay) {
    if (!overlay || typeof overlay !== 'object') return base;
    return {
        ...base,
        ...overlay,
        profiles: {
            ...(base.profiles || {}),
            ...(overlay.profiles || {})
        },
        server: {
            ...(base.server || {}),
            ...(overlay.server || {})
        }
    };
}

function readJsonStrippingBom(filePath) {
    const rawText = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
    return JSON.parse(rawText);
}

export function loadViewerConfig(opts = {}) {
    if (_cached && !opts.force && !opts.configPath && !opts.cwd) return _cached;
    const rootDir = opts.cwd || process.cwd();
    const configPath = opts.configPath ?? path.resolve(rootDir, 'viewer.config.json');
    let raw;
    try {
        raw = readJsonStrippingBom(configPath);
    } catch (e) {
        if (e && e.code === 'ENOENT') {
            console.warn(`[viewer-config] ${configPath} not found; using built-in default.`);
            raw = DEFAULT_CONFIG;
        } else if (e instanceof SyntaxError) {
            throw new Error(`[viewer-config] ${configPath} is not valid JSON: ${e.message}`);
        } else {
            throw e;
        }
    }

    const overlayPath = opts.localOverlayPath
        ?? process.env.GEOMETRY_VIEWER_LOCAL_CONFIG
        ?? path.resolve(path.dirname(configPath), 'viewer.config.local.json');
    if (overlayPath && fs.existsSync(overlayPath)) {
        try {
            const overlay = readJsonStrippingBom(overlayPath);
            raw = mergeConfig(raw, overlay);
        } catch (e) {
            throw new Error(`[viewer-config] ${overlayPath} is not valid JSON: ${e.message}`);
        }
    }

    const frozen = Object.freeze(raw);
    if (!opts.configPath && !opts.cwd) _cached = frozen;
    return frozen;
}

function _validateMode(cfg) {
    if (cfg.mode !== 'directory' && cfg.mode !== 'protocol') {
        throw new Error(
            `[viewer-config] mode must be 'directory' or 'protocol', got ${JSON.stringify(cfg.mode)}`
        );
    }
}

export function listDirectoryProfiles(opts = {}) {
    const cfg = loadViewerConfig(opts);
    _validateMode(cfg);
    if (cfg.mode !== 'directory') {
        throw new Error(
            `[viewer-config] listDirectoryProfiles() called but mode=${JSON.stringify(cfg.mode)}`
        );
    }
    const viewerRoot = path.resolve(opts.cwd || process.cwd());
    const out = [];
    for (const [name, profile] of Object.entries(cfg.profiles || {})) {
        out.push({
            name,
            label: profile.label || name,
            description: profile.description || '',
            url_prefix: profile.url_prefix || `/data/${name}`,
            manifest_path: profile.manifest_path || 'manifest.json',
            manifest_strategy: profile.manifest_strategy || null,
            record_extensions: Array.isArray(profile.record_extensions) ? profile.record_extensions : null,
            variant_group: profile.variant_group || null,
            data_root: _resolveDataRoot(viewerRoot, profile),
            data_root_relative: profile.data_root
        });
    }
    return out;
}

export function getDirectoryProfile(opts = {}) {
    const cfg = loadViewerConfig(opts);
    const profiles = listDirectoryProfiles(opts);
    const name = opts.profile || cfg.profile;
    const match = profiles.find((p) => p.name === name);
    if (!match) {
        throw new Error(
            `[viewer-config] active profile '${name}' not found in profiles: ` +
            profiles.map((p) => p.name).join(', ')
        );
    }
    return match;
}

export function getProtocolServerConfig(opts = {}) {
    const cfg = loadViewerConfig(opts);
    _validateMode(cfg);
    if (cfg.mode !== 'protocol') {
        throw new Error(
            `[viewer-config] getProtocolServerConfig() called but mode=${JSON.stringify(cfg.mode)}`
        );
    }
    const s = cfg.server || {};
    return {
        host: s.host || '127.0.0.1',
        port: typeof s.port === 'number' ? s.port : 8090,
        ingest_path: s.ingest_path || '/ingest',
        viewer_path: s.viewer_path || '/viewer'
    };
}

export function getRuntimeConfig(opts = {}) {
    const cfg = loadViewerConfig(opts);
    _validateMode(cfg);
    if (cfg.mode === 'directory') {
        const profiles = {};
        for (const [name, p] of Object.entries(cfg.profiles || {})) {
            const grp = p.variant_group || p.group;
            profiles[name] = {
                label: p.label || name,
                description: p.description || '',
                url_prefix: p.url_prefix || `/data/${name}`,
                manifest_path: p.manifest_path || 'manifest.json',
                ...(grp ? { variant_group: grp } : {})
            };
        }
        return {
            $schema_version: cfg.$schema_version || '1.0',
            mode: 'directory',
            profile: cfg.profile,
            profiles,
            ...(cfg.legend ? { legend: cfg.legend } : {})
        };
    }
    const s = cfg.server || {};
    return {
        $schema_version: cfg.$schema_version || '1.0',
        mode: 'protocol',
        server: {
            host: s.host || '127.0.0.1',
            port: typeof s.port === 'number' ? s.port : 8090,
            ingest_path: s.ingest_path || '/ingest',
            viewer_path: s.viewer_path || '/viewer'
        }
    };
}

function _resolveDataRoot(root, profile) {
    if (!profile.data_root) return null;
    return path.isAbsolute(profile.data_root)
        ? profile.data_root
        : path.resolve(root, profile.data_root);
}

export function _resetCacheForTest() {
    _cached = null;
}
