
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static("public"));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("केवल JPG, PNG या WebP फोटो स्वीकार हैं।"));
    }
  }
});

app.get("/", (req, res) => {
  res.send("Anurag AI is running!");
});

// AI CHAT
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;

    if (!message) {
      return res.status(400).json({ error: "Message लिखें।" });
    }

    if (!apiKey) {
      return res.status(500).json({
        error: "Gemini API key missing"
      });
    }

    const model =
      process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{ text: message }]
          }]
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data.error?.message || "Gemini API error"
      });
    }

    const reply =
      data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("") || "जवाब नहीं मिला।";

    res.json({ reply });

  } catch (error) {
    console.error("Chat error:", error);
    res.status(500).json({ error: "Chat server error" });
  }
});

// AI PHOTO GENERATION
app.post("/api/image", async (req, res) => {
  try {
    const { prompt } = req.body;
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;

    if (!prompt) {
      return res.status(400).json({
        error: "Photo prompt लिखें।"
      });
    }

    if (!accountId || !apiToken) {
      return res.status(500).json({
        error: "Cloudflare settings missing"
      });
    }

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ prompt })
      }
    );

    const data = await response.json();

    if (!response.ok || !data.result?.image) {
      console.error("Image error:", data);
      return res.status(502).json({
        error: data.errors?.[0]?.message || "Photo generation failed"
      });
    }

    res.json({
      image: "data:image/jpeg;base64," + data.result.image
    });

  } catch (error) {
    console.error("Image error:", error);
    res.status(500).json({ error: "Image server error" });
  }
});

// PHOTO EDITING
app.post("/api/edit-image", upload.single("photo"), async (req, res) => {
  try {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    const prompt = req.body.prompt;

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

    if (!accountId || !apiToken) {
      return res.status(500).json({
        error: "Cloudflare settings missing"
      });
    }

    const form = new FormData();
    form.append("prompt", prompt);
    form.append("input_image_0", new Blob(
      [req.file.buffer],
      { type: req.file.mimetype }
    ), "photo");

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`
        },
        body: form
      }
    );

    const data = await response.json();

    if (!response.ok || !data.result?.image) {
      console.error("Edit error:", data);
      return res.status(502).json({
        error: data.errors?.[0]?.message || "Photo editing failed"
      });
    }

    res.json({
      image: "data:image/jpeg;base64," + data.result.image
    });

  } catch (error) {
    console.error("Edit error:", error);
    res.status(500).json({
      error: "Photo editing server error"
    });
  }
});

// UPLOAD ERROR HANDLER
app.use((err, req, res, next) => {
  console.error("Upload error:", err.message);
  res.status(400).json({ error: err.message });
});

// START SERVER
app.listen(PORT, () => {
  console.log(`Anurag AI running on port ${PORT}`);
});
