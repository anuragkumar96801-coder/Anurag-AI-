import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 10000;
const ROOT = path.dirname(fileURLToPath(import.meta.url));

app.use(cors());
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }
});

const API_KEY = process.env.GEMINI_API_KEY;
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-2.5-flash";
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";

function sendError(res, error, fallback) {
  console.error(fallback, error?.message || error);
  res.status(Number(error?.status) || 500).json({
    ok: false,
    error: error?.message || fallback
  });
}

async function geminiRequest(model, contents, imageMode = false) {
  if (!API_KEY) {
    const error = new Error("Render Environment में GEMINI_API_KEY सेट नहीं है।");
    error.status = 503;
    throw error;
  }

  const body = { contents };
  if (imageMode) body.generationConfig = { responseModalities: ["TEXT", "IMAGE"] };

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": API_KEY
      },
      body: JSON.stringify(body)
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Gemini API error: ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function partsOf(data) {
  return data?.candidates?.[0]?.content?.parts || [];
}
function textOf(data) {
  return partsOf(data).filter(p => typeof p.text === "string").map(p => p.text).join("\n").trim();
}
function imageOf(data) {
  const part = partsOf(data).find(p => p.inlineData?.data);
  if (!part) return null;
  return `data:${part.inlineData.mimeType || "image/png"};base64,${part.inlineData.data}`;
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "Anurag AI",
    apiKeyConfigured: Boolean(API_KEY),
    chatModel: CHAT_MODEL,
    imageModel: IMAGE_MODEL
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const prompt = String(req.body?.message || req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ ok: false, error: "कृपया सवाल लिखें।" });

    const data = await geminiRequest(CHAT_MODEL, [{
      role: "user",
      parts: [{ text: `तुम Anurag AI हो। सरल और मददगार हिंदी में जवाब दो।\n\n${prompt}` }]
    }]);

    const reply = textOf(data);
    if (!reply) return res.status(502).json({ ok: false, error: "AI से जवाब नहीं मिला।" });
    res.json({ ok: true, reply, response: reply });
  } catch (error) {
    sendError(res, error, "Chat अनुरोध पूरा नहीं हुआ।");
  }
});

app.post("/api/image", async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ ok: false, error: "फोटो का विवरण लिखें।" });

    const data = await geminiRequest(IMAGE_MODEL, [{
      role: "user",
      parts: [{ text: `Generate an image from this description. Return an image, not only a description: ${prompt}` }]
    }], true);

    const image = imageOf(data);
    if (!image) return res.status(502).json({
      ok: false,
      error: textOf(data) || "Image model ने फोटो नहीं लौटाई। सही image model सेट करें।"
    });
    res.json({ ok: true, image });
  } catch (error) {
    sendError(res, error, "Photo Generate अनुरोध पूरा नहीं हुआ।");
  }
});

app.post("/api/edit-image", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: "पहले फोटो चुनें।" });

    const prompt = String(req.body?.prompt || "Improve this photo naturally and preserve the main subject.").trim();
    const data = await geminiRequest(IMAGE_MODEL, [{
      role: "user",
      parts: [
        { inlineData: { mimeType: req.file.mimetype, data: req.file.buffer.toString("base64") } },
        { text: `Edit the supplied image as requested and return the edited image: ${prompt}` }
      ]
    }], true);

    const image = imageOf(data);
    if (!image) return res.status(502).json({
      ok: false,
      error: textOf(data) || "Image model ने edited photo नहीं लौटाई।"
    });
    res.json({ ok: true, image });
  } catch (error) {
    sendError(res, error, "Photo Editing अनुरोध पूरा नहीं हुआ।");
  }
});

app.use(express.static(path.join(ROOT, "public")));

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ ok: false, error: "यह API route मौजूद नहीं है।" });
  }
  res.sendFile(path.join(ROOT, "public", "index.html"), error => {
    if (error) next(error);
  });
});

app.listen(PORT, () => console.log(`Anurag AI server running on port ${PORT}`));
