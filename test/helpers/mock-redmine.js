'use strict';

const http = require('node:http');
const assert = require('node:assert/strict');

const API_KEY = 'pt-done-test-key';
const PROJECTS = [
    { id: 19, name: 'Fixture project', identifier: 'fixture' },
    { id: 20, name: 'No categories', identifier: 'empty', parent: { id: 19 } }
];
const TRACKERS = [{ id: 4, name: 'TODO' }];
const CATEGORIES = [{ id: 8, name: 'Travel' }];

async function listen(server) {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.removeListener('error', reject);
            resolve();
        });
    });
    return `http://127.0.0.1:${server.address().port}`;
}

async function close(server) {
    if (!server.listening) return;
    await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
    });
}

function mockRedmine() {
    const state = { mode: 'ok', uploads: [], issues: [], requests: [], errors: [] };
    const server = http.createServer(async (req, res) => {
        const send = (status, payload) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(payload));
        };
        try {
            const url = new URL(req.url, 'http://127.0.0.1');
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const body = Buffer.concat(chunks);
            state.requests.push({ method: req.method, path: url.pathname });
            if (req.headers['x-redmine-api-key'] !== API_KEY) return send(401, {});
            if (req.method === 'GET' && url.pathname === '/redmine7/users/current.json') {
                return send(200, { user: { id: 1, login: 'fixture' } });
            }
            if (req.method === 'GET' && url.pathname === '/redmine7/projects.json') {
                const offset = Number(url.searchParams.get('offset') || 0);
                const limit = Number(url.searchParams.get('limit') || 100);
                return send(200, { projects: PROJECTS.slice(offset, offset + limit), total_count: PROJECTS.length, offset, limit });
            }
            const match = url.pathname.match(/^\/redmine7\/projects\/(\d+)\.json$/);
            if (req.method === 'GET' && match) {
                const project = PROJECTS.find(p => p.id === Number(match[1]));
                if (!project) return send(404, {});
                assert.equal(url.searchParams.get('include'), 'trackers,issue_categories');
                return send(200, { project: { ...project, trackers: TRACKERS, issue_categories: project.id === 19 ? CATEGORIES : [] } });
            }
            if (req.method === 'POST' && url.pathname === '/redmine7/uploads.json') {
                assert.equal(req.headers['content-type'], 'application/octet-stream');
                assert.equal(Number(req.headers['content-length']), body.length);
                const token = `fixture-token-${state.uploads.length + 1}`;
                state.uploads.push({ token, filename: url.searchParams.get('filename'), body });
                if (state.mode === 'disconnect') { req.socket.destroy(); return; }
                if ([401, 403, 503].includes(state.mode)) return send(state.mode, {});
                return send(201, { upload: { token } });
            }
            if (req.method === 'POST' && url.pathname === '/redmine7/issues.json') {
                const { issue } = JSON.parse(body.toString('utf8'));
                state.issues.push(issue);
                if (state.mode === 422) return send(422, { errors: ['Fixture failure'] });
                for (const upload of issue.uploads) assert.ok(state.uploads.some(file => file.token === upload.token));
                return send(201, { issue: { id: 100 + state.issues.length, subject: issue.subject } });
            }
            send(404, {});
        } catch (error) {
            state.errors.push(error);
            if (!res.headersSent && !res.destroyed) send(500, {});
            else res.destroy();
        }
    });
    return { server, state };
}

module.exports = { mockRedmine, listen, close, API_KEY, PROJECTS, TRACKERS, CATEGORIES };
