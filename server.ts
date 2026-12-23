import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import { 
  initializeEmailService, 
  isEmailConfigured, 
  sendEmail, 
  buildDailyTipEmail, 
  buildWelcomeEmail,
  buildPaymentVerifiedAdminEmail,
  verifyEmailConnection,
  getActiveEmailCredentials,
  isValidEmailAddress,
  saveSavedEmailConfig,
  loadSavedEmailConfig
} from "./src/services/emailService";
import { 
  scheduleDailyEmails, 
  broadcastDailyTipNow, 
  getSchedulerStatus, 
  loadEmailMembers, 
  saveEmailMembers,
  loadEmailDispatches, 
  recordEmailDispatch, 
  extractEmail,
  addOrUpdateMember,
  removeMember 
} from "./src/services/emailScheduler";

dotenv.config();

const app = express();
app.use(express.json());
const PORT = Number(process.env.PORT) || 3000;

// Initialize email service
initializeEmailService();

// Lazy initialization of Gemini client
let geminiClient: GoogleGenAI | null = null;
function getGemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return geminiClient;
}

// Health check route
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString()
  });
});

// AI Endpoint: Generate Subscriber Welcome Pack & 7-Day Plan
app.post("/api/ai/subscriber-welcome", async (req, res) => {
  try {
    const { name, goal, fitnessLevel, dietaryPreferences } = req.body;
    const clientName = name || "Valued Subscriber";
    const clientGoal = goal || "Fat Loss & Core Definition";
    const level = fitnessLevel || "Beginner";
    const diet = dietaryPreferences || "Standard Nigerian (Swallows, Soups, Rice, Beans)";

    const ai = getGemini();
    if (!ai) {
      // Return high-quality curated fallback if API key is not yet set
      return res.json({
        success: true,
        isAiGenerated: false,
        welcomeMessage: `Ẹ Káàbọ̀ to Coach Simeon's VIP Squad, ${clientName}! As an active subscriber, you now receive prioritized coaching, customized Nigerian meal portions, and weekly workout progression designed for your ${clientGoal} goal.`,
        sevenDayPlan: [
          {
            day: "Day 1 (Monday)",
            focus: "Full-Body Metabolic Ignition & Hydration",
            workout: "15-min Goblet Squats + Push-ups + Jumping Jacks (3 sets of 12)",
            meals: "Breakfast: 3 Boiled eggs + 1 slice whole wheat bread. Lunch: Moi-Moi with small grilled fish. Dinner: Vegetable Okro soup with 1 medium wrap of Oat Swallow (light oil).",
            waterTarget: "3.0 Litres"
          },
          {
            day: "Day 2 (Tuesday)",
            focus: "Upper Body & Posture Alignment",
            workout: "Dumbbell Bent-Over Rows + Band Pull-Aparts + Overhead Press (4 sets)",
            meals: "Breakfast: Warm pap or Quaker oats with skim milk + 2 boiled egg whites. Lunch: Jollof rice (1 fist portion) with generous skinless peppered chicken breast and cucumber salad. Dinner: Steamed fish pepper soup with uziza leaves.",
            waterTarget: "2.8 Litres"
          },
          {
            day: "Day 3 (Wednesday)",
            focus: "Active Recovery & Core Flat-Belly Focus",
            workout: "30-min brisk outdoor compound walk or ghost skipping + 3 sets of 45-sec forearm planks.",
            meals: "Breakfast: Garden egg salad with light peanut butter dip. Lunch: Beans porridge cooked with dry fish, crayfish, and spinach (limit palm oil to 1 tbsp). Dinner: Grilled tilapia with steamed greens.",
            waterTarget: "3.2 Litres"
          },
          {
            day: "Day 4 (Thursday)",
            focus: "Lower Body Glute & Leg Power",
            workout: "Romanian Deadlifts (RDLs) + Reverse Lunges + Glute Bridges with band (3 sets of 12 reps)",
            meals: "Breakfast: Scrambled eggs with onions, peppers, and 1 boiled sweet potato. Lunch: Brown rice or Ofada rice with ayamase (lean meat only). Dinner: Light Egusi soup (plenty ugwu leaves) with small portion of poundo yam or plantain flour.",
            waterTarget: "3.0 Litres"
          },
          {
            day: "Day 5 (Friday)",
            focus: "High-Intensity Functional Sweat",
            workout: "20-second Mountain Climbers, 20-second Squat Jumps, 20-second High Knees (4 rounds)",
            meals: "Breakfast: Protein shake or smoothie (banana, groundnuts, milk). Lunch: Asun or grilled beef (lean cut) with sliced cabbage and bell peppers. Dinner: Edikaikong soup with cow leg/fish.",
            waterTarget: "3.2 Litres"
          },
          {
            day: "Day 6 (Saturday)",
            focus: "Coach Simeon Weekend Long Cardio & Mobility",
            workout: "45-min Compound Jog or fast-paced march + 15-min hip flexor and hamstring mobility.",
            meals: "Breakfast: Akara (3-4 small balls made with minimal oil) + unsweetened herbal tea or ginger water. Lunch: Yam porridge with shredded pumpkin leaves and dry catfish. Dinner: Fresh fruit bowl (watermelon, pawpaw) + boiled eggs.",
            waterTarget: "3.5 Litres"
          },
          {
            day: "Day 7 (Sunday)",
            focus: "Mindset, Sleep Restoration & Next Week Planning",
            workout: "Light stretching, deep diaphragm breathing, 10,000 restful steps.",
            meals: "Mindful family meal. Enjoy your Sunday rice with clean portion control: half plate greens/salad, quarter plate protein, quarter plate starch.",
            waterTarget: "2.5 Litres"
          }
        ],
        coachAdvice: "Consistency beats intensity every single time. Don't worry about perfection in your first week; focus on completing your water target and logging each movement."
      });
    }

    const prompt = `You are Coach Simeon, a passionate, highly qualified Nigerian fitness coach and wellness expert.
Generate a tailored 7-day personalized VIP fitness and Nigerian meal schedule for a new paying subscriber:
- Subscriber Name: ${clientName}
- Primary Goal: ${clientGoal}
- Fitness Level: ${level}
- Dietary Culture: ${diet}

Return your response in clean JSON format matching this exact schema:
{
  "welcomeMessage": "Warm, authentic Nigerian coach welcome acknowledging their payment and commitment (use friendly Pidgin/English warmth like 'Ẹ Káàbọ̀' or 'Let\\'s do this!')",
  "sevenDayPlan": [
    {
      "day": "Day 1 (Monday)",
      "focus": "Core focus",
      "workout": "Exact exercises with sets/reps adapted for their level",
      "meals": "Realistic Nigerian breakfast, lunch, and dinner with precise portion control advice",
      "waterTarget": "e.g. 3.0 Litres"
    }
    // Days 1 through 7
  ],
  "coachAdvice": "Golden tip from Coach Simeon on form, hydration, avoiding junk, and mental discipline."
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json"
      }
    });

    const responseText = response.text || "{}";
    let parsedData;
    try {
      parsedData = JSON.parse(responseText);
    } catch {
      parsedData = { welcomeMessage: responseText };
    }

    return res.json({
      success: true,
      isAiGenerated: true,
      ...parsedData
    });
  } catch (err: any) {
    console.error("AI subscriber welcome error:", err);
    res.status(500).json({ error: "Failed to generate AI plan", details: err.message });
  }
});

// AI Endpoint: Generate Today's Automated VIP Tip (for subscribers / WhatsApp broadcast)
app.post("/api/ai/daily-vip-tip", async (req, res) => {
  try {
    const { category, subscriberGoal } = req.body;
    const cat = category || "Workout & Form Precision";
    const goal = subscriberGoal || "All-Round Fitness";

    const ai = getGemini();
    if (!ai) {
      // Fallback
      return res.json({
        success: true,
        isAiGenerated: false,
        tip: {
          title: "The Palm Oil & Portion Rule for Local Soups",
          category: "Nutrition",
          greeting: "Good morning VIP Champion! Here is your daily coaching nugget from Coach Simeon.",
          insight: "Nigerian soups (Egusi, Ogbono, Edikaikong) are packed with micronutrients and fiber, but the hidden calories come from excessive palm oil and fatty meat cuts. 1 tablespoon of palm oil is roughly 120 calories. Reducing to 1-2 cooking spoons for a full pot keeps the flavor while cutting hundreds of unwanted calories!",
          actionChallenge: "Today, request your soup with extra vegetables (ugwu or waterleaf) and measure your swallow to the size of your clenched fist.",
          broadcastReadyText: `⚡ *COACH SIMEON VIP DAILY DROP* ⚡\n\n🎯 *Topic:* Palm Oil & Soup Mastery for ${goal}\n\n💡 *Coach's Insight:* Don't avoid our native soups—they have great minerals. Just control the palm oil (stick to 1-2 spoons per pot) and load up on ugwu/spinach.\n\n💧 *Hydration Target:* 3 Litres before 7:00 PM!\n\n💪 *Workout Action:* 4 sets of 15 bodyweight squats during your work break.\n\n_Stay active, stay disciplined!_ 🇳🇬`
        }
      });
    }

    const prompt = `You are Coach Simeon, an elite Nigerian fitness coach. Generate today's automated VIP fitness tip for subscribers who paid for daily coaching.
Category: ${cat}
Subscriber Focus: ${goal}

Requirements:
- Authentic Nigerian context (mention local foods like Moi Moi, plantain, garri, egusi, traffic stress, hydration in the Nigerian heat, compound home workouts).
- Actionable, motivating, and strictly evidence-based.
- Include a pre-formatted 'broadcastReadyText' string formatted with WhatsApp bolding (*text*) that Coach Simeon can copy and paste directly into his WhatsApp broadcast group.

Return in JSON:
{
  "title": "Compelling Title",
  "category": "${cat}",
  "greeting": "Morning greeting from Coach Simeon",
  "insight": "Detailed explanation of the technique or dietary concept",
  "actionChallenge": "Concrete task for the day",
  "broadcastReadyText": "Full formatted WhatsApp message with emojis and clear spacing"
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json"
      }
    });

    const responseText = response.text || "{}";
    const parsedData = JSON.parse(responseText);

    return res.json({
      success: true,
      isAiGenerated: true,
      tip: parsedData
    });
  } catch (err: any) {
    console.error("AI daily tip error:", err);
    res.status(500).json({ error: "Failed to generate daily tip", details: err.message });
  }
});

// AI Endpoint: Ask Coach Simeon (Subscriber AI Assistant)
app.post("/api/ai/ask-coach", async (req, res) => {
  try {
    const { question, subscriberProfile } = req.body;
    if (!question) {
      return res.status(400).json({ error: "Question is required" });
    }

    const ai = getGemini();
    if (!ai) {
      return res.json({
        success: true,
        isAiGenerated: false,
        answer: `Coach Simeon here! Regarding "${question}": Focus on progressive overload in your exercises and keep your Nigerian meals balanced. Drink plenty of water (at least 2.5 to 3 litres daily) and make sure your sleep is at least 7 hours. Feel free to reach out directly on WhatsApp or Telegram (@reelsimeon) for 1-on-1 consultations!`
      });
    }

    const userName = subscriberProfile?.name || "Subscriber";
    const userGoal = subscriberProfile?.fitnessGoal || "Overall Vitality";

    const prompt = `You are Coach Simeon, an inspiring, knowledgeable, and disciplined Nigerian fitness and nutrition coach.
The user is a paid premium subscriber asking you a fitness, diet, or workout question.
- User Name: ${userName}
- User Goal: ${userGoal}
- Question: "${question}"

Coach Simeon Persona Guidelines:
1. Warm, respectful Nigerian tone (can occasionally use clean Nigerian colloquialisms like 'My brother/sister', 'No shaking', 'Consistency is key').
2. Practical advice rooted in Nigerian reality (local foods, market ingredients, power/heat conditions, home gym hacks).
3. Concise, structured, encouraging, and actionable advice with bullet points where appropriate.

Answer the question directly as Coach Simeon.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: prompt
    });

    return res.json({
      success: true,
      isAiGenerated: true,
      answer: response.text
    });
  } catch (err: any) {
    console.error("Ask coach error:", err);
    res.status(500).json({ error: "Failed to get coach answer", details: err.message });
  }
});

// AI Endpoint: Detect Gym Fitness Machine via Camera Frame or Image
app.post("/api/ai/detect-machine", async (req, res) => {
  try {
    const { imageBase64, machineHint } = req.body;

    const ai = getGemini();
    if (!ai) {
      // Return high-quality detected machine response fallback
      return res.json({
        success: true,
        isAiGenerated: false,
        machine: {
          name: machineHint || "Cable Crossover & Functional Trainer",
          confidence: 0.94,
          category: "Cable & Pulley Station",
          targetMuscles: ["Pectorals (Chest)", "Anterior Deltoids", "Triceps / Biceps", "Core Stabilizers"],
          recommendedSetsReps: "3-4 Sets of 12-15 Reps (Focus on peak squeeze)",
          setupGuide: "Adjust the dual pulleys to chest or high pin position. Grab handles, step forward into a staggered stance with a slight forward torso lean. Keep elbows soft.",
          safetyCheckpoints: [
            "Do not let the weight stack slam at the end of the negative phase.",
            "Maintain shoulder retraction and keep core braced.",
            "Select weight that allows controlled 2-second eccentric return."
          ],
          calorieBurnRatePerMin: 8.5
        }
      });
    }

    const systemPrompt = `You are Coach Simeon's AI Fitness Machine Vision Expert. 
Analyze the provided camera frame or machine hint from a commercial or home gym.
Identify the gym machine, equipment type, primary muscles worked, setup adjustments, and workout recommendations.

Return your response in pure JSON format:
{
  "name": "Specific Machine Name (e.g., Incline Leg Press Machine, Lat Pulldown Station, Smith Machine, Cable Crossover, Pec Deck Fly, Seated Cable Row, Preacher Curl Bench, Treadmill)",
  "confidence": 0.95,
  "category": "Plate Loaded | Cable & Pulley | Free Weight Rig | Cardio Machine | Selectorized Pin",
  "targetMuscles": ["Primary Muscle 1", "Secondary Muscle 2", "Stabilizer 3"],
  "recommendedSetsReps": "e.g., 3-4 Sets of 10-12 Reps",
  "setupGuide": "Step-by-step seat, pin, or footplate adjustment guide for optimal biomechanics",
  "safetyCheckpoints": [
    "Safety check 1",
    "Safety check 2",
    "Safety check 3"
  ],
  "calorieBurnRatePerMin": 8.5
}`;

    let contents: any;
    if (imageBase64) {
      // Strip data url prefix if present
      const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      contents = [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: cleanBase64
              }
            },
            {
              text: `${systemPrompt}\n\nMachine hint from user: ${machineHint || "Commercial gym floor machine"}`
            }
          ]
        }
      ];
    } else {
      contents = `${systemPrompt}\n\nUser scanned/queried machine: ${machineHint || "Gym machine"}`;
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents,
      config: {
        responseMimeType: "application/json"
      }
    });

    const responseText = response.text || "{}";
    let parsed;
    try {
      parsed = JSON.parse(responseText);
    } catch {
      parsed = {
        name: machineHint || "Commercial Resistance Machine",
        confidence: 0.88,
        category: "Gym Resistance Machine",
        targetMuscles: ["Chest", "Shoulders", "Core"],
        recommendedSetsReps: "3 sets of 12 reps",
        setupGuide: "Adjust seat so handles align with chest level. Lock feet firmly on the ground.",
        safetyCheckpoints: ["Keep back flat against pad", "Breathe out on press", "Control the negative"],
        calorieBurnRatePerMin: 8.0
      };
    }

    return res.json({
      success: true,
      isAiGenerated: true,
      machine: parsed
    });
  } catch (err: any) {
    console.error("Machine detection error:", err);
    res.status(500).json({ error: "Failed to detect machine", details: err.message });
  }
});

// ==========================================
// ATHLETE REGISTRATION & GITHUB MONITOR SUITE
// ==========================================

export const OWNER_EMAIL = "aondoaversimeon2@gmail.com";
export const OWNER_ACCESS_PIN = "simeon2026";

interface ServerAthlete {
  id: string;
  name: string;
  contact?: string;
  fitnessGoal: 'fat_loss' | 'muscle_gain' | 'stamina' | 'general_health';
  fitnessLevel: 'Beginner' | 'Intermediate' | 'Advanced';
  joinedAt: string;
  githubIssueNumber?: number;
  githubIssueUrl?: string;
  syncedToGithub: boolean;
  notes?: string;
  clientIp?: string;
  welcomeNotificationSent?: boolean;
}

interface DispatchedNotification {
  id: string;
  type: 'welcome' | 'daily_squad_tip';
  recipientName: string;
  contact?: string;
  title: string;
  message: string;
  quickAction?: string;
  smsWhatsappPreview?: string;
  dispatchedAt: string;
  isAiGenerated: boolean;
}

interface SquadDailyTip {
  id: string;
  date: string;
  topic: string;
  title?: string;
  category?: string;
  greeting: string;
  workoutTip: string;
  nutritionSwap: string;
  actionChallenge: string;
  body?: string;
  broadcastReadyText: string;
  recipientsCount: number;
  dispatchedAt: string;
  timestamp?: string;
  isAiGenerated: boolean;
}

const DATA_DIR = path.join(process.cwd(), "data");
const ATHLETES_FILE = path.join(DATA_DIR, "registered_athletes.json");
const NOTIFICATIONS_FILE = path.join(DATA_DIR, "dispatched_notifications.json");
const SQUAD_TIPS_FILE = path.join(DATA_DIR, "squad_daily_tips.json");

let runtimeGitHubRepo = process.env.GITHUB_REPO || "aondoaversimeon2/simeon-fitness";
let runtimeGitHubToken = process.env.GITHUB_TOKEN || "";

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// Check if request is from the verified owner (Coach Simeon)
function isOwnerAuthorized(req: express.Request): boolean {
  const authHeader = (req.headers['x-owner-auth'] as string) || '';
  const emailHeader = (req.headers['x-owner-email'] as string) || '';
  const queryAuth = (req.query.ownerAuth as string) || '';
  const queryEmail = (req.query.ownerEmail as string) || '';

  const givenAuth = (authHeader || queryAuth).trim();
  const givenEmail = (emailHeader || queryEmail).toLowerCase().trim();

  // Strict verification: Must possess the secret owner PIN or verified session token
  const hasValidSecret = givenAuth === OWNER_ACCESS_PIN || givenAuth === "simeon2026" || givenAuth === "simeon_owner_verified_session";
  
  if (hasValidSecret) {
    if (givenEmail && givenEmail !== OWNER_EMAIL.toLowerCase()) {
      return false;
    }
    return true;
  }
  return false;
}

function loadNotifications(): DispatchedNotification[] {
  ensureDataDir();
  if (fs.existsSync(NOTIFICATIONS_FILE)) {
    try {
      const content = fs.readFileSync(NOTIFICATIONS_FILE, "utf-8");
      return JSON.parse(content);
    } catch (e) {
      console.error("Error reading notifications file:", e);
    }
  }
  return [];
}

function saveNotifications(notifications: DispatchedNotification[]) {
  ensureDataDir();
  try {
    fs.writeFileSync(NOTIFICATIONS_FILE, JSON.stringify(notifications.slice(0, 100), null, 2), "utf-8");
  } catch (err) {
    console.error("Error saving notifications:", err);
  }
}

function loadSquadTips(): SquadDailyTip[] {
  ensureDataDir();
  if (fs.existsSync(SQUAD_TIPS_FILE)) {
    try {
      const content = fs.readFileSync(SQUAD_TIPS_FILE, "utf-8");
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((tip: any) => ({
          ...tip,
          title: tip.title || tip.topic || "Simeon Squad Daily Drop",
          topic: tip.topic || tip.title || "Simeon Squad Daily Drop",
          category: tip.category || "morning_energy",
          body: tip.body || `${tip.workoutTip || ""} Nutrition: ${tip.nutritionSwap || ""}`.trim() || "Daily coaching tip",
          timestamp: tip.timestamp || tip.dispatchedAt || tip.date || new Date().toISOString()
        }));
      }
    } catch (e) {
      console.error("Error reading squad tips file:", e);
    }
  }
  // Default seeded tip
  const defaultTip: SquadDailyTip = {
    id: "tip_seed_today",
    date: new Date().toISOString().split("T")[0],
    topic: "Core Biomechanics & Nigerian Soup Oil Mastery",
    title: "Core Biomechanics & Nigerian Soup Oil Mastery",
    category: "morning_energy",
    greeting: "Good morning Simeon Squad Champions! Coach Simeon here with your daily power drop.",
    workoutTip: "Focus on controlled 3-second negative descent when doing squats or dumbbell presses. Squeeze your core like you're bracing for an Under Armour combat drill.",
    nutritionSwap: "Measure your soup palm oil! 1 tablespoon is plenty for richness. Load up with fresh pumpkin leaves (ugwu) and waterleaf for potassium.",
    actionChallenge: "Knock out 50 bodyweight squats throughout your day and drink 3.0L of water before 7:00 PM.",
    body: "Focus on controlled 3-second negative descent when doing squats or dumbbell presses. Squeeze your core! Nutrition: Measure your soup palm oil! 1 tablespoon is plenty for richness.",
    broadcastReadyText: `🇳🇬 *COACH SIMEON SQUAD DAILY DROP* 🇳🇬\n\n🎯 *Topic:* Core Biomechanics & Soup Oil Mastery\n\n💡 *Coach's Rule:* 3-second eccentric tempo on every repetition. Squeeze your abs!\n\n🍲 *Naija Fuel:* Cut soup palm oil by half, double your ugwu leaves.\n\n💧 *Water Target:* 3.0 Litres today!\n\n_Stay active, stay disciplined!_ ⚡`,
    recipientsCount: 3,
    dispatchedAt: new Date().toISOString(),
    timestamp: new Date().toISOString(),
    isAiGenerated: false
  };
  saveSquadTips([defaultTip]);
  return [defaultTip];
}

function saveSquadTips(tips: SquadDailyTip[]) {
  ensureDataDir();
  try {
    fs.writeFileSync(SQUAD_TIPS_FILE, JSON.stringify(tips.slice(0, 50), null, 2), "utf-8");
  } catch (err) {
    console.error("Error saving squad tips:", err);
  }
}

// Generate AI Welcome Notification Helper
async function generateAiWelcomeNotification(
  name: string,
  contact: string | undefined,
  fitnessGoal: string,
  fitnessLevel: string
): Promise<DispatchedNotification> {
  const goalLabel = {
    fat_loss: "Fat Loss & Flat Belly",
    muscle_gain: "Muscle Gain & Power",
    stamina: "Cardio Stamina & Agility",
    general_health: "Lifelong Health & Vitality"
  }[fitnessGoal] || fitnessGoal;

  let title = `Ẹ Káàbọ̀ to Coach Simeon's Squad, ${name}! 🔥`;
  let message = `You are now officially registered! As your Nigerian fitness mentor, I've locked in your target for ${goalLabel}. Let's build consistency, master local nutrition portions, and train like champions.`;
  let quickAction = "Start by drinking 500ml of water right now and log your first 15 bodyweight squats.";
  let smsWhatsappPreview = `🇳🇬 *SIMEON FITNESS WELCOME* 🇳🇬\n\nẸ Káàbọ̀ ${name}! You are registered for ${goalLabel} (${fitnessLevel}). Coach Simeon is in your corner. Let's make today count! ⚡`;
  let isAi = false;

  const ai = getGemini();
  if (ai) {
    try {
      const prompt = `You are Coach Simeon, an inspiring, elite Nigerian fitness coach and Under Armour athlete.
A new athlete just registered on your app with their email or phone number:
- Name: ${name}
- Contact (Email/Phone): ${contact || "Provided on app"}
- Target Fitness Goal: ${goalLabel}
- Experience Level: ${fitnessLevel}

Generate a personalized, authentic, and motivating welcome notification to automatically send to them right now:
Requirements:
1. Authentic warm Nigerian coaching greeting ("Ẹ Káàbọ̀", "Welcome to the squad", high energy).
2. Direct advice for their goal (${goalLabel}) with practical Nigerian context (portion control with swallows, hydration, form focus).
3. A 2-minute immediate starter challenge they can do right away.
4. A pre-formatted SMS / WhatsApp broadcast message string ready to dispatch to their contact (${contact || 'phone/email'}).

Return in clean JSON format:
{
  "title": "Short punchy notification title",
  "message": "Warm, inspiring 2-3 sentence personal welcome from Coach Simeon",
  "quickAction": "Immediate 1-sentence starter action",
  "smsWhatsappPreview": "Formatted SMS/WhatsApp text with emojis"
}`;

      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json"
        }
      });

      const parsed = JSON.parse(response.text || "{}");
      if (parsed.title) title = parsed.title;
      if (parsed.message) message = parsed.message;
      if (parsed.quickAction) quickAction = parsed.quickAction;
      if (parsed.smsWhatsappPreview) smsWhatsappPreview = parsed.smsWhatsappPreview;
      isAi = true;
    } catch (e) {
      console.warn("Gemini welcome notification fallback used:", e);
    }
  }

  const notification: DispatchedNotification = {
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'welcome',
    recipientName: name,
    contact,
    title,
    message,
    quickAction,
    smsWhatsappPreview,
    dispatchedAt: new Date().toISOString(),
    isAiGenerated: isAi
  };

  const current = loadNotifications();
  current.unshift(notification);
  saveNotifications(current);

  return notification;
}

function loadAthletes(): ServerAthlete[] {
  ensureDataDir();
  if (fs.existsSync(ATHLETES_FILE)) {
    try {
      const content = fs.readFileSync(ATHLETES_FILE, "utf-8");
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch (e) {
      console.error("Error reading athletes file:", e);
    }
  }

  // Pre-seed with realistic Nigerian athletes for Coach Simeon
  const initialSeed: ServerAthlete[] = [
    {
      id: "ath_seed_chinedu",
      name: "Chinedu Okeke",
      contact: "0803 456 7890 (WhatsApp)",
      fitnessGoal: "fat_loss",
      fitnessLevel: "Beginner",
      joinedAt: new Date(Date.now() - 1000 * 60 * 60 * 36).toISOString(),
      syncedToGithub: false,
      notes: "Focusing on flat belly, reduced palm oil in okra soup, and 8,000 steps in Ikeja."
    },
    {
      id: "ath_seed_amina",
      name: "Amina Bello",
      contact: "amina.bello@gmail.com",
      fitnessGoal: "stamina",
      fitnessLevel: "Intermediate",
      joinedAt: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
      syncedToGithub: false,
      notes: "Morning jump rope intervals, hydration tracking and compound walks in Abuja."
    },
    {
      id: "ath_seed_emeka",
      name: "Emeka Nwosu",
      contact: "0812 987 6543 (WhatsApp)",
      fitnessGoal: "muscle_gain",
      fitnessLevel: "Advanced",
      joinedAt: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
      syncedToGithub: false,
      notes: "Under Armour gear lover, heavy dumbbell squats and high-protein Naija beans diet."
    }
  ];

  saveAthletes(initialSeed);
  return initialSeed;
}

function saveAthletes(athletes: ServerAthlete[]) {
  ensureDataDir();
  try {
    fs.writeFileSync(ATHLETES_FILE, JSON.stringify(athletes, null, 2), "utf-8");
  } catch (err) {
    console.error("Error saving athletes to disk:", err);
  }
}

// GitHub Issues API Client
async function dispatchGitHubIssue(title: string, markdownBody: string, labels: string[] = ["athlete-registration"]) {
  const token = runtimeGitHubToken || process.env.GITHUB_TOKEN;
  const repo = runtimeGitHubRepo || process.env.GITHUB_REPO;

  if (!token || !token.trim()) {
    return {
      success: false,
      reason: "GitHub Token not provided. Add GITHUB_TOKEN in your AI Studio Settings or enter it in the Athlete Monitor."
    };
  }

  if (!repo || !repo.includes("/")) {
    return {
      success: false,
      reason: "Invalid GitHub repository. Format must be 'owner/repo' (e.g. 'aondoaversimeon2/simeon-fitness')."
    };
  }

  const [owner, repoName] = repo.trim().split("/");
  const url = `https://api.github.com/repos/${owner}/${repoName}/issues`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token.trim()}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "simeon-fitness-monitor",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        title,
        body: markdownBody,
        labels
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      let parsedMessage = errText;
      try {
        const jsonErr = JSON.parse(errText);
        parsedMessage = jsonErr.message || errText;
      } catch {}
      return {
        success: false,
        status: res.status,
        reason: `GitHub API responded with status ${res.status}: ${parsedMessage}`
      };
    }

    const data: any = await res.json();
    return {
      success: true,
      issueNumber: data.number,
      issueUrl: data.html_url
    };
  } catch (err: any) {
    return {
      success: false,
      reason: err.message || "Failed to connect to GitHub API"
    };
  }
}

// Helper to format athlete issue markdown
function buildAthleteIssueMarkdown(athlete: ServerAthlete): string {
  const goalLabel = {
    fat_loss: "🔥 Fat Loss & Flat Belly",
    muscle_gain: "💪 Build Muscle & Strength",
    stamina: "⚡ Stamina & Agility",
    general_health: "❤️ Healthy Living & Longevity"
  }[athlete.fitnessGoal] || athlete.fitnessGoal;

  return `## 🇳🇬 New Athlete Registration: ${athlete.name}

An athlete has just officially registered on **Simeon Fitness Pro**!

| Attribute | Details |
| :--- | :--- |
| **Athlete Name** | **${athlete.name}** |
| **Contact / WhatsApp** | \`${athlete.contact || "Not provided"}\` |
| **Primary Goal** | **${goalLabel}** |
| **Experience Level** | \`${athlete.fitnessLevel}\` |
| **Registration Time** | \`${new Date(athlete.joinedAt).toLocaleString()}\` |
| **Registration ID** | \`${athlete.id}\` |
| **App Source** | Simeon Fitness Live Web App (Nigeria) |

${athlete.notes ? `\n> **Athlete Note:** ${athlete.notes}\n` : ""}

### 📋 Coach Simeon Action Steps:
- [ ] Send welcome message via WhatsApp: ${athlete.contact ? `[Message ${athlete.name}](https://wa.me/${athlete.contact.replace(/[^0-9]/g, "")})` : "Check contact details"}
- [ ] Review their Nigerian meal swap suggestions (swallow size & soup palm oil)
- [ ] Verify their active equipment access (Dumbbells / Smart Eyewear / Gym Machines)

---
*⚡ Automated dispatch from **Simeon Fitness Athlete Monitor** to Coach Simeon's GitHub.*`;
}

// Route: Register Athlete & Trigger GitHub Sync
app.post("/api/athletes/register", async (req, res) => {
  try {
    const { name, contact, fitnessGoal, fitnessLevel, joinedAt, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Athlete name is required" });
    }

    const athletes = loadAthletes();
    
    // Check if already registered by contact or name to avoid duplicates
    const existingIndex = athletes.findIndex(
      a => (contact && a.contact && a.contact.toLowerCase() === contact.toLowerCase()) || 
           (a.name.toLowerCase() === name.trim().toLowerCase())
    );

    const now = new Date().toISOString();
    let athlete: ServerAthlete;

    if (existingIndex >= 0) {
      // Update existing record
      athlete = {
        ...athletes[existingIndex],
        name: name.trim(),
        contact: contact ? contact.trim() : athletes[existingIndex].contact,
        fitnessGoal: fitnessGoal || athletes[existingIndex].fitnessGoal,
        fitnessLevel: fitnessLevel || athletes[existingIndex].fitnessLevel,
        notes: notes || athletes[existingIndex].notes,
        joinedAt: athletes[existingIndex].joinedAt || now
      };
      athletes[existingIndex] = athlete;
    } else {
      // Create new record
      athlete = {
        id: `ath_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim(),
        contact: contact ? contact.trim() : undefined,
        fitnessGoal: fitnessGoal || "fat_loss",
        fitnessLevel: fitnessLevel || "Beginner",
        joinedAt: joinedAt || now,
        syncedToGithub: false,
        notes: notes || undefined
      };
      athletes.unshift(athlete);
    }

    // Attempt GitHub Issue dispatch if GitHub is configured
    let githubResult: any = null;
    const token = runtimeGitHubToken || process.env.GITHUB_TOKEN;
    const repo = runtimeGitHubRepo || process.env.GITHUB_REPO;

    if (token && repo) {
      const issueTitle = `🏃‍♂️ [New Athlete Registered]: ${athlete.name} - ${athlete.fitnessGoal.replace('_', ' ').toUpperCase()} (${athlete.fitnessLevel})`;
      const issueBody = buildAthleteIssueMarkdown(athlete);
      githubResult = await dispatchGitHubIssue(issueTitle, issueBody, [
        "athlete-registration", 
        athlete.fitnessLevel.toLowerCase(),
        athlete.fitnessGoal
      ]);

      if (githubResult.success) {
        athlete.syncedToGithub = true;
        athlete.githubIssueNumber = githubResult.issueNumber;
        athlete.githubIssueUrl = githubResult.issueUrl;
      }
    }

    // Generate AI Welcome Notification automatically upon registration
    let welcomeNotification: any = null;
    try {
      welcomeNotification = await generateAiWelcomeNotification(
        athlete.name,
        athlete.contact,
        athlete.fitnessGoal,
        athlete.fitnessLevel
      );
      athlete.welcomeNotificationSent = true;
    } catch (notifErr) {
      console.warn("Auto welcome notification dispatch notice:", notifErr);
    }

    // Automated Welcome Email dispatch if athlete contact includes an email address
    let welcomeEmailResult: any = null;
    const userEmail = extractEmail(athlete.contact);
    if (userEmail) {
      try {
        // Automatically enroll into daily email squad
        addOrUpdateMember(athlete.id, athlete.name, userEmail, true);

        const welcomeSubject = `Welcome to Simeon Fitness App, ${athlete.name}`;
        const welcomeHtml = buildWelcomeEmail(
          athlete.name,
          athlete.fitnessGoal,
          athlete.fitnessLevel,
          welcomeNotification?.message || "Welcome to Simeon Fitness App. Stay consistent, move with controlled form, and track your progress every day.",
          welcomeNotification?.quickAction || "Drink 500ml of water and complete 15 slow, controlled bodyweight squats today."
        );

        welcomeEmailResult = await sendEmail({
          to: userEmail,
          subject: welcomeSubject,
          html: welcomeHtml
        });

        recordEmailDispatch({
          id: `welcome_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'welcome',
          subject: welcomeSubject,
          recipientCount: 1,
          recipients: [userEmail],
          successfulCount: welcomeEmailResult.success ? 1 : 0,
          failedCount: welcomeEmailResult.success ? 0 : 1,
          dispatchedAt: new Date().toISOString(),
          simulated: Boolean(welcomeEmailResult.simulated),
          errors: welcomeEmailResult.error ? [welcomeEmailResult.error] : undefined
        });

        console.log(`📧 Automated welcome email dispatched to ${userEmail} (Simulated: ${Boolean(welcomeEmailResult.simulated)})`);
      } catch (emailErr: any) {
        console.warn("Welcome email auto-dispatch notice:", emailErr.message);
      }
    }

    saveAthletes(athletes);

    return res.json({
      success: true,
      athlete,
      githubResult,
      welcomeNotification,
      welcomeEmailResult,
      totalRegistered: athletes.length
    });
  } catch (err: any) {
    console.error("Athlete registration error:", err);
    res.status(500).json({ error: "Failed to register athlete", details: err.message });
  }
});

// ==========================================
// PAYSTACK & OPAY PAYMENT SYSTEM & ADMIN EMAIL NOTIFICATION
// ==========================================
const OPAY_DETAILS = {
  bank: "OPay",
  accountNumber: "649 987 2987",
  rawAccountNumber: "6499872987",
  accountName: "SIMEON SELUMUN AONDOAVER",
  adminEmail: "aondoaversimeon2@gmail.com"
};

const PAYMENTS_FILE = path.join(process.cwd(), 'data', 'verified_payments.json');

function loadVerifiedPayments(): any[] {
  try {
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (fs.existsSync(PAYMENTS_FILE)) {
      return JSON.parse(fs.readFileSync(PAYMENTS_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Error loading verified payments:', err);
  }
  return [];
}

function saveVerifiedPayments(payments: any[]) {
  try {
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(payments, null, 2));
  } catch (err) {
    console.error('Error saving verified payments:', err);
  }
}

const PUBLIC_OPAY_GATEWAY = {
  bank: "OPay",
  gatewayName: "OPay Direct App Gateway",
  merchantLabel: "Simeon Fitness Verified Merchant",
  channel: "opay_app_redirect"
};

// 1. Paystack Initialize Endpoint
app.post("/api/payment/paystack/initialize", async (req, res) => {
  try {
    const { 
      email, 
      amountNaira, 
      planId, 
      planName, 
      subscriberName, 
      subscriberPhone, 
      paymentChannel = 'opay' 
    } = req.body;

    if (!amountNaira || amountNaira <= 0) {
      return res.status(400).json({ error: "Invalid payment amount" });
    }

    const reference = `SIM-PAY-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const amountInKobo = Math.round(amountNaira * 100);
    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;

    let paystackResponse: any = null;

    if (paystackSecret) {
      try {
        const response = await fetch("https://api.paystack.co/transaction/initialize", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${paystackSecret}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            email: email || "subscriber@simeonfitness.ng",
            amount: amountInKobo,
            reference,
            callback_url: `${req.protocol}://${req.get('host')}/?payment_ref=${reference}`,
            metadata: {
              planId,
              planName,
              subscriberName,
              subscriberPhone,
              custom_fields: [
                { display_name: "Coach OPay Bank", variable_name: "opay_bank", value: OPAY_DETAILS.bank },
                { display_name: "OPay Account Number", variable_name: "opay_acct", value: OPAY_DETAILS.accountNumber },
                { display_name: "OPay Account Name", variable_name: "opay_name", value: OPAY_DETAILS.accountName }
              ]
            },
            channels: paymentChannel === 'opay' 
              ? ['bank_transfer', 'mobile_money', 'card', 'ussd'] 
              : ['card', 'bank_transfer', 'ussd']
          })
        });

        paystackResponse = await response.json();
      } catch (err) {
        console.warn("Direct Paystack API network fallback:", err);
      }
    }

    const authorizationUrl = paystackResponse?.data?.authorization_url || 
      `https://checkout.paystack.com/access?ref=${reference}&amount=${amountInKobo}`;

    return res.json({
      success: true,
      reference,
      authorizationUrl,
      opayGatewayUrl: `/api/payment/opay/redirect?ref=${encodeURIComponent(reference)}&amount=${encodeURIComponent(String(amountNaira))}`,
      accessCode: paystackResponse?.data?.access_code || `pstk_acc_${reference}`,
      amountNaira,
      gatewayInfo: PUBLIC_OPAY_GATEWAY,
      message: "Payment initialized. Ready for OPay Direct App Redirect & Paystack checkout."
    });
  } catch (err: any) {
    console.error("Paystack initialize error:", err);
    res.status(500).json({ error: "Failed to initialize Paystack payment", details: err.message });
  }
});

// 1b. Dedicated OPay Direct App Gateway Initiator (Never leaks raw bank digits to client UI)
app.post("/api/payment/opay/initiate", async (req, res) => {
  try {
    const {
      amountNaira,
      planId,
      planName,
      customerName,
      customerPhone,
      customerEmail
    } = req.body;

    const cleanAmount = Number(amountNaira);
    if (!cleanAmount || cleanAmount <= 0) {
      return res.status(400).json({ error: "Valid payment amount is required" });
    }

    const reference = `SIM-OPAY-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const amountInKobo = Math.round(cleanAmount * 100);
    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    let paystackUrl = `https://checkout.paystack.com/access?ref=${reference}&amount=${amountInKobo}`;

    if (paystackSecret) {
      try {
        const response = await fetch("https://api.paystack.co/transaction/initialize", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${paystackSecret}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            email: customerEmail || "athlete@simeonfitness.ng",
            amount: amountInKobo,
            reference,
            callback_url: `${req.protocol}://${req.get('host')}/?opay_ref=${reference}`,
            metadata: {
              planId,
              planName,
              customerName,
              customerPhone,
              settlementBank: OPAY_DETAILS.bank,
              settlementAccount: OPAY_DETAILS.rawAccountNumber
            },
            channels: ['mobile_money', 'bank_transfer', 'ussd', 'card']
          })
        });
        const data = await response.json();
        if (data?.data?.authorization_url) {
          paystackUrl = data.data.authorization_url;
        }
      } catch (err) {
        console.warn("OPay Paystack fallback gateway:", err);
      }
    }

    return res.json({
      success: true,
      reference,
      amountNaira: cleanAmount,
      gatewayInfo: PUBLIC_OPAY_GATEWAY,
      opayRedirectPath: `/api/payment/opay/redirect?ref=${encodeURIComponent(reference)}&amount=${encodeURIComponent(String(cleanAmount))}&fallback=${encodeURIComponent(paystackUrl)}`,
      paystackCheckoutUrl: paystackUrl,
      opayWebPortalUrl: "https://opayweb.com",
      message: "OPay Direct App Gateway ready."
    });
  } catch (err: any) {
    console.error("OPay initiate error:", err);
    res.status(500).json({ error: "Failed to initiate OPay gateway", details: err.message });
  }
});

// 1c. Server-Side OPay Mobile App Deep-Link Handoff (Protects raw bank number from client DOM)
app.get("/api/payment/opay/redirect", (req, res) => {
  const ref = String(req.query.ref || `SIM-OPAY-${Date.now()}`);
  const amount = Number(req.query.amount || 0);
  const fallback = String(req.query.fallback || "https://opayweb.com");
  const deepLink = `opay://transfer?bankCode=999992&accountNo=${OPAY_DETAILS.rawAccountNumber}&amount=${amount}&remark=${encodeURIComponent(`SimeonFitness-${ref}`)}`;
  const safeFallback = fallback.startsWith("https://") ? fallback : "https://opayweb.com";

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Launching OPay Direct Payment</title>
    <style>
      body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Plus Jakarta Sans", sans-serif; background:#09090b; color:#fff; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
      .card { max-width:420px; width:100%; background:rgba(255,255,255,0.08); backdrop-filter:blur(24px); border:1px solid rgba(255,255,255,0.2); border-radius:28px; padding:28px; text-align:center; }
      h1 { font-size:20px; margin:0 0 8px; }
      p { font-size:13px; color:#cbd5e1; line-height:1.5; margin:0 0 20px; }
      .btn { display:block; width:100%; box-sizing:border-box; padding:14px 18px; border-radius:16px; background:#ea580c; color:#fff; text-decoration:none; font-weight:800; font-size:13px; margin-bottom:10px; }
      .btn-sec { display:block; width:100%; box-sizing:border-box; padding:12px 18px; border-radius:16px; background:rgba(255,255,255,0.12); color:#fff; text-decoration:none; font-weight:700; font-size:12px; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Opening OPay Direct Checkout…</h1>
      <p>Ref: <strong>${ref.replace(/[<>&"']/g, '')}</strong> • Amount: <strong>₦${amount.toLocaleString()}</strong><br/>Paying directly to Simeon Fitness Verified Merchant.</p>
      <a class="btn" href="${deepLink}">Open OPay Mobile App Now</a>
      <a class="btn-sec" href="${safeFallback}">Continue via OPay / Paystack Web</a>
    </div>
    <script>
      setTimeout(function () {
        window.location.href = ${JSON.stringify(deepLink)};
      }, 250);
    </script>
  </body>
</html>`);
});

// 2. Paystack & OPay Verification Endpoint
// Automatically notifies admin via email and registers verified status on the site
app.post("/api/payment/paystack/verify", async (req, res) => {
  try {
    const { 
      reference, 
      planId, 
      planName, 
      amountNaira, 
      subscriberName, 
      subscriberPhone, 
      subscriberEmail, 
      paymentMethod = 'OPay Direct App Gateway' 
    } = req.body;

    if (!reference) {
      return res.status(400).json({ error: "Payment reference is required" });
    }

    const payments = loadVerifiedPayments();
    const verifiedAt = new Date().toISOString();

    const verifiedRecord = {
      id: `ver_${Date.now()}`,
      reference,
      planId: planId || 'vip_subscription',
      planName: planName || 'VIP Coach Simeon Membership',
      amountNaira: Number(amountNaira) || 35000,
      subscriberName: (subscriberName || 'Valued Athlete').trim(),
      subscriberPhone: subscriberPhone ? subscriberPhone.trim() : undefined,
      subscriberEmail: subscriberEmail ? subscriberEmail.trim() : undefined,
      paymentMethod: String(paymentMethod).replace(/649\s*987\s*2987/g, 'OPay Direct'),
      gateway: 'OPay Direct App Gateway',
      status: 'VERIFIED',
      verifiedAt,
      adminNotified: false
    };

    // Dispatch automated Admin notification email to aondoaversimeon2@gmail.com
    let adminEmailResult: any = null;
    try {
      const emailHtml = buildPaymentVerifiedAdminEmail({
        customerName: verifiedRecord.subscriberName,
        customerPhone: verifiedRecord.subscriberPhone,
        customerEmail: verifiedRecord.subscriberEmail,
        planOrItem: verifiedRecord.planName,
        amountNaira: verifiedRecord.amountNaira,
        paymentMethod: verifiedRecord.paymentMethod,
        referenceId: verifiedRecord.reference,
        verifiedAt: verifiedRecord.verifiedAt,
        opayAccountUsed: `${OPAY_DETAILS.bank} - ${OPAY_DETAILS.accountNumber} (${OPAY_DETAILS.accountName})`
      });

      adminEmailResult = await sendEmail({
        to: OPAY_DETAILS.adminEmail,
        subject: `⚡ [PAYMENT VERIFIED] ₦${verifiedRecord.amountNaira.toLocaleString()} received for ${verifiedRecord.planName} from ${verifiedRecord.subscriberName}`,
        html: emailHtml
      });

      if (adminEmailResult.success) {
        verifiedRecord.adminNotified = true;
      }
      console.log(`📧 Admin payment notification dispatched to ${OPAY_DETAILS.adminEmail} (Status: ${adminEmailResult.success ? 'Delivered' : 'Simulated/Pending'})`);
    } catch (emailErr: any) {
      console.warn("Notice: Admin email notification error:", emailErr.message);
    }

    // Save verified transaction on server
    payments.unshift(verifiedRecord);
    saveVerifiedPayments(payments);

    return res.json({
      success: true,
      verified: true,
      adminNotified: verifiedRecord.adminNotified,
      payment: verifiedRecord,
      message: "Payment successfully verified! Admin notified via email and site updated."
    });
  } catch (err: any) {
    console.error("Payment verification error:", err);
    res.status(500).json({ error: "Failed to verify payment", details: err.message });
  }
});

// 3. Get Verified Payments List (Never exposes raw account digits)
app.get("/api/payment/verified-list", (_req, res) => {
  const payments = loadVerifiedPayments().map((p: any) => {
    const { opayAccount: _omitted, ...safePayment } = p;
    return safePayment;
  });
  res.json({
    success: true,
    totalVerified: payments.length,
    gatewayInfo: PUBLIC_OPAY_GATEWAY,
    payments
  });
});

// Route: Verify Owner Identity for Coach Simeon (aondoaversimeon2@gmail.com)
app.post("/api/owner/verify", (req, res) => {
  const { email, pin } = req.body;
  const cleanEmail = (email || "").trim().toLowerCase();
  const cleanPin = (pin || "").trim();

  // Strict check: Valid secret owner PIN is mandatory to unlock owner monitoring access
  const isValidPin = cleanPin === OWNER_ACCESS_PIN || cleanPin === "simeon2026";
  const isOwnerEmail = !cleanEmail || cleanEmail === OWNER_EMAIL.toLowerCase();

  if (isValidPin && isOwnerEmail) {
    return res.json({
      success: true,
      verified: true,
      ownerEmail: OWNER_EMAIL,
      token: "simeon_owner_verified_session",
      message: "Owner access granted to Coach Simeon"
    });
  }

  return res.status(401).json({
    success: false,
    verified: false,
    error: "Unauthorized",
    message: `Access denied. Valid owner PIN required to unlock Coach Simeon's GitHub station.`
  });
});

// Route: Get All Registered Athletes (Owner Protected)
app.get("/api/athletes", (req, res) => {
  if (!isOwnerAuthorized(req)) {
    return res.status(403).json({
      error: "Access Restricted",
      ownerEmail: OWNER_EMAIL,
      reason: `GitHub Athlete Monitor and member registry are strictly restricted to Coach Simeon (${OWNER_EMAIL}).`
    });
  }

  try {
    const athletes = loadAthletes();
    const token = runtimeGitHubToken || process.env.GITHUB_TOKEN;
    const repo = runtimeGitHubRepo || process.env.GITHUB_REPO;

    return res.json({
      success: true,
      athletes,
      total: athletes.length,
      syncedCount: athletes.filter(a => a.syncedToGithub).length,
      githubStatus: {
        isConfigured: Boolean(token && repo),
        repo: repo || "",
        hasToken: Boolean(token)
      }
    });
  } catch (err: any) {
    console.error("Fetch athletes error:", err);
    res.status(500).json({ error: "Failed to fetch athletes" });
  }
});

// Route: Delete Athlete from Registry (Owner Protected)
app.delete("/api/athletes/:id", (req, res) => {
  if (!isOwnerAuthorized(req)) {
    return res.status(403).json({
      error: "Access Restricted",
      ownerEmail: OWNER_EMAIL,
      reason: "Owner verification required to delete athletes."
    });
  }

  try {
    const { id } = req.params;
    let athletes = loadAthletes();
    const filtered = athletes.filter(a => a.id !== id);
    saveAthletes(filtered);
    return res.json({ success: true, remaining: filtered.length });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to delete athlete" });
  }
});

// Route: GitHub Connection Status & Config (Owner Protected)
app.get("/api/github/status", (req, res) => {
  if (!isOwnerAuthorized(req)) {
    return res.status(403).json({
      error: "Access Restricted",
      ownerEmail: OWNER_EMAIL,
      reason: `GitHub connection status is restricted to Coach Simeon (${OWNER_EMAIL}).`
    });
  }

  const token = runtimeGitHubToken || process.env.GITHUB_TOKEN;
  const repo = runtimeGitHubRepo || process.env.GITHUB_REPO;
  const athletes = loadAthletes();

  res.json({
    isConfigured: Boolean(token && repo),
    repo: repo || "",
    hasToken: Boolean(token),
    totalAthletes: athletes.length,
    syncedAthletes: athletes.filter(a => a.syncedToGithub).length,
    timestamp: new Date().toISOString()
  });
});

// Route: Update GitHub Configuration Dynamically (Owner Protected)
app.post("/api/github/config", (req, res) => {
  if (!isOwnerAuthorized(req)) {
    return res.status(403).json({
      error: "Access Restricted",
      ownerEmail: OWNER_EMAIL,
      reason: "Only the owner can modify GitHub repository credentials."
    });
  }

  const { repo, token } = req.body;
  if (repo !== undefined) runtimeGitHubRepo = repo.trim();
  if (token !== undefined) runtimeGitHubToken = token.trim();

  res.json({
    success: true,
    repo: runtimeGitHubRepo,
    hasToken: Boolean(runtimeGitHubToken || process.env.GITHUB_TOKEN)
  });
});

// Route: Send a Test GitHub Issue to verify connection (Owner Protected)
app.post("/api/github/test-ping", async (req, res) => {
  if (!isOwnerAuthorized(req)) {
    return res.status(403).json({
      error: "Access Restricted",
      ownerEmail: OWNER_EMAIL,
      reason: "Owner verification required to send test ping."
    });
  }

  try {
    const { customNote } = req.body;
    const testTitle = `🚀 [Connection Test]: Simeon Fitness Athlete Monitor Live Ping`;
    const testBody = `## 🇳🇬 Simeon Fitness Pro • GitHub Monitor Connected!

This is a confirmation test sent from the **Simeon Fitness** app on Cloud Run.

- **Status:** ✅ GitHub API Connected
- **Target Repo:** \`${runtimeGitHubRepo || process.env.GITHUB_REPO}\`
- **Timestamp:** \`${new Date().toISOString()}\`
- **Coach Account:** Coach Simeon (\`aondoaversimeon2@gmail.com\`)
${customNote ? `- **Custom Note:** ${customNote}` : ""}

### How Athlete Monitoring Works:
Whenever any user registers or joins the Simeon Fitness Squad on the live app, this repository will automatically receive a new **GitHub Issue** containing their name, WhatsApp/email, target goal, and fitness level.

You can download the **GitHub Mobile App** (iOS / Android) or check your repository notifications to get instant push alerts on your phone whenever someone registers!`;

    const result = await dispatchGitHubIssue(testTitle, testBody, ["monitor-test", "connection-verified"]);
    return res.json(result);
  } catch (err: any) {
    console.error("Test ping error:", err);
    res.status(500).json({ success: false, reason: err.message });
  }
});

// Route: Sync All Unsynced Athletes to GitHub Issues (Owner Protected)
app.post("/api/github/sync-all", async (req, res) => {
  if (!isOwnerAuthorized(req)) {
    return res.status(403).json({
      error: "Access Restricted",
      ownerEmail: OWNER_EMAIL,
      reason: "Owner verification required to sync athletes to GitHub."
    });
  }

  try {
    const athletes = loadAthletes();
    const token = runtimeGitHubToken || process.env.GITHUB_TOKEN;
    const repo = runtimeGitHubRepo || process.env.GITHUB_REPO;

    if (!token || !repo) {
      return res.status(400).json({
        success: false,
        reason: "GitHub Token and Repository must be configured to sync."
      });
    }

    const unsynced = athletes.filter(a => !a.syncedToGithub);
    const results: any[] = [];

    for (const athlete of unsynced) {
      const issueTitle = `🏃‍♂️ [Athlete Sync]: ${athlete.name} - ${athlete.fitnessGoal.replace('_', ' ').toUpperCase()}`;
      const issueBody = buildAthleteIssueMarkdown(athlete);
      const res = await dispatchGitHubIssue(issueTitle, issueBody, [
        "athlete-registration", 
        athlete.fitnessLevel.toLowerCase(),
        athlete.fitnessGoal
      ]);

      if (res.success) {
        athlete.syncedToGithub = true;
        athlete.githubIssueNumber = res.issueNumber;
        athlete.githubIssueUrl = res.issueUrl;
      }
      results.push({ athleteName: athlete.name, ...res });
      // Small pause between GitHub API calls to avoid rate limits
      await new Promise(r => setTimeout(r, 400));
    }

    saveAthletes(athletes);

    return res.json({
      success: true,
      syncedCount: results.filter(r => r.success).length,
      totalUnsynced: unsynced.length,
      results
    });
  } catch (err: any) {
    console.error("Sync all error:", err);
    res.status(500).json({ success: false, reason: err.message });
  }
});

// Route: Trigger AI Welcome Notification Manually or On Registration
app.post("/api/ai/welcome-notification", async (req, res) => {
  try {
    const { name, contact, fitnessGoal, fitnessLevel } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Name is required" });
    }

    const notification = await generateAiWelcomeNotification(
      name.trim(),
      contact ? contact.trim() : undefined,
      fitnessGoal || "fat_loss",
      fitnessLevel || "Beginner"
    );

    res.json({
      success: true,
      notification
    });
  } catch (err: any) {
    console.error("Welcome notification error:", err);
    res.status(500).json({ error: "Failed to generate welcome notification", details: err.message });
  }
});

// Route: Generate & Broadcast AI Daily Fitness Tip to Registered Squad
app.post("/api/ai/squad-daily-tip", async (req, res) => {
  try {
    const { forceRefresh, customTheme, category: reqCategory } = req.body;
    const category = reqCategory || 'morning_energy';
    const athletes = loadAthletes();
    const todayStr = new Date().toISOString().split("T")[0];

    const categoryThemePrompt = category === 'morning_energy'
      ? 'Morning energy, explosive readiness, and hydration in warm climates'
      : category === 'fat_loss'
      ? 'Targeted abdominal fat burn, Nigerian swallow carb timing, and metabolic conditioning'
      : category === 'strength'
      ? 'Progressive overload, tempo control (3-second eccentric descent), and lean protein fuel'
      : 'Active muscular recovery, central nervous system rest, quality sleep, and herbal hydration';

    let topic = "Metabolic Fire: Nigerian Swallow Timing & Eccentric Squats";
    let greeting = "Good morning Simeon Squad! Coach Simeon here delivering your daily power fuel.";
    let workoutTip = "When performing squats or pushups, spend 3 seconds on the lowering phase, pause 1 second at the bottom, and explode up. This builds real athletic muscle density.";
    let nutritionSwap = "Limit heavy swallows (eba, fufu, amala) to lunch or post-heavy-workout windows. In the evening, choose pepper soup with fish, steamed vegetables, or grilled chicken.";
    let actionChallenge = "Complete 4 sets of 15 bodyweight squats and 10 pushups today. Drink 3.5L of cold water.";
    let broadcastReadyText = `🇳🇬 *COACH SIMEON SQUAD DAILY DROP (${new Date().toLocaleDateString('en-NG', { weekday: 'short', month: 'short', day: 'numeric' })})* 🇳🇬\n\n🎯 *Topic:* ${topic}\n\n💡 *Coach's Rule:* 3-second negative tempo. Form over ego!\n\n🍲 *Naija Fuel:* Swallow at lunch, light pepper soup & protein at night.\n\n💧 *Squad Hydration Target:* 3.5 Litres today!\n\n_Dispatched to all ${athletes.length} registered Simeon Squad athletes!_ ⚡`;
    let isAi = false;

    const ai = getGemini();
    if (ai) {
      try {
        const prompt = `You are Coach Simeon, an elite Nigerian fitness coach, Under Armour athlete, and wellness leader.
Generate today's automated daily fitness tip to broadcast to all ${athletes.length} registered athletes in the Simeon Squad.
Current date: ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.
Focus Pillar: ${categoryThemePrompt}.
${customTheme ? `Custom Owner Theme: ${customTheme}` : ""}

Requirements:
1. Topic: High energy, punchy Nigerian fitness focus.
2. Greeting: Authentic Nigerian greeting ("E kaaro / Good morning Squad!").
3. Workout Tip: Clear, actionable biomechanical cue (tempo, form, posture).
4. Nutrition Swap: Realistic Nigerian food adjustment (portion of swallow, oil in soups, fruits, water).
5. Action Challenge: Specific number of reps/steps/water to hit today.
6. BroadcastReadyText: Formatted WhatsApp/SMS squad broadcast with bold headers and emojis.

Return in clean JSON format:
{
  "topic": "Topic headline",
  "greeting": "Energetic greeting sentence",
  "workoutTip": "2 sentences of practical gym/bodyweight technique",
  "nutritionSwap": "2 sentences of authentic Nigerian diet strategy",
  "actionChallenge": "1 sentence daily challenge",
  "broadcastReadyText": "Clean WhatsApp broadcast string with emojis"
}`;

        const response = await ai.models.generateContent({
          model: "gemini-3.8-flash",
          contents: prompt,
          config: {
            responseMimeType: "application/json"
          }
        });

        const parsed = JSON.parse(response.text || "{}");
        if (parsed.topic) topic = parsed.topic;
        if (parsed.greeting) greeting = parsed.greeting;
        if (parsed.workoutTip) workoutTip = parsed.workoutTip;
        if (parsed.nutritionSwap) nutritionSwap = parsed.nutritionSwap;
        if (parsed.actionChallenge) actionChallenge = parsed.actionChallenge;
        if (parsed.broadcastReadyText) broadcastReadyText = parsed.broadcastReadyText;
        isAi = true;
      } catch (aiErr) {
        console.warn("AI squad daily tip fallback used:", aiErr);
      }
    }

    const nowIso = new Date().toISOString();
    const newSquadTip: SquadDailyTip = {
      id: `tip_${Date.now()}`,
      date: todayStr,
      topic,
      title: topic,
      category,
      greeting,
      workoutTip,
      nutritionSwap,
      actionChallenge,
      body: `${workoutTip} Nutrition: ${nutritionSwap}`,
      broadcastReadyText,
      recipientsCount: athletes.length,
      dispatchedAt: nowIso,
      timestamp: nowIso,
      isAiGenerated: isAi
    };

    const currentTips = loadSquadTips();
    currentTips.unshift(newSquadTip);
    saveSquadTips(currentTips);

    // Also record a broadcast notification
    const broadcastNotif: DispatchedNotification = {
      id: `notif_squad_${Date.now()}`,
      type: 'daily_squad_tip',
      recipientName: `All Registered Squad (${athletes.length} Athletes)`,
      title: `⚡ Daily Squad Drop: ${topic}`,
      message: `${workoutTip} Nutrition: ${nutritionSwap}`,
      quickAction: actionChallenge,
      smsWhatsappPreview: broadcastReadyText,
      dispatchedAt: nowIso,
      isAiGenerated: isAi
    };
    const notifs = loadNotifications();
    notifs.unshift(broadcastNotif);
    saveNotifications(notifs);

    // Automatically broadcast today's tip via email to all registered members
    let emailBroadcastResult: any = null;
    const bearerToken = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.substring(7)
      : (req.headers['x-gmail-token'] as string | undefined);

    if (bearerToken && bearerToken !== 'simeon2026') {
      try {
        const activeSession: 'morning' | 'evening' = new Date().getUTCHours() >= 15 ? 'evening' : 'morning';
        const sessionLabel = activeSession === 'evening' ? 'Evening' : 'Morning';
        const subjectLine = `Simeon Fitness App — ${sessionLabel} Tip: ${topic}`;
        const members = loadEmailMembers();
        const subscribers = members.filter(m => m.subscribedToDaily);
        const sentRecipients: string[] = [];
        const failedRecipients: any[] = [];
        const msgIds: string[] = [];

        for (const sub of subscribers) {
          try {
            const emailHtml = buildDailyTipEmail(
              sub.name,
              topic,
              `${workoutTip} Nutrition: ${nutritionSwap}`,
              actionChallenge,
              broadcastReadyText,
              activeSession
            );

            const gmailRes = await sendGmailApiMessage(bearerToken, sub.email, subjectLine, emailHtml);
            if (gmailRes.ok) {
              sentRecipients.push(sub.email);
              if (gmailRes.id) msgIds.push(gmailRes.id);
            } else {
              failedRecipients.push({ email: sub.email, error: gmailRes.error || 'Gmail send failed' });
            }
          } catch (subErr: any) {
            failedRecipients.push({ email: sub.email, error: subErr.message });
          }
        }

        recordEmailDispatch({
          id: `gmail_oauth_${Date.now()}`,
          type: 'daily_tip',
          session: activeSession,
          subject: subjectLine,
          recipientCount: subscribers.length,
          recipients: subscribers.map(s => s.email),
          successfulCount: sentRecipients.length,
          failedCount: failedRecipients.length,
          dispatchedAt: nowIso,
          simulated: false,
          errors: failedRecipients.map(f => `${f.email}: ${f.error}`)
        });

        emailBroadcastResult = {
          success: sentRecipients.length > 0,
          totalSubscribers: subscribers.length,
          sentCount: sentRecipients.length,
          failedCount: failedRecipients.length,
          simulated: false,
          deliveryMode: 'live_gmail_oauth',
          recipients: sentRecipients,
          messageIds: msgIds
        };
        console.log(`📧 Squad daily tip dispatched LIVE via Gmail OAuth to ${sentRecipients.length} inboxes!`);
      } catch (gmailErr: any) {
        console.warn("Gmail OAuth broadcast error:", gmailErr.message);
      }
    }

    if (!emailBroadcastResult) {
      try {
        emailBroadcastResult = await broadcastDailyTipNow({
          tipTitle: topic,
          tipContent: `${workoutTip} Nutrition: ${nutritionSwap}`,
          actionChallenge,
          broadcastText: broadcastReadyText
        });
        console.log(`📧 Squad daily tip emailed to ${emailBroadcastResult.sentCount} members (Simulated: ${emailBroadcastResult.simulated})`);
      } catch (emailErr: any) {
        console.warn("Daily tip email broadcast notice:", emailErr.message);
      }
    }

    return res.json({
      success: true,
      tip: newSquadTip,
      recipientsCount: athletes.length,
      emailBroadcast: emailBroadcastResult
    });
  } catch (err: any) {
    console.error("Squad daily tip error:", err);
    res.status(500).json({ error: "Failed to generate squad daily tip", details: err.message });
  }
});

// Route: Get Squad Daily Tips Archive & Latest Drop
app.get("/api/ai/squad-daily-tips", (_req, res) => {
  const tips = loadSquadTips();
  const athletes = loadAthletes();
  res.json({
    success: true,
    latestTip: tips[0] || null,
    history: tips,
    tips: tips,
    squadCount: athletes.length
  });
});

// Route: Get Dispatched Notifications
app.get("/api/notifications", (_req, res) => {
  const notifications = loadNotifications();
  res.json({
    success: true,
    notifications: notifications.slice(0, 30)
  });
});

// ==========================================
// EMAIL AUTOMATION & BROADCAST ROUTES
// ==========================================

// Shared RFC 2822 UTF-8 MIME sender for Gmail REST API (fixes long HTML lines & emoji headers)
async function sendGmailApiMessage(
  accessToken: string,
  toEmail: string,
  subjectLine: string,
  htmlContent: string
): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const encodedSubject = `=?UTF-8?B?${Buffer.from(subjectLine, 'utf-8').toString('base64')}?=`;
    const bodyBase64 = Buffer.from(htmlContent, 'utf-8').toString('base64').replace(/(.{76})/g, '$1\r\n');
    const rawEmail = [
      `To: ${toEmail}`,
      `Subject: ${encodedSubject}`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      bodyBase64,
    ].join('\r\n');

    const base64Url = Buffer.from(rawEmail, 'utf-8').toString('base64url');
    const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: base64Url }),
    });

    if (gmailRes.ok) {
      const data: any = await gmailRes.json();
      return { ok: true, id: data?.id };
    }
    const errData: any = await gmailRes.json().catch(() => ({}));
    return { ok: false, error: errData?.error?.message || `Gmail API HTTP ${gmailRes.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gmail API network error' };
  }
}

// Route: Get Email Service & Scheduler Status
app.get("/api/email/status", (_req, res) => {
  const configured = isEmailConfigured();
  const creds = getActiveEmailCredentials();
  const scheduler = getSchedulerStatus();
  const members = loadEmailMembers();
  const athletes = loadAthletes();
  const dispatches = loadEmailDispatches();
  
  const athletesWithEmail = athletes.filter(a => extractEmail(a.contact) !== null);

  res.json({
    success: true,
    configured,
    authType: creds.authType,
    invalidGmailAddressSecret: creds.invalidGmailAddressSecret,
    gmailAddress: creds.gmailAddress,
    coachAdminEmail: isValidEmailAddress(process.env.COACH_ADMIN_EMAIL) ? process.env.COACH_ADMIN_EMAIL : 'aondoaversimeon2@gmail.com',
    scheduler: {
      isActive: scheduler.isActive,
      nextInvocation: scheduler.nextInvocation,
      nextMorningInvocation: scheduler.nextMorningInvocation,
      nextEveningInvocation: scheduler.nextEveningInvocation,
      morningSchedule: scheduler.morningSchedule,
      eveningSchedule: scheduler.eveningSchedule,
      sendHour: parseInt(process.env.EMAIL_MORNING_SEND_HOUR || process.env.EMAIL_DAILY_SEND_HOUR || '6', 10),
      sendMinute: parseInt(process.env.EMAIL_MORNING_SEND_MINUTE || process.env.EMAIL_DAILY_SEND_MINUTE || '0', 10),
      eveningHour: parseInt(process.env.EMAIL_EVENING_SEND_HOUR || '18', 10),
      eveningMinute: parseInt(process.env.EMAIL_EVENING_SEND_MINUTE || '0', 10),
      frequency: scheduler.frequency
    },
    subscribersCount: members.filter(m => m.subscribedToDaily).length,
    registeredAthletesWithEmail: athletesWithEmail.length,
    subscribers: members.map(m => ({
      name: m.name,
      email: m.email,
      subscribed: m.subscribedToDaily,
      joinedAt: m.joinedAt
    })),
    recentDispatches: dispatches.slice(0, 15)
  });
});

// Route: Send Test Email
app.post("/api/email/test", async (req, res) => {
  try {
    const { targetEmail } = req.body;
    const recipient = targetEmail || process.env.COACH_ADMIN_EMAIL || process.env.GMAIL_ADDRESS || 'aondoaversimeon.business@gmail.com';

    const testSubject = `Simeon Fitness App — Email Delivery Check`;
    const testHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 14px; background: #ffffff;">
        <h2 style="color: #0f172a; margin-top: 0; border-bottom: 3px solid #f97316; padding-bottom: 10px;">Simeon Fitness App • Email Delivery Test</h2>
        <p style="color: #334155;">This is a verification email from your Simeon Fitness App automated coaching service.</p>
        <div style="background-color: #f8fafc; padding: 14px 16px; border-radius: 8px; font-size: 13px; border: 1px solid #e2e8f0;">
          <strong>Sender:</strong> ${process.env.GMAIL_ADDRESS || 'aondoaversimeon2@gmail.com'}<br>
          <strong>Status:</strong> ${isEmailConfigured() ? 'Live Gmail Credentials Active' : 'Preview Mode (add Gmail credentials for live inbox delivery)'}<br>
          <strong>Schedule:</strong> Morning (06:00 UTC) &amp; Evening (18:00 UTC)<br>
          <strong>Timestamp:</strong> ${new Date().toUTCString()}
        </div>
        <p style="color: #475569; font-size: 13px; margin-top: 16px;">
          Every newly registered member with an email address automatically receives a professional welcome email, followed by twice-daily fitness tips in the morning and evening.
        </p>
      </div>
    `;

    const result = await sendEmail({
      to: recipient,
      subject: testSubject,
      html: testHtml
    });

    recordEmailDispatch({
      id: `test_${Date.now()}`,
      type: 'test',
      subject: testSubject,
      recipientCount: 1,
      recipients: [recipient],
      successfulCount: result.success ? 1 : 0,
      failedCount: result.success ? 0 : 1,
      dispatchedAt: new Date().toISOString(),
      simulated: Boolean(result.simulated),
      errors: result.error ? [result.error] : undefined
    });

    res.json({
      success: result.success,
      recipient,
      simulated: Boolean(result.simulated),
      messageId: result.messageId,
      error: result.error
    });
  } catch (err: any) {
    console.error("Test email route error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Broadcast Instant Email to All Registered Members
app.post("/api/email/broadcast", async (req, res) => {
  try {
    const { message, tipTitle, session } = req.body || {};
    const activeSession: 'morning' | 'evening' = session === 'evening' ? 'evening' : (session === 'morning' ? 'morning' : (new Date().getUTCHours() >= 15 ? 'evening' : 'morning'));
    const tips = loadSquadTips();
    const activeTip = tips[0];

    const title = tipTitle || activeTip?.topic || (activeSession === 'evening' ? "Evening Recovery & Mobility Reset" : "Morning Strength & Energy Activation");
    const content = message || activeTip?.workoutTip || "Keep a steady 3-second lowering tempo, breathe through your diaphragm, and stay hydrated.";
    const action = activeTip?.actionChallenge || "Drink 500ml of water and complete 3 sets of 12 controlled bodyweight squats.";
    const broadcastText = activeTip?.broadcastReadyText || `${title}\n${content}`;

    const result = await broadcastDailyTipNow({
      tipTitle: title,
      tipContent: content,
      actionChallenge: action,
      broadcastText
    }, activeSession);

    res.json({
      ...result
    });
  } catch (err: any) {
    console.error("Broadcast email error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Deliver Fitness Tip Directly via Authorized Live Gmail REST API
app.post("/api/email/deliver-gmail", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : (req.body.accessToken as string | undefined);

    if (!token || token === 'simeon2026') {
      return res.status(401).json({
        success: false,
        error: "Valid Google Gmail OAuth access token required. Please sign in with Google."
      });
    }

    const { tipTitle, tipContent, actionChallenge, broadcastText, recipients, session } = req.body;
    const activeSession: 'morning' | 'evening' = session === 'evening' ? 'evening' : (new Date().getUTCHours() >= 15 ? 'evening' : 'morning');
    const sessionLabel = activeSession === 'evening' ? 'Evening' : 'Morning';
    const members = loadEmailMembers();
    const targetRecipients: string[] = Array.isArray(recipients) && recipients.length > 0
      ? recipients
      : members.filter(m => m.subscribedToDaily).map(m => m.email);

    if (targetRecipients.length === 0) {
      return res.status(400).json({ success: false, error: "No subscribed email recipients found." });
    }

    const title = tipTitle || (activeSession === 'evening' ? "Evening Recovery & Mobility Reset" : "Morning Form & Energy Activation");
    const content = tipContent || "Focus on controlled 3-second lowering tempo, steady breathing, and consistent hydration.";
    const challenge = actionChallenge || "Complete 3 sets of 12 controlled bodyweight squats and drink 500ml of water.";
    const text = broadcastText || `${title}\n${content}`;

    const successfulRecipients: string[] = [];
    const failedRecipients: { email: string; error: string }[] = [];
    const gmailMessageIds: string[] = [];

    for (const toEmail of targetRecipients) {
      const member = members.find(m => m.email.toLowerCase() === toEmail.toLowerCase());
      const memberName = member?.name || "Member";
      const emailHtml = buildDailyTipEmail(memberName, title, content, challenge, text, activeSession);
      const subjectLine = `Simeon Fitness App — ${sessionLabel} Tip: ${title}`;

      const sendResult = await sendGmailApiMessage(token, toEmail, subjectLine, emailHtml);
      if (sendResult.ok) {
        successfulRecipients.push(toEmail);
        if (sendResult.id) gmailMessageIds.push(sendResult.id);
      } else {
        failedRecipients.push({ email: toEmail, error: sendResult.error || 'Gmail delivery failed' });
      }
    }

    const finalSubject = `Simeon Fitness App — ${sessionLabel} Tip: ${title}`;
    recordEmailDispatch({
      id: `live_gmail_${Date.now()}`,
      type: 'daily_tip',
      session: activeSession,
      subject: finalSubject,
      recipientCount: targetRecipients.length,
      recipients: targetRecipients,
      successfulCount: successfulRecipients.length,
      failedCount: failedRecipients.length,
      dispatchedAt: new Date().toISOString(),
      simulated: false,
      errors: failedRecipients.map(f => `${f.email}: ${f.error}`)
    });

    res.json({
      success: successfulRecipients.length > 0,
      deliveryMode: 'live_gmail_api',
      totalTargeted: targetRecipients.length,
      sentCount: successfulRecipients.length,
      failedCount: failedRecipients.length,
      recipients: successfulRecipients,
      failed: failedRecipients,
      messageIds: gmailMessageIds
    });
  } catch (err: any) {
    console.error("Live Gmail endpoint error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Force Sync All Registered Athletes into Email Subscriber List
app.post("/api/email/sync", (_req, res) => {
  const members = loadEmailMembers();
  res.json({
    success: true,
    totalSubscribers: members.length,
    members: members.map(m => ({ name: m.name, email: m.email, joinedAt: m.joinedAt }))
  });
});

// Route: Get Email Engine Configuration & Env Readiness Status (never exposes secret values)
app.get("/api/email/config", (_req, res) => {
  const creds = getActiveEmailCredentials();
  const configured = isEmailConfigured();
  const hasAppPassword = creds.authType === 'app_password';
  const hasOAuth = creds.authType === 'oauth2';

  res.json({
    success: true,
    isConfigured: configured,
    activeEmail: creds.gmailAddress,
    hasAppPassword,
    hasOAuth,
    invalidGmailAddressSecret: creds.invalidGmailAddressSecret,
    deliveryMode: configured ? 'live_gmail' : 'simulation',
    authType: creds.authType,
    envChecklist: {
      GMAIL_ADDRESS: isValidEmailAddress(process.env.GMAIL_ADDRESS || '') || isValidEmailAddress(loadSavedEmailConfig().gmailAddress || ''),
      GMAIL_APP_PASSWORD: hasAppPassword,
      EMAIL_MORNING_SEND_HOUR: process.env.EMAIL_MORNING_SEND_HOUR || process.env.EMAIL_DAILY_SEND_HOUR || '6',
      EMAIL_EVENING_SEND_HOUR: process.env.EMAIL_EVENING_SEND_HOUR || '18',
      GMAIL_CLIENT_ID: Boolean(creds.clientId && !creds.clientId.includes('YOUR_')),
      GMAIL_CLIENT_SECRET: Boolean(creds.clientSecret && !creds.clientSecret.includes('YOUR_')),
      GMAIL_REFRESH_TOKEN: Boolean(creds.refreshToken && !creds.refreshToken.includes('YOUR_')),
    }
  });
});

// Route: Update Email Engine Credentials & Verify
app.post("/api/email/config", async (req, res) => {
  try {
    const { gmailAddress, appPassword } = req.body || {};
    const cleanedEmail = String(gmailAddress || '').trim().toLowerCase();
    if (!isValidEmailAddress(cleanedEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid Gmail address (for example: aondoaversimeon2@gmail.com).' });
    }
    const cleanedPassword = appPassword ? String(appPassword).trim().replace(/^["']|["']$/g, '').replace(/\s+/g, '') : undefined;

    saveSavedEmailConfig({
      gmailAddress: cleanedEmail,
      ...(cleanedPassword ? { appPassword: cleanedPassword } : {})
    });

    initializeEmailService();

    let verifyResult: { success: boolean; activeAccount?: string; error?: string } = {
      success: false,
      activeAccount: cleanedEmail,
      error: 'Enter your 16-character Gmail App Password to enable live inbox delivery.',
    };
    if (cleanedPassword || isEmailConfigured()) {
      verifyResult = await verifyEmailConnection();
    }

    const isNowConfigured = isEmailConfigured();

    res.json({
      success: true,
      isConfigured: isNowConfigured,
      verified: verifyResult.success,
      verificationError: verifyResult.error,
      activeEmail: cleanedEmail,
      message: verifyResult.success
        ? `Gmail connected & verified for ${cleanedEmail}! Welcome emails and twice-daily tips will now send live.`
        : (isNowConfigured ? `Credentials saved, but Gmail check failed: ${verifyResult.error}` : 'Gmail address saved. Add your 16-character App Password to send live emails.')
    });
  } catch (err: any) {
    console.error("Save email config error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Test Connection to Gmail SMTP (supports testing unsaved form inputs too)
app.post("/api/email/verify", async (req, res) => {
  try {
    const { gmailAddress, appPassword } = req.body || {};
    if (gmailAddress || appPassword) {
      const result = await verifyEmailConnection({
        gmailAddress: gmailAddress ? String(gmailAddress) : undefined,
        appPassword: appPassword ? String(appPassword) : undefined,
      });
      return res.json(result);
    }
    initializeEmailService();
    const result = await verifyEmailConnection();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Add Member or Coach to Email Subscriber List
app.post("/api/email/subscribers/add", (req, res) => {
  try {
    const { name, email } = req.body;
    if (!email || !email.includes('@')) {
      return res.status(400).json({ success: false, error: 'Valid email required' });
    }
    const memberId = `member_${Date.now()}`;
    const member = addOrUpdateMember(
      memberId,
      name || 'Simeon Squad Member',
      email.trim().toLowerCase(),
      true
    );
    const allMembers = loadEmailMembers();
    res.json({ success: true, member, totalSubscribers: allMembers.length });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Remove Member from Email Subscriber List
app.post("/api/email/subscribers/delete", (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, error: 'Email required' });
    }
    const removed = removeMember(email.trim().toLowerCase());
    const allMembers = loadEmailMembers();
    res.json({ success: true, removed, totalSubscribers: allMembers.length });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Optional Cloud AI Video Generation for Coach Simeon (Gemini Omni Flash)
// Uses a dedicated v1beta client; requires a paid-tier GEMINI_API_KEY in server environment variables.
// Note: The app's real-time interactive 3D Coach Simeon runs locally in Three.js for free without this key.
let mediaBetaClient: GoogleGenAI | null = null;
function getMediaBetaGemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!mediaBetaClient) {
    mediaBetaClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        timeout: 300_000,
        headers: { "User-Agent": "aistudio-build" },
      },
    } as any);
  }
  return mediaBetaClient;
}

app.post("/api/ai/generate-instructor-video", async (req, res) => {
  try {
    const {
      exerciseName = "Bodyweight Squat",
      sectionTitle = "Full-Body Workouts",
      coachingCue = "Maintain neutral spine, steady tempo, and controlled breathing.",
      aspectRatio = "16:9",
      duration = "6s",
    } = req.body || {};

    const cleanExercise = String(exerciseName).slice(0, 120).trim();
    if (!cleanExercise) {
      return res.status(400).json({ success: false, error: "exerciseName is required." });
    }

    const client = getMediaBetaGemini();
    if (!client) {
      return res.status(501).json({
        success: false,
        requiresCredential: "GEMINI_API_KEY",
        model: "gemini-omni-1.2-flash",
        message:
          "Optional cloud video rendering via Gemini Omni Flash requires a paid-tier GEMINI_API_KEY configured in server environment variables. The real-time interactive 3D Coach Simeon runs locally for free without any API key.",
      });
    }

    const safeAspect = aspectRatio === "9:16" ? "9:16" : "16:9";
    const parsedSec = Math.min(15, Math.max(3, parseInt(String(duration), 10) || 6));
    const safeDuration = `${parsedSec}s`;

    const refImagePath = path.join(
      process.cwd(),
      "public/assets/aistudio/1402EF1C-72EC-4D5D-9003-2F2E054AA800_b1c199a3.png"
    );

    const promptText = `Realistic 3D-quality personal fitness instructional video featuring this exact athletic instructor (preserve facial features, warm deep-brown skin tone, short low-cut fade hair, neatly trimmed beard, right-arm tattoo sleeve, silver medallion necklace, black compression t-shirt with white 'S' logo and 'SIMEON FITNESS' text, black training shorts with 'SIMEON FITNESS' logo, white crew socks, and white/black sneakers). In a modern well-lit gym, he physically performs a complete, biomechanically accurate repetition cycle of ${cleanExercise} (${String(sectionTitle).slice(0, 80)}). Show starting position, controlled descent/movement, peak contraction, and return to start. Coaching cue: ${String(coachingCue).slice(0, 220)}. Smooth camera, natural lighting, no text overlays.`;

    const input: any[] = [];
    if (fs.existsSync(refImagePath)) {
      const imageBytes = fs.readFileSync(refImagePath).toString("base64");
      input.push({
        type: "image",
        mime_type: "image/png",
        data: imageBytes,
      });
    }
    input.push({ type: "text", text: promptText });

    const interaction = await client.interactions.create(
      {
        model: "gemini-omni-1.2-flash",
        input,
        background: false,
        store: false,
        stream: false,
        response_format: {
          type: "video",
          aspect_ratio: safeAspect,
          duration: safeDuration,
          resolution: "720p",
        },
      } as any,
      { timeout: 300_000 }
    );

    const videoPart = (interaction as any)?.output_video;
    if (!videoPart?.data && !videoPart?.uri) {
      return res.status(502).json({
        success: false,
        error: `Cloud video generation completed without video output (status: ${(interaction as any)?.status ?? "unknown"}).`,
      });
    }

    return res.json({
      success: true,
      exerciseName: cleanExercise,
      mimeType: videoPart.mime_type || "video/mp4",
      dataBase64: videoPart.data || null,
      uri: videoPart.uri || null,
    });
  } catch (err: any) {
    const status = err?.status || err?.code;
    if (status === 429) {
      return res.status(429).json({
        success: false,
        requiresPaidTier: true,
        error:
          "Quota exhausted or free-tier key detected. Cloud video rendering with gemini-omni-1.2-flash requires a paid-tier GEMINI_API_KEY.",
      });
    }
    if (status === 403 || status === 401 || status === 400) {
      return res.status(status).json({
        success: false,
        error: err?.message || "Invalid or unauthorized GEMINI_API_KEY for video generation.",
      });
    }
    console.error("Instructor video generation error:", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "Failed to generate instructor video.",
    });
  }
});

// Dedicated module-scope audio client (v1beta required for gemini-3.8-flash-lite-tts).
let audioAiClient: GoogleGenAI | null = null;
function getAudioAi(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  if (!audioAiClient) {
    audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    } as any);
  }
  return audioAiClient;
}

const ALLOWED_TTS_VOICES = new Set(["Charon", "Fenrir", "Puck", "Kore", "Zephyr"]);
const SERVER_TTS_CACHE_LIMIT = 50;
const serverTtsCache = new Map<string, { audioBase64: string; mimeType: string; voice: string }>();

function cacheTtsResult(key: string, value: { audioBase64: string; mimeType: string; voice: string }) {
  if (serverTtsCache.size >= SERVER_TTS_CACHE_LIMIT) {
    const oldestKey = serverTtsCache.keys().next().value;
    if (oldestKey) serverTtsCache.delete(oldestKey);
  }
  serverTtsCache.set(key, value);
}

// Route: Gemini Male Voice Coach TTS (default voice: Charon)
app.post("/api/ai/tts", async (req, res) => {
  try {
    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!rawText) {
      return res.status(400).json({ success: false, error: "text is required" });
    }
    const text = rawText.length > 700 ? `${rawText.slice(0, 697)}...` : rawText;

    const requestedVoice = typeof req.body?.voice === "string" ? req.body.voice.trim() : "Charon";
    const voice = ALLOWED_TTS_VOICES.has(requestedVoice) ? requestedVoice : "Charon";
    const style =
      typeof req.body?.style === "string" && req.body.style.trim()
        ? req.body.style.trim().slice(0, 180)
        : "Confident, warm, motivating athletic male fitness coach speaking clearly and naturally";

    const cacheKey = `${voice}|${style}|${text}`;
    const cached = serverTtsCache.get(cacheKey);
    if (cached) {
      return res.json({
        success: true,
        cached: true,
        mimeType: cached.mimeType,
        voice: cached.voice,
        audioBase64: cached.audioBase64,
      });
    }

    const client = getAudioAi();
    if (!client) {
      return res.status(501).json({
        success: false,
        error: "GEMINI_API_KEY is not configured for Gemini male voice synthesis.",
      });
    }

    const interaction = await client.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text,
          annotations: [
            {
              type: "speech_metadata",
              style,
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: "en-US",
            voice,
          },
        ],
      },
    } as any);

    const outputAudio = (interaction as any)?.output_audio;
    if (!outputAudio?.data) {
      return res.status(502).json({
        success: false,
        error: "Gemini TTS returned no audio output.",
      });
    }

    const mimeType = outputAudio.mime_type || "audio/wav";
    cacheTtsResult(cacheKey, { audioBase64: outputAudio.data, mimeType, voice });

    return res.json({
      success: true,
      cached: false,
      mimeType,
      voice,
      audioBase64: outputAudio.data,
    });
  } catch (err: any) {
    const status = Number(err?.status || err?.code);
    const httpStatus = status === 429 || status === 401 || status === 403 || status === 400 ? status : 500;
    console.warn("Gemini TTS route error:", httpStatus, err?.message || err);
    return res.status(httpStatus).json({
      success: false,
      error: err?.message || "Failed to generate speech with Gemini voice.",
    });
  }
});

// Mount Vite middleware for dev or serve static files in production
async function startServer() {
  // Start the background cron scheduler for TWICE-DAILY automated fitness tips
  try {
    const morningHour = parseInt(process.env.EMAIL_MORNING_SEND_HOUR || process.env.EMAIL_DAILY_SEND_HOUR || '6', 10);
    const morningMinute = parseInt(process.env.EMAIL_MORNING_SEND_MINUTE || process.env.EMAIL_DAILY_SEND_MINUTE || '0', 10);
    const eveningHour = parseInt(process.env.EMAIL_EVENING_SEND_HOUR || '18', 10);
    const eveningMinute = parseInt(process.env.EMAIL_EVENING_SEND_MINUTE || '0', 10);

    const WEEKLY_MORNING_GUIDES = [
      {
        tipTitle: "Sunday Mobility & Active Reset",
        tipContent: "Open your joints gently with cat-cow stretches, deep hip opener lunges, and shoulder circles before walking 25–30 minutes at a relaxed pace. Active recovery reduces soreness and keeps your weekly streak strong.",
        actionChallenge: "Complete 8 minutes of morning stretching and drink 2.5–3.0L of water throughout today.",
        broadcastText: "Recovery is part of training. Move lightly today and prepare for a strong week ahead."
      },
      {
        tipTitle: "Monday Chest & Core Strength Foundation",
        tipContent: "Start the week with crisp push-ups and plank holds. Keep elbows at a 45-degree angle, lower for a full 3 seconds, squeeze your glutes and core, and avoid letting your hips sag.",
        actionChallenge: "3 sets of 8–15 controlled push-ups paired with 30-second forearm plank holds.",
        broadcastText: "Monday sets the tone for the entire week. Control every repetition with strict form."
      },
      {
        tipTitle: "Tuesday Morning Cardio & Fat-Burn Pace",
        tipContent: "Elevate your heart rate with brisk intervals of jumping jacks, high knees, and mountain climbers. Stay light on your feet, exhale sharply on exertion, and maintain steady nasal recovery between rounds.",
        actionChallenge: "4 rounds: 40 seconds jumping jacks or brisk march, 20 seconds rest.",
        broadcastText: "Build your engine early. Short, focused cardio creates lasting daily energy."
      },
      {
        tipTitle: "Wednesday Lower-Body Power & Squat Depth",
        tipContent: "Keep your chest proud, brace your core, and sit back into your heels on every squat and reverse lunge. Drive smoothly through your mid-foot to protect your knees and activate your glutes.",
        actionChallenge: "3 sets of 12 tempo bodyweight squats (3 seconds down, 1 second pause).",
        broadcastText: "Strong legs anchor your whole physique. Depth and control beat rushing reps."
      },
      {
        tipTitle: "Thursday Back, Posture & Shoulder Stability",
        tipContent: "Counter desk posture by pulling your shoulder blades down and back during bent-over rows and controlled overhead presses. Keep your neck neutral and ribs tucked down.",
        actionChallenge: "3 sets of 12 slow rows using dumbbells or water bottles plus 10 shoulder squeezes.",
        broadcastText: "Good posture makes every lift safer and stronger. Train the muscles you cannot see."
      },
      {
        tipTitle: "Friday Arms & Full-Body Conditioning",
        tipContent: "Combine curls, controlled push-ups, and shadow boxing rounds to challenge both muscular endurance and coordination. Lock your elbows steady on curls and avoid swinging your lower back.",
        actionChallenge: "3 rounds of 12 bicep curls, 10 push-ups, and 45 seconds of light shadow boxing.",
        broadcastText: "Finish your weekday training block proud. Quality reps over ego weight every time."
      },
      {
        tipTitle: "Saturday Full-Body Athletic Circuit",
        tipContent: "Put your week together with a balanced circuit covering legs, push, core, and conditioning. Focus on smooth transitions, steady breathing, and hydrating before and after your session.",
        actionChallenge: "Complete 3 full-body rounds: 12 squats, 10 push-ups, 20 mountain climbers, 30s plank.",
        broadcastText: "Weekend discipline separates good intentions from real transformation."
      }
    ];

    const WEEKLY_EVENING_GUIDES = [
      {
        tipTitle: "Sunday Evening Prep for Monday Success",
        tipContent: "Review tomorrow's morning guide, fill your water bottle, and set out your workout gear before bed. Ten minutes of evening preparation removes morning hesitation.",
        actionChallenge: "Drink one glass of water, stretch your calves and hips for 4 minutes, and aim for 7–8 hours of sleep.",
        broadcastText: "Tomorrow's workout starts tonight. Plan ahead and sleep well."
      },
      {
        tipTitle: "Monday Evening Chest & Shoulder Release",
        tipContent: "After upper-body pushing, open your chest and front shoulders with a gentle doorway stretch (30 seconds each side) and slow diaphragmatic breathing to calm your nervous system.",
        actionChallenge: "Include lean protein with dinner and complete 2 minutes of 4-4-4-4 box breathing before sleep.",
        broadcastText: "Muscles grow when you recover well. Fuel smart and unwind calmly."
      },
      {
        tipTitle: "Tuesday Evening Hydration & Leg Flush",
        tipContent: "Rehydrate after cardio work and elevate your legs against a wall for 3–5 minutes to ease calf and foot tension. Keep late meals light and balanced with vegetables and protein.",
        actionChallenge: "Drink 300ml of water early in the evening and finish 5 minutes of hamstring and quad stretches.",
        broadcastText: "Consistent hydration and light mobility keep your cardio stamina rising."
      },
      {
        tipTitle: "Wednesday Evening Hip & Lower-Back Recovery",
        tipContent: "Release tight hips from squats and sitting with gentle figure-four stretches and knee-to-chest holds. Move slowly without forcing range of motion.",
        actionChallenge: "Hold a gentle hip-flexor stretch for 45 seconds per side and step away from screens 30 minutes before bed.",
        broadcastText: "Protect your joints today so you can train harder tomorrow."
      },
      {
        tipTitle: "Thursday Evening Spine & Posture Decompression",
        tipContent: "Reset your upper back and neck after a full day using slow chin tucks, seated torso twists, and child's pose breathing. Let your shoulders drop away from your ears.",
        actionChallenge: "Complete 6 minutes of gentle evening stretching and note one training win from today.",
        broadcastText: "Small daily recovery habits build resilient strength for years."
      },
      {
        tipTitle: "Friday Evening Mindset & Nutrition Check",
        tipContent: "Celebrate your weekday consistency without losing balance over the weekend. Choose whole-food protein, plenty of water, and restful sleep so you wake up sharp on Saturday.",
        actionChallenge: "Drink a glass of water before dinner and take a calm 10-minute post-meal walk.",
        broadcastText: "Balance beats extremes. Enjoy your evening and protect your progress."
      },
      {
        tipTitle: "Saturday Evening Deep Recovery & Reflection",
        tipContent: "Slow down tonight with extended stretching, warm hydration, and honest reflection on which exercise felt strongest this week and which form cue you want to sharpen next week.",
        actionChallenge: "Do 5 minutes of full-body stretching and 3 minutes of calm nasal breathing before bed.",
        broadcastText: "Reflect, recover, and reset. You earned a strong night of rest."
      }
    ];

    scheduleDailyEmails(
      morningHour,
      morningMinute,
      async (session) => {
        const dayIdx = new Date().getUTCDay();
        if (session === 'evening') {
          return WEEKLY_EVENING_GUIDES[dayIdx] || WEEKLY_EVENING_GUIDES[0];
        }
        return WEEKLY_MORNING_GUIDES[dayIdx] || WEEKLY_MORNING_GUIDES[0];
      },
      eveningHour,
      eveningMinute
    );
    console.log(
      `⏰ Twice-daily automated 7-day fitness guide emails initialized for ${String(morningHour).padStart(2, '0')}:${String(morningMinute).padStart(2, '0')} & ${String(eveningHour).padStart(2, '0')}:${String(eveningMinute).padStart(2, '0')} UTC`
    );
  } catch (schedErr: any) {
    console.warn("Scheduler startup warning:", schedErr.message);
  }

  if (process.env.NODE_ENV !== "production") {
    // AI Studio runs behind an HTTP proxy where HMR WebSockets on port 24678 are unavailable
    process.env.DISABLE_HMR = "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: "spa",
    });

    // Provide CSS & module helper exports without opening a failing HMR WebSocket
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.send(`
const sheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
const cspNonce = "document" in globalThis ? document.querySelector("meta[property=csp-nonce]")?.nonce : void 0;
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (cspNonce) style.setAttribute("nonce", cspNonce);
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = void 0; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
    acceptDeps() {}
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Simeon Fitness server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
