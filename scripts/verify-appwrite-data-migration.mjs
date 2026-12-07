import { readFile } from "node:fs/promises";
const root="C:/Users/iaras/oficina-moto", backup=root+"/backups/supabase-2026-12-07T19-59-06-570Z/";
const env=Object.fromEntries((await readFile(root+"/.env","utf8")).split(/\r?\n/).map(x=>x.trim()).filter(x=>/^[A-Z0-9_]+=/.test(x)).map(x=>[x.slice(0,x.indexOf("=")),x.slice(x.indexOf("=")+1).replace(/^["']|["']$/g,"")]));
const project="6b15f1490026afaa0c2c", database="6b15f77b001bcdeef805", base="https://nyc.cloud.appwrite.io/v1";
const rowHeaders={"X-Appwrite-Project":project,"X-Appwrite-Key":env.APPWRITE_SCHEMA_MIGRATION_KEY};
const adminHeaders={"X-Appwrite-Project":project,"X-Appwrite-Key":env.APPWRITE_API_KEY};
const ids={oficinas:"6b15f7d10010177bc5f2",usuarios:"6b15fa920020e0a77f84",clientes:"6b15fb2d0000897b8d30",motos:"6b15fbac0027176b74be",ordens_servico:"6b15fc450003d4ba9d5c",os_itens:"6b15fd1f0031a6cb60b8",os_fotos:"6b15fd8a00294c5f3c58",servicos_catalogo:"6b15fdfe003607758217",pecas:"6b15fe470024021d7470",lembretes:"6b15fea9000ae9d49427",financeiro:"6b15ff060016d67aefed",testes_usados:"6b15ff720020cfff2008",admin_auditoria_cadastros:"om_admin_auditoria",alertas_seguranca:"om_alertas_seguranca",asaas_webhook_eventos:"om_asaas_webhook",comprovantes_assinatura:"om_comprovantes",configuracao_pix:"om_config_pix",eventos_cobranca:"om_eventos_cobranca",movimentacoes_estoque:"om_mov_estoque",notificacoes_cobranca:"om_notificacoes",oficina_funcionalidades:"om_funcionalidades",os_historico_atribuicao:"om_os_atribuicao",os_observacoes:"om_os_observacoes",pagamentos_assinatura:"om_pagamentos",planos_cobranca:"om_planos_cobranca",solicitacoes_melhorias:"om_solicitacoes"};
const names=Object.keys(ids), data={}, errors=[];
async function json(url,headers){const r=await fetch(url,{headers});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error("HTTP "+r.status+" em verificação");return d;}
for(const name of names){
 const result=await json(base+"/tablesdb/"+database+"/tables/"+ids[name]+"/rows?limit=100&total=true",rowHeaders);
 data[name]=result.rows||[];
 const source=JSON.parse(await readFile(backup+name+".json","utf8").catch(()=> "[]"));
 const expected=name==="configuracao_pix"?0:source.length;
 if(data[name].length!==expected) errors.push(name+" count "+data[name].length+"/"+expected);
}
const set=(name)=>new Set((data[name]||[]).map(x=>x.$id));
const officeIds=set("oficinas"),userIds=set("usuarios"),clientIds=set("clientes"),motoIds=set("motos"),orderIds=set("ordens_servico"),partIds=set("pecas"),paymentIds=set("pagamentos_assinatura");
for(const o of data.oficinas){
 if(o.team_id!==o.$id) errors.push("office teamId mismatch");
 if(!userIds.has(o.owner_user_id)) errors.push("office owner missing");
 if(!o.codigo_convite) errors.push("office invite code missing");
}
const membershipReport=JSON.parse(await readFile(root+"/APPWRITE_MEMBERSHIP_MIGRATION.json","utf8"));
const membershipMap=new Map(membershipReport.profiles.map(x=>[x.userId,x.membershipId]));
for(const u of data.usuarios){
 if(!officeIds.has(u.oficina_id)) errors.push("user office missing");
 if(!membershipMap.has(u.$id)||membershipMap.get(u.$id)!==u.membership_id) errors.push("user membership mismatch");
 if(!["dono","mecanico"].includes(u.papel)) errors.push("user role invalid");
}
for(const x of data.motos) if(!clientIds.has(x.cliente_id)) errors.push("motorcycle client missing");
for(const x of data.ordens_servico){if(!clientIds.has(x.cliente_id))errors.push("order client missing");if(!motoIds.has(x.moto_id))errors.push("order motorcycle missing");if(x.mecanico_id&&!userIds.has(x.mecanico_id))errors.push("order mechanic missing");}
for(const x of data.os_itens) if(!orderIds.has(x.os_id)) errors.push("order item parent missing");
for(const x of data.os_fotos) if(!orderIds.has(x.os_id)||!x.drive_file_id||x.status_upload!=="pronto") errors.push("photo link/status invalid");
for(const x of data.lembretes) if(!motoIds.has(x.moto_id)) errors.push("reminder motorcycle missing");
for(const x of data.financeiro) if(x.os_id&&!orderIds.has(x.os_id)) errors.push("finance order missing");
for(const x of data.movimentacoes_estoque) if(!partIds.has(x.peca_id)||(x.os_id&&!orderIds.has(x.os_id))) errors.push("stock movement reference missing");
for(const x of data.notificacoes_cobranca) if(x.pagamento_id&&!paymentIds.has(x.pagamento_id)) errors.push("notification payment missing");
for(const x of data.eventos_cobranca) if(x.pagamento_id&&!paymentIds.has(x.pagamento_id)) errors.push("billing event payment missing");
for(const x of data.pagamentos_assinatura) if(!officeIds.has(x.oficina_id)) errors.push("payment office missing");
for(const x of data.os_historico_atribuicao) if(!orderIds.has(x.os_id)) errors.push("assignment order missing");
const teamReport=JSON.parse(await readFile(root+"/APPWRITE_TEAM_MIGRATION.json","utf8"));
for(const t of teamReport.teams){const team=await json(base+"/teams/"+encodeURIComponent(t.teamId),adminHeaders);if(team.$id!==t.teamId)errors.push("workshop team missing");}
const auth=JSON.parse(await readFile(backup+"auth-users.json","utf8"));
let authCount=0,unverified=0;
for(const u of auth){const app=await json(base+"/users/"+encodeURIComponent(u.id),adminHeaders);if(app.$id!==u.id||String(app.email||"").toLowerCase()!==String(u.email||"").toLowerCase())errors.push("auth identity mismatch");else authCount++;if(!app.emailVerification)unverified++;}
const adminId=JSON.parse(await readFile(backup+"admin_users.json","utf8"))[0].user_id;
const adminTeam=await json(base+"/teams/"+encodeURIComponent(env.APPWRITE_ADMIN_TEAM_ID)+"/memberships?limit=100",adminHeaders);
const adminMembership=(adminTeam.memberships||[]).find(x=>x.userId===adminId&&x.confirm===true&&(x.roles||[]).includes("admin"));
if(!adminMembership)errors.push("admin membership missing");
console.log("TABLES_COUNT_VERIFIED",names.length);
console.log("ROWS_COUNT_VERIFIED",Object.values(data).reduce((s,x)=>s+x.length,0));
console.log("AUTH_USERS_VERIFIED",authCount);
console.log("WORKSHOP_TEAMS_VERIFIED",teamReport.teams.length);
console.log("PROFILE_MEMBERSHIPS_VERIFIED",membershipReport.profiles.length);
console.log("ADMIN_MEMBERSHIP_VERIFIED",Boolean(adminMembership));
console.log("PHOTOS_LINKED_TO_DRIVE",data.os_fotos.filter(x=>x.drive_file_id&&x.status_upload==="pronto").length);
console.log("EMAILS_NEED_VERIFICATION",unverified);
console.log("RELATIONSHIP_ERRORS",errors.length);
for(const e of errors) console.log("VERIFY_ERROR",e);
if(errors.length)process.exitCode=1;
