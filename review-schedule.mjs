const day = 24 * 60 * 60 * 1000;

export function nextReviewAt(entry, completedAt) {
  const completed = completedAt ?? entry?.firstSeenAt;
  if (!Number.isFinite(completed)) return null;
  const reviewed = entry?.lastReviewedAt;
  return Number.isFinite(reviewed) && reviewed >= completed ? reviewed + 7 * day : completed + 3 * day;
}
