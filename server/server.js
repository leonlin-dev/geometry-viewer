// Generic WebSocket push server for geometry-viewer protocol mode.

import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { getProtocolServerConfig } from '../config/loader.js';

const { host: HOST, port: PORT, ingest_path: INGEST_PATH, viewer_path: VIEWER_PATH } =
    getProtocolServerConfig();

class AppSession {
    constructor({ app_id, socket }) {
        this.app_id = app_id;
        this.socket = socket;
        this.manifest = null;
        this.cases = new Map();
        this.lastSeen = Date.now();
    }

    ingest(msg) {
        this.lastSeen = Date.now();
        if (msg.type === 'manifest') {
            this.manifest = msg.payload;
            this.cases.clear();
        } else if (msg.type === 'case') {
            const p = msg.payload;
            this.cases.set(p.file, p);
        }
    }
}

class ServerState {
    constructor() {
        this.appSessions = new Map();
        this.viewerClients = new Set();
        this._id = 0;
    }

    addApp(socket) {
        const key = `pending:${++this._id}`;
        const session = new AppSession({ app_id: key, socket });
        this.appSessions.set(key, session);
        socket._session = session;
        return session;
    }

    promotePending(socket, app_id) {
        const old = socket._session;
        if (old && old.app_id.startsWith('pending:')) {
            this.appSessions.delete(old.app_id);
            old.app_id = app_id;
            this.appSessions.set(app_id, old);
        }
        return socket._session;
    }

    removeApp(socket) {
        const s = socket._session;
        if (s) this.appSessions.delete(s.app_id);
    }

    addViewer(socket) { this.viewerClients.add(socket); }
    removeViewer(socket) { this.viewerClients.delete(socket); }

    broadcast(msg) {
        const json = JSON.stringify(msg);
        for (const c of this.viewerClients) {
            if (c.readyState === 1) c.send(json);
        }
    }

    snapshot() {
        const apps = [];
        for (const [app_id, s] of this.appSessions) {
            apps.push({
                app_id,
                manifest: s.manifest,
                cases: Array.from(s.cases.values()),
                last_seen: s.lastSeen
            });
        }
        return { apps };
    }
}

const state = new ServerState();

const http = createServer((req, res) => {
    if (req.url === '/health') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({
            ok: true,
            mode: 'protocol',
            ingest_path: INGEST_PATH,
            viewer_path: VIEWER_PATH,
            apps: state.appSessions.size,
            viewers: state.viewerClients.size
        }));
        return;
    }
    res.statusCode = 404;
    res.end('Not found');
});

const wss = new WebSocketServer({ noServer: true });

http.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === INGEST_PATH) {
        wss.handleUpgrade(req, socket, head, (ws) => {
            state.addApp(ws);
            const appIdHint = url.searchParams.get('app_id');
            if (appIdHint) state.promotePending(ws, appIdHint);
            attachAppHandlers(ws);
        });
    } else if (url.pathname === VIEWER_PATH) {
        wss.handleUpgrade(req, socket, head, (ws) => {
            state.addViewer(ws);
            try {
                ws.send(JSON.stringify({ type: 'snapshot', payload: state.snapshot() }));
            } catch (_) {}
            attachViewerHandlers(ws);
        });
    } else {
        socket.destroy();
    }
});

function attachAppHandlers(ws) {
    ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
        if (!msg || typeof msg !== 'object') return;
        for (const k of ['schema_version', 'type', 'app_id', 'ts', 'payload']) {
            if (!(k in msg)) return;
        }
        const session = ws._session;
        if (session.app_id.startsWith('pending:')) {
            state.promotePending(ws, msg.app_id);
        } else if (msg.app_id !== session.app_id) {
            return;
        }
        session.ingest(msg);
        state.broadcast(msg);
    });
    ws.on('close', () => state.removeApp(ws));
    ws.on('error', () => {});
}

function attachViewerHandlers(ws) {
    ws.on('close', () => state.removeViewer(ws));
    ws.on('error', () => {});
}

http.listen(PORT, HOST, () => {
    console.info(
        `[server] protocol-mode server listening on http://${HOST}:${PORT}\n` +
        `  ingest: ws://${HOST}:${PORT}${INGEST_PATH}?app_id=<id>\n` +
        `  viewer: ws://${HOST}:${PORT}${VIEWER_PATH}`
    );
});
