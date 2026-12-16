import {NextRequest,NextResponse} from "next/server";
import {cookies} from "next/headers";

export async function GET(request:NextRequest){
 const jar=await cookies(),raw=jar.get("dmGithubState")?.value;
 let saved:{state:string;link:boolean;returnTo:string}|null=null;
 try{saved=raw?JSON.parse(raw):null}catch{}
 const redirect=(path:string)=>{const response=NextResponse.redirect(new URL(path,request.url),303);response.cookies.set("dmGithubState","",{path:"/api/auth/github",maxAge:0,httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax"});response.headers.set("Cache-Control","no-store");response.headers.set("Referrer-Policy","no-referrer");return response};
 const fail=(code:string)=>redirect(saved?.link?"/dashboard?integration=github-error&github_error="+code:"/login?github_error="+code);
 const state=request.nextUrl.searchParams.get("state"),code=request.nextUrl.searchParams.get("code");
 if(!saved||!state||saved.state!==state||!/^[-_A-Za-z0-9]{43}$/.test(state))return fail("state");
 if(request.nextUrl.searchParams.has("error")||!code)return fail("denied");
 const base=process.env.API_BASE_URL, jwt=jar.get("accessToken")?.value;
 if(!base||saved.link&&!jwt)return fail("failed");
 try{
  const result=await fetch(base.replace(/\/$/,"")+"/auth/github/exchange",{method:"POST",headers:{"Content-Type":"application/json",...(saved.link?{Authorization:"Bearer "+jwt}:{})},body:JSON.stringify({state,code}),cache:"no-store",signal:AbortSignal.timeout(25000)});
  if(!result.ok)return fail(result.status===409?"link_required":result.status===503?"unconfigured":"failed");
  const data=await result.json();
  if(typeof data.access_token!=="string")return fail("failed");
  const path=saved.link?"/dashboard?integration=github":/^\/authorize\?ticket=[A-Za-z0-9_-]{43}$/.test(saved.returnTo)?saved.returnTo:"/dashboard";
  const response=redirect(path);
  response.cookies.set("accessToken",data.access_token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/"});
  return response;
 }catch{return fail("failed")}
}
