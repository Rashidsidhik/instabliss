import dns from 'node:dns';

dns.setServers(['8.8.8.8', '8.8.4.4']);
import 'dotenv/config';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import Share from './models/Share.js';

const app = express();
const port = process.env.PORT || 4000;
const clientDist = fileURLToPath(new URL('../client/dist/', import.meta.url));

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '10kb' }));

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

const validToken = (token) => /^[a-f0-9]{48}$/.test(token);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.post('/api/shares', asyncRoute(async (req, res) => {
  const label = typeof req.body?.label === 'string'
    ? req.body.label.trim().slice(0, 60)
    : '';

  const token = crypto.randomBytes(24).toString('hex');
  const share = await Share.create({ token, label });

  res.status(201).json({ token: share.token });
}));

app.get('/api/shares/:token', asyncRoute(async (req, res) => {
  if (!validToken(req.params.token)) {
    return res.status(404).json({ error: 'This link is invalid.' });
  }

  const share = await Share.findOne({ token: req.params.token }).lean();

  if (!share) {
    return res.status(404).json({ error: 'This link is invalid.' });
  }

  res.json({
    status: share.status,
    label: share.label,
    ...(share.status === 'shared'
      ? {
          latitude: share.latitude,
          longitude: share.longitude,
          accuracy: share.accuracy,
          sharedAt: share.sharedAt
        }
      : {})
  });
}));

app.get('/api/admin/locations', asyncRoute(async (req, res) => {
  const expectedKey = "password";

  const suppliedKey = req.get('x-admin-key') || '';
  const expected = Buffer.from(expectedKey);
  const supplied = Buffer.from(suppliedKey);

  const keyIsValid =
    expected.length === supplied.length &&
    crypto.timingSafeEqual(expected, supplied);

  if (!keyIsValid) {
    return res.status(401).json({ error: 'The admin key is incorrect.' });
  }

  const locations = await Share.find({ status: 'shared' })
    .select('label latitude longitude accuracy sharedAt')
    .sort({ sharedAt: -1 })
    .lean();

  res.json({ locations });
}));

app.post('/api/shares/:token/location', asyncRoute(async (req, res) => {
  const { latitude, longitude, accuracy } = req.body || {};

  if (!validToken(req.params.token)) {
    return res.status(404).json({ error: 'This link is invalid or has expired.' });
  }

  if (
    ![latitude, longitude, accuracy].every(Number.isFinite) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    accuracy < 0
  ) {
    return res.status(400).json({ error: 'Location data is invalid.' });
  }

  const share = await Share.findOneAndUpdate(
    { token: req.params.token },
    {
      $set: {
        latitude,
        longitude,
        accuracy,
        status: 'shared',
        sharedAt: new Date()
      }
    },
    { new: true }
  );

  if (!share) {
    return res.status(404).json({ error: 'This link is invalid.' });
  }

  res.json({ status: 'shared' });
}));

app.post('/api/shares/:token/decline', asyncRoute(async (req, res) => {
  if (!validToken(req.params.token)) {
    return res.status(404).json({ error: 'This link is invalid or has expired.' });
  }

  const share = await Share.findOneAndUpdate(
    { token: req.params.token, status: 'waiting' },
    { $set: { status: 'declined' } },
    { new: true }
  );

  if (!share) {
    return res.status(409).json({
      error: 'This request has already been answered.'
    });
  }

  res.json({ status: 'declined' });
}));

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use(express.static(clientDist));
app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({
    error: 'Something went wrong. Please try again.'
  });
});

// MongoDB Atlas connection
mongoose.connect(
  'mongodb+srv://rashidps44:eKqrd1QvKeyq4p7d@cluster0.0i0pqds.mongodb.net/whereby?retryWrites=true&w=majority'
)
  .then(async () => {
    console.log('Connected to MongoDB Atlas successfully');

    await Share.collection.dropIndex('expiresAt_1').catch(() => {});

    app.listen(port, () => {
      console.log(`Whereby API listening on http://localhost:${port}`);
    });
  })
  .catch((error) => {
    console.error('MongoDB Atlas connection failed:', error.message);
    process.exit(1);
  });
