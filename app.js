require('dotenv').config();
const express = require('express');
const path = require('path');
const { listLocales } = require('./core/i18n');
const app = express();
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 14780);

app.use(express.json());
app.use('/api/settings', require('./routes/settings'));
app.use('/api/upload', require('./routes/upload'));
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
app.listen(PORT, HOST, () => {
    console.log(`PT-Done is running at http://${HOST}:${PORT}`);
});
