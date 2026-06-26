import sharp from 'sharp';

async function test() {
  const buf = await sharp('/tmp/test_screenshot.png')
    .resize(1280, null, { fit: 'inside' })
    .jpeg({ quality: 60 })
    .toBuffer();
  const b64 = buf.toString('base64');
  console.log('Image compressed:', buf.length, 'bytes, base64:', b64.length, 'chars');

  const start = Date.now();
  try {
    const resp = await fetch('https://api.0029.org/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + process.env.OPENAI_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || 'gpt-5.5',
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'Describe what you see in one sentence.' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64, detail: 'low' } },
          ],
        }],
        max_tokens: 50,
      }),
    });
    const data = await resp.json();
    console.log('Status:', resp.status);
    console.log('Time:', Date.now() - start, 'ms');
    console.log('Content:', data.choices?.[0]?.message?.content || JSON.stringify(data).slice(0, 300));
  } catch (err) {
    console.error('Error:', err.message, 'after', Date.now() - start, 'ms');
  }
}

test();