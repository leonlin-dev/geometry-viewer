/**
 * DragDropHandler.js — Universal Ingestion Hub for Drag & Drop and URL Deep Linking
 */

import { STPImporter } from './STPImporter.js';

export class DragDropHandler {
    constructor(options = {}) {
        this.target = options.target || (typeof window !== 'undefined' ? window : null);
        this.onFileLoaded = options.onFileLoaded || (() => {});
        this.onError = options.onError || console.error;
        this.overlay = null;
        this._dragCounter = 0;
        this._boundDragEnter = this._onDragEnter.bind(this);
        this._boundDragOver = this._onDragOver.bind(this);
        this._boundDragLeave = this._onDragLeave.bind(this);
        this._boundDrop = this._onDrop.bind(this);
    }

    init() {
        this._injectOverlay();
        if (this.target && typeof this.target.addEventListener === 'function') {
            this.target.addEventListener('dragenter', this._boundDragEnter, false);
            this.target.addEventListener('dragover', this._boundDragOver, false);
            this.target.addEventListener('dragleave', this._boundDragLeave, false);
            this.target.addEventListener('drop', this._boundDrop, false);
        }
        this._checkUrlParam();
    }

    destroy() {
        if (this.target && typeof this.target.removeEventListener === 'function') {
            this.target.removeEventListener('dragenter', this._boundDragEnter, false);
            this.target.removeEventListener('dragover', this._boundDragOver, false);
            this.target.removeEventListener('dragleave', this._boundDragLeave, false);
            this.target.removeEventListener('drop', this._boundDrop, false);
        }
        if (this.overlay && this.overlay.parentNode) {
            this.overlay.parentNode.removeChild(this.overlay);
        }
    }

    _injectOverlay() {
        if (typeof document === 'undefined') return;
        if (document.getElementById('drag-drop-overlay')) {
            this.overlay = document.getElementById('drag-drop-overlay');
            return;
        }
        const overlay = document.createElement('div');
        overlay.id = 'drag-drop-overlay';
        overlay.className = 'drag-drop-overlay';
        overlay.innerHTML = `
            <div class="drag-drop-box">
                <div class="drag-drop-icon">📂</div>
                <div class="drag-drop-title">Drop to Load Geometry Scene</div>
                <div class="drag-drop-desc">Supports <code>.json</code> (scene envelope) and <code>.stp / .step</code> (STEP B-Rep)</div>
            </div>
        `;
        document.body.appendChild(overlay);
        this.overlay = overlay;
    }

    _onDragEnter(e) {
        if (e?.preventDefault) e.preventDefault();
        if (e?.stopPropagation) e.stopPropagation();
        this._dragCounter++;
        if (this.overlay) this.overlay.classList.add('active');
    }

    _onDragOver(e) {
        if (e?.preventDefault) e.preventDefault();
        if (e?.stopPropagation) e.stopPropagation();
        if (e?.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    }

    _onDragLeave(e) {
        if (e?.preventDefault) e.preventDefault();
        if (e?.stopPropagation) e.stopPropagation();
        this._dragCounter--;
        if (this._dragCounter <= 0) {
            this._dragCounter = 0;
            if (this.overlay) this.overlay.classList.remove('active');
        }
    }

    async _onDrop(e) {
        if (e?.preventDefault) e.preventDefault();
        if (e?.stopPropagation) e.stopPropagation();
        this._dragCounter = 0;
        if (this.overlay) this.overlay.classList.remove('active');

        const files = e?.dataTransfer?.files;
        if (!files || files.length === 0) return;

        try {
            await this.handleFile(files[0]);
        } catch (err) {
            this.onError(err);
        }
    }

    async handleFile(file) {
        const name = file.name || 'unnamed';
        const lowerName = name.toLowerCase();

        if (lowerName.endsWith('.json')) {
            const text = await file.text();
            let parsedJson;
            try {
                parsedJson = JSON.parse(text);
            } catch (err) {
                throw new Error(`Invalid JSON payload: ${err.message}`);
            }
            this.onFileLoaded({ filename: name, type: 'json', data: parsedJson, isStep: false });
        } else if (lowerName.endsWith('.stp') || lowerName.endsWith('.step')) {
            const text = await file.text();
            const stepResult = STPImporter.parse(text);
            const bufferGeometry = STPImporter.toBufferGeometry(stepResult);
            const canonicalEnvelope = {
                version: '2.0',
                metadata: {
                    id: name,
                    name,
                    description: `Imported STEP Model (${stepResult.vertices.length / 3} vertices, ${stepResult.indices.length / 3} triangles)`
                },
                geometry: {
                    type: 'TriangularMesh',
                    mesh: {
                        vertices: stepResult.vertices,
                        normals: stepResult.normals,
                        indices: stepResult.indices
                    },
                    debugMarkers: {
                        singularities: (stepResult.markers || []).map((m) => m.position).flat()
                    }
                }
            };
            this.onFileLoaded({
                filename: name,
                type: 'step',
                data: canonicalEnvelope,
                bufferGeometry,
                isStep: true
            });
        } else {
            throw new Error(`Unsupported file extension: ${name} (expected .json, .stp, .step)`);
        }
    }

    async loadFromUrl(url) {
        try {
            const resp = await fetch(url);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
            const filename = url.split('/').pop().split('?')[0] || 'remote_model.json';
            const lowerName = filename.toLowerCase();
            if (lowerName.endsWith('.stp') || lowerName.endsWith('.step')) {
                const text = await resp.text();
                const stepResult = STPImporter.parse(text);
                const bufferGeometry = STPImporter.toBufferGeometry(stepResult);
                const canonicalEnvelope = {
                    version: '2.0',
                    metadata: { id: filename, name: filename, description: `Remote STEP Model: ${url}` },
                    geometry: {
                        type: 'TriangularMesh',
                        mesh: {
                            vertices: stepResult.vertices,
                            normals: stepResult.normals,
                            indices: stepResult.indices
                        }
                    }
                };
                this.onFileLoaded({
                    filename,
                    type: 'step',
                    data: canonicalEnvelope,
                    bufferGeometry,
                    isStep: true
                });
            } else {
                const data = await resp.json();
                this.onFileLoaded({ filename, type: 'json', data, isStep: false });
            }
        } catch (err) {
            this.onError(err);
        }
    }

    _checkUrlParam() {
        if (typeof window === 'undefined' || !window.location) return;
        const params = new URLSearchParams(window.location.search);
        const targetUrl = params.get('url');
        if (targetUrl) this.loadFromUrl(targetUrl);
    }
}
