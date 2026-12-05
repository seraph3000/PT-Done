'use strict';

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function installSecurity(app, { port, allowedHosts = process.env.ALLOWED_HOSTS } = {}) {
    const defaults = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
    if (port === 80) defaults.push('127.0.0.1', 'localhost', '[::1]');
    const hosts = new Set([...defaults, ...(allowedHosts || '').split(',')]
        .map(value => value.trim().toLowerCase()).filter(Boolean));
    app.disable('x-powered-by');
    app.use((req, res, next) => {
        res.set({
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': CSP
        });
        // Raw Host only. Do not trust X-Forwarded-Host or arbitrary proxy headers.
        if (!hosts.has(String(req.headers.host || '').toLowerCase())) {
            return res.status(421).json({ error: 'Misdirected request', error_code: 'forbidden' });
        }
        next();
    });
    app.use('/api', (req, res, next) => {
        if (SAFE_METHODS.has(req.method)) return next();
        const site = req.get('Sec-Fetch-Site');
        // No CORS middleware: cross-origin browsers cannot send this custom header.
        // Non-browser clients may omit Fetch Metadata, but must send the header.
        if ((site !== undefined && site !== 'same-origin') || req.get('X-PT-Done') !== '1') {
            return res.status(403).json({ error: 'Forbidden', error_code: 'forbidden' });
        }
        next();
    });
}
module.exports = { installSecurity };
