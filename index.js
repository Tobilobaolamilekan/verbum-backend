// =====================================
// 0️⃣ REQUIRE MODULES
// =====================================
const express = require("express");
const fs = require("fs");
const path = require("path");
const bodyParser = require("body-parser");
const axios = require("axios");
const cron = require("node-cron");

// =====================================
// 1️⃣ APP SETUP
// =====================================
const app = express();
app.use(bodyParser.json());

// =====================================
// 2️⃣ FILE PATHS
// =====================================
const BIBLE_DIR = path.join(__dirname, "data/bible");
const USERS_FILE = path.join(__dirname, "data/users.json");
const HIGHLIGHT_FILE = path.join(__dirname, "data/highlights.json");
const AI_CHAT_FILE = path.join(__dirname, "data/ai_chats.json");
const DEVOTIONAL_FILE = path.join(__dirname, "data/devotionals.json");
const PRAYER_FILE = path.join(__dirname, "data/prayers.json");

// =====================================
// 3️⃣ BIBLE BOOK ORDER
// =====================================
const BOOK_ORDER = [
  "genesis","exodus","leviticus","numbers","deuteronomy",
  "joshua","judges","ruth","1samuel","2samuel",
  "1kings","2kings","1chronicles","2chronicles","ezra","nehemiah","esther",
  "job","psalms","proverbs","ecclesiastes","songofsolomon",
  "isaiah","jeremiah","lamentations","ezekiel","daniel",
  "hosea","joel","amos","obadiah","jonah","micah","nahum","habakkuk",
  "zephaniah","haggai","zechariah","malachi",
  "matthew","mark","luke","john","acts",
  "romans","1corinthians","2corinthians","galatians","ephesians",
  "philippians","colossians","1thessalonians","2thessalonians",
  "1timothy","2timothy","titus","philemon",
  "hebrews","james","1peter","2peter","1john","2john","3john","jude","revelation"
];

// =====================================
// 4️⃣ HELPER FUNCTIONS
// =====================================
function readJSON(file) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, "[]");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function saveJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
function getDailyChatLimit(subscription) {
  switch(subscription) {
    case "free": return 1;
    case "$5": return 10;
    case "$10": return 20;
    case "$80": return 50;
    case "$150": return Infinity;
    default: return 1;
  }
}

// =====================================
// 5️⃣ USER ROUTES
// =====================================
app.post("/register", (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: "Name required" });
  const users = readJSON(USERS_FILE);
  const user_id = `user_${Date.now()}`;
  users.push({ user_id, name, subscription: "free" });
  saveJSON(USERS_FILE, users);
  res.json({ user_id, name, subscription: "free" });
});

app.post("/login", (req, res) => {
  const { user_id } = req.body;
  const users = readJSON(USERS_FILE);
  const user = users.find(u => u.user_id === user_id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json(user);
});

// =====================================
// 6️⃣ BIBLE ROUTES
// =====================================
app.get("/books", (req, res) => {
  const files = fs.readdirSync(BIBLE_DIR).map(f => f.replace(".json","").toLowerCase());
  const orderedBooks = BOOK_ORDER.filter(book => files.includes(book));
  res.json({ books: orderedBooks });
});

app.get("/bible/:book/:chapter", (req, res) => {
  const book = req.params.book.toLowerCase();
  const chapter = parseInt(req.params.chapter);
  const file = path.join(BIBLE_DIR, `${book}.json`);
  if (!fs.existsSync(file)) return res.status(404).json({ error: "Book not found" });
  const verses = JSON.parse(fs.readFileSync(file,"utf8"))
    .filter(v => v.chapterNumber === chapter)
    .map(v => ({ verse: v.verseNumber, text: v.value }));
  if (verses.length === 0) return res.status(404).json({ error: "Chapter not found" });
  res.json({ book, chapter, verses });
});

// =====================================
// 7️⃣ HIGHLIGHTS
// =====================================
app.post("/highlight", (req,res)=>{
  const { user_id, book, chapter, verse, color } = req.body;
  if(!user_id || !book || !chapter || !verse) return res.status(400).json({error:"Missing fields"});
  const highlights = readJSON(HIGHLIGHT_FILE);
  highlights.push({ user_id, book, chapter, verse, color: color || "yellow", created_at:new Date().toISOString() });
  saveJSON(HIGHLIGHT_FILE, highlights);
  res.json({success:true});
});

app.get("/highlights/:user_id", (req,res)=>{
  const highlights = readJSON(HIGHLIGHT_FILE).filter(h=>h.user_id===req.params.user_id);
  const sorted = highlights.sort((a,b)=>{
    return BOOK_ORDER.indexOf(a.book)-BOOK_ORDER.indexOf(b.book) || a.chapter-b.chapter || a.verse-b.verse;
  });
  res.json({highlights:sorted});
});

app.post("/unhighlight",(req,res)=>{
  const { user_id, book, chapter, verse } = req.body;
  if(!user_id || !book || !chapter || !verse) return res.status(400).json({error:"Missing fields"});
  let highlights = readJSON(HIGHLIGHT_FILE);
  highlights = highlights.filter(h=>!(h.user_id===user_id && h.book===book && h.chapter===chapter && h.verse===verse));
  saveJSON(HIGHLIGHT_FILE, highlights);
  res.json({success:true});
});

// =====================================
// 8️⃣ QUIZ (Random verses)
// =====================================
app.get("/quiz/:book",(req,res)=>{
  const book = req.params.book.toLowerCase();
  const file = path.join(BIBLE_DIR,`${book}.json`);
  if(!fs.existsSync(file)) return res.status(404).json({error:"Book not found"});
  const verses = JSON.parse(fs.readFileSync(file,"utf8"));
  const shuffled = verses.sort(()=>0.5-Math.random());
  const quiz = shuffled.slice(0,5).map(v=>({
    question:`What does ${book} ${v.chapterNumber}:${v.verseNumber} say?`,
    answer:v.value
  }));
  res.json({book,quiz});
});

// =====================================
// 9️⃣ AI-POWERED GODLY CHAT
// =====================================
app.post("/chat", async (req,res)=>{
  const { user_id, message } = req.body;
  if(!user_id || !message) return res.status(400).json({error:"Missing fields"});
  const users = readJSON(USERS_FILE);
  const user = users.find(u=>u.user_id===user_id);
  if(!user) return res.status(404).json({error:"User not found"});

  // Daily limit
  let chats = readJSON(AI_CHAT_FILE);
  const today = new Date().toISOString().split("T")[0];
  let userChat = chats.find(c=>c.user_id===user_id && c.date===today);
  if(!userChat){ userChat={user_id,date:today,count:0}; chats.push(userChat); }
  const limit = getDailyChatLimit(user.subscription);
  if(userChat.count>=limit) return res.status(403).json({error:"Daily AI chat limit reached"});

  try{
    const prompt = `
You are a Christian Bible assistant.
Answer ONLY with Godly, Bible-based guidance.
Do not promote sin, hate, or false doctrine.
User question: "${message}"
`;

    const response = await axios.post(
      "https://api.groq.com/v1/infer",
      { model:"gpt-neo", input:prompt },
      { headers:{ "Authorization":"Bearer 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","Content-Type":"application/json" } }
    );

    const aiReply = response.data.output || "Godly guidance coming soon...";
    userChat.count += 1;
    saveJSON(AI_CHAT_FILE,chats);
    res.json({reply:aiReply, remaining:limit-userChat.count});
  }catch(err){
    console.error(err);
    res.status(500).json({error:"AI server error"});
  }
});

// =====================================
// 🔟 AI-GENERATED DAILY DEVOTIONALS & PRAYERS
// =====================================
async function generateDailyContent(type){
  const today = new Date().toISOString().split("T")[0];
  const file = type==="devotional"? DEVOTIONAL_FILE : PRAYER_FILE;
  let content = readJSON(file).find(d=>d.date===today);
  if(content) return content;

  const prompt = type==="devotional"?
    `Write a short Bible-based daily devotional for today.`:
    `Write a Bible-based ${type==="prayer"?"morning":"night"} prayer for today.`;

  const response = await axios.post(
    "https://api.groq.com/v1/infer",
    { model:"gpt-neo", input:prompt },
    { headers:{ "Authorization":"Bearer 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","Content-Type":"application/json" } }
  );

  const text = response.data.output || `${type} content placeholder`;
  const newContent = { date:today, text };
  const all = readJSON(file); all.push(newContent); saveJSON(file,all);
  return newContent;
}

app.get("/devotional", async (req,res)=>{ res.json(await generateDailyContent("devotional")); });
app.get("/prayer/morning", async (req,res)=>{ res.json(await generateDailyContent("morning")); });
app.get("/prayer/night", async (req,res)=>{ res.json(await generateDailyContent("night")); });

// =====================================
// 1️⃣1️⃣ SCHEDULE DAILY AI CONTENT
// =====================================
cron.schedule("0 6 * * *", async () => {
  try {
    await generateDailyContent("devotional");
    await generateDailyContent("morning");
    await generateDailyContent("night");
    console.log("✅ Daily devotionals and prayers generated for today.");
  } catch (err) {
    console.error("❌ Error generating daily content:", err);
  }
});

// =====================================
// 1️⃣2️⃣ SUBSCRIPTION
// =====================================
app.post("/subscribe",(req,res)=>{
  const { user_id,type } = req.body;
  const users = readJSON(USERS_FILE);
  const user = users.find(u=>u.user_id===user_id);
  if(!user) return res.status(404).json({error:"User not found"});
  user.subscription=type;
  saveJSON(USERS_FILE,users);
  res.json({success:true});
});
app.get("/subscription/:user_id",(req,res)=>{
  const user_id = req.params.user_id;
  const users = readJSON(USERS_FILE);
  const user = users.find(u=>u.user_id===user_id);
  if(!user) return res.status(404).json({error:"User not found"});
  res.json({subscription:user.subscription});
});

// =====================================
// 1️⃣3️⃣ START SERVER
// =====================================
const PORT = 3000;
app.listen(PORT,()=>{console.log(`Verbum backend running on port ${PORT}`);});
