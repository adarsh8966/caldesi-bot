const { upsertProfile, getTodayIST, subtractDays } = require('../services/supabase');

async function calcStreakWithGrace(whatsappNumber, profile) {
  const today = getTodayIST();

  // Anti-backfill: already logged today, return current streak unchanged
  if (profile.last_logged_date === today) return profile.current_streak;

  const yesterday   = subtractDays(today, 1);
  const twoDaysAgo  = subtractDays(today, 2);

  let newStreak;
  if (profile.last_logged_date === yesterday) {
    newStreak = (profile.current_streak || 0) + 1;
  } else if (profile.last_logged_date === twoDaysAgo && (profile.current_streak || 0) > 0) {
    newStreak = profile.current_streak + 1;    // 1-day grace
  } else {
    newStreak = 1;
  }

  const longestStreak = Math.max(newStreak, profile.longest_streak || 0);
  await upsertProfile(whatsappNumber, {
    current_streak: newStreak,
    longest_streak: longestStreak,
    last_logged_date: today,
  });

  return newStreak;
}

function formatStreakMessage(streak) {
  if (!streak || streak < 2) return '';
  const milestones = { 7: '🏆 One week streak!', 30: '💪 30 days!', 100: '🚀 100 days!' };
  const milestone = milestones[streak];
  if (milestone) return `\n${milestone}`;
  return `\n🔥 Day ${streak} streak — keep it up!`;
}

module.exports = { calcStreakWithGrace, formatStreakMessage };
