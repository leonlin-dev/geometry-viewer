/**
 * createGeometryViewerApp.js — Generic Application Bootstrapper & SDK Entry
 *
 * Composes Layer 0 (Viewer3D), Layer 1 (CanonicalSceneModel), Layer 2
 * (AdapterRegistry + Directory/Protocol/Drop), and Layer 3 (WorkspaceManager,
 * UIController, dynamic Variant Switcher, FramesInspectorPanel).
 */

import { Viewer3D } from '../core/Viewer3D.js';
import { UIController } from '../ui/UIController.js';
import { ProtocolSource } from '../data-sources/ProtocolSource.js';
import { DragDropHandler } from '../ingestion/DragDropHandler.js';
import { AdapterRegistry } from '../adapters/index.js';
import { WorkspaceManager } from '../workspace/WorkspaceManager.js';
import { StateStore } from '../workspace/StateStore.js';
import { FramesInspectorPanel } from '../panels/FramesInspectorPanel.js';

export function normalizeCaseStem(fileOrId) {
    if (!fileOrId) return '';
    const base = String(fileOrId).split('/').pop();
    return base.replace(/(\.[^.]+)?\.json$/i, '');
}

export function matchCaseInManifest(manifest, keepRef) {
    if (!Array.isArray(manifest) || manifest.length === 0 || !keepRef) return null;
    if (keepRef.id) {
        const byId = manifest.find((it) => it.id === keepRef.id);
        if (byId) return byId;
    }
    const wantStem = normalizeCaseStem(keepRef.file || keepRef.id);
    if (!wantStem) return null;
    return manifest.find((it) => normalizeCaseStem(it.file || it.id) === wantStem) || null;
}

function getInjectedConfig() {
    if (typeof __VIEWER_CONFIG__ !== 'undefined') return __VIEWER_CONFIG__;
    return {
        $schema_version: '1.0',
        mode: 'directory',
        profile: 'sample-gallery',
        profiles: {
            'sample-gallery': {
                label: 'Sample Gallery',
                description: 'Built-in neutral canonical geometry samples.',
                url_prefix: '/sample-data',
                manifest_path: 'manifest.json'
            }
        }
    };
}

function resolveActiveProfileName(cfg, overrideProfile) {
    if (overrideProfile && cfg.profiles?.[overrideProfile]) return overrideProfile;
    if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const fromUrl = params.get('profile');
        if (fromUrl && cfg.profiles?.[fromUrl]) return fromUrl;
    }
    return cfg.profile || Object.keys(cfg.profiles || {})[0] || null;
}

export class GeometryViewerApp {
    constructor(options = {}) {
        this.options = options;
        this.config = options.config || getInjectedConfig();
        this.mode = this.config.mode || 'directory';
        this.activeDataProfile = resolveActiveProfileName(this.config, options.profile);

        this.viewer = new Viewer3D(options.viewerOptions || {});
        this.store = new StateStore();
        this.adapterRegistry = new AdapterRegistry();
        this.renderPlugins = Array.isArray(options.renderPlugins) ? [...options.renderPlugins] : [];
        this.panelPresets = Array.isArray(options.panelPresets) ? [...options.panelPresets] : [];
        this.errorCatalog = options.errorCatalog || null;
        this.tagStyles = options.tagStyles || {};
        this.infoRenderer = options.infoRenderer || null;
        this.variantLegend = this.config.legend || options.variantLegend || null;

        if (Array.isArray(options.adapters)) {
            options.adapters.forEach((entry) => {
                if (entry && entry.adapter) {
                    this.adapterRegistry.register(entry.adapter, { priority: entry.priority ?? 10 });
                } else if (entry) {
                    this.adapterRegistry.register(entry, { priority: 10 });
                }
            });
        }

        this.manifest = [];
        this._filteredManifest = [];
        this._renderedCount = 0;
        this._caseRowByFile = new Map();
        this._activeCaseRow = null;
        this.currentCase = null;
        this.currentSceneModel = null;
        this.currentCaseData = null;
        this.dataSourceBase = null;
        this.manifestPath = 'manifest.json';
        this.caseNameFilter = '';
        this.dragDropHandler = null;
        this.workspace = null;
        this.ui = null;
        this.protocolSource = null;
        this._galleryEpoch = 0;
        this._caseLoadEpoch = 0;
        this._switchPromise = null;

        if (this.mode === 'protocol') {
            this.protocolSource = new ProtocolSource(
                this.config.server,
                (snapshot) => this._onProtocolUpdate(snapshot)
            );
        }
    }

    async init() {
        const container = document.getElementById('app');
        this.viewer.init(container);

        this.workspace = new WorkspaceManager({
            tabStrip: document.getElementById('workspace-tab-strip'),
            store: this.store,
            viewer: this.viewer,
            ui: null
        });

        // Register built-in generic Frames inspector unless explicitly disabled
        if (this.options.enableDefaultFramesPanel !== false) {
            this._registerDefaultFramesPanel();
        }

        // Register caller-supplied app presets
        for (const preset of this.panelPresets) {
            if (typeof preset === 'function') {
                preset(this.workspace, this);
            }
        }

        this.dragDropHandler = new DragDropHandler({
            onFileLoaded: (payload) => this._onDropIngestion(payload),
            onError: (err) => console.error('Drag & Drop Error:', err)
        });
        this.dragDropHandler.init();

        if (this.mode === 'directory') {
            this._renderVariantToggle();
        }

        await this._initUI();
        this.workspace.ui = this.ui;

        if (this.mode === 'directory') {
            this._updateVariantToggle();
            await this.refreshGallery();
        } else {
            this.protocolSource.start();
        }
        return this;
    }

    _registerDefaultFramesPanel() {
        this.workspace.registerPanel({
            id: 'frames',
            title: 'Frames',
            containerId: 'frames-inspector-container',
            isApplicable: (model) => !!(model && model.hasFrames && model.hasFrames()),
            mount: (container, store) => {
                const panel = new FramesInspectorPanel(
                    container,
                    store.get('sceneModel'),
                    { skeletonGroup: store.get('skeletonGroup') }
                );
                return {
                    update: (model) => panel.update(model),
                    destroy: () => panel.dispose()
                };
            }
        });
    }

    async _initUI() {
        const baseCallbacks = {
            title: this.options.title || 'Geometry Viewer',
            onWireframeToggle: (enabled) => this.viewer.setWireframe(enabled),
            onControlPolygonToggle: (enabled) => this.viewer.setControlPolygon(enabled),
            onNormalsToggle: (enabled) => this.viewer.showNormals(enabled),
            onGridToggle: (enabled) => this.viewer.setGrid(enabled),
            onColorChange: (color) => this.viewer.setMeshColor(color),
            onReload: () => this.loadData()
        };

        if (this.mode === 'directory') {
            const urlParams = typeof window !== 'undefined'
                ? new URLSearchParams(window.location.search)
                : new URLSearchParams();
            if (urlParams.has('data')) {
                this.dataSourceBase = urlParams.get('data');
            } else {
                const p = this.activeDataProfile
                    ? this.config.profiles?.[this.activeDataProfile]
                    : null;
                this.dataSourceBase = p?.url_prefix || '/sample-data';
                this.manifestPath = p?.manifest_path || 'manifest.json';
            }

            this.ui = new UIController({
                mode: 'directory',
                manifest: this.manifest,
                dataSource: this.dataSourceBase,
                profiles: this.config.profiles || {},
                activeProfileName: this.activeDataProfile,
                onCaseChange: (caseFile) => {
                    this.currentCase = { source: 'directory', file: caseFile };
                    this.loadData();
                },
                onProfileChange: (profileName) => this._switchDataProfile(profileName),
                onSourceChange: (newPath) => {
                    this.dataSourceBase = newPath;
                    this.refreshGallery();
                },
                ...baseCallbacks
            });
        } else {
            this.ui = new UIController({
                mode: 'protocol',
                manifest: this.manifest,
                server: this.config.server,
                protocolSource: this.protocolSource,
                onCaseChange: (caseRef) => {
                    this.currentCase = { source: 'protocol', ...caseRef };
                    this.loadData();
                },
                ...baseCallbacks
            });
        }

        if (typeof this.options.onUIReady === 'function') {
            this.options.onUIReady(this.ui, this);
        }
    }

    _renderVariantToggle() {
        const wrap = document.getElementById('data-variant-toggle');
        if (!wrap) return;
        const profiles = this.config.profiles || {};
        const entries = Object.entries(profiles);
        if (entries.length < 2) {
            wrap.style.display = 'none';
            return;
        }
        wrap.style.display = 'flex';
        wrap.innerHTML = '';

        const hasGroups = entries.some(([, p]) => !!(p.variant_group || p.group));
        if (!hasGroups) {
            const labelSpan = document.createElement('span');
            labelSpan.className = 'variant-label';
            labelSpan.textContent = this.options.variantLabel || 'Source:';
            wrap.appendChild(labelSpan);
        }

        const groups = [];
        const groupMap = new Map();
        for (const [name, p] of entries) {
            const gKey = hasGroups ? (p.variant_group || p.group || 'Other') : '__all__';
            if (!groupMap.has(gKey)) {
                const arr = [];
                groupMap.set(gKey, arr);
                groups.push([gKey, arr]);
            }
            groupMap.get(gKey).push([name, p]);
        }

        groups.forEach(([gKey, items], gIdx) => {
            if (hasGroups) {
                const grpLabel = document.createElement('span');
                grpLabel.className = `variant-group-label${gIdx > 0 ? ' variant-group-sep' : ''}`;
                grpLabel.textContent = gKey;
                wrap.appendChild(grpLabel);
            }
            for (const [name, p] of items) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'variant-btn';
                btn.dataset.variant = name;
                btn.textContent = p.label || name;
                if (p.description) btn.title = p.description;
                btn.addEventListener('click', () => this._switchDataProfile(name));
                wrap.appendChild(btn);
            }
        });

        if (this.variantLegend && typeof document !== 'undefined') {
            const helpBtn = document.createElement('button');
            helpBtn.type = 'button';
            helpBtn.className = 'variant-help-btn';
            helpBtn.textContent = '?';
            helpBtn.title = this.variantLegend.title || 'Naming rule';

            let popover = document.getElementById('variant-legend-popover');
            if (!popover) {
                popover = document.createElement('div');
                popover.id = 'variant-legend-popover';
                popover.className = 'variant-legend-popover';
                document.body.appendChild(popover);
            }
            const title = this.variantLegend.title || 'Naming Rule';
            const rules = Array.isArray(this.variantLegend.rules) ? this.variantLegend.rules : [];
            popover.innerHTML = `<div class="variant-legend-title">${title}</div>`
                + rules.map((r) =>
                    `<div class="variant-legend-row"><strong>${r.key}</strong><span>${r.value}</span></div>`
                ).join('');

            const togglePopover = (e) => {
                e.stopPropagation();
                popover.classList.toggle('visible');
            };
            helpBtn.addEventListener('click', togglePopover);
            if (!popover._outsideWired) {
                popover._outsideWired = true;
                document.addEventListener('click', (e) => {
                    if (e.target !== helpBtn && !popover.contains(e.target)) {
                        popover.classList.remove('visible');
                    }
                });
            }
            wrap.appendChild(helpBtn);
        }
    }

    _updateVariantToggle() {
        const wrap = document.getElementById('data-variant-toggle');
        if (!wrap) return;
        wrap.querySelectorAll('.variant-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.variant === this.activeDataProfile);
        });
    }

    async _switchDataProfile(profileName) {
        const p = this.config.profiles?.[profileName];
        if (!p || profileName === this.activeDataProfile) return;
        this.activeDataProfile = profileName;
        if (!this._keepCaseRef) {
            this._keepCaseRef = this.currentCase ? { ...this.currentCase } : null;
        }
        this._caseLoadEpoch += 1;
        this.dataSourceBase = p.url_prefix;
        this.manifestPath = p.manifest_path || 'manifest.json';

        if (this.ui?.params) {
            this.ui.params.profile = profileName;
            this.ui.params.dataSource = p.url_prefix;
            this.ui.profileBinding?.refresh();
            this.ui.dataSourceBinding?.refresh();
        }
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.set('profile', profileName);
            window.history.replaceState(null, '', url);
        }
        this._updateVariantToggle();
        const run = this.refreshGallery();
        this._switchPromise = run;
        try {
            await run;
        } finally {
            if (this._switchPromise === run) this._switchPromise = null;
        }
    }

    async refreshGallery() {
        const epoch = ++this._galleryEpoch;
        const baseUrl = this.dataSourceBase;
        const manifestPath = this.manifestPath;
        const keepRef = this._keepCaseRef || null;
        try {
            const response = await fetch(`${baseUrl}/${manifestPath}`);
            if (epoch !== this._galleryEpoch) return;
            if (!response.ok) {
                throw new Error(`Manifest not found at ${baseUrl}/${manifestPath}`);
            }
            const rawManifest = await response.json();
            if (epoch !== this._galleryEpoch) return;
            this._keepCaseRef = null;
            const activeAdapter = this.options.manifestAdapter || this.adapterRegistry.resolve({});
            this.manifest = activeAdapter.normalizeManifest(rawManifest);

            if (this.manifest.length > 0) {
                const matched = matchCaseInManifest(this.manifest, keepRef);
                const chosen = matched || this.manifest[0];
                this.currentCase = { source: 'directory', id: chosen.id, file: chosen.file };
            } else {
                this.currentCase = null;
            }

            this._renderTagCloud();
            this._wireFilterInput();
            this._wireCaseNameFilter();
            this.renderCaseList(document.getElementById('tag-filter')?.value?.toLowerCase() || '');
            if (this.ui) this.ui.updateManifest(this.manifest);
            if (this.currentCase) await this.loadData();
        } catch (error) {
            if (epoch !== this._galleryEpoch) return;
            console.error('Initialization Error:', error);
            this._showError(error.message);
        }
    }

    _onProtocolUpdate(snapshot) {
        const items = [];
        for (const app of snapshot.apps || []) {
            for (const c of app.cases || []) {
                items.push({ ...c, app_id: app.app_id, tags: c.tags || [] });
            }
        }
        this.manifest = items;
        this.renderCaseList('');
        if (this.ui) this.ui.updateManifest(items);
        if (!this.currentCase && items.length > 0) {
            this.currentCase = { source: 'protocol', app_id: items[0].app_id, id: items[0].id, file: items[0].file };
            this.loadData();
        }
    }

    async loadData() {
        if (this.mode === 'directory') {
            if (!this.currentCase) return;
            const loadEpoch = ++this._caseLoadEpoch;
            const galleryEpoch = this._galleryEpoch;
            const baseUrl = this.dataSourceBase;
            const caseRef = { ...this.currentCase };
            try {
                const url = `${baseUrl}/${caseRef.file}`;
                const response = await fetch(url);
                if (loadEpoch !== this._caseLoadEpoch || galleryEpoch !== this._galleryEpoch) return;
                if (!response.ok) throw new Error(`Failed to fetch case: ${caseRef.file}`);
                const jsonData = await response.json();
                if (loadEpoch !== this._caseLoadEpoch || galleryEpoch !== this._galleryEpoch) return;
                this._renderCaseIntoViewport(jsonData, caseRef.file);
            } catch (error) {
                if (loadEpoch !== this._caseLoadEpoch || galleryEpoch !== this._galleryEpoch) return;
                console.error('Error loading directory data:', error);
            }
        } else {
            if (!this.currentCase || !this.protocolSource) return;
            const app = this.protocolSource.snapshot.apps.find((a) => a.app_id === this.currentCase.app_id);
            const c = app?.cases?.find((x) => x.file === this.currentCase.file);
            if (c) this._renderCaseIntoViewport(c.case, c.file);
        }
    }

    _onDropIngestion({ filename, data }) {
        this.currentCase = { source: 'drop', id: normalizeCaseStem(filename), file: filename };
        this._renderCaseIntoViewport(data, filename);
    }

    _renderCaseIntoViewport(jsonData, sourceLabel) {
        const isSTP = sourceLabel && (sourceLabel.toLowerCase().endsWith('.stp') || sourceLabel.toLowerCase().endsWith('.step'));
        if (isSTP && (!jsonData.geometry || !jsonData.geometry.mesh)) return;

        const adapter = this.adapterRegistry.resolve(jsonData);
        const sceneModel = adapter.adapt(jsonData, {
            file: sourceLabel,
            profileName: this.activeDataProfile
        });
        this.currentSceneModel = sceneModel;
        this.currentCaseData = jsonData;

        const titleEl = document.getElementById('case-title');
        if (titleEl) titleEl.innerText = sceneModel.name;

        const descEl = document.getElementById('case-description');
        if (descEl) {
            const context = {
                profileName: this.activeDataProfile,
                errorCatalog: this.errorCatalog
            };
            descEl.innerHTML = typeof this.infoRenderer === 'function'
                ? this.infoRenderer(sceneModel, context, adapter)
                : adapter.generateInfoHtml(sceneModel, context);
        }

        const renderResult = adapter.renderToViewer(this.viewer, sceneModel, {
            profileName: this.activeDataProfile
        });

        for (const plugin of this.renderPlugins) {
            if (plugin && typeof plugin.apply === 'function') {
                plugin.apply(this.viewer, sceneModel, {
                    profileName: this.activeDataProfile,
                    ui: this.ui,
                    renderResult
                });
            }
        }

        const skeletonGroup = this.viewer.getPersistentSkeletonGroup();
        this.store.set('caseData', jsonData);
        this.store.set('sceneModel', sceneModel);
        this.store.set('skeletonGroup', skeletonGroup);
        this.store.set('audit', sceneModel.audit);
        this.store.set('profileName', this.activeDataProfile);

        if (this.workspace) {
            this.workspace.syncTabs(sceneModel);
            this.workspace.refreshActivePanels(sceneModel);
        }

        if (this.ui) {
            this.ui.updateSurfaceToggles(renderResult.surfaceLabels || [], (label, visible) => {
                this.viewer.setSurfaceVisibility(label, visible);
            });
            this.ui.updateCurveToggles(renderResult.curveLabels || [], (label, visible) => {
                this.viewer.setCurveVisibility(label, visible);
            });
            this.ui.updateOverlayLayerToggles(this.viewer.listLayers(), (key, visible) => {
                this.viewer.setLayerVisibility(key, visible);
            });
        }

        if (typeof this.options.onCaseRendered === 'function') {
            this.options.onCaseRendered({
                sceneModel,
                rawData: jsonData,
                renderResult,
                app: this
            });
        }
    }

    _wireFilterInput() {
        const input = document.getElementById('tag-filter');
        if (!input || input._wired) return;
        input._wired = true;
        input.addEventListener('input', (e) => {
            this.renderCaseList(e.target.value.toLowerCase());
            this.syncButtonsFromInput();
        });
    }

    _wireCaseNameFilter() {
        const input = document.getElementById('case-name-filter');
        const clearBtn = document.getElementById('case-name-filter-clear');
        if (!input || input._wired) return;
        input._wired = true;
        const apply = (value) => {
            this.caseNameFilter = value || '';
            this.renderCaseList(document.getElementById('tag-filter')?.value?.toLowerCase() || '');
        };
        input.addEventListener('input', (e) => apply(e.target.value));
        if (clearBtn && !clearBtn._wired) {
            clearBtn._wired = true;
            clearBtn.addEventListener('click', () => {
                input.value = '';
                apply('');
                input.focus();
            });
        }
    }

    _renderTagCloud() {
        const allTags = new Set();
        this.manifest.forEach((item) => {
            if (Array.isArray(item.tags)) item.tags.forEach((t) => allTags.add(t));
        });
        const tagCloud = document.getElementById('tag-cloud');
        if (!tagCloud) return;
        tagCloud.innerHTML = '';
        const sortedTags = Array.from(allTags).sort();
        const frag = document.createDocumentFragment();
        sortedTags.forEach((tag) => {
            const btn = document.createElement('button');
            btn.dataset.tag = tag;
            btn.innerText = tag;
            btn.dataset.state = '0';
            btn.style.cssText = 'border:1px solid #ccc;border-radius:12px;padding:3px 8px;font-size:11px;cursor:pointer;background:#f0f0f0;color:#333;';
            btn.onclick = () => {
                btn.dataset.state = String((parseInt(btn.dataset.state, 10) + 1) % 3);
                this.updateFilterFromButtons();
            };
            frag.appendChild(btn);
        });
        tagCloud.appendChild(frag);
        const countEl = document.getElementById('tag-cloud-count');
        if (countEl) countEl.textContent = String(sortedTags.length);

        const header = document.getElementById('tag-cloud-header');
        const chevron = document.getElementById('tag-cloud-chevron');
        if (header && !header._wired) {
            header._wired = true;
            header.addEventListener('click', () => {
                const expanded = tagCloud.style.display !== 'none';
                tagCloud.style.display = expanded ? 'none' : 'flex';
                if (chevron) chevron.style.transform = expanded ? 'rotate(0deg)' : 'rotate(90deg)';
            });
        }
        this.syncButtonsFromInput();
    }

    updateFilterFromButtons() {
        const btns = document.querySelectorAll('#tag-cloud button');
        const input = document.getElementById('tag-filter');
        if (!input) return;
        const currentTerms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
        const allTagsList = Array.from(btns).map((b) => b.dataset.tag.toLowerCase());
        const nextTerms = currentTerms.filter((t) => !allTagsList.includes(t.startsWith('-') ? t.slice(1) : t));
        btns.forEach((btn) => {
            const state = parseInt(btn.dataset.state, 10);
            if (state === 1) nextTerms.push(btn.dataset.tag);
            else if (state === 2) nextTerms.push(`-${btn.dataset.tag}`);
        });
        input.value = nextTerms.join(' ');
        this.renderCaseList(input.value.toLowerCase());
        this.syncButtonsFromInput();
    }

    syncButtonsFromInput() {
        const input = document.getElementById('tag-filter');
        if (!input) return;
        const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
        document.querySelectorAll('#tag-cloud button').forEach((btn) => {
            const tag = btn.dataset.tag.toLowerCase();
            if (terms.includes(tag)) {
                btn.dataset.state = '1';
                btn.style.backgroundColor = '#1976d2';
                btn.style.color = 'white';
                btn.style.borderColor = '#1976d2';
            } else if (terms.includes(`-${tag}`)) {
                btn.dataset.state = '2';
                btn.style.backgroundColor = '#d32f2f';
                btn.style.color = 'white';
                btn.style.borderColor = '#d32f2f';
            } else {
                btn.dataset.state = '0';
                btn.style.backgroundColor = '#f0f0f0';
                btn.style.color = '#333';
                btn.style.borderColor = '#ccc';
            }
        });
    }

    _setCaseRowActive(el, active) {
        if (!el) return;
        el.style.backgroundColor = active ? '#e3f2fd' : '#fafafa';
        el.style.borderColor = active ? '#90caf9' : '#ddd';
    }

    _createCaseRowElement(item) {
        const div = document.createElement('div');
        const isActive = !!(this.currentCase && this.currentCase.file === item.file);
        div.style.cssText = `padding:8px;margin-bottom:5px;border-radius:4px;cursor:pointer;background:${isActive ? '#e3f2fd' : '#fafafa'};border:1px solid ${isActive ? '#90caf9' : '#ddd'};`;
        let html = `<div style="font-weight:bold;font-size:13px;color:#333;">${item.name}</div>`;
        if (this.mode === 'protocol' && item.app_id) {
            html += `<div style="font-size:10px;color:#666;margin-top:2px;">app: ${item.app_id}</div>`;
        }
        if (Array.isArray(item.tags) && item.tags.length > 0) {
            html += '<div style="margin-top:5px;display:flex;flex-wrap:wrap;gap:4px;">';
            item.tags.forEach((tag) => {
                const prefix = tag.split(':')[0];
                const color = this.tagStyles[prefix] || '#607d8b';
                html += `<span style="font-size:10px;padding:2px 6px;border-radius:10px;background:${color};color:white;">${tag}</span>`;
            });
            html += '</div>';
        }
        div.innerHTML = html;
        div.onclick = () => {
            if (this.currentCase && this.currentCase.file === item.file) return;
            const ref = { source: this.mode, id: item.id, file: item.file };
            if (this.mode === 'protocol') ref.app_id = item.app_id;
            this.currentCase = ref;
            if (this._activeCaseRow && this._activeCaseRow !== div) {
                this._setCaseRowActive(this._activeCaseRow, false);
            }
            this._setCaseRowActive(div, true);
            this._activeCaseRow = div;
            this.loadData();
        };
        if (isActive) this._activeCaseRow = div;
        this._caseRowByFile.set(item.file, div);
        return div;
    }

    _appendCaseBatch(listDiv, batchSize = 120) {
        if (!listDiv || this._renderedCount >= this._filteredManifest.length) return;
        const end = Math.min(this._filteredManifest.length, this._renderedCount + batchSize);
        const frag = document.createDocumentFragment();
        for (let i = this._renderedCount; i < end; i++) {
            frag.appendChild(this._createCaseRowElement(this._filteredManifest[i]));
        }
        listDiv.appendChild(frag);
        this._renderedCount = end;
    }

    renderCaseList(filterText) {
        const listDiv = document.getElementById('case-list');
        if (!listDiv) return;
        listDiv.innerHTML = '';
        listDiv.scrollTop = 0;
        this._caseRowByFile.clear();
        this._activeCaseRow = null;
        this._renderedCount = 0;

        if (!listDiv._scrollWired) {
            listDiv._scrollWired = true;
            listDiv.addEventListener('scroll', () => {
                if (listDiv.scrollTop + listDiv.clientHeight >= listDiv.scrollHeight - 160) {
                    this._appendCaseBatch(listDiv, 120);
                }
            });
        }

        const nameFilter = (this.caseNameFilter || '').toLowerCase().trim();
        const terms = filterText ? filterText.toLowerCase().split(/\s+/).filter(Boolean) : [];

        const filtered = this.manifest.filter((item) => {
            if (nameFilter && !(item.name || '').toLowerCase().includes(nameFilter) && !(item.id || '').toLowerCase().includes(nameFilter)) {
                return false;
            }
            for (const term of terms) {
                const neg = term.startsWith('-');
                const core = neg ? term.slice(1) : term;
                if (!core) continue;
                const match = (item.name || '').toLowerCase().includes(core)
                    || (item.id || '').toLowerCase().includes(core)
                    || (Array.isArray(item.tags) && item.tags.some((t) => t.toLowerCase().includes(core)));
                if (neg && match) return false;
                if (!neg && !match) return false;
            }
            return true;
        });

        this._filteredManifest = filtered;

        const countEl = document.getElementById('case-list-count');
        const totalEl = document.getElementById('case-list-total');
        const emptyEl = document.getElementById('case-name-filter-empty');
        if (countEl) countEl.textContent = String(filtered.length);
        if (totalEl) totalEl.textContent = String(this.manifest.length);
        if (emptyEl) emptyEl.style.display = filtered.length === 0 ? 'inline' : 'none';

        let initialBatch = 120;
        if (this.currentCase?.file) {
            const activeIdx = filtered.findIndex((it) => it.file === this.currentCase.file);
            if (activeIdx >= initialBatch) {
                initialBatch = activeIdx + 40;
            }
        }
        this._appendCaseBatch(listDiv, initialBatch);
        if (this._activeCaseRow && typeof this._activeCaseRow.scrollIntoView === 'function') {
            this._activeCaseRow.scrollIntoView({ block: 'nearest' });
        }
    }

    _showError(msg) {
        const titleEl = document.getElementById('case-title');
        const descEl = document.getElementById('case-description');
        if (titleEl) titleEl.innerText = 'Data Source Error';
        if (descEl) descEl.innerText = msg;
    }
}

export async function createGeometryViewerApp(options = {}) {
    const app = new GeometryViewerApp(options);
    if (typeof window !== 'undefined') {
        window.__viewerApp = app;
    }
    await app.init();
    return app;
}
