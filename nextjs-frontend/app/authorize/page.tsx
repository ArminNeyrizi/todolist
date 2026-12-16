import {cookies} from "next/headers";
import Link from "next/link";
import {Consent} from "./consent";
export default async function Page({searchParams}:{searchParams:Promise<{ticket?:string}>}){
 const {ticket}=await searchParams;
 if(!ticket||!(/^[A-Za-z0-9_-]{43}$/).test(ticket))return <main className="p-8">Invalid authorization request.</main>;
 const authenticated=!!(await cookies()).get("accessToken")?.value;
 return <main className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 p-5"><section className="w-full max-w-md rounded-3xl border bg-white p-8 shadow-sm"><h1 className="text-2xl font-bold mb-4">Connect to Daymark</h1>{authenticated?<Consent ticket={ticket}/>:<><p className="mb-6">Sign in to review the permissions requested by your AI app.</p><Link className="block rounded-xl bg-slate-900 p-3 text-white text-center" href={"/login?return_to="+encodeURIComponent("/authorize?ticket="+ticket)}>Sign in</Link></>}</section></main>;
}
