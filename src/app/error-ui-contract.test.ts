import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const globalError=readFileSync(new URL("./global-error.tsx",import.meta.url),"utf8");
const routeError=readFileSync(new URL("./error.tsx",import.meta.url),"utf8");
describe("écrans de récupération PACTORA",()=>{
 it("respecte l’identité violet-bleu officielle",()=>{
  for(const source of [globalError,routeError]) for(const token of ["#673de6","#4d38bd","#1747b9","PACTORA"]) expect(source).toContain(token);
 });
 it("fournit des actions de récupération accessibles",()=>{
  for(const source of [globalError,routeError]) {expect(source).toContain('role="alert"');expect(source).toContain('aria-live="assertive"');expect(source).toContain("Réessayer");}
  expect(globalError).toContain('window.location.assign("/")');expect(routeError).toContain('href="/app"');
 });
 it("ne révèle pas les détails internes de l’erreur",()=>{
  for(const source of [globalError,routeError]) {expect(source).not.toContain("error.message");expect(source).toContain("error.digest");}
 });
});
