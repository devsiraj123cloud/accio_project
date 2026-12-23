import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

/**
 * Ensures a default admin account exists for local dev and admin-only endpoints.
 */
export async function seedAdminIfNeeded() {
  const email = (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD || 'admin123';

  const existing = await User.findOne({ email });
  if (existing) return existing;

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await User.create({
    email,
    passwordHash,
    name: 'Match Admin',
    role: 'admin',
  });
  console.log(`Seeded admin account: ${email}`);
  return admin;
}
