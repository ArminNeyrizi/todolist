export async function GET(){
 try{
  const base=process.env.API_BASE_URL;
  if(!base)return Response.json({configured:false});
  const result=await fetch(base.replace(/\/$/,"")+"/auth/github/status",{cache:"no-store",signal:AbortSignal.timeout(5000)});
  if(!result.ok)return Response.json({configured:false});
  return Response.json({configured:(await result.json()).configured===true},{headers:{"Cache-Control":"no-store"}});
 }catch{return Response.json({configured:false})}
}
