-- Dreameri knowledge retrieval foundation. This migration is reviewed/checked in only;
-- do not apply it to production without the normal Supabase release process.
-- Sources are explicitly rights-tracked. No jiemeng-skills corpus material is seeded.

create table if not exists public.dream_knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  author text not null,
  source_url text,
  source_locator text,
  publication_date date,
  retrieved_at timestamptz not null default now(),
  rights_status text not null check (rights_status in ('cleared', 'pending', 'excluded')),
  license_id text not null,
  rights_basis text not null,
  source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.dream_knowledge_entries (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.dream_knowledge_sources(id) on delete restrict,
  lens text not null check (lens in ('zhougong', 'freud', 'jung', 'shared_scene')),
  entry_key text not null,
  entity_terms text[] not null default '{}',
  actor_terms text[] not null default '{}',
  recipient_terms text[] not null default '{}',
  action_terms text[] not null default '{}',
  state_terms text[] not null default '{}',
  state_sequence text[] not null default '{}',
  direction_terms text[] not null default '{}',
  outcome_terms text[] not null default '{}',
  evidence_kind text not null check (evidence_kind in ('traditional_source', 'first_party_heuristic', 'scene_fact')),
  content text not null check (length(content) <= 2000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (lens, entry_key)
);

create index if not exists dream_knowledge_entries_active_lens
  on public.dream_knowledge_entries (lens, entry_key) where active;

alter table public.dream_knowledge_sources enable row level security;
alter table public.dream_knowledge_entries enable row level security;
-- There are deliberately no client policies. The Edge Function reads with its service role.
revoke all on public.dream_knowledge_sources from anon, authenticated;
revoke all on public.dream_knowledge_entries from anon, authenticated;
grant select on public.dream_knowledge_sources to service_role;
grant select on public.dream_knowledge_entries to service_role;

insert into public.dream_knowledge_sources
  (id, slug, title, author, source_locator, rights_status, license_id, rights_basis)
values
  ('88cc9cb7-32f6-4d38-a4a1-8a1c41c08611', 'dreameri-first-party-lens-heuristics-v1',
   'Dreameri first-party lens-safe starter heuristics v1', 'Dreameri project contribution',
   'supabase/migrations/20261208160000_dream_knowledge.sql seed rows', 'cleared', 'proprietary-project-content',
   'Original text authored for this Dreameri project. Contains no quotations, paraphrases, or copied corpus entries from jiemeng-skills or other third-party sources.')
on conflict (slug) do nothing;

insert into public.dream_knowledge_entries
  (source_id, lens, entry_key, entity_terms, action_terms, state_terms, evidence_kind, content)
values
  ('88cc9cb7-32f6-4d38-a4a1-8a1c41c08611', 'freud', 'modern-device-day-residue-v1',
   array['phone','mobile phone','screen'], array['drop','dropped','shatter','shattered','break','broke'], array['broken','shattered','damaged'],
   'first_party_heuristic',
   'A modern device in a dream may be explored as possible day residue or a current concern when the dreamer confirms that context. Do not assert a hidden wish or fixed meaning from the object alone.'),
  ('88cc9cb7-32f6-4d38-a4a1-8a1c41c08611', 'jung', 'damaged-object-personal-association-v1',
   array['phone','mobile phone','screen','object'], array['drop','dropped','shatter','shattered','break','broke'], array['broken','shattered','damaged'],
   'first_party_heuristic',
   'Explore what the damaged object means personally to the dreamer and how its state changes in the dream. Do not assign an archetype or universal meaning without support from the dreamer’s associations.')
on conflict (lens, entry_key) do nothing;
