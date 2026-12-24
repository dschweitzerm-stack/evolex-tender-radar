import {test} from "node:test";
import assert from "node:assert/strict";
import {classify} from "../src/classifier.js";
import {classifyRecord,isFutureClosing,normalizeAgileState} from "../src/worker.js";
test("legal specialty variants and no amount threshold",()=>{
 for(const name of ["Defensa de causas municipales","Representación judicial","Consultoría de propiedad industrial","Regularización dominial","Investigación de acoso laboral","Cobranzas prejudiciales","Gobernanza digital","Auditoría municipal","Asesoría a la inspección fiscal"]) assert.ok(classify(name).score>0,name);
});
test("legal UNSPSC is detected in structured product codes",()=>assert.ok(classifyRecord({Items:{Listado:[{CodigoProducto:80121502}]}},"Servicios profesionales").categories.includes("juridico")));
test("irrelevant procurement excluded",()=>{for(const name of ["Adquisición de vehículos para unidad jurídica","Compra de neumáticos","Ministerio de Salud"]) assert.equal(classify(name).score,0)});
test("Compra Agil state mapping does not conflate numeric ids",()=>{assert.equal(normalizeAgileState('publicada'),'5');assert.equal(normalizeAgileState('desierta'),'desierta');assert.equal(normalizeAgileState('5'),'pendiente_verificacion');assert.equal(normalizeAgileState(undefined),'pendiente_verificacion')});
test("future closing uses Chile time for unzoned official dates",()=>{const now=new Date("2026-12-24T12:00:00Z");assert.equal(isFutureClosing("2026-12-24T08:59:59",now),false);assert.equal(isFutureClosing("2026-12-24 09:01",now),true);assert.equal(isFutureClosing("2026-12-24T12:00:00Z",now),false);assert.equal(isFutureClosing("2026-12-24T12:01:00Z",now),true);assert.equal(isFutureClosing(null,now),false);assert.equal(isFutureClosing("unknown",now),false)});

test("observed real radar titles: legal and SERVIU paving not PPP concession",()=>{assert.ok(classify("CONTRATACION DE SERVICIOS DE ASESORÍA LEGAL ESPECIALIZADA DE APOYO A LA UNIDAD JURÍDICA Y PARA LA DEFENSA DE CAUSAS DE LA MUNICIPALIDAD DE CHOLCHOL 2027").categories.includes("juridico"));assert.ok(classify("CONSULTORIA PROPIEDAD INTELECTUAL E INDUSTRIAL").categories.includes("juridico"));assert.equal(classify("PPP 35 Llamado LP18 San Pedro de la Paz").score,0);assert.equal(classify("CONS SOCIAL PPP PROVINCIA DE ARAUCO LP 1 CUR-CAÑT").score,0);assert.ok(classify("Asesoría concesiones PPP").categories.includes("infraestructura"));});
