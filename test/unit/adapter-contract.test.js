'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../../core/adapter-contract');
const Fixture = require('../fixtures/fixture-adapter');
const { listAdapters, submissionContext, publicSettings } = require('../../adapters');
const { defaultSettings } = require('../../core/settings');
test('definition rejects unsafe keys, duplicate fields, unknown types and forward/cyclic dependencies',()=>{
    for(const fields of [[{key:'constructor',label:'x',group:'destination',type:'text'}],[{key:'a',label:'x',group:'destination',type:'html'}],[{key:'a',label:'x',group:'destination',type:'text',dependsOn:['b']}],[{key:'a',label:'x',group:'destination',type:'text'},{key:'a',label:'x',group:'destination',type:'text'}]]) {
        class Invalid extends Fixture {static definition(){return {id:'fixture-service',name:'X',fields};}}
        assert.throws(()=>c.definition('fixture-service',Invalid));
    }
    assert.throws(()=>c.definition('constructor',Fixture));
});
test('fixture schema uses common labels and English fallback with no translations',()=>{
    const d=c.definition('fixture-service',Fixture);
    assert.deepEqual(d.translations,{}); assert.equal(d.fields[0].label,'Channel');
    assert.deepEqual(c.validateInput(d,{channel:'notes',tags:['a','b'],include_gps:false},{},{complete:true}),{channel:'notes',tags:['a','b'],include_gps:false});
    for(const input of [{channel:'x'},{channel:'notes',tags:['a','a']},{channel:'notes',include_gps:'true'},{channel:'notes',unexpected:1}]) assert.throws(()=>c.validateInput(d,input),{status:400});
});
test('Redmine public configuration and submission context omit secrets and legacy GPS defaults off',()=>{
    const s=defaultSettings(); Object.assign(s.adapters.redmine,{url:'https://example.test',api_key:'secret-value',project_id:1,tracker_id:1,project_name:'Test'}); delete s.adapters.redmine.include_gps;
    assert.equal(submissionContext(s).includeGps,false); assert.equal(submissionContext(s).adapter.name,'Redmine'); assert.equal(submissionContext(s).configured,true);
    assert.ok(!JSON.stringify(publicSettings(s)).includes('secret-value')); assert.ok(!JSON.stringify(submissionContext(s)).includes('secret-value'));
    assert.equal(listAdapters()[0].fields.some(f=>f.key==='include_gps'),true);
});
test('category options validate original ID types and duplicate string IDs',()=>{
    assert.deepEqual(c.context({category:{label:'Label',required:false,options:[{id:1,name:'A'}]}}).category.options,[{id:1,name:'A'}]);
    assert.throws(()=>c.context({category:{label:'Label',required:true,options:[{id:1,name:'A'},{id:'1',name:'B'}]}}));
});
