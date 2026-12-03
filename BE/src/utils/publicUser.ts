// Public account responses do not contain auth tokens or Chat key envelopes.
// Chat's authenticated key-recovery endpoint remains separate.
const fields = ['id', 'name', 'email', 'phone', 'address', 'role', 'points',
  'avatarId', 'avatar', 'managedBranch', 'isVerified', 'createdAt', 'updatedAt', 'c2cReputation'] as const;
export function toPublicUser<T extends object>(user: T | null): Pick<T, Extract<keyof T, typeof fields[number]>> | null {
  if (user === null) return null;
  const result: Record<string, unknown> = {};
  for (const field of fields) if (Object.prototype.hasOwnProperty.call(user, field)) result[field] = (user as Record<string, unknown>)[field];
  return result as Pick<T, Extract<keyof T, typeof fields[number]>>;
}
