import { describe, expect, it } from "vitest";
import { summarizePersonalFinance, filterPersonalEntries, personalFinanceCsv, parsePersonalAmount } from "./personal-finance-summary";
const entries = [
 {id:"1",entry_type:"income" as const,amount_minor:"10000",currency_code:"XOF",category:"Salaire",description:"",merchant:null,payment_method:"cash",occurred_on:"2027-01-01",created_at:""},
 {id:"2",entry_type:"expense" as const,amount_minor:"2500",currency_code:"XOF",category:"Alimentation",description:"",merchant:null,payment_method:"cash",occurred_on:"2027-01-31",created_at:""},
 {id:"3",entry_type:"expense" as const,amount_minor:"500",currency_code:"XOF",category:"Transport",description:"",merchant:null,payment_method:"cash",occurred_on:"2027-02-01",created_at:""},
 {id:"4",entry_type:"expense" as const,amount_minor:"99999",currency_code:"EUR",category:"Transport",description:"",merchant:null,payment_method:"cash",occurred_on:"2027-01-01",created_at:""},
];
describe("personal finance analysis",()=>{
 it("isolates currency and includes both month boundaries",()=>expect(filterPersonalEntries(entries,"XOF","2027-01").map(e=>e.id)).toEqual(["1","2"]));
 it("all periods includes all loaded entries in the selected currency",()=>expect(filterPersonalEntries(entries,"XOF","")).toHaveLength(3));
 it("computes income, spending, difference and category shares",()=>{
  const s=summarizePersonalFinance(filterPersonalEntries(entries,"XOF",""));
  expect([s.income,s.expense,s.balance]).toEqual([10000n,3000n,7000n]);
  expect(s.categories).toEqual([{category:"Alimentation",amount:2500n,count:1,percentage:83.33},{category:"Transport",amount:500n,count:1,percentage:16.66}]);
 });
 it("groups categories and orders by amount",()=>{
  const s=summarizePersonalFinance([...entries.filter(e=>e.currency_code==="XOF"),{...entries[2],amount_minor:"3000"}]);
  expect(s.categories[0]).toEqual({category:"Transport",amount:3500n,count:2,percentage:58.33});
 });
 it("retains exact totals beyond safe integer sums",()=>expect(summarizePersonalFinance(Array.from({length:20},()=>({...entries[0],amount_minor:"1000000000000000"}))).income).toBe(20000000000000000n));
 it("represents empty periods with zero totals and no categories",()=>expect(summarizePersonalFinance([])).toEqual({income:0n,expense:0n,balance:0n,categories:[],incomeCount:0,expenseCount:0}));
 it("keeps negative differences",()=>expect(summarizePersonalFinance([entries[1]]).balance).toBe(-2500n));
 it("exports only the selected period and currency with exact minor amounts",()=>{
  const csv=personalFinanceCsv(filterPersonalEntries(entries,"XOF","2027-01"));
  expect(csv.startsWith('\uFEFF"Date";')).toBe(true);expect(csv).toContain('"2500";"XOF"');expect(csv).not.toContain("99999");expect(csv).not.toContain("2027-02-01");
 });
 it("neutralizes spreadsheet formulas including leading whitespace and quotes multiline text",()=>{
  const csv=personalFinanceCsv([{...entries[0],category:" =1+1",description:'Une "note"\nligne',merchant:"@SUM(A1)"}]);
  expect(csv).toContain('"\' =1+1"');expect(csv).toContain('"\'@SUM(A1)"');expect(csv).toContain('"Une ""note""\nligne"');
 });
 it.each([["2500","XOF",2500n],["25,01","EUR",2501n],["25.01","USD",2501n]])("parses %s %s exactly",(amount,currency,result)=>expect(parsePersonalAmount(amount,currency)).toBe(result));
 it.each([["1.5","XOF"],["1.001","EUR"],["0","EUR"],["-1","EUR"],["1e3","EUR"],["1000000000000001","XOF"]])("rejects invalid or excessive amount %s %s",(amount,currency)=>expect(parsePersonalAmount(amount,currency)).toBeNull());
});
