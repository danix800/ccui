import bcrypt from 'bcrypt';
import express from 'express';

import { userDb, db } from '@server/database/db';
import { generateToken, authenticateToken } from '@server/middleware/auth';
import { createLogger } from '@server/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

interface RegisterLoginRequestBody {
  username: string;
  password: string;
}

interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    username: string;
  };
}

interface User {
  id: number;
  username: string;
}

// Check auth status and setup requirements
router.get('/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const hasUsers = await userDb.hasUsers();
    res.json({
      needsSetup: !hasUsers,
      isAuthenticated: false, // Will be overridden by frontend if token exists
    });
  } catch (error) {
    log.error('Auth status error', { err: error });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// User registration (setup) - only allowed if no users exist
router.post(
  '/register',
  async (
    req: Request<UnknownRecord, UnknownRecord, RegisterLoginRequestBody>,
    res: Response
  ): Promise<void> => {
    try {
      const { username, password } = req.body;

      // Validate input
      if (!username || !password) {
        res.status(400).json({ error: 'Username and password are required' });
        return;
      }

      if (username.length < 3 || password.length < 6) {
        res.status(400).json({
          error: 'Username must be at least 3 characters, password at least 6 characters',
        });
        return;
      }

      // Use a transaction to prevent race conditions
      db.prepare('BEGIN').run();
      try {
        // Check if users already exist (only allow one user)
        const hasUsers = userDb.hasUsers();
        if (hasUsers) {
          db.prepare('ROLLBACK').run();
          res.status(403).json({ error: 'User already exists. This is a single-user system.' });
          return;
        }

        // Hash password
        const saltRounds = 12;
        const passwordHash = await bcrypt.hash(password, saltRounds);

        // Create user
        const user = userDb.createUser(username, passwordHash);

        // Generate token
        const token = generateToken({ id: Number(user.id), username: user.username } as User);

        // Update last login
        userDb.updateLastLogin(Number(user.id));

        db.prepare('COMMIT').run();

        res.json({
          success: true,
          user: { id: user.id, username: user.username },
          token,
        });
      } catch (error) {
        db.prepare('ROLLBACK').run();
        throw error;
      }
    } catch (error: unknown) {
      log.error('Registration error', { err: error });
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined;
      if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
        res.status(409).json({ error: 'Username already exists' });
      } else {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  }
);

// User login
router.post(
  '/login',
  async (
    req: Request<UnknownRecord, UnknownRecord, RegisterLoginRequestBody>,
    res: Response
  ): Promise<void> => {
    try {
      const { username, password } = req.body;

      // Validate input
      if (!username || !password) {
        res.status(400).json({ error: 'Username and password are required' });
        return;
      }

      // Get user from database
      const user = userDb.getUserByUsername(username);
      if (!user) {
        res.status(401).json({ error: 'Invalid username or password' });
        return;
      }

      // Verify password
      const isValidPassword = await bcrypt.compare(password, user.password_hash || '');
      if (!isValidPassword) {
        res.status(401).json({ error: 'Invalid username or password' });
        return;
      }

      // Generate token
      const token = generateToken({ id: user.id, username: user.username } as User);

      // Update last login
      userDb.updateLastLogin(user.id as number);

      res.json({
        success: true,
        user: { id: user.id, username: user.username },
        token,
      });
    } catch (_error) {
      log.error('Login error', { err: _error });
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// Get current user (protected route)
router.get('/user', authenticateToken, (req: AuthenticatedRequest, res: Response): void => {
  res.json({
    user: req.user,
  });
});

// Logout (client-side token removal, but this endpoint can be used for logging)
router.post('/logout', authenticateToken, (req: AuthenticatedRequest, res: Response): void => {
  // In a simple JWT system, logout is mainly client-side
  // This endpoint exists for consistency and potential future logging
  res.json({ success: true, message: 'Logged out successfully' });
});

export default router;
