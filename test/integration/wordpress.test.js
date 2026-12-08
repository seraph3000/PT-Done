'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHarness,fixture}=require('../helpers/harness');
const {mockWordPress}=require('../helpers/mock-wordpress');
const {getTranslator}=require('../../core/i18n');

test('WordPress works through the unchanged PT-Done API, preserves Redmine settings and applies GPS policy',async t=>{
    const previous=process.env.WORDPRESS_ALLOWED_URLS;delete process.env.WORDPRESS_ALLOWED_URLS;
    t.after(()=>{if(previous===undefined)delete process.env.WORDPRESS_ALLOWED_URLS;else process.env.WORDPRESS_ALLOWED_URLS=previous;});
    const wp=await mockWordPress(t),h=await createHarness(t),before=h.settings.loadSettings();
    const input={url:wp.url,username:wp.username,application_password:wp.application_password,post_status:'draft',tags:['5']};
    assert.equal((await h.json('settings/check-connection','POST',{adapter:'wordpress',input})).status,200);
    const opts=await h.json('settings/field-options','POST',{adapter:'wordpress',field:'tags',input});assert.equal(opts.status,200);assert.deepEqual(opts.body.options,[{value:'5',label:'Photo'},{value:'6',label:'Trip'}]);
    assert.deepEqual(h.settings.loadSettings(),before);
    const r=await h.json('settings','PUT',{adapter:'wordpress',adapters:{wordpress:input}});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.adapters.wordpress.application_password_set,true);assert.ok(!JSON.stringify(r.body).includes(wp.application_password));assert.deepEqual(h.settings.loadSettings().adapters.redmine,before.adapters.redmine);
    const ctx=await h.request('submission-context');assert.equal(ctx.body.adapter.name,'WordPress');assert.equal(ctx.body.destination.name,'Fixture blog');assert.equal(ctx.body.includeGps,false);
    const tr=getTranslator('en').t;
    for(const on of [false,true]) {
        const saved=await h.json('settings','PUT',{adapter:'wordpress',adapters:{wordpress:{include_gps:on}}});assert.equal(saved.status,200,JSON.stringify(saved.body));
        for(const name of ['sample-gps.jpg','sample.jpg']) {
            const bytes=await fixture(name),posted=await h.upload({files:[{name,bytes}],categoryId:2,adapter:'wordpress',locale:'en'});assert.equal(posted.status,201,JSON.stringify(posted.body));assert.equal(posted.body.id,88);
            const post=wp.state.posts.at(-1);assert.equal(post.status,'draft');assert.equal(post.content.includes(tr('latitude')+':'),on&&name==='sample-gps.jpg');assert.equal(post.content.includes(tr('gps_no_info')),on&&name==='sample.jpg');assert.deepEqual(wp.state.media.at(-1).bytes,bytes);
        }
    }
    const count=wp.state.posts.length;wp.state.mode='media-fail';const failed=await h.upload({files:[{name:'sample.jpg',bytes:await fixture('sample.jpg')}],categoryId:null,adapter:'wordpress'});assert.equal(failed.status,502);assert.equal(wp.state.posts.length,count);
    assert.equal((await h.json('settings','PUT',{adapter:'redmine'})).status,200);assert.equal(h.settings.loadSettings().adapter,'redmine');
});
