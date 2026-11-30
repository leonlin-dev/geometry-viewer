// ProtocolSource: browser-side WebSocket client for protocol mode.

export class ProtocolSource {
    constructor(serverConfig, onChange) {
        this.config = serverConfig || { host: '127.0.0.1', port: 8090, viewer_path: '/viewer' };
        this.onChange = onChange || (() => {});
        this.snapshot = { apps: [] };
        this.ws = null;
        this.connected = false;
        this.shouldRun = false;
    }

    _url() {
        const { host, port, viewer_path } = this.config;
        const p = viewer_path.startsWith('/') ? viewer_path : `/${viewer_path}`;
        return `ws://${host}:${port}${p}`;
    }

    start() {
        if (this.shouldRun) return;
        this.shouldRun = true;
        this._connect();
    }

    stop() {
        this.shouldRun = false;
        if (this.ws) {
            try { this.ws.close(); } catch (_) {}
            this.ws = null;
        }
        this.connected = false;
    }

    _connect() {
        const url = this._url();
        let ws;
        try {
            ws = new WebSocket(url);
        } catch (e) {
            console.error('[ProtocolSource] failed to construct WebSocket:', e);
            this._scheduleReconnect();
            return;
        }
        this.ws = ws;

        ws.addEventListener('open', () => {
            this.connected = true;
        });
        ws.addEventListener('message', (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch (_) { return; }
            this._handle(msg);
        });
        ws.addEventListener('close', () => {
            this.connected = false;
            this.ws = null;
            if (this.shouldRun) this._scheduleReconnect();
        });
        ws.addEventListener('error', (e) => {
            console.warn('[ProtocolSource] socket error:', e && e.message);
        });
    }

    _scheduleReconnect() {
        if (!this.shouldRun) return;
        setTimeout(() => this._connect(), 2000);
    }

    _handle(msg) {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'snapshot') {
            this.snapshot = msg.payload || { apps: [] };
            this.onChange(this.snapshot);
            return;
        }
        if (msg.type === 'manifest' || msg.type === 'case' || msg.type === 'heartbeat') {
            this._applyProtocolMessage(msg);
            this.onChange(this.snapshot);
            return;
        }
        if (msg.type === 'close') {
            this.snapshot = { apps: this.snapshot.apps.filter((a) => a.app_id !== msg.app_id) };
            this.onChange(this.snapshot);
        }
    }

    _applyProtocolMessage(msg) {
        const app_id = msg.app_id;
        if (!app_id) return;
        let app = this.snapshot.apps.find((a) => a.app_id === app_id);
        if (!app) {
            app = { app_id, manifest: null, cases: [], last_seen: msg.ts || Date.now() };
            this.snapshot.apps.push(app);
        }
        if (msg.type === 'manifest') {
            app.manifest = msg.payload;
            app.cases = [];
        } else if (msg.type === 'case') {
            const idx = app.cases.findIndex((c) => c.file === msg.payload.file);
            if (idx >= 0) app.cases[idx] = msg.payload;
            else app.cases.push(msg.payload);
        }
        app.last_seen = msg.ts || Date.now();
    }

    listApps() { return this.snapshot.apps.slice(); }
    getCasesForApp(app_id) {
        const app = this.snapshot.apps.find((a) => a.app_id === app_id);
        return app ? app.cases.slice() : [];
    }
    getManifestForApp(app_id) {
        const app = this.snapshot.apps.find((a) => a.app_id === app_id);
        return app ? app.manifest : null;
    }
    isConnected() { return this.connected; }
}
