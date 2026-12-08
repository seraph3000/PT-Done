'use strict';
const WordPressClient = require('./client');
const invalid = (code = 'invalid_field') => Object.assign(new Error('Invalid WordPress settings'), { status: 400, code });
const validId = v => Number.isSafeInteger(v) && v > 0;
const escapeHtml = v => String(v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

function normalizeUrl(value) {
    let url;
    try { url = new URL(String(value).trim()); } catch { throw invalid(); }
    // Application Passwords require HTTPS; permit literal loopback HTTP for local testing only.
    const loopback = ['127.0.0.1', '[::1]'].includes(url.hostname);
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash) throw invalid();
    return url.href.replace(/\/+$/, '');
}
function allowedUrl(value) {
    const url = normalizeUrl(value), policy = process.env.WORDPRESS_ALLOWED_URLS;
    if (policy !== undefined && !policy.split(',').filter(v => v.trim()).map(normalizeUrl).includes(url)) throw invalid('forbidden');
    return url;
}
function statusValue(value) {
    if (!['draft','publish'].includes(value)) throw invalid();
    return value;
}
function tagIds(value) {
    if (!Array.isArray(value)) throw invalid();
    const ids = value.map(v => typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v);
    if (ids.some(v => !validId(v)) || new Set(ids).size !== ids.length) throw invalid();
    return ids;
}

class WordPressAdapter {
    constructor(config = {}, Client = WordPressClient) {
        this.config = { ...WordPressAdapter.defaultConfig(), ...config };
        this.Client = Client;
    }
    static definition() {
        return { id:'wordpress', name:'WordPress', checkConnection:true, fields:[
            {key:'url',labelKey:'url',group:'connection',type:'url',required:true,maxLength:1024},
            {key:'username',labelKey:'username',group:'connection',type:'text',required:true,maxLength:256},
            {key:'application_password',labelKey:'application_password',group:'connection',type:'password',required:true,maxLength:1024,presenceKey:'application_password_set',dependsOn:['url','username']},
            {key:'post_status',labelKey:'status',help:'Draft posts do not make uploaded media private.',group:'destination',type:'select',required:true,optionsSource:'static',options:[{value:'draft',label:'Draft',labelKey:'draft'},{value:'publish',label:'Publish',labelKey:'publish'}]},
            {key:'tags',labelKey:'tag',group:'destination',type:'multiselect',optionsSource:'remote',dependsOn:['url','username','application_password']},
            {key:'include_gps',labelKey:'include_gps',helpKey:'gps_original_notice',group:'destination',type:'boolean'}
        ]};
    }
    static defaultConfig() {
        return {url:'',username:'',application_password:'',blog_name:'',post_status:'draft',tags:[],categories:[],include_gps:false};
    }
    publicConfig() {
        const {url,username,application_password,blog_name,post_status,tags,categories,include_gps}=this.config;
        return {url,username,application_password_set:Boolean(application_password),blog_name,post_status,tags,categories,include_gps:include_gps===true};
    }
    connection(input = {}) {
        const saved=this.config, url=allowedUrl(input.url ?? saved.url), username=String(input.username ?? saved.username).trim();
        if (!username || /[:\x00-\x1f\x7f]/.test(username) || username.length>256) throw invalid();
        const entered=typeof input.application_password==='string'?input.application_password.replace(/\s/g,''):'';
        if (!entered && (!saved.url || url!==normalizeUrl(saved.url) || username!==saved.username)) throw invalid('credential_required');
        const application_password=entered || saved.application_password;
        if (typeof application_password!=='string' || !application_password || /[\x00-\x1f\x7f]/.test(application_password)) throw invalid('credential_required');
        return {url,username,application_password};
    }
    isConfigured() {
        try { this.connection(); statusValue(this.config.post_status); tagIds(this.config.tags); return Boolean(this.config.blog_name); } catch { return false; }
    }
    getSubmissionContext() {
        const options=this.config.categories.map(({id,name})=>({id,name}));
        return {destination:{labelKey:'blog',name:this.config.blog_name},category:options.length?{labelKey:'category',required:false,options}:null,includeGps:this.config.include_gps===true};
    }
    async checkConnection(input = {}) {
        await new this.Client(this.connection(input)).testConnection(statusValue(input.post_status ?? this.config.post_status));
    }
    async getFieldOptions(key,input = {}) {
        if (key!=='tags') throw invalid();
        const client=new this.Client(this.connection(input));
        await client.testConnection();
        return (await client.terms('tags')).map(t=>({value:String(t.id),label:t.name}));
    }
    async prepareSettings(input = {}) {
        const config=this.connection(input), post_status=statusValue(input.post_status ?? this.config.post_status);
        const changed = config.url!==this.config.url || config.username!==this.config.username;
        const tags=tagIds(input.tags ?? (changed?[]:this.config.tags));
        const client=new this.Client(config);
        await client.testConnection(post_status);
        const [blog_name,categories,availableTags]=await Promise.all([client.siteName(),client.terms('categories'),client.terms('tags')]);
        if (tags.some(id=>!availableTags.some(t=>t.id===id))) throw invalid();
        return {...config,blog_name,post_status,tags,categories:categories.map(({id,name})=>({id,name})),include_gps:(input.include_gps ?? this.config.include_gps)===true};
    }
    async submit({files,subject,description,categoryId=null}) {
        if (!this.isConfigured() || files.length!==1) throw new Error('Invalid WordPress submission');
        const status=statusValue(this.config.post_status), tags=tagIds(this.config.tags);
        if (categoryId!==null && (!validId(categoryId)||!this.config.categories.some(c=>c.id===categoryId))) throw invalid();
        const client=new this.Client(this.connection());
        const image=await client.uploadFile(files[0]);
        const content=`<figure><img src="${escapeHtml(image.url)}" alt="" /></figure>\n<pre>${escapeHtml(description)}</pre>`;
        const post={title:escapeHtml(subject),content,status,featured_media:image.id,tags};
        if(categoryId!==null) post.categories=[categoryId];
        const result = await client.createPost(post);
        return {...result, subject};
    }
}
module.exports=WordPressAdapter;
