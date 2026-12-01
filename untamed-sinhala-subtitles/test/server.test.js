const test = require("node:test");
const assert = require("node:assert/strict");
const session = require("express-session");
const { ObjectId } = require("mongodb");
const request = require("supertest");
const { createApp, normalizeKey, parseUploadMetadata, requireEnvironment, safeEqual } = require("../server");

const credentials = {
  SESSION_SECRET: "a-secure-test-session-secret-with-more-than-32-characters",
  ADMIN_USERNAME: "admin",
  ADMIN_PASSWORD: "a-long-test-password"
};

test("normalizeKey makes case and punctuation-insensitive series keys", () => {
  assert.equal(normalizeKey("  The Good-Place!  "), "the-good-place");
  assert.equal(normalizeKey("සිංහල කතාව"), "සිංහල-කතාව");
});

test("parseUploadMetadata accepts a new series and normalizes its lookup keys", () => {
  assert.deepEqual(parseUploadMetadata({
    series: "  New Show ",
    season: "2",
    episode: "12",
    title: " Finale ",
    language: " Sinhala "
  }), {
    series: "New Show",
    seriesKey: "new-show",
    season: 2,
    episode: 12,
    title: "Finale",
    language: "Sinhala",
    languageKey: "sinhala"
  });
});

test("parseUploadMetadata rejects invalid season and episode values", () => {
  assert.throws(() => parseUploadMetadata({
    series: "Show",
    season: "1.5",
    episode: "2",
    language: "Sinhala"
  }), /Season must be a whole number/);
  assert.throws(() => parseUploadMetadata({
    series: "Show",
    season: "1",
    episode: "0",
    language: "Sinhala"
  }), /Episode must be a whole number/);
});

test("parseUploadMetadata rejects header control characters", () => {
  assert.throws(() => parseUploadMetadata({
    series: "Show\r\nContent-Type: text/html",
    season: "1",
    episode: "2",
    language: "Sinhala"
  }), /valid series name/);
});

test("requireEnvironment reports missing configuration and short secrets", () => {
  assert.throws(() => requireEnvironment({}), /MONGODB_URI/);
  assert.throws(() => requireEnvironment({
    MONGODB_URI: "mongodb://localhost",
    MONGODB_DB: "subtitles",
    ADMIN_USERNAME: "admin",
    ADMIN_PASSWORD: "long-enough-password",
    SESSION_SECRET: "short"
  }), /SESSION_SECRET must contain at least 32 characters/);
});

test("safeEqual handles matching and different-length credentials", () => {
  assert.equal(safeEqual("admin", "admin"), true);
  assert.equal(safeEqual("admin", "admin1"), false);
});

function createTestApp() {
  const documents = [{
    _id: new ObjectId(),
    series: "Untamed",
    seriesKey: "untamed",
    season: 1,
    episode: 1,
    title: "A Celestial Event",
    language: "Sinhala",
    languageKey: "sinhala",
    fileData: Buffer.from("subtitle text"),
    updated: "2026-11-30"
  }];
  const collection = {
    find: () => ({ sort: () => ({ toArray: async () => documents }) }),
    findOne: async ({ _id }) => documents.find((document) => document._id.equals(_id)) || null,
    findOneAndUpdate: async (query, update, options) => {
      let document = query._id
        ? documents.find((item) => item._id.equals(query._id))
        : documents.find((item) => item.seriesKey === query.seriesKey
          && item.season === query.season
          && item.episode === query.episode
          && item.languageKey === query.languageKey);
      if (document) {
        Object.assign(document, update.$set);
      } else if (options && options.upsert) {
        document = { _id: new ObjectId(), ...update.$set };
        documents.push(document);
      }
      return document;
    },
    deleteOne: async ({ _id }) => {
      const index = documents.findIndex((document) => document._id.equals(_id));
      if (index < 0) return { deletedCount: 0 };
      documents.splice(index, 1);
      return { deletedCount: 1 };
    }
  };
  const app = createApp({
    db: { collection: () => collection },
    sessionStore: new session.MemoryStore(),
    env: { ...credentials, NODE_ENV: "test" }
  });
  return { app, documents };
}

function startTestServer(app) {
  const server = app.listen(0);
  return new Promise((resolve) => {
    server.once("listening", () => {
      const address = server.address();
      resolve({ server, origin: `http://127.0.0.1:${address.port}` });
    });
  });
}

test("subtitle listing and downloads are public while uploads require admin sign-in", async (t) => {
  const { app, documents } = createTestApp();
  const { server, origin } = await startTestServer(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const list = await request(server).get("/api/subtitles").expect(200);
  assert.equal(list.body[0].series, "Untamed");
  assert.equal(list.body[0].available, true);

  const download = await request(server).get(`/api/subtitles/${documents[0]._id}/download`).expect(200);
  assert.equal(download.text, "subtitle text");

  await request(server)
    .post("/api/subtitles")
    .set("Origin", origin)
    .field("series", "New Show")
    .expect(401);
});

test("unknown API routes return a JSON error instead of an HTML page", async (t) => {
  const { app } = createTestApp();
  const { server } = await startTestServer(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const response = await request(server).get("/api/unknown").expect(404);
  assert.match(response.headers["content-type"], /application\/json/);
  assert.equal(response.body.error, "API route not found.");
});

test("an authenticated admin can upload an SRT for a new series", async (t) => {
  const { app } = createTestApp();
  const { server, origin } = await startTestServer(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const admin = request.agent(server);

  await admin
    .post("/api/admin/login")
    .set("Origin", origin)
    .send({ username: credentials.ADMIN_USERNAME, password: credentials.ADMIN_PASSWORD })
    .expect(200);

  const upload = await admin
    .post("/api/subtitles")
    .set("Origin", origin)
    .field("series", "New Show")
    .field("season", "1")
    .field("episode", "2")
    .field("language", "Sinhala")
    .attach("file", Buffer.from("1\n00:00:01,000 --> 00:00:02,000\nHello\n"), "episode.srt")
    .expect(201);

  assert.equal(upload.body.series, "New Show");
  assert.equal(upload.body.episode, 2);
  assert.equal(upload.body.available, true);

  const list = await request(server).get("/api/subtitles").expect(200);
  assert.ok(list.body.some((episode) => episode.series === "New Show" && episode.episode === 2));
});

test("only an authenticated admin can edit and delete a subtitle", async (t) => {
  const { app, documents } = createTestApp();
  const { server, origin } = await startTestServer(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const id = documents[0]._id.toString();

  await request(server).get("/api/admin/subtitles").expect(401);
  await request(server)
    .delete(`/api/subtitles/${id}`)
    .set("Origin", origin)
    .expect(401);

  const admin = request.agent(server);
  await admin
    .post("/api/admin/login")
    .set("Origin", origin)
    .send({ username: credentials.ADMIN_USERNAME, password: credentials.ADMIN_PASSWORD })
    .expect(200);

  const updated = await admin
    .put(`/api/subtitles/${id}`)
    .set("Origin", origin)
    .send({ series: "Updated Show", season: 2, episode: 3, title: "Updated title", language: "Sinhala" })
    .expect(200);
  assert.equal(updated.body.series, "Updated Show");
  assert.equal(updated.body.season, 2);

  const download = await request(server).get(`/api/subtitles/${id}/download`).expect(200);
  assert.equal(download.text, "subtitle text");

  await admin
    .delete(`/api/subtitles/${id}`)
    .set("Origin", origin)
    .expect(204);
  await request(server).get(`/api/subtitles/${id}/download`).expect(404);
});
