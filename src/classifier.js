export const VERSION = "0.5";
const areas = {
 juridico: ["abogad[oa]s?", "juridic[oa]s?", "asesoria legal", "servicios legales", "informe en derecho", "litigios?", "patrocinio", "defensa judicial", "estudios? de titulos", "derecho civil", "derecho penal", "derecho administrativo", "derecho ambiental", "derecho municipal", "derecho sanitario", "derecho de familia", "propiedad intelectual", "libre competencia", "sumarios? administrativos?", "contratacion publica", "asesoria migratoria", "regularizacion de propiedades", "defensa de causas", "representacion judicial", "representacion legal", "asesoria en derecho", "consultoria juridica", "consultoria legal", "servicios profesionales de abogado", "estudio de titulos", "propiedad industrial", "patentabilidad", "patentes de invencion", "escrituras publicas", "regularizacion dominial", "saneamiento de titulos", "derecho inmobiliario", "derecho urbanistico", "derecho procesal", "derecho del consumidor", "derecho educacional", "derecho migratorio", "asesoria previsional", "procedimientos disciplinarios", "investigaciones sumarias"],
 corporativo: ["asesoria societaria", "gobierno corporativo", "asesoria contractual", "revision de contratos", "due diligence", "derecho comercial", "redaccion de contratos", "elaboracion de contratos", "asesoria corporativa", "asesoria comercial", "reorganizacion societaria", "transferencia tecnologica", "licenciamiento de propiedad intelectual"],
 laboral: ["ley karin", "asesoria laboral", "derecho laboral", "acoso laboral", "investigacion laboral", "negociacion colectiva", "desvinculaciones", "relaciones laborales", "investigacion de acoso", "investigaciones internas", "tutela laboral", "defensa laboral"],
 tributario: ["asesoria tributaria", "planificacion tributaria", "auditoria tributaria", "derecho tributario", "asesoria fiscal", "cumplimiento tributario", "recuperacion tributaria", "regularizacion tributaria"],
 compliance: ["compliance", "prevencion de delitos", "20[.]?393", "21[.]?595", "probidad", "control interno", "gestion de riesgos", "canal de denuncias", "modelo de prevencion", "delitos economicos", "gobernanza", "auditoria de procesos", "auditoria de gestion", "auditoria municipal", "conflictos de intereses", "debida diligencia"],
 datos: ["proteccion de datos", "datos personales", "21[.]?719", "dpo", "iso 27701", "privacidad", "delegado de proteccion de datos", "gobernanza de datos", "tratamiento de datos personales", "evaluacion de impacto"],
 ciberseguridad: ["ciberseguridad", "ciber seguridad", "seguridad informatica", "seguridad de la informacion", "21[.]?663", "iso 27001", "iso/iec 27001", "nist", "cis controls", "pentest(?:ing)?", "auditoria de ciberseguridad"],
 cobranza: ["cobranzas?", "recuperacion de deudas?", "cartera morosa", "cobro judicial", "cobro extrajudicial", "facturas impagas", "cobranza prejudicial", "recuperacion de ingresos", "recuperacion de cartera", "cobro de deudas", "cobro de obligaciones", "cobro de pesos"],
 infraestructura: ["concesiones?", "gestion contractual", "controversias contractuales", "claims", "contratos mop", "ppp", "equilibrio economico", "epcm", "epc", "asesoria a la inspeccion fiscal", "administracion de contratos", "gestion de contratos", "controversias de construccion"],
 tecnologia: ["legaltech", "legal tech", "inteligencia artificial", "automatizacion de procesos", "transformacion digital", "gestion documental", "gobernanza digital", "investigacion juridica", "inteligencia juridica", "automatizacion juridica"],
 capacitacion: ["capacitacion juridica", "capacitacion legal", "capacitacion laboral", "capacitacion tributaria", "relatoria juridica", "relatoria legal", "capacitacion en derecho", "capacitacion en probidad", "capacitacion en contratacion publica"]
};
export function normalize(value) { return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim(); }
const compiled = Object.entries(areas).map(([area, terms]) => [area, terms.map(term => [term, new RegExp("(^|[^a-z0-9])(?:"+term+")($|[^a-z0-9])")])]);
export function classify(value, productCodes = []) {
 const text = normalize(value), categories = [], matches = [];
 // SERVIU PPP is often Pavimentación Participativa, not public-private partnership.
 const pavementPPP = /\b(?:ppp\s*(?:n[°ºo]?\s*)?\d+|\d+\s*(?:°|º)?\s*llamado\s+ppp|cons(?:ult)?\s+social?\s+ppp)\b/.test(text) && !/concesion|asociacion publico privada|gestion contractual|contrato mop/.test(text);
 if (/^(?:adquisicion|compra|suministro|arriendo)\s+(?:de\s+)?(?:camionetas?|vehiculos?|automoviles?|neumaticos?|combustibles?|insumos medicos|materiales de construccion)\b/.test(text) && !/asesoria|consultoria|auditoria|servicios legales/.test(text)) return {categories,matches,score:0};
 let score = 0;
 // UNSPSC family 8012: legal services; use only structured product fields.
 if (productCodes.some(code => /^8012\d{4}$/.test(String(code)))) {categories.push('juridico');matches.push({area:'juridico',word:'UNSPSC 8012'});score+=35;}
 for (const [area, terms] of compiled) {
  const found = terms.filter(([term,re]) => !(area==="infraestructura"&&term==="ppp"&&pavementPPP)&&re.test(text));
  if (!found.length) continue;
  if (!categories.includes(area)) categories.push(area);
  for (const [word] of found) matches.push({area,word});
  score += (["tecnologia","ciberseguridad","capacitacion"].includes(area)?15:35)+Math.min(found.length*5,20);
 }
 return {categories,matches,score:Math.min(score,100)};
}
