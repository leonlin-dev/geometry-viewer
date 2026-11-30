/**
 * vite/plugin.js — Configurable Directory Bridge Vite Plugin
 *
 * Mounts HTTP endpoints for each directory profile declared in viewer.config.json
 * (+ optional viewer.config.local.json overlay) and injects __VIEWER_CONFIG__.
 *
 * Supports:
 *   - `recordExtensions`: configurable list of record file suffixes (default ['.json'])
 *   - `manifestStrategy`: 'static' (serve manifest on disk) or 'merge_disk' (merge
 *     manifest.json with live directory scan across recordExtensions for concurrent writers)
 */

import fs from 'node:fs';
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

export function buildMergedManifest(dataRoot, recordExtensions = ['.json']) {
    let base = { cases: [], summary: {}, notes: '' };
    const manifestPath = path.join(dataRoot, 'manifest.json');
    try {
        if (fs.existsSync(manifestPath)) {
            const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (Array.isArray(parsed)) {
                base.cases = parsed;
            } else if (parsed && Array.isArray(parsed.cases)) {
                base = parsed;
            }
        }
    } catch (_) {
        /* corrupt manifest: fall back to disk scan alone */
    }

    const byId = new Map();
    for (const e of base.cases) {
        if (!e || typeof e !== 'object') continue;
        const id = e.id || e.case || e.caseId;
        if (typeof id === 'string' && id) byId.set(id, e);
    }

    const exts = Array.isArray(recordExtensions) && recordExtensions.length > 0
        ? recordExtensions
        : ['.json'];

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
            const cidFromFile = rel.slice(0, -ext.length);
            try {
                const rec = JSON.parse(fs.readFileSync(full, 'utf8'));
                const id =
                    (typeof rec.case === 'string' && rec.case) ||
                    (typeof rec.caseId === 'string' && rec.caseId) ||
                    (typeof rec.id === 'string' && rec.id) ||
                    (typeof rec.metadata?.id === 'string' && rec.metadata.id) ||
                    cidFromFile;
                byId.set(id, {
                    id,
                    case: id,
                    name: rec.caseName || rec.metadata?.name || rec.name || id,
                    status: rec.verdict || '?',
                    detail: rec.detail || '',
                    tags: Array.isArray(rec.tags)
                        ? rec.tags
                        : (Array.isArray(rec.metadata?.tags)
                            ? rec.metadata.tags
                            : (rec.verdict ? [rec.verdict] : [])),
                    file: rel,
                    output: rel
                });
            } catch (_) {
                /* unreadable record: skip */
            }
        }
    };
    walk(dataRoot);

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
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(buildMergedManifest(profile.data_root, exts)));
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
    const defaultExts = options.recordExtensions || ['.json'];
    const defaultStrategy = options.manifestStrategy || 'static';

    const cfg = loadViewerConfig(loaderOpts);
    const runtimeCfg = getRuntimeConfig(loaderOpts);

    function mountBridge(server) {
        if (cfg.mode !== 'directory') {
            console.info(
                '[geometry-viewer] mode=protocol: static directory bridge disabled; ' +
                'connect via WebSocket protocol server.'
            );
            return;
        }
        const profiles = listDirectoryProfiles(loaderOpts);
        for (const profile of profiles) {
            if (profile.data_root && !fs.existsSync(profile.data_root)) {
                console.info(
                    `[geometry-viewer] data_root not present yet: ${profile.data_root}`
                );
            }
            server.middlewares.use(
                profile.url_prefix,
                makeDataBridge(profile, defaultExts, defaultStrategy)
            );
            console.info(
                `[geometry-viewer] profile=${profile.name} ${profile.url_prefix} -> ${profile.data_root}`
            );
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
