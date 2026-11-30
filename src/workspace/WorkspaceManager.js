/**
 * WorkspaceManager.js — Layer 3: Declarative Panel & Tab Assembly Engine
 *
 * Manages panel registration, dynamic tab synchronization based on the
 * current CanonicalSceneModel, container lifecycle, and StateStore updates.
 */

export class WorkspaceManager {
    constructor(options = {}) {
        this.tabStrip = options.tabStrip || null;
        this.store = options.store || null;
        this.viewer = options.viewer || null;
        this.ui = options.ui || null;
        this.panelHost = options.panelHost || (typeof document !== 'undefined' ? document.body : null);

        this._registeredPanels = new Map();
        this._activePanelInstances = new Map();
        this._activeTab = 'scene';
        this._defaultTab = { id: 'scene', title: '3D Scene' };
    }

    registerPanel(panelDef) {
        if (!panelDef || !panelDef.id) {
            throw new Error('WorkspaceManager.registerPanel requires panelDef with an id');
        }
        this._registeredPanels.set(panelDef.id, panelDef);
        return this;
    }

    getRegisteredPanels() {
        return Array.from(this._registeredPanels.values());
    }

    _ensureContainer(panel) {
        if (typeof document === 'undefined' || !panel.containerId) return null;
        let el = document.getElementById(panel.containerId);
        if (!el && this.panelHost && typeof document.createElement === 'function') {
            el = document.createElement('div');
            el.id = panel.containerId;
            el.className = 'workspace-panel-container';
            el.style.display = 'none';
            this.panelHost.appendChild(el);
        }
        return el;
    }

    syncTabs(sceneModel) {
        if (!this.tabStrip) return;

        const applicable = [];
        for (const panel of this._registeredPanels.values()) {
            const ok = typeof panel.isApplicable === 'function'
                ? panel.isApplicable(sceneModel, this.store)
                : true;
            if (ok) applicable.push(panel);
        }

        const existingButtons = Array.from(this.tabStrip.querySelectorAll('.workspace-tab'));
        existingButtons.forEach((btn) => {
            if (typeof btn.remove === 'function') btn.remove();
        });

        const variantToggle = this.tabStrip.querySelector('#data-variant-toggle');
        const insertBtn = (btn) => {
            if (variantToggle && typeof this.tabStrip.insertBefore === 'function') {
                this.tabStrip.insertBefore(btn, variantToggle);
            } else if (typeof this.tabStrip.appendChild === 'function') {
                this.tabStrip.appendChild(btn);
            }
        };

        insertBtn(this._createTabButton(this._defaultTab.id, this._defaultTab.title));
        for (const p of applicable) {
            insertBtn(this._createTabButton(p.id, p.title));
        }

        const isStillValid =
            this._activeTab === 'scene' || applicable.some((p) => p.id === this._activeTab);
        if (!isStillValid) {
            this.switchTab('scene');
        } else {
            this._highlightTabButton(this._activeTab);
        }
    }

    _createTabButton(id, title) {
        let btn;
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
            btn = document.createElement('button');
        } else {
            btn = {
                type: 'button',
                className: '',
                dataset: {},
                textContent: '',
                parentNode: null,
                addEventListener() {},
                remove() {
                    if (this.parentNode && typeof this.parentNode.removeChild === 'function') {
                        this.parentNode.removeChild(this);
                    }
                }
            };
        }
        btn.type = 'button';
        btn.className = `workspace-tab ${id === this._activeTab ? 'active' : ''}`;
        btn.dataset.tab = id;
        btn.textContent = title;
        if (typeof btn.addEventListener === 'function') {
            btn.addEventListener('click', () => this.switchTab(id));
        }
        return btn;
    }

    _highlightTabButton(id) {
        if (!this.tabStrip || typeof this.tabStrip.querySelectorAll !== 'function') return;
        const tabs = this.tabStrip.querySelectorAll('.workspace-tab');
        tabs.forEach((t) => {
            if (t.classList && typeof t.classList.toggle === 'function') {
                t.classList.toggle('active', t.dataset.tab === id);
            }
        });
    }

    switchTab(targetTabId) {
        if (targetTabId === this._activeTab && this._activeTab !== 'scene') return;

        const prevTab = this._activeTab;
        this._activeTab = targetTabId;
        this._highlightTabButton(targetTabId);

        if (this.store) {
            this.store.set('activeTab', targetTabId);
        }

        const getEl = (id) => (typeof document !== 'undefined' && document.getElementById)
            ? document.getElementById(id)
            : null;

        const sceneContainer = getEl('app');
        const infoPanel = getEl('info-panel');
        const showScene = targetTabId === 'scene';

        if (infoPanel) infoPanel.style.display = showScene ? '' : 'none';
        if (sceneContainer) sceneContainer.style.display = showScene ? '' : 'none';

        for (const panel of this._registeredPanels.values()) {
            const container = this._ensureContainer(panel);
            if (container) {
                container.style.display = panel.id === targetTabId ? 'flex' : 'none';
            }
        }

        if (prevTab !== 'scene' && this._activePanelInstances.has(prevTab)) {
            const prevInstance = this._activePanelInstances.get(prevTab);
            if (prevInstance && typeof prevInstance.destroy === 'function') {
                prevInstance.destroy();
            }
            this._activePanelInstances.delete(prevTab);
        }

        if (showScene && this.viewer) {
            if (typeof this.viewer.showSurfaces === 'function') this.viewer.showSurfaces();
            if (typeof this.viewer.handleResize === 'function') this.viewer.handleResize();
        }

        if (!showScene && this._registeredPanels.has(targetTabId)) {
            const panelDef = this._registeredPanels.get(targetTabId);
            const container = this._ensureContainer(panelDef);
            if (typeof panelDef.mount === 'function') {
                const instance = panelDef.mount(container, this.store, {
                    viewer: this.viewer,
                    ui: this.ui,
                    workspace: this
                });
                this._activePanelInstances.set(targetTabId, instance);
            }
        }

        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            try { window.dispatchEvent(new Event('resize')); } catch (_) {}
        }
    }

    refreshActivePanels(sceneModel) {
        for (const [id, instance] of this._activePanelInstances.entries()) {
            const panelDef = this._registeredPanels.get(id);
            if (panelDef && typeof panelDef.update === 'function') {
                panelDef.update(instance, sceneModel, this.store);
            } else if (instance && typeof instance.update === 'function') {
                instance.update(sceneModel, this.store);
            }
        }
    }

    destroyAll() {
        for (const instance of this._activePanelInstances.values()) {
            if (instance && typeof instance.destroy === 'function') {
                try { instance.destroy(); } catch (_) {}
            }
        }
        this._activePanelInstances.clear();
    }
}
