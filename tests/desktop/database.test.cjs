const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const {
  PERSONAL_PROFILE_PHONE, initializeDatabase, createDatabase, testDatabase, engineEnvironment, probeDatabaseUrl,
} = require("../../desktop/database.cjs");
const { desktopSchema } = require("../../desktop/prepare-database.cjs");

const runtimeDirectory = path.resolve(__dirname, "../../desktop/build/database");
const fixtureDirectories = [];

async function profileDirectory() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "english-summary-desktop-db-test-"));
  fixtureDirectories.push(directory);
  return directory;
}

after(async () => {
  for (const directory of fixtureDirectories) await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
});

async function createLesson(db, userId, marker) {
  return db.lesson.create({
    data: {
      userId, videoId: "dQw4w9WgXcQ", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: marker, targetLanguage: "english", transcriptSource: "youtube-captions", status: "READY",
      segments: { create: [{ orderIndex: 0, startSeconds: 0, speaker: "A", text: "Hello there." }] },
      grammarPoints: { create: [{ orderIndex: 1, explanation: "Greeting", examples: ["Hi", "Hello", "Good day", "Good morning"] }] },
      quizQuestions: { create: [{ orderIndex: 1, prompt: "_______ there.", options: ["Hello", "Walk", "Food"], correctIndex: 0 }] },
      vocabItems: { create: [{ orderIndex: 1, term: "hello", meaning: "xin chào", example: "Hello there." }] },
      writingPrompts: { create: [{ orderIndex: 1, viMeaning: "Xin chào.", enAnswer: "Hello." }] },
    },
    include: { grammarPoints: true, quizQuestions: true, vocabItems: true, writingPrompts: true },
  });
}

test("desktop schemas track canonical models with only the SQLite scalar-list adaptations", async () => {
  const source = await fs.readFile(path.resolve(__dirname, "../../prisma/schema.prisma"), "utf8");
  for (const provider of ["sqlite", "postgres"]) {
    const actual = await fs.readFile(path.resolve(__dirname, `../../desktop/prisma/${provider}/schema.prisma`), "utf8");
    assert.equal(actual.replace(/\r\n/g, "\n"), desktopSchema(source, provider));
  }
  const postgresSql = await fs.readFile(path.resolve(__dirname, "../../desktop/prisma/postgres/migrations/20261205000000_desktop_init/migration.sql"), "utf8");
  assert.doesNotMatch(postgresSql, /CREATE SCHEMA|"public"\./i);
  assert.match(postgresSql, /CREATE TABLE "Lesson"/);
});

test("local migrations preserve JSON, relations, flashcards and profile across restart", async (t) => {
  const userData = await profileDirectory();
  const settings = { storageMode: "local", profileId: randomUUID() };
  const first = await initializeDatabase({ runtimeDirectory, userData, settings });
  t.after(() => first.db.$disconnect());
  assert.match(first.databaseUrl, /^file:/);
  assert.equal(first.user.phone, PERSONAL_PROFILE_PHONE);
  const lesson = await createLesson(first.db, first.user.id, "SQLite persisted lesson");
  assert.deepEqual(lesson.grammarPoints[0].examples, ["Hi", "Hello", "Good day", "Good morning"]);
  assert.deepEqual(lesson.quizQuestions[0].options, ["Hello", "Walk", "Food"]);
  const now = new Date();
  const flashcard = await first.db.flashcard.create({ data: {
    userId: first.user.id, vocabItemId: lesson.vocabItems[0].id, due: now,
    stability: 0, difficulty: 0, elapsedDays: 0, scheduledDays: 0, learningSteps: 0, reps: 0, lapses: 0, state: "New",
  } });
  await first.db.reviewLog.create({ data: {
    flashcardId: flashcard.id, rating: "Good", state: "Review", due: now,
    stability: 1, difficulty: 1, elapsedDays: 0, lastElapsedDays: 0, scheduledDays: 1, learningSteps: 0, reviewedAt: now,
  } });
  await first.db.practiceAttempt.create({ data: {
    lessonId: lesson.id, promptId: lesson.writingPrompts[0].id, promptIndex: 1,
    userId: first.user.id, displayName: "Local learner", answer: "Hello.", isCorrect: true, score: 100,
  } });
  await first.db.userPoint.create({ data: { userId: first.user.id, date: now, source: "daily_lesson", points: 1, meta: { lessonId: lesson.id } } });
  const migrationsBefore = await first.db.$queryRawUnsafe('SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY migration_name');
  assert.equal(migrationsBefore.length, 1);
  await first.db.$disconnect();

  const reopened = await initializeDatabase({ runtimeDirectory, userData, settings: { storageMode: "local", profileId: randomUUID() } });
  t.after(() => reopened.db.$disconnect());
  assert.equal(reopened.user.id, first.user.id);
  const persisted = await reopened.db.lesson.findUnique({ where: { id: lesson.id }, include: { grammarPoints: true, quizQuestions: true } });
  assert.equal(persisted.title, "SQLite persisted lesson");
  assert.deepEqual(persisted.quizQuestions[0].options, ["Hello", "Walk", "Food"]);
  assert.equal(await reopened.db.flashcard.count({ where: { userId: first.user.id } }), 1);
  assert.equal(await reopened.db.reviewLog.count(), 1);
  assert.equal(await reopened.db.practiceAttempt.count(), 1);
  assert.deepEqual((await reopened.db.userPoint.findFirst()).meta, { lessonId: lesson.id });
  assert.deepEqual(await reopened.db.$queryRawUnsafe('SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY migration_name'), migrationsBefore);

  await reopened.db.lesson.delete({ where: { id: lesson.id } });
  assert.equal(await reopened.db.vocabItem.count(), 0);
  assert.equal(await reopened.db.flashcard.count(), 0);
  assert.equal(await reopened.db.reviewLog.count(), 0);
  assert.equal(await reopened.db.practiceAttempt.count(), 0);
});

test("a moved runtime loads its own Prisma native engine without repository dependencies", async () => {
  const directory = await profileDirectory();
  const userData = path.join(directory, "Dữ liệu học cá nhân có dấu và khoảng trắng");
  const movedRuntime = path.join(directory, "Runtime di chuyển có dấu");
  await fs.cp(runtimeDirectory, movedRuntime, { recursive: true });
  const script = `const {initializeDatabase}=require(process.argv[1]);(async()=>{const {db}=await initializeDatabase({runtimeDirectory:process.argv[2],userData:process.argv[3],settings:{storageMode:"local"}});try{if(await db.user.count()!==1)throw new Error("Profile missing");console.log("ok");}finally{await db.$disconnect();}})().catch(error=>{console.error(error);process.exitCode=1;});`;
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", script, path.resolve(__dirname, "../../desktop/database.cjs"), movedRuntime, userData], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) { reject(new Error(stderr || `Moved runtime process exited ${code}`)); return; }
      try { assert.equal(stdout.trim(), "ok"); resolve(); } catch (error) { reject(error); }
    });
  });
});

test("PostgreSQL failures stay explicit, redact credentials and never create a local database", async () => {
  const userData = await profileDirectory();
  const socket = net.createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const settings = { storageMode: "postgres", databaseUrl: `postgresql://private_user:secret_password@127.0.0.1:${port}/desktop_fixture?schema=desktop_fixture&connect_timeout=1` };
  for (const operation of [testDatabase, initializeDatabase]) {
    await assert.rejects(operation({ runtimeDirectory, userData, settings }), (error) => {
      assert.match(error.message, /PostgreSQL/);
      assert.equal(error.message.includes("secret_password"), false);
      assert.equal(error.message.includes("private_user"), false);
      assert.equal(error.safeMessage, error.message);
      return true;
    });
  }
  await assert.rejects(fs.access(path.join(userData, "data", "lessons.db")), { code: "ENOENT" });
});

test("engine environment ignores inherited database targets and probes enforce finite timeouts", () => {
  const explicitUrl = "postgresql://u:p@127.0.0.1:1/fixture?schema=desktop_fixture&connect_timeout=0&socket_timeout=0&pool_timeout=0";
  const environment = engineEnvironment(explicitUrl);
  assert.equal(environment.DATABASE_URL, explicitUrl);
  assert.equal(Object.hasOwn(environment, "DIRECT_URL"), false);
  assert.equal(Object.hasOwn(environment, "SHADOW_DATABASE_URL"), false);
  const bounded = new URL(probeDatabaseUrl(explicitUrl, 1500));
  for (const option of ["connect_timeout", "pool_timeout", "socket_timeout"]) assert.equal(bounded.searchParams.get(option), "2");
});

const fixturePostgres = process.env.DESKTOP_TEST_POSTGRES_URL;
test("PostgreSQL probe is read-only and dedicated data survives a new installation profile", { skip: !fixturePostgres }, async (t) => {
  const url = new URL(fixturePostgres);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "55439");
  assert.equal(url.pathname, "/desktop_fixture");
  assert.equal(url.searchParams.get("schema"), "fixture_desktop");
  const userData = await profileDirectory();
  const settings = { storageMode: "postgres", databaseUrl: fixturePostgres };
  const inspection = createDatabase({ runtimeDirectory, ...settings });
  t.after(() => inspection.$disconnect());
  const schemaCount = async () => inspection.$queryRawUnsafe("SELECT count(*)::int AS count FROM information_schema.schemata WHERE schema_name = 'fixture_desktop'");
  const before = await schemaCount();
  await testDatabase({ runtimeDirectory, settings });
  assert.deepEqual(await schemaCount(), before);
  const first = await initializeDatabase({ runtimeDirectory, userData, settings });
  t.after(() => first.db.$disconnect());
  const lesson = await createLesson(first.db, first.user.id, `PostgreSQL persisted ${randomUUID()}`);
  await first.db.$disconnect();
  const recovered = await initializeDatabase({ runtimeDirectory, userData: path.join(userData, "fresh-install"), settings: { ...settings, profileId: randomUUID() } });
  t.after(() => recovered.db.$disconnect());
  assert.equal(recovered.user.id, first.user.id);
  const persisted = await recovered.db.lesson.findUnique({ where: { id: lesson.id }, include: { quizQuestions: true } });
  assert.deepEqual(persisted.quizQuestions[0].options, ["Hello", "Walk", "Food"]);
  assert.equal(await recovered.db.user.count({ where: { phone: PERSONAL_PROFILE_PHONE } }), 1);
  const publicTables = await inspection.$queryRawUnsafe("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('User','Lesson','_prisma_migrations')");
  assert.deepEqual(publicTables, []);
  await recovered.db.lesson.delete({ where: { id: lesson.id } });
  await assert.rejects(fs.access(path.join(userData, "data", "lessons.db")), { code: "ENOENT" });
});
