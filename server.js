
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static("public"));

app.get("/", (req, res) => {
  res.send("Anurag AI Server is Running!");
});

// AI CHAT
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;

    if (!message) {
      return res.status(400).json({
        error: "Message is required"
      });
    }

    if (!apiKey) {
      return res.status(500).json({
        error: "Gemini API key is missing"
      });
    }

    const model =
      process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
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
        .join("") || "No response";

    res.json({ reply });

  } catch (error) {
    console.error("Chat error:", error);
    res.status(500).json({
      error: "Chat server error"
    });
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
        error: "Photo prompt लिखें"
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
          "Authorization": `Bearer ${apiToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          prompt: prompt,
          steps: 4
        })
      }
    );

    const data = await response.json();

    if (!response.ok || !data.result?.image) {
      console.error("Cloudflare image error:", data);

      return res.status(502).json({
        error:
          data.errors?.[0]?.message ||
          "Photo generation failed"
      });
    }

    res.json({
      image: "data:image/jpeg;base64," + data.result.image
    });

  } catch (error) {
    console.error("Image error:", error);

    res.status(500).json({
      error: "Image server error"
    });
  }
});

// START SERVER
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Anurag AI running on port ${PORT}`);
});

    
