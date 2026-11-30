/**
 * PrimitiveFactory.js — Reusable Layer 0 Three.js Geometry & Overlay Builders
 *
 * Domain-agnostic constructors for NURBS curves/surfaces, fat screen-space
 * polylines (Line2), point clouds, arrows, spheres, text sprites, orthogonal
 * frame fields, and recursive WebGL disposal.
 */

import * as THREE from 'three';
import { NURBSCurve } from 'three/addons/curves/NURBSCurve.js';
import { NURBSSurface } from 'three/addons/curves/NURBSSurface.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export function resolveColorHex(color, fallback = 0x4488ff) {
    if (typeof color === 'number' && Number.isFinite(color)) return color;
    if (typeof color !== 'string') return fallback;
    const s = color.trim();
    if (s.startsWith('#')) {
        const hex = s.length === 4
            ? `${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
            : s.slice(1);
        const parsed = parseInt(hex, 16);
        if (!Number.isNaN(parsed)) return parsed;
    }
    if (s.startsWith('0x') || s.startsWith('0X')) {
        const parsed = parseInt(s, 16);
        if (!Number.isNaN(parsed)) return parsed;
    }
    if (typeof document !== 'undefined') {
        try {
            const probe = document.createElement('div');
            probe.style.color = s;
            document.body.appendChild(probe);
            const rgb = getComputedStyle(probe).color;
            document.body.removeChild(probe);
            const m = rgb.match(/rgb\((\d+),\s*(\d+),\s*(\d+)/);
            if (m) {
                return (parseInt(m[1], 10) << 16)
                    | (parseInt(m[2], 10) << 8)
                    | parseInt(m[3], 10);
            }
        } catch (_) { /* ignore */ }
    }
    return fallback;
}

export function flattenControlPoints(rawCPs) {
    if (!Array.isArray(rawCPs) || rawCPs.length === 0) {
        return { flat: [], isObjectArray: false };
    }
    if (typeof rawCPs[0] === 'object' && rawCPs[0] !== null && !Array.isArray(rawCPs[0])) {
        const flat = [];
        for (const pt of rawCPs) {
            flat.push(
                Number(pt.x) || 0,
                Number(pt.y) || 0,
                Number(pt.z) || 0,
                typeof pt.w === 'number' ? pt.w : 1.0
            );
        }
        return { flat, isObjectArray: true };
    }
    if (Array.isArray(rawCPs[0])) {
        const flat = [];
        const stride = rawCPs[0].length >= 4 ? 4 : 3;
        for (const pt of rawCPs) {
            flat.push(
                Number(pt[0]) || 0,
                Number(pt[1]) || 0,
                Number(pt[2]) || 0
            );
            if (stride === 4) flat.push(typeof pt[3] === 'number' ? pt[3] : 1.0);
        }
        return { flat, isObjectArray: stride === 4 };
    }
    return { flat: rawCPs, isObjectArray: false };
}

export function bSplineBasis(p, t, s, knots) {
    const N = new Float64Array(p + 1);
    const left = new Float64Array(p + 1);
    const right = new Float64Array(p + 1);
    N[0] = 1.0;
    for (let i = 1; i <= p; i++) {
        left[i] = t - knots[s + 1 - i];
        right[i] = knots[s + i] - t;
        let saved = 0.0;
        for (let j = 0; j < i; j++) {
            const denom = right[j + 1] + left[i - j];
            const term = Math.abs(denom) < 1e-12 ? 0.0 : N[j] / denom;
            N[j] = saved + right[j + 1] * term;
            saved = left[i - j] * term;
        }
        N[i] = saved;
    }
    return Array.from(N);
}

export function evalBSplineCurve(t, p, knots, cps, stride, rational) {
    const n = knots.length - 1;
    let s = p;
    for (let i = p; i < n - p; i++) {
        if (knots[i] <= t && t < knots[i + 1]) {
            s = i;
            break;
        }
        if (i === n - p - 1 && t >= knots[i + 1]) {
            s = i;
        }
    }
    const basis = bSplineBasis(p, t, s, knots);
    const offset = (s - p) * stride;
    if (rational) {
        let wx = 0;
        let wy = 0;
        let wz = 0;
        let wsum = 0;
        for (let j = 0; j <= p; j++) {
            const idx = offset + j * stride;
            const w = cps[idx + 3] ?? 1.0;
            wx += basis[j] * cps[idx] * w;
            wy += basis[j] * cps[idx + 1] * w;
            wz += basis[j] * cps[idx + 2] * w;
            wsum += basis[j] * w;
        }
        if (Math.abs(wsum) < 1e-12) return [0, 0, 0];
        return [wx / wsum, wy / wsum, wz / wsum];
    }
    let x = 0;
    let y = 0;
    let z = 0;
    for (let j = 0; j <= p; j++) {
        const idx = offset + j * stride;
        x += basis[j] * cps[idx];
        y += basis[j] * cps[idx + 1];
        z += basis[j] * cps[idx + 2];
    }
    return [x, y, z];
}

export function makeNurbsCurve(data) {
    if (!data) return null;
    try {
        const p = data.degree !== undefined ? data.degree : data.p;
        const { flat: rawCPs, isObjectArray } = flattenControlPoints(
            data.controlPoints || data.control_points
        );
        if (!rawCPs || rawCPs.length === 0) return null;

        let curveKnots;
        let numPts;
        if (Array.isArray(data.knots) && data.knots.length > 0) {
            curveKnots = Array.from(data.knots);
            numPts = curveKnots.length - p - 1;
        } else {
            const guessStride = (typeof data.dim === 'number' && data.dim === 3) ? 3 : 4;
            numPts = Math.floor(rawCPs.length / guessStride);
            curveKnots = [];
            for (let k = 0; k <= p; k++) curveKnots.push(0);
            for (let k = 1; k < numPts - p; k++) curveKnots.push(k);
            for (let k = 0; k <= p; k++) curveKnots.push(Math.max(1, numPts - p));
        }

        const dataDim = typeof data.dim === 'number' ? data.dim : null;
        const realStride = isObjectArray
            ? 4
            : (dataDim === 3 && rawCPs.length % 3 === 0 ? 3 : 4);
        const numCPsProvided = Math.floor(rawCPs.length / realStride);
        if (numCPsProvided === 0 || numPts <= 0) return null;

        const cps = [];
        for (let i = 0; i < numPts; i++) {
            const idx = (i % numCPsProvided) * realStride;
            cps.push(new THREE.Vector4(
                rawCPs[idx],
                rawCPs[idx + 1],
                rawCPs[idx + 2],
                realStride === 4 ? rawCPs[idx + 3] : 1.0
            ));
        }
        return new NURBSCurve(p, curveKnots, cps);
    } catch (_) {
        return null;
    }
}

export function buildNurbsCurveObject(data, options = {}) {
    const curve = makeNurbsCurve(data);
    if (!curve) return null;
    const samples = options.samples ?? 100;
    const pts = curve.getPoints(samples);
    for (const pt of pts) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Number.isFinite(pt.z)) {
            pt.set(0, 0, 0);
        }
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(pts);
    const color = resolveColorHex(options.color ?? data.color, 0x008800);
    const material = new THREE.LineBasicMaterial({
        color,
        linewidth: options.linewidth ?? 2,
        transparent: options.opacity !== undefined && options.opacity < 1,
        opacity: options.opacity ?? 1.0
    });
    const line = new THREE.Line(geometry, material);
    line.userData.label = data.label || '';
    line.userData.kind = data.type || 'curve';
    return { line, curve, points: pts };
}

export function buildNurbsSurfaceGroup(data, options = {}) {
    const label = data.label || options.label || 'Surface';
    const degreeU = data.degreeU !== undefined ? data.degreeU : (data.degree_u !== undefined ? data.degree_u : data.p_u);
    const degreeV = data.degreeV !== undefined ? data.degreeV : (data.degree_v !== undefined ? data.degree_v : data.p_v);
    const knotsU = Array.from(data.knotsU || data.knots_u || []);
    const knotsV = Array.from(data.knotsV || data.knots_v || []);
    const { flat: rawCPs, isObjectArray } = flattenControlPoints(
        data.controlPoints || data.control_points
    );

    if (
        knotsU.length === 0 ||
        knotsV.length === 0 ||
        !rawCPs ||
        rawCPs.length === 0 ||
        knotsU.length < degreeU + 1 ||
        knotsV.length < degreeV + 1
    ) {
        return null;
    }

    const numU = knotsU.length - degreeU - 1;
    const numV = knotsV.length - degreeV - 1;
    const realNumU = data.n_u !== undefined ? data.n_u + 1 : numU;
    const realNumV = data.n_v !== undefined ? data.n_v + 1 : numV;
    const expectedTotal = realNumU * realNumV;
    const stride = isObjectArray
        ? 4
        : Math.max(1, Math.round(rawCPs.length / Math.max(1, expectedTotal)));

    const controlPoints = [];
    for (let i = 0; i < numU; i++) {
        controlPoints[i] = [];
        for (let j = 0; j < numV; j++) {
            const mapI = i % realNumU;
            const mapJ = j % realNumV;
            const idx = (mapJ * realNumU + mapI) * stride;
            controlPoints[i][j] = new THREE.Vector4(
                rawCPs[idx],
                rawCPs[idx + 1],
                rawCPs[idx + 2],
                stride === 4 ? rawCPs[idx + 3] : 1.0
            );
        }
    }

    const ns = new NURBSSurface(degreeU, degreeV, knotsU, knotsV, controlPoints);
    const getSamples = (knots, p, steps) => {
        const min = knots[p];
        const max = knots[knots.length - p - 1];
        const range = max - min;
        const s = [];
        for (let i = 0; i <= steps; i++) s.push(i / steps);
        for (let i = p; i < knots.length - p; i++) {
            if (range > 0) s.push((knots[i] - min) / range);
        }
        s.sort((a, b) => a - b);
        const unique = [s[0]];
        for (let i = 1; i < s.length; i++) {
            if (s[i] - unique[unique.length - 1] > 1e-6) unique.push(s[i]);
        }
        return unique;
    };

    const uS = getSamples(knotsU, degreeU, options.stepsU ?? 40);
    const vS = getSamples(knotsV, degreeV, options.stepsV ?? 40);
    const geom = new THREE.BufferGeometry();
    const verts = [];
    const uvs = [];
    const idxs = [];
    const target = new THREE.Vector3();

    for (let j = 0; j < vS.length; j++) {
        for (let i = 0; i < uS.length; i++) {
            ns.getPoint(uS[i], vS[j], target);
            if (!Number.isFinite(target.x) || !Number.isFinite(target.y) || !Number.isFinite(target.z)) {
                target.set(0, 0, 0);
            }
            verts.push(target.x, target.y, target.z);
            uvs.push(uS[i], vS[j]);
        }
    }
    for (let j = 0; j < vS.length - 1; j++) {
        for (let i = 0; i < uS.length - 1; i++) {
            const a = i + j * uS.length;
            const b = i + 1 + j * uS.length;
            const c = i + (j + 1) * uS.length;
            const d = i + 1 + (j + 1) * uS.length;
            idxs.push(a, b, d, a, d, c);
        }
    }

    geom.setIndex(idxs);
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.computeVertexNormals();

    const color = resolveColorHex(options.color ?? data.color, 0xffaa00);
    const opacity = options.opacity ?? data.opacity ?? 0.7;
    const depthWrite = options.depthWrite ?? data.depthWrite ?? (opacity > 0.3);

    const group = new THREE.Group();
    group.name = label;

    const mat = new THREE.MeshStandardMaterial({
        color,
        side: THREE.DoubleSide,
        metalness: 0.3,
        roughness: 0.4,
        transparent: true,
        opacity,
        depthWrite
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.userData.label = label;
    group.add(mesh);

    const pMat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: options.controlPolygonOpacity ?? 0.2
    });
    for (let j = 0; j < numV; j++) {
        const pts = [];
        for (let i = 0; i < numU; i++) {
            const idx = (j * realNumU + i) * stride;
            const x = Number.isFinite(rawCPs[idx]) ? rawCPs[idx] : 0;
            const y = Number.isFinite(rawCPs[idx + 1]) ? rawCPs[idx + 1] : 0;
            const z = Number.isFinite(rawCPs[idx + 2]) ? rawCPs[idx + 2] : 0;
            pts.push(new THREE.Vector3(x, y, z));
        }
        const netLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), pMat);
        netLine.userData.isControlPolygon = true;
        group.add(netLine);
    }
    for (let i = 0; i < numU; i++) {
        const pts = [];
        for (let j = 0; j < numV; j++) {
            const idx = (j * realNumU + i) * stride;
            const x = Number.isFinite(rawCPs[idx]) ? rawCPs[idx] : 0;
            const y = Number.isFinite(rawCPs[idx + 1]) ? rawCPs[idx + 1] : 0;
            const z = Number.isFinite(rawCPs[idx + 2]) ? rawCPs[idx + 2] : 0;
            pts.push(new THREE.Vector3(x, y, z));
        }
        const netLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), pMat);
        netLine.userData.isControlPolygon = true;
        group.add(netLine);
    }

    return group;
}

export function buildPointCloud(points, options = {}) {
    if (!Array.isArray(points) || points.length === 0) return null;
    const positions = new Float32Array(points.length * 3);
    let writeIdx = 0;
    for (const p of points) {
        const x = Array.isArray(p) ? p[0] : p?.x;
        const y = Array.isArray(p) ? p[1] : p?.y;
        const z = Array.isArray(p) ? p[2] : p?.z;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        positions[writeIdx++] = x;
        positions[writeIdx++] = y;
        positions[writeIdx++] = z;
    }
    if (writeIdx === 0) return null;
    const trimmed = writeIdx === positions.length ? positions : positions.slice(0, writeIdx);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(trimmed, 3));
    const mat = new THREE.PointsMaterial({
        color: resolveColorHex(options.color, 0xff00ff),
        size: options.size ?? 3,
        sizeAttenuation: options.sizeAttenuation ?? false
    });
    const cloud = new THREE.Points(geom, mat);
    if (options.name) cloud.name = options.name;
    return cloud;
}

export function buildFatPolyline(points, options = {}) {
    if (!Array.isArray(points) || points.length < 2) return null;
    const ptsFlat = [];
    for (const pt of points) {
        if (Array.isArray(pt)) ptsFlat.push(pt[0], pt[1], pt[2]);
        else ptsFlat.push(pt.x, pt.y, pt.z);
    }
    const lineGeom = new LineGeometry();
    lineGeom.setPositions(ptsFlat);
    const lineMat = new LineMaterial({
        color: resolveColorHex(options.color, 0x000000),
        linewidth: options.linewidthPx ?? 2.5,
        transparent: (options.opacity ?? 1) < 1,
        opacity: options.opacity ?? 0.95,
        worldUnits: false,
        depthTest: options.depthTest ?? true,
        depthWrite: options.depthWrite ?? true
    });
    const w = options.width ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const h = options.height ?? (typeof window !== 'undefined' ? window.innerHeight : 720);
    lineMat.resolution.set(w, h);
    const line = new Line2(lineGeom, lineMat);
    line.computeLineDistances();
    if (options.renderOrder !== undefined) line.renderOrder = options.renderOrder;
    line.userData.material = lineMat;
    return line;
}

export function buildSphereMarkers(positions, options = {}) {
    const group = new THREE.Group();
    if (!Array.isArray(positions) || positions.length === 0) return group;
    const radius = options.radius ?? 0.05;
    const geom = new THREE.SphereGeometry(radius, options.segments ?? 12, options.segments ?? 12);
    const mat = new THREE.MeshBasicMaterial({
        color: resolveColorHex(options.color, 0xff3366),
        transparent: (options.opacity ?? 1) < 1,
        opacity: options.opacity ?? 1,
        depthTest: options.depthTest ?? true,
        depthWrite: options.depthWrite ?? true
    });
    for (const item of positions) {
        const pt = Array.isArray(item) ? item : item?.position;
        if (!Array.isArray(pt) || pt.length < 3) continue;
        const sphere = new THREE.Mesh(geom, mat);
        sphere.position.set(pt[0], pt[1], pt[2]);
        if (options.renderOrder !== undefined) sphere.renderOrder = options.renderOrder;
        if (item?.label) sphere.userData.label = item.label;
        group.add(sphere);
    }
    return group;
}

export function buildTextSprite(text, options = {}) {
    if (typeof document === 'undefined' || !text) return null;
    const color = resolveColorHex(options.color, 0xffffff);
    const size = options.size ?? 1.0;
    const dpr = Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 2);
    const basePx = 36;
    const fontPx = Math.max(10, Math.round(basePx * Math.max(0.25, size) * dpr));
    const padding = 4 * dpr;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.font = `${fontPx}px sans-serif`;
    const metrics = ctx.measureText(text);
    const w = Math.ceil(metrics.width) + 2 * padding;
    const h = fontPx + 2 * padding;
    canvas.width = w;
    canvas.height = h;
    ctx.font = `${fontPx}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = options.background || '#000000cc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    ctx.fillText(text, w / 2, h / 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set((w / h) * 0.2 * size, 0.2 * size, 1);
    sprite.userData.label = text;
    return sprite;
}

export function buildFrameFieldGroup(frames, scale = 1.0) {
    const group = new THREE.Group();
    group.name = 'Frames';
    const stations = Array.isArray(frames)
        ? frames
        : (frames && Array.isArray(frames.stations) ? frames.stations : []);
    if (stations.length === 0) return group;

    const colors = { tangent: 0xff3366, normal: 0x33ff66, binormal: 0x3366ff };
    const mats = {
        tangent: new THREE.LineBasicMaterial({ color: colors.tangent }),
        normal: new THREE.LineBasicMaterial({ color: colors.normal }),
        binormal: new THREE.LineBasicMaterial({ color: colors.binormal })
    };

    for (const station of stations) {
        if (!station || !Array.isArray(station.origin) || station.origin.length < 3) continue;
        const origin = new THREE.Vector3(station.origin[0], station.origin[1], station.origin[2]);
        for (const axis of ['tangent', 'normal', 'binormal']) {
            const dir = station[axis];
            if (!Array.isArray(dir) || dir.length < 3) continue;
            const end = origin.clone().addScaledVector(
                new THREE.Vector3(dir[0], dir[1], dir[2]),
                scale
            );
            const geom = new THREE.BufferGeometry().setFromPoints([origin, end]);
            group.add(new THREE.Line(geom, mats[axis]));
        }
    }
    return group;
}

export function disposeObject3D(root) {
    if (!root) return;
    const disposedGeoms = new Set();
    const disposedMats = new Set();
    const disposedTex = new Set();
    root.traverse((obj) => {
        if (obj.geometry && !disposedGeoms.has(obj.geometry)) {
            disposedGeoms.add(obj.geometry);
            try { obj.geometry.dispose(); } catch (_) {}
        }
        if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
                if (!mat || disposedMats.has(mat)) continue;
                disposedMats.add(mat);
                if (mat.map && !disposedTex.has(mat.map)) {
                    disposedTex.add(mat.map);
                    try { mat.map.dispose(); } catch (_) {}
                }
                try { mat.dispose(); } catch (_) {}
            }
        }
    });
}
