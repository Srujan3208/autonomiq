import { getRequestContext, jsonError } from "@/lib/supabase/request-context";

export async function GET(request:Request){
 const {supabase,user,workspaceId}=await getRequestContext();
 if(!user||!workspaceId) return jsonError("Unauthorized",401);
 const url=new URL(request.url);
 const since=url.searchParams.get("since")||new Date(Date.now()-30*86400000).toISOString();
 const {data,error}=await supabase.from("usage_events").select("event_type,provider,model,quantity,unit,input_tokens,output_tokens,cost_usd,created_at").eq("workspace_id",workspaceId).gte("created_at",since).order("created_at",{ascending:false}).limit(1000);
 if(error) return jsonError("Could not load usage",500);
 const totals=(data||[]).reduce((a,e)=>{a.events+=1;a.inputTokens+=Number(e.input_tokens||0);a.outputTokens+=Number(e.output_tokens||0);a.costUsd+=Number(e.cost_usd||0);return a;},{events:0,inputTokens:0,outputTokens:0,costUsd:0});
 return Response.json({totals,events:data});
}
