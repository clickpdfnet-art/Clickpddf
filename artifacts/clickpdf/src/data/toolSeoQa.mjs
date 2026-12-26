export function isHumanReviewedToolSeoTranslation(entry) {
  return entry?.status === 'human_reviewed' &&
    entry.humanReviewed === true &&
    typeof entry.reviewer === 'string' &&
    entry.reviewer.trim().length > 0;
}
