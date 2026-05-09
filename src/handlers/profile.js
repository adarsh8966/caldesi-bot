const {
  upsertProfile,
  setConversationState,
  logWeightHistory,
} = require('../services/supabase');
const { calcTargets, calcMacros } = require('../services/tdee');

const UPDATE_KEYWORDS = {
  weight: /update weight|new weight|i'?m now|lost weight|gained weight/i,
  goal:   /update goal|change goal/i,
  activity: /update activity|gym frequency|more active/i,
  name:   /update name|change name/i,
  calories: /set my calories|manual calorie|calorie target/i,
  diet:   /update diet|change diet|diet preference/i,
};

const GOALS      = { '1': 'lose', '2': 'gain', '3': 'maintain' };
const ACTIVITIES = { '1': 'sedentary', '2': 'light', '3': 'moderate', '4': 'active' };
const DIETS = {
  '1': 'standard', '2': 'vegetarian', '3': 'vegan',
  '4': 'jain', '5': 'high_protein', '6': 'intermittent_fasting',
};
const DIET_LABELS = {
  standard: 'Standard', vegetarian: 'Vegetarian', vegan: 'Vegan',
  jain: 'Jain', high_protein: 'High Protein', intermittent_fasting: 'Intermittent Fasting',
};
const GOAL_LABELS    = { lose: 'Lose weight', gain: 'Build muscle', maintain: 'Stay healthy' };
const ACTIVITY_LABELS = {
  sedentary: 'Sedentary — desk job', light: 'Light — gym 1–3x/week',
  moderate: 'Moderate — gym 3–5x/week', active: 'Active — gym 6–7x/week',
};

function detectUpdateIntent(text) {
  const lower = text.toLowerCase();
  if (/^(update|settings?|profile|change)$/i.test(lower.trim())) return 'menu';
  for (const [key, regex] of Object.entries(UPDATE_KEYWORDS)) {
    if (regex.test(lower)) return key;
  }
  return null;
}

function buildSettingsMenu(profile) {
  return (
    `What would you like to update? ⚙️\n\n` +
    `1️⃣ Weight (current: ${profile.weight_kg} kg)\n` +
    `2️⃣ Goal (current: ${GOAL_LABELS[profile.goal] || profile.goal})\n` +
    `3️⃣ Activity level (current: ${ACTIVITY_LABELS[profile.activity_level] || profile.activity_level})\n` +
    `4️⃣ Name (current: ${profile.name})\n` +
    `5️⃣ Daily calorie target (manual override)\n` +
    `6️⃣ Diet preference (current: ${DIET_LABELS[profile.diet_preference] || 'Standard'})\n\n` +
    `Reply with a number, or type what you want to change.`
  );
}

async function handleProfileUpdate(step, text, profile) {
  const whatsappNumber = profile.whatsapp_number;
  const msg = text.trim();

  switch (step) {
    case 'updating_weight': {
      // Inline: "I'm now 83kg"
      const kgMatch = msg.match(/(\d+(?:\.\d+)?)\s*kg?/i) || msg.match(/^(\d+(?:\.\d+)?)$/);
      const weight = kgMatch ? parseFloat(kgMatch[1]) : NaN;
      if (isNaN(weight) || weight < 20 || weight > 300) {
        return { reply: "Please enter a valid weight in kg (e.g. 83).", nextStep: 'updating_weight' };
      }
      const oldWeight = profile.weight_kg;
      const updatedProfile = { ...profile, weight_kg: weight };
      const targets = calcTargets(updatedProfile);
      await upsertProfile(whatsappNumber, {
        weight_kg: weight,
        daily_calorie_target: targets.calories,
        protein_target_g: targets.protein,
        calorie_target_manual_override: false,
      });
      await logWeightHistory(whatsappNumber, weight);
      await setConversationState(whatsappNumber, { current_step: 'active' });
      const diff = weight < oldWeight ? `Down from ${oldWeight} kg → ${weight} kg.` : `Updated to ${weight} kg.`;
      return {
        reply: `Updated! 💪 ${diff}\n\nNew daily calorie target: ${targets.calories} kcal\nProtein target: ${targets.protein}g/day`,
        nextStep: 'active',
      };
    }

    case 'updating_goal': {
      const goal = GOALS[msg];
      if (!goal) return { reply: 'Please reply with 1 (Lose), 2 (Build muscle), or 3 (Stay healthy).', nextStep: 'updating_goal' };
      const updatedProfile = { ...profile, goal };
      const targets = calcTargets(updatedProfile);
      await upsertProfile(whatsappNumber, {
        goal,
        daily_calorie_target: targets.calories,
        protein_target_g: targets.protein,
        calorie_target_manual_override: false,
      });
      await setConversationState(whatsappNumber, { current_step: 'active' });
      return {
        reply: `Goal updated to: ${GOAL_LABELS[goal]} 💪\n\nNew daily calorie target: ${targets.calories} kcal\nProtein target: ${targets.protein}g/day`,
        nextStep: 'active',
      };
    }

    case 'updating_activity': {
      const activity = ACTIVITIES[msg];
      if (!activity) return { reply: 'Please reply with 1, 2, 3, or 4.', nextStep: 'updating_activity' };
      const updatedProfile = { ...profile, activity_level: activity };
      const targets = calcTargets(updatedProfile);
      await upsertProfile(whatsappNumber, {
        activity_level: activity,
        daily_calorie_target: targets.calories,
        protein_target_g: targets.protein,
        calorie_target_manual_override: false,
      });
      await setConversationState(whatsappNumber, { current_step: 'active' });
      return {
        reply: `Updated to ${ACTIVITY_LABELS[activity]} 🔥\n\nNew daily calorie target: ${targets.calories} kcal\n(Recalculated based on your weight and goal.)\n\nKeep sending those meals!`,
        nextStep: 'active',
      };
    }

    case 'updating_name': {
      const name = msg.split(' ')[0];
      await upsertProfile(whatsappNumber, { name });
      await setConversationState(whatsappNumber, { current_step: 'active' });
      return { reply: `Name updated to ${name} ✅`, nextStep: 'active' };
    }

    case 'updating_calories_manual': {
      const cal = parseInt(msg);
      if (isNaN(cal) || cal < 800 || cal > 5000) {
        return { reply: 'Please enter a calorie target between 800 and 5000.', nextStep: 'updating_calories_manual' };
      }
      const macros = calcMacros(cal, profile.diet_preference);
      await upsertProfile(whatsappNumber, {
        daily_calorie_target: cal,
        protein_target_g: macros.protein,
        calorie_target_manual_override: true,
      });
      await setConversationState(whatsappNumber, { current_step: 'active' });
      return {
        reply: `Done! Daily target set to ${cal} kcal manually.\nProtein target: ${macros.protein}g/day.\n\n(Note: Type 'update activity' to recalculate automatically.)`,
        nextStep: 'active',
      };
    }

    case 'updating_diet': {
      const diet = DIETS[msg];
      if (!diet) return { reply: 'Please reply with a number from 1 to 6.', nextStep: 'updating_diet' };
      const updatedProfile = { ...profile, diet_preference: diet };
      const targets = calcTargets(updatedProfile);
      await upsertProfile(whatsappNumber, {
        diet_preference: diet,
        daily_calorie_target: targets.calories,
        protein_target_g: targets.protein,
      });
      await setConversationState(whatsappNumber, { current_step: 'active' });
      return {
        reply: `Diet preference updated to ${DIET_LABELS[diet]} ✅\nNew macro targets: P ${targets.protein}g | C ${targets.carbs}g | F ${targets.fat}g (at ${targets.calories} kcal)`,
        nextStep: 'active',
      };
    }

    default:
      return { reply: "Type 'update' to see settings options.", nextStep: 'active' };
  }
}

// Handles the settings menu digit selection (1–6)
async function handleSettingsMenuSelection(msg, profile) {
  const whatsappNumber = profile.whatsapp_number;
  const choice = msg.trim();

  const stepMap = {
    '1': { step: 'updating_weight',          prompt: "What's your current weight now? (in kg)" },
    '2': { step: 'updating_goal',            prompt: "What's your new goal?\n1️⃣ Lose weight\n2️⃣ Build muscle\n3️⃣ Stay healthy" },
    '3': { step: 'updating_activity',        prompt: "How active are you now?\n1️⃣ Sedentary — desk job, little exercise\n2️⃣ Light — gym 1–3x/week\n3️⃣ Moderate — gym 3–5x/week\n4️⃣ Active — gym 6–7x/week or physical job" },
    '4': { step: 'updating_name',            prompt: "What would you like your name to be?" },
    '5': { step: 'updating_calories_manual', prompt: "What would you like your daily calorie target to be? (in kcal)" },
    '6': { step: 'updating_diet',            prompt: "What's your diet style?\n1️⃣ Standard (anything goes)\n2️⃣ Vegetarian\n3️⃣ Vegan\n4️⃣ Jain (no root vegetables)\n5️⃣ High protein\n6️⃣ Intermittent fasting (16:8)" },
  };

  const entry = stepMap[choice];
  if (!entry) return null;

  await setConversationState(whatsappNumber, { current_step: entry.step });
  return entry.prompt;
}

module.exports = {
  detectUpdateIntent,
  buildSettingsMenu,
  handleProfileUpdate,
  handleSettingsMenuSelection,
};
