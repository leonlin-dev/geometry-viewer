/**
 * CanonicalV2Adapter.js — Built-in Domain-Agnostic Adapter
 *
 * Adapts canonical scene_envelope v2.0 payloads (and clean generic v1 mesh/NURBS
 * payloads) into CanonicalSceneModel instances.
 */

import { BaseAdapter } from './BaseAdapter.js';
import { CanonicalSceneModel } from '../protocol/CanonicalSceneModel.js';

export class CanonicalV2Adapter extends BaseAdapter {
    constructor() {
        super('CanonicalV2Adapter');
    }

    canAdapt(rawData) {
        if (!rawData || typeof rawData !== 'object') return false;
        return !!(rawData.geometry || rawData.metadata || rawData.curves || rawData.surfaces);
    }

    adapt(rawData, metadata = {}) {
        if (!rawData || typeof rawData !== 'object') {
            return new CanonicalSceneModel({ id: 'empty', name: 'Empty Payload' });
        }

        const meta = rawData.metadata || {};
        const geom = rawData.geometry || {};
        const id = meta.id || rawData.id || rawData.caseId || metadata.file || 'unnamed';
        const name = meta.name || rawData.name || rawData.caseName || id;
        const description = meta.description || rawData.description || '';
        const tags = Array.isArray(meta.tags)
            ? meta.tags
            : (Array.isArray(rawData.tags) ? rawData.tags : []);

        const nurbsSrc = geom.nurbs || {};
        const nurbs = {
            curves: Array.isArray(nurbsSrc.curves)
                ? nurbsSrc.curves
                : (Array.isArray(rawData.curves) ? rawData.curves : []),
            surfaces: Array.isArray(nurbsSrc.surfaces)
                ? nurbsSrc.surfaces
                : (Array.isArray(rawData.surfaces) ? rawData.surfaces : []),
            support_surfaces: Array.isArray(nurbsSrc.support_surfaces)
                ? nurbsSrc.support_surfaces
                : (Array.isArray(rawData.support_surfaces) ? rawData.support_surfaces : [])
        };

        const frames = geom.frames || (rawData.moving_frame
            ? {
                type: 'RMF',
                stations: Array.isArray(rawData.moving_frame)
                    ? rawData.moving_frame
                    : (rawData.moving_frame.stations || [])
            }
            : null);

        return new CanonicalSceneModel({
            version: rawData.version || '2.0',
            id,
            name,
            description,
            tags,
            mesh: geom.mesh || null,
            nurbs,
            debugMarkers: geom.debugMarkers || { singularities: [] },
            frames,
            scalarField: geom.scalar_field || rawData.scalar_field || null,
            audit: rawData.audit || {},
            layers: Array.isArray(geom.layers) ? geom.layers : (Array.isArray(rawData.layers) ? rawData.layers : []),
            streams: Array.isArray(rawData.streams) ? rawData.streams : [],
            extensions: rawData.extensions || {},
            raw: rawData
        });
    }
}
