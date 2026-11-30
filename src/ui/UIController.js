/**
 * UIController.js — Layer 3: Domain-Agnostic Tweakpane Control Panel
 *
 * Provides generic Data Configuration, Display Options, dynamic Surfaces,
 * Curves, Overlay Layers, and extensible plugin folders.
 */

import { Pane } from 'tweakpane';
import { AuditPanel } from '../panels/AuditPanel.js';

export class UIController {
    constructor(callbacks = {}) {
        this.callbacks = callbacks;
        this.mode = callbacks.mode || 'directory';

        const tab1Container = typeof document !== 'undefined'
            ? document.getElementById('app')
            : null;
        this.pane = new Pane({
            title: callbacks.title || 'Geometry Viewer',
            expanded: true,
            container: tab1Container || undefined
        });

        this.profileBinding = null;
        this.dataSourceBinding = null;
        this.auditPanel = null;
        this._customFolders = new Map();

        if (this.mode === 'directory') {
            const profiles = callbacks.profiles || {};
            const activeProfileName = callbacks.activeProfileName || Object.keys(profiles)[0] || null;
            this.params = {
                profile: activeProfileName,
                dataSource: callbacks.dataSource || '',
                wireframe: false,
                showControlPolygon: true,
                showNormals: false,
                grid: true,
                color: '#4488ff'
            };
        } else {
            this.params = {
                wireframe: false,
                showControlPolygon: true,
                showNormals: false,
                grid: true,
                color: '#4488ff'
            };
        }

        this._buildBaseFolders(callbacks);
    }

    _buildBaseFolders(callbacks) {
        const configFolder = this.pane.addFolder({
            title: 'Data Configuration',
            expanded: false
        });

        if (this.mode === 'directory') {
            const profiles = callbacks.profiles || {};
            const profileOptions = Object.entries(profiles).map(([k, v]) => ({
                text: `${v.label || k}${v.description ? ' — ' + v.description : ''}`,
                value: k
            }));
            if (profileOptions.length > 0) {
                this.profileBinding = configFolder.addBinding(this.params, 'profile', {
                    label: 'Profile',
                    options: profileOptions
                }).on('change', (ev) => {
                    const next = profiles[ev.value];
                    if (!next) return;
                    this.params.dataSource = next.url_prefix;
                    if (this.dataSourceBinding) this.dataSourceBinding.refresh();
                    if (callbacks.onProfileChange) callbacks.onProfileChange(ev.value, next);
                });
            }
            this.dataSourceBinding = configFolder.addBinding(this.params, 'dataSource', {
                label: 'Source Path'
            }).on('change', (ev) => callbacks.onSourceChange && callbacks.onSourceChange(ev.value));
            configFolder.addButton({ title: 'Refresh Gallery' }).on('click', () => {
                if (callbacks.onSourceChange) callbacks.onSourceChange(this.params.dataSource);
            });
        } else {
            const server = callbacks.server || {};
            this.serverParams = { url: `ws://${server.host || '127.0.0.1'}:${server.port || 8090}${server.viewer_path || '/viewer'}` };
            configFolder.addBinding(this.serverParams, 'url', { label: 'Server URL', readonly: true });
            this.connectionStatus = { connected: false };
            this.connectionBinding = configFolder.addBinding(this.connectionStatus, 'connected', {
                label: 'Connected',
                readonly: true
            });
            if (callbacks.protocolSource) {
                this._protocolStatusUpdate = () => {
                    this.connectionStatus.connected = callbacks.protocolSource.isConnected();
                    this.connectionBinding.refresh();
                };
                this._protocolStatusUpdate();
            }
        }

        this.displayFolder = this.pane.addFolder({ title: 'Display', expanded: true });
        this.displayFolder.addBinding(this.params, 'wireframe', { label: 'Wireframe' })
            .on('change', (ev) => callbacks.onWireframeToggle && callbacks.onWireframeToggle(ev.value));
        this.displayFolder.addBinding(this.params, 'showControlPolygon', { label: 'Control Polygon' })
            .on('change', (ev) => callbacks.onControlPolygonToggle && callbacks.onControlPolygonToggle(ev.value));
        this.displayFolder.addBinding(this.params, 'showNormals', { label: 'Show Normals' })
            .on('change', (ev) => callbacks.onNormalsToggle && callbacks.onNormalsToggle(ev.value));
        this.displayFolder.addBinding(this.params, 'grid', { label: 'Show Grid' })
            .on('change', (ev) => callbacks.onGridToggle && callbacks.onGridToggle(ev.value));
        this.displayFolder.addBinding(this.params, 'color', { label: 'Mesh Color' })
            .on('change', (ev) => callbacks.onColorChange && callbacks.onColorChange(ev.value));

        this.surfaceFolder = this.pane.addFolder({ title: 'Surfaces', expanded: true });
        this.curveFolder = this.pane.addFolder({ title: 'Curves', expanded: false });
        this.overlayFolder = this.pane.addFolder({ title: 'Overlay Layers', expanded: false });

        const actionsFolder = this.pane.addFolder({ title: 'Actions', expanded: false });
        actionsFolder.addButton({ title: 'Reload Current' }).on('click', () => {
            if (callbacks.onReload) callbacks.onReload();
        });
    }

    _clearFolder(folder) {
        if (!folder) return;
        const children = [...(folder.children || [])];
        for (const child of children) {
            try { child.dispose(); } catch (_) {}
        }
    }

    updateSurfaceToggles(labels, onToggle) {
        this._clearFolder(this.surfaceFolder);
        if (!Array.isArray(labels) || labels.length === 0) return;
        const state = {};
        for (const label of labels) {
            state[label] = true;
            this.surfaceFolder.addBinding(state, label, { label }).on('change', (ev) => {
                if (onToggle) onToggle(label, ev.value);
            });
        }
    }

    updateCurveToggles(labels, onToggle) {
        this._clearFolder(this.curveFolder);
        if (!Array.isArray(labels) || labels.length === 0) return;
        const state = {};
        for (const label of labels) {
            state[label] = true;
            this.curveFolder.addBinding(state, label, { label }).on('change', (ev) => {
                if (onToggle) onToggle(label, ev.value);
            });
        }
    }

    updateOverlayLayerToggles(layers, onToggle) {
        this._clearFolder(this.overlayFolder);
        if (!Array.isArray(layers) || layers.length === 0) return;
        const state = {};
        for (const layer of layers) {
            state[layer.key] = !!layer.visible;
            this.overlayFolder.addBinding(state, layer.key, {
                label: layer.label || layer.key
            }).on('change', (ev) => {
                if (onToggle) onToggle(layer.key, ev.value);
            });
        }
    }

    ensureCustomFolder(id, title, { expanded = false } = {}) {
        if (this._customFolders.has(id)) return this._customFolders.get(id);
        const folder = this.pane.addFolder({ title, expanded });
        this._customFolders.set(id, folder);
        return folder;
    }

    updateAuditPanel(audit, layers, onToggleLayer, container, errorCatalog = null) {
        if (this.auditPanel) {
            this.auditPanel.dispose();
            this.auditPanel = null;
        }
        this.auditPanel = new AuditPanel({
            audit,
            layers,
            onToggleLayer,
            errorCatalog,
            container
        });
        return this.auditPanel;
    }

    updateManifest(_manifest) {
        if (this._protocolStatusUpdate) this._protocolStatusUpdate();
    }

    dispose() {
        if (this.auditPanel) {
            this.auditPanel.dispose();
            this.auditPanel = null;
        }
        if (this.pane) {
            this.pane.dispose();
            this.pane = null;
        }
    }
}
