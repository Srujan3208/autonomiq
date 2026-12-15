import {getRequestContext,jsonError} from "@/lib/supabase/request-context";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(req:Request){
 const {user}=await getRequestContext();if(!user)return jsonError("Unauthorized",401);
 const url=new URL(req.url),q=(url.searchParams.get("q")||"").trim();
 if(q.length<2||q.length>300)return jsonError("Enter an image search query between 2 and 300 characters.",400);
 const key=process.env.BRAVE_SEARCH_API_KEY;if(!key)return Response.json({error:{code:"IMAGE_SEARCH_KEY_REQUIRED",message:"Brave Search API key (BRAVE_SEARCH_API_KEY) is required to search web images. Add it in secure Integrations."},requiredProvider:"brave",requiredCredential:"Brave Search API key",setupUrl:"/integrations"},{status:424});
 const r=await fetch("https://api.search.brave.com/res/v1/images/search?q="+encodeURIComponent(q)+"&count=20&safesearch=strict",{headers:{"X-Subscription-Token":key,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)}).catch(()=>null);
 if(!r)return jsonError("Image search timed out.",504);const data=await r.json().catch(()=>({}));if(!r.ok)return jsonError("Image search provider rejected the request.",r.status);
 const results=(data.results||[]).slice(0,20).map((item:any)=>({title:String(item.title||"Web image").slice(0,180),imageUrl:item.properties?.url||item.thumbnail?.src||null,thumbnailUrl:item.thumbnail?.src||null,sourceUrl:item.url||null,sourceDomain:item.meta_url?.hostname||null,width:item.properties?.width||null,height:item.properties?.height||null})).filter((x:any)=>x.imageUrl&&x.sourceUrl);
 return Response.json({query:q,results},{headers:{"Cache-Control":"private, no-store"}});
}
