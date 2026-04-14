// server/routes/tts.ts
import fs from 'fs';
import os from 'os';
import path from 'path';

import express from 'express';

import { authenticateToken } from '@server/middleware/auth';
import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);
const router = express.Router();

// Lazy-import EdgeTTS to avoid top-level require issues
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let EdgeTTSClass: any = null;
async function getEdgeTTS() {
  if (!EdgeTTSClass) {
    const mod = await import('node-edge-tts');
    EdgeTTSClass = mod.EdgeTTS;
  }
  return EdgeTTSClass;
}

// Hardcoded list of commonly used Edge TTS voices (Microsoft neural voices)
const EDGE_TTS_VOICES = [
  // Chinese
  { id: 'zh-CN-XiaoxiaoNeural', name: 'Xiaoxiao (Female)', lang: 'zh-CN' },
  { id: 'zh-CN-YunxiNeural', name: 'Yunxi (Male)', lang: 'zh-CN' },
  { id: 'zh-CN-YunjianNeural', name: 'Yunjian (Male)', lang: 'zh-CN' },
  { id: 'zh-CN-XiaoyiNeural', name: 'Xiaoyi (Female)', lang: 'zh-CN' },
  { id: 'zh-CN-YunyangNeural', name: 'Yunyang (Male)', lang: 'zh-CN' },
  { id: 'zh-TW-HsiaoChenNeural', name: 'HsiaoChen (Female)', lang: 'zh-TW' },
  { id: 'zh-TW-YunJheNeural', name: 'YunJhe (Male)', lang: 'zh-TW' },
  // English
  { id: 'en-US-AriaNeural', name: 'Aria (Female)', lang: 'en-US' },
  { id: 'en-US-JennyNeural', name: 'Jenny (Female)', lang: 'en-US' },
  { id: 'en-US-GuyNeural', name: 'Guy (Male)', lang: 'en-US' },
  { id: 'en-US-AndrewNeural', name: 'Andrew (Male)', lang: 'en-US' },
  { id: 'en-US-EmmaNeural', name: 'Emma (Female)', lang: 'en-US' },
  { id: 'en-US-BrianNeural', name: 'Brian (Male)', lang: 'en-US' },
  { id: 'en-GB-SoniaNeural', name: 'Sonia (Female)', lang: 'en-GB' },
  { id: 'en-GB-RyanNeural', name: 'Ryan (Male)', lang: 'en-GB' },
  // Japanese
  { id: 'ja-JP-NanamiNeural', name: 'Nanami (Female)', lang: 'ja-JP' },
  { id: 'ja-JP-KeitaNeural', name: 'Keita (Male)', lang: 'ja-JP' },
  // Korean
  { id: 'ko-KR-SunHiNeural', name: 'SunHi (Female)', lang: 'ko-KR' },
  { id: 'ko-KR-InJoonNeural', name: 'InJoon (Male)', lang: 'ko-KR' },
  // Spanish
  { id: 'es-ES-ElviraNeural', name: 'Elvira (Female)', lang: 'es-ES' },
  { id: 'es-ES-AlvaroNeural', name: 'Alvaro (Male)', lang: 'es-ES' },
  // French
  { id: 'fr-FR-DeniseNeural', name: 'Denise (Female)', lang: 'fr-FR' },
  { id: 'fr-FR-HenriNeural', name: 'Henri (Male)', lang: 'fr-FR' },
  // German
  { id: 'de-DE-KatjaNeural', name: 'Katja (Female)', lang: 'de-DE' },
  { id: 'de-DE-ConradNeural', name: 'Conrad (Male)', lang: 'de-DE' },
];

function formatRate(rate: number): string {
  // rate is 0.5–2.0, convert to percentage offset like +10% or -20%
  const pct = Math.round((rate - 1.0) * 100);
  if (pct === 0) return 'default';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function formatVolume(volume: number): string {
  // volume is 0–1, convert to percentage offset
  const pct = Math.round((volume - 1.0) * 100);
  if (pct === 0) return 'default';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

/**
 * GET /api/tts/voices
 * Returns available Edge TTS voices
 */
router.get('/voices', (_req: Request, res: Response) => {
  const voices = EDGE_TTS_VOICES.map((v) => ({
    ...v,
    engineName: 'edge-tts',
  }));
  res.json({ voices });
});

/**
 * POST /api/tts/speak
 * Body: { text, voice?, rate?, volume? }
 * Responds with MP3 audio stream
 */
router.post('/speak', authenticateToken, async (req: Request, res: Response) => {
  const { text, voice, rate, volume } = req.body as {
    text: string;
    voice?: string;
    rate?: number;
    volume?: number;
  };

  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    res.status(400).json({ error: 'text is required' });
    return;
  }

  const voiceId = voice || 'zh-CN-XiaoxiaoNeural';
  const tmpFile = path.join(
    os.tmpdir(),
    `ccui-tts-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`
  );

  log.debug('TTS speak request', { voiceId, textLength: text.length, rate, volume });

  try {
    const EdgeTTS = await getEdgeTTS();
    const tts = new EdgeTTS({
      voice: voiceId,
      outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
      rate: rate !== undefined ? formatRate(rate) : 'default',
      volume: volume !== undefined ? formatVolume(volume) : 'default',
    });

    await tts.ttsPromise(text, tmpFile);

    if (!fs.existsSync(tmpFile)) {
      log.error('TTS output file not found', { tmpFile });
      res.status(500).json({ error: 'TTS generation failed' });
      return;
    }

    const stat = fs.statSync(tmpFile);
    log.info('TTS generated', { voiceId, size: stat.size });

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Accept-Ranges', 'bytes');

    const stream = fs.createReadStream(tmpFile);
    stream.on('end', () => {
      fs.unlink(tmpFile, (err) => {
        if (err) log.warn('failed to delete tmp TTS file', { tmpFile, err: err.message });
      });
    });
    stream.on('error', (err) => {
      log.error('TTS stream error', { err: err.message });
      if (!res.headersSent) {
        res.status(500).json({ error: 'Stream error' });
      }
    });
    stream.pipe(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error('TTS generation error', { err: message });
    // Clean up temp file if it exists
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
    if (!res.headersSent) {
      res.status(500).json({ error: `TTS failed: ${message}` });
    }
  }
});

export default router;
