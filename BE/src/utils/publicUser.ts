const privateUserFields = [
  'password',
  'otpCode',
  'otpExpiry',
  'resetToken',
  'resetTokenExpiry',
] as const;

export function toPublicUser<T extends object>(user: T | null) {
  if (user === null) return null;

  const result = { ...user };
  for (const field of privateUserFields) {
    delete (result as Record<string, unknown>)[field];
  }
  return result as Omit<T, typeof privateUserFields[number]>;
}
