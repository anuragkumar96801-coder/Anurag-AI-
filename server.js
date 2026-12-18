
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
  fileFilter(req, file, cb) {
    if (["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return cb(null, true);
    }
    cb(new Error("केवल JPG, PNG और WebP फोटो स्वीकार हैं।"));
  }
});

const AI_NAME_RULE =
  "तुम Anurag AI हो। अपना नाम पूछने पर कहो मेरा नाम Anurag AI है। सरल और स्पष्ट हिंदी में जवाब दो। उपयोगकर्ता की भाषा में जवाब दो।";

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    name: "Anurag AI",
    chatConfigured: Boolean(process.env.GEMINI_API_KEY),
    imageConfigured: Boolean(
      process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_API_TOKEN
    )
  });
});

// CHAT API
app.post("/api/chat", async (req, res) => {
  try {
    const message = String(
      req.body?.message || req.body?.prompt || ""
    ).trim();

    if (!message) {
      return res.status(400).json({ error: "पहले सवाल लिखें।" });
    }

    if (message.length > 12000) {
      return res.status(413).json({ error: "मैसेज बहुत लंबा है।" });
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        error: "GEMINI_API_KEY सेट नहीं है।"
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
        headers: { "Content-Type": "application/json" },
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
            maxOutputTokens: 1600
          }
        })
      }
    );

    const data = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      return res.status(502).json({
        error: data?.error?.message || "Chat API में समस्या हुई।"
      });
    }

    const reply = (data.candidates?.[0]?.content?.parts || [])
      .map(p => p.text || "")
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({ error: "AI से खाली जवाब मिला।" });
    }

    res.json({ reply });

  } catch (err) {
    console.error("Chat error:", err);
    res.status(500).json({ error: "Chat सर्वर में समस्या हुई।" });
  }
});

// IMAGE GENERATION + EDITING
async function cloudflareImage({ prompt, file }) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;

  if (!accountId || !token) {
    throw new Error("Cloudflare API सेटिंग उपलब्ध नहीं है।");
  }

  const model =
    process.env.CLOUDFLARE_IMAGE_MODEL ||
    "@cf/black-forest-labs/flux-2-dev";

  const url =
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;

  const form = new FormData();

  const finalPrompt = [
    prompt,
    "Follow the requested subject, scene, clothing and details accurately.",
    "Do not replace the requested subject with an unrelated person.",
    file
      ? "Use the uploaded image as the visual reference. Preserve the original person's identity and facial features. Change only what the user requested."
      : "Create a detailed, realistic image matching the description."
  ].join(" ");

  form.append("prompt", finalPrompt);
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

  const upstream = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: form
  });

  const contentType = upstream.headers.get("content-type") || "";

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
      `Cloudflare Image API (${upstream.status}): ${String(detail).slice(0, 400)}`
    );
  }

  if (contentType.includes("image/")) {
    const bytes = Buffer.from(await upstream.arrayBuffer());

    return `data:${contentType.split(";")[0]};base64,${bytes.toString("base64")}`;
  }

  const data = await upstream.json().catch(() => ({}));

  const encoded =
    data.result?.image ||
    data.result?.data?.[0] ||
    data.image;

  if (typeof encoded === "string" && encoded.length > 0) {
    return encoded.startsWith("data:image/")
      ? encoded
      : `data:image/png;base64,${encoded}`;
  }

  throw new Error(
    data.errors?.[0]?.message ||
    "Image API से फोटो डेटा नहीं मिला।"
  );
}

// GENERATE IMAGE
app.post("/api/image", async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();

    if (!prompt) {
      return res.status(400).json({ error: "फोटो का विवरण लिखें।" });
    }

    if (prompt.length > 2000) {
      return res.status(413).json({ error: "फोटो का विवरण छोटा करें।" });
    }

    const image = await cloudflareImage({ prompt });

    res.json({ image });

  } catch (err) {
    console.error("Image error:", err);

    res.status(502).json({
      error: err.message || "फोटो नहीं बन पाई।"
    });
  }
});

// EDIT IMAGE
app.post("/api/edit-image", upload.single("image"), async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();

    if (!req.file) {
      return res.status(400).json({ error: "पहले फोटो अपलोड करें।" });
    }

    if (!prompt) {
      return res.status(400).json({
        error: "फोटो में बदलाव का विवरण लिखें।"
      });
    }

    const image = await cloudflareImage({
      prompt,
      file: req.file
    });

    res.json({ image });

  } catch (err) {
    console.error("Edit error:", err);

    res.status(502).json({
      error: err.message || "फोटो एडिट नहीं हो पाई।"
    });
  }
});

// ERROR HANDLER
app.use((err, req, res, next) => {
  console.error("Request error:", err);

  res.status(400).json({
    error: err.message || "Request में समस्या हुई।"
  });
});

// WEBSITE
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Anurag AI Server running on ${PORT}`);
});
