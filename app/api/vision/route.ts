import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { imageBase64, provider, key } = await req.json();

  if (!imageBase64 || !provider || !key) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  try {
    if (provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: "Describe what you see in this image in 2–3 short sentences." },
                {
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
                },
              ],
            },
          ],
          max_tokens: 150,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        return NextResponse.json({ error: `OpenAI error: ${res.status} ${text}` }, { status: res.status });
      }

      const data = await res.json();
      const description = data.choices?.[0]?.message?.content || "No description.";
      return NextResponse.json({ description });
    }

    if (provider === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: "Describe what you see in this image in 2–3 short sentences." },
                  { inlineData: { mimeType: "image/jpeg", data: imageBase64 } },
                ],
              },
            ],
          }),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return NextResponse.json({ error: `Gemini error: ${res.status} ${text}` }, { status: res.status });
      }

      const data = await res.json();
      const description =
        data.candidates?.[0]?.content?.parts?.[0]?.text || "No description.";
      return NextResponse.json({ description });
    }

    return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || "Unknown error" }, { status: 500 });
  }
}
