import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST") return json({error:"Method not allowed"},405);
 const token=req.headers.get("x-reconcile-token")??"",apiKey=Deno.env.get("ASAAS_API_KEY"),apiBase=Deno.env.get("ASAAS_API_URL"),url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!token||!apiKey||!apiBase||!url||!serviceKey) return json({error:"Reconciliation is not configured"},503);
 if(apiBase!=="https://api.asaas.com/v3") return json({error:"Only the Asaas production API is accepted"},503);
 const admin=createClient(url,serviceKey,{auth:{persistSession:false}});
 try{
  const {data:authorized,error:authError}=await admin.rpc("asaas_reconcile_authorize",{p_token:token});
  if(authError||authorized!==true) return json({error:"Unauthorized"},401);
  const {data:rows,error:queryError}=await admin.from("pagamentos_assinatura").select("id,valor,status,provedor,asaas_pix_qrcode_id,asaas_payment_id").eq("provedor","asaas").in("status",["aguardando_pagamento","expirado","cancelado"]).not("asaas_pix_qrcode_id","is",null).gte("criado_em",new Date(Date.now()-7*24*60*60*1000).toISOString()).order("criado_em",{ascending:true}).limit(40);
  if(queryError) return json({error:"Could not load local payments"},500);
  let checked=0,confirmed=0,skipped=0; const failures:string[]=[];
  for(const local of rows??[]){
   checked++;
   try{
    const params=new URLSearchParams({pixQrCodeId:local.asaas_pix_qrcode_id,billingType:"PIX",limit:"100",offset:"0"});
    const response=await fetch(apiBase+"/payments?"+params.toString(),{method:"GET",headers:{access_token:apiKey,Accept:"application/json","User-Agent":"OficioDoMotor/1.0"}});
    const result=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error("Asaas list request failed ("+response.status+")");
    const received=Array.isArray(result?.data)?result.data.filter((p:any)=>p?.status==="RECEIVED"&&p?.billingType==="PIX"&&p?.pixQrCodeId===local.asaas_pix_qrcode_id):[];
    if(received.length===0){skipped++;continue;}
    if(received.length!==1){failures.push(local.id+": multiple received payments for one QR");continue;}
    const payment=received[0];
    if(Math.abs(Number(payment.value)-Number(local.valor))>0.01){failures.push(local.id+": received amount mismatch");continue;}
    if(local.asaas_payment_id&&local.asaas_payment_id!==payment.id){failures.push(local.id+": Asaas payment ID conflict");continue;}
    if(!local.asaas_payment_id){
     const {data:linked,error:linkError}=await admin.from("pagamentos_assinatura").update({asaas_payment_id:payment.id,asaas_status:"RECEIVED"}).eq("id",local.id).is("asaas_payment_id",null).select("id").maybeSingle();
     if(linkError) throw new Error("Could not link Asaas payment");
     if(!linked){
      const {data:latest}=await admin.from("pagamentos_assinatura").select("asaas_payment_id,status").eq("id",local.id).maybeSingle();
      if(latest?.status==="confirmado"){skipped++;continue;}
      if(latest?.asaas_payment_id!==payment.id) throw new Error("Local payment changed during reconciliation");
     }
    }else{
     const {error:statusError}=await admin.from("pagamentos_assinatura").update({asaas_status:"RECEIVED"}).eq("id",local.id).eq("asaas_payment_id",payment.id);
     if(statusError) throw new Error("Could not update Asaas status");
    }
    if(local.status==="expirado"||local.status==="cancelado"){
     const {data:reopened,error:reopenError}=await admin.from("pagamentos_assinatura").update({status:"aguardando_pagamento"}).eq("id",local.id).in("status",["expirado","cancelado"]).select("id").maybeSingle();
     if(reopenError) throw new Error("Could not reopen verified payment");
     if(!reopened){
      const {data:latest}=await admin.from("pagamentos_assinatura").select("status").eq("id",local.id).maybeSingle();
      if(latest?.status==="confirmado"){skipped++;continue;}
      if(latest?.status!=="aguardando_pagamento") throw new Error("Payment state changed during reconciliation");
     }
    }
    const {error:confirmError}=await admin.rpc("asaas_confirmar_pagamento",{p_evento_id:"RECONCILE_"+local.id,p_evento_tipo:"PAYMENT_RECEIVED_RECONCILIATION",p_asaas_payment_id:payment.id,p_valor:Number(payment.value)});
    if(confirmError) throw new Error("Subscription confirmation RPC failed");
    confirmed++;
   }catch(error){failures.push(local.id+": "+(error instanceof Error?error.message:"unknown error"));}
  }
  return json({success:true,checked,confirmed,skipped,failures});
 }catch{return json({error:"Reconciliation failed"},500);}
});