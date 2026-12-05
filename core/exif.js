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

// locale未指定の既存テスト・API呼び出しは従来の日本語を維持。
async function createMetadata(filePath, prefix = '', { locale = 'ja', received = false } = {}) {
    const { t } = getTranslator(locale);
    const exif = await extractExif(filePath);
    const stat = fs.statSync(filePath);
    const originalDate = exif.DateTimeOriginal;
    const hasOriginalDate = originalDate instanceof Date && !Number.isNaN(originalDate.getTime());
    const date = hasOriginalDate ? originalDate : stat.mtime;
    const subject = [prefix, formatDate(date, true)].filter(Boolean).join('_');
    const lines = [];
    const line = (key, value) => lines.push(`${t(key)}: ${value}`);
    line(hasOriginalDate ? 'capture_date' : received ? 'received_date' : 'file_modified', formatDate(date));
    const camera = [exif.Make, exif.Model].filter(Boolean).join(' ');
    if (camera) line('camera_label', camera);
    const cameraSettings = [];
    if (exif.FNumber) cameraSettings.push(`f/${exif.FNumber}`);
    if (exif.ExposureTime > 0) {
        const exposure = exif.ExposureTime;
        const value = exposure < 1 ? `1/${Math.round(1 / exposure)}` : String(exposure);
        // 日本語の説明欄は既存フォーマット（1/50秒）を維持。
        cameraSettings.push(t('exposure_seconds', { value }));
    }
    if (exif.FocalLength) cameraSettings.push(`${exif.FocalLength}mm`);
    if (exif.ISO) cameraSettings.push(`ISO${exif.ISO}`);
    if (cameraSettings.length) line('camera_settings', cameraSettings.join(' '));
    const width = exif.ExifImageWidth || exif.ImageWidth;
    const height = exif.ExifImageHeight || exif.ImageHeight;
    if (width && height) line('resolution', `${width}x${height}`);
    line('file_size', `${(stat.size / 1024 / 1024).toFixed(2)} MB`);
    if (Number.isFinite(exif.latitude) && Number.isFinite(exif.longitude)) {
        lines.push('', t('gps_info'));
        line('latitude', exif.latitude.toFixed(6));
        line('longitude', exif.longitude.toFixed(6));
        if (Number.isFinite(exif.GPSAltitude)) line('altitude', `${exif.GPSAltitude} m`);
    }
    return { subject, description: lines.join('\n'), exif };
}
module.exports = { extractExif, createMetadata };
