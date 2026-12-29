import type { Channel, Tag } from "../api";

/** The feed's ANY-tag rule; an empty selection matches everything. */
export function matchesAnyTag(tags: Pick<Tag, "id">[], selectedTags: number[]): boolean {
  return selectedTags.length === 0 || tags.some((tag) => selectedTags.includes(tag.id));
}

export function filterChannelsByTags(channels: Channel[], selectedTags: number[]): Channel[] {
  return selectedTags.length === 0 ? channels : channels.filter((channel) => matchesAnyTag(channel.tags, selectedTags));
}
