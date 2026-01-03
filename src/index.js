import express from "express";
import multer from "multer";
import fs from "fs";
import dotenv from "dotenv";
import { google } from "googleapis";

dotenv.config();

// -----------------------------
// Express App
// -----------------------------
const app = express();
const upload = multer({ dest: "tmp/" });

// -----------------------------
// OAuth Client (CORRECT)
// -----------------------------
const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// -----------------------------
// STEP 1: Google Login
// -----------------------------
app.get("/auth", (req, res) => {
  const url = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/drive.file"],
  });

  res.redirect(url);
});

// -----------------------------
// STEP 2: OAuth Callback
// -----------------------------
app.get("/oauth2callback", async (req, res) => {
  try {
    const { code } = req.query;

    const { tokens } = await oAuth2Client.getToken(code);
    oAuth2Client.setCredentials(tokens);

    fs.writeFileSync("token.json", JSON.stringify(tokens, null, 2));

    res.send("Login successful. You can now upload files.");
  } catch (err) {
    console.error("OAuth Error:", err);
    res.status(500).send("OAuth failed");
  }
});

// -----------------------------
// STEP 3: Upload API
// -----------------------------
app.post("/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file received" });
    }

    if (!fs.existsSync("token.json")) {
      return res.status(401).json({
        error: "Not authenticated. Open /auth first.",
      });
    }

    const tokens = JSON.parse(fs.readFileSync("token.json"));
    oAuth2Client.setCredentials(tokens);

    const drive = google.drive({
      version: "v3",
      auth: oAuth2Client,
    });

    const response = await drive.files.create({
      requestBody: {
        name: req.file.originalname,
      },
      media: {
        mimeType: req.file.mimetype,
        body: fs.createReadStream(req.file.path),
      },
    });

    fs.unlinkSync(req.file.path);

    res.json({
      success: true,
      fileId: response.data.id,
    });
  } catch (err) {
    console.error("UPLOAD ERROR ↓↓↓");
    console.error(err?.message || err);

    res.status(500).json({
      error: "Upload failed",
      details: err?.message || "Unknown error",
    });
  }
});

// -----------------------------
// Start Server
// -----------------------------
app.listen(process.env.PORT, () => {
  console.log(`Server running on http://localhost:${process.env.PORT}`);
  console.log(`Login first: http://localhost:3000/auth`);
});
