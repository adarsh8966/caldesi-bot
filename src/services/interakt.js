const axios = require('axios');

const BASE_URL = process.env.INTERAKT_BASE_URL || 'https://api.interakt.ai';
const API_KEY  = process.env.INTERAKT_API_KEY;

const client = axios.create({
  baseURL: BASE_URL,
  headers: {
    Authorization: `Basic ${Buffer.from(API_KEY + ':').toString('base64')}`,
    'Content-Type': 'application/json',
  },
  timeout: 10_000,
});

async function sendMessage(to, text) {
  const phoneNumber = to.replace(/\D/g, '');
  const payload = {
    countryCode: '+91',
    phoneNumber,
    callbackData: 'callback',
    type: 'Text',
    data: { message: text },
  };
  try {
    const res = await client.post('/v1/message/', payload);
    return res.data;
  } catch (err) {
    console.error('[Interakt] sendMessage error:', err?.response?.data || err.message);
    throw err;
  }
}

// Send a pre-approved HSM template
async function sendTemplate(to, templateName, bodyValues = [], headerValues = []) {
  const phoneNumber = to.replace(/\D/g, '');
  const payload = {
    countryCode: '+91',
    phoneNumber,
    callbackData: 'callback',
    type: 'Template',
    template: {
      name: templateName,
      languageCode: 'en',
      headerValues,
      bodyValues,
    },
  };
  try {
    const res = await client.post('/v1/message/', payload);
    return res.data;
  } catch (err) {
    console.error('[Interakt] sendTemplate error:', err?.response?.data || err.message);
    throw err;
  }
}

// Download media (image) from Interakt media URL
async function downloadMedia(mediaUrl) {
  const res = await axios.get(mediaUrl, {
    responseType: 'arraybuffer',
    headers: { Authorization: `Basic ${Buffer.from(API_KEY + ':').toString('base64')}` },
  });
  return {
    data: Buffer.from(res.data).toString('base64'),
    mimeType: res.headers['content-type'] || 'image/jpeg',
  };
}

module.exports = { sendMessage, sendTemplate, downloadMedia };
