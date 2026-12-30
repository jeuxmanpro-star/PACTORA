export type MarketplaceProcessorFeePayer = "platform" | "creator" | "buyer";
export type MarketplaceRevenueSplitInput = { grossAmountMinor: number; platformFeeBps: number; processorFeeMinor: number; processorFeePayer: MarketplaceProcessorFeePayer };
export type MarketplaceRevenueSplit = { grossAmountMinor: number; platformFeeBps: number; platformFeeMinor: number; processorFeeMinor: number; processorFeePayer: MarketplaceProcessorFeePayer; buyerChargeMinor: number; creatorReceivableMinor: number; platformNetMinor: number };
/** Provider-neutral integer settlement. Commission is policy input, never hard-coded. */
export function calculateMarketplaceRevenueSplit(input: MarketplaceRevenueSplitInput): MarketplaceRevenueSplit {
 const {grossAmountMinor,platformFeeBps,processorFeeMinor,processorFeePayer}=input;
 if(!Number.isSafeInteger(grossAmountMinor)||grossAmountMinor<=0) throw new RangeError("Le montant brut doit être un entier positif sûr.");
 if(!Number.isInteger(platformFeeBps)||platformFeeBps<0||platformFeeBps>10000) throw new RangeError("La commission doit être comprise entre 0 et 10 000 points de base.");
 if(!Number.isSafeInteger(processorFeeMinor)||processorFeeMinor<0) throw new RangeError("Les frais du prestataire doivent être positifs ou nuls.");
 if(!["platform","creator","buyer"].includes(processorFeePayer)) throw new RangeError("Le payeur des frais du prestataire est invalide.");
 const gross=BigInt(grossAmountMinor), processor=BigInt(processorFeeMinor);
 const fee=(gross*BigInt(platformFeeBps)+5000n)/10000n;
 const creator=gross-fee-(processorFeePayer==="creator"?processor:0n);
 const buyer=gross+(processorFeePayer==="buyer"?processor:0n);
 const platform=fee-(processorFeePayer==="platform"?processor:0n);
 if(creator<0n) throw new RangeError("Les frais dépassent le montant disponible pour le créateur.");
 for(const value of [fee,creator,buyer,platform]) if(value>BigInt(Number.MAX_SAFE_INTEGER)||value<BigInt(Number.MIN_SAFE_INTEGER)) throw new RangeError("Résultat hors limites de précision.");
 return {grossAmountMinor,platformFeeBps,platformFeeMinor:Number(fee),processorFeeMinor,processorFeePayer,buyerChargeMinor:Number(buyer),creatorReceivableMinor:Number(creator),platformNetMinor:Number(platform)};
}
const ZERO_DECIMAL_CURRENCIES=new Set(["XOF","XAF","JPY","KRW","VND","CLP"]);
export function currencyMinorUnitDigits(currency:string):0|2 { const code=currency.trim().toUpperCase(); if(!/^[A-Z]{3}$/.test(code)) throw new RangeError("Code devise ISO 4217 invalide."); return ZERO_DECIMAL_CURRENCIES.has(code)?0:2; }
export function toMinorUnits(amount:number,currency:string):number { if(!Number.isFinite(amount)||amount<=0) throw new RangeError("Le montant doit être positif."); const scale=currencyMinorUnitDigits(currency)===0?1:100; const value=Math.round((amount+Number.EPSILON)*scale); if(!Number.isSafeInteger(value)||value<=0) throw new RangeError("Montant hors limites."); return value; }