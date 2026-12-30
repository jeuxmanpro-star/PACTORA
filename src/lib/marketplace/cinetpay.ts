import "server-only";

type JsonObject = Record<string, unknown>;
type CinetPayConfig = { apiKey: string; apiPassword: string; baseUrl: string; country: string };

function readConfig(): CinetPayConfig {
 const country=(process.env.CINETPAY_COUNTRY??"BF").trim().toUpperCase();
 const apiKey=process.env[`CINETPAY_API_KEY_${country}`]??process.env.CINETPAY_API_KEY??"";
 const apiPassword=process.env[`CINETPAY_API_PASSWORD_${country}`]??process.env.CINETPAY_API_PASSWORD??"";
 if(!apiKey||!apiPassword)throw new Error("CINETPAY_CREDENTIALS_MISSING");
 const isSandbox=apiKey.startsWith("sk_test_");
 if(!isSandbox&&!apiKey.startsWith("sk_live_"))throw new Error("CINETPAY_API_KEY_PREFIX_INVALID");
 const inferred=isSandbox?"https://api.cinetpay.net":"https://api.cinetpay.co";
 const baseUrl=(process.env.CINETPAY_BASE_URL??inferred).replace(/\/$/,"");
 if(baseUrl!==inferred)throw new Error("CINETPAY_ENVIRONMENT_MISMATCH");
 if(!/^[A-Z]{2}$/.test(country))throw new Error("CINETPAY_COUNTRY_INVALID");
 return {apiKey,apiPassword,baseUrl,country};
}

export function assertCinetPayConfigured():void { const config=readConfig(); if(config.country!=="BF")throw new Error("CINETPAY_BURKINA_ACCOUNT_REQUIRED"); }

async function parseJson(response:Response):Promise<JsonObject>{
 const raw=await response.text();
 let data:unknown;
 try{data=JSON.parse(raw);}catch{throw new Error("CINETPAY_INVALID_RESPONSE");}
 if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("CINETPAY_INVALID_RESPONSE");
 if(!response.ok)throw new Error("CINETPAY_HTTP_ERROR");
 return data as JsonObject;
}

function responseData(data:JsonObject):JsonObject { return data.data&&typeof data.data==="object"&&!Array.isArray(data.data)?data.data as JsonObject:data; }

async function accessToken(config:CinetPayConfig):Promise<string>{
 const response=await fetch(`${config.baseUrl}/v1/oauth/login`,{
  method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},
  body:JSON.stringify({api_key:config.apiKey,api_password:config.apiPassword}),
  cache:"no-store",signal:AbortSignal.timeout(12000),
 });
 const data=await parseJson(response);
 const details=responseData(data);
 const token=typeof details.access_token==="string"?details.access_token:"";
 if(!token)throw new Error("CINETPAY_AUTH_FAILED");
 return token;
}

function safeCheckoutUrl(value:unknown):string{
 if(typeof value!=="string"||value.length>2048)throw new Error("CINETPAY_CHECKOUT_URL_MISSING");
 let url:URL;try{url=new URL(value);}catch{throw new Error("CINETPAY_CHECKOUT_URL_INVALID");}
 if(url.protocol!=="https:"||!(url.hostname==="cinetpay.co"||url.hostname.endsWith(".cinetpay.co")||url.hostname==="cinetpay.net"||url.hostname.endsWith(".cinetpay.net")||url.hostname==="cinetpay.com"||url.hostname.endsWith(".cinetpay.com")))throw new Error("CINETPAY_CHECKOUT_HOST_INVALID");
 return url.toString();
}

function requiredToken(value:unknown,errorCode:string):string{
 if(typeof value!=="string"||value.length<8||value.length>255)throw new Error(errorCode);
 return value;
}

export async function initializeCinetPayPayment(input:{
 merchantTransactionId:string;amountMinor:number;currency:"XOF"|"XAF";
 designation:string;email?:string;firstName?:string;lastName?:string;successUrl:string;failedUrl:string;notifyUrl:string;
}):Promise<{paymentToken:string;notifyToken:string;transactionId:string;paymentUrl:string}>{
 const config=readConfig();
 if(config.country!=="BF"||input.currency!=="XOF")throw new Error("CINETPAY_BURKINA_XOF_ONLY");
 if(!/^[A-Za-z0-9._:-]{1,30}$/.test(input.merchantTransactionId))throw new Error("CINETPAY_MERCHANT_REFERENCE_INVALID");
 if(!Number.isSafeInteger(input.amountMinor)||input.amountMinor<100||input.amountMinor>2_500_000)throw new Error("CINETPAY_AMOUNT_OUT_OF_RANGE");
 const token=await accessToken(config);
 const body:JsonObject={
  merchant_transaction_id:input.merchantTransactionId,
  amount:input.amountMinor,
  currency:input.currency,
  lang:"fr",
  designation:input.designation.slice(0,120),
  success_url:input.successUrl,
  failed_url:input.failedUrl,
  notify_url:input.notifyUrl,
  channel:"PUSH",
  direct_pay:false,
 };
 if(input.email)body.client_email=input.email;
 if(input.firstName)body.client_first_name=input.firstName.slice(0,80);
 if(input.lastName)body.client_last_name=input.lastName.slice(0,80);
 const response=await fetch(`${config.baseUrl}/v1/payment`,{
  method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json","Authorization":`Bearer ${token}`},
  body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(18000),
 });
 const data=await parseJson(response);
 const paymentToken=requiredToken(data.payment_token,"CINETPAY_PAYMENT_TOKEN_MISSING");
 const notifyToken=requiredToken(data.notify_token,"CINETPAY_NOTIFY_TOKEN_MISSING");
 const transactionId=requiredToken(data.transaction_id,"CINETPAY_TRANSACTION_ID_MISSING");
 const returnedMerchant=typeof data.merchant_transaction_id==="string"?data.merchant_transaction_id:"";
 if(returnedMerchant!==input.merchantTransactionId)throw new Error("CINETPAY_MERCHANT_REFERENCE_MISMATCH");
 const paymentUrl=safeCheckoutUrl(data.payment_url);
 return {paymentToken,notifyToken,transactionId,paymentUrl};
}

export async function verifyCinetPayPayment(identifier:string):Promise<JsonObject>{
 const config=readConfig();
 const token=await accessToken(config);
 const response=await fetch(`${config.baseUrl}/v1/payment/${encodeURIComponent(identifier)}`,{
  method:"GET",headers:{"Accept":"application/json","Authorization":`Bearer ${token}`},
  cache:"no-store",signal:AbortSignal.timeout(12000),
 });
 return responseData(await parseJson(response));
}

export function cinetPayEnvironment(): "sandbox"|"production" {
 const config=readConfig();
 return config.apiKey.startsWith("sk_test_")?"sandbox":"production";
}
