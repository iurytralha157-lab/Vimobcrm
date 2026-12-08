export interface AssigneeCandidate {
  id: string;
  name: string;
  avatar_url: string | null;
}

export function getAvailableAssignees(
  users: readonly AssigneeCandidate[],
  primaryUserId: string,
  draftAssigneeIds: readonly string[],
) {
  return users.filter(
    (user) => user.id !== primaryUserId && !draftAssigneeIds.includes(user.id),
  );
}
