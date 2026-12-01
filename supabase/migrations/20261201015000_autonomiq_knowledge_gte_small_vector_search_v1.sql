alter table public.knowledge_chunks
  add column if not exists embedding_vector extensions.vector(384);

create index if not exists knowledge_chunks_embedding_hnsw_idx
  on public.knowledge_chunks
  using hnsw (embedding_vector extensions.vector_cosine_ops)
  where embedding_vector is not null;

create or replace function public.match_knowledge_chunks(
  p_workspace_id uuid,
  p_query_embedding extensions.vector(384),
  p_match_threshold real default 0.35,
  p_match_count integer default 10
)
returns table (id uuid, source_id uuid, chunk_index integer, content text, metadata jsonb, similarity real)
language sql stable security invoker set search_path = ''
as $function$
  select kc.id, kc.source_id, kc.chunk_index, kc.content, kc.metadata,
         (1 - (kc.embedding_vector OPERATOR(extensions.<=>) p_query_embedding))::real as similarity
  from public.knowledge_chunks kc
  where kc.workspace_id = p_workspace_id
    and kc.embedding_vector is not null
    and 1 - (kc.embedding_vector OPERATOR(extensions.<=>) p_query_embedding) >= greatest(-1, least(1, p_match_threshold))
  order by kc.embedding_vector OPERATOR(extensions.<=>) p_query_embedding
  limit greatest(1, least(50, p_match_count));
$function$;

revoke all on function public.match_knowledge_chunks(uuid, extensions.vector, real, integer) from public;
grant execute on function public.match_knowledge_chunks(uuid, extensions.vector, real, integer) to authenticated, service_role;

comment on column public.knowledge_chunks.embedding_vector is
  'Canonical semantic embedding: Supabase Edge Runtime gte-small, 384 dimensions, cosine distance.';
comment on function public.match_knowledge_chunks(uuid, extensions.vector, real, integer) is
  'Workspace-scoped semantic retrieval over canonical gte-small 384d vectors.';
