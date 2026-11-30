/**
 * FramesInspectorPanel.js — Built-in Layer 3 Generic Moving-Frame Inspector
 *
 * Activated automatically whenever `sceneModel.hasFrames()` is true.
 * Driven exclusively by the standard `sceneModel.frames` primitive
 * (`{ type, stations: [{ u, origin, tangent, normal, binormal }] }`).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeObject3D } from '../core/PrimitiveFactory.js';

const COLOR_T = 0xff3344;
const COLOR_N = 0x33cc66;
const COLOR_B = 0x3366ff;
const COLOR_STATION = 0x222222;
const COLOR_PLANE_EDGE = 0x666666;
const COLOR_RIBBON = 0x00aa88;

export class FramesInspectorPanel {
    constructor(container, sceneModel, options = {}) {
        this.container = container;
        this.sceneModel = sceneModel || null;
        this.skeletonGroup = options.skeletonGroup || null;

        this._layerVisible = { frames: true, planes: true, ribbon: true, stations: true };
        this._planeScale = 1.0;
        this._stride = 1;
        this._highlightedStation = null;

        this._dom = null;
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.controls = null;
        this._rafId = null;
        this._running = false;
        this._boundResize = () => this._handleResize();

        this.stationsGroup = new THREE.Group();
        this.framesGroup = new THREE.Group();
        this.planesGroup = new THREE.Group();
        this.ribbonGroup = new THREE.Group();
        this.skeletonShadow = null;
        this._stationMeshes = [];
        this._frameArrows = [];
        this._planeOutlines = [];
        this._ribbonMesh = null;

        this._buildDom();
        this._initThree();
        this._refreshSkeleton();
        this._applyModel(this.sceneModel);
        if (typeof window !== 'undefined') window.addEventListener('resize', this._boundResize);
        this._startLoop();
    }

    _buildDom() {
        const root = document.createElement('div');
        root.className = 'frames-inspector-panel';

        const viewport = document.createElement('div');
        viewport.className = 'frames-inspector-viewport';
        const empty = document.createElement('div');
        empty.className = 'frames-inspector-empty';
        empty.textContent = 'No frame stations available';
        empty.style.display = 'none';
        viewport.appendChild(empty);

        const side = document.createElement('div');
        side.className = 'frames-inspector-side-panel';

        root.appendChild(viewport);
        root.appendChild(side);
        if (this.container) this.container.appendChild(root);

        this._dom = { root, viewport, empty, side };
    }

    _initThree() {
        const w = this._dom.viewport.clientWidth || 800;
        const h = this._dom.viewport.clientHeight || 600;
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xf5f7fa);
        this.camera = new THREE.PerspectiveCamera(60, w / Math.max(1, h), 0.01, 10000);
        this.camera.position.set(4, 4, 6);

        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.domElement.className = 'frames-inspector-canvas';
        this.renderer.setSize(w, h, false);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this._dom.viewport.appendChild(this.renderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
        dirLight.position.set(5, 10, 7.5);
        this.scene.add(dirLight);

        this.scene.add(this.stationsGroup);
        this.scene.add(this.framesGroup);
        this.scene.add(this.planesGroup);
        this.scene.add(this.ribbonGroup);
    }

    _refreshSkeleton() {
        if (this.skeletonShadow) {
            this.scene.remove(this.skeletonShadow);
            disposeObject3D(this.skeletonShadow);
            this.skeletonShadow = null;
        }
        if (!this.skeletonGroup) return;
        const clone = this.skeletonGroup.clone(true);
        clone.traverse((obj) => {
            if (obj.material) {
                obj.material = obj.material.clone();
                obj.material.transparent = true;
                obj.material.opacity = 0.25;
            }
        });
        this.skeletonShadow = clone;
        this.scene.add(clone);
    }

    update(sceneModel) {
        this.sceneModel = sceneModel || null;
        this._highlightedStation = null;
        this._stride = 1;
        this._applyModel(this.sceneModel);
    }

    _clearGroups() {
        for (const grp of [this.stationsGroup, this.framesGroup, this.planesGroup, this.ribbonGroup]) {
            while (grp.children.length > 0) {
                const c = grp.children[0];
                grp.remove(c);
                disposeObject3D(c);
            }
        }
        this._stationMeshes = [];
        this._frameArrows = [];
        this._planeOutlines = [];
        this._ribbonMesh = null;
    }

    _applyModel(model) {
        this._clearGroups();
        const stations = model?.frames?.stations || [];
        if (stations.length === 0) {
            this._dom.empty.style.display = 'flex';
            this._renderSidePanel([]);
            return;
        }
        this._dom.empty.style.display = 'none';

        if (stations.length > 16 && this._stride === 1) {
            this._stride = Math.max(1, Math.ceil(stations.length / 16));
        }

        const bbox = new THREE.Box3();
        for (const st of stations) {
            if (Array.isArray(st.origin) && st.origin.length >= 3) {
                bbox.expandByPoint(new THREE.Vector3(st.origin[0], st.origin[1], st.origin[2]));
            }
        }
        if (this.skeletonShadow) bbox.expandByObject(this.skeletonShadow);

        const diag = bbox.isEmpty() ? 1.0 : Math.max(1e-4, bbox.getSize(new THREE.Vector3()).length());
        const lRef = Math.max(0.005, Math.min(5.0, diag * 0.08));
        this._lRef = lRef;

        const visibleStations = stations.filter((_, idx) => idx % this._stride === 0);
        const sphereGeom = new THREE.SphereGeometry(lRef * 0.14, 10, 10);

        visibleStations.forEach((st, idx) => {
            const origin = new THREE.Vector3(...st.origin);
            const tVec = new THREE.Vector3(...st.tangent).normalize();
            const nVec = new THREE.Vector3(...st.normal).normalize();
            const bVec = new THREE.Vector3(...st.binormal).normalize();

            const sphereMat = new THREE.MeshBasicMaterial({ color: COLOR_STATION, transparent: true, opacity: 1.0 });
            const sphere = new THREE.Mesh(sphereGeom, sphereMat);
            sphere.position.copy(origin);
            this.stationsGroup.add(sphere);
            this._stationMeshes.push(sphere);

            const arrowT = new THREE.ArrowHelper(tVec, origin, lRef, COLOR_T, lRef * 0.22, lRef * 0.12);
            const arrowN = new THREE.ArrowHelper(nVec, origin, lRef, COLOR_N, lRef * 0.22, lRef * 0.12);
            const arrowB = new THREE.ArrowHelper(bVec, origin, lRef, COLOR_B, lRef * 0.22, lRef * 0.12);
            this.framesGroup.add(arrowT, arrowN, arrowB);
            this._frameArrows.push({ idx, arrows: [arrowT, arrowN, arrowB] });
        });

        this._rebuildPlanes(visibleStations);
        this._rebuildRibbon(visibleStations);
        this._applyLayerVisibility();
        this._renderSidePanel(visibleStations);

        if (!bbox.isEmpty()) {
            const center = bbox.getCenter(new THREE.Vector3());
            this.camera.position.set(center.x + diag, center.y + diag, center.z + diag);
            this.controls.target.copy(center);
            this.controls.update();
        }
    }

    _rebuildPlanes(visibleStations) {
        while (this.planesGroup.children.length > 0) {
            const c = this.planesGroup.children[0];
            this.planesGroup.remove(c);
            disposeObject3D(c);
        }
        this._planeOutlines = [];
        const half = (this._lRef || 0.2) * 0.75 * this._planeScale;
        const mat = new THREE.LineBasicMaterial({ color: COLOR_PLANE_EDGE, transparent: true, opacity: 0.6 });
        for (const st of visibleStations) {
            const o = new THREE.Vector3(...st.origin);
            const n = new THREE.Vector3(...st.normal).normalize().multiplyScalar(half);
            const b = new THREE.Vector3(...st.binormal).normalize().multiplyScalar(half);
            const pts = [
                o.clone().add(n).add(b),
                o.clone().sub(n).add(b),
                o.clone().sub(n).sub(b),
                o.clone().add(n).sub(b)
            ];
            const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), mat);
            this.planesGroup.add(loop);
            this._planeOutlines.push(loop);
        }
    }

    _rebuildRibbon(visibleStations) {
        while (this.ribbonGroup.children.length > 0) {
            const c = this.ribbonGroup.children[0];
            this.ribbonGroup.remove(c);
            disposeObject3D(c);
        }
        if (visibleStations.length < 2) return;
        const half = (this._lRef || 0.2) * 0.5;
        const verts = [];
        const idxs = [];
        for (let i = 0; i < visibleStations.length; i++) {
            const st = visibleStations[i];
            const o = new THREE.Vector3(...st.origin);
            const n = new THREE.Vector3(...st.normal).normalize().multiplyScalar(half);
            const p0 = o.clone().sub(n);
            const p1 = o.clone().add(n);
            verts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
            if (i < visibleStations.length - 1) {
                const base = i * 2;
                idxs.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
            }
        }
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        geom.setIndex(idxs);
        geom.computeVertexNormals();
        const mat = new THREE.MeshBasicMaterial({
            color: COLOR_RIBBON,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.25
        });
        this._ribbonMesh = new THREE.Mesh(geom, mat);
        this.ribbonGroup.add(this._ribbonMesh);
    }

    _applyLayerVisibility() {
        this.framesGroup.visible = !!this._layerVisible.frames;
        this.planesGroup.visible = !!this._layerVisible.planes;
        this.ribbonGroup.visible = !!this._layerVisible.ribbon;
        this.stationsGroup.visible = !!this._layerVisible.stations;
    }

    _renderSidePanel(visibleStations) {
        const side = this._dom.side;
        side.innerHTML = '';
        const title = document.createElement('h3');
        title.style.margin = '0 0 10px 0';
        title.textContent = `Frames (${this.sceneModel?.frames?.type || 'Custom'})`;
        side.appendChild(title);

        const layersDiv = document.createElement('div');
        layersDiv.style.marginBottom = '12px';
        for (const [key, label] of [
            ['frames', 'T/N/B Triads'],
            ['planes', 'Normal Planes'],
            ['ribbon', 'Twist Ribbon'],
            ['stations', 'Stations']
        ]) {
            const row = document.createElement('label');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.gap = '6px';
            row.style.marginBottom = '4px';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = this._layerVisible[key];
            cb.onchange = () => {
                this._layerVisible[key] = cb.checked;
                this._applyLayerVisibility();
            };
            row.appendChild(cb);
            row.appendChild(document.createTextNode(label));
            layersDiv.appendChild(row);
        }
        side.appendChild(layersDiv);

        const listTitle = document.createElement('div');
        listTitle.style.fontWeight = '600';
        listTitle.style.marginBottom = '6px';
        listTitle.textContent = `Stations (${visibleStations.length})`;
        side.appendChild(listTitle);

        visibleStations.forEach((st, idx) => {
            const row = document.createElement('div');
            row.className = `frames-station-row ${this._highlightedStation === idx ? 'active' : ''}`;
            const uTxt = typeof st.u === 'number' ? st.u.toFixed(4) : String(idx);
            row.textContent = `#${idx}  u=${uTxt}`;
            row.onclick = () => {
                this._highlightedStation = (this._highlightedStation === idx) ? null : idx;
                this._applyHighlight();
                side.querySelectorAll('.frames-station-row').forEach((el, i) => {
                    el.classList.toggle('active', i === this._highlightedStation);
                });
            };
            side.appendChild(row);
        });
    }

    _applyHighlight() {
        const hi = this._highlightedStation;
        this._stationMeshes.forEach((m, idx) => {
            const scale = hi === null ? 1.0 : (idx === hi ? 1.8 : 0.7);
            m.scale.setScalar(scale);
            m.material.opacity = hi === null || idx === hi ? 1.0 : 0.25;
        });
    }

    _handleResize() {
        if (!this.renderer || !this.camera || !this._dom?.viewport) return;
        const w = this._dom.viewport.clientWidth || 800;
        const h = this._dom.viewport.clientHeight || 600;
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / Math.max(1, h);
        this.camera.updateProjectionMatrix();
    }

    _startLoop() {
        if (typeof requestAnimationFrame !== 'function') return;
        this._running = true;
        const tick = () => {
            if (!this._running) return;
            this._rafId = requestAnimationFrame(tick);
            if (this.controls) this.controls.update();
            if (this.renderer) this.renderer.render(this.scene, this.camera);
        };
        tick();
    }

    dispose() {
        this._running = false;
        if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
        if (typeof window !== 'undefined') window.removeEventListener('resize', this._boundResize);
        this._clearGroups();
        if (this.skeletonShadow) {
            this.scene.remove(this.skeletonShadow);
            disposeObject3D(this.skeletonShadow);
            this.skeletonShadow = null;
        }
        if (this.controls) {
            try { this.controls.dispose(); } catch (_) {}
            this.controls = null;
        }
        if (this.renderer) {
            try { this.renderer.dispose(); } catch (_) {}
            this.renderer = null;
        }
        if (this._dom?.root?.parentNode) {
            this._dom.root.parentNode.removeChild(this._dom.root);
        }
        this._dom = null;
    }
}
