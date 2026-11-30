/**
 * BaseAdapter.js — Base Ingestion Adapter (Anti-Corruption Layer)
 *
 * Translates external data payloads and manifests into CanonicalSceneModel
 * instances without coupling Layer 0/1/3 to app-specific schemas.
 */

export class BaseAdapter {
    constructor(name = 'BaseAdapter') {
        this.name = name;
    }

    canAdapt(_rawData) {
        return false;
    }

    adapt(_rawData, _metadata = {}) {
        throw new Error(`adapt() must be implemented by subclass ${this.name}`);
    }

    /**
     * Optional rendering hook allowing specialized adapters/plugins to attach
     * additional layers after Viewer3D.loadScene(model).
     */
    renderToViewer(viewer, model, _context = {}) {
        return viewer.loadScene(model);
    }

    /**
     * Optional HTML generator for the info/summary panel.
     */
    generateInfoHtml(model, context = {}) {
        const catalog = context.errorCatalog || null;
        let html = `<div style="margin-bottom: 10px; border-bottom: 1px solid #eee; padding-bottom: 5px;"><strong>Summary:</strong><br/>${escapeHtml(model.description || 'N/A')}</div>`;
        if (model.tags && model.tags.length > 0) {
            html += `<div style="margin-bottom: 10px;"><strong>Tags:</strong><br/><span style="font-size: 11px;">${model.tags.map(escapeHtml).join(', ')}</span></div>`;
        }
        const errors = Array.isArray(model.audit?.errors) ? model.audit.errors : [];
        if (errors.length > 0) {
            const rows = errors.map((e) => {
                const code = (typeof e === 'object' && e !== null) ? e.code : e;
                const entry = catalog ? catalog[code] : null;
                const label = entry ? (entry.name || String(code)) : (e?.name || `CODE_${code}`);
                const desc = entry ? (entry.description || entry.zh || '') : (e?.message || '');
                const msg = (typeof e === 'object' && e?.message && e.message !== desc) ? ` — ${escapeHtml(e.message)}` : '';
                return `<div style="margin:3px 0 3px 8px;font-family:monospace;font-size:11px;color:#d32f2f;">` +
                    `code=<strong>${escapeHtml(String(code))}</strong> ${escapeHtml(label)}` +
                    `${desc ? `<br/><span style="color:#333;">${escapeHtml(desc)}${msg}</span>` : msg}</div>`;
            }).join('');
            html += `<div style="margin-bottom: 10px; border: 1px solid #d32f2f; border-radius: 4px; padding: 6px; background: #fdecea;">` +
                `<strong style="color:#d32f2f;">Diagnostics (${errors.length}):</strong>${rows}</div>`;
        }
        return html;
    }

    /**
     * Normalize a raw manifest JSON into standard case entries.
     * Preserves canonical `id` for cross-variant case alignment.
     */
    normalizeManifest(rawManifest) {
        if (!rawManifest) return [];
        const items = Array.isArray(rawManifest)
            ? rawManifest
            : (Array.isArray(rawManifest.cases) ? rawManifest.cases : []);
        return items.map((item, idx) => {
            const relFile = item.file || item.output || '';
            const stem = relFile
                ? relFile.split('/').pop().replace(/(\.[^.]+)?\.json$/i, '')
                : `case_${idx}`;
            const caseId = item.id || item.case || item.caseId || stem;
            return {
                id: String(caseId),
                name: item.name || item.caseName || item.case || String(caseId),
                file: relFile || `${caseId}.json`,
                tags: Array.isArray(item.tags)
                    ? item.tags
                    : ((item.status || item.verdict) ? [String(item.status || item.verdict)] : []),
                version: item.version || '2.0'
            };
        });
    }
}

export function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
