const { upsertNotificationPrefs, getNotificationPrefs } = require('../services/supabase');

const OPT_OUT_MAP = {
  'stop reminders': { all_off: true },
  'stop morning':   { morning: false },
  'stop lunch':     { lunch: false },
  'stop streak alerts': { streak_risk: false },
  'stop daily':     { daily_summary: false },
  'stop weekly':    { weekly: false },
};

const PAUSE_COMMANDS = ['pause', 'snooze'];

function isNotificationCommand(text) {
  const lower = text.toLowerCase().trim();
  return (
    lower === 'reminder settings' ||
    Object.keys(OPT_OUT_MAP).some((k) => lower.includes(k)) ||
    PAUSE_COMMANDS.some((k) => lower === k)
  );
}

async function handleNotificationCommand(text, profile) {
  const lower = text.toLowerCase().trim();
  const whatsappNumber = profile.whatsapp_number;

  if (lower === 'reminder settings') {
    const prefs = await getNotificationPrefs(whatsappNumber);
    return formatPrefsStatus(prefs);
  }

  for (const [cmd, update] of Object.entries(OPT_OUT_MAP)) {
    if (lower.includes(cmd)) {
      await upsertNotificationPrefs(whatsappNumber, update);
      if (update.all_off) return 'All reminders stopped ✅\nType \'reminder settings\' to see what\'s on/off.';
      const key = Object.keys(update)[0].replace(/_/g, ' ');
      return `${key} reminders turned off ✅\nType 'reminder settings' to manage others.`;
    }
  }

  if (PAUSE_COMMANDS.some((k) => lower === k)) {
    const resumeAt = new Date();
    resumeAt.setDate(resumeAt.getDate() + 7);
    await upsertNotificationPrefs(whatsappNumber, { all_off: true });
    return `Reminders paused for 7 days ✅ (resumes ${resumeAt.toLocaleDateString('en-IN')})\nType 'reminder settings' to resume early.`;
  }

  return null;
}

function formatPrefsStatus(prefs) {
  if (!prefs) prefs = {};
  const status = (on) => (on !== false ? '✅ ON' : '❌ OFF');
  return `Your reminder settings:\n\n` +
    `☀️ Morning check-in (8am): ${status(prefs.morning)}\n` +
    `🍽️ Lunch nudge (1pm): ${status(prefs.lunch)}\n` +
    `🔥 Streak at-risk (8pm): ${status(prefs.streak_risk)}\n` +
    `📊 Daily summary (9pm): ${status(prefs.daily_summary)}\n` +
    `📈 Weekly summary (Sun): ${status(prefs.weekly)}\n\n` +
    `Type 'stop [type]' to turn off, or 'stop reminders' for all.`;
}

module.exports = { isNotificationCommand, handleNotificationCommand };
