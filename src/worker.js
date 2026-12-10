import { classify, VERSION } from "./classifier.js";
async function scan(env) {
 const run = await env.DB.prepare("INSERT INTO scan_runs (source,status) VALUES ('ChileCompra','running')").run();
 const runId = run.meta.last_row_id;
 let received=0, processed=0, relevant=0;
 try {
  if (!env.CHILECOMPRA_API_TICKET) throw new Error("Missing ticket");
  const url = new URL("https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json");
  url.searchParams.set("estado","activas");
  url.searchParams.set("ticket",env.CHILECOMPRA_API_TICKET);
  const response=await fetch(url);
  if(!response.ok) throw new Error("API HTTP "+response.status);
  const data=await response.json();
  if(!Array.isArray(data.Listado)||!data.Listado.length) throw new Error("Invalid or empty list");
  received=data.Listado.length;
  const active=new Set(), statements=[];
  for(const item of data.Listado){
   processed++;
   const id=item.CodigoExterno;
   if(!id) continue;
   active.add(id);
   const result=classify((item.Nombre||"")+" "+(item.Descripcion||""));
   if(!result.score) continue;
   relevant++;
   statements.push(env.DB.prepare(`INSERT INTO tenders (id,title,description,status,closing_at,category,relevance_score,official_url,raw_json,last_seen)
   VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
   ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=COALESCE(excluded.description,tenders.description),status=excluded.status,closing_at=COALESCE(excluded.closing_at,tenders.closing_at),category=excluded.category,relevance_score=excluded.relevance_score,official_url=excluded.official_url,raw_json=json_patch(COALESCE(tenders.raw_json,'{}'),excluded.raw_json),last_seen=CURRENT_TIMESTAMP`).bind(id,item.Nombre||"",item.Descripcion||null,String(item.CodigoEstado??""),item.FechaCierre||null,result.categories.join(", "),result.score,"https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion="+encodeURIComponent(id),JSON.stringify({...item,evolex_matches:result.matches,classifier_version:VERSION})));
  }
  for(let i=0;i<statements.length;i+=50) await env.DB.batch(statements.slice(i,i+50));
  await env.DB.prepare("UPDATE tenders SET relevance_score=0, category='' WHERE status='5' AND relevance_score>0 AND category LIKE '%ciberseguridad%' AND (title IS NULL OR title='')").run();
  // Enrich a bounded number of candidates per scheduled run, rotating by last detail attempt.
  const candidates=await env.DB.prepare("SELECT id,raw_json FROM tenders WHERE source='ChileCompra' AND status='5' AND relevance_score>0 ORDER BY COALESCE(json_extract(raw_json,'$.evolex_detail_checked_at'),'') ASC, relevance_score DESC LIMIT 12").all();
  for(const row of candidates.results||[]){
   let previous={};try{previous=JSON.parse(row.raw_json||"{}")}catch{}
   try{
    const detailUrl=new URL("https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json");
    detailUrl.searchParams.set("codigo",row.id);detailUrl.searchParams.set("ticket",env.CHILECOMPRA_API_TICKET);
    const res=await fetch(detailUrl,{signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw new Error("detail HTTP");
    const payload=await res.json();const item=payload.Listado?.[0];
    if(!item||item.CodigoExterno!==row.id)throw new Error("invalid detail");
    const merged={...previous,...item,evolex_detail_checked_at:new Date().toISOString(),evolex_detail_error:false};
    const c=classify((item.Nombre||"")+" "+(item.Descripcion||""));
    await env.DB.prepare("UPDATE tenders SET description=COALESCE(?,description),closing_at=COALESCE(?,closing_at),status=?,category=?,relevance_score=?,raw_json=? WHERE id=?").bind(item.Descripcion??null,item.Fechas?.FechaCierre??item.FechaCierre??null,String(item.CodigoEstado??"pendiente_verificacion"),c.categories.join(", "),c.score,JSON.stringify(merged),row.id).run();
   }catch{await env.DB.prepare("UPDATE tenders SET raw_json=? WHERE id=?").bind(JSON.stringify({...previous,evolex_detail_checked_at:new Date().toISOString(),evolex_detail_error:true}),row.id).run();}
  }
  const old=await env.DB.prepare("SELECT id,title,description FROM tenders WHERE source='ChileCompra' AND procurement_type='Licitacion'").all();
  const updates=[];
  for(const item of old.results||[]){
   const result=classify(item.title+" "+(item.description||""));
   updates.push(env.DB.prepare("UPDATE tenders SET category=?, relevance_score=?, status=CASE WHEN ?=1 THEN status ELSE 'pendiente_verificacion' END WHERE id=?").bind(result.categories.join(", "),result.score,active.has(item.id)?1:0,item.id));
  }
  for(let i=0;i<updates.length;i+=50) await env.DB.batch(updates.slice(i,i+50));
  const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM tenders WHERE status='5' AND relevance_score>0").first(); relevant=count.n;
  await env.DB.prepare("UPDATE scan_runs SET finished_at=CURRENT_TIMESTAMP,status='success',total_received=?,total_processed=?,relevant_tenders=? WHERE id=?").bind(received,processed,relevant,runId).run();
 }catch(error){
  const message=String(error.message||"Error").split(env.CHILECOMPRA_API_TICKET||"[none]").join("[redacted]").replace(/https?:\/\/\S+/g,"[URL omitted]").slice(0,300);
  await env.DB.prepare("UPDATE scan_runs SET finished_at=CURRENT_TIMESTAMP,status='error',total_received=?,total_processed=?,error_message=? WHERE id=?").bind(received,processed,message,runId).run();
  throw new Error(message);
 }
}
async function scanAgile(env){
 const run=await env.DB.prepare("INSERT INTO scan_runs (source,status) VALUES ('CompraAgil','running')").run();
 const id=run.meta.last_row_id;let received=0,relevant=0,complete=false;
 try{
  for(let page=1;page<=10;page++){
   const url=new URL("https://api2.mercadopublico.cl/v2/compra-agil");
   url.searchParams.set("ttl_cambio_ms","7200000");url.searchParams.set("tamano_pagina","50");url.searchParams.set("numero_pagina",String(page));
   const res=await fetch(url,{headers:{ticket:env.CHILECOMPRA_API_TICKET},signal:AbortSignal.timeout(40000)});
   if(!res.ok)throw Error("Compra Agil HTTP "+res.status);
   const data=await res.json();if(data.success!=="OK"||!Array.isArray(data.payload?.items))throw Error("Invalid Compra Agil response");
   const writes=[];
   for(const x of data.payload.items){
    received++;if(!x.codigo)continue;
    const c=classify((x.nombre||"")+" "+(x.descripcion||""));
    const state=x.estado?.codigo==="publicada"?"5":String(x.estado?.codigo||"pendiente_verificacion");
    if(c.score&&state==="5")relevant++;
    writes.push(env.DB.prepare(`INSERT INTO tenders (id,title,description,status,closing_at,category,relevance_score,official_url,raw_json,last_seen,source,procurement_type) VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,'CompraAgil','Compra Agil') ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=COALESCE(excluded.description,tenders.description),status=excluded.status,closing_at=excluded.closing_at,category=excluded.category,relevance_score=excluded.relevance_score,raw_json=excluded.raw_json,last_seen=CURRENT_TIMESTAMP`).bind(x.codigo,x.nombre||"",x.descripcion??null,state,x.fechas?.fecha_cierre??null,c.categories.join(", "),c.score,"https://www.mercadopublico.cl/",JSON.stringify(x)));
   }
   if(writes.length)await env.DB.batch(writes);
   if(page>=Number(data.payload.paginacion?.total_paginas??Infinity)||data.payload.items.length<50){complete=true;break;}
  }
  await env.DB.prepare("UPDATE scan_runs SET finished_at=CURRENT_TIMESTAMP,status=?,total_received=?,total_processed=?,relevant_tenders=? WHERE id=?").bind(complete?"success":"partial",received,received,relevant,id).run();
 }catch(e){await env.DB.prepare("UPDATE scan_runs SET finished_at=CURRENT_TIMESTAMP,status='error',total_received=?,total_processed=?,error_message=? WHERE id=?").bind(received,received,"Compra Agil request or storage failed",id).run();}
}
export default {
 async scheduled(event,env,ctx){ctx.waitUntil(Promise.allSettled([scan(env),scanAgile(env)]));},
 async fetch(request,env){
  if(request.method!=="GET") return new Response("Method not allowed",{status:405});
  const path=new URL(request.url).pathname;
  if(env.RADAR_ACCESS_TOKEN && path!=="/" && path!=="/health"){
   const expected="Basic "+btoa("evolex:"+env.RADAR_ACCESS_TOKEN);
   if(request.headers.get("Authorization")!==expected) return new Response("Acceso privado",{status:401,headers:{"WWW-Authenticate":'Basic realm="EVOLEX"',"Cache-Control":"no-store"}});
  }
  try {await env.DB.prepare("SELECT 1").first();
  if(new URL(request.url).pathname==="/health"){
   const last=await env.DB.prepare("SELECT id,started_at,finished_at,status,total_received,total_processed,relevant_tenders FROM scan_runs WHERE source='ChileCompra' ORDER BY id DESC LIMIT 1").first(); const agile=await env.DB.prepare("SELECT id,started_at,finished_at,status,total_received,total_processed,relevant_tenders FROM scan_runs WHERE source='CompraAgil' ORDER BY id DESC LIMIT 1").first();
   const categories=await env.DB.prepare("SELECT category,COUNT(*) AS cantidad FROM tenders WHERE relevance_score>0 AND status='5' GROUP BY category ORDER BY cantidad DESC").all();
   const rows=await env.DB.prepare("SELECT title,description FROM tenders WHERE status='5' AND relevance_score>0 AND category LIKE '%ciberseguridad%'").all();
   const stillRelevant=(rows.results||[]).filter(r=>classify(r.title+" "+(r.description||"")).categories.includes("ciberseguridad")).length;
   return Response.json({version:VERSION,last_scan:last,agile_scan:agile,active_relevant_categories:categories.results,cyber_audit:{stored:(rows.results||[]).length,confirmed_by_current_classifier:stillRelevant,stale_or_misclassified:(rows.results||[]).length-stillRelevant}},{headers:{"Cache-Control":"no-store"}});
  }
  if(new URL(request.url).pathname==="/dashboard" || new URL(request.url).pathname==="/api/opportunities"){
   const rows=await env.DB.prepare("SELECT id,title,description,closing_at,official_url,raw_json,procurement_type FROM tenders WHERE status='5'").all();
   const opportunities=(rows.results||[]).map(r=>{const c=classify(r.title+" "+(r.description||""));let raw={};try{raw=JSON.parse(r.raw_json||"{}")}catch{};return {id:r.id,type:r.procurement_type,title:r.title,detail_verified:Boolean(raw.evolex_detail_checked_at&&!raw.evolex_detail_error),closing_at:r.closing_at,official_url:r.official_url,categories:c.categories,score:c.score,budget:raw.MontoEstimado??raw.montos?.monto_disponible??null,buyer:raw.Comprador?.NombreOrganismo??raw.institucion?.organismo_comprador??null};}).filter(r=>r.score>0).sort((a,b)=>b.score-a.score);
   if(new URL(request.url).pathname==="/api/opportunities") return Response.json({coverage:"Licitaciones y Compra Agil incremental (hasta 10 paginas por ciclo; verificar cobertura en health)",generated_at:new Date().toISOString(),opportunities},{headers:{"Cache-Control":"no-store"}});
   const esc=v=>String(v??"No informado").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
   const html='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EVOLEX Tender Intelligence</title><style>body{font:16px system-ui;background:#f4f6f9;color:#152b45;margin:24px}h1{color:#173451}input{padding:12px;width:90%;max-width:600px}article{background:white;padding:18px;margin:12px 0;border-left:4px solid #b79b61;border-radius:8px}a{color:#174c80}small{color:#526478}</style><h1>EVOLEX | Tender Intelligence</h1><p>'+opportunities.length+' oportunidades preliminares · Licitaciones y Compra Ágil · verificar vigencia en fuente oficial</p><input id="q" placeholder="Filtrar por título, categoría o código"><main>'+opportunities.map(r=>'<article><small>'+esc(r.id)+' · '+esc(r.type)+' · '+esc(r.categories.join(", "))+' · Afinidad '+r.score+'/100</small><h3>'+esc(r.title)+'</h3><p>Cierre: '+esc(r.closing_at)+' | Presupuesto: '+esc(r.budget)+' | Organismo: '+esc(r.buyer)+'</p><a href="'+esc(r.official_url)+'">Ficha oficial</a></article>').join("")+'</main><script>document.getElementById("q").addEventListener("input",e=>{for(const a of document.querySelectorAll("article"))a.hidden=!a.textContent.toLowerCase().includes(e.target.value.toLowerCase())})</script></html>';
   return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  }
  return Response.json({proyecto:"EVOLEX Tender Intelligence",version:VERSION,base_de_datos:"conectada",ticket_configurado:Boolean(env.CHILECOMPRA_API_TICKET),modo:"extraccion programada"});}
  catch{return Response.json({ok:false,error:"Revisar binding DB"},{status:500});}
 }
};
