import { Tag as TagIcon } from "lucide-react";

import { EDITOR_HINT_CLASS_NAME, EditorSection } from "@/components/shared/forms/EditorSection";
import { SearchableTagPicker } from "@/components/shared/SearchableTagPicker";
import { Badge } from "@/components/ui/badge";
import type { Tag } from "@/hooks/use-tags";
import { MAX_DISTRIBUTION_QUEUE_AUTO_TAGS } from "@/lib/round-robin/distribution-queue-form";

interface DistributionQueueAutoTagsSectionProps {
  tags: Tag[];
  selectedTagIds: string[];
  tagsLoading: boolean;
  tagsError: boolean;
  onToggleTag: (tagId: string) => void;
}

export function DistributionQueueAutoTagsSection({
  tags,
  selectedTagIds,
  tagsLoading,
  tagsError,
  onToggleTag,
}: DistributionQueueAutoTagsSectionProps) {
  return (
    <EditorSection
      tourId="distribution-queue-auto-tags"
      icon={TagIcon}
      title="Tags automáticas"
      description="Marcam o lead assim que ele entra na fila"
      className="flex-1"
      actions={selectedTagIds.length > 0 ? (
        <Badge
          variant="secondary"
          className="h-5 rounded-full border-0 bg-[var(--app-surface-solid)] px-2 text-[10px] font-normal"
        >
          {selectedTagIds.length}/{MAX_DISTRIBUTION_QUEUE_AUTO_TAGS}
        </Badge>
      ) : undefined}
    >
      <SearchableTagPicker
        tags={tags}
        selectedTagIds={selectedTagIds}
        onToggleTag={onToggleTag}
        loading={tagsLoading}
        error={tagsError}
        placeholder="Selecionar tags automáticas..."
        triggerClassName="border-0 bg-[var(--app-surface-solid)] text-[12px] shadow-none hover:bg-[var(--app-surface-hover)]"
        allowCreate
        maxSelected={MAX_DISTRIBUTION_QUEUE_AUTO_TAGS}
      />
      <p className={EDITOR_HINT_CLASS_NAME}>Até {MAX_DISTRIBUTION_QUEUE_AUTO_TAGS} tags. Você pode criar uma tag nova pela busca.</p>
    </EditorSection>
  );
}
