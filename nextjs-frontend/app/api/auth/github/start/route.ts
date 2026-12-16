import {NextRequest,NextResponse} from "next/server";
import {cookies} from "next/headers";

const safeReturn=(v:string)=>/^\/authorize\?ticket=[A-Za-z0-9_-]{43}$/.test(v)?v:"/dashboard";
export async function GET(request:NextRequest){
 const base=process.env.API_BASE_URL;
 const url=request.nextUrl;
 // Linking is a sensitive authenticated action. The button uses POST instead.
 if(url.searchParams.get("mode")==="link")return NextResponse.redirect(new URL("/dashboard?integration=github-error",url));
 return begin(request,false,url.searchParams.get("access")==="identity"?"identity":"repositories",safeReturn(url.searchParams.get("return_to")||""),base);
}
export async function POST(request:NextRequest){
 if(request.headers.get("origin")!==request.nextUrl.origin)return NextResponse.json({detail:"Invalid origin"},{status:403});
 const form=await request.formData();
 return begin(request,true,form.get("access")==="identity"?"identity":"repositories","/dashboard?integration=github",process.env.API_BASE_URL);
}
async function begin(request:NextRequest,link:boolean,access:string,returnTo:string,base?:string){
 const fail=(code:string)=>NextResponse.redirect(new URL(link?"/dashboard?integration=github-error&github_error="+code:"/login?github_error="+code,request.url),303);
 if(!base)return fail("unconfigured");
 const jar=await cookies(),jwt=jar.get("accessToken")?.value;
 if(link&&!jwt)return NextResponse.redirect(new URL("/login",request.url),303);
 try{
  const result=await fetch(base.replace(/\/$/,"")+"/auth/github/"+(link?"link":"start"),{method:"POST",headers:{"Content-Type":"application/json",...(link?{Authorization:"Bearer "+jwt}:{})},body:JSON.stringify({access}),cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!result.ok)return fail(result.status===503?"unconfigured":"failed");
  const data=await result.json(),next=new URL(data.url);
  if(next.origin!=="https://github.com"||next.pathname!=="/login/oauth/authorize"||!/^[-_A-Za-z0-9]{43}$/.test(data.state))return fail("failed");
  const response=NextResponse.redirect(next,303);
  response.cookies.set("dmGithubState",JSON.stringify({state:data.state,link,returnTo}),{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/api/auth/github",maxAge:600});
  response.headers.set("Cache-Control","no-store");response.headers.set("Referrer-Policy","no-referrer");
  return response;
 }catch{return fail("failed")}
}
