/**
 * StateStore.js — Central Reactive Workspace State Store
 */

export class StateStore {
    constructor(initialState = {}) {
        this._state = {
            activeTab: 'scene',
            sceneModel: null,
            caseData: null,
            skeletonGroup: null,
            audit: null,
            ...initialState
        };
        this._listeners = new Map();
    }

    get(key) {
        return this._state[key];
    }

    set(key, value) {
        const prev = this._state[key];
        this._state[key] = value;
        this.emit(`change:${key}`, { value, prev });
        this.emit('change', { key, value, prev });
    }

    subscribe(event, listener) {
        if (!this._listeners.has(event)) {
            this._listeners.set(event, new Set());
        }
        this._listeners.get(event).add(listener);
        return () => {
            const set = this._listeners.get(event);
            if (set) set.delete(listener);
        };
    }

    emit(event, payload) {
        const set = this._listeners.get(event);
        if (!set) return;
        for (const fn of set) {
            try {
                fn(payload);
            } catch (err) {
                console.error(`StateStore listener error on [${event}]:`, err);
            }
        }
    }
}
