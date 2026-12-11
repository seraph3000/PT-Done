'use strict';
// Run the actual shared browser scripts with a minimal DOM and mock API.
// This is not a real-browser, layout, camera or CSP test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { getTranslator } = require('../../core/i18n');
const { listAdapters, publicSettings } = require('../../adapters');
const { definition, context: validateContext } = require('../../core/adapter-contract');
const Fixture = require('../fixtures/fixture-adapter');
const ROOT = path.resolve(__dirname,'../..');
class Element {
    constructor(tag='div') { this.tag=tag; this.children=[]; this.events={}; this._value=''; this.checked=false; this.textContent=''; this.hidden=false; }
    get options(){return this.children;}
    get selectedOptions(){return this.children.filter(o=>o.selected);}
    get value(){return this.tag==='select'?(this.children.find(o=>o.selected)?.value??''):this._value;}
    set value(v){if(this.tag==='select'){for(const o of this.children)o.selected=o.value===String(v);}else this._value=String(v);}
    add(o){this.children.push(o);if(!this.multiple&&!this.children.some(o=>o.selected))o.selected=true;}
    append(...nodes){this.children.push(...nodes);}
    appendChild(node){this.append(node);}
    replaceChildren(...nodes){this.children=nodes;this.textContent='';}
    addEventListener(name,fn){this.events[name]=fn;}
    fire(name){return this.events[name]?.({target:this,preventDefault(){}});}
    removeAttribute(key){delete this[key];}
}
class Option { constructor(label,value){this.textContent=label;this.value=String(value);this.selected=false;} }
function browser(file,fetch) {
    const ids=new Map(), nav=[];
    const document={getElementById(id){if(!ids.has(id))ids.set(id,new Element(['adapter','category'].includes(id)?'select':'div'));return ids.get(id);},createElement(tag){return new Element(tag);}};
    const {t}=getTranslator('ja');
    const ctx=vm.createContext({document,Option,URL,FormData,File,fetch,setInterval(){},window:{location:{assign:url=>nav.push(url)}},PTDLanguage:{initialize:async()=>({locale:'ja',t})}});
    vm.runInContext(fs.readFileSync(path.join(ROOT,'public',file),'utf8'),ctx);
    return {ctx,nav,ids,$:id=>document.getElementById(id),eval:code=>vm.runInContext(code,ctx)};
}
const reply=(body,status=200)=>({ok:status<400,status,json:async()=>structuredClone(body)});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let n=0;n<100;n++){if(predicate())return;await tick();}assert.fail('Mock UI did not settle');}
const catalog={adapters:[...listAdapters(),definition('fixture-service',Fixture)]};
const stored={adapter:'redmine',common:{prefix:'TEST'},upload:{max_files:1,max_file_size_mb:50},adapters:{redmine:{url:'https://example.test',api_key:'dummy',project_id:19,tracker_id:4,project_name:'Test',categories:[]}}};

test('shared settings UI builds both schemas, invalidates dependent fields and saves a translation-free second adapter',async()=>{
    const settings=publicSettings(stored);settings.adapters['fixture-service']=Fixture.defaultConfig();
    const requests=[];let saved, failSave=true;
    const b=browser('settings.js',async(url,opts)=>{
        const body=opts.body&&JSON.parse(opts.body);requests.push({url,body});
        if(url.endsWith('/adapters'))return reply(catalog);
        if(url.endsWith('/check-connection'))return reply({success:true});
        if(url.endsWith('/field-options'))return reply({options:body.field==='project_id'?[{value:'19',label:'Parent'},{value:'20',label:'Child',parentValue:'19'}]:[{value:'4',label:'TODO'}]});
        if(opts.method==='PUT'){saved=body;return failSave?reply({error_code:'invalid_field'},400):reply(settings);}
        return reply(settings);
    });
    await until(()=>!b.eval('busy')&&b.eval('initialized'));
    assert.equal(b.eval("value(controls.get('project_id'))"),'19');
    assert.equal(b.eval("value(controls.get('tracker_id'))"),'4');
    assert.equal(b.eval("controls.get('project_id').el.options[2].textContent"),'　Child');
    assert.equal(b.eval("value(controls.get('api_key'))"),'');
    assert.equal(b.$('save-button').disabled,false);
    b.eval("controls.get('project_id').el.value='20'; controls.get('project_id').el.fire('change')");
    await until(()=>!b.eval('busy'));
    assert.equal(b.eval("value(controls.get('tracker_id'))"),'4');
    b.eval("controls.get('url').el.value='https://other.test'; controls.get('url').el.fire('input')");
    assert.equal(b.eval("controls.get('project_id').el.disabled"),true);
    assert.equal(b.eval("controls.get('api_key').saved"),false);
    assert.equal(b.$('save-button').disabled,true);
    b.$('adapter').value='fixture-service';b.$('adapter').fire('change');await until(()=>!b.eval('busy'));
    assert.equal(b.eval("controls.has('project_id')"),false);
    assert.equal(b.eval("value(controls.get('channel'))"),'notes');
    assert.equal(b.eval("label(controls.get('channel').f)"),'Channel');
    assert.equal(b.eval("label(controls.get('tags').f)"),'タグ');
    b.eval("setValue(controls.get('tags'),['a','b']); setValue(controls.get('include_gps'),true)");
    assert.equal(b.$('save-button').disabled,false);
    b.$('settings-form').fire('submit');await until(()=>!b.eval('busy'));
    assert.equal(b.nav.length,0);assert.equal(b.$('message').className,'error');
    failSave=false;b.$('settings-form').fire('submit');await until(()=>!b.eval('busy'));
    assert.deepEqual(saved.adapters['fixture-service'],{channel:'notes',tags:['a','b'],include_gps:true});
    assert.equal(saved.adapter,'fixture-service');assert.deepEqual(b.nav,['./']);
    assert.ok(requests.some(r=>r.body?.field==='tracker_id'&&r.body.input.project_id==='20'));
});

test('shared submission UI uses adapter name, optional classification and generic result ID',async()=>{
    const config={channel:'notes',tags:[],include_gps:false};const a=new Fixture(config);
    const ctx={adapter:{id:'fixture-service',name:'Fixture service'},configured:true,common:stored.common,upload:stored.upload,...validateContext(a.getSubmissionContext())};
    let posted;
    const b=browser('app.js',async(url,opts)=>{
        if(url.endsWith('/adapters'))return reply(catalog);
        if(url.endsWith('/submission-context'))return reply(ctx);
        posted=opts.body;return reply({success:true,id:'record-1',url:null},201);
    });
    await until(()=>b.eval('ready'));
    assert.equal(b.$('adapter-name').textContent,'Fixture service');
    assert.equal(b.$('destination-label').textContent,'Channel');
    assert.equal(b.$('category-label').textContent,'Label');
    b.eval("selectedFile=new File(['photo'],'a.jpg',{type:'image/jpeg'}); updateButtons()");
    await b.$('submit-button').fire('click');
    assert.equal(posted.get('adapter'),'fixture-service');assert.equal(posted.has('category_id'),false);
    assert.match(b.$('message').textContent,/record-1/);assert.equal(b.$('message').className,'success');
});

test('unchanged shared settings UI builds WordPress fields, loads tags and saves its own configuration',async()=>{
    const settings=publicSettings(stored);let saved;
    const b=browser('settings.js',async(url,opts)=>{
        const body=opts.body&&JSON.parse(opts.body);
        if(url.endsWith('/adapters'))return reply(catalog);
        if(url.endsWith('/check-connection'))return reply({success:true});
        if(url.endsWith('/field-options'))return reply({options:body.field==='project_id'?[{value:'19',label:'Project'}]:body.field==='tracker_id'?[{value:'4',label:'TODO'}]:[{value:'5',label:'Photo'},{value:'6',label:'Trip'}]});
        if(opts.method==='PUT'){saved=body;return reply(settings);}return reply(settings);
    });
    await until(()=>!b.eval('busy')&&b.eval('initialized'));
    b.$('adapter').value='wordpress';b.$('adapter').fire('change');await until(()=>!b.eval('busy'));
    assert.equal(b.eval("controls.has('project_id')"),false);assert.equal(b.eval("value(controls.get('post_status'))"),'draft');assert.equal(b.eval("value(controls.get('include_gps'))"),false);
    b.eval("for(const [k,v] of Object.entries({url:'https://example.test/blog',username:'fixture-user',application_password:'fixture-password'})){controls.get(k).el.value=v;controls.get(k).el.fire('input')}");
    await b.$('refresh-button').fire('click');await until(()=>!b.eval('busy'));
    assert.equal(b.eval("controls.get('tags').el.options.length"),2);
    b.eval("setValue(controls.get('tags'),['5','6'])");b.$('settings-form').fire('submit');await until(()=>!b.eval('busy'));
    assert.equal(saved.adapter,'wordpress');assert.deepEqual(saved.adapters.wordpress,{url:'https://example.test/blog',username:'fixture-user',application_password:'fixture-password',post_status:'draft',tags:['5','6'],include_gps:false});assert.deepEqual(b.nav,['./']);
});

// The saved values are not the same as an explicit empty selection.
function wordpressRemoteBrowser(failInitially = false) {
    const settings=publicSettings({...stored,adapter:'wordpress',adapters:{...stored.adapters,wordpress:{url:'https://example.test/blog',username:'fixture-user',application_password:'fixture-password',post_status:'draft',tags:[5],blog_name:'Fixture blog'}}});
    const state={failOptions:failInitially,puts:[]};
    const b=browser('settings.js',async(url,opts)=>{
        const body=opts.body&&JSON.parse(opts.body);
        if(url.endsWith('/adapters'))return reply(catalog);
        if(url.endsWith('/check-connection'))return reply({success:true});
        if(url.endsWith('/field-options')){
            assert.equal(body.field,'tags');
            assert.equal(Object.hasOwn(body.input,'tags'),false);
            return state.failOptions?reply({error_code:'settings_failed'},502):reply({options:[{value:'5',label:'Photo'},{value:'6',label:'Trip'}]});
        }
        if(opts.method==='PUT'){state.puts.push(body);return reply(settings);}
        return reply(settings);
    });
    return {b,state};
}

test('failed optional remote options block saving; retry restores saved tags and explicit clearing is allowed',async()=>{
    const {b,state}=wordpressRemoteBrowser(true);
    await until(()=>!b.eval('busy')&&b.eval('initialized'));
    assert.equal(b.eval("controls.get('tags').loaded"),false);
    assert.equal(b.eval("controls.get('tags').el.disabled"),true);
    assert.equal(b.$('save-button').disabled,true);
    assert.equal(b.eval("Object.hasOwn(input(),'tags')"),false);
    b.$('settings-form').fire('submit');assert.equal(state.puts.length,0);
    state.failOptions=false;
    b.$('refresh-button').fire('click');await until(()=>!b.eval('busy'));
    assert.equal(b.eval("value(controls.get('tags')).join(',')"),'5');
    assert.equal(b.$('save-button').disabled,false);
    b.eval("setValue(controls.get('tags'),[])");
    b.$('settings-form').fire('submit');await until(()=>!b.eval('busy'));
    assert.deepEqual(state.puts[0].adapters.wordpress.tags,[]);
});

test('failed refresh preserves unsaved remote selections for retry',async()=>{
    const {b,state}=wordpressRemoteBrowser();
    await until(()=>!b.eval('busy')&&b.eval('initialized'));
    b.eval("setValue(controls.get('tags'),['6'])");
    state.failOptions=true;
    b.$('refresh-button').fire('click');await until(()=>!b.eval('busy'));
    assert.equal(b.$('save-button').disabled,true);
    assert.equal(b.eval("Object.hasOwn(input(),'tags')"),false);
    b.$('settings-form').fire('submit');assert.equal(state.puts.length,0);
    state.failOptions=false;
    b.$('refresh-button').fire('click');await until(()=>!b.eval('busy'));
    assert.equal(b.eval("value(controls.get('tags')).join(',')"),'6');
    b.$('settings-form').fire('submit');await until(()=>!b.eval('busy'));
    assert.deepEqual(state.puts[0].adapters.wordpress.tags,['6']);
});

test('changing a dependency discards pending remote selections even after a failed refresh',async()=>{
    const {b,state}=wordpressRemoteBrowser(true);
    await until(()=>!b.eval('busy')&&b.eval('initialized'));
    b.eval("controls.get('url').el.value='https://other.test/blog'; controls.get('url').el.fire('input'); controls.get('application_password').el.value='new-password'; controls.get('application_password').el.fire('input')");
    assert.equal(b.$('save-button').disabled,true);
    state.failOptions=false;
    b.$('refresh-button').fire('click');await until(()=>!b.eval('busy'));
    assert.equal(b.eval("controls.get('tags').loaded"),true);
    assert.equal(b.eval("value(controls.get('tags')).length"),0);
    assert.equal(b.$('save-button').disabled,false);
    b.$('settings-form').fire('submit');await until(()=>!b.eval('busy'));
    assert.deepEqual(state.puts[0].adapters.wordpress.tags,[]);
});
