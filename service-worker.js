const RELEASE='20261208-u1';
const CACHE='salone-class-room-sync-release-'+RELEASE;
const APP_SHELL=['/index.html','/offline.html'];
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(APP_SHELL.map(path=>new Request(path,{cache:'reload'})));
  await self.skipWaiting();
 })());
});
const isClassroom=url=>url.origin===self.location.origin&&['/','/index.html'].includes(url.pathname);
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  await self.clients.claim();
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith('salone-class-room-')&&key!==CACHE).map(key=>caches.delete(key)));
  const clients=await self.clients.matchAll({type:'window'});
  // Existing releases have no version-message listener; navigate them once.
  for(const client of clients){
   if(isClassroom(new URL(client.url)))await client.navigate(client.url).catch(()=>{});
  }
 })());
});
self.addEventListener('message',event=>{
 if(event.data?.type==='SCR_CHECK_RELEASE'&&event.source&&isClassroom(new URL(event.source.url)))event.source.postMessage({type:'SCR_RELEASE',release:RELEASE});
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET')return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin)return;
 if(url.pathname==='/admin'||url.pathname.startsWith('/admin/')||url.pathname==='/admin.html'||url.pathname.startsWith('/.netlify/functions/')){
  event.respondWith(fetch(request,{cache:'no-store'}));return;
 }
 if(isClassroom(url)&&url.searchParams.has('scr_release_check')){event.respondWith(fetch(request,{cache:'no-store'}));return;}
 const shell=isClassroom(url)&&request.mode==='navigate';
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  try{
   const response=await fetch(request,{cache:'no-store'});
   if(shell&&response.status>=500){const saved=await cache.match('/index.html');if(saved)return saved;}
   if(response.ok&&response.type==='basic'){
    if(shell&&response.headers.get('content-type')?.includes('text/html'))await cache.put('/index.html',response.clone()).catch(()=>{});
    else if(request.mode!=='navigate'&&['image','style','script','font','manifest'].includes(request.destination))await cache.put(request,response.clone()).catch(()=>{});
   }
   return response;
  }catch(_){
   if(shell)return (await cache.match('/index.html'))||(await cache.match('/offline.html'))||Response.error();
   if(request.mode==='navigate')return (await cache.match('/offline.html'))||Response.error();
   return (await cache.match(request))||Response.error();
  }
 })());
});
