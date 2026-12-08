'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createHarness,fixture } = require('../helpers/harness');
const { getTranslator } = require('../../core/i18n');
test('generic discovery and selection keep old settings until successful save; second adapter needs only registration',async t=>{
    const h=await createHarness(t,{secondAdapter:true});
    const list=await h.request('adapters');assert.equal(list.status,200);assert.deepEqual(list.body.adapters.map(a=>a.id),['redmine','fixture-service','wordpress']);
    const before=h.settings.loadSettings();
    assert.equal(Object.hasOwn(before.adapters,'fixture-service'),false);
    const secondCheck=await h.json('settings/check-connection','POST',{adapter:'fixture-service',input:{channel:'notes'}});assert.equal(secondCheck.status,200);
    assert.deepEqual(h.settings.loadSettings(),before);
    assert.equal((await h.json('settings/field-options','POST',{adapter:'fixture-service',field:'channel',input:{}})).status,400);
    const check=await h.json('settings/check-connection','POST',{adapter:'redmine',input:{}});assert.equal(check.status,200);
    const options=await h.json('settings/field-options','POST',{adapter:'redmine',field:'project_id',input:{}});assert.equal(options.status,200);assert.deepEqual(options.body.options.map(x=>x.value),['19','20']);
    const invalid=await h.json('settings','PUT',{adapter:'fixture-service',adapters:{'fixture-service':{channel:'bad'}}});assert.equal(invalid.status,400);assert.deepEqual(h.settings.loadSettings(),before);
    const result=await h.json('settings','PUT',{adapter:'fixture-service',adapters:{'fixture-service':{channel:'notes',tags:['a'],include_gps:false}}});assert.equal(result.status,200,JSON.stringify(result.body));
    assert.deepEqual(h.settings.loadSettings().adapters.redmine,before.adapters.redmine);
    const ctx=await h.request('submission-context');assert.equal(ctx.body.adapter.name,'Fixture service');assert.equal(ctx.body.configured,true);assert.equal(ctx.body.category.required,false);
    const bytes=await fixture('sample-gps.jpg'),files=[{name:'sample-gps.jpg',bytes}];
    assert.equal((await h.upload({files,adapter:'redmine',categoryId:null})).status,409);
    assert.equal((await h.upload({files,categoryId:null})).status,409);
    const posted=await h.upload({files,adapter:'fixture-service',categoryId:null});assert.equal(posted.status,201,JSON.stringify(posted.body));assert.equal(posted.body.id,createHash('sha256').update(bytes).digest('hex'));assert.equal(posted.body.url,null);
    assert.equal((await h.json('settings/projects','POST',{})).status,400);
});
test('GPS policy four conditions; original image bytes unchanged',async t=>{
    const h=await createHarness(t);const {t:tr}=getTranslator('en');
    for(const name of ['sample-gps.jpg','sample.jpg']) for(const on of [false,true]) {
        const s=h.settings.loadSettings();s.adapters.redmine.include_gps=on;h.settings.saveSettings(s);
        const bytes=await fixture(name);const r=await h.upload({files:[{name,bytes}],locale:'en',adapter:'redmine'});assert.equal(r.status,201,JSON.stringify(r.body));
        const d=h.mock.issues.at(-1).description;assert.equal(d.includes(tr('latitude')+':'),on&&name==='sample-gps.jpg');assert.equal(d.includes(tr('gps_no_info')),on&&name==='sample.jpg');assert.deepEqual(h.mock.uploads.at(-1).body,bytes);
    }
    const form=new FormData();form.append('photos',new Blob([await fixture('sample-gps.jpg')]),'photo.jpg');form.append('category_id','8');form.append('include_gps','true');assert.equal((await h.request('upload',{method:'POST',body:form})).status,400);
});
