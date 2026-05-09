require('dotenv').config();
const express = require('express');
const app = express();

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Routes ────────────────────────────────────────────────────────────────────
const webhookRouter = require('./routes/webhook');
app.use('/webhook', webhookRouter);

app.get('/health', (_req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

// ── Cron jobs ─────────────────────────────────────────────────────────────────
const { runMorningCheckin }    = require('./crons/morningCheckin');
const { runLunchNudge }        = require('./crons/lunchNudge');
const { runStreakRisk }         = require('./crons/streakRisk');
const { runDailySummary }      = require('./crons/dailySummary');
const { runWeeklySummary }     = require('./crons/weeklySummary');
const { runWaterNudge }        = require('./crons/waterNudge');
const { runTrialNudge }        = require('./crons/trialNudge');
const { runExpirePendingLogs } = require('./crons/expirePendingLogs');

function scheduleIST(hourIST, minuteIST, fn, label) {
  // Convert IST to UTC: IST = UTC+5:30
  const utcHour   = (hourIST * 60 + minuteIST - 330 + 1440) % 1440;
  const h = Math.floor(utcHour / 60);
  const m = utcHour % 60;

  setInterval(() => {
    const now = new Date();
    if (now.getUTCHours() === h && now.getUTCMinutes() === m) {
      console.log(`[Cron] Running ${label}`);
      fn().catch((e) => console.error(`[Cron] ${label} error:`, e));
    }
  }, 60 * 1000); // check every minute
}

if (process.env.NODE_ENV !== 'test') {
  scheduleIST(8,  0,  runMorningCheckin,    'morningCheckin');
  scheduleIST(13, 0,  runLunchNudge,        'lunchNudge');
  scheduleIST(18, 0,  runWaterNudge,        'waterNudge');
  scheduleIST(20, 0,  runStreakRisk,         'streakRisk');
  scheduleIST(21, 0,  runDailySummary,      'dailySummary');
  scheduleIST(9,  0,  async () => {          // Sunday only
    if (new Date().getDay() === 0) await runWeeklySummary();
  }, 'weeklySummary');
  scheduleIST(10, 0,  runTrialNudge,        'trialNudge');

  // Expire pending logs every 5 minutes
  setInterval(() => {
    runExpirePendingLogs().catch((e) => console.error('[Cron] expirePendingLogs:', e));
  }, 5 * 60 * 1000);
}

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Indian Cal AI bot running on port ${PORT}`);
});

module.exports = app;
