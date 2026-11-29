/**
 * claudeApi.js — Optional, opt-in Claude API access via the person's own
 * Anthropic API key, called directly from the browser/WebView (no backend
 * server exists in this app). Same bring-your-own-key shape as
 * sections/finance/translateApi.js: functions take the key as a plain
 * argument, no global state.
 *
 * `anthropic-dangerous-direct-browser-access` is required on every request —
 * without it, Anthropic's API blocks direct browser-origin calls by default,
 * since a client-side key is visible to anyone with access to the device.
 * That's an accepted, explicit tradeoff here, same as the Google Translate
 * key already living in Finance settings — it's the user's own key, on
 * their own device, spent at their own cost.
 *
 * Used by:
 *   - Home → Settings ("Test connection") via testApiKey()
 *   - Nutrition's "Photo" add-item tab via analyzeFoodPhoto()
 *   - The Analysis page via askAnalysis()
 */

const API_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'
const MODEL_ID = 'claude-sonnet-5'

function headers(apiKey) {
  return {
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-access': 'true',
  }
}

function firstText(response) {
  const block = response?.content?.find(b => b.type === 'text')
  return block?.text ?? ''
}

/**
 * Quick connectivity/key check for a "Test connection" button.
 * Returns { ok, sample } or { ok: false, error }. Never throws.
 */
export async function testApiKey(apiKey) {
  if (!apiKey) return { ok: false, error: 'No API key entered' }
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: headers(apiKey),
      body: JSON.stringify({
        model: MODEL_ID,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Reply with only the word OK.' }],
      }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { ok: false, error: `HTTP ${res.status}: ${body.slice(0, 200)}` }
    }
    const json = await res.json()
    const sample = firstText(json)
    if (!sample) return { ok: false, error: 'Unexpected response from API' }
    return { ok: true, sample }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

const FOOD_PHOTO_PROMPT = `You are estimating nutrition information from a photo of food for a food-logging app. Look at everything visible in the photo and produce ONE combined estimate representing the entire plate/portion shown — even if there are multiple distinct foods (e.g. rice, chicken, and vegetables on one plate), combine them into a single sensible estimate and give it a descriptive combined name (e.g. "Chicken rice bowl with vegetables"). The user can always add a second item separately if they want two rows.

Respond with ONLY a single JSON object, no markdown code fences, no explanation, no extra text — exactly this shape and these four fields, nothing else:
{"name": string, "grams": number, "cal": number, "protein": number}

- name: short descriptive name of the food/meal
- grams: your best estimate of total combined weight in grams
- cal: total estimated calories (kcal)
- protein: total estimated protein in grams

If you cannot identify any food in the image at all, respond with {"error": "<brief description of what the image actually shows>"} instead of guessing.`

function stripCodeFence(text) {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/)
  return fenced ? fenced[1] : trimmed
}

/**
 * Send a food photo to Claude and parse back { name, grams, cal, protein } —
 * matching Nutrition's Item shape exactly (minus `id`). Throws on any
 * failure (bad key, network, unparseable/incomplete response) rather than
 * ever returning a fabricated estimate — the caller shows the thrown
 * message and lets the user retry or fall back to manual entry.
 */
export async function analyzeFoodPhoto(base64Image, mediaType, apiKey) {
  if (!apiKey) throw new Error('No Claude API key configured')

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: headers(apiKey),
    body: JSON.stringify({
      model: MODEL_ID,
      max_tokens: 512,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Image } },
          { type: 'text', text: FOOD_PHOTO_PROMPT },
        ],
      }],
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Claude API returned ${res.status}: ${body.slice(0, 200)}`)
  }

  const json = await res.json()
  const raw = firstText(json)
  if (!raw) throw new Error('Claude returned an empty response')

  let parsed
  try {
    parsed = JSON.parse(stripCodeFence(raw))
  } catch {
    throw new Error('Claude returned an unreadable response')
  }

  if (parsed && typeof parsed.error === 'string') throw new Error(parsed.error)

  const { name, grams, cal, protein } = parsed || {}
  const numbersOk = [grams, cal, protein].every(n => typeof n === 'number' && isFinite(n))
  if (typeof name !== 'string' || !name.trim() || !numbersOk) {
    throw new Error('Claude response was missing expected fields')
  }

  return { name, grams, cal, protein }
}

const ANALYSIS_SYSTEM_PROMPT = `You are helping one person understand and make decisions about their own personal data — finance, nutrition, timetable, gym, and goals — exported from a personal tracking app they built for themselves. Answer concretely using the actual numbers in the data provided. If the data doesn't contain enough to answer a question, say so plainly rather than guessing or inventing figures.`

/**
 * Ask a question on the Analysis page, given the running conversation and a
 * (potentially large) JSON snapshot of the person's own app data. The data
 * snapshot is placed in `system` with `cache_control: ephemeral` so it stays
 * as a stable, cacheable prefix across a multi-turn conversation — repeat
 * questions in the same session don't re-bill full price for the same
 * context. Returns { ok, text } / { ok: false, error } — never throws.
 */
export async function askAnalysis(conversationMessages, contextDataJson, apiKey) {
  if (!apiKey) return { ok: false, error: 'No Claude API key configured' }
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: headers(apiKey),
      body: JSON.stringify({
        model: MODEL_ID,
        max_tokens: 4096,
        system: [
          { type: 'text', text: ANALYSIS_SYSTEM_PROMPT },
          { type: 'text', text: `<app_data>\n${contextDataJson}\n</app_data>`, cache_control: { type: 'ephemeral' } },
        ],
        messages: conversationMessages,
      }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { ok: false, error: `HTTP ${res.status}: ${body.slice(0, 200)}` }
    }
    const json = await res.json()
    const text = firstText(json)
    if (!text) return { ok: false, error: 'Unexpected response from API' }
    return { ok: true, text }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}
