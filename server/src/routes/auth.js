
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';
import { createRateLimiter } from '../utils/rateLimit.js';

const router = Router();

// Separate limits for login and signup.
const loginLimiter = createRateLimiter({
  maxEvents: 10,
  windowMs: 15 * 60 * 1000,
});

const signupLimiter = createRateLimiter({
  maxEvents: 5,
  windowMs: 60 * 60 * 1000,
});

function checkRateLimit(limiter, req, res) {
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const result = limiter.check(key);

  if (!result.allowed) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(result.retryAfterMs / 1000)
    );

    res.set('Retry-After', String(retryAfterSeconds));

    res.status(429).json({
      error: 'Too many requests. Please try again later.',
      retryAfterSeconds,
    });

    return false;
  }

  return true;
}

// Signup: maximum 5 attempts per IP per hour.
router.post('/signup', async (req, res) => {
  if (!checkRateLimit(signupLimiter, req, res)) {
    return;
  }

  try {
    const { email, password, name } = req.body || {};

    if (
      !email ||
      typeof email !== 'string' ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    ) {
      return res.status(400).json({
        error: 'Valid email is required',
      });
    }

    if (
      typeof password !== 'string' ||
      password.length < 6 ||
      password.length > 128
    ) {
      return res.status(400).json({
        error: 'Password must be between 6 and 128 characters',
      });
    }

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 80
    ) {
      return res.status(400).json({
        error: 'Name must be between 1 and 80 characters',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existing = await User.findOne({
      email: normalizedEmail,
    });

    if (existing) {
      return res.status(409).json({
        error: 'Email already registered',
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Public signup must never allow users to assign themselves admin.
    const user = await User.create({
      email: normalizedEmail,
      passwordHash,
      name: name.trim(),
      role: 'fan',
    });

    const token = signAuthToken(user);

    return res.status(201).json({
      token,
      user: user.toPublicJSON(),
    });
  } catch (err) {
    console.error('Signup error:', err);

    return res.status(500).json({
      error: 'Internal server error',
    });
  }
});

// Login: maximum 10 attempts per IP per 15 minutes.
router.post('/login', async (req, res) => {
  if (!checkRateLimit(loginLimiter, req, res)) {
    return;
  }

  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== 'string' ||
      !email.trim() ||
      email.length > 254 ||
      typeof password !== 'string' ||
      !password ||
      password.length > 128
    ) {
      return res.status(400).json({
        error: 'Valid email and password are required',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const user = await User.findOne({
      email: normalizedEmail,
    });

    // Keep the same response for unknown email and incorrect password.
    if (!user) {
      return res.status(401).json({
        error: 'Invalid email or password',
      });
    }

    const valid = await bcrypt.compare(
      password,
      user.passwordHash
    );

    if (!valid) {
      return res.status(401).json({
        error: 'Invalid email or password',
      });
    }

    const token = signAuthToken(user);

    return res.json({
      token,
      user: user.toPublicJSON(),
    });
  } catch (err) {
    console.error('Login error:', err);

    return res.status(500).json({
      error: 'Internal server error',
    });
  }
});

// Get the currently authenticated user.
router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
  });
});

export default router;
