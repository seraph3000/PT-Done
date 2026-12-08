'use strict';
const $ = id => document.getElementById(id);
const ui = {
    clock: $('clock'), destination: $('destination'), prefix: $('prefix'), category: $('category'),
    cameraButton: $('camera-button'), selectButton: $('select-button'), cameraInput: $('camera-input'), fileInput: $('file-input'),
    placeholder: $('placeholder'), previewArea: $('preview-area'), previewImage: $('preview-image'), previewUnavailable: $('preview-unavailable'),
    filename: $('filename'), resolution: $('resolution'), fileSize: $('file-size'), removeButton: $('remove-button'),
    exifDetails: $('exif-details'), exifContent: $('exif-content'), fileCount: $('file-count'), maxSize: $('max-size'),
    submitButton: $('submit-button'), message: $('message')
};
let settings = null;
let selectedFile = null;
let previewUrl = null;
let ready = false;
let submitting = false;
let maxFiles = 1;
let maxBytes = 0;
let selectionId = 0;
let locale = 'en';
let t = key => key;
let translate = key => key;
const label = (item, fallback) => { const v = item?.labelKey ? t(item.labelKey) : ''; return v && v !== item.labelKey ? v : item?.label || fallback; };
const allowedExtensions = ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'avif'];

function updateClock() {
    ui.clock.textContent = new Date().toLocaleTimeString(locale, {
        hour: '2-digit', minute: '2-digit', hour12: false
    });
}
function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
function formatDate(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
function showMessage(text, type, url = null) {
    ui.message.replaceChildren();
    ui.message.className = type;
    ui.message.textContent = text;
    ui.message.hidden = false;
    if (url) {
        try {
            const target = new URL(url);
            if (['http:', 'https:'].includes(target.protocol)) {
                const link = document.createElement('a');
                link.href = target.href;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = t('open_issue');
                ui.message.appendChild(link);
            }
        } catch { /* 不正なURLのリンクは表示しない */ }
    }
}
function clearMessage() {
    ui.message.hidden = true;
    ui.message.replaceChildren();
}
function updateButtons() {
    const disabled = !ready || submitting;
    ui.cameraButton.disabled = disabled;
    ui.selectButton.disabled = disabled;
    ui.removeButton.disabled = submitting;
    ui.category.disabled = disabled || ui.category.options.length <= 1;
    ui.submitButton.disabled = disabled || !selectedFile;
    ui.submitButton.textContent = t(submitting ? 'submitting' : 'submit');
}
function updateFileCount() {
    ui.fileCount.textContent = t('file_count', { count: selectedFile ? 1 : 0, max: maxFiles });
}
async function loadSettings() {
    try {
        const response = await fetch('./api/submission-context', { cache: 'no-store' });
        if (!response.ok) throw new Error(t('settings_load_failed'));
        settings = await response.json();
        const catalogResponse = await fetch('./api/adapters', { cache: 'no-store' });
        if (!catalogResponse.ok) throw new Error(t('settings_load_failed'));
        const catalog = await catalogResponse.json();
        const definition = catalog.adapters.find(a => a.id === settings.adapter.id);
        if (!definition) throw new Error(t('unsupported_destination'));
        t = (key, params) => translate(key, params, definition.translations);
        $('adapter-name').textContent = settings.adapter.name;
        $('destination-label').textContent = label(settings.destination, t('destination'));
        ui.destination.textContent = settings.destination?.name || (settings.configured ? t('none') : t('not_configured'));
        ui.prefix.textContent = settings.common.prefix || t('none');
        maxFiles = settings.upload.max_files;
        maxBytes = Math.floor(Number(settings.upload.max_file_size_mb) * 1024 * 1024);
        if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 1024 * 1024 * 1024) throw new Error(t('invalid_size_config'));
        ui.maxSize.textContent = t('max_size', { size: settings.upload.max_file_size_mb });
        updateFileCount();
        ui.category.replaceChildren();
        const categories = settings.category?.options || [];
        $('category-panel').hidden = !settings.category;
        $('category-label').textContent = label(settings.category, t('category'));
        if (!categories.length) {
            ui.category.add(new Option(t('no_category'), ''));
        } else {
            ui.category.add(new Option(t('select_option'), ''));
            for (const category of categories) ui.category.add(new Option(category.name, category.id));
        }
        ready = settings.configured === true;
        if (!ready) showMessage(t('settings_incomplete'), 'error');
    } catch (error) {
        ready = false;
        ui.destination.textContent = t('load_failed');
        const known = ['settings_load_failed', 'unsupported_destination', 'invalid_size_config'].map(key => t(key));
        showMessage(known.includes(error.message) ? error.message : t('settings_load_failed'), 'error');
    } finally { updateButtons(); }
}
function addExifRow(key, value) {
    if (value === undefined || value === null || value === '') return;
    const row = document.createElement('div');
    row.className = 'exif-row';
    const name = document.createElement('span');
    const content = document.createElement('span');
    name.textContent = t(key);
    content.textContent = String(value);
    row.append(name, content);
    ui.exifContent.appendChild(row);
}
async function showExif(file, currentId) {
    ui.exifContent.textContent = t('analyzing');
    try {
        const exif = await window.exifr.parse(file, { tiff: true, exif: true, gps: true }) || {};
        if (currentId !== selectionId) return;
        ui.exifContent.replaceChildren();
        addExifRow('capture_date', formatDate(exif.DateTimeOriginal));
        addExifRow('manufacturer', exif.Make);
        addExifRow('model', exif.Model);
        if (exif.FNumber) addExifRow('aperture', `f/${exif.FNumber}`);
        if (exif.ExposureTime > 0) {
            const exposure = exif.ExposureTime;
            const value = exposure < 1 ? `1/${Math.round(1 / exposure)}` : exposure;
            addExifRow('shutter_speed', t('seconds', { value }));
        }
        if (exif.FocalLength) addExifRow('focal_length', `${exif.FocalLength} mm`);
        addExifRow('iso', exif.ISO);
        const width = exif.ExifImageWidth || exif.ImageWidth;
        const height = exif.ExifImageHeight || exif.ImageHeight;
        if (width && height) {
            const resolution = `${width} × ${height}`;
            ui.resolution.textContent = resolution;
            addExifRow('resolution', resolution);
        }
        if (Number.isFinite(exif.latitude) && Number.isFinite(exif.longitude)) {
            addExifRow('latitude', exif.latitude.toFixed(6));
            addExifRow('longitude', exif.longitude.toFixed(6));
            if (Number.isFinite(exif.GPSAltitude)) addExifRow('altitude', `${exif.GPSAltitude} m`);
        }
        if (!ui.exifContent.children.length) ui.exifContent.textContent = t('no_exif');
    } catch {
        if (currentId === selectionId) ui.exifContent.textContent = t('exif_failed');
    }
}
function selectPhoto(file) {
    if (!file || submitting || !ready) return;
    clearMessage();
    const ext = file.name.split('.').pop().toLowerCase();
    if (!allowedExtensions.includes(ext)) return showMessage(t('unsupported_format'), 'error');
    if (file.size === 0) return showMessage(t('empty_file'), 'error');
    if (file.size > maxBytes) return showMessage(t('size_exceeded', { size: formatSize(file.size) }), 'error');
    clearPhoto();
    selectedFile = file;
    const currentId = ++selectionId;
    ui.placeholder.hidden = true;
    ui.previewArea.hidden = false;
    ui.previewImage.hidden = false;
    ui.previewUnavailable.hidden = true;
    ui.filename.textContent = file.name;
    ui.fileSize.textContent = formatSize(file.size);
    ui.resolution.textContent = '－';
    updateFileCount();
    ui.exifDetails.open = false;
    previewUrl = URL.createObjectURL(file);
    ui.previewImage.onload = () => {
        if (currentId !== selectionId) return;
        if (ui.resolution.textContent === '－') {
            ui.resolution.textContent = `${ui.previewImage.naturalWidth} × ${ui.previewImage.naturalHeight}`;
        }
    };
    ui.previewImage.onerror = () => {
        if (currentId !== selectionId) return;
        ui.previewImage.hidden = true;
        ui.previewUnavailable.hidden = false;
    };
    ui.previewImage.src = previewUrl;
    showExif(file, currentId);
    updateButtons();
}
function clearPhoto() {
    selectionId++;
    selectedFile = null;
    ui.previewImage.onload = null;
    ui.previewImage.onerror = null;
    ui.previewImage.removeAttribute('src');
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    ui.cameraInput.value = '';
    ui.fileInput.value = '';
    ui.placeholder.hidden = false;
    ui.previewArea.hidden = true;
    ui.exifDetails.open = false;
    ui.filename.textContent = '';
    ui.resolution.textContent = '－';
    ui.fileSize.textContent = '－';
    updateFileCount();
    ui.exifContent.replaceChildren();
    updateButtons();
}
async function submitPhoto() {
    if (!selectedFile || submitting || !ready) return;
    if (settings.category?.required && !ui.category.value) return showMessage(t('category_required'), 'error');
    submitting = true;
    clearMessage();
    updateButtons();
    try {
        const formData = new FormData();
        formData.append('photos', selectedFile, selectedFile.name);
        if (ui.category.value) formData.append('category_id', ui.category.value);
        formData.append('locale', locale);
        formData.append('adapter', settings.adapter.id);
        let response;
        try { response = await fetch('./api/upload', { method: 'POST', headers: { 'X-PT-Done': '1' }, body: formData }); }
        catch { return showMessage(t('network_error'), 'error'); }
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
            return showMessage(result?.error_code ? (t(result.error_code) === result.error_code ? t('upload_failed') : t(result.error_code)) : t('upload_failed'), 'error');
        }
        clearPhoto();
        showMessage(t('upload_complete', { id: result.id }), 'success', result.url);
    } catch { showMessage(t('upload_failed'), 'error'); }
    finally { submitting = false; updateButtons(); }
}
ui.cameraButton.addEventListener('click', () => ui.cameraInput.click());
ui.selectButton.addEventListener('click', () => ui.fileInput.click());
ui.cameraInput.addEventListener('change', event => { selectPhoto(event.target.files[0]); event.target.value = ''; });
ui.fileInput.addEventListener('change', event => { selectPhoto(event.target.files[0]); event.target.value = ''; });
ui.removeButton.addEventListener('click', () => { clearPhoto(); clearMessage(); });
ui.submitButton.addEventListener('click', submitPhoto);
PTDLanguage.initialize().then(language => {
    locale = language.locale;
    translate = language.t;
    t = translate;
    updateClock();
    setInterval(updateClock, 1000);
    updateFileCount();
    ui.maxSize.textContent = t('max_size', { size: '－' });
    return loadSettings();
}).catch(() => {
    showMessage('Could not load language resources.', 'error');
});
