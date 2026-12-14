
app.post("/api/image", async (req, res) => {
  try {
    const { prompt } = req.body;
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;

    if (!prompt) {
      return res.status(400).json({ error: "Photo prompt लिखें" });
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
        body: JSON.stringify({ prompt })
      }
    );

    const data = await response.json();

    if (!response.ok || !data.result?.image) {
      return res.status(502).json({
        error: data.errors?.[0]?.message || "Photo generation failed"
      });
    }

    res.json({
      image: "data:image/png;base64," + data.result.image
    });

  } catch (error) {
    res.status(500).json({
      error: "Image server error"
    });
  }
});

    
