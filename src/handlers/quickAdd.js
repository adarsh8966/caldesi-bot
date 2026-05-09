const { getUserPresets, insertPresets } = require('../services/supabase');
const defaultPresets = require('../data/indianPresets.json');

async function getOrSeedPresets(whatsappNumber) {
  let presets = await getUserPresets(whatsappNumber);
  if (presets.length === 0) {
    const rows = defaultPresets.map((p) => ({ whatsapp_number: whatsappNumber, ...p }));
    await insertPresets(rows);
    presets = await getUserPresets(whatsappNumber);
  }
  return presets;
}

function formatPresetsMessage(presets) {
  const lines = presets.map(
    (p, i) => `${i + 1}️⃣ ${p.food_name} (${p.serving_name}) — ${Math.round(p.calories)} kcal`
  );
  return (
    'Quick-add common items:\n' +
    lines.join('\n') +
    "\nOr reply 'skip' to dismiss\n\n(Customise: type 'my presets' to edit this list)"
  );
}

function buildPresetFoodLog(preset) {
  return {
    items: [
      {
        name: preset.food_name,
        quantity: preset.serving_name,
        calories: preset.calories,
        protein: preset.protein || 0,
        carbs: preset.carbs || 0,
        fat: preset.fat || 0,
        confidence: 'high',
      },
    ],
    total: {
      calories: preset.calories,
      protein: preset.protein || 0,
      carbs: preset.carbs || 0,
      fat: preset.fat || 0,
    },
    confidence: 'high',
    notes: 'Quick-add preset',
  };
}

module.exports = { getOrSeedPresets, formatPresetsMessage, buildPresetFoodLog };
