-- Qualification is configured independently for each active, non-terminal stage.
-- A release must retire old API replicas before allowing stage configuration
-- writes: the previous writer clears other qualified stages in the pipeline.
-- Rolling back to that writer would also require resolving pipelines with
-- multiple qualified stages before recreating the unique index.

begin;
set local lock_timeout = '5s';

drop index if exists public.stages_one_qualified_per_pipeline_idx;

commit;
