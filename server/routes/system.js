import express from 'express';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// Public health check endpoint (no authentication required)
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});

// System update endpoint
router.post('/api/system/update', authenticateToken, async (req, res) => {
  try {
    // Get the project root directory (parent of server directory)
    const projectRoot = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..');

    console.log('Starting system update from directory:', projectRoot);

    // Run the update command
    const updateCommand = 'git checkout main && git pull && npm install';

    const child = spawn('sh', ['-c', updateCommand], {
      cwd: projectRoot,
      env: process.env
    });

    let output = '';
    let errorOutput = '';

    child.stdout.on('data', (data) => {
      const text = data.toString();
      output += text;
      console.log('Update output:', text);
    });

    child.stderr.on('data', (data) => {
      const text = data.toString();
      errorOutput += text;
      console.error('Update error:', text);
    });

    child.on('close', (code) => {
      if (code === 0) {
        res.json({
          success: true,
          output: output || 'Update completed successfully',
          message: 'Update completed. Please restart the server to apply changes.'
        });
      } else {
        res.status(500).json({
          success: false,
          error: 'Update command failed',
          output: output,
          errorOutput: errorOutput
        });
      }
    });

    child.on('error', (error) => {
      console.error('Update process error:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    });

  } catch (error) {
    console.error('System update error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

export default router;