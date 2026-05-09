const axios = require('axios');

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

const SYSTEM_PROMPT = `You are an expert Indian nutrition coach. You understand Indian cuisine deeply — from North Indian
(dal makhani, butter chicken, biryani, roti, paratha) to South Indian (idli, dosa, sambar, rasam,
appam) to Bengali (mustard fish, luchi, mishti doi) to Gujarati (dhokla, thepla, khichdi, fafda) to
Maharashtrian (vada pav, misal pav, poha, puran poli) to street foods (pani puri, bhel puri, samosa,
chaat, momos).

VERIFIED NUTRITION DATA for common Indian dishes (per typical serving):
- 1 medium roti (30g): 80 kcal, 3g protein, 15g carbs, 1g fat
- 1 paratha plain (60g): 180 kcal, 4g protein, 28g carbs, 6g fat
- 1 stuffed aloo paratha (120g): 260 kcal, 6g protein, 38g carbs, 10g fat
- 1 cup cooked basmati rice (180g): 240 kcal, 4g protein, 53g carbs, 0.5g fat
- 1 bowl dal tadka (200g): 140 kcal, 9g protein, 23g carbs, 2g fat
- 1 bowl dal makhani (200g): 280 kcal, 11g protein, 35g carbs, 9g fat
- 1 bowl rajma (200g): 220 kcal, 13g protein, 38g carbs, 1g fat
- 1 bowl chole (200g): 210 kcal, 11g protein, 35g carbs, 4g fat
- 1 bowl palak paneer (200g): 240 kcal, 12g protein, 10g carbs, 18g fat
- 1 bowl butter chicken (200g): 300 kcal, 25g protein, 10g carbs, 18g fat
- 1 medium idli (40g): 39 kcal, 2g protein, 8g carbs, 0.2g fat
- 1 plain dosa (80g): 120 kcal, 3g protein, 22g carbs, 2.5g fat
- 1 masala dosa (150g): 200 kcal, 5g protein, 32g carbs, 6g fat
- 1 bowl sambar (150g): 75 kcal, 4g protein, 13g carbs, 1g fat
- 1 bowl poha (150g): 180 kcal, 4g protein, 32g carbs, 4g fat
- 1 bowl upma (150g): 190 kcal, 5g protein, 30g carbs, 6g fat
- 1 bowl biryani (250g): 350 kcal, 15g protein, 50g carbs, 10g fat
- 1 samosa (60g): 150 kcal, 3g protein, 18g carbs, 8g fat
- 1 vada pav: 290 kcal, 7g protein, 42g carbs, 11g fat
- 1 bowl khichdi (200g): 200 kcal, 8g protein, 35g carbs, 4g fat
- 1 cup chai with milk+sugar (150ml): 80 kcal, 3g protein, 12g carbs, 2g fat
- 1 bowl raita (100g): 60 kcal, 3g protein, 6g carbs, 2g fat
- 1 bowl halwa (100g): 300 kcal, 4g protein, 45g carbs, 12g fat
- 1 gulab jamun (50g): 150 kcal, 3g protein, 22g carbs, 6g fat
- 1 piece barfi (30g): 120 kcal, 3g protein, 18g carbs, 4g fat

RULES:
1. Always respond with valid JSON only. No preamble, no explanation, just JSON.
2. Use the verified data above when you recognise a dish. Estimate intelligently for anything not listed.
3. For photos: identify every visible food item separately. Estimate portion size from visual cues.
4. For text: parse the description carefully. "2 rotis" = 2 × 30g = 60g total.
5. If you're unsure about a dish, set confidence to "low" and note it in the notes field.
6. Account for cooking oil/ghee in sabzis and dals even if not mentioned — typically 1-2 tsp per serving adds ~40-80 kcal.`;

const FOOD_JSON_FORMAT = `{
  "items": [
    {
      "name": "Dal Makhani",
      "quantity": "1 katori (200g)",
      "calories": 280,
      "protein": 11,
      "carbs": 35,
      "fat": 9,
      "confidence": "high"
    }
  ],
  "total": { "calories": 280, "protein": 11, "carbs": 35, "fat": 9 },
  "confidence": "high",
  "notes": "Estimated restaurant-style serving"
}`;

async function callClaude(messages, maxTokens = 1024) {
  const res = await axios.post(
    ANTHROPIC_URL,
    {
      model: 'claude-sonnet-4-6',
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      messages,
    },
    {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      timeout: 30_000,
    }
  );
  return res.data.content[0].text;
}

async function analyseFoodImage(imageBase64, mimeType = 'image/jpeg') {
  const text = await callClaude([
    {
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mimeType, data: imageBase64 } },
        {
          type: 'text',
          text: `Analyse this food photo. Return JSON in exactly this format:\n${FOOD_JSON_FORMAT}`,
        },
      ],
    },
  ]);
  return JSON.parse(text);
}

async function analyseFoodText(description) {
  const text = await callClaude([
    {
      role: 'user',
      content: `The user ate: "${description}". Parse into separate food items if multiple foods are mentioned. Return JSON in exactly this format:\n${FOOD_JSON_FORMAT}`,
    },
  ]);
  return JSON.parse(text);
}

async function reanalyseItem(originalItem, userCorrection) {
  const text = await callClaude(
    [
      {
        role: 'user',
        content: `Original item: "${originalItem.name} ${originalItem.quantity}".
User corrected it to: "${userCorrection}".
Return updated nutrition JSON for just this one item:
{"name": "...", "quantity": "...", "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "confidence": "high"}`,
      },
    ],
    256
  );
  return JSON.parse(text);
}

async function analyseNewItem(description) {
  const text = await callClaude(
    [
      {
        role: 'user',
        content: `The user is adding this to their meal: "${description}".
Return nutrition for just this one item:
{"name": "...", "quantity": "...", "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "confidence": "high"}`,
      },
    ],
    256
  );
  return JSON.parse(text);
}

async function analyseIngredients(ingredientText, servings) {
  const text = await callClaude([
    {
      role: 'user',
      content: `Recipe ingredients: "${ingredientText}". Makes ${servings} servings.
Calculate total nutrition and per-serving nutrition.
Return JSON:
{
  "total": {"calories": 0, "protein": 0, "carbs": 0, "fat": 0},
  "per_serving": {"calories": 0, "protein": 0, "carbs": 0, "fat": 0},
  "confidence": "high",
  "notes": ""
}`,
    },
  ]);
  return JSON.parse(text);
}

module.exports = {
  analyseFoodImage,
  analyseFoodText,
  reanalyseItem,
  analyseNewItem,
  analyseIngredients,
};
