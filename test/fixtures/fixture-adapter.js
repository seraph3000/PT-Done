'use strict';
// Test-only second service. No network, no locale files, not registered in production.
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const bad = () => Object.assign(new Error('Fixture rejected input'),{status:400,code:'invalid_field'});
module.exports = class FixtureServiceAdapter {
    static definition() { return {id:'fixture-service',name:'Fixture service',checkConnection:true,fields:[
        {key:'channel',label:'Channel',type:'select',group:'destination',required:true,optionsSource:'static',options:[{value:'notes',label:'Notes'}]},
        {key:'tags',labelKey:'tag',type:'multiselect',group:'destination',optionsSource:'static',options:[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}]},
        {key:'include_gps',labelKey:'include_gps',type:'boolean',group:'destination'}
    ]}; }
    static defaultConfig(){return {channel:'',tags:[],include_gps:false};}
    constructor(config){this.config=config;}
    publicConfig(){return {...this.config};}
    isConfigured(){return this.config.channel==='notes';}
    getSubmissionContext(){return {destination:{label:'Channel',name:this.config.channel},category:{label:'Label',required:false,options:[{id:'a',name:'Alpha'}]},includeGps:this.config.include_gps===true};}
    async checkConnection(input){if(input.channel!==undefined&&input.channel!=='notes')throw bad();}
    async prepareSettings(input){if(input.channel!=='notes')throw bad();return {...this.config,...input};}
    async submit({files,subject,description,categoryId}){const bytes=await fs.readFile(files[0].path);return {id:createHash('sha256').update(bytes).digest('hex'),subject,url:null};}
};
