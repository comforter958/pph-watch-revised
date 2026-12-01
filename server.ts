import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { MaCareDatabase } from './server/db';
import type { RawTelemetryInput, RuleConfig } from './src/core/types';

const PORT = 3000;

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  const db = new MaCareDatabase();

  // Periodic live heartbeat for simulated ward nodes (keeps valid demo beds fresh while preserving manual test vectors)
  const heartbeatInterval = setInterval(() => {
    db.tickLiveSimulatedNodes(Date.now());
  }, 15_000);
  heartbeatInterval.unref();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverTime: Date.now() });
  });

  app.get('/api/state', (_req, res) => {
    db.tickLiveSimulatedNodes(Date.now());
    res.json(db.getWardState(Date.now()));
  });

  app.post('/api/telemetry', (req, res) => {
    const body = req.body as RawTelemetryInput | undefined;
    if (!body || !body.patientId || typeof body.patientId !== 'string') {
      res.status(400).json({ error: 'patientId is required' });
      return;
    }
    const result = db.ingestTelemetry(body);
    res.json({
      patient: result.patient,
      alertCreated: result.alertCreated,
      state: db.getWardState(),
    });
  });

  app.post('/api/alerts/:id/ack', (req, res) => {
    const { id } = req.params;
    const { acknowledgedBy, ackNote } = (req.body ?? {}) as {
      acknowledgedBy?: string;
      ackNote?: string;
    };
    const updated = db.acknowledgeAlert(
      id,
      acknowledgedBy ?? 'Midwife on Duty',
      ackNote ?? ''
    );
    if (!updated) {
      res.status(404).json({ error: `Alert ${id} not found` });
      return;
    }
    res.json({ alert: updated, state: db.getWardState() });
  });

  app.post('/api/alerts/:id/confirm-delivery', (req, res) => {
    const { id } = req.params;
    const updated = db.confirmHandsetDelivery(id);
    if (!updated) {
      res.status(400).json({
        error: `Alert ${id} must be SUBMITTED_TO_MODEM before handset delivery confirmation`,
      });
      return;
    }
    res.json({ alert: updated, state: db.getWardState() });
  });

  app.post('/api/gsm/status', (req, res) => {
    const { online } = (req.body ?? {}) as { online?: boolean };
    if (typeof online !== 'boolean') {
      res.status(400).json({ error: 'boolean field "online" is required' });
      return;
    }
    db.setGsmOnline(online);
    res.json({ gsmOnline: online, state: db.getWardState() });
  });

  app.post('/api/gsm/flush', (_req, res) => {
    const gsmOnline = db.getGsmOnline();
    if (!gsmOnline) {
      res.status(409).json({
        error: 'GSM link is currently OFFLINE. Restore cellular link before flushing queued alerts.',
        state: db.getWardState(),
      });
      return;
    }
    const { flushedIds } = db.flushGsmQueue();
    res.json({ flushedIds, state: db.getWardState() });
  });

  app.put('/api/rules', (req, res) => {
    const { rules } = (req.body ?? {}) as { rules?: RuleConfig[] };
    if (!Array.isArray(rules)) {
      res.status(400).json({ error: 'rules array is required' });
      return;
    }
    db.updateRules(rules);
    res.json({ state: db.getWardState() });
  });

  app.post('/api/reset-demo', (_req, res) => {
    db.resetDemoData(Date.now());
    res.json({ state: db.getWardState() });
  });

  // Expose firmware & python test script files read-only for the in-app engineering inspector
  app.get('/api/artifacts', (_req, res) => {
    const readSafe = (relPath: string) => {
      const fullPath = path.resolve(process.cwd(), relPath);
      return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf-8') : '';
    };
    res.json({
      files: [
        { path: 'firmware/README.md', language: 'markdown', content: readSafe('firmware/README.md') },
        { path: 'firmware/include/config.h', language: 'cpp', content: readSafe('firmware/include/config.h') },
        { path: 'firmware/include/types.h', language: 'cpp', content: readSafe('firmware/include/types.h') },
        { path: 'firmware/src/sensors.h', language: 'cpp', content: readSafe('firmware/src/sensors.h') },
        { path: 'firmware/src/sensors.cpp', language: 'cpp', content: readSafe('firmware/src/sensors.cpp') },
        { path: 'firmware/src/rule_engine.h', language: 'cpp', content: readSafe('firmware/src/rule_engine.h') },
        { path: 'firmware/src/rule_engine.cpp', language: 'cpp', content: readSafe('firmware/src/rule_engine.cpp') },
        { path: 'firmware/src/sms_queue.h', language: 'cpp', content: readSafe('firmware/src/sms_queue.h') },
        { path: 'firmware/src/sms_queue.cpp', language: 'cpp', content: readSafe('firmware/src/sms_queue.cpp') },
        { path: 'firmware/src/main.cpp', language: 'cpp', content: readSafe('firmware/src/main.cpp') },
        { path: 'tests/python/test_vectors.py', language: 'python', content: readSafe('tests/python/test_vectors.py') },
        { path: 'tests/python/serial_injector.py', language: 'python', content: readSafe('tests/python/serial_injector.py') },
      ],
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MaCare Watch local server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MaCare Watch server:', err);
  process.exit(1);
});
