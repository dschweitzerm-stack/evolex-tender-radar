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
   ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,status=excluded.status,closing_at=excluded.closing_at,category=excluded.category,relevance_score=excluded.relevance_score,official_url=excluded.official_url,raw_json=excluded.raw_json,last_seen=CURRENT_TIMESTAMP`).bind(id,item.Nombre||"",item.Descripcion||null,String(item.CodigoEstado??""),item.FechaCierre||null,result.categories.join(", "),result.score,"https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion="+encodeURIComponent(id),JSON.stringify({...item,evolex_matches:result.matches,classifier_version:VERSION})));
  }
  for(let i=0;i<statements.length;i+=50) await env.DB.batch(statements.slice(i,i+50));
  const old=await env.DB.prepare("SELECT id,title,description FROM tenders WHERE source='ChileCompra' AND procurement_type='Licitacion'").all();
  const updates=[];
  for(const item of old.results||[]){
   const result=classify(item.title+" "+(item.description||""));
   updates.push(env.DB.prepare("UPDATE tenders SET category=?, relevance_score=?, status=CASE WHEN ?=1 THEN status ELSE 'pendiente_verificacion' END WHERE id=?").bind(result.categories.join(", "),result.score,active.has(item.id)?1:0,item.id));
  }
  for(let i=0;i<updates.length;i+=50) await env.DB.batch(updates.slice(i,i+50));
  await env.DB.prepare("UPDATE scan_runs SET finished_at=CURRENT_TIMESTAMP,status='success',total_received=?,total_processed=?,relevant_tenders=? WHERE id=?").bind(received,processed,relevant,runId).run();
 }catch(error){
  const message=String(error.message||"Error").split(env.CHILECOMPRA_API_TICKET||"[none]").join("[redacted]").replace(/https?:\/\/\S+/g,"[URL omitted]").slice(0,300);
  await env.DB.prepare("UPDATE scan_runs SET finished_at=CURRENT_TIMESTAMP,status='error',total_received=?,total_processed=?,error_message=? WHERE id=?").bind(received,processed,message,runId).run();
  throw new Error(message);
 }
}
export default {
 async scheduled(event,env,ctx){ctx.waitUntil(scan(env));},
 async fetch(request,env){
  try {await env.DB.prepare("SELECT 1").first();
  if(new URL(request.url).pathname==="/health"){
   const last=await env.DB.prepare("SELECT id,started_at,finished_at,status,total_received,total_processed,relevant_tenders FROM scan_runs ORDER BY id DESC LIMIT 1").first();
   const categories=await env.DB.prepare("SELECT category,COUNT(*) AS cantidad FROM tenders WHERE relevance_score>0 AND status='5' GROUP BY category ORDER BY cantidad DESC").all();
   const rows=await env.DB.prepare("SELECT title,description FROM tenders WHERE status='5' AND relevance_score>0 AND category LIKE '%ciberseguridad%'").all();
   const stillRelevant=(rows.results||[]).filter(r=>classify(r.title+" "+(r.description||"")).categories.includes("ciberseguridad")).length;
   return Response.json({version:VERSION,last_scan:last,active_relevant_categories:categories.results,cyber_audit:{stored:(rows.results||[]).length,confirmed_by_current_classifier:stillRelevant,stale_or_misclassified:(rows.results||[]).length-stillRelevant}},{headers:{"Cache-Control":"no-store"}});
  }
  return Response.json({proyecto:"EVOLEX Tender Intelligence",version:VERSION,base_de_datos:"conectada",ticket_configurado:Boolean(env.CHILECOMPRA_API_TICKET),modo:"extraccion programada"});}
  catch{return Response.json({ok:false,error:"Revisar binding DB"},{status:500});}
 }
};
