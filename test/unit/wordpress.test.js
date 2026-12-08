'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const WordPress=require('../../adapters/wordpress');
const Client=require('../../adapters/wordpress/client');
const {definition,validateInput,context}=require('../../core/adapter-contract');
const {mockWordPress}=require('../helpers/mock-wordpress');
const {listAdapters,createAdapter,publicSettings}=require('../../adapters');
const config={url:'https://example.test/blog',username:'fixture-user',application_password:'fixture-password',blog_name:'Fixture blog',categories:[{id:2,name:'Travel'}],tags:[5],post_status:'draft'};
const file=path.join(__dirname,'../fixtures/images/sample-gps.jpg');
const submission={files:[{path:file,filename:'photo.jpg',contentType:'image/jpeg'}],subject:'Photo <b>&',description:'Metadata <script>&\nGPS information',categoryId:2};
function withoutPolicy(t){const old=process.env.WORDPRESS_ALLOWED_URLS;delete process.env.WORDPRESS_ALLOWED_URLS;t.after(()=>{if(old===undefined)delete process.env.WORDPRESS_ALLOWED_URLS;else process.env.WORDPRESS_ALLOWED_URLS=old;});}
function saved(wp){return {url:wp.url,username:wp.username,application_password:wp.application_password,blog_name:'Fixture blog',categories:wp.state.categories,tags:[5],post_status:'draft'};}
test('WordPress registry and schema use only shared translations; default draft and GPS off',()=>{
    const d=definition('wordpress',WordPress);assert.deepEqual(d.translations,{});assert.equal(d.fields.length,6);assert.ok(listAdapters().some(a=>a.id==='wordpress'));
    const a=new WordPress();assert.equal(a.isConfigured(),false);assert.equal(a.publicConfig().post_status,'draft');assert.equal(context(a.getSubmissionContext()).includeGps,false);
    assert.throws(()=>validateInput(d,{post_status:'private'}),{status:400});
    const settings={adapter:'wordpress',common:{prefix:''},upload:{max_files:1,max_file_size_mb:50},adapters:{wordpress:config}};
    assert.ok(createAdapter(settings) instanceof WordPress);assert.equal(publicSettings(settings).adapters.wordpress.application_password_set,true);assert.ok(!JSON.stringify(publicSettings(settings)).includes(config.application_password));
});
test('WordPress credential reuse is bound to URL and username and honors operator URL policy',t=>{
    withoutPolicy(t);const a=new WordPress(config);
    assert.equal(a.connection({url:config.url+'/',application_password:''}).application_password,config.application_password);
    assert.throws(()=>a.connection({username:'other'}),{code:'credential_required'});assert.throws(()=>a.connection({url:'https://other.test'}),{code:'credential_required'});
    for(const url of ['http://example.test','https://user:pass@example.test','https://example.test/?q=1','file:///tmp/a'])assert.throws(()=>a.connection({url,application_password:'new'}),{status:400});
    process.env.WORDPRESS_ALLOWED_URLS='https://other.test';assert.equal(a.isConfigured(),false);assert.throws(()=>a.connection(),{code:'forbidden'});
});
test('WordPress authenticates, loads site name and categories and validates optional tags',async t=>{
    withoutPolicy(t);const wp=await mockWordPress(t),a=new WordPress();const input={url:wp.url,username:wp.username,application_password:wp.application_password};
    await a.checkConnection(input);assert.deepEqual(await a.getFieldOptions('tags',input),[{value:'5',label:'Photo'},{value:'6',label:'Trip'}]);
    const prepared=await a.prepareSettings({...input,tags:['5','6'],include_gps:true});assert.equal(prepared.blog_name,'Fixture blog');assert.deepEqual(prepared.tags,[5,6]);assert.equal(prepared.post_status,'draft');
    const ctx=context(new WordPress(prepared).getSubmissionContext());assert.equal(ctx.destination.name,'Fixture blog');assert.equal(ctx.category.required,false);assert.equal(ctx.includeGps,true);
    await assert.rejects(a.prepareSettings({...input,tags:['99']}),{status:400});
    wp.state.canPublish=false;await assert.rejects(a.prepareSettings({...input,post_status:'publish'}),/permissions/);
    wp.state.mode='auth';await assert.rejects(a.checkConnection(input),/401/);
});
test('WordPress pagination handles multiple pages, empty taxonomies and rejects repeated or excessive pages',async t=>{
    withoutPolicy(t);const wp=await mockWordPress(t),c=new Client(saved(wp));wp.state.tags=Array.from({length:101},(_,i)=>({id:i+1,name:`Tag ${i+1}`}));
    assert.equal((await c.terms('tags')).length,101);wp.state.tags=[];assert.deepEqual(await c.terms('tags'),[]);
    wp.state.mode='pages';await assert.rejects(c.terms('tags'),/Invalid WordPress term/);wp.state.mode='unbounded';await assert.rejects(c.terms('tags'),/pagination/);
    wp.state.mode='redirect';await assert.rejects(c.testConnection());
});
test('WordPress uploads unchanged original and creates draft with selected category, tags and escaped content',async t=>{
    withoutPolicy(t);const wp=await mockWordPress(t),a=new WordPress(saved(wp));const r=await a.submit(submission);
    assert.deepEqual(r,{id:88,subject:submission.subject,url:'https://example.test/blog/?p=88'});assert.deepEqual(wp.state.media[0].bytes,await fs.readFile(file));assert.equal(wp.state.media[0].filename,'photo.jpg');assert.equal(wp.state.media[0].mime,'image/jpeg');
    const post=wp.state.posts[0];assert.equal(post.status,'draft');assert.equal(post.featured_media,44);assert.deepEqual(post.categories,[2]);assert.deepEqual(post.tags,[5]);assert.equal(post.title,'Photo &lt;b&gt;&amp;');assert.match(post.content,/&lt;script&gt;&amp;/);assert.match(post.content,/x=1&amp;y=2/);
});
test('WordPress permits explicit publication and omits category when not selected',async t=>{
    withoutPolicy(t);const wp=await mockWordPress(t),a=new WordPress({...saved(wp),post_status:'publish',categories:[],tags:[]});assert.equal(context(a.getSubmissionContext()).category,null);
    await a.submit({...submission,categoryId:null});assert.equal(wp.state.posts[0].status,'publish');assert.equal(Object.hasOwn(wp.state.posts[0],'categories'),false);
});
test('WordPress rejects media failure and unsafe media URLs before post creation; post failures propagate',async t=>{
    withoutPolicy(t);const wp=await mockWordPress(t),a=new WordPress(saved(wp));
    for(const mode of ['media-fail','bad-media','post-fail']){wp.state.mode=mode;await assert.rejects(a.submit(submission));assert.equal(wp.state.posts.length,0);}
    await assert.rejects(a.submit({...submission,categoryId:999}),{status:400});
});
