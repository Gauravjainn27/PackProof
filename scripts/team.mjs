// Local command only. Creates six isolated synthetic accounts in your dedicated project.
import {createClient} from "@supabase/supabase-js";
import {randomBytes} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {parseEnv} from "node:util";
const privateFile=".local/team.json";
const roles=[["designer","Designer","DESIGNER"],["lead","Design lead","DESIGN_LEAD"],["brand","Brand manager","BRAND_MANAGER"],["regulatory","Regulatory","REGULATORY"],["quality","Quality","QUALITY"],["vendor","Print vendor","PRINT_VENDOR"]];
export function config(){
 const env=parseEnv(readFileSync(".env.local","utf8"));
 const {NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:pub,SUPABASE_SECRET_KEY:secret,GEMINI_API_KEY:gem,GEMINI_MODELS:model}=env;
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url||""))throw Error("Use your project URL in .env.local, e.g. https://PROJECTREF.supabase.co");
 if(!pub?.startsWith("sb_publishable_")||!secret?.startsWith("sb_secret_")||pub.length<25||secret.length<25) throw Error("Use the publishable and secret keys from the same Supabase project.");
 if(!gem||gem.length<20||!/^gemini-[a-z0-9.-]+$/i.test(model||"")) throw Error("Fill the Gemini API key and ONE exact Gemini model ID in .env.local.");
 return {url:url.replace(/\/$/,""),pub,secret};
}
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
export async function createTeam({url,pub,secret},factory=createClient){
 const admin=factory(url,secret,options);
 const {data:products,error}=await admin.from("products").select("product_code").order("product_code");
 if(error||products?.map(x=>x.product_code).join()!=="P1,P2,P3,P4,P5,P6,P7,P8") throw Error("Check your Supabase URL, Data API, server secret key and fresh-project SQL. Expected products P1 through P8.");
 const {data:bucket,error:be}=await admin.storage.getBucket('artwork-files');
 if(be||!bucket||bucket.public!==false)throw Error("Expected a private artwork-files bucket. Check the project and server key.");
 const {data:profiles,error:pe}=await admin.from("profiles").select("id,role,display_name");
 if(pe||!profiles)throw Error("Cannot read profiles. Check the SQL setup.");
 mkdirSync(".local",{recursive:true,mode:0o700});
 if(!existsSync(privateFile)){
  if(profiles.length) throw Error("Existing profiles detected. Use your original .local/team.json or existing accounts. No changes made.");
  const tag=randomBytes(5).toString("hex");
  const team=roles.map(([name,label,role])=>({name,label,role,email:"pp."+name+"."+tag+"@example.com",password:randomBytes(18).toString("base64url")+"!a9Z"}));
  writeFileSync(privateFile,JSON.stringify({url,team},null,2),{flag:"wx",mode:0o600});
 }
 const saved=JSON.parse(readFileSync(privateFile,"utf8"));
 if(saved.url!==url||saved.team.length!==6||!roles.every(([name,label,role],i)=>saved.team[i]?.role===role&&saved.team[i].label===label&&saved.team[i].name===name)) throw Error("This team belongs to a different setup. Keep each project's own .local folder.");
 const {data:page,error:listError}=await admin.auth.admin.listUsers({page:1,perPage:100});
 if(listError||!page?.users)throw Error("Cannot read the test project users. Check the Supabase secret key.");
 if(page.users.some(u=>!saved.team.some(x=>x.email===u.email)))throw Error("Unrelated users detected. This command needs a dedicated PackProof test project.");
 for(const [i,u] of saved.team.entries()){
  const existing=page.users.find(x=>x.email===u.email);
  if(!existing){
   const {error}=await admin.auth.admin.createUser({email:u.email,password:u.password,email_confirm:true});
   if(error)throw Error("Could not create "+u.label+" ("+(error.code||error.status||"Auth") +"). Check Auth settings, limits and password policy. Rerun with the same .local folder.");
  }
  const client=factory(url,pub,options);
  const {data:login,error:le}=await client.auth.signInWithPassword({email:u.email,password:u.password});
  if(le||!login?.user)throw Error("Sign-in failed for "+u.label+". Check publishable key, email/password auth and limits. Keep .local/team.json and retry.");
  const id=login.user.id;
  await client.auth.signOut({scope:"local"});
  const old=profiles.find(x=>x.id===id);
  if(old&&old.role!==u.role)throw Error("Unexpected existing role. No roles overwritten.");
  if(!old){
    const {error}=await admin.from("profiles").insert({id,display_name:u.label,role:u.role});
    if(error)throw Error("Profile insert failed for "+u.label+". Check database setup and rerun.");
  }
  console.log("PASS",i+1,u.label,"account and sign-in");
 }
 const {data:after}=await admin.from("profiles").select("role");
 if(after?.length!==6||!roles.every(x=>after.some(a=>a.role===x[2])))throw Error("Check the six profiles in Supabase.");
 writeFileSync(".local/REVIEWER-ACCESS.txt",["PackProof sandbox. Use /login and sign out between roles.",...saved.team.map(u=>u.label+" | "+u.email+" | "+u.password),"","Create a new P2 Rosemary Hair Growth Oil draft. Save A02, extract, inspect and submit. Design lead approves the layout. Brand rejects the price with feedback. On the same artwork, Designer uploads A02_v2 and resubmits after inspection. Approve as Design lead, Brand, Regulatory, Quality and Print vendor in order. Refresh after handoffs. Open history and verify."].join("\r\n"),{mode:0o600});
 console.log("PASS 8 products, private bucket and six roles. Your private logins are in .local/REVIEWER-ACCESS.txt.");
}
if(process.argv[2]==="--create"){
 try{await createTeam(config())}catch(e){
  console.error("Setup stopped.",e.name==="Error"&&!/https?:\/\/(?!PROJECTREF)/i.test(e.message)?e.message:"Check the local file, network or project connection. Keep the original .local folder.");
  process.exitCode=1;
 }
}
