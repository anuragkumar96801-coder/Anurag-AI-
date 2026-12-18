
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 10000);

app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 7 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (allowed.includes(file.mimetype)) {
      return cb(null, true);
    }

    cb(new Error("कृपया JPG, PNG या WebP फोटो चुनें।"));
  }
});

const AI_NAME_RULE = `
तुम Anurag AI हो।
अपना नाम पूछे जाने पर कहो: मेरा नाम Anurag AI है।
सरल, स्पष्ट और मददगार जवाब दो।
उपयोगकर्ता की भाषा में जवाब दो।
`;

// HEALTH CHECK
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    name: "Anurag AI",
    version: "V6",
    chatConfigured: Boolean(process.env.GEMINI_API_KEY),
    imageConfigured: Boolean(
      process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_API_TOKEN
    )
  });
});

// AI CHAT
app.post("/api/chat", async (req, res) => {
  try {
    const message = String(
      req.body?.message || req.body?.prompt || ""
    ).trim();

    if (!message) {
      return res.status(400).json({
        error: "पहले अपना सवाल लिखें।"
      });
    }

    if (message.length > 12000) {
      return res.status(413).json({
        error: "मैसेज छोटा करके भेजें।"
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        error: "Render Environment में GEMINI_API_KEY सेट नहीं है।"
      });
    }

    const model = (
      process.env.GEMINI_CHAT_MODEL ||
      process.env.GEMINI_MODEL ||
      "gemini-3.5-flash-lite"
    )
      .trim()
      .replace(/^models\//, "")
      .replace(/:generateContent$/, "");

    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: AI_NAME_RULE }]
          },
          contents: [{
            role: "user",
            parts: [{ text: message }]
          }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1800
          }
        })
      }
    );

    const data = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      console.error(
        "Gemini error:",
        upstream.status,
        data?.error?.message
      );

      return res.status(
        upstream.status === 429 ? 429 : 502
      ).json({
        error: data?.error?.message ||
          "Gemini API में समस्या हुई।"
      });
    }

    const reply = (
      data.candidates?.[0]?.content?.parts || []
    )
      .map(part => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: "AI से खाली जवाब मिला।"
      });
    }

    res.json({ reply });

  } catch (err) {
    console.error("Chat route:", err);

    res.status(500).json({
      error: "Chat सर्वर में समस्या हुई।"
    });
  }
});

// CLOUDFLARE PHOTO ENGINE

async function cloudflareImage({ prompt, file }) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;

  if (!accountId || !token) {
    throw new Error("Cloudflare की API सेटिंग उपलब्ध नहीं है।");
  }

  const model = "@cf/black-forest-labs/flux-2-dev";

  const url =
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;

  const form = new FormData();

  const identityPrompt = [
    prompt,
    "Create the exact person described in the prompt.",
    "Follow the requested identity and distinctive facial features.",
    "Do not substitute a different person.",
    "Photorealistic, detailed, natural lighting."
  ].join(" ");

  form.append("prompt", identityPrompt);
  form.append("width", "1024");
  form.append("height", "1024");
  form.append("steps", "25");

  if (file) {
    form.append(
      "input_image_0",
      new Blob([file.buffer], { type: file.mimetype }),
      file.originalname || "reference.png"
    );
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: form
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Image API Error: ${error.slice(0, 400)}`);
  }

  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("image/")) {
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${contentType.split(";")[0]};base64,${bytes.toString("base64")}`;
  }

  const data = await response.json();
  const encoded = data.result?.image || data.result?.data?.[0];

  if (typeof encoded === "string" && encoded.length) {
    return encoded.startsWith("data:image/")
      ? encoded
      : `data:image/png;base64,${encoded}`;
  }

  throw new Error("Image API से फोटो नहीं मिली।");
}

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;

  if (!accountId || !token) {
    throw new Error(
      "Render में CLOUDFLARE_ACCOUNT_ID और CLOUDFLARE_API_TOKEN सेट करें।"
    );
  }

  const model = file
    ? (
        process.env.CLOUDFLARE_EDIT_MODEL ||
        "@cf/black-forest-labs/flux-2-klein-4b"
      )
    : (
        process.env.CLOUDFLARE_IMAGE_MODEL ||
        "@cf/black-forest-labs/flux-1-schnell"
      );

  const url =
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;

  const headers = {
    Authorization: `Bearer ${token}`
  };

  let body;

  if (file) {
    body = new FormData();

    body.append("prompt", prompt);

    body.append(
      "input_image_0",
      new Blob([file.buffer], {
        type: file.mimetype
      }),
      file.originalname || "upload"
    );

  } else {
    headers["Content-Type"] = "application/json";

    body = JSON.stringify({ prompt });
  }

  const upstream = await fetch(url, {
    method: "POST",
    headers,
    body
  });

  const contentType =
    upstream.headers.get("content-type") || "";

  if (!upstream.ok) {
    const raw = await upstream.text();

    let detail = raw;

    try {
      const parsed = JSON.parse(raw);

      detail =
        parsed.errors?.[0]?.message ||
        parsed.message ||
        raw;
    } catch {}

    throw new Error(
      `Cloudflare API (${upstream.status}): ${String(detail).slice(0, 450)}`
    );
  }

  if (contentType.includes("image/")) {
    const bytes = Buffer.from(
      await upstream.arrayBuffer()
    );

    return `data:${contentType.split(";")[0]};base64,${bytes.toString("base64")}`;
  }

  const data = await upstream.json();

  const encoded =
    data.result?.image ||
    data.result?.data?.[0] ||
    data.image;

  if (typeof encoded === "string" && encoded.length) {
    return encoded.startsWith("data:image/")
      ? encoded
      : `data:image/png;base64,${encoded}`;
  }

  throw new Error(
    data.errors?.[0]?.message ||
    "Image API ने फोटो डेटा नहीं लौटाया।"
  );
}

// PHOTO GENERATION
app.post("/api/image", async (req, res) => {
  try {
    const prompt = String(
      req.body?.prompt || ""
    ).trim();

    if (!prompt) {
      return res.status(400).json({
        error: "फोटो का विवरण लिखें।"
      });
    }

    if (prompt.length > 2000) {
      return res.status(413).json({
        error: "फोटो का विवरण छोटा करें।"
      });
    }

    const image = await cloudflareImage({ prompt });

    res.json({ image });

  } catch (err) {
    console.error("Image route:", err);

    res.status(502).json({
      error: err.message || "फोटो नहीं बन पाई।"
    });
  }
});

// PHOTO EDITING
app.post(
  "/api/edit-image",
  upload.single("image"),
  async (req, res) => {
    try {
      const prompt = String(
        req.body?.prompt || ""
      ).trim();

      if (!req.file) {
        return res.status(400).json({
          error: "पहले फोटो अपलोड करें।"
        });
      }

      if (!prompt) {
        return res.status(400).json({
          error: "फोटो में क्या बदलाव चाहिए, लिखें।"
        });
      }

      const image = await cloudflareImage({
        prompt,
        file: req.file
      });

      res.json({ image });

    } catch (err) {
      console.error("Edit route:", err);

      res.status(502).json({
        error: err.message || "फोटो एडिट नहीं हो पाई।"
      });
    }
  }
);

// ERROR HANDLING
app.use((err, _req, res, _next) => {
  console.error("Request error:", err);

  res.status(400).json({
    error: err.message || "Request सही नहीं है।"
  });
});

// WEBSITE
app.get("*", (_req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

app.listen(PORT, () => {
  console.log(
    `Anurag AI V6 running on port ${PORT}`
  );
});
