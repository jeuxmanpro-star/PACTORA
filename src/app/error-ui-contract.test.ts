import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const globalError=readFileSync(new URL("./global-error.tsx",import.meta.url),"utf8");
const routeError=readFileSync(new URL("./error.tsx",import.meta.url),"utf8");
const organizationError=readFileSync(new URL("./app/[organizationId]/error.tsx",import.meta.url),"utf8");
const styles=readFileSync(new URL("./globals.css",import.meta.url),"utf8");
const loading=readFileSync(new URL("./loading.tsx",import.meta.url),"utf8");
const notFound=readFileSync(new URL("./not-found.tsx",import.meta.url),"utf8");
const recoveryStyles=readFileSync(new URL("./recovery-ui.css",import.meta.url),"utf8");
describe("écrans de récupération PACTORA",()=>{
 it("respecte l’identité violet-bleu officielle",()=>{
  for(const source of [globalError,routeError]) for(const token of ["#673de6","#4d38bd","#1747b9","PACTORA"]) expect(source).toContain(token);
  expect(styles).toContain("--workspace-accent: var(--pactora-indigo, #572bf2)");
  expect(styles).toContain("--workspace-accent: #a78bfa");
  expect(styles).toContain("var(--pactora-gradient");
  expect(organizationError).toContain("workspace-route-error-actions");

 });
 it("fournit des actions de récupération accessibles",()=>{
  for(const source of [globalError,routeError]) {expect(source).toContain('role="alert"');expect(source).toContain('aria-live="assertive"');expect(source).toContain("Réessayer");}
  expect(globalError).toContain('window.location.assign("/")');expect(routeError).toContain('href="/app"');
  expect(organizationError).toContain('aria-live="assertive"');
  expect(organizationError).toContain('href="/app"');
  expect(organizationError).toContain("error.digest");
 });
 it("habille le chargement et la page 404 dans le même système visuel",()=>{
  expect(loading).toContain('aria-busy="true"'); expect(loading).toContain("pactora-loading-panel");
  expect(notFound).toContain("pactora-not-found-card"); expect(notFound).toContain('href="/auth/sign-in"');
  expect(recoveryStyles).toContain('html[data-theme="dark"] .pactora-not-found');
  expect(recoveryStyles).toContain("@media(max-width:560px)");
 });
 it("ne révèle pas les détails internes de l’erreur",()=>{
  for(const source of [globalError,routeError,organizationError]) {expect(source).not.toContain("error.message");}
  expect(organizationError).toContain("error.digest");
 });
});
