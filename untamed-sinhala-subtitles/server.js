const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const helmet = require("helmet");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const { rateLimit } = require("express-rate-limit");
const multer = require("multer");
const { MongoClient, ObjectId } = require("mongodb");

const ROOT = __dirname;
const MAX_FILE_SIZE = 2 * 1024 * 1024;
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;

function requireEnvironment(env) {
  const required = ["MONGODB_URI", "MONGODB_DB", "ADMIN_USERNAME", "ADMIN_PASSWORD", "SESSION_SECRET"];
  const missing = required.filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  if (env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  if (env.ADMIN_PASSWORD.length < 12) {
    throw new Error("ADMIN_PASSWORD must contain at least 12 characters.");
  }
}

function normalizeKey(value) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function parseUploadMetadata(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Provide valid subtitle details.");
  }
  const series = typeof body.series === "string" ? body.series.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const language = typeof body.language === "string" ? body.language.trim() : "";
  const season = Number(body.season);
  const episode = Number(body.episode);

  if (!series || series.length > 80 || /[\u0000-\u001f\u007f]/.test(series) || !normalizeKey(series)) {
    throw new Error("Enter a valid series name (up to 80 characters).");
  }
  if (!Number.isInteger(season) || season < 1 || season > 99) {
    throw new Error("Season must be a whole number from 1 to 99.");
  }
  if (!Number.isInteger(episode) || episode < 1 || episode > 999) {
    throw new Error("Episode must be a whole number from 1 to 999.");
  }
  if (title.length > 120 || /[\u0000-\u001f\u007f]/.test(title)) {
    throw new Error("Episode title must be 120 characters or fewer and contain no control characters.");
  }
  if (!language || language.length > 40 || /[\u0000-\u001f\u007f]/.test(language) || !normalizeKey(language)) {
    throw new Error("Enter a valid subtitle language (up to 40 characters).");
  }

  return {
    series,
    seriesKey: normalizeKey(series),
    season,
    episode,
    title,
    language,
    languageKey: normalizeKey(language)
  };
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value && Buffer.isBuffer(value.buffer)) return value.buffer.subarray(0, value.position);
  throw new Error("Stored subtitle file is invalid.");
}

function toPublicSubtitle(document) {
  return {
    id: document._id.toString(),
    series: document.series,
    season: document.season,
    episode: document.episode,
    title: document.title || "",
    language: document.language,
    format: "SRT",
    available: Boolean(document.fileData),
    updated: document.updated || null
  };
}

function createApp({ db, sessionStore, env = process.env }) {
  const app = express();
  const collection = db.collection("subtitles");
  const isProduction = env.NODE_ENV === "production";

  app.disable("x-powered-by");
  if (isProduction) app.set("trust proxy", 1);
  app.use(helmet());
  app.use(express.json({ limit: "10kb" }));
  app.use(session({
    name: "subtitle_admin",
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    cookie: {
      httpOnly: true,
      sameSite: "strict",
      secure: isProduction,
      maxAge: SESSION_MAX_AGE
    }
  }));

  function sameOrigin(req, res, next) {
    const expected = `${req.protocol}://${req.get("host")}`;
    if (req.get("origin") !== expected) {
      return res.status(403).json({ error: "Request origin is not allowed." });
    }
    next();
  }

  function requireAdmin(req, res, next) {
    if (req.session.isAdmin !== true) return res.status(401).json({ error: "Admin sign-in required." });
    next();
  }

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Try again in 15 minutes." }
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 5, parts: 6 },
    fileFilter(_req, file, callback) {
      if (path.extname(file.originalname).toLowerCase() !== ".srt") {
        return callback(new Error("Only .srt subtitle files are accepted."));
      }
      callback(null, true);
    }
  });

  app.get("/api/subtitles", async (_req, res, next) => {
    try {
      const documents = await collection.find({}).sort({ seriesKey: 1, season: 1, episode: 1, languageKey: 1 }).toArray();
      res.json(documents.map(toPublicSubtitle));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/subtitles", requireAdmin, async (_req, res, next) => {
    try {
      const documents = await collection.find({}).sort({ seriesKey: 1, season: 1, episode: 1, languageKey: 1 }).toArray();
      res.json(documents.map(toPublicSubtitle));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/subtitles/:id/download", async (req, res, next) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(404).json({ error: "Subtitle not found." });
    try {
      const document = await collection.findOne({ _id: new ObjectId(req.params.id) });
      if (!document || !document.fileData) return res.status(404).json({ error: "Subtitle file not found." });
      const fileName = `${document.series}-S${String(document.season).padStart(2, "0")}E${String(document.episode).padStart(2, "0")}-${document.language}.srt`
        .replace(/[\\/"\r\n]/g, "-");
      res.set("Content-Type", "application/x-subrip; charset=utf-8");
      res.attachment(fileName);
      res.send(toBuffer(document.fileData));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/admin/session", (req, res) => {
    res.json({ authenticated: req.session.isAdmin === true });
  });

  app.post("/api/admin/login", sameOrigin, loginLimiter, (req, res, next) => {
    const username = typeof req.body.username === "string" ? req.body.username : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!safeEqual(username, env.ADMIN_USERNAME) || !safeEqual(password, env.ADMIN_PASSWORD)) {
      return res.status(401).json({ error: "Invalid username or password." });
    }
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.isAdmin = true;
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.json({ authenticated: true });
      });
    });
  });

  app.post("/api/admin/logout", sameOrigin, (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("subtitle_admin", { httpOnly: true, sameSite: "strict", secure: isProduction });
      res.status(204).end();
    });
  });

  app.post("/api/subtitles", sameOrigin, requireAdmin, (req, res, next) => {
    upload.single("file")(req, res, async (uploadError) => {
      if (uploadError) {
        const status = uploadError instanceof multer.MulterError && uploadError.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        return res.status(status).json({ error: uploadError.message });
      }
      let metadata;
      try {
        metadata = parseUploadMetadata(req.body);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      if (!req.file) return res.status(400).json({ error: "Choose an SRT subtitle file to upload." });

      try {
        const updated = new Date().toISOString().slice(0, 10);
        const result = await collection.findOneAndUpdate(
          {
            seriesKey: metadata.seriesKey,
            season: metadata.season,
            episode: metadata.episode,
            languageKey: metadata.languageKey
          },
          {
            $set: {
              ...metadata,
              fileName: path.basename(req.file.originalname),
              fileData: req.file.buffer,
              updated
            },
            $setOnInsert: { created: updated }
          },
          { upsert: true, returnDocument: "after" }
        );
        const document = result && result.value ? result.value : result;
        res.status(201).json(toPublicSubtitle(document));
      } catch (error) {
        next(error);
      }
    });
  });

  app.put("/api/subtitles/:id", sameOrigin, requireAdmin, async (req, res, next) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(404).json({ error: "Subtitle not found." });
    let metadata;
    try {
      metadata = parseUploadMetadata(req.body);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    try {
      const result = await collection.findOneAndUpdate(
        { _id: new ObjectId(req.params.id) },
        { $set: { ...metadata, updated: new Date().toISOString().slice(0, 10) } },
        { returnDocument: "after" }
      );
      const document = result && result.value ? result.value : result;
      if (!document) return res.status(404).json({ error: "Subtitle not found." });
      res.json(toPublicSubtitle(document));
    } catch (error) {
      if (error && error.code === 11000) {
        return res.status(409).json({ error: "Another subtitle already uses that series, episode, and language." });
      }
      next(error);
    }
  });

  app.delete("/api/subtitles/:id", sameOrigin, requireAdmin, async (req, res, next) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(404).json({ error: "Subtitle not found." });
    try {
      const result = await collection.deleteOne({ _id: new ObjectId(req.params.id) });
      if (!result.deletedCount) return res.status(404).json({ error: "Subtitle not found." });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  app.get("/", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
  app.get("/admin.html", (_req, res) => res.sendFile(path.join(ROOT, "admin.html")));
  for (const directory of ["assets", "css", "js"]) {
    app.use(`/${directory}`, express.static(path.join(ROOT, directory), { index: false }));
  }

  app.use((error, _req, res, _next) => {
    console.error("Request failed:", error);
    if (res.headersSent) return;
    res.status(500).json({ error: "The request could not be completed." });
  });

  return app;
}

async function seedExistingEpisodes(db) {
  const settings = db.collection("settings");
  if (await settings.findOne({ _id: "untamed-seed-v1" })) return;

  const collection = db.collection("subtitles");
  const episodes = JSON.parse(await fs.readFile(path.join(ROOT, "data", "episodes.json"), "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  for (const episode of episodes) {
    const series = "Untamed";
    const metadata = {
      series,
      seriesKey: normalizeKey(series),
      season: episode.season,
      episode: episode.episode,
      title: episode.title || "",
      language: episode.language || "Sinhala",
      languageKey: normalizeKey(episode.language || "Sinhala")
    };
    await collection.updateOne(
      {
        seriesKey: metadata.seriesKey,
        season: metadata.season,
        episode: metadata.episode,
        languageKey: metadata.languageKey
      },
      { $setOnInsert: { ...metadata, fileData: null, updated: episode.updated || null, created: today } },
      { upsert: true }
    );
  }
  await settings.updateOne(
    { _id: "untamed-seed-v1" },
    { $setOnInsert: { completed: new Date() } },
    { upsert: true }
  ).catch((error) => {
    if (!error || error.code !== 11000) throw error;
  });
}

async function start() {
  requireEnvironment(process.env);
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB);
  const clientPromise = Promise.resolve(client);
  const collection = db.collection("subtitles");
  await collection.createIndex(
    { seriesKey: 1, season: 1, episode: 1, languageKey: 1 },
    { unique: true, name: "unique_series_episode_language" }
  );
  await seedExistingEpisodes(db);
  const sessionStore = MongoStore.create({
    clientPromise,
    dbName: process.env.MONGODB_DB,
    collectionName: "adminSessions",
    ttl: SESSION_MAX_AGE / 1000
  });
  const app = createApp({ db, sessionStore });
  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, () => {
    console.log(`Subtitle site listening on port ${port}`);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.close(async () => {
        sessionStore.close();
        await client.close();
        process.exit(0);
      });
    });
  }
}

if (require.main === module) {
  start().catch((error) => {
    console.error("Could not start subtitle site:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp, normalizeKey, parseUploadMetadata, requireEnvironment, safeEqual, seedExistingEpisodes, start, toBuffer };
