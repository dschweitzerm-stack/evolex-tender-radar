export const VERSION = "0.4";
const areas = {
 juridico: ["abogad[oa]s?", "juridic[oa]s?", "asesoria legal", "servicios legales", "informe en derecho", "litigios?", "patrocinio", "defensa judicial", "estudios? de titulos", "derecho civil", "derecho penal", "derecho administrativo", "derecho ambiental", "derecho municipal", "derecho sanitario", "derecho de familia", "propiedad intelectual", "libre competencia", "sumarios? administrativos?", "contratacion publica", "asesoria migratoria", "regularizacion de propiedades"],
 corporativo: ["asesoria societaria", "gobierno corporativo", "asesoria contractual", "revision de contratos", "due diligence", "derecho comercial"],
 laboral: ["ley karin", "asesoria laboral", "derecho laboral", "acoso laboral", "investigacion laboral", "negociacion colectiva", "desvinculaciones"],
 tributario: ["asesoria tributaria", "planificacion tributaria", "auditoria tributaria", "derecho tributario"],
 compliance: ["compliance", "prevencion de delitos", "20[.]?393", "21[.]?595", "probidad", "control interno", "gestion de riesgos", "canal de denuncias"],
 datos: ["proteccion de datos", "datos personales", "21[.]?719", "dpo", "iso 27701", "privacidad"],
 ciberseguridad: ["ciberseguridad", "ciber seguridad", "seguridad informatica", "seguridad de la informacion", "21[.]?663", "iso 27001", "iso/iec 27001", "nist", "cis controls", "pentest(?:ing)?", "auditoria de ciberseguridad"],
 cobranza: ["cobranzas?", "recuperacion de deudas?", "cartera morosa", "cobro judicial", "cobro extrajudicial", "facturas impagas"],
 infraestructura: ["concesiones?", "gestion contractual", "controversias contractuales", "claims", "contratos mop", "ppp", "equilibrio economico", "epcm"],
 tecnologia: ["legaltech", "legal tech", "inteligencia artificial", "automatizacion de procesos", "transformacion digital", "gestion documental"],
 capacitacion: ["capacitacion juridica", "capacitacion legal", "capacitacion laboral", "capacitacion tributaria", "relatoria juridica"]
};
export function normalize(value) { return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim(); }
const compiled = Object.entries(areas).map(([area, terms]) => [area, terms.map(term => [term, new RegExp("(^|[^a-z0-9])(?:"+term+")($|[^a-z0-9])")])]);
export function classify(value) {
 const text = normalize(value), categories = [], matches = [];
 if (/^(?:adquisicion|compra|suministro|arriendo)\s+(?:de\s+)?(?:camionetas?|vehiculos?|automoviles?|neumaticos?|combustibles?|insumos medicos|materiales de construccion)\b/.test(text) && !/asesoria|consultoria|auditoria|servicios legales/.test(text)) return {categories,matches,score:0};
 let score = 0;
 for (const [area, terms] of compiled) {
  const found = terms.filter(([,re]) => re.test(text));
  if (!found.length) continue;
  categories.push(area);
  for (const [word] of found) matches.push({area,word});
  score += (["tecnologia","ciberseguridad","capacitacion"].includes(area)?15:35)+Math.min(found.length*5,20);
 }
 return {categories,matches,score:Math.min(score,100)};
}
