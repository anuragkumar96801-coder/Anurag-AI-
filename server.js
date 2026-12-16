import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

app.use(cors());
app.use(express.json({ limit: "20mb" }));
app.use(express.static("public"));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("केवल JPG, PNG या WebP फोटो चुनें।"));
    }
  }
});

const chatModel = process.env.GEMINI_CHAT_MODEL || "gemini-2.5-flash";
const imageModel = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";

function requireAI(res) {
  if (!ai) {
    res.status(503).json({ error: "Render Environment में GEMINI_API_KEY सेट नहीं है।" });
    return false;
  }
  return true;
}

function extractImage(response) {
  const parts = response?.candidates?.[0]?.content?.parts || [];
  const imagePart = parts.find(part => part.inlineData?.data);
  if (!imagePart) return null;
  return {
    image: `data:${imagePart.inlineData.mimeType || "image/png"};base64,${imagePart.inlineData.data}`,
    text: parts.filter(part => part.text).map(part => part.text).join("\n")
  };
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "Anurag AI",
    configured: Boolean(apiKey),
    features: { chat: true, imageGeneration: true, imageEditing: true, videoGeneration: false }
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!requireAI(res)) return;
    const message = String(req.body?.message || "").trim();
    if (!message) return res.status(400).json({ error: "अपना सवाल लिखें।" });

    const response = await ai.models.generateContent({
      model: chatModel,
      contents: `तुम्हारा नाम Anurag AI है। नाम पूछने पर अपना नाम Anurag AI बताओ। सरल हिंदी में सुरक्षित और उपयोगी जवाब दो।\n\nयूज़र का संदेश: ${message}`
    });

    const reply = response.text || "माफ़ कीजिए, अभी जवाब नहीं मिला।";
    res.json({ reply });
  } catch (error) {
    console.error("Chat error:", error);
    res.status(500).json({ error: error.message || "Chat में समस्या आई।" });
  }
});

app.post("/api/image", async (req, res) => {
  try {
    if (!requireAI(res)) return;
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "फोटो का विवरण लिखें।" });

    const response = await ai.models.generateContent({
      model: imageModel,
      contents: `Create an image from this description: ${prompt}`,
      config: { responseModalities: ["TEXT", "IMAGE"] }
    });

    const result = extractImage(response);
    if (!result) return res.status(502).json({ error: "मॉडल ने इमेज नहीं लौटाई। मॉडल की उपलब्धता और API access जाँचें।" });
    res.json(result);
  } catch (error) {
    console.error("Image generation error:", error);
    res.status(500).json({ error: error.message || "Photo generation में समस्या आई।" });
  }
});

app.post("/api/edit-image", upload.single("photo"), async (req, res) => {
  try {
    if (!requireAI(res)) return;
    if (!req.file) return res.status(400).json({ error: "पहले अपनी फोटो चुनें।" });
    const prompt = String(req.body?.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "बताएँ कि फोटो में क्या बदलाव करना है।" });

    const response = await ai.models.generateContent({
      model: imageModel,
      contents: [
        {
          inlineData: {
            mimeType: req.file.mimetype,
            data: req.file.buffer.toString("base64")
          }
        },
        `Edit the supplied image according to this request. Preserve the main subject's identity and important details. Request: ${prompt}`
      ],
      config: { responseModalities: ["TEXT", "IMAGE"] }
    });

    const result = extractImage(response);
    if (!result) return res.status(502).json({ error: "मॉडल ने edited इमेज नहीं लौटाई। मॉडल की उपलब्धता और API access जाँचें।" });
    res.json(result);
  } catch (error) {
    console.error("Image editing error:", error);
    res.status(500).json({ error: error.message || "Photo editing में समस्या आई।" });
  }
});

// Video generation is not faked. Connect a video-generation provider/API before enabling this.
app.post("/api/video", (_req, res) => {
  res.status(501).json({
    error: "Video Generation अभी सेट नहीं है। इसके लिए अलग video-generation API और credentials चाहिए।"
  });
});

app.use((error, _req, res, _next) => {
  console.error("Request error:", error);
  res.status(400).json({ error: error.message || "Request में समस्या है।" });
});

app.listen(PORT, () => {
  console.log(`Anurag AI running on port ${PORT}`);
});
