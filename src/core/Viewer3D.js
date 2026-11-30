/**
 * Viewer3D.js — Layer 0: Domain-Agnostic Core Rendering Engine
 *
 * Manages the Three.js scene, camera, lighting, standard geometry primitives
 * (meshes, NURBS curves/surfaces, vector frame fields, scalar fields, debug
 * markers), generic named overlay layers, multi-stream slots, world-space
 * recentering, and WebGL resource disposal.
 *
 * Strictly domain-agnostic: contains zero algorithm-specific logic.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VertexNormalsHelper } from 'three/addons/helpers/VertexNormalsHelper.js';
import {
    buildFrameFieldGroup,
    buildNurbsCurveObject,
    buildNurbsSurfaceGroup,
    buildPointCloud,
    buildSphereMarkers,
    disposeObject3D,
    resolveColorHex
} from './PrimitiveFactory.js';

const DEFAULT_SURFACE_PALETTE = [
    0xffaa00, 0x00aaff, 0x00ff88, 0xff5500, 0xaa00ff, 0x00ffaa
];

export class Viewer3D {
    constructor(options = {}) {
        const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const winH = typeof window !== 'undefined' ? window.innerHeight : 720;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(75, winW / Math.max(1, winH), 0.1, 10000);
        this.renderer = null;
        this.controls = null;
        this.container = null;

        this.mesh = null;
        this.normalsHelper = null;
        this.grid = null;
        this.gridXZ = null;
        this.axesHelper = null;

        this.markersGroup = new THREE.Group();
        this.markersGroup.name = 'markersGroup';
        this.nurbsGroup = new THREE.Group();
        this.nurbsGroup.name = 'nurbsGroup';
        this.framesGroup = new THREE.Group();
        this.framesGroup.name = 'framesGroup';
        this.customLayersRoot = new THREE.Group();
        this.customLayersRoot.name = 'customLayersRoot';
        this.streamsRoot = new THREE.Group();
        this.streamsRoot.name = 'streamsRoot';

        this.surfaceGroups = {};
        this.curveGroups = {};
        this.customLayers = new Map();
        this.streamGroups = new Map();

        this.worldOffset = new THREE.Vector3(0, 0, 0);
        this.sceneBBox = {
            min: new THREE.Vector3(-0.5, -0.5, -0.5),
            max: new THREE.Vector3(0.5, 0.5, 0.5),
            center: new THREE.Vector3(0, 0, 0),
            diagonal: 1.0
        };

        this.scene.add(this.markersGroup);
        this.scene.add(this.nurbsGroup);
        this.scene.add(this.framesGroup);
        this.scene.add(this.customLayersRoot);
        this.scene.add(this.streamsRoot);

        this.material = new THREE.MeshPhongMaterial({
            color: options.meshColor ?? 0x4488ff,
            side: THREE.DoubleSide,
            flatShading: false,
            shininess: 30,
            specular: 0x111111,
            transparent: true,
            opacity: 0.6
        });

        this._rafId = null;
        this._boundResize = () => this.handleResize();
        this._surfacePalette = options.surfacePalette || DEFAULT_SURFACE_PALETTE;
    }

    init(container) {
        this.container = container;
        const w = container?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
        const h = container?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);

        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setSize(w, h);
        this.renderer.setPixelRatio(typeof window !== 'undefined' ? window.devicePixelRatio : 1);
        this.renderer.shadowMap.enabled = true;
        if (container) container.appendChild(this.renderer.domElement);

        this.scene.background = new THREE.Color(0xf5f7fa);

        const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
        this.scene.add(ambientLight);

        const mainLight = new THREE.DirectionalLight(0xffffff, 1.0);
        mainLight.position.set(5, 10, 7.5);
        this.scene.add(mainLight);

        this.grid = new THREE.GridHelper(20, 20, 0xbbbbbb, 0xdddddd);
        this.grid.rotation.x = Math.PI / 2;
        this.scene.add(this.grid);

        this.gridXZ = new THREE.GridHelper(20, 20, 0xcccccc, 0xeeeeee);
        this.scene.add(this.gridXZ);

        this.axesHelper = new THREE.AxesHelper(5);
        this.scene.add(this.axesHelper);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.camera.position.set(5, 5, 10);
        this.controls.update();

        if (typeof window !== 'undefined') {
            window.addEventListener('resize', this._boundResize);
        }
        this._startLoop();
    }

    _startLoop() {
        if (typeof requestAnimationFrame !== 'function' || !this.renderer) return;
        const tick = () => {
            this._rafId = requestAnimationFrame(tick);
            if (this.controls) this.controls.update();
            if (this.renderer) this.renderer.render(this.scene, this.camera);
        };
        tick();
    }

    clearScene() {
        if (this.mesh) {
            this.scene.remove(this.mesh);
            disposeObject3D(this.mesh);
            this.mesh = null;
        }
        if (this.normalsHelper) {
            this.scene.remove(this.normalsHelper);
            disposeObject3D(this.normalsHelper);
            this.normalsHelper = null;
        }

        [this.markersGroup, this.nurbsGroup, this.framesGroup].forEach((group) => {
            while (group.children.length > 0) {
                const child = group.children[0];
                group.remove(child);
                disposeObject3D(child);
            }
        });

        this.clearCustomLayers();
        this.clearStreams();
        this.surfaceGroups = {};
        this.curveGroups = {};
        this.worldOffset.set(0, 0, 0);
    }

    /**
     * Render a domain-agnostic CanonicalSceneModel (or raw mesh/nurbs/frames).
     */
    loadScene(sceneModel, options = {}) {
        this.clearScene();

        if (!sceneModel) {
            return { surfaceLabels: [], curveLabels: [], layerKeys: [], bbox: this.getSceneBBox() };
        }

        // 1. Triangular Mesh (+ optional scalar field vertex coloring)
        if (sceneModel.hasMesh && sceneModel.hasMesh()) {
            const geom = buildBufferGeometryFromMesh(sceneModel.mesh, sceneModel.scalarField);
            this.material.vertexColors = !!geom.getAttribute('color');
            this.material.needsUpdate = true;
            this.mesh = new THREE.Mesh(geom, this.material);
            this.mesh.name = 'primaryMesh';
            this.scene.add(this.mesh);
        }

        // 2. Debug Singularity Markers
        const singularities = sceneModel.debugMarkers?.singularities || [];
        if (singularities.length > 0) {
            const pts = [];
            if (typeof singularities[0] === 'number') {
                for (let i = 0; i + 2 < singularities.length; i += 3) {
                    pts.push([singularities[i], singularities[i + 1], singularities[i + 2]]);
                }
            } else {
                for (const s of singularities) {
                    if (Array.isArray(s?.position)) pts.push(s);
                }
            }
            const markerGroup = buildSphereMarkers(pts, { radius: 0.05, color: 0xff3366 });
            this.markersGroup.add(markerGroup);
        }

        // 3. NURBS Curves & Surfaces
        const surfaceLabels = [];
        if (sceneModel.nurbs) {
            const nurbsResult = this._addNurbsPrimitives(sceneModel.nurbs, options);
            surfaceLabels.push(...nurbsResult.surfaceLabels);
        }

        // 4. Declarative custom layers from sceneModel.layers[]
        if (Array.isArray(sceneModel.layers)) {
            for (const layerDef of sceneModel.layers) {
                if (!layerDef || !layerDef.id) continue;
                const grp = this._buildDeclarativeLayer(layerDef);
                if (grp) {
                    this.registerLayer(layerDef.id, grp, {
                        label: layerDef.label || layerDef.id,
                        visible: layerDef.visible !== false,
                        category: layerDef.category || 'overlay'
                    });
                }
            }
        }

        // 5. Compute unified bbox and recenter scene around origin
        this.recenterScene(sceneModel);

        // 6. Moving Frame Field (built after bbox diagonal is known)
        if (sceneModel.hasFrames && sceneModel.hasFrames()) {
            const scale = Math.max(1e-4, 0.1 * this.sceneBBox.diagonal);
            const fGroup = buildFrameFieldGroup(sceneModel.frames, scale);
            fGroup.name = 'Frames';
            this.surfaceGroups['Frames'] = fGroup;
            this.framesGroup.add(fGroup);
            surfaceLabels.push('Frames');
        }

        return {
            surfaceLabels,
            curveLabels: Object.keys(this.curveGroups),
            layerKeys: this.getLayerKeys(),
            bbox: this.getSceneBBox()
        };
    }

    _addNurbsPrimitives(nurbsData, options = {}) {
        const surfaceLabels = [];
        const curveStyles = options.curveColors || {
            section: 0x000000,
            guide: 0xff00ff,
            section_target: 0xff8800,
            spine: 0x008800
        };
        const surfaceStyles = options.surfaceStyles || {};

        if (Array.isArray(nurbsData.curves)) {
            nurbsData.curves.forEach((data, idx) => {
                const label = data.label || `curve_${idx}`;
                const color = data.color !== undefined
                    ? data.color
                    : (curveStyles[data.type] ?? 0x008800);
                const res = buildNurbsCurveObject(data, { color, samples: 100 });
                if (!res) return;
                if (!this.curveGroups[label]) {
                    this.curveGroups[label] = new THREE.Group();
                    this.curveGroups[label].name = label;
                    this.nurbsGroup.add(this.curveGroups[label]);
                }
                this.curveGroups[label].add(res.line);
            });
        }

        const allSurfaces = [
            ...(Array.isArray(nurbsData.surfaces) ? nurbsData.surfaces : []),
            ...(Array.isArray(nurbsData.support_surfaces) ? nurbsData.support_surfaces : [])
        ];
        allSurfaces.forEach((data, idx) => {
            const label = data.label || `Surface_${idx}`;
            const style = surfaceStyles[label] || {};
            const color = data.color ?? style.color ?? this._surfacePalette[idx % this._surfacePalette.length];
            const group = buildNurbsSurfaceGroup(data, {
                label,
                color,
                opacity: data.opacity ?? style.opacity ?? 0.7,
                depthWrite: data.depthWrite ?? style.depthWrite
            });
            if (!group) return;
            surfaceLabels.push(label);
            if (!this.surfaceGroups[label]) {
                this.surfaceGroups[label] = group;
                this.nurbsGroup.add(group);
            } else {
                this.surfaceGroups[label].add(group);
            }
        });

        return { surfaceLabels };
    }

    _buildDeclarativeLayer(layerDef) {
        const grp = new THREE.Group();
        grp.name = layerDef.id;
        if (Array.isArray(layerDef.points) && layerDef.points.length > 0) {
            const cloud = buildPointCloud(layerDef.points, {
                color: layerDef.color ?? 0xff00ff,
                size: layerDef.pointSize ?? 3,
                name: `${layerDef.id}_points`
            });
            if (cloud) grp.add(cloud);
        }
        if (Array.isArray(layerDef.polylines)) {
            for (const pl of layerDef.polylines) {
                const pts = (pl.points || pl).map((p) =>
                    Array.isArray(p)
                        ? new THREE.Vector3(p[0], p[1], p[2])
                        : new THREE.Vector3(p.x, p.y, p.z)
                );
                if (pts.length < 2) continue;
                const geom = new THREE.BufferGeometry().setFromPoints(pts);
                const mat = new THREE.LineBasicMaterial({
                    color: resolveColorHex(pl.color ?? layerDef.color, 0x00ffff)
                });
                grp.add(new THREE.Line(geom, mat));
            }
        }
        return grp;
    }

    recenterScene(sceneModel = null) {
        const bbox = this.computeRawBBox(sceneModel);
        if (!bbox.isEmpty()) {
            const center = new THREE.Vector3();
            bbox.getCenter(center);
            const offset = center.clone().multiplyScalar(-1);
            this.worldOffset.copy(offset);

            if (this.mesh) this.mesh.position.copy(offset);
            this.markersGroup.position.copy(offset);
            this.nurbsGroup.position.copy(offset);
            this.framesGroup.position.copy(offset);
            this.streamsRoot.position.copy(offset);

            for (const entry of this.customLayers.values()) {
                if (entry.meta.applyWorldOffset !== false && entry.group) {
                    entry.group.position.copy(offset);
                }
            }

            if (this.grid) this.grid.position.copy(offset);
            if (this.gridXZ) this.gridXZ.position.copy(offset);
            if (this.axesHelper) this.axesHelper.position.copy(offset);

            const sizeVec = bbox.getSize(new THREE.Vector3());
            const diagonal = Math.max(1e-6, sizeVec.length());
            this.sceneBBox = {
                min: bbox.min.clone(),
                max: bbox.max.clone(),
                center,
                diagonal
            };

            this.camera.position.set(diagonal, diagonal, diagonal);
            if (this.controls) {
                this.controls.target.set(0, 0, 0);
                this.controls.update();
            }
        } else {
            this.worldOffset.set(0, 0, 0);
            this.sceneBBox = {
                min: new THREE.Vector3(-0.5, -0.5, -0.5),
                max: new THREE.Vector3(0.5, 0.5, 0.5),
                center: new THREE.Vector3(0, 0, 0),
                diagonal: 1.0
            };
        }
        return this.getSceneBBox();
    }

    computeRawBBox(sceneModel = null) {
        const bbox = new THREE.Box3();
        const savedPositions = new Map();
        const groupsToMeasure = [
            this.mesh,
            this.markersGroup,
            this.nurbsGroup,
            this.framesGroup,
            this.streamsRoot
        ].filter(Boolean);

        for (const g of groupsToMeasure) {
            savedPositions.set(g, g.position.clone());
            g.position.set(0, 0, 0);
            bbox.expandByObject(g);
        }

        for (const entry of this.customLayers.values()) {
            if (entry.meta.expandBBox !== false && entry.group) {
                savedPositions.set(entry.group, entry.group.position.clone());
                entry.group.position.set(0, 0, 0);
                bbox.expandByObject(entry.group);
            }
        }

        for (const [obj, pos] of savedPositions.entries()) {
            obj.position.copy(pos);
        }

        if (sceneModel?.frames?.stations) {
            for (const st of sceneModel.frames.stations) {
                if (Array.isArray(st?.origin) && st.origin.length >= 3) {
                    const [x, y, z] = st.origin;
                    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
                        bbox.expandByPoint(new THREE.Vector3(x, y, z));
                    }
                }
            }
        }
        return bbox;
    }

    getSceneBBox() {
        return {
            min: this.sceneBBox.min.clone(),
            max: this.sceneBBox.max.clone(),
            center: this.sceneBBox.center.clone(),
            diagonal: this.sceneBBox.diagonal
        };
    }

    // ---- Generic Custom Overlay Layer Manager ---------------------------

    registerLayer(key, threeObject, meta = {}) {
        if (!key || !threeObject) return;
        if (this.customLayers.has(key)) {
            const prev = this.customLayers.get(key);
            this.customLayersRoot.remove(prev.group);
            disposeObject3D(prev.group);
        }
        threeObject.name = key;
        threeObject.visible = meta.visible !== false;
        if (meta.applyWorldOffset !== false) {
            threeObject.position.copy(this.worldOffset);
        }
        this.customLayersRoot.add(threeObject);
        this.customLayers.set(key, {
            key,
            group: threeObject,
            meta: {
                label: meta.label || key,
                category: meta.category || 'overlay',
                visible: threeObject.visible,
                applyWorldOffset: meta.applyWorldOffset !== false,
                expandBBox: meta.expandBBox !== false
            }
        });
    }

    setLayerVisibility(key, visible) {
        const entry = this.customLayers.get(key);
        if (!entry) return false;
        entry.group.visible = !!visible;
        entry.meta.visible = !!visible;
        return true;
    }

    getLayer(key) {
        return this.customLayers.get(key) || null;
    }

    getLayerKeys() {
        return Array.from(this.customLayers.keys());
    }

    listLayers() {
        return Array.from(this.customLayers.values()).map((e) => ({
            key: e.key,
            label: e.meta.label,
            category: e.meta.category,
            visible: e.group.visible
        }));
    }

    clearCustomLayers() {
        for (const entry of this.customLayers.values()) {
            this.customLayersRoot.remove(entry.group);
            disposeObject3D(entry.group);
        }
        this.customLayers.clear();
    }

    // ---- Multi-Stream Overlay Slot (reserved for Phase 2 diff) ----------

    registerStream(streamId, threeObject) {
        if (!streamId || !threeObject) return;
        if (this.streamGroups.has(streamId)) {
            const prev = this.streamGroups.get(streamId);
            this.streamsRoot.remove(prev);
            disposeObject3D(prev);
        }
        threeObject.name = `stream:${streamId}`;
        this.streamsRoot.add(threeObject);
        this.streamGroups.set(streamId, threeObject);
    }

    clearStreams() {
        for (const grp of this.streamGroups.values()) {
            this.streamsRoot.remove(grp);
            disposeObject3D(grp);
        }
        this.streamGroups.clear();
    }

    // ---- Standard Surface / Curve / Display Toggles ---------------------

    setSurfaceVisibility(label, visible) {
        if (this.surfaceGroups[label]) this.surfaceGroups[label].visible = !!visible;
    }

    setCurveVisibility(label, visible) {
        if (this.curveGroups[label]) this.curveGroups[label].visible = !!visible;
    }

    hideSurfaces() {
        if (this.mesh) this.mesh.visible = false;
        if (this.normalsHelper) this.normalsHelper.visible = false;
        for (const g of Object.values(this.surfaceGroups)) {
            if (g) g.visible = false;
        }
    }

    showSurfaces() {
        if (this.mesh) this.mesh.visible = true;
        if (this.normalsHelper) this.normalsHelper.visible = true;
        for (const g of Object.values(this.surfaceGroups)) {
            if (g) g.visible = true;
        }
    }

    setWireframe(enabled) {
        this.material.wireframe = !!enabled;
        this.nurbsGroup.traverse((c) => {
            if (c.isMesh && c.material) c.material.wireframe = !!enabled;
        });
    }

    setControlPolygon(enabled) {
        this.nurbsGroup.traverse((c) => {
            if (c.userData?.isControlPolygon || (c.type === 'Line' && c.material && c.material.opacity < 0.5)) {
                c.visible = !!enabled;
            }
        });
    }

    showNormals(enabled) {
        if (this.normalsHelper) {
            this.scene.remove(this.normalsHelper);
            disposeObject3D(this.normalsHelper);
            this.normalsHelper = null;
        }
        if (enabled && this.mesh) {
            this.normalsHelper = new VertexNormalsHelper(this.mesh, 0.2, 0x00aa00);
            this.normalsHelper.position.copy(this.mesh.position);
            this.scene.add(this.normalsHelper);
        }
    }

    setGrid(enabled) {
        if (this.grid) this.grid.visible = !!enabled;
        if (this.gridXZ) this.gridXZ.visible = !!enabled;
    }

    setMeshColor(color) {
        this.material.color.set(color);
    }

    getPersistentSkeletonGroup() {
        const skeleton = new THREE.Group();
        skeleton.name = 'persistentSkeleton';
        for (const label of Object.keys(this.curveGroups)) {
            const g = this.curveGroups[label];
            if (!g) continue;
            const wrapper = new THREE.Group();
            wrapper.name = label;
            for (const child of g.children) wrapper.add(child.clone(true));
            skeleton.add(wrapper);
        }
        return skeleton;
    }

    handleResize() {
        if (!this.renderer || !this.camera) return;
        const parent = this.renderer.domElement?.parentNode;
        const w = parent?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
        const h = parent?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / Math.max(1, h);
        this.camera.updateProjectionMatrix();

        this.customLayersRoot.traverse((obj) => {
            if (obj.userData?.material?.resolution) {
                obj.userData.material.resolution.set(w, h);
            }
        });
    }

    dispose() {
        if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('resize', this._boundResize);
        }
        this.clearScene();
        if (this.controls) {
            try { this.controls.dispose(); } catch (_) {}
            this.controls = null;
        }
        if (this.renderer) {
            try { this.renderer.dispose(); } catch (_) {}
            this.renderer = null;
        }
    }
}

function buildBufferGeometryFromMesh(meshData, scalarField = null) {
    const geometry = new THREE.BufferGeometry();
    const vertices = new Float32Array(meshData.vertices || []);
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));

    if (meshData.normals && meshData.normals.length > 0) {
        const normals = new Float32Array(meshData.normals);
        geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    }

    if (meshData.colors && meshData.colors.length > 0) {
        const colors = new Float32Array(meshData.colors);
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    } else if (scalarField && Array.isArray(scalarField.values) && scalarField.values.length > 0) {
        const colorArr = mapScalarFieldToColors(scalarField);
        if (colorArr.length === vertices.length) {
            geometry.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
        }
    }

    if (meshData.indices && meshData.indices.length > 0) {
        const useUint32 = (vertices.length / 3) > 65535;
        const indices = useUint32
            ? new Uint32Array(meshData.indices)
            : new Uint16Array(meshData.indices);
        geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    }

    if (!meshData.normals || meshData.normals.length === 0) {
        geometry.computeVertexNormals();
    }
    return geometry;
}

function mapScalarFieldToColors(scalarField) {
    const values = scalarField.values || [];
    let minV = Array.isArray(scalarField.range) ? scalarField.range[0] : Infinity;
    let maxV = Array.isArray(scalarField.range) ? scalarField.range[1] : -Infinity;
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
        minV = Infinity;
        maxV = -Infinity;
        for (const v of values) {
            if (Number.isFinite(v)) {
                if (v < minV) minV = v;
                if (v > maxV) maxV = v;
            }
        }
    }
    const span = (maxV - minV) > 1e-12 ? (maxV - minV) : 1.0;
    const out = new Float32Array(values.length * 3);
    for (let i = 0; i < values.length; i++) {
        const t = Math.min(1, Math.max(0, (values[i] - minV) / span));
        // Viridis-like blue -> green -> red ramp
        const r = t < 0.5 ? t * 2 : 1.0;
        const g = t < 0.5 ? 0.3 + t * 1.4 : 1.0 - (t - 0.5) * 1.6;
        const b = t < 0.5 ? 1.0 - t * 1.6 : 0.2;
        out[i * 3] = r;
        out[i * 3 + 1] = g;
        out[i * 3 + 2] = b;
    }
    return out;
}
