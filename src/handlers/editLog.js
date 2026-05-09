const { reanalyseItem, analyseNewItem } = require('../services/claude');
const {
  setConversationState,
  clearPendingLog,
  saveFoodLog,
  getTodayLogs,
  getTodayIST,
  upsertDailyLog,
} = require('../services/supabase');
const { calcStreakWithGrace, formatStreakMessage } = require('./streak');
const { awardXP, formatXPLine } = require('./xp');

async function handleEditing(text, pendingLog, profile) {
  const msg = text.trim().toLowerCase();
  const whatsappNumber = profile.whatsapp_number;

  // ── Cancel ──────────────────────────────────────────────────────────────────
  if (msg === 'cancel') {
    await clearPendingLog(whatsappNumber);
    return 'Log cancelled — nothing saved. ❌';
  }

  // ── Confirm ──────────────────────────────────────────────────────────────────
  if (msg === 'ok' || msg === 'done' || msg === 'yes' || msg === 'y') {
    return confirmAndSave(pendingLog, profile);
  }

  // ── Ghee/oil add-on ───────────────────────────────────────────────────────
  if (msg === 'g' || msg === 'o' || msg === 'n') {
    if (msg === 'n') {
      return confirmAndSave(pendingLog, profile);
    }
    const extra = msg === 'g' ? { name: 'Ghee (1 tsp)', calories: 45, protein: 0, carbs: 0, fat: 5, quantity: '1 tsp', confidence: 'high' }
                              : { name: 'Oil (1 tsp)', calories: 40, protein: 0, carbs: 0, fat: 5, quantity: '1 tsp', confidence: 'high' };
    const updatedLog = addItem(pendingLog, extra);
    await setConversationState(whatsappNumber, {
      pending_log: updatedLog,
      pending_log_created_at: new Date().toISOString(),
    });
    return confirmAndSave(updatedLog, profile);
  }

  // ── Remove item: "remove 2" ───────────────────────────────────────────────
  const removeMatch = msg.match(/^remove\s+(\d+)$/);
  if (removeMatch) {
    const idx = parseInt(removeMatch[1]) - 1;
    if (idx < 0 || idx >= pendingLog.items.length) return `Item ${idx + 1} not found.`;
    const updatedLog = removeItem(pendingLog, idx);
    await setConversationState(whatsappNumber, {
      pending_log: updatedLog,
      pending_log_created_at: new Date().toISOString(),
    });
    return formatUpdatedLog(updatedLog, profile, idx + 1, 'removed');
  }

  // ── Inline edit: "edit 2 roti x3" ────────────────────────────────────────
  const inlineEditMatch = msg.match(/^edit\s+(\d+)\s+(.+)$/);
  if (inlineEditMatch) {
    const idx = parseInt(inlineEditMatch[1]) - 1;
    const correction = inlineEditMatch[2];
    if (idx < 0 || idx >= pendingLog.items.length) return `Item ${idx + 1} not found.`;
    const newItem = await reanalyseItem(pendingLog.items[idx], correction);
    const updatedLog = replaceItem(pendingLog, idx, newItem);
    await setConversationState(whatsappNumber, {
      pending_log: updatedLog,
      pending_log_created_at: new Date().toISOString(),
    });
    return formatUpdatedLog(updatedLog, profile, idx + 1, 'edited');
  }

  // ── Edit request: "edit 2" ────────────────────────────────────────────────
  const editMatch = msg.match(/^edit\s+(\d+)$/);
  if (editMatch) {
    const idx = parseInt(editMatch[1]) - 1;
    if (idx < 0 || idx >= pendingLog.items.length) return `Item ${idx + 1} not found.`;
    const item = pendingLog.items[idx];
    // Store the pending edit target in state
    await setConversationState(whatsappNumber, {
      pending_edit_idx: idx,
      current_step: 'editing_log',
    });
    return `What should item ${idx + 1} (${item.name} ${item.quantity}) be?`;
  }

  // ── Response to "edit N" prompt ───────────────────────────────────────────
  // (State has pending_edit_idx set from previous turn)
  // This is handled by checking conversation_state.pending_edit_idx in the router
  // See webhook handler for this edge case

  // ── Add item: "add mango lassi" ───────────────────────────────────────────
  const addMatch = msg.match(/^add\s+(.+)$/);
  if (addMatch) {
    const desc = addMatch[1];
    const newItem = await analyseNewItem(desc);
    const updatedLog = addItem(pendingLog, newItem);
    await setConversationState(whatsappNumber, {
      pending_log: updatedLog,
      pending_log_created_at: new Date().toISOString(),
    });
    return formatUpdatedLog(updatedLog, profile, pendingLog.items.length + 1, 'added');
  }

  return "Reply 'ok' to save, 'cancel' to discard, 'edit N' to fix an item, 'remove N' to delete, or 'add [food]' to add.";
}

async function handlePendingItemEdit(correction, pendingLog, editIdx, profile) {
  const whatsappNumber = profile.whatsapp_number;
  const newItem = await reanalyseItem(pendingLog.items[editIdx], correction);
  const updatedLog = replaceItem(pendingLog, editIdx, newItem);
  await setConversationState(whatsappNumber, {
    pending_log: updatedLog,
    pending_log_created_at: new Date().toISOString(),
    pending_edit_idx: null,
  });
  return formatUpdatedLog(updatedLog, profile, editIdx + 1, 'edited');
}

async function confirmAndSave(pendingLog, profile) {
  const whatsappNumber = profile.whatsapp_number;
  const today = getTodayIST();

  const todayLogs = await getTodayLogs(whatsappNumber);
  const previousTotal = todayLogs.reduce((s, l) => s + (l.total_calories || 0), 0);

  await saveFoodLog(whatsappNumber, {
    logged_at: new Date().toISOString(),
    meal_type: inferMealType(),
    raw_input: null,
    input_type: 'text',
    food_items: pendingLog.items,
    total_calories: pendingLog.total.calories,
    total_protein: pendingLog.total.protein,
    total_carbs: pendingLog.total.carbs,
    total_fat: pendingLog.total.fat,
    ai_confidence: pendingLog.confidence,
    user_confirmed: true,
    corrected_food_items: pendingLog.items,
    edit_count: pendingLog.edit_count || 0,
  });

  const newTotal = previousTotal + pendingLog.total.calories;

  await upsertDailyLog(whatsappNumber, today, {
    total_calories: newTotal,
    total_protein: (todayLogs.reduce((s, l) => s + (l.total_protein || 0), 0)) + pendingLog.total.protein,
    total_carbs: (todayLogs.reduce((s, l) => s + (l.total_carbs || 0), 0)) + pendingLog.total.carbs,
    total_fat: (todayLogs.reduce((s, l) => s + (l.total_fat || 0), 0)) + pendingLog.total.fat,
  });

  // Streak
  const streak = await calcStreakWithGrace(whatsappNumber, profile);
  const streakMsg = formatStreakMessage(streak);

  // XP
  const xpEvents = ['meal_logged'];
  if (streak > 0) xpEvents.push('streak_day');
  const xpResult = await awardXP(whatsappNumber, profile, xpEvents);
  const xpLine = formatXPLine(xpResult.gained, xpResult.total, xpResult.title);

  await clearPendingLog(whatsappNumber);

  const target = profile.daily_calorie_target || 1850;
  const remaining = target - newTotal;
  const bar = remaining > 0 ? `${Math.round(remaining)} kcal remaining` : `${Math.round(-remaining)} kcal over`;

  let reply = `✅ Saved! ${Math.round(pendingLog.total.calories)} kcal logged.\nDaily total: ${Math.round(newTotal)} / ${target} kcal — ${bar}`;
  reply += streakMsg;
  reply += `\n${xpLine}`;

  return reply;
}

function formatUpdatedLog(log, profile, changedIdx, action) {
  const emojiMap = { edited: '✏️ edited', removed: '❌ removed', added: '➕ added' };
  const lines = log.items.map(
    (item, i) =>
      `${i + 1}️⃣ ${item.name} (${item.quantity}) — ${Math.round(item.calories)} kcal` +
      (i + 1 === changedIdx && action !== 'removed' ? `  ${emojiMap[action] || ''}` : '')
  );

  const target = profile.daily_calorie_target || 1850;
  return (
    `Updated! Here's your revised log 👀\n\n${lines.join('\n')}\n\n` +
    `Total: ${Math.round(log.total.calories)} kcal | ${Math.round(log.total.protein)}g protein | ${Math.round(log.total.carbs)}g carbs | ${Math.round(log.total.fat)}g fat\n\n` +
    `Reply 'ok' to save, or keep editing.`
  );
}

function removeItem(log, idx) {
  const items = [...log.items];
  items.splice(idx, 1);
  return recalcTotal(log, items);
}

function replaceItem(log, idx, newItem) {
  const items = [...log.items];
  items[idx] = newItem;
  return recalcTotal(log, items);
}

function addItem(log, newItem) {
  const items = [...log.items, newItem];
  return recalcTotal(log, items);
}

function recalcTotal(log, items) {
  const total = items.reduce(
    (acc, item) => ({
      calories: acc.calories + (item.calories || 0),
      protein:  acc.protein  + (item.protein  || 0),
      carbs:    acc.carbs    + (item.carbs    || 0),
      fat:      acc.fat      + (item.fat      || 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );
  return { ...log, items, total, edit_count: (log.edit_count || 0) + 1 };
}

function inferMealType() {
  const hour = new Date().getHours();
  if (hour < 10) return 'breakfast';
  if (hour < 14) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}

module.exports = { handleEditing, handlePendingItemEdit, confirmAndSave };
