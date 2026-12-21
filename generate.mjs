// Funzione Netlify: genera le slide con Claude, con limiti giornalieri.
// Variabili d'ambiente: ANTHROPIC_API_KEY (obbligatoria),
// DAILY_LIMIT_PER_IP (default 5), DAILY_LIMIT_TOTAL (default 100).
import { getStore } from "@netlify/blobs";

const PER_IP = +process.env.DAILY_LIMIT_PER_IP || 5;
const TOTAL = +process.env.DAILY_LIMIT_TOTAL || 100;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });

export default async (req, context) => {
  if (req.method !== "POST") return json({}, 405);
  try {
    const { prompt, images = [] } = await req.json();
    if (typeof prompt !== "string" || prompt.length > 6000 || images.length > 8)
      return json({ error: "Richiesta non valida" }, 400);

    const store = getStore("limits");
    const day = new Date().toISOString().slice(0, 10);
    const kIp = `${day}:ip:${context.ip}`, kTot = `${day}:total`;
    const [used, total] = (await Promise.all([store.get(kIp), store.get(kTot)])).map((v) => +v || 0);
    if (total >= TOTAL) return json({ error: "Il sito ha raggiunto il limite di generazioni di oggi. Riprova domani." }, 429);
    if (used >= PER_IP) return json({ error: `Hai già usato le ${PER_IP} generazioni di oggi. Riprova domani.` }, 429);

    const content = [
      ...images.map((d) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: String(d).split(",")[1] } })),
      { type: "text", text: prompt },
    ];
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 6000, messages: [{ role: "user", content }] }),
    });
    const j = await r.json();
    if (!r.ok) return json({ error: (j.error && j.error.message) || "Errore da Claude" }, 502);
    await Promise.all([store.set(kIp, String(used + 1)), store.set(kTot, String(total + 1))]);
    return json({ text: (j.content || []).map((x) => x.text || "").join("") });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
};
