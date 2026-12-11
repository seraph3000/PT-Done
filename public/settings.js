'use strict';
const $ = id => document.getElementById(id);
const ui = { form:$('settings-form'), adapter:$('adapter'), prefix:$('prefix'), maxSize:$('max-size'), example:$('title-example'), connection:$('connection-settings'), refresh:$('refresh-button'), save:$('save-button'), message:$('message') };
let translate = k => k, definition, settings, catalog, controls = new Map(), busy = false, initialized = false, generation = 0;
const t = (key, params) => translate(key,params,definition?.translations);
function label(o, fallback = '') { const v = o.labelKey ? t(o.labelKey) : ''; return v && v !== o.labelKey ? v : o.label || fallback; }
function message(value, type = 'error') { ui.message.textContent = value; ui.message.className = type; ui.message.hidden = false; }
function clearMessage() { ui.message.hidden = true; ui.message.textContent = ''; }
function node(tag, cls, value) { const n = document.createElement(tag); if (cls) n.className = cls; if (value !== undefined) n.textContent = value; return n; }
function savedConfig() { return settings.adapters[definition.id] || {}; }
function value(c) { return c.f.type === 'boolean' ? c.el.checked : c.f.type === 'multiselect' ? [...c.el.selectedOptions].map(o => o.value) : c.el.value; }
function setValue(c,v) { if (c.f.type === 'boolean') c.el.checked = v === true; else if (c.f.type === 'multiselect') { const wanted = new Set(Array.isArray(v) ? v.map(String) : []); for (const o of c.el.options) o.selected = wanted.has(o.value); } else c.el.value = v == null ? '' : String(v); }
function hasValue(c) { const v = value(c); return c.f.type === 'password' ? !!v || c.saved : c.f.type === 'boolean' ? true : Array.isArray(v) ? v.length > 0 : !!v; }
function ready(c) { return c.f.dependsOn.every(k => { const p = controls.get(k); return p && hasValue(p) && (p.f.optionsSource !== 'remote' || p.loaded) && ready(p); }); }
function input() { const result = {}; for (const [key,c] of controls) { const v = value(c); if (ready(c) && (c.f.optionsSource !== 'remote' || c.loaded) && (c.f.type !== 'select' || v !== '' || !c.f.required)) result[key] = v; } return result; }
function update() {
    const locked = busy || !initialized;
    for (const c of controls.values()) c.el.disabled = locked || !ready(c) || (c.f.optionsSource === 'remote' && !c.loaded);
    for (const el of [ui.adapter,ui.prefix,ui.maxSize]) el.disabled = locked;
    ui.refresh.hidden = !definition?.checkConnection && !definition?.fields.some(f => f.optionsSource === 'remote');
    ui.refresh.disabled = locked || [...controls.values()].some(c => c.f.group === 'connection' && c.f.required && !hasValue(c) && c.f.optionsSource !== 'remote');
    ui.save.disabled = locked || [...controls.values()].some(c => (c.f.required && (!hasValue(c) || !ready(c))) || (c.f.optionsSource === 'remote' && ready(c) && !c.loaded));
}
function titleExample() { const d = new Date(), pad = n => String(n).padStart(2,'0'); const date = `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; ui.example.textContent = t('title_example',{title:[ui.prefix.value,date].filter(Boolean).join('_')}); }
async function api(path, method='GET', body) {
    let r; try { r = await fetch(`./api/${path}`,{method,cache:'no-store',headers:{'X-PT-Done':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}); } catch { throw new Error(t('network_error')); }
    const data = await r.json().catch(()=>null);
    if (!r.ok || !data) { const k = data?.error_code, v = k ? t(k) : ''; throw new Error(v && v !== k ? v : t('settings_api_error',{status:r.status})); }
    return data;
}
function orderedOptions(items) {
    const ids = new Set(items.map(o=>o.value)), children = new Map(), seen = new Set(), out=[];
    for (const o of items) { const parent = ids.has(o.parentValue) && o.parentValue!==o.value ? o.parentValue : ''; if (!children.has(parent)) children.set(parent,[]); children.get(parent).push(o); }
    function visit(root) { const stack=[[root,0]]; while(stack.length) { const [o,depth]=stack.pop(); if(seen.has(o.value)) continue; seen.add(o.value); out.push([o,depth]); for(const x of [...(children.get(o.value)||[])].reverse()) stack.push([x,depth+1]); } }
    for(const o of children.get('')||[]) visit(o); for(const o of items) visit(o); return out;
}
function fill(c,items,preferred) {
    c.el.replaceChildren();
    if(c.f.type==='select') c.el.add(new Option(t('select_option'),''));
    for(const [o,depth] of orderedOptions(items)) c.el.add(new Option(`${'　'.repeat(Math.min(depth,30))}${label(o,o.label)}`,o.value));
    c.loaded = true; setValue(c,preferred);
    if(c.f.type==='select' && !c.el.value && items.length===1 && c.f.required) c.el.value=items[0].value;
}
function invalidate(key) {
    const affected = new Set([key]);
    for(const [k,c] of controls) if(c.f.dependsOn.some(dep=>affected.has(dep))) {
        affected.add(k);
        if(c.f.type==='password') { c.saved=false; setValue(c,''); c.hint.textContent=t('credential_required'); }
        else if(c.f.optionsSource==='remote') { c.el.replaceChildren(); c.loaded=false; c.preferred=undefined; }
        else setValue(c,c.f.type==='multiselect'?[]:c.f.type==='boolean'?false:'');
    }
    affected.delete(key);
    return affected;
}
function render(id) {
    generation++; definition=catalog.find(a=>a.id===id); controls=new Map();
    $('connection-fields').replaceChildren(); $('destination-fields').replaceChildren();
    const cfg=savedConfig();
    for(const f of definition.fields) {
        const group=node('div','field'), fieldId=`field-${f.key}`, lab=node('label','',label(f,f.key)); lab.htmlFor=fieldId;
        const select=['select','multiselect'].includes(f.type), el=node(select?'select':'input'); el.id=fieldId;
        if(select) el.multiple=f.type==='multiselect'; else { el.type=f.type==='boolean'?'checkbox':f.type; el.autocomplete=f.type==='password'?'new-password':'off'; if(f.maxLength) el.maxLength=f.maxLength; }
        group.append(lab,el);
        const c={f,el,loaded:f.optionsSource!=='remote',saved:f.type==='password'&&cfg[f.presenceKey]===true,preferred:f.optionsSource==='remote'?cfg[f.key]:undefined}; controls.set(f.key,c);
        if(f.type==='password') { c.hint=node('div','help',t(c.saved?'credential_saved':'credential_required')); group.append(c.hint); }
        if(f.helpKey||f.help) { const translated=f.helpKey?t(f.helpKey):''; group.append(node('div','help',translated&&translated!==f.helpKey?translated:f.help||'')); }
        if(f.optionsSource==='static') fill(c,f.options,cfg[f.key]); else if(f.optionsSource!=='remote' && f.type!=='password') setValue(c,cfg[f.key]);
        const event=select||f.type==='boolean'?'change':'input';
        el.addEventListener(event,()=>{ if(busy)return; clearMessage(); const affected=invalidate(f.key); update(); if ((select || f.type === 'boolean') && affected.size) run(()=>loadRemote(affected,false));
            else if ([...affected].some(k => controls.get(k).f.optionsSource === 'remote')) ui.connection.open = true; });
        $(f.group==='connection'?'connection-fields':'destination-fields').append(group);
    }
    ui.connection.open=[...controls.values()].some(c=>c.f.group==='connection'&&c.f.required&&!hasValue(c)); update();
}
async function loadRemote(subset=null, check=true) {
    const id=definition.id, stamp=generation;
    const requestInput=()=>({adapter:id,input:input()});
    if(check&&definition.checkConnection) await api('settings/check-connection','POST',requestInput());
    if(stamp!==generation)return;
    for(const [key,c] of controls) {
        if(c.f.optionsSource!=='remote'||subset&&!subset.has(key)||!ready(c))continue;
        const response=await api('settings/field-options','POST',{...requestInput(),field:key});
        if(stamp!==generation)return;
        fill(c,response.options,c.preferred);
        c.preferred=undefined;
    }
}
async function run(action) { if(busy)return; busy=true; update(); try{await action();}catch(e){message(e.message); ui.connection.open=true;}finally{busy=false;update();} }
ui.adapter.addEventListener('change',()=>{ if(busy)return;clearMessage();render(ui.adapter.value); if(!ui.connection.open)run(()=>loadRemote()); });
ui.refresh.addEventListener('click',()=>{ clearMessage(); run(async()=>{
    // Preserve selections for retry, but never submit a remote field before it loads.
    for(const c of controls.values()) if(c.f.optionsSource==='remote'){
        if(c.loaded) c.preferred=value(c);
        c.el.replaceChildren(); c.loaded=false;
    }
    await loadRemote(); message(t('connection_ok'),'success');
}); });
ui.prefix.addEventListener('input',titleExample);
ui.form.addEventListener('submit',event=>{
    event.preventDefault(); if(busy||ui.save.disabled)return;
    const max=Number(ui.maxSize.value); if(!Number.isFinite(max)||max<=0||max>1024){message(t('invalid_max_size'));return;}
    if(ui.prefix.value.length>239||/[\p{Cc}\p{Cf}]/u.test(ui.prefix.value)){message(t('invalid_prefix'));return;}
    const body={adapter:definition.id,common:{prefix:ui.prefix.value},upload:{max_file_size_mb:max},adapters:{[definition.id]:input()}};
    run(async()=>{ui.save.textContent=t('saving');try{await api('settings','PUT',body);message(t('saved'),'success');window.location.assign('./');}finally{ui.save.textContent=t('save');}});
});
PTDLanguage.initialize().then(language=>{translate=language.t;return run(async()=>{
    const [a,s]=await Promise.all([api('adapters'),api('settings')]); catalog=a.adapters; settings=s;
    for(const d of catalog)ui.adapter.add(new Option(d.name,d.id)); ui.adapter.value=settings.adapter; if(!ui.adapter.value)throw new Error(t('unsupported_destination'));
    ui.prefix.value=settings.common.prefix||'';ui.maxSize.value=settings.upload.max_file_size_mb;titleExample();initialized=true;
    render(ui.adapter.value); if(!ui.connection.open)await loadRemote();
});}).catch(()=>message('Could not load language resources.'));
