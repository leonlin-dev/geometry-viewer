/**
 * vite/plugin.js — Configurable Directory Bridge Vite Plugin
 *
 * Mounts HTTP endpoints for each directory profile declared in viewer.config.json
 * (+ optional viewer.config.local.json overlay) and injects __VIEWER_CONFIG__.
 *
 * Performance:
 *   - Uses an incremental per-file (mtimeMs, size) cache + serialized JSON cache
 *     per dataRoot, invalidated via fs.watch (with a short fallback TTL).
 *   - Pre-warms existing merge_disk profiles asynchronously in non-blocking batches
 *     after dev server startup so kernel switching is near-instant (<5ms).
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
    loadViewerConfig,
    listDirectoryProfiles,
    getRuntimeConfig
} from '../config/loader.js';

function isUnderRoot(candidate, root) {
    if (!root) return false;
    const rel = path.relative(root, candidate);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isManifestRequest(urlPath) {
    return /manifest[^/]*\.json$/i.test(urlPath);
}

// Per-(dataRoot + exts) manifest cache
const _manifestCaches = new Map();

function getCacheEntry(dataRoot, exts) {
    const key = `${path.resolve(dataRoot)}::${exts.join(',')}`;
    let state = _manifestCaches.get(key);
    if (!state) {
        state = {
            fileIndex: new Map(), // rel -> { mtimeMs, size, entry }
            cachedJson: null,
            dirty: true,
            lastBuildAt: 0,
            watching: false,
            inFlight: null
        };
        _manifestCaches.set(key, state);
    }
    if (!state.watching && fs.existsSync(dataRoot)) {
        state.watching = true;
        try {
            const watcher = fs.watch(dataRoot, { recursive: true }, () => {
                state.dirty = true;
            });
            watcher.unref?.();
        } catch (_) {
            /* fallback to TTL */
        }
    }
    return state;
}

function parseCaseRecordToEntry(rawText, rel, cidFromFile) {
    const rec = JSON.parse(rawText);
    const id =
        (typeof rec.case === 'string' && rec.case) ||
        (typeof rec.caseId === 'string' && rec.caseId) ||
        (typeof rec.id === 'string' && rec.id) ||
        (typeof rec.metadata?.id === 'string' && rec.metadata.id) ||
        cidFromFile;
    return {
        id,
        case: id,
        name: rec.caseName || rec.metadata?.name || rec.name || id,
        status: rec.verdict || '?',
        tags: Array.isArray(rec.tags)
            ? rec.tags
            : (Array.isArray(rec.metadata?.tags)
                ? rec.metadata.tags
                : (rec.verdict ? [rec.verdict] : [])),
        file: rel,
        output: rel
    };
}

function finalizeManifestObject(base, byId) {
    const cases = Array.from(byId.values()).sort((a, b) => {
        const ka = a.id || a.case || '';
        const kb = b.id || b.case || '';
        return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    const summary = {};
    for (const e of cases) {
        const st = e.status || '?';
        summary[st] = (summary[st] || 0) + 1;
    }
    summary.total = cases.length;
    return { cases, summary, notes: base.notes || '' };
}

function readBaseManifestSync(dataRoot) {
    let base = { cases: [], summary: {}, notes: '' };
    const manifestPath = path.join(dataRoot, 'manifest.json');
    try {
        if (fs.existsSync(manifestPath)) {
            const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (Array.isArray(parsed)) base.cases = parsed;
            else if (parsed && Array.isArray(parsed.cases)) base = parsed;
        }
    } catch (_) { /* fall back to disk scan alone */ }
    return base;
}

export function buildMergedManifest(dataRoot, recordExtensions = ['.json']) {
    const exts = Array.isArray(recordExtensions) && recordExtensions.length > 0
        ? recordExtensions
        : ['.json'];
    const state = getCacheEntry(dataRoot, exts);
    const now = Date.now();
    if (!state.dirty && state.cachedJson && (now - state.lastBuildAt) < 15000) {
        return JSON.parse(state.cachedJson);
    }

    const base = readBaseManifestSync(dataRoot);
    const byId = new Map();
    for (const e of base.cases) {
        if (!e || typeof e !== 'object') continue;
        const id = e.id || e.case || e.caseId;
        if (typeof id === 'string' && id) byId.set(id, e);
    }

    const seenRels = new Set();
    const walk = (dir) => {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_) {
            return;
        }
        for (const ent of entries) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) {
                walk(full);
                continue;
            }
            if (isManifestRequest(ent.name)) continue;
            const ext = exts.find((e) => ent.name.endsWith(e));
            if (!ext) continue;

            const rel = path.relative(dataRoot, full).split(path.sep).join('/');
            seenRels.add(rel);
            try {
                const st = fs.statSync(full);
                const cached = state.fileIndex.get(rel);
                if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
                    byId.set(cached.entry.id, cached.entry);
                    continue;
                }
                const cidFromFile = rel.slice(0, -ext.length);
                const entry = parseCaseRecordToEntry(fs.readFileSync(full, 'utf8'), rel, cidFromFile);
                state.fileIndex.set(rel, { mtimeMs: st.mtimeMs, size: st.size, entry });
                byId.set(entry.id, entry);
            } catch (_) { /* unreadable record: skip */ }
        }
    };
    walk(dataRoot);

    for (const rel of state.fileIndex.keys()) {
        if (!seenRels.has(rel)) state.fileIndex.delete(rel);
    }

    const result = finalizeManifestObject(base, byId);
    state.cachedJson = JSON.stringify(result);
    state.dirty = false;
    state.lastBuildAt = Date.now();
    return result;
}

export async function getMergedManifestJsonAsync(dataRoot, recordExtensions = ['.json']) {
    const exts = Array.isArray(recordExtensions) && recordExtensions.length > 0
        ? recordExtensions
        : ['.json'];
    const state = getCacheEntry(dataRoot, exts);
    const now = Date.now();
    if (!state.dirty && state.cachedJson && (now - state.lastBuildAt) < 15000) {
        return state.cachedJson;
    }
    if (state.inFlight) {
        return state.inFlight;
    }

    state.inFlight = (async () => {
        try {
            const base = readBaseManifestSync(dataRoot);
            const byId = new Map();
            for (const e of base.cases) {
                if (!e || typeof e !== 'object') continue;
                const id = e.id || e.case || e.caseId;
                if (typeof id === 'string' && id) byId.set(id, e);
            }

            const files = [];
            const walkAsync = async (dir) => {
                let entries;
                try {
                    entries = await fsp.readdir(dir, { withFileTypes: true });
                } catch (_) {
                    return;
                }
                for (const ent of entries) {
                    const full = path.join(dir, ent.name);
                    if (ent.isDirectory()) {
                        await walkAsync(full);
                        continue;
                    }
                    if (isManifestRequest(ent.name)) continue;
                    const ext = exts.find((e) => ent.name.endsWith(e));
                    if (ext) files.push({ full, ext });
                }
            };
            await walkAsync(dataRoot);

            const seenRels = new Set();
            const BATCH = 128;
            for (let i = 0; i < files.length; i += BATCH) {
                const slice = files.slice(i, i + BATCH);
                await Promise.all(slice.map(async ({ full, ext }) => {
                    const rel = path.relative(dataRoot, full).split(path.sep).join('/');
                    seenRels.add(rel);
                    try {
                        const st = await fsp.stat(full);
                        const cached = state.fileIndex.get(rel);
                        if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
                            byId.set(cached.entry.id, cached.entry);
                            return;
                        }
                        const cidFromFile = rel.slice(0, -ext.length);
                        const raw = await fsp.readFile(full, 'utf8');
                        const entry = parseCaseRecordToEntry(raw, rel, cidFromFile);
                        state.fileIndex.set(rel, { mtimeMs: st.mtimeMs, size: st.size, entry });
                        byId.set(entry.id, entry);
                    } catch (_) { /* unreadable record: skip */ }
                }));
            }

            for (const rel of state.fileIndex.keys()) {
                if (!seenRels.has(rel)) state.fileIndex.delete(rel);
            }

            const result = finalizeManifestObject(base, byId);
            state.cachedJson = JSON.stringify(result);
            state.dirty = false;
            state.lastBuildAt = Date.now();
            return state.cachedJson;
        } finally {
            state.inFlight = null;
        }
    })();

    return state.inFlight;
}

function makeDataBridge(profile, defaultExts, defaultStrategy) {
    const exts = profile.record_extensions || defaultExts;
    const strategy = profile.manifest_strategy || defaultStrategy;

    return function dataBridge(req, res, next) {
        if (!profile.data_root) {
            next();
            return;
        }
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        const cleanRel = urlPath.replace(/^\/+/, '');
        const target = path.normalize(path.join(profile.data_root, cleanRel));

        if (!isUnderRoot(target, profile.data_root)) {
            res.statusCode = 403;
            res.end('Forbidden: path escapes data root');
            return;
        }

        if (isManifestRequest(urlPath) && strategy === 'merge_disk') {
            getMergedManifestJsonAsync(profile.data_root, exts)
                .then((jsonText) => {
                    res.setHeader('Content-Type', 'application/json');
                    res.setHeader('Cache-Control', 'no-store');
                    res.end(jsonText);
                })
                .catch((err) => {
                    res.statusCode = 500;
                    res.end(String(err?.message || err));
                });
            return;
        }

        fs.stat(target, (err, stat) => {
            if (err || !stat.isFile()) {
                res.statusCode = 404;
                res.end(`Not found: ${urlPath}`);
                return;
            }
            if (target.endsWith('.json')) {
                res.setHeader('Content-Type', 'application/json');
                res.setHeader('Cache-Control', 'no-store');
            }
            fs.createReadStream(target).pipe(res);
        });
    };
}

export function geometryViewerVitePlugin(options = {}) {
    const rootDir = options.rootDir || process.cwd();
    const loaderOpts = {
        cwd: rootDir,
        configPath: options.configPath,
        localOverlayPath: options.localOverlayPath,
        force: true
    };
    const cfg = loadViewerConfig(loaderOpts);
    const runtimeCfg = getRuntimeConfig(loaderOpts);
    const defaultExts = (Array.isArray(cfg.record_extensions) && cfg.record_extensions.length > 0)
        ? cfg.record_extensions
        : (options.recordExtensions || ['.json']);
    const defaultStrategy = options.manifestStrategy || 'static';

    function mountBridge(server) {
        if (cfg.mode !== 'directory') {
            console.info(
                '[geometry-viewer] mode=protocol: static directory bridge disabled; ' +
                'connect via WebSocket protocol server.'
            );
            return;
        }
        const profiles = listDirectoryProfiles(loaderOpts);
        const warmQueue = [];
        for (const profile of profiles) {
            if (profile.data_root && !fs.existsSync(profile.data_root)) {
                console.info(
                    `[geometry-viewer] data_root not present yet: ${profile.data_root}`
                );
            } else if ((profile.manifest_strategy || defaultStrategy) === 'merge_disk' && profile.data_root) {
                warmQueue.push({
                    dataRoot: profile.data_root,
                    exts: profile.record_extensions || defaultExts
                });
            }
            server.middlewares.use(
                profile.url_prefix,
                makeDataBridge(profile, defaultExts, defaultStrategy)
            );
            console.info(
                `[geometry-viewer] profile=${profile.name} ${profile.url_prefix} -> ${profile.data_root}`
            );
        }

        // Background warm-up of merge_disk profiles after startup (prioritizing active profile)
        if (warmQueue.length > 0 && options.backgroundWarm !== false) {
            const activeProf = profiles.find((p) => p.name === cfg.profile);
            if (activeProf?.data_root) {
                const idx = warmQueue.findIndex((q) => q.dataRoot === activeProf.data_root);
                if (idx > 0) {
                    const [item] = warmQueue.splice(idx, 1);
                    warmQueue.unshift(item);
                }
            }
            const runWarm = async () => {
                for (const item of warmQueue) {
                    try {
                        await getMergedManifestJsonAsync(item.dataRoot, item.exts);
                    } catch (_) { /* ignore warm-up errors */ }
                }
            };
            const timer = setTimeout(runWarm, 100);
            timer.unref?.();
        }
    }

    return {
        name: 'geometry-viewer-bridge',
        config() {
            const allowRoots = [path.resolve(rootDir)];
            if (cfg.mode === 'directory') {
                for (const p of Object.values(cfg.profiles || {})) {
                    if (p?.data_root) {
                        allowRoots.push(path.resolve(rootDir, p.data_root));
                    }
                }
            }
            return {
                server: {
                    fs: { allow: allowRoots }
                },
                define: {
                    __VIEWER_CONFIG__: JSON.stringify(runtimeCfg)
                }
            };
        },
        configureServer(server) {
            mountBridge(server);
        },
        configurePreviewServer(server) {
            mountBridge(server);
        }
    };
}
