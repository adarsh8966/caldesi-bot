const { analyseFoodImage, analyseFoodText } = require('../services/claude');
const { setConversationState, getTodayLogs, getTodayIST } = require('../services/supabase');
const { downloadMedia } = require('../services/interakt');

const GHEE_CATEGORIES = ['dal', 'sabzi', 'paratha', 'curry', 'sabji'];

function isFoodCategory(items, categories) {
  return items.some((item) => {
    const name = (item.name || '').toLowerCase();
    return categories.some((cat) => name.includes(cat));
  });
}

function formatFoodResult(result, profile, dailyTotal, isOccasion = false) {
  const { items, total, confidence } = result;
  const lines = items.map(
    (item, i) =>
      `${i + 1}️⃣ ${item.name} (${item.quantity}) — ${Math.round(item.calories)} kcal`
  );

  const remaining = (profile.daily_calorie_target || 1850) - dailyTotal - total.calories;
  const percentBar = getPercentBar(dailyTotal + total.calories, profile.daily_calorie_target);

  let msg = `Here's what I see 👀\n\n${lines.join('\n')}\n\n`;
  msg += `Total: ${Math.round(total.calories)} kcal | ${Math.round(total.protein)}g protein | ${Math.round(total.carbs)}g carbs | ${Math.round(total.fat)}g fat\n\n`;
  msg += `Daily total: ${Math.round(dailyTotal + total.calories)} / ${profile.daily_calorie_target || 1850} kcal ${percentBar}\n\n`;

  if (confidence === 'low') {
    msg += `⚠️ Not 100% sure about this one — does it look right?\n\n`;
  }

  msg += `Tap to edit or confirm:\n✏️ Edit an item — reply 'edit 2'\n❌ Remove an item — reply 'remove 3'\n➕ Add missing item — reply 'add pani puri x4'\n✅ Looks right — reply 'ok'`;

  return msg;
}

function getGheePrompt() {
  return `\n\n🧈 Was ghee or oil added?\nReply G (1 tsp ghee +45 kcal), O (1 tsp oil +40 kcal), or N (none/skip)`;
}

function getPercentBar(current, target) {
  if (!target) return '';
  const pct = Math.round((current / target) * 100);
  if (pct >= 100) return '🔴';
  if (pct >= 85) return '🟡';
  return '✅';
}

async function handleFoodImage(mediaUrl, profile) {
  const { data: imageBase64, mimeType } = await downloadMedia(mediaUrl);
  const result = await analyseFoodImage(imageBase64, mimeType);

  const todayLogs = await getTodayLogs(profile.whatsapp_number);
  const dailyTotal = todayLogs.reduce((s, l) => s + (l.total_calories || 0), 0);

  await setConversationState(profile.whatsapp_number, {
    current_step: 'editing_log',
    pending_log: result,
    pending_log_created_at: new Date().toISOString(),
  });

  return formatFoodResult(result, profile, dailyTotal);
}

async function handleFoodText(text, profile) {
  const result = await analyseFoodText(text);

  const todayLogs = await getTodayLogs(profile.whatsapp_number);
  const dailyTotal = todayLogs.reduce((s, l) => s + (l.total_calories || 0), 0);

  await setConversationState(profile.whatsapp_number, {
    current_step: 'editing_log',
    pending_log: result,
    pending_log_created_at: new Date().toISOString(),
  });

  let reply = formatFoodResult(result, profile, dailyTotal);

  // Ghee add-on prompt for text logs of dal/sabzi/paratha/curry
  if (isFoodCategory(result.items, GHEE_CATEGORIES)) {
    reply += getGheePrompt();
  }

  return reply;
}

async function getDailySummary(profile) {
  const logs = await getTodayLogs(profile.whatsapp_number);
  if (!logs.length) return "Nothing logged today yet. Send me your first meal! 🍛";

  const totals = logs.reduce(
    (acc, l) => ({
      cal: acc.cal + (l.total_calories || 0),
      pro: acc.pro + (l.total_protein || 0),
      carbs: acc.carbs + (l.total_carbs || 0),
      fat: acc.fat + (l.total_fat || 0),
    }),
    { cal: 0, pro: 0, carbs: 0, fat: 0 }
  );

  const target = profile.daily_calorie_target || 1850;
  const remaining = target - totals.cal;
  const bar = getPercentBar(totals.cal, target);

  return (
    `📊 Today's summary for ${profile.name || 'you'}:\n\n` +
    `Calories: ${Math.round(totals.cal)} / ${target} kcal ${bar}\n` +
    `Protein: ${Math.round(totals.pro)} / ${profile.protein_target_g || 0}g\n` +
    `Carbs: ${Math.round(totals.carbs)}g | Fat: ${Math.round(totals.fat)}g\n\n` +
    (remaining > 0
      ? `${Math.round(remaining)} kcal remaining today.`
      : `You're ${Math.round(-remaining)} kcal over today.`)
  );
}

async function getWeeklySummary(profile) {
  const { getWeekLogs } = require('../services/supabase');
  const logs = await getWeekLogs(profile.whatsapp_number);
  if (!logs.length) return "No logs this week yet. Start sending your meals!";

  const byDay = {};
  for (const log of logs) {
    const date = new Date(log.logged_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (!byDay[date]) byDay[date] = 0;
    byDay[date] += log.total_calories || 0;
  }

  const days = Object.values(byDay);
  const avg = days.reduce((s, d) => s + d, 0) / days.length;
  const target = profile.daily_calorie_target || 1850;
  const daysOnTarget = days.filter((d) => Math.abs(d - target) <= 150).length;

  return (
    `📈 This week in review, ${profile.name || 'you'}!\n\n` +
    `Average: ${Math.round(avg)} kcal/day (target: ${target})\n` +
    `Days on target: ${daysOnTarget}/${days.length} 🔥\n\n` +
    `Keep it up! 💪`
  );
}

module.exports = { handleFoodImage, handleFoodText, getDailySummary, getWeeklySummary };
