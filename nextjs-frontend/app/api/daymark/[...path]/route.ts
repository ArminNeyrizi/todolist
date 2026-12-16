import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

const uuid="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const team="teams/"+uuid;
const paths: Record<string, RegExp[]> = {
  GET: [/^time\/offline-blocks$/,/^integrations\/github\/(account|repositories|issues|comments)$/,/^integrations(?:\/google\/events|\/oauth\/request\/[A-Za-z0-9_-]{43})?$/,new RegExp("^(teams|teams/my-reminders|time|"+team+"|"+team+"/(invites|work|messages)|"+team+"/tasks/"+uuid+"/comments)$","i")],
  POST: [/^time\/offline-operations$/,/^integrations\/github\/(connect|issues|comments|import)$/,/^integrations\/(keys|google\/(start|export)|telegram\/link|assistant|oauth\/approve)$/,new RegExp("^(teams|time|teams/join|"+team+"/(archive|restore|groups|projects|tasks|invites|work|messages|work/"+uuid+"/action|transfer/"+uuid+"|tasks/"+uuid+"/comments))$","i")],
  PUT: [/^integrations\/github\/issues$/,new RegExp("^(time/"+uuid+"|"+team+"|"+team+"/(groups|projects|tasks|members|work|capacity|messages)/"+uuid+")$","i")],
  DELETE: [/^integrations\/(keys\/[0-9a-f]{64}|providers\/(google|telegram|github))$/,new RegExp("^(time/"+uuid+"|"+team+"/(members|invites|work|messages)/"+uuid+")$","i")],
};
async function proxy(request: NextRequest, context: {params:Promise<{path:string[]}>}) {
  const path=(await context.params).path.join("/");
  if (!paths[request.method]?.some(pattern=>pattern.test(path))) return NextResponse.json({detail:"Not found"},{status:404});
  if(request.method!=="GET"&&request.headers.get("origin")!==request.nextUrl.origin)return NextResponse.json({detail:"Invalid origin"},{status:403});
  const token=(await cookies()).get("accessToken")?.value;
  if(!token)return NextResponse.json({detail:"Sign in required"},{status:401});
  const base=process.env.API_BASE_URL;
  if(!base)return NextResponse.json({detail:"Backend not configured"},{status:503});
  try {
    const response=await fetch(base.replace(/\/$/,"")+"/"+path+(request.method==="GET"?request.nextUrl.search:""),{method:request.method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:["POST","PUT"].includes(request.method)?await request.text():undefined,cache:"no-store",signal:AbortSignal.timeout(path==="integrations/assistant"?35000:15000)});
    return new NextResponse(response.status===204?null:await response.text(),{status:response.status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  }catch{return NextResponse.json({detail:"Backend unavailable"},{status:502});}
}
export {proxy as GET,proxy as POST,proxy as PUT,proxy as DELETE};
