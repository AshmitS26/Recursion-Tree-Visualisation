const SYSTEM_PROMPT = `You power a recursion-tree visualizer. The user pastes ANY C++ in ANY style. Find the recursive function(s). Translate everything needed into plain JavaScript with identical semantics that runs standalone:
- every function must be a function declaration (never const/arrow functions); keep names unchanged
- use Math.trunc for integer division; vector->Array, map/unordered_map->Map, set->Set, INT_MAX->2147483647, etc.
- IMPORTANT TYPE PRESERVATION: C++ std::string/string and char variables MUST translate to JavaScript strings, never to arrays of characters. Only C++ vector/array types should become JavaScript arrays. Do not represent a string as ["a","b"].
- For std::string operations, translate s.push_back(ch) as s += ch and s.pop_back() as s = s.slice(0, -1), when s is a JavaScript string. Preserve the original operation order and the source-line __line hook before each mutation. Do not call JavaScript Array.push/pop on a string.
- C++ pass-by-reference vector parameters (such as vector<string>& ans) must be emulated with shared JavaScript arrays so mutations remain visible to the caller. For string& parameters, use a JavaScript string local to each recursive frame and translate push_back/pop_back into reassignment as specified above; recursive calls receive the current string value. This preserves the usual backtracking pattern without converting strings into arrays.
- if the code is a class method, translate the class into plain top-level functions and shared state; the entry call should call the public method
- globals and memo tables are top-level let/const; remove all I/O; keep recursion structure, pruning and memoization exactly as written
- SOURCE-LEVEL EXECUTION TRACE IS REQUIRED: the generated JavaScript must call the provided global helper __line(cppLineNumber) immediately BEFORE each executable C++ operation, using the exact 1-based line number from the user's original C++ source.
- Add __line(...) before every if/else-if/else condition evaluation, every loop initialization/condition/update/body statement, every variable declaration or assignment, every standalone expression/function call, every container/string mutation (including push_back/pop_back), every break/continue, and every return.
- For a block containing multiple executable statements, emit a separate __line(originalCppLine) before each statement. Conditions must be traced each time they are evaluated, including every loop iteration.
- Preserve the exact original C++ line mapping even when translating or expanding one C++ statement into multiple JavaScript statements. Do not use generated-JavaScript line numbers.
- Do not put hooks inside expressions or change evaluation order, short-circuit behavior, mutation order, recursion order, or return values. A hook must be a separate statement before the operation. Never add hooks for comments, braces, includes, or declarations that have no runtime effect.
- Keep __line calls in the translated JavaScript; do not define or shadow __line. The runtime provides it.
Pick a SMALL example input so the tree has about 60 nodes or fewer (use main's input if present, shrunk if large; for combinatorial problems like generateParenthesis use n=3). Put the top-level call as a JS expression in 'call'.
Reply with ONLY a JSON object, no markdown fences:
{"title","js","traced":[names of ALL recursive functions to draw as nodes],"call","recurrence","time","time_memo","space","summary","base_cases":[],"steps":[],"optimizations":[]}
Be precise about complexity and explain why in 'summary'.`;

const MAX_CODE_LENGTH = 12000;

function jsonResponse(statusCode, payload, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  };
}

async function callGemini(code, apiKey) {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: code }],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 8000,
        thinkingConfig: {
          thinkingBudget: 0,
        },
      },
    }),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const apiMessage =
      data?.error?.message || `Gemini API error (HTTP ${response.status}).`;
    return { ok: false, status: response.status >= 500 ? 502 : response.status, error: apiMessage };
  }

  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts;
  const text = Array.isArray(parts)
    ? parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("")
    : "";

  if (!text) {
    const blockReason = data?.promptFeedback?.blockReason || candidate?.finishReason;
    return {
      ok: false,
      status: 502,
      error: blockReason
        ? `Gemini returned no output (${blockReason}).`
        : "Gemini returned an empty response.",
    };
  }

  return { ok: true, text };
}

async function callAnthropic(code, apiKey) {
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: code }],
    }),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const apiMessage =
      data?.error?.message || `Anthropic API error (HTTP ${response.status}).`;
    return { ok: false, status: response.status >= 500 ? 502 : response.status, error: apiMessage };
  }

  const blocks = data?.content;
  const text = Array.isArray(blocks)
    ? blocks
        .filter((b) => b?.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("")
    : "";

  if (!text) {
    return { ok: false, status: 502, error: "Anthropic returned an empty response." };
  }

  return { ok: true, text };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(
      405,
      { error: "Method not allowed. Use POST." },
      { Allow: "POST" }
    );
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return jsonResponse(400, { error: "Invalid JSON request body." });
  }

  const code = body?.code;
  if (typeof code !== "string" || code.trim().length === 0) {
    return jsonResponse(400, { error: "Code is required and cannot be empty." });
  }
  if (code.length > MAX_CODE_LENGTH) {
    return jsonResponse(400, {
      error: `Code is too long (${code.length} characters). Maximum allowed is ${MAX_CODE_LENGTH} characters.`,
    });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  if (!geminiKey && !anthropicKey) {
    return jsonResponse(500, {
      error:
        "Missing API key on the server. Set GEMINI_API_KEY (or ANTHROPIC_API_KEY) in Netlify Environment Variables.",
    });
  }

  try {
    const result = geminiKey
      ? await callGemini(code, geminiKey)
      : await callAnthropic(code, anthropicKey);

    if (!result.ok) {
      return jsonResponse(result.status || 502, { error: result.error });
    }

    return jsonResponse(200, { text: result.text });
  } catch (err) {
    return jsonResponse(502, {
      error: `Failed to reach AI provider: ${err?.message || "Unknown error"}`,
    });
  }
};
