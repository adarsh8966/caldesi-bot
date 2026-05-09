const { setConversationState } = require('../services/supabase');
const { saveRecipe, getRecipeByName } = require('../services/supabase');
const { analyseIngredients } = require('../services/claude');

const RECIPE_TRIGGERS = [
  /i (made|cooked|prepared)/i,
  /home.?cook/i,
  /ghar ka/i,
  /\brecipe\b/i,
  /\bbanaya\b/i,
];

function isRecipeTrigger(text) {
  return RECIPE_TRIGGERS.some((r) => r.test(text));
}

async function handleRecipeFlow(state, text, profile) {
  const whatsappNumber = profile.whatsapp_number;
  const step = state.recipe_step;

  if (!step) {
    // First trigger — ask how many portions
    const food = extractFoodName(text);
    await setConversationState(whatsappNumber, {
      current_step: 'recipe_portions',
      recipe_context: { food_name: food },
    });
    return `How many portions did you make? (e.g. "4 servings", "feeds 3 people")`;
  }

  if (state.current_step === 'recipe_portions') {
    const servings = parseServings(text) || 1;
    const ctx = state.recipe_context || {};
    await setConversationState(whatsappNumber, {
      current_step: 'recipe_ingredients',
      recipe_context: { ...ctx, servings },
    });
    return `What went into it? List ingredients:\n'300g black dal, 50g butter, 200ml cream, onion, tomatoes, spices'\nOr send a photo of the pot / ingredients.`;
  }

  if (state.current_step === 'recipe_ingredients') {
    const ctx = state.recipe_context || {};
    const result = await analyseIngredients(text, ctx.servings || 1);
    const per = result.per_serving;

    await setConversationState(whatsappNumber, {
      current_step: 'recipe_confirm',
      recipe_context: { ...ctx, result },
    });

    return (
      `Estimated for 1 of ${ctx.servings || 1} serving(s):\n` +
      `${ctx.food_name || 'Home-cooked meal'} — ~${Math.round(per.calories)} kcal\n` +
      `P ${Math.round(per.protein)}g | C ${Math.round(per.carbs)}g | F ${Math.round(per.fat)}g\n\n` +
      `Log this serving? Reply Y to save, or 'edit' to adjust.\n` +
      `Save as custom food: reply 'SAVE [name]' (e.g. 'SAVE Maa ki dal')`
    );
  }

  return null;
}

async function saveRecipeFromContext(whatsappNumber, name, ctx) {
  const result = ctx.result;
  const recipe = await saveRecipe(whatsappNumber, {
    name,
    ingredients: ctx.ingredients || null,
    total_kcal: result.total.calories,
    total_protein: result.total.protein,
    total_carbs: result.total.carbs,
    total_fat: result.total.fat,
    servings: ctx.servings || 1,
    per_serving_kcal: result.per_serving.calories,
  });
  return recipe;
}

async function lookupCustomFood(whatsappNumber, text) {
  try {
    return await getRecipeByName(whatsappNumber, text.trim());
  } catch {
    return null;
  }
}

function parseServings(text) {
  const m = text.match(/(\d+)/);
  return m ? parseInt(m[1]) : null;
}

function extractFoodName(text) {
  return text
    .replace(/i (made|cooked|prepared|banaya)/i, '')
    .replace(/home.?cook(ed)?/i, '')
    .replace(/ghar ka/i, '')
    .trim() || 'Home-cooked meal';
}

module.exports = { isRecipeTrigger, handleRecipeFlow, saveRecipeFromContext, lookupCustomFood };
