const {
  getYesterdayLogs,
  saveMealTemplate,
  getMealTemplates,
  getMealTemplateByName,
} = require('../services/supabase');

const TEMPLATE_TRIGGERS = [
  /same as yesterday/i,
  /repeat (breakfast|lunch|dinner)/i,
  /yesterday'?s? (breakfast|lunch|dinner|meals?)/i,
  /load (.+)/i,
];

function isTemplateTrigger(text) {
  return TEMPLATE_TRIGGERS.some((r) => r.test(text));
}

async function handleTemplateRequest(text, profile) {
  const whatsappNumber = profile.whatsapp_number;

  // "load [name]" → look up named template
  const loadMatch = text.match(/load (.+)/i);
  if (loadMatch) {
    const name = loadMatch[1].trim();
    const tmpl = await getMealTemplateByName(whatsappNumber, name);
    if (!tmpl) return `Template "${name}" not found. Type 'my templates' to see your saved templates.`;
    return formatTemplatePreview(tmpl.meals, tmpl.name, tmpl.total_calories);
  }

  // "same as yesterday" / "yesterday's X" → fetch live from food_logs
  const logs = await getYesterdayLogs(whatsappNumber);
  if (!logs || logs.length === 0) return "No logs found for yesterday. Let's start fresh today!";

  const allItems = logs.flatMap((l) => l.food_items || []);
  const totalCalories = logs.reduce((s, l) => s + (l.total_calories || 0), 0);

  return formatTemplatePreview(allItems, "yesterday's log", totalCalories, true);
}

function formatTemplatePreview(items, label, totalCalories, showExcludeHint = false) {
  const lines = items.map(
    (item, i) => `${i + 1}. 🍛 ${item.name} (${item.quantity}) — ${Math.round(item.calories)} kcal`
  );
  let msg = `Here's ${label} (${Math.round(totalCalories)} kcal total):\n`;
  msg += lines.join('\n');
  msg += '\n\nLog everything? Reply Y, or reply numbers to exclude (e.g. \'3\' to skip rice)';
  if (showExcludeHint) msg += '\n\nTo save as template: type \'save as [name]\'';
  return { msg, items, totalCalories };
}

async function saveMealTemplateFromItems(whatsappNumber, name, items, totalCalories) {
  await saveMealTemplate(whatsappNumber, name, items, totalCalories);
  return `Saved as '${name}' ✅ (${items.length} items, ${Math.round(totalCalories)} kcal).\nLoad anytime with 'load ${name.toLowerCase()}'`;
}

async function listTemplates(whatsappNumber) {
  const templates = await getMealTemplates(whatsappNumber);
  if (!templates.length) return "You have no saved templates yet. Log a meal and say 'save as [name]' to create one.";
  const lines = templates.map((t) => `• ${t.name} (${Math.round(t.total_calories || 0)} kcal)`);
  return 'Your saved templates:\n' + lines.join('\n') + "\n\nLoad any with 'load [name]'";
}

module.exports = {
  isTemplateTrigger,
  handleTemplateRequest,
  saveMealTemplateFromItems,
  listTemplates,
};
