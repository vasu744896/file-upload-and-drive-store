import express from "express";
import multer from "multer";
import fs from "fs";
import dotenv from "dotenv";
import { google } from "googleapis";

dotenv.config();

const app = express();
const upload = multer({ dest: "tmp/" });

const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// -------- Helper: get or create client folder --------
async function getOrCreateClientFolder(drive, rootFolderId, clientId) {
  const res = await drive.files.list({
    q: `
      name='${clientId}'
      and mimeType='application/vnd.google-apps.folder'
      and '${rootFolderId}' in parents
      and trashed=false
    `,
    fields: "files(id, name)",
  });

  if (res.data.files.length > 0) {
    return res.data.files[0].id;
  }

  const folder = await drive.files.create({
    requestBody: {
      name: clientId,
      mimeType: "application/vnd.google-apps.folder",
      parents: [rootFolderId],
    },
  });

  return folder.data.id;
}

// -------- OAuth login --------
app.get("/auth", (req, res) => {
  const url = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/drive.file"],
  });
  res.redirect(url);
});

// -------- OAuth callback --------
app.get("/oauth2callback", async (req, res) => {
  const { code } = req.query;
  const { tokens } = await oAuth2Client.getToken(code);
  oAuth2Client.setCredentials(tokens);
  fs.writeFileSync("token.json", JSON.stringify(tokens, null, 2));
  res.send("Login successful. You can now upload files.");
});

// -------- Upload (FINAL) --------
app.post("/upload", upload.single("file"), async (req, res) => {
  try {
    const clientId = req.body.clientId;
    if (!clientId) {
      return res.status(400).json({ error: "clientId is required" });
    }

    if (!fs.existsSync("token.json")) {
      return res.status(401).json({ error: "Login required" });
    }

    const tokens = JSON.parse(fs.readFileSync("token.json"));
    oAuth2Client.setCredentials(tokens);

    const drive = google.drive({ version: "v3", auth: oAuth2Client });

    const clientFolderId = await getOrCreateClientFolder(
      drive,
      process.env.GOOGLE_ROOT_FOLDER_ID,
      clientId
    );

    const response = await drive.files.create({
      requestBody: {
        name: req.file.originalname,
        parents: [clientFolderId],
      },
      media: {
        mimeType: req.file.mimetype,
        body: fs.createReadStream(req.file.path),
      },
    });

    fs.unlinkSync(req.file.path);

    res.json({
      success: true,
      clientId,
      fileId: response.data.id,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Upload failed" });
  }
});

app.listen(process.env.PORT, () => {
  console.log(`Server running on http://localhost:${process.env.PORT}`);
  console.log(`Login once: http://localhost:3000/auth`);
});
