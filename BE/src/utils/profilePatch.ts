// Both profile routes share the same allowlist; never pass req.body to Prisma.
export function profilePatch(body: Record<string, unknown> = {}) {
  const limits: Record<string, number> = { name: 191, phone: 191, address: 1024 };
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid profile data');
  const patch: Record<string, string> = {};
  for (const key of Object.keys(body)) {
    if (!Object.prototype.hasOwnProperty.call(limits, key)) throw new Error('Only name, phone and address can be updated');
    const value = body[key];
    if (typeof value !== 'string' || !value.trim() || value.trim().length > limits[key]) throw new Error(`Invalid ${key}`);
    patch[key] = value.trim();
  }
  return patch;
}
