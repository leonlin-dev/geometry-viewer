/**
 * CanonicalSceneModel.js — Layer 1: Domain-Agnostic Geometry Protocol
 *
 * Defines the canonical, domain-agnostic scene representation consumed by the
 * core rendering engine (Layer 0) and workspace UI (Layer 3).
 *
 * App-specific adapters translate external/proprietary payloads into this model,
 * placing custom plugin payloads in `extensions` and custom 3D overlays in `layers`.
 */

export class CanonicalSceneModel {
    constructor(options = {}) {
        this.version = options.version || '2.0';
        this.id = options.id || options.caseId || 'unnamed_case';
        this.name = options.name || options.caseName || 'Untitled Model';
        this.description = options.description || '';
        this.tags = Array.isArray(options.tags) ? [...options.tags] : [];

        // Layer 1 Standard Geometry Primitives
        this.mesh = options.mesh || null; // { vertices, normals, indices, colors }
        this.nurbs = normalizeNurbs(options.nurbs);
        this.debugMarkers = options.debugMarkers || { singularities: [] };

        // Vector / Orthogonal Moving Frame Field
        this.frames = options.frames || null; // { type, stations: [{ u, origin, tangent, normal, binormal }] }

        // Scalar Field (error / curvature / distance heatmap)
        this.scalarField = options.scalarField || null; // { name, colormap, range, values }

        // Generic Numerical Audit & Diagnostics
        this.audit = normalizeAudit(options.audit);

        // Declarative Custom Overlay Layers (optional, domain-agnostic)
        this.layers = Array.isArray(options.layers) ? [...options.layers] : [];

        // Multi-Stream Comparison Slot (reserved for simultaneous multi-solver overlay)
        this.streams = Array.isArray(options.streams) ? [...options.streams] : [];

        // Opaque App-Specific Extension Bag for First/Third-Party Plugins
        this.extensions = (options.extensions && typeof options.extensions === 'object')
            ? { ...options.extensions }
            : {};

        // Optional raw payload reference for specialized inspector plugins
        this.raw = options.raw || null;
    }

    hasMesh() {
        return !!(this.mesh && this.mesh.vertices && this.mesh.vertices.length > 0);
    }

    hasNurbs() {
        const curvesCount = Array.isArray(this.nurbs.curves) ? this.nurbs.curves.length : 0;
        const surfsCount = Array.isArray(this.nurbs.surfaces) ? this.nurbs.surfaces.length : 0;
        return (curvesCount + surfsCount) > 0;
    }

    hasFrames() {
        return !!(
            this.frames &&
            Array.isArray(this.frames.stations) &&
            this.frames.stations.length > 0
        );
    }

    hasScalarField() {
        return !!(
            this.scalarField &&
            Array.isArray(this.scalarField.values) &&
            this.scalarField.values.length > 0
        );
    }

    hasCustomLayers() {
        return this.layers.length > 0;
    }

    hasStreams() {
        return this.streams.length > 0;
    }
}

function normalizeNurbs(nurbs) {
    const src = (nurbs && typeof nurbs === 'object') ? nurbs : {};
    return {
        curves: Array.isArray(src.curves) ? src.curves : [],
        surfaces: Array.isArray(src.surfaces) ? src.surfaces : [],
        support_surfaces: Array.isArray(src.support_surfaces) ? src.support_surfaces : []
    };
}

function normalizeAudit(audit) {
    const src = (audit && typeof audit === 'object') ? audit : {};
    return {
        metrics: (src.metrics && typeof src.metrics === 'object') ? src.metrics : {},
        tolerances: (src.tolerances && typeof src.tolerances === 'object') ? src.tolerances : {},
        warnings: Array.isArray(src.warnings) ? src.warnings : [],
        errors: Array.isArray(src.errors) ? src.errors : []
    };
}
