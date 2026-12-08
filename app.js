const express = require('express');
const path = require('path');
const { listAdapters, submissionContext } = require('./adapters');
const { loadSettings } = require('./core/settings');
const { listLocales } = require('./core/i18n');
const { installSecurity } = require('./core/security');
const { cleanStaleUploads } = require('./core/temp');

function createApp({ port = 14780, allowedHosts } = {}) {
    const app = express();
    installSecurity(app, { port, allowedHosts });
    app.use(express.json());
    app.use('/api/settings', require('./routes/settings'));
    app.use('/api/upload', require('./routes/upload'));
    app.get('/api/adapters', (req,res) => {
        res.set('Cache-Control','no-store').json({adapters:listAdapters()});
    });
    app.get('/api/submission-context', (req,res) => {
        res.set('Cache-Control','no-store');
        try { res.json(submissionContext(loadSettings())); }
        catch { res.status(400).json({error:'Destination setup is incomplete',error_code:'settings_incomplete'}); }
    });
    app.get('/api/health', (req, res) => {
        res.json({ application: 'PT-Done', status: 'ok' });
    });
    app.get('/api/locales', (req, res) => {
        res.set('Cache-Control', 'no-store');
        res.json({ locales: listLocales() });
    });
    app.get('/vendor/exifr.js', (req, res) => {
        res.sendFile(require.resolve('exifr'));
    });
    app.use(express.static(path.join(__dirname, 'public')));
    return app;
}

if (require.main === module) {
    require('dotenv').config();
    const HOST = process.env.HOST || '127.0.0.1';
    const PORT = Number(process.env.PORT || 14780);
    const server = createApp({ port: PORT }).listen(PORT, HOST, () => {
        try {
            cleanStaleUploads();
        } catch (error) {
            console.error('Startup upload cleanup failed:', error.message);
            process.exitCode = 1;
            server.close();
            return;
        }
        console.log(`PT-Done is running at http://${HOST}:${PORT}`);
    });
}
module.exports = { createApp };
