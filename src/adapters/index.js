/**
 * adapters/index.js — Ingestion Adapter Registry
 */

import { BaseAdapter } from './BaseAdapter.js';
import { CanonicalV2Adapter } from './CanonicalV2Adapter.js';

export class AdapterRegistry {
    constructor() {
        this._entries = [];
        this._fallback = new CanonicalV2Adapter();
        this.register(this._fallback, { priority: -100 });
    }

    register(adapter, { priority = 0 } = {}) {
        if (!adapter || typeof adapter.canAdapt !== 'function' || typeof adapter.adapt !== 'function') {
            throw new Error('AdapterRegistry.register requires an adapter with canAdapt() and adapt()');
        }
        this._entries.push({ adapter, priority });
        this._entries.sort((a, b) => b.priority - a.priority);
        return this;
    }

    resolve(rawData) {
        for (const entry of this._entries) {
            if (entry.adapter.canAdapt(rawData)) {
                return entry.adapter;
            }
        }
        return this._fallback;
    }

    list() {
        return this._entries.map((e) => e.adapter);
    }
}

export const defaultAdapterRegistry = new AdapterRegistry();

export function getAdapterForPayload(rawData) {
    return defaultAdapterRegistry.resolve(rawData);
}

export { BaseAdapter, CanonicalV2Adapter };
