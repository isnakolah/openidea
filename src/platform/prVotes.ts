/** How a pull request's reviewer voted, in words: Azure DevOps votes are 10, 5, 0, -5 and -10. */
import { tx } from "@/platform/i18n";

export function reviewerVoteText(name: string, vote: number): string {
  if (vote >= 10) return tx`${name} approved`;
  if (vote > 0) return tx`${name} approved with suggestions`;
  if (vote <= -10) return tx`${name} rejected`;
  if (vote < 0) return tx`${name} is waiting for the author`;
  return tx`${name}: no vote`;
}
