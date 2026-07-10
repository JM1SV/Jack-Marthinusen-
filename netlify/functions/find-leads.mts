import Anthropic from "@anthropic-ai/sdk";

// The API key lives here, server-side. It is NEVER sent to the browser.
// Set ANTHROPIC_API_KEY in Netlify (Site settings → Environment variables),
// or in a local .env file when running `netlify dev`.
const client = new Anthropic();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

// Structured-output schema: forces Claude's final answer to be valid,
// parseable JSON in the exact shape the tracker expects.
const leadSchema = {
  type: "object",
  properties: {
    leads: {
      type: "array",
      items: {
        type: "object",
        properties: {
          business: { type: "string" },
          location: { type: "string" },
          website: { type: "string" }, // "" if not confidently found
          instagram: { type: "string" }, // "" if not confidently found (@handle otherwise)
          fit: { type: "integer" }, // 1-5: how well they match the niche
          content: { type: "integer" }, // 1-5: how weak/improvable their current video is
          warmth: { type: "integer" }, // 1-5: how reachable / warm the lead is
          score: { type: "integer" }, // fit + content + warmth
          priority: { type: "string", enum: ["High", "Medium", "Low"] },
          notes: { type: "string" }, // 1 short line: the opening angle
        },
        required: [
          "business",
          "location",
          "website",
          "instagram",
          "fit",
          "content",
          "warmth",
          "score",
          "priority",
          "notes",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["leads"],
  additionalProperties: false,
} as const;

const buildPrompt = (
  niche: string,
  location: string,
  count: number,
  extra: string,
) => `You are a videography lead researcher. Find ${count} real, currently-operating ${niche} businesses in ${location} that would be strong prospects for a freelance videographer offering short-form social video.

For each lead:
- Use web search to confirm the business exists and is open right now. Do NOT invent businesses.
- Find their website and Instagram handle ONLY if you can confirm them from a real source. If you cannot confirm one, return an empty string for it — never guess a URL or handle. Fabricated contact details are worse than a blank cell.
- Score three dimensions, each 1-5:
  - fit: how squarely they match "${niche}" (5 = exactly the target niche).
  - content: how weak or improvable their current video presence looks based on what you can see (5 = clearly needs better video; 1 = already has strong professional video).
  - warmth: how reachable and independently-run they are (5 = owner-run, easy to reach an actual decision-maker; 1 = big chain, pitch goes to a marketing department).
- score = fit + content + warmth.
- priority: High if score >= 12, Medium if 9-11, Low if <= 8.
- notes: ONE short line naming the concrete opening angle for the DM (e.g. "beautiful interior, zero video presence").

Skip large chains and franchises unless they are genuinely owner-operated. Prefer independent, owner-run venues.
${extra ? `\nExtra instructions from the user: ${extra}\n` : ""}
Return the results using the required structured format. Do not draft any DMs — just the scored leads.`;

export default async (req: Request): Promise<Response> => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const niche = String(body?.niche ?? "").trim();
  const location = String(body?.location ?? "").trim();
  const extra = String(body?.notes ?? "").trim();
  const count = Math.min(Math.max(parseInt(body?.count, 10) || 6, 1), 12);

  if (!niche || !location) {
    return json({ error: "Both 'niche' and 'location' are required." }, 400);
  }

  const request = {
    model: "claude-opus-4-8",
    max_tokens: 16000,
    tools: [
      { type: "web_search_20260209", name: "web_search", max_uses: count * 3 },
    ],
    output_config: { format: { type: "json_schema", schema: leadSchema } },
  } as const;

  try {
    const messages: Anthropic.MessageParam[] = [
      { role: "user", content: buildPrompt(niche, location, count, extra) },
    ];

    let response = await client.messages.create({ ...request, messages });

    // Server-side web search can hit its per-turn iteration cap and pause.
    // Re-send to let it resume; guard against an infinite loop.
    let guard = 0;
    while (response.stop_reason === "pause_turn" && guard++ < 6) {
      messages.push({ role: "assistant", content: response.content });
      response = await client.messages.create({ ...request, messages });
    }

    if (response.stop_reason === "refusal") {
      return json(
        { error: "The model declined this request. Try a different niche or location." },
        422,
      );
    }

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return json({ error: "No structured result returned. Try again." }, 502);
    }

    const parsed = JSON.parse(textBlock.text);
    return json({ leads: parsed.leads ?? [] });
  } catch (err: any) {
    // Surface the class of failure without leaking internals.
    const status =
      err instanceof Anthropic.RateLimitError
        ? 429
        : err instanceof Anthropic.AuthenticationError
          ? 401
          : err instanceof Anthropic.APIError
            ? (err.status ?? 502)
            : 500;
    const message =
      status === 401
        ? "Server is missing a valid ANTHROPIC_API_KEY."
        : status === 429
          ? "Rate limited by the API. Wait a moment and retry."
          : "Lead research failed. Check the function logs and try again.";
    return json({ error: message }, status);
  }
};
