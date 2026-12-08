const fs = require('node:fs');
const exifr = require('exifr');
const { getTranslator } = require('./i18n');

function formatDate(date, compact = false) {
    const pad = n => String(n).padStart(2, '0');
    const y = date.getFullYear();
    const m = pad(date.getMonth() + 1);
    const d = pad(date.getDate());
    const h = pad(date.getHours());
    const i = pad(date.getMinutes());
    const s = pad(date.getSeconds());
    return compact ? `${y}${m}${d}_${h}${i}${s}` : `${y}-${m}-${d} ${h}:${i}:${s}`;
}

async function extractExif(filePath) {
    try {
        return await exifr.parse(filePath, { tiff: true, exif: true, gps: true }) || {};
    } catch { return {}; }
}

// Keep metadata as plain text, independent of the destination markup dialect.
// Exclude syntax characters, URL punctuation, controls and line breaks from camera tags.
function plainCamera(value) {
    if (typeof value !== 'string') return '';
    return value.slice(0, 256).replace(/[^\p{L}\p{M}\p{N} -]/gu, ' ').replace(/ +/g, ' ').trim();
}
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

// locale未指定の既存テスト・API呼び出しは従来の日本語を維持。
async function createMetadata(filePath, prefix = '', { locale = 'ja', received = false, includeGps = false } = {}) {
    const { t } = getTranslator(locale);
    const exif = await extractExif(filePath);
    const stat = fs.statSync(filePath);
    const originalDate = exif.DateTimeOriginal;
    const hasOriginalDate = originalDate instanceof Date && !Number.isNaN(originalDate.getTime()) && originalDate.getFullYear() >= 1000 && originalDate.getFullYear() <= 9999;
    const date = hasOriginalDate ? originalDate : stat.mtime;
    const subject = [prefix, formatDate(date, true)].filter(Boolean).join('_');
    const lines = [];
    const line = (key, value) => lines.push(`${t(key)}: ${value}`);
    line(hasOriginalDate ? 'capture_date' : received ? 'received_date' : 'file_modified', formatDate(date));
    const camera = [exif.Make, exif.Model].map(plainCamera).filter(Boolean).join(' ');
    if (camera) line('camera_label', camera);
    const cameraSettings = [];
    if (positive(exif.FNumber)) cameraSettings.push(`f/${exif.FNumber}`);
    if (positive(exif.ExposureTime) && Number.isFinite(1 / exif.ExposureTime)) {
        const exposure = exif.ExposureTime;
        const value = exposure < 1 ? `1/${Math.round(1 / exposure)}` : String(exposure);
        // 日本語の説明欄は既存フォーマット（1/50秒）を維持。
        cameraSettings.push(t('exposure_seconds', { value }));
    }
    if (positive(exif.FocalLength)) cameraSettings.push(`${exif.FocalLength}mm`);
    if (positive(exif.ISO)) cameraSettings.push(`ISO${exif.ISO}`);
    if (cameraSettings.length) line('camera_settings', cameraSettings.join(' '));
    const width = exif.ExifImageWidth || exif.ImageWidth;
    const height = exif.ExifImageHeight || exif.ImageHeight;
    if (positive(width) && positive(height)) line('resolution', `${width}x${height}`);
    line('file_size', `${(stat.size / 1024 / 1024).toFixed(2)} MB`);
    if (includeGps === true && Number.isFinite(exif.latitude) && Math.abs(exif.latitude) <= 90 && Number.isFinite(exif.longitude) && Math.abs(exif.longitude) <= 180) {
        lines.push('', t('gps_info'));
        line('latitude', exif.latitude.toFixed(6));
        line('longitude', exif.longitude.toFixed(6));
        if (Number.isFinite(exif.GPSAltitude)) line('altitude', `${exif.GPSAltitude} m`);
    }
    else if (includeGps === true) lines.push('', t('gps_no_info'));
    return { subject, description: lines.join('\n'), exif };
}
module.exports = { extractExif, createMetadata, plainCamera };
