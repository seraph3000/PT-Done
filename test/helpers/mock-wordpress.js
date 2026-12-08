'use strict';
const http = require('node:http');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const USER = 'fixture-user', PASSWORD = 'fixture-password';
const AUTH = 'Basic '+Buffer.from(`${USER}:${PASSWORD}`).toString('base64');
async function mockWordPress(t) {
    const state = { requests:[], media:[], posts:[], errors:[], mode:'ok', canPublish:true, categories:[{id:2,name:'Travel'}], tags:[{id:5,name:'Photo'},{id:6,name:'Trip'}] };
    const server = http.createServer(async (req,res)=>{
        try {
            const url=new URL(req.url,'http://localhost');
            const endpoint=url.pathname.replace(/^\/blog\/wp-json\//,'');
            state.requests.push([req.method,endpoint]);
            function send(status,data,headers={}){res.writeHead(status,{'Content-Type':'application/json',...headers});res.end(JSON.stringify(data));}
            if(req.headers.authorization!==AUTH || state.mode==='auth')return send(401,{});
            if(state.mode==='redirect')return send(302,{}, {Location:'/different'});
            if(endpoint==='wp/v2/users/me')return send(200,{id:1,capabilities:{edit_posts:true,upload_files:true,publish_posts:state.canPublish}});
            if(endpoint==='')return send(200,{name:'Fixture blog'});
            if(['wp/v2/categories','wp/v2/tags'].includes(endpoint)){
                const items=endpoint.endsWith('categories')?state.categories:state.tags;
                const page=Number(url.searchParams.get('page'));
                if(state.mode==='pages')return send(200,[{id:1,name:'Repeated'}],{'X-WP-TotalPages':'2'});
                if(state.mode==='unbounded')return send(200,[{id:1,name:'A'}],{'X-WP-TotalPages':'101'});
                return send(200,items.slice((page-1)*100,page*100),{'X-WP-TotalPages':String(Math.ceil(items.length/100))});
            }
            if(endpoint==='wp/v2/media' && req.method==='POST'){
                if(state.mode==='media-fail')return send(413,{});
                const chunks=[];for await(const chunk of req)chunks.push(chunk);
                const form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':req.headers['content-type']}}).formData();
                const file=form.get('file');assert.ok(file instanceof File);
                state.media.push({filename:file.name,mime:file.type,bytes:Buffer.from(await file.arrayBuffer())});
                return send(201,{id:44,source_url:state.mode==='bad-media'?'javascript:alert(1)':'https://example.test/uploads/photo.jpg?x=1&y=2'});
            }
            if(endpoint==='wp/v2/posts'&&req.method==='POST'){
                if(state.mode==='post-fail')return send(403,{});
                const chunks=[];for await(const chunk of req)chunks.push(chunk);
                const post=JSON.parse(Buffer.concat(chunks).toString());state.posts.push(post);
                return send(201,{id:88,status:post.status,link:'https://example.test/blog/?p=88',title:{raw:post.title}});
            }
            return send(404,{});
        } catch(error){state.errors.push(error);res.writeHead(500);res.end('{}');}
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));assert.deepEqual(state.errors,[]);});
    return {state,url:`http://127.0.0.1:${server.address().port}/blog`,username:USER,application_password:PASSWORD};
}
module.exports={mockWordPress};
