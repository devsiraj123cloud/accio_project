
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

/**
 * Creates the admin account using credentials supplied through environment
 * variables. Never uses a hardcoded default password.
 */
export async function seedAdminIfNeeded() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'ADMIN_EMAIL and ADMIN_PASSWORD must be configured before starting the server.'
    );
  }

  if (!email.includes('@')) {
    throw new Error('ADMIN_EMAIL must be a valid email address.');
  }

  if (password.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters long.');
  }

  const existing = await User.findOne({ email });

  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error(
        'The configured admin email already belongs to a non-admin account.'
      );
    }

    return existing;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  let admin;
  try {
    admin = await User.create({
      email,
      passwordHash,
      name: 'Match Admin',
      role: 'admin',
    });
  } catch (error) {
    // Multiple production instances may initialize against the same database.
    if (error.code !== 11000) throw error;
    admin = await User.findOne({ email });
    if (!admin || admin.role !== 'admin') throw error;
  }

  if (admin) console.log(`Admin account ready: ${email}`);

  return admin;
}
