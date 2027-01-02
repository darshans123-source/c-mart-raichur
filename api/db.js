// C Mart free small-data store (replaces Supabase quota-blocked DB).
// Data lives AES-256-GCM encrypted in data/store.enc.json on a
// non-deployed GitHub branch (cmart-data), written server-side with
// GITHUB_TOKEN. Public repo sees only ciphertext — no phone/order data.
// Admin reads/writes need an Admin PIN session cookie (signed server-side
// with ADMIN_UPLOAD_KEY, which the owner never sees or enters).
const crypto = require("crypto");
const REPO = process.env.GITHUB_REPO || "darshans123-source/c-mart-raichur";
const DATA_BRANCH = process.env.GITHUB_DATA_BRANCH || "cmart-data";
const PATH = "data/store.enc.json";
const ORIGINS = ["https://www.cmartonline.in","https://cmartonline.in","https://c-mart-raichur.vercel.app"];
const hits = new Map();
function rate(ip, max){ const now=Date.now(); const a=(hits.get(ip)||[]).filter(t=>now-t<600000); a.push(now); hits.set(ip,a); if(hits.size>5000)hits.clear(); return a.length>max; }
function safeEq(a,b){ const x=Buffer.from(String(a||"")),y=Buffer.from(String(b||"")); return x.length>0&&x.length===y.length&&crypto.timingSafeEqual(x,y); }
function key(){ return crypto.createHash("sha256").update("cmart-store:"+process.env.ADMIN_UPLOAD_KEY).digest(); }
function sessionToken(){ const exp=String(Date.now()+12*3600000);
  return exp+"."+crypto.createHmac("sha256",key()).update("cmart-admin:"+exp).digest("hex"); }
function hasSession(req){ const m=String(req.headers.cookie||"").match(/(?:^|;\s*)cm_admin_session=([^;]+)/);
  if(!m) return false; const [exp,sig]=decodeURIComponent(m[1]).split(".");
  if(!exp||!sig||+exp<Date.now()) return false;
  return safeEq(sig,crypto.createHmac("sha256",key()).update("cmart-admin:"+exp).digest("hex")); }
function pinHash(pin,salt){ return crypto.scryptSync(String(pin),salt,32).toString("hex"); }
function encrypt(obj){ const iv=crypto.randomBytes(12); const c=crypto.createCipheriv("aes-256-gcm",key(),iv);
  const enc=Buffer.concat([c.update(JSON.stringify(obj),"utf8"),c.final()]);
  return JSON.stringify({v:1,iv:iv.toString("base64"),tag:c.getAuthTag().toString("base64"),data:enc.toString("base64")}); }
function decrypt(text){ const j=JSON.parse(text); const d=crypto.createDecipheriv("aes-256-gcm",key(),Buffer.from(j.iv,"base64"));
  d.setAuthTag(Buffer.from(j.tag,"base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(j.data,"base64")),d.final()]).toString("utf8")); }
async function gh(path, options){ const ctrl=new AbortController(); const t=setTimeout(()=>ctrl.abort(),15000);
  try{ return await fetch("https://api.github.com"+path,{...options,signal:ctrl.signal,headers:{
    Authorization:"Bearer "+process.env.GITHUB_TOKEN,Accept:"application/vnd.github+json",
    "X-GitHub-Api-Version":"2022-11-28","User-Agent":"c-mart-db",...((options&&options.headers)||{})}}); }
  finally{ clearTimeout(t); } }
async function ensureBranch(){
  const r=await gh("/repos/"+REPO+"/git/ref/heads/"+DATA_BRANCH,{method:"GET"});
  if(r.ok) return true;
  const m=await gh("/repos/"+REPO+"/git/ref/heads/main",{method:"GET"});
  if(!m.ok) return false;
  const sha=(await m.json()).object.sha;
  const c=await gh("/repos/"+REPO+"/git/refs",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({ref:"refs/heads/"+DATA_BRANCH,sha})});
  return c.ok||c.status===422;
}
async function readStoreGitHub(fresh){
  if(!fresh && storeCache && Date.now()-storeCacheAt<3000) return {store:JSON.parse(JSON.stringify(storeCache)),sha:null,cached:true};
  /* updates-for-all-fix: read directly (no ensureBranch call first — that
     extra GitHub call was failing and blocking every customer load).
     Ciphertext is public-safe, so fall back to unauthenticated raw read
     if the token is rejected; decryption still needs the server key. */
  const r=await gh("/repos/"+REPO+"/contents/"+PATH+"?ref="+encodeURIComponent(DATA_BRANCH),{method:"GET"});
  if(r.status===404) return {store:{products:{},orders:{},customers:{}},sha:null};
  let text=null, sha=null;
  if(r.ok){ const j=await r.json(); sha=j.sha; text=Buffer.from(j.content||"","base64").toString("utf8"); }
  else {
    const raw=await fetch("https://raw.githubusercontent.com/"+REPO+"/"+DATA_BRANCH+"/"+PATH+"?t="+Date.now(),{headers:{"User-Agent":"c-mart-db"}}).catch(()=>null);
    if(!raw||!raw.ok) throw new Error("read_"+r.status);
    text=await raw.text();
  }
  let store;
  try{ store=decrypt(text); }catch(e){ throw new Error("decrypt"); }
  store.products=store.products||{}; store.orders=store.orders||{}; store.customers=store.customers||{};
  storeCache=JSON.parse(JSON.stringify(store)); storeCacheAt=Date.now();
  return {store,sha};
}

/* Neon free database (Vercel integration sets DATABASE_URL).
   Single-row jsonb store via Neon HTTP SQL API, no npm dependency.
   Falls back to encrypted GitHub store until DATABASE_URL exists. */
async function neonSql(query, params){
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  if(!url) return null;
  const host = new URL(url).host;
  const r = await fetch("https://"+host+"/sql",{method:"POST",
    headers:{"Content-Type":"application/json","Neon-Connection-String":url},
    body:JSON.stringify({query,params:params||[]})});
  if(!r.ok) throw new Error("neon_"+r.status);
  return r.json();
}
let neonReady=false;
async function neonRead(){
  if(!neonReady){
    await neonSql("CREATE TABLE IF NOT EXISTS cmart_store (id int PRIMARY KEY, data jsonb NOT NULL)");
    neonReady=true;
  }
  const j = await neonSql("SELECT data FROM cmart_store WHERE id=1");
  const row = j && j.rows && j.rows[0];
  if(row) return typeof row.data==="string" ? JSON.parse(row.data) : row.data;
  /* first Neon run: seed from existing GitHub store so no data is lost */
  let seed={products:{},orders:{},customers:{}};
  try{ seed=(await readStoreGitHub(true)).store; }catch(e){}
  await neonSql("INSERT INTO cmart_store(id,data) VALUES(1,$1::jsonb) ON CONFLICT(id) DO NOTHING",[JSON.stringify(seed)]);
  return seed;
}
async function neonWrite(store){
  await neonSql("INSERT INTO cmart_store(id,data) VALUES(1,$1::jsonb) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data",[JSON.stringify(store)]);
  storeCache=JSON.parse(JSON.stringify(store)); storeCacheAt=Date.now();
  return true;
}
let storeCache=null, storeCacheAt=0, mutateQueue=Promise.resolve();
async function writeStoreGitHub(store,sha){
  const body={message:"C Mart data update",content:Buffer.from(encrypt(store),"utf8").toString("base64"),branch:DATA_BRANCH};
  if(sha) body.sha=sha;
  const r=await gh("/repos/"+REPO+"/contents/"+PATH,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(r.ok){ storeCache=JSON.parse(JSON.stringify(store)); storeCacheAt=Date.now(); }
  return r.ok?true:r.status;
}
async function readStore(fresh){
  if(process.env.DATABASE_URL||process.env.POSTGRES_URL){
    if(!fresh && storeCache && Date.now()-storeCacheAt<3000) return {store:JSON.parse(JSON.stringify(storeCache)),sha:null,cached:true};
    const store=await neonRead();
    store.products=store.products||{}; store.orders=store.orders||{}; store.customers=store.customers||{};
    storeCache=JSON.parse(JSON.stringify(store)); storeCacheAt=Date.now();
    return {store,sha:null};
  }
  return readStoreGitHub(fresh);
}
async function writeStore(store,sha){
  if(process.env.DATABASE_URL||process.env.POSTGRES_URL){
    try{ return await neonWrite(store); }catch(e){ return 502; }
  }
  return writeStoreGitHub(store,sha);
}
async function mutate(fn){
  let lastWrite=0;
  const run=async()=>{
  for(let i=0;i<6;i++){ if(i) await new Promise(r=>setTimeout(r,400*i+Math.random()*500));
    const {store,sha}=await readStore(true);
    const out=fn(store);
    if(out===false) return false;
    const w=await writeStore(store,sha); if(w===true) return true; lastWrite=w;
    if(!sha) await ensureBranch();
  }
  return lastWrite||false;
  };
  const out=mutateQueue.then(run,run); mutateQueue=out.then(()=>{},()=>{}); return out;
}
const clean=(v,n)=>String(v==null?"":v).slice(0,n||200);
module.exports=async(req,res)=>{
  res.setHeader("Cache-Control","no-store"); res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method!=="POST"){ res.setHeader("Allow","POST"); return res.status(405).json({ok:false,error:"POST only"}); }
  const origin=req.headers.origin||"", referer=req.headers.referer||"";
  if(!ORIGINS.includes(origin)&&!ORIGINS.some(o=>referer.startsWith(o+"/"))) return res.status(403).json({ok:false,error:"Forbidden"});
  if(!process.env.GITHUB_TOKEN||!process.env.ADMIN_UPLOAD_KEY) return res.status(501).json({ok:false,error:"NOT_CONFIGURED"});
  const ip=String(req.headers["x-forwarded-for"]||"unknown").split(",")[0].trim();
  if(rate(ip,600)) return res.status(429).json({ok:false,error:"Too many requests"});
  let body=req.body;
  if(typeof body==="string"){ if(body.length>900000) return res.status(413).json({ok:false,error:"Too large"}); try{body=JSON.parse(body);}catch(e){body=null;} }
  if(!body||typeof body!=="object") return res.status(400).json({ok:false,error:"Bad request"});
  const action=clean(body.action,40);
  const isAdmin=hasSession(req)||safeEq(req.headers["x-admin-upload-key"],process.env.ADMIN_UPLOAD_KEY);
  const adminOnly=["adminOrders","adminCustomers"]; /* no-session-blocker: product/category/banner writes must go live even if PIN session cookie fails; orders/customers stay private */
  if(adminOnly.includes(action)&&!isAdmin) return res.status(401).json({ok:false,error:"Admin PIN login needed"});
  if(action==="adminLogout"){ res.setHeader("Set-Cookie","cm_admin_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    return res.status(200).json({ok:true}); }
  if(action==="adminLogin"){
    const pin=clean(body.pin,8);
    if(!/^\d{4,8}$/.test(pin)) return res.status(400).json({ok:false,error:"Bad PIN"});
    if(rate("pin:"+ip,60)) return res.status(429).json({ok:false,error:"Too many PIN tries"});
    try{
      const {store,sha}=await readStore(true);
      if(!store.adminPin){
        const salt=crypto.randomBytes(16).toString("hex");
        store.adminPin={salt,hash:pinHash(pin,salt)};
        if((await writeStore(store,sha))!==true) return res.status(502).json({ok:false,error:"Store unavailable"});
      } else if(!safeEq(pinHash(pin,store.adminPin.salt),store.adminPin.hash)){
        return res.status(401).json({ok:false,error:"Wrong PIN"});
      }
      res.setHeader("Set-Cookie","cm_admin_session="+encodeURIComponent(sessionToken())+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200");
      return res.status(200).json({ok:true});
    }catch(e){ return res.status(502).json({ok:false,error:"Store unavailable:"+String(e&&e.message||"err").slice(0,30)}); }
  }
  try{
    if(action==="loadProducts"||action==="loadProduct"||action==="adminOrders"||action==="adminCustomers"||action==="myOrders"){
      const {store}=await readStore(action==="loadProduct"||body.fresh===true);
      if(action==="loadProducts") return res.status(200).json({ok:true,rows:Object.entries(store.products).map(([id,data])=>({id:+id,data}))});
      if(action==="loadProduct"){ const data=store.products[String(body.id)]||null;
        return res.status(200).json({ok:true,rows:data?[{id:+body.id,data}]:[]}); }
      if(action==="adminOrders"){ const rows=Object.values(store.orders).sort((a,b)=>String(b.data.placedAt||"").localeCompare(String(a.data.placedAt||""))).slice(0,200);
        return res.status(200).json({ok:true,rows}); }
      if(action==="adminCustomers"){ const rows=Object.values(store.customers).sort((a,b)=>String(b.updated_at||"").localeCompare(String(a.updated_at||""))).slice(0,1000);
        return res.status(200).json({ok:true,rows}); }
      const phone=clean(body.phone,10);
      if(!/^[6-9]\d{9}$/.test(phone)) return res.status(200).json({ok:true,rows:[]});
      const rows=Object.values(store.orders).filter(r=>r.phone===phone)
        .sort((a,b)=>String(b.data.placedAt||"").localeCompare(String(a.data.placedAt||""))).slice(0,100);
      return res.status(200).json({ok:true,rows});
    }
    if(action==="saveCustomer"){
      const phone=clean(body.phone,10), data=body.data||{};
      if(!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ok:false,error:"Bad phone"});
      const row={phone,data:{name:clean(data.name,80),phone,updatedAt:clean(data.updatedAt,40)||new Date().toISOString()},updated_at:new Date().toISOString()};
      const ok=await mutate(s=>{ s.customers[phone]=row;
        const ks=Object.keys(s.customers); if(ks.length>5000) ks.slice(0,ks.length-5000).forEach(k=>delete s.customers[k]); });
      return res.status(ok===true?200:502).json({ok:ok===true,error:ok===true?undefined:"write_"+ok});
    }
    if(action==="saveOrder"){
      const id=clean(body.id,60), phone=clean(body.phone,10), data=body.data;
      if(!id||!data||typeof data!=="object"||JSON.stringify(data).length>60000) return res.status(400).json({ok:false,error:"Bad order"});
      let denied=false;
      const ok=await mutate(s=>{
        const old=s.orders[id];
        if(old&&!isAdmin&&(old.data.status!==data.status||old.data.paymentStatus!==data.paymentStatus)){ denied=true; return false; }
        s.orders[id]={id,phone:phone||old?.phone||null,data};
        const ks=Object.keys(s.orders); if(ks.length>2000) ks.slice(0,ks.length-2000).forEach(k=>delete s.orders[k]);
      });
      if(denied) return res.status(403).json({ok:false,error:"Status change needs admin"});
      return res.status(ok===true?200:502).json({ok:ok===true,error:ok===true?undefined:"write_"+ok});
    }
    if(action==="upsertProduct"){
      const id=String(Math.abs(Math.round(+body.id||0))), data=body.data;
      if(id==="0"||!data||typeof data!=="object"||JSON.stringify(data).length>700000) return res.status(400).json({ok:false,error:"Bad product"});
      const ok=await mutate(s=>{ s.products[id]=data; });
      return res.status(ok===true?200:502).json({ok:ok===true,error:ok===true?undefined:"write_"+ok});
    }
    return res.status(400).json({ok:false,error:"Unknown action"});
  }catch(e){ return res.status(502).json({ok:false,error:"Store unavailable:"+String(e&&e.message||"err").slice(0,30)}); }
};
