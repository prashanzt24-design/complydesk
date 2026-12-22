/**
 * Password rules for passwords a Super Admin sets for a user. Shared by the
 * backend (which enforces them) and the Admin console (which shows them while
 * typing). Firebase may enforce its own policy on top of these.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Plain-language problems with a password; empty when it is acceptable. */
export function passwordProblems(password: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`Use at most ${PASSWORD_MAX_LENGTH} characters`);
  if (!/[a-z]/.test(password)) problems.push("Add a lowercase letter");
  if (!/[A-Z]/.test(password)) problems.push("Add a capital letter");
  if (!/[0-9]/.test(password)) problems.push("Add a number");
  if (/^\s|\s$/.test(password)) problems.push("Remove spaces at the start or end");
  return problems;
}
