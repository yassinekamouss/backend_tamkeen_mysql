const fetch = require("node-fetch");

/**
 * Enterprise-grade LLM client wrapper for DeepSeek API.
 * Supports OpenAI-compatible JSON mode (`response_format: { type: "json_object" }`).
 * Implements timeout (25s), max_tokens=4096, markdown cleaning, and debug logs.
 */

const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || "";
const MODEL_NAME = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";

async function callDeepSeekLLM({ systemPrompt, userMessage, timeoutMs = 25000 }) {
  if (!DEEPSEEK_API_KEY || DEEPSEEK_API_KEY === "sk-dummy-key-change-me") {
    console.warn("⚠️ DEEPSEEK_API_KEY is not configured or dummy. Triggering fallback.");
    return { error: "API key not configured", fallback: true };
  }

  const endpoint = `${DEEPSEEK_BASE_URL.replace(/\/+$/, "")}/chat/completions`;

  const payload = {
    model: MODEL_NAME,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    response_format: { type: "json_object" },
    temperature: 0.3,
    max_tokens: 4096,
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let rawContent = null;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errText = await response.text();
      console.error(`❌ DeepSeek API error (${response.status}):`, errText);
      return { error: `HTTP ${response.status}`, fallback: true };
    }

    const data = await response.json();
    rawContent = data?.choices?.[0]?.message?.content;

    if (!rawContent) {
      console.error("❌ DeepSeek API returned empty content.");
      return { error: "Empty LLM output", fallback: true };
    }

    // Supprime les balises markdown éventuelles
    const cleanContent = rawContent.replace(/```json/gi, "").replace(/```/g, "").trim();

    // Parse JSON structured output
    const parsed = JSON.parse(cleanContent);
    return { data: parsed, fallback: false };
  } catch (err) {
    clearTimeout(timeoutId);

    if (rawContent) {
      console.log("RAW LLM OUTPUT:", rawContent);
    }

    if (err.name === "AbortError") {
      console.error("⏱️ DeepSeek API timed out after", timeoutMs, "ms");
      return { error: "Timeout", fallback: true };
    }

    console.error("❌ Exception during DeepSeek API call:", err.message);
    return { error: err.message, fallback: true };
  }
}

module.exports = { callDeepSeekLLM };
