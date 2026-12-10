import {test} from "node:test";
import assert from "node:assert/strict";
import {classify} from "../src/classifier.js";
test("NIST false positives",()=>{for(const text of ["Suministro de materiales","Ministerio de Salud","Administración municipal"]) assert.equal(classify(text).categories.includes("ciberseguridad"),false);});
test("NIST exact",()=>assert.ok(classify("Implementación NIST").categories.includes("ciberseguridad")));
test("Legal variants",()=>assert.ok(classify("Asesoría jurídica y abogados").categories.includes("juridico")));
