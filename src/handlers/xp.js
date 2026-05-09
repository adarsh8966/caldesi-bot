const { upsertProfile, upsertDailyLog, getTodayIST } = require('../services/supabase');

const XP_EVENTS = {
  meal_logged:      5,
  protein_goal_hit: 20,
  calorie_goal_hit: 30,
  streak_day:       10,
  weight_logged:    5,
  all_meals_logged: 10,
  festival_bonus:   10,
};

const LEVEL_TITLES = [
  { minLevel: 50, title: 'Legend 🚀' },
  { minLevel: 20, title: 'Elite 🏆' },
  { minLevel: 10, title: 'Dedicated 🔥' },
  { minLevel: 5,  title: 'Consistent 💪' },
  { minLevel: 0,  title: 'Beginner 🌱' },
];

function getLevelTitle(totalXp) {
  const level = Math.floor(totalXp / 100);
  const entry = LEVEL_TITLES.find((l) => level >= l.minLevel);
  return { level, title: entry ? entry.title : 'Beginner 🌱' };
}

async function awardXP(whatsappNumber, profile, events = []) {
  let gained = 0;
  const eventLog = {};
  for (const event of events) {
    const pts = XP_EVENTS[event] || 0;
    gained += pts;
    eventLog[event] = pts;
  }
  if (!gained) return { gained: 0, total: profile.total_xp, ...getLevelTitle(profile.total_xp) };

  const newTotal = (profile.total_xp || 0) + gained;
  const { level, title } = getLevelTitle(newTotal);

  await upsertProfile(whatsappNumber, {
    total_xp: newTotal,
    current_level: level,
  });

  const today = getTodayIST();
  await upsertDailyLog(whatsappNumber, today, {
    daily_xp: (profile.daily_xp || 0) + gained,
    xp_events: eventLog,
  });

  return { gained, total: newTotal, level, title };
}

function formatXPLine(gained, total, title) {
  return `+${gained} XP · ${total} XP total · ${title}`;
}

module.exports = { awardXP, getLevelTitle, formatXPLine, XP_EVENTS };
