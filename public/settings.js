'use strict';

const $ = id => document.getElementById(id);
const ui = {
    form: $('settings-form'),
    project: $('project'),
    tracker: $('tracker'),
    prefix: $('prefix'),
    example: $('title-example'),
    connection: $('connection-settings'),
    url: $('url'),
    key: $('api-key'),
    keyHint: $('key-hint'),
    maxSize: $('max-size'),
    refresh: $('refresh-button'),
    save: $('save-button'),
    message: $('message')
};

let t = key => key;
let initialized = false;
let busy = false;
let listReady = false;
let projectReady = false;

function message(text, type = 'error') {
    ui.message.textContent = text;
    ui.message.className = type;
    ui.message.hidden = false;
}

function clearMessage() {
    ui.message.hidden = true;
    ui.message.textContent = '';
}

function updateButtons() {
    const locked = !initialized || busy;
    ui.url.disabled = locked;
    ui.key.disabled = locked;
    ui.prefix.disabled = locked;
    ui.maxSize.disabled = locked;
    ui.refresh.disabled = locked;
    ui.project.disabled = locked || !listReady;
    ui.tracker.disabled = locked || !projectReady;
    ui.save.disabled = locked || !projectReady || !ui.tracker.value;
}

function setBusy(value) {
    busy = value;
    updateButtons();
}

function titleExample() {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    ui.example.textContent = t('title_example', { title: [ui.prefix.value, `${date}_${time}`].filter(Boolean).join('_') });
}

function resetSelect(select, label) {
    select.replaceChildren(new Option(label, ''));
}

function resetProjects() {
    listReady = false;
    projectReady = false;
    resetSelect(ui.project, t('refresh_required'));
    resetSelect(ui.tracker, t('select_project'));
    updateButtons();
}

function connectionInput() {
    return { url: ui.url.value.trim(), api_key: ui.key.value.trim() };
}

async function api(endpoint = '', method = 'GET', body) {
    let response;
    try {
        response = await fetch(`./api/settings${endpoint}`, {
            method,
            cache: 'no-store',
            headers: { 'X-PT-Done': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
            ...(body === undefined ? {} : {
                body: JSON.stringify(body)
            })
        });
    } catch {
        throw new Error(t('network_error'));
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        throw new Error(data?.error_code ? t(data.error_code) : t('settings_api_error', { status: response.status }));
    }
    return data;
}

// Redmineのparent.idから階層を構成。親が見えない場合はルート扱い。
function hierarchicalProjects(projects) {
    const ids = new Set(projects.map(p => String(p.id)));
    const children = new Map();
    for (const project of projects) {
        const parent = String(project.parent?.id ?? '');
        const key = ids.has(parent) && parent !== String(project.id) ? parent : '';
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(project);
    }
    const seen = new Set();
    const output = [];
    function visit(project, depth) {
        const id = String(project.id);
        if (seen.has(id)) return;
        seen.add(id);
        output.push({ project, depth });
        for (const child of children.get(id) || []) visit(child, depth + 1);
    }
    for (const project of children.get('') || []) visit(project, 0);
    for (const project of projects) visit(project, 0);
    return output;
}

async function loadProjectOptions(projectId, preferredTracker = '') {
    projectReady = false;
    resetSelect(ui.tracker, t('select_tracker'));
    if (!projectId) return;

    const result = await api('/project-options', 'POST', {
        ...connectionInput(),
        project_id: Number(projectId)
    });
    const trackers = result.trackers || [];
    for (const tracker of trackers) {
        ui.tracker.add(new Option(tracker.name, String(tracker.id)));
    }
    if (trackers.some(t => String(t.id) === String(preferredTracker))) {
        ui.tracker.value = String(preferredTracker);
    } else if (trackers.length === 1) {
        ui.tracker.value = String(trackers[0].id);
    }
    projectReady = trackers.length > 0;
    if (!projectReady) {
        message(t('no_trackers'));
    }
}

async function loadProjects(preferredProject = '', preferredTracker = '') {
    resetProjects();
    const result = await api('/projects', 'POST', connectionInput());
    const projects = result.projects || [];
    resetSelect(ui.project, t('select_project'));
    for (const { project, depth } of hierarchicalProjects(projects)) {
        ui.project.add(new Option(`${'　'.repeat(depth)}${project.name}`, String(project.id)));
    }
    listReady = projects.length > 0;
    if (!listReady) {
        message(t('no_projects'));
        return;
    }
    if (projects.some(p => String(p.id) === String(preferredProject))) {
        ui.project.value = String(preferredProject);
        await loadProjectOptions(ui.project.value, preferredTracker);
    } else if (projects.length === 1) {
        ui.project.value = String(projects[0].id);
        await loadProjectOptions(ui.project.value);
    }
}

async function initialize() {
    setBusy(true);
    try {
        const settings = await api();
        const config = settings.adapters.redmine;
        ui.url.value = config.url || '';
        ui.prefix.value = settings.common.prefix || '';
        ui.maxSize.value = settings.upload.max_file_size_mb;
        ui.keyHint.textContent = config.api_key_set
            ? t('key_saved')
            : t('key_required');
        titleExample();
        initialized = true;
        if (config.url && config.api_key_set) {
            await loadProjects(config.project_id, config.tracker_id);
        } else {
            resetProjects();
            ui.connection.open = true;
        }
    } catch (error) {
        message(error.message);
        ui.connection.open = true;
    } finally {
        setBusy(false);
    }
}

ui.refresh.addEventListener('click', async () => {
    const preferredProject = ui.project.value;
    const preferredTracker = ui.tracker.value;
    clearMessage();
    setBusy(true);
    try {
        await loadProjects(preferredProject, preferredTracker);
    } catch (error) {
        message(error.message);
    } finally {
        setBusy(false);
    }
});

ui.project.addEventListener('change', async () => {
    clearMessage();
    setBusy(true);
    try {
        await loadProjectOptions(ui.project.value);
    } catch (error) {
        message(error.message);
    } finally {
        setBusy(false);
    }
});

ui.tracker.addEventListener('change', updateButtons);
ui.prefix.addEventListener('input', titleExample);

// 接続先・キーが変更された場合、旧接続先の一覧を使わせない。
for (const input of [ui.url, ui.key]) {
    input.addEventListener('input', () => {
        resetProjects();
        clearMessage();
    });
}

ui.form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !projectReady || !ui.tracker.value) return;
    clearMessage();
    const maxSize = Number(ui.maxSize.value);
    if (!Number.isFinite(maxSize) || maxSize <= 0 || maxSize > 1024) {
        ui.connection.open = true;
        message(t('invalid_max_size'));
        ui.maxSize.focus();
        return;
    }
    if (ui.prefix.value.length > 239 || /[\p{Cc}\p{Cf}]/u.test(ui.prefix.value)) {
        message(t('invalid_prefix'));
        ui.prefix.focus();
        return;
    }
    const body = {
        adapter: 'redmine',
        common: { prefix: ui.prefix.value },
        upload: { max_file_size_mb: maxSize },
        adapters: { redmine: {
            ...connectionInput(),
            project_id: Number(ui.project.value),
            tracker_id: Number(ui.tracker.value)
        } }
    };
    setBusy(true);
    ui.save.textContent = t('saving');
    let saved = false;
    try {
        await api('', 'PUT', body);
        saved = true;
        ui.key.value = '';
        message(t('saved'), 'success');
        window.location.assign('./');
    } catch (error) {
        message(error.message);
    } finally {
        if (!saved) {
            ui.save.textContent = t('save');
            setBusy(false);
        }
    }
});

PTDLanguage.initialize().then(language => {
    t = language.t;
    return initialize();
}).catch(() => {
    message('Could not load language resources.');
});
