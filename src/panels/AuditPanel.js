/**
 * AuditPanel.js — Generic Numerical Audit & Diagnostics Panel
 *
 * Renders generic `audit.metrics`, `audit.tolerances`, `audit.warnings`, and
 * `audit.errors` (with optional injected `errorCatalog` mapping codes to names
 * and descriptions), plus optional custom layer toggles.
 */

import { Pane } from 'tweakpane';

export class AuditPanel {
    constructor({ audit, layers = [], onToggleLayer = null, errorCatalog = null, container = null } = {}) {
        this.audit = audit || {};
        this.layers = layers;
        this.onToggleLayer = onToggleLayer;
        this.errorCatalog = errorCatalog;
        this.pane = new Pane({
            title: 'Audit & Diagnostics',
            expanded: true,
            container: container || undefined
        });
        this.layerParams = {};
        this._build();
    }

    _build() {
        const metrics = this.audit.metrics || {};
        const tolerances = this.audit.tolerances || {};
        const warnings = Array.isArray(this.audit.warnings) ? this.audit.warnings : [];
        const errors = Array.isArray(this.audit.errors) ? this.audit.errors : [];

        if (Array.isArray(this.layers) && this.layers.length > 0) {
            const layerFolder = this.pane.addFolder({ title: 'Overlay Layers', expanded: true });
            for (const layer of this.layers) {
                this.layerParams[layer.key] = !!layer.visible;
                layerFolder.addBinding(this.layerParams, layer.key, {
                    label: layer.label || layer.key
                }).on('change', (ev) => {
                    if (this.onToggleLayer) this.onToggleLayer(layer.key, ev.value);
                });
            }
        }

        const metricsEntries = Object.entries(metrics);
        if (metricsEntries.length > 0) {
            const mf = this.pane.addFolder({ title: 'Metrics', expanded: true });
            for (const [k, v] of metricsEntries) {
                const formatted = typeof v === 'number' ? v.toExponential(3) : String(v);
                mf.addBinding({ val: formatted }, 'val', { readonly: true, label: k });
            }
        }

        const tolEntries = Object.entries(tolerances);
        if (tolEntries.length > 0) {
            const tf = this.pane.addFolder({ title: 'Tolerances', expanded: false });
            for (const [k, v] of tolEntries) {
                const formatted = typeof v === 'number' ? v.toExponential(2) : String(v);
                tf.addBinding({ val: formatted }, 'val', { readonly: true, label: k });
            }
        }

        if (warnings.length > 0) {
            const wf = this.pane.addFolder({ title: `Warnings (${warnings.length})`, expanded: true });
            warnings.forEach((w, idx) => {
                wf.addBinding({ val: String(w) }, 'val', { readonly: true, label: `#${idx + 1}` });
            });
        }

        if (errors.length > 0) {
            const ef = this.pane.addFolder({ title: `Errors (${errors.length})`, expanded: true });
            errors.forEach((err, idx) => {
                const code = (typeof err === 'object' && err !== null) ? err.code : err;
                const entry = this.errorCatalog ? this.errorCatalog[code] : null;
                const label = entry ? (entry.name || String(code)) : (err?.name || `ERR_${code}`);
                const detail = entry ? (entry.description || entry.zh || '') : (err?.message || '');
                const txt = detail ? `${label}: ${detail}` : label;
                ef.addBinding({ val: txt }, 'val', { readonly: true, label: `code=${code ?? idx}` });
            });
        }

        if (
            metricsEntries.length === 0 &&
            tolEntries.length === 0 &&
            warnings.length === 0 &&
            errors.length === 0 &&
            this.layers.length === 0
        ) {
            this.pane.addBinding({ state: 'No audit diagnostics' }, 'state', { readonly: true, label: 'Status' });
        }
    }

    dispose() {
        if (this.pane) {
            try { this.pane.dispose(); } catch (_) {}
            this.pane = null;
        }
    }
}
