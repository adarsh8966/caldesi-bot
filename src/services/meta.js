const axios = require('axios');

const GRAPH_URL = 'https://graph.facebook.com/v19.0';

async function sendTextMessage(to, text) {
  const phoneNumberId = process.env.META_PHONE_NUMBER_ID;
  const accessToken   = process.env.META_ACCESS_TOKEN;

  const phone = to.replace(/\D/g, '');

  try {
    const res = await axios.post(
      `${GRAPH_URL}/${phoneNumberId}/messages`,
      {
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: { body: text },
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 10_000,
      }
    );
    return res.data;
  } catch (err) {
    console.error('[Meta] sendTextMessage error:', err?.response?.data || err.message);
    throw err;
  }
}

// Download a media object from Meta Cloud API given its mediaId.
// Returns { data: base64String, mimeType: string }
async function downloadMedia(mediaId) {
  const accessToken = process.env.META_ACCESS_TOKEN;

  // Step 1: retrieve the temporary media URL
  const urlRes = await axios.get(`${GRAPH_URL}/${mediaId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 10_000,
  });
  const mediaUrl = urlRes.data.url;

  // Step 2: download the actual bytes
  const imgRes = await axios.get(mediaUrl, {
    responseType: 'arraybuffer',
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 30_000,
  });

  return {
    data:     Buffer.from(imgRes.data).toString('base64'),
    mimeType: imgRes.headers['content-type'] || 'image/jpeg',
  };
}

module.exports = { sendTextMessage, downloadMedia };
