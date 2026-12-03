import { Request, Response, NextFunction } from 'express';

// Bounded, process-local limits for the single-instance demo. No OTP/password is stored.
// A shared store is needed before running multiple API instances.
export function authAttemptLimit(maxPerEmail: number, windowMs = 10 * 60 * 1000) {
  const entries = new Map<string, {count: number; until: number}>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (entries.size >= 10000) for (const [key, entry] of entries) if (entry.until <= now) entries.delete(key);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
    const keys = [`ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`, ...(email ? [`email:${email}`] : [])];
    const blocked = keys.some(key => {
      const entry = entries.get(key);
      return entry && entry.until > now && entry.count >= (key.startsWith('ip:') ? 100 : maxPerEmail);
    });
    if (blocked || entries.size + keys.length > 10000) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({message: 'Too many attempts. Please try again later.'});
    }
    for (const key of keys) {
      const previous = entries.get(key);
      entries.set(key, previous && previous.until > now ? {...previous, count: previous.count + 1} : {count: 1, until: now + windowMs});
    }
    next();
  };
}
