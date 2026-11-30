/**
 * STP (STEP) file importer for geometry-viewer.
 * Parses ISO 10303 STEP files to extract triangulated B-Rep geometry.
 */

import * as THREE from 'three';

function tokenizeSTEP(text) {
    const entities = new Map();
    const re = /#(\d+)\s*=\s*([A-Z_][A-Z0-9_]*)\s*\(([\s\S]*?)\);/gi;
    let match;
    while ((match = re.exec(text)) !== null) {
        entities.set(parseInt(match[1], 10), {
            type: match[2].toUpperCase(),
            params: match[3].trim()
        });
    }
    return entities;
}

function splitParams(paramStr) {
    const params = [];
    let depth = 0;
    let current = '';
    let inQuote = false;
    let quoteChar = '';

    for (let i = 0; i < paramStr.length; i++) {
        const ch = paramStr[i];
        if ((ch === '"' || ch === "'") && !inQuote) {
            inQuote = true;
            quoteChar = ch;
        } else if (ch === quoteChar && inQuote) {
            inQuote = false;
            quoteChar = '';
        } else if (!inQuote) {
            if (ch === '(') depth++;
            else if (ch === ')') depth--;
            if (ch === ',' && depth === 0) {
                if (current.trim()) params.push(current.trim());
                current = '';
                continue;
            }
        }
        current += ch;
    }
    if (current.trim()) params.push(current.trim());
    return params;
}

function parseValue(val) {
    val = val.trim();
    if (!val || val === '*') return null;
    if (val.startsWith('(')) {
        const inner = val.slice(1, val.lastIndexOf(')')).trim();
        if (!inner) return [];
        return splitParams(inner).map((v) => parseValue(v.trim()));
    }
    if (val.startsWith('"') && val.endsWith('"')) return val.slice(1, -1);
    if (val.startsWith('#')) return { type: 'ref', id: parseInt(val.slice(1), 10) };
    if (val.startsWith('.')) return val.toUpperCase().slice(1, -1);
    const n = parseFloat(val);
    return Number.isNaN(n) ? val : n;
}

function collectRefs(parsedValue) {
    if (!parsedValue) return [];
    if (parsedValue.type === 'ref') return [parsedValue];
    if (typeof parsedValue === 'string' && /^#[\w]+$/.test(parsedValue)) return [parsedValue];
    if (Array.isArray(parsedValue)) {
        const refs = [];
        for (const item of parsedValue) refs.push(...collectRefs(item));
        return refs;
    }
    return [];
}

function resolveRefId(ref) {
    if (!ref) return null;
    if (typeof ref === 'string') return parseInt(ref.replace('#', ''), 10);
    if (typeof ref === 'object' && ref.type === 'ref') return ref.id;
    return null;
}

function resolveCartesianPoint(ref, entMap, cache) {
    const id = resolveRefId(ref);
    if (id === null || Number.isNaN(id)) return null;
    if (cache.has(id)) return cache.get(id);
    const ent = entMap.get(id);
    if (!ent) {
        cache.set(id, null);
        return null;
    }
    if (ent.type === 'CARTESIAN_POINT') {
        const parts = splitParams(ent.params).map((p) => parseValue(p.trim()));
        let coords = null;
        if (parts.length === 1 && Array.isArray(parts[0])) {
            coords = parts[0].slice(0, 3).map(Number);
        } else {
            for (const p of parts) {
                if (Array.isArray(p)) {
                    coords = p.slice(0, 3).map(Number);
                    break;
                }
            }
            if (!coords) coords = parts.slice(0, 3).map(Number);
        }
        cache.set(id, coords);
        return coords;
    }
    if (ent.type === 'VERTEX_POINT') {
        const vpParts = splitParams(ent.params).map((p) => parseValue(p.trim()));
        let pt = null;
        for (const p of vpParts) {
            if (p && p.type === 'ref') {
                pt = resolveCartesianPoint(p, entMap, cache);
                break;
            }
        }
        cache.set(id, pt);
        return pt;
    }
    cache.set(id, null);
    return null;
}

function getLoopPoints(ent, entMap, cache) {
    if (!ent) return [];
    if (ent.type === 'FACE_OUTER_BOUND' || ent.type === 'FACE_BOUND') {
        const parts = splitParams(ent.params).map((p) => parseValue(p.trim()));
        const refs = collectRefs(parts[1]);
        const loopId = resolveRefId(refs[0]);
        if (loopId === null) return [];
        const loopEnt = entMap.get(loopId);
        return loopEnt ? getLoopPoints(loopEnt, entMap, cache) : [];
    }
    if (ent.type === 'EDGE_LOOP') {
        const parts = splitParams(ent.params).map((p) => parseValue(p.trim()));
        const allRefs = [];
        for (const p of parts) allRefs.push(...collectRefs(p));
        const pts = [];
        for (const edgeRef of allRefs) {
            const edgeId = resolveRefId(edgeRef);
            if (edgeId === null) continue;
            const edgeEnt = entMap.get(edgeId);
            if (!edgeEnt) continue;

            let ecEnt = edgeEnt;
            if (edgeEnt.type === 'ORIENTED_EDGE') {
                const oeParts = splitParams(edgeEnt.params).map((p) => parseValue(p.trim()));
                const refs2 = collectRefs(oeParts[0]);
                const oeId = resolveRefId(refs2[0]);
                if (oeId !== null && entMap.get(oeId)) ecEnt = entMap.get(oeId);
            }
            if (!ecEnt || ecEnt.type !== 'EDGE_CURVE') continue;
            const ecParts = splitParams(ecEnt.params).map((p) => parseValue(p.trim()));
            const ecRefs = collectRefs(ecParts);
            const vertexRefs = ecRefs.filter((r) => {
                const rid = resolveRefId(r);
                const e = rid !== null ? entMap.get(rid) : null;
                return e && e.type === 'VERTEX_POINT';
            });
            const startPt = resolveCartesianPoint(vertexRefs[0] || null, entMap, cache);
            const endPt = resolveCartesianPoint(vertexRefs[1] || null, entMap, cache);
            if (startPt) pts.push(startPt);
            if (endPt) pts.push(endPt);
        }
        return pts;
    }
    return [];
}

function computeFaceNormal(facePts) {
    if (facePts.length < 3) return [0, 0, 1];
    const [a, b, c] = facePts;
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    return len < 1e-10 ? [0, 0, 1] : [nx / len, ny / len, nz / len];
}

function triangulateFan(pts, sameSense) {
    if (pts.length < 3) return [];
    const normal = computeFaceNormal(pts);
    const tris = [];
    for (let i = 1; i < pts.length - 1; i++) {
        tris.push(sameSense
            ? { pts: [pts[0], pts[i], pts[i + 1]], normal }
            : { pts: [pts[0], pts[i + 1], pts[i]], normal });
    }
    return tris;
}

export class STPImporter {
    static parse(text) {
        const entities = tokenizeSTEP(text);
        const cache = new Map();
        const vertices = [];
        const normals = [];
        const indices = [];
        const markers = [];
        let vOffset = 0;

        for (const [, ent] of entities) {
            if (ent.type !== 'MANIFOLD_SOLID_BREP') continue;
            const parts = splitParams(ent.params).map((p) => parseValue(p.trim()));
            const allRefs = collectRefs(parts);
            const shellId = resolveRefId(allRefs[0]);
            if (shellId === null) continue;
            const shellEnt = entities.get(shellId);
            if (!shellEnt) continue;

            const shellParts = splitParams(shellEnt.params).map((p) => parseValue(p.trim()));
            const shellRefs = collectRefs(shellParts);

            for (const faceRef of shellRefs) {
                const faceId = resolveRefId(faceRef);
                const faceEnt = faceId !== null ? entities.get(faceId) : null;
                if (!faceEnt || faceEnt.type !== 'ADVANCED_FACE') continue;

                const faceParts = splitParams(faceEnt.params).map((p) => parseValue(p.trim()));
                const sameSense = faceParts[faceParts.length - 1] === 'T';
                const faceBoundRefs = collectRefs(faceParts[1]);

                for (const boundRef of faceBoundRefs) {
                    const boundId = resolveRefId(boundRef);
                    const boundEnt = boundId !== null ? entities.get(boundId) : null;
                    if (!boundEnt || (boundEnt.type !== 'FACE_OUTER_BOUND' && boundEnt.type !== 'FACE_BOUND')) {
                        continue;
                    }
                    const boundParts = splitParams(boundEnt.params).map((p) => parseValue(p.trim()));
                    const loopId = resolveRefId(collectRefs(boundParts)[0]);
                    const loopEnt = loopId !== null ? entities.get(loopId) : null;
                    if (!loopEnt || loopEnt.type !== 'EDGE_LOOP') continue;

                    const pts = getLoopPoints(loopEnt, entities, cache);
                    if (pts.length < 3) continue;

                    const tris = triangulateFan(pts, sameSense);
                    for (const tri of tris) {
                        const baseIdx = vOffset;
                        for (const pt of tri.pts) {
                            vertices.push(...pt);
                            normals.push(...tri.normal);
                        }
                        indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
                        vOffset += 3;
                    }
                }
            }
        }

        return { vertices, normals, indices, markers };
    }

    static parseBuffer(buffer) {
        try {
            return this.parse(new TextDecoder('utf-8').decode(buffer));
        } catch {
            return this.parse(new TextDecoder('iso-8859-1').decode(buffer));
        }
    }

    static toBufferGeometry(parsed) {
        const geo = new THREE.BufferGeometry();
        if (parsed.vertices.length > 0) {
            geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(parsed.vertices), 3));
        }
        if (parsed.normals.length > 0) {
            geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(parsed.normals), 3));
        } else if (parsed.vertices.length > 0) {
            geo.computeVertexNormals();
        }
        if (parsed.indices.length > 0) {
            geo.setIndex(new THREE.BufferAttribute(new Uint32Array(parsed.indices), 1));
        }
        return geo;
    }
}
