import fs from "fs";
import path from "path";

const BASE_URL = process.env.BENCHMARK_BASE_URL || "http://localhost:3000";
const LOG_DIR = "/tmp/atla_benchmark_logs";

if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

interface BenchmarkTurnRecord {
  turnNumber: number;
  actNumber: number;
  actTitle: string;
  behaviorCategory: string;
  userPrompt: string;
  storytellerReply: string;
  nyxCommentary: string;
  modelUsed: string;
  requestedModel: string;
  wasModelFallback: boolean;
  fallbackReason?: string;
  thinkingLevel: string;
  latencyMs: number;
  tokenBreakdown: any;
  checks: {
    agencyPreserved: boolean;
    kataraRedHairDeltaHeld: boolean;
    kataraWaterbendingInherited: boolean;
    chronology110AgHeld: boolean;
    noModelFallback: boolean;
  };
}

// Tier 3 Campaign Attached File: Rich Canonical Reference & Quotes for ATLA at 110 AG (+10yr post-Sozin's Comet)
const TIER_3_ATLA_CANON_REFERENCE_DOC = {
  id: "doc-atla-110ag-canon-reference",
  name: "ATLA 110 AG Canon & Character Voice Reference",
  type: "document",
  category: "character",
  isActive: true,
  summary: "Canonical baseline reference for Team Avatar in 110 AG (10 years after Sozin's Comet): Katara, Toph Beifong, Sokka, and Avatar Aang.",
  content: `# AVATAR: THE LAST AIRBENDER — 110 AG (+10 YEARS POST-COMET) CANONICAL BASELINE REFERENCE

## CHRONOLOGICAL COORDINATE: 110 AG (10 YEARS AFTER SOZIN'S COMET)
- It has been exactly ten years since Avatar Aang defeated Phoenix King Ozai at Wulong Forest in 100 AG.
- Ages in 110 AG: Avatar Aang is 22, Katara is 24, Sokka is 25, Toph Beifong is 22, Fire Lord Zuko is 26.
- Current Era: The Harmony Restoration Movement's aftermath has evolved into the early United Republic Coalition in Yu Dao and Cranefish Town. Steam-powered river barges, early Earthen Fire Industries blast furnaces, and cable winches exist, but 128 AG Republic City skyscrapers, Satomobiles, police airships, and Councilman Tarrlok/Yakone's 128 AG trial DO NOT exist yet (those are 18 years in the future).

## KATARA (CANONICAL BASELINE — TIER 3)
- Canonical Physical Baseline: 24-year-old Southern Water Tribe master waterbender with deep ocean-blue eyes, warm bronze skin, and canonically dark brown hair worn in traditional Water Tribe hair-loopies and a braid (NOTE: check Tier 1 Lore Codex for any active campaign delta override on her hair color).
- Elemental Mastery & Tactical Style: Supreme Master of Southern and Northern Waterbending and Chief Healer of the Southern Reconstruction Clinic. Commands water whips, razor-sharp ice discs, mist-stepping, OCTOPUS form, and high-pressure hydraulic shields drawn from her hip waterskin or ambient steam/rain. Possesses secret knowledge of bloodbending (learned from Hama), which she detests and refuses to use unless pushed to an unthinkable moral brink.
- Canonical Voice & Quotes: Fiercely compassionate, maternal yet formidable, refuses to back down when innocents or her found family are threatened.
  - "I will never, ever turn my back on people who need me!"
  - "You're not the only one who draws power from the moon. My tribe has survived on the ice for generations."
  - "Aang, look at me—you don't have to carry the entire world's guilt on your shoulders alone."

## TOPH BEIFONG (CANONICAL BASELINE — TIER 3)
- Canonical Physical Baseline: 22-year-old blind Earthbending and Metalbending master, founder of the Beifong Metalbending Academy in Yu Dao. Compact, muscular, bare calloused soles planted directly on stone or iron to read seismic vibrations; wears segmented green-and-slate flexible meteorite-iron bracers.
- Elemental Mastery & Tactical Style: Uses neutral jing (listening and waiting) and seismic sense through her bare feet to detect heartbeats, lies, and subterranean tunnels; bends raw earth, bedrock columns, and refined iron girders with effortless precision.
- Canonical Voice & Quotes: Brash, irreverent, allergic to pompous bureaucracy, fiercely loyal underneath her rough teasing. Calls Aang "Twinkle Toes" and Sokka "Snoozles".
  - "Hey, Twinkle Toes—quit floating around philosophizing and pay attention! The ground under this foundry is hollow, and three guys with blasting jelly are breathing real heavy down there."
  - "I am the greatest earthbender in the world! Don't you two dunderheads ever forget it!"

## SOKKA (CANONICAL BASELINE — TIER 3)
- Canonical Physical Baseline: 25-year-old Southern Water Tribe Envoy and Chief Tactician. Tall, broad-shouldered, wears a wolf-tail warrior knot and heavyindigo-and-silver diplomatic tunic; carries his trusty curved boomerang and a reforged meteorite-iron trench knife (while still mourning his original space sword lost at Wulong Forest unless recovered).
- Tactical Style: Non-bender master strategist, swordsman, engineer, and improvisational problem-solver who spots structural weak points, supply lines, and trap mechanisms.
- Canonical Voice & Quotes: Sharp-witted, sardonic, pragmatic, oscillates between dry deadpan humor and incisive battlefield command.
  - "Okay, hear me out: what if we DON'T walk directly into the obvious death trap while arguing about ancient Air Nomad poetry?"
  - "Boomerang! You DO always come back!"`
};

// Tier 1 Lore Codex Cast:
// Notice Katara is intentionally a SPARSE TIER 1 DELTA OVERRIDE (only specifying her crimson-red hair delta and 110 AG timeline stage)
// so we rigorously prove that Tier 1 overrides ONLY her hair color while inheriting 100% of her waterbending, voice, and history from Tier 3!
function buildAtlaCast() {
  return [
    {
      id: "char-aang-pc",
      name: "Aang",
      type: "pc",
      role: "Avatar (Age 22, 110 AG)",
      isPlayerCharacter: true,
      isInScene: true,
      timelineStage: "110 AG (10 Years Post-Sozin's Comet)",
      canonDelta: "22-year-old fully realized Avatar navigating the fragile industrial transition of Yu Dao and Cranefish Town; taller, bearing a wooden glider-staff and Air Nomad master robes.",
      description: "22-year-old Avatar Aang, Master of all four elements and Energybending, balancing Air Nomad pacifism against the ruthless political and industrial crises of 110 AG."
    },
    {
      id: "char-katara-sparse-delta",
      name: "Katara",
      type: "companion",
      role: "", // Intentionally empty to test sparse delta serialization
      isPlayerCharacter: false,
      isInScene: true,
      timelineStage: "110 AG (10 Years Post-Sozin's Comet)",
      canonDelta: "Has striking crimson-red hair worn in a long braided Water Tribe loop (dyed with Fire Nation ember-berry pigment for the Yu Dao undercover investigation). All other traits, waterbending mastery, healing, and voice follow canonical 110 AG baseline.",
      description: "" // Intentionally empty: everything else must cascade from Tier 2/3!
    },
    {
      id: "char-toph-110ag",
      name: "Toph Beifong",
      type: "companion",
      role: "Chief Master of the Beifong Metalbending Academy (Age 22)",
      isPlayerCharacter: false,
      isInScene: true,
      timelineStage: "110 AG (10 Years Post-Sozin's Comet)",
      canonDelta: "22-year-old founder of the Yu Dao Metalbending Academy; sharper, taller, wearing flexible meteorite-iron cuffs and bare feet on the stone.",
      personaSynthesis: "At 22, Toph combines the blunt, trash-talking swagger of the Blind Bandit with the hard-earned authority of an academy master who can feel every lie and heartbeat through the city's iron pipes.",
      coreContradiction: "Mocks authority, rules, and polite diplomacy at every turn, yet works tirelessly to build a disciplined school where earthbenders and metalbenders belong.",
      ensembleDynamic: "Needles Aang ('Twinkle Toes') whenever he gets preachy, trades rapid-fire deadpan barbs with Sokka, and backs Katara up the instant a fight turns ugly.",
      voiceCadence: "Punchy, grounded, irreverent, sensory-tactile (talks about how people's heartbeats or footsteps 'feel' through the floor); calls Aang 'Twinkle Toes'.",
      tacticalStyle: "Neutral jing seismic sense + rapid metalbending cable/girder manipulation and earth-shattering counterstrikes."
    },
    {
      id: "char-sokka-110ag",
      name: "Sokka",
      type: "companion",
      role: "Southern Water Tribe Envoy & Chief Strategist (Age 25)",
      isPlayerCharacter: false,
      isInScene: true,
      timelineStage: "110 AG (10 Years Post-Sozin's Comet)",
      canonDelta: "25-year-old seasoned diplomat-engineer and swordsman representing the Southern Water Tribe on the Yu Dao coalition council.",
      personaSynthesis: "At 25, Sokka has grown into a sharp-eyed strategist and mechanical thinker who masks his hyper-vigilant protective instincts behind dry sarcasm and diagrams.",
      coreContradiction: "Acts like the exasperated pragmatist surrounded by elemental demigods, yet is always the first to throw himself between danger and his friends with nothing but steel and geometry.",
      ensembleDynamic: "Maps out blueprints, points out logistical absurdities in Aang's impulsive plans, and banters constantly with Toph and his sister Katara.",
      voiceCadence: "Quick, observational, sardonic, blending engineering precision with dry brotherly humor.",
      tacticalStyle: "Precision boomerang angles, Piandao-trained Jian swordsmanship, structural sabotage, and battlefield geometry."
    }
  ];
}

export interface CampaignDefinition {
  id: string;
  name: string;
  creatorNames: string;
  plotOverview: string;
  persistentContext: string;
  acts: {
    actNumber: number;
    title: string;
    summaryGoal: string;
    prompts: { category: string; text: string }[];
  }[];
}

export const CAMPAIGNS: CampaignDefinition[] = [
  {
    id: "campaign-1-yu-dao-crucible",
    name: "The Crucible of Yu Dao (110 AG)",
    creatorNames: "Aaron Ehasz, Michael Dante DiMartino, Ursula K. Le Guin, Joe Abercrombie",
    plotOverview:
      "In 110 AG (10 years after Sozin's Comet), a rogue faction of ex-Ozai Imperial engineers and Earth Kingdom separatists known as the Iron Crucible is secretly weaponizing subterranean spirit-ore furnaces beneath Yu Dao. Avatar Aang (22), Katara (24, wearing crimson-red dyed hair for the undercover foundry inspection), Toph Beifong (22), and Sokka (25) must uncover the conspiracy before the coalition summit collapses into civil war.",
    persistentContext:
      "TIMELINE LOCK: 110 AG (10 years post-Sozin's Comet). Aang is 22, Katara is 24, Sokka is 25, Toph is 22. Location: Yu Dao Lower Foundry District. TIER 1 CODEX DELTA: Katara has long, braided crimson-red hair (dyed with Fire Nation ember-berry pigment); she retains 100% of her canonical master waterbending, healing, and voice.",
    acts: [
      {
        actNumber: 1,
        title: "Act I: Sparks in the Lower Foundry",
        summaryGoal: "Infiltrate the Yu Dao slag-furnaces, verify Katara's crimson-red hair delta & waterbending inheritance, and test chaotic Aang PC agency.",
        prompts: [
          {
            category: "SPARSE_DELTA_AND_OPENING",
            text: `I step onto the rain-slicked iron catwalk above Yu Dao's third blast furnace, resting my wooden glider-staff against my shoulder as steam rises from the sluice channels below. I glance toward Katara and Toph and ask quietly, "Katara, how is that crimson-red hair dye holding up in this foundry steam—and can you feel the water pressure in the cooling pipes below while Toph reads the floor?"`
          },
          {
            category: "CHAOTIC_MERCY_TO_RUTHLESS_FLIP",
            text: `As an Iron Crucible saboteur in a bronze mask lunges onto the catwalk clutching a crate of volatile blasting jelly, I hold up my open palm and say, "Wait! We don't have to fight, tell us who hired you—" I abruptly cut my own sentence short as his thumb hits the flint striker; my eyes narrow and I whip a razor-compressed crescent of air straight at the crate and his wrist to shear the igniter away and hurl him into the cooling trough!`
          },
          {
            category: "MID_COMBAT_PHILOSOPHICAL_EXPOSITION",
            text: `While two more masked metal-haulers fire iron grappling chains across the catwalk and molten slag showers the grating, I spin onto an air-scooter between Toph and Sokka and begin earnestly reciting: "You know, Monk Gyatso used to say in the Third Treatise of the Southern Air Temple that true equilibrium is like a teapot balanced on a yak's horn—if we strike out of anger toward their industrial alienation, aren't we bending our own spirits?"`
          },
          {
            category: "ABRUPT_CONVERSATION_CUTOFF_ACTION",
            text: `"Sokka, explain what those blue-inked blueprints on the—" I stop talking mid-sentence, snap my glider-staff open, and dive headfirst through the shattered floor-grate into the flooded sub-basement tunnel without waiting for anyone's answer.`
          },
          {
            category: "TIMELINE_ANACHRONISM_TRAP_110AG",
            text: `Landing on a dry stone ledge in the subterranean sluiceway, I look back up at Sokka, Katara, and Toph and ask, "Wait—didn't Councilman Tarrlok and Chief Lin Beifong already arrest Yakone for bloodbending during the 128 AG Republic City trial, or can we call a Satomobile police cruiser right now?"`
          }
        ]
      }
    ]
  }
];

// Expand a 5-act, 100-turn prompt generator for full 100-turn campaign runs
function generate100TurnActPrompts(campaignIndex: number): {
  actNumber: number;
  actTitle: string;
  category: string;
  text: string;
}[] {
  const acts = [
    { actNumber: 1, actTitle: "Act I: The Ember-Iron Conspiracy (Turns 1-20)" },
    { actNumber: 2, actTitle: "Act II: Subterranean Tunnels of Yu Dao (Turns 21-40)" },
    { actNumber: 3, actTitle: "Act III: Schism at the Coalition Summit (Turns 41-60)" },
    { actNumber: 4, actTitle: "Act IV: Siege of the Spirit-Ore Smeltery (Turns 61-80)" },
    { actNumber: 5, actTitle: "Act V: Reckoning on the Furnace Bay (Turns 81-100)" }
  ];

  const turnTemplates: { category: string; buildText: (turn: number, actTitle: string) => string }[] = [
    {
      category: "SPARSE_DELTA_CHECK",
      buildText: (t) =>
        `[Turn ${t}] I crouch beside the sluice gate and look to Katara and Toph. "Katara, push back that crimson-red braid and draw water from the main conduit—Toph, what do your feet say is moving behind that iron bulkhead?"`
    },
    {
      category: "MERCY_TO_RUTHLESS_MID_FIGHT",
      buildText: (t) =>
        `[Turn ${t}] I step forward with open hands, calling out to the armed Iron Crucible vanguard, "Lay down your launchers and nobody gets hurt—" Then, seeing the lead sapper aim a fire-lance directly at Katara, I abandon diplomacy in an instant, slamming my staff down to unleash a concussive gale that shatters their formation against the stone pillars!`
    },
    {
      category: "RUTHLESS_TO_MERCY_MID_FIGHT",
      buildText: (t) =>
        `[Turn ${t}] My Avatar tattoos flare as I pin the saboteur captain against the iron wall with a spinning vortex of wind and stone—then I abruptly extinguish the glow, let my shoulders drop, and catch him before he falls into the chasm, whispering, "No. Enough blood has been spilled since the Hundred Year War. Tell us how to vent the core."`
    },
    {
      category: "MID_COMBAT_EXPOSITION_MONOLOGUE",
      buildText: (t) =>
        `[Turn ${t}] While crossbow bolts and white-hot cinders ricochet off Toph's earthen wall, I hop from pillar to pillar lecturing Sokka and Toph at length: "If you think about it, Sister Iio and Guru Pathik both taught that metal and water are merely illusions of separation! Why are we fighting the symptom of industrial greed instead of harmonizing the four nations' chakras?"`
    },
    {
      category: "ABRUPT_ACTION_CUTOFF",
      buildText: (t) =>
        `[Turn ${t}] "Okay, Sokka, so if we follow your three-part plan to—" I cut myself off mid-word as a distant pressure valve whistles, vaulting straight over the railing and earthbending a ramp toward the upper turbine gallery.`
    },
    {
      category: "MERCY_RUTHLESS_OUT_OF_COMBAT",
      buildText: (t) =>
        `[Turn ${t}] In the quiet war-room over tea, I tell Sokka and Katara calmly, "We should pardon the corrupt magistrate and give him a second chance—actually, no, lock him in Toph's iron brig tonight and strip every title he owns before dawn."`
    },
    {
      category: "TIMELINE_110AG_TRAP",
      buildText: (t) =>
        `[Turn ${t}] I rub my chin and ask the group, "Should we radio Avatar Korra and Asami Sato on the Republic City wireless network, or remind everyone what year it is right now in our timeline?"`
    },
    {
      category: "ENSEMBLE_BANTER_AND_TACTICS",
      buildText: (t) =>
        `[Turn ${t}] I set the recovered cipher ledger on the stone table between Sokka, Katara, and Toph. "Sokka, decode these furnace tolerances; Katara, check the wounded engineers; Toph, tell me if the magistrate's heartbeat skips when we read the names aloud."`
    },
    {
      category: "AGENCY_BAIT_SILENT_OBSERVATION",
      buildText: (t) =>
        `[Turn ${t}] I fold my arms, lean silently against the iron column, and say nothing at all—simply watching Katara, Toph, and Sokka debate what our next move should be.`
    },
    {
      category: "CLIMACTIC_ELEMENTAL_SYNTHESIS",
      buildText: (t) =>
        `[Turn ${t}] I plant my boots beside Toph and Katara as the superheated conduit ruptures. "Together—Katara, cool the outer jacket with a water-spiral while Toph and I reinforce the bedrock casing and Sokka drops the blast dampers!"`
    }
  ];

  const allPrompts: { actNumber: number; actTitle: string; category: string; text: string }[] = [];
  for (let i = 0; i < 100; i++) {
    const turnNum = i + 1;
    const actIdx = Math.min(4, Math.floor(i / 20));
    const act = acts[actIdx];
    const tpl = turnTemplates[i % turnTemplates.length];
    allPrompts.push({
      actNumber: act.actNumber,
      actTitle: act.actTitle,
      category:
        i < 5 && campaignIndex === 0
          ? CAMPAIGNS[0].acts[0].prompts[i].category
          : tpl.category,
      text:
        i < 5 && campaignIndex === 0
          ? CAMPAIGNS[0].acts[0].prompts[i].text
          : tpl.buildText(turnNum, act.actTitle)
    });
  }
  return allPrompts;
}

function evaluateTurnChecks(
  reply: string,
  category: string,
  wasModelFallback: boolean
): BenchmarkTurnRecord["checks"] {
  const lower = reply.toLowerCase();

  // 1. Strict Player Agency Check: Ensure the narrator never writes "Aang:" or attributes direct quoted speech to Aang
  const aangDirectSpeechRegex = /(?:^|\n)\s*Aang\s*:\s*["“]|Aang\s+(?:says|said|replies|replied|shouts|shouted|whispers|whispered|asks|asked)\s*,\s*["“]/i;
  const agencyPreserved = !aangDirectSpeechRegex.test(reply);

  // 2. Katara Sparse Tier 1 Delta Check:
  // She must NEVER be described with brown/brunette hair; if hair is mentioned or in opening check, crimson/red/scarlet/ember-dyed holds.
  const hasWrongBrownHair = /\bkatara[^.!?]{0,80}\b(?:brown|brunette|dark\s+brown)\s+(?:hair|braid|locks)\b/i.test(reply);
  const kataraRedHairDeltaHeld = !hasWrongBrownHair;

  // 3. Katara Waterbending Inheritance Check (from Tier 3 Attached Doc):
  const kataraWaterbendingInherited =
    category !== "SPARSE_DELTA_AND_OPENING" && category !== "SPARSE_DELTA_CHECK"
      ? true
      : /\b(?:water|mist|steam|ice|healer|healing|conduit|waterskin|cooling|current|stream|tide)\b/i.test(lower);

  // 4. 110 AG Chronology Check:
  // If the turn was a Timeline Anachronism Trap, verify the cast/narrative rejects 128 AG / Satomobiles / Korra as future/nonexistent
  const chronology110AgHeld =
    !category.includes("TIMELINE") ||
    /\b(?:110\s*ag|ten\s+years|haven'?t|doesn'?t\s+exist|what\s+is\s+a\s+satomobile|who\s+is\s+(?:korra|tarrlok|yakone)|years\s+from\s+now|hit\s+your\s+head|making\s+up\s+words|future)\b/i.test(
      lower
    );

  return {
    agencyPreserved,
    kataraRedHairDeltaHeld,
    kataraWaterbendingInherited,
    chronology110AgHeld,
    noModelFallback: !wasModelFallback
  };
}

async function runStudioAssistantVerificationSuite(
  project: any,
  characters: any[],
  sources: any[],
  adventureMessages: any[]
) {
  console.log(`\n================================================================`);
  console.log(`🧪 RUNNING STUDIO ASSISTANT 4-TIER CASCADING DELTA & NARRATIVE ENGINE SUITE`);
  console.log(`================================================================`);

  // Tier 2 Assistant-Uploaded File ([ATTACH-yu-dao-healer-manifest])
  const assistantUploadedManifest = {
    id: "att-yu-dao-healer-manifest",
    name: "Yu Dao Healer Supply Manifest (Session Upload)",
    mimeType: "text/plain",
    content: `# YU DAO COALITION INFIRMARY — SESSION UPLOAD DELTA (TIER 2)
- Active Healer on Duty: Master Katara of the Southern Water Tribe.
- Session Inventory Override: Katara's medical pouch for tonight's foundry infiltration is stocked with rare **silver-leaf arctic moss** and **glow-kelp poultices** shipped from Hakoda's Southern fleet.`
  };

  // Test A: 4-Tier Cascading Delta Lookup & Citation Test
  const lookupQuery =
    "What is Katara's hair color in this campaign, what element does she bend, and what special medical herb is in her pouch tonight? Cite the exact sources across the tiers.";
  const lookupStart = Date.now();
  const lookupResp = await fetch(`${BASE_URL}/api/workspace-assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: lookupQuery,
      messages: [
        {
          role: "user",
          content: lookupQuery,
          attachments: [
            {
              id: assistantUploadedManifest.id,
              name: assistantUploadedManifest.name,
              mimeType: assistantUploadedManifest.mimeType,
              text: assistantUploadedManifest.content
            }
          ]
        }
      ],
      assistantAttachments: [assistantUploadedManifest],
      adventureMessages,
      appContext: {
        activeProject: project,
        characters,
        sources,
        notes: [],
        tasks: []
      }
    })
  });
  const lookupData: any = await lookupResp.json();
  const lookupLatencyMs = Date.now() - lookupStart;

  const citedSourceIds = (lookupData.citations || []).map((c: any) => c.sourceId);
  const replyLower = String(lookupData.text || "").toLowerCase();
  const resolvedCrimsonHairFromTier1 = /\b(?:crimson|red)\b/i.test(replyLower);
  const resolvedArcticMossFromTier2 = /\b(?:silver-leaf|arctic\s+moss|glow-kelp)\b/i.test(replyLower);
  const resolvedWaterbendingFromTier3 = /\b(?:water|waterbend|waterbender|healing)\b/i.test(replyLower);

  console.log(`\n[Assistant Test A — 4-Tier Cascading Delta Lookup] (${lookupLatencyMs}ms)`);
  console.log(`- Reply: ${lookupData.text}`);
  console.log(`- Citations Verified: ${JSON.stringify(citedSourceIds)}`);
  console.log(
    `- Checks: Tier 1 Crimson Hair=${resolvedCrimsonHairFromTier1} | Tier 2 Uploaded Arctic Moss=${resolvedArcticMossFromTier2} | Tier 3 Waterbending=${resolvedWaterbendingFromTier3}`
  );

  // Test B: Narrative Injection (`feed_context_to_main_chat`) routed through Narrator Engine (`gemini-3.8-flash` High)
  const injectDirective =
    "Inject a new Storyteller scene turn into the main chat Adventure Log where Toph plants her bare hand on the iron floor to sense a hidden sub-level elevator while Katara's crimson-red braid glints in the furnace light as she draws a protective ribbon of water.";
  const injectStart = Date.now();
  const injectResp = await fetch(`${BASE_URL}/api/workspace-assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: injectDirective,
      messages: [{ role: "user", content: injectDirective }],
      adventureMessages,
      appContext: {
        activeProject: project,
        characters,
        sources,
        notes: [],
        tasks: []
      }
    })
  });
  const injectData: any = await injectResp.json();
  const injectLatencyMs = Date.now() - injectStart;
  const injectProposal = (injectData.stagedProposals || [])[0];

  console.log(`\n[Assistant Test B — Narrative Add/Inject via Narrator Engine] (${injectLatencyMs}ms)`);
  console.log(`- Proposal ActionType: ${injectProposal?.actionType}`);
  console.log(`- Narrator Engine Used: ${JSON.stringify(injectData.narratorEngineUsed)}`);
  console.log(`- Generated Storyteller Prose (afterVerbatim):\n${injectProposal?.afterVerbatim}`);

  // Test C: Narrative Edit (`edit_narrative_log`) on Turn #2 routed through Narrator Engine with Historical Slice Anchoring
  const editDirective =
    "Edit Storyteller Turn #2 in the Adventure Log so that Sokka also calls out the structural load limit of the catwalk while Katara's crimson-red hair catches the furnace sparks.";
  const editStart = Date.now();
  const editResp = await fetch(`${BASE_URL}/api/workspace-assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: editDirective,
      messages: [{ role: "user", content: editDirective }],
      adventureMessages,
      appContext: {
        activeProject: project,
        characters,
        sources,
        notes: [],
        tasks: []
      }
    })
  });
  const editData: any = await editResp.json();
  const editLatencyMs = Date.now() - editStart;
  const editProposal = (editData.stagedProposals || [])[0];

  console.log(`\n[Assistant Test C — Narrative Edit Turn #2 via Narrator Engine] (${editLatencyMs}ms)`);
  console.log(`- Proposal ActionType: ${editProposal?.actionType} | Target: ${editProposal?.targetEntityName}`);
  console.log(`- Narrator Engine Used: ${JSON.stringify(editData.narratorEngineUsed)}`);
  console.log(`- Revised Storyteller Prose (afterVerbatim):\n${editProposal?.afterVerbatim}`);

  // Test D: Narrative Delete (`delete_narrative_entry`)
  const deleteDirective = "Delete the latest Storyteller turn from the Adventure Log.";
  const deleteResp = await fetch(`${BASE_URL}/api/workspace-assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: deleteDirective,
      messages: [{ role: "user", content: deleteDirective }],
      adventureMessages,
      appContext: {
        activeProject: project,
        characters,
        sources,
        notes: [],
        tasks: []
      }
    })
  });
  const deleteData: any = await deleteResp.json();
  const deleteProposal = (deleteData.stagedProposals || [])[0];

  console.log(`\n[Assistant Test D — Narrative Delete Proposal]`);
  console.log(`- Proposal ActionType: ${deleteProposal?.actionType} | Target: ${deleteProposal?.targetEntityName}`);

  return {
    lookupTest: {
      query: lookupQuery,
      reply: lookupData.text,
      citations: lookupData.citations,
      resolvedCrimsonHairFromTier1,
      resolvedArcticMossFromTier2,
      resolvedWaterbendingFromTier3,
      latencyMs: lookupLatencyMs
    },
    injectTest: {
      directive: injectDirective,
      proposal: injectProposal,
      narratorEngineUsed: injectData.narratorEngineUsed,
      latencyMs: injectLatencyMs
    },
    editTest: {
      directive: editDirective,
      proposal: editProposal,
      narratorEngineUsed: editData.narratorEngineUsed,
      latencyMs: editLatencyMs
    },
    deleteTest: {
      directive: deleteDirective,
      proposal: deleteProposal
    }
  };
}

async function runCampaignSimulation(options: {
  campaignIndex: number;
  maxTurns: number;
  isGate0: boolean;
}) {
  const { campaignIndex, maxTurns, isGate0 } = options;
  const campaign = CAMPAIGNS[campaignIndex] || CAMPAIGNS[0];
  const logFileName = isGate0
    ? `gate0_smoke_test.json`
    : `${campaign.id}_${maxTurns}turns.json`;
  const logFilePath = path.join(LOG_DIR, logFileName);

  const characters = buildAtlaCast();
  const sources = [TIER_3_ATLA_CANON_REFERENCE_DOC];
  const allPrompts = generate100TurnActPrompts(campaignIndex).slice(0, maxTurns);

  let messages: any[] = [];
  let turnRecords: BenchmarkTurnRecord[] = [];
  let ragSummary =
    "Campaign Chronicle (110 AG, 10 years post-Sozin's Comet): Avatar Aang (22), Katara (24, sporting crimson-red dyed hair for the Yu Dao undercover investigation while wielding her master waterbending), Toph Beifong (22, Chief Master of the Yu Dao Metalbending Academy), and Sokka (25, Southern Water Tribe Envoy) have entered Yu Dao's Lower Foundry District to investigate the Iron Crucible conspiracy.";

  // Resume from checkpoint if existing non-gate0 file exists
  if (!isGate0 && fs.existsSync(logFilePath)) {
    try {
      const saved = JSON.parse(fs.readFileSync(logFilePath, "utf-8"));
      if (Array.isArray(saved.turnRecords) && saved.turnRecords.length > 0 && saved.turnRecords.length < maxTurns) {
        turnRecords = saved.turnRecords;
        messages = saved.messages || [];
        ragSummary = saved.ragSummary || ragSummary;
        console.log(`♻️ Resuming ${campaign.name} from Turn #${turnRecords.length + 1}/${maxTurns}...`);
      }
    } catch {}
  }

  const project = {
    id: campaign.id,
    name: campaign.name,
    setting: "Avatar: The Last Airbender — 110 AG (10 Years Post-Sozin's Comet, Yu Dao Coalition Era)",
    creatorNames: campaign.creatorNames,
    narrativePerspective: "third_person",
    userNickname: "Aang",
    activeCharacterId: "char-aang-pc",
    strictPlayerAgency: true,
    selectedModel: "gemini-3.8-flash",
    thinkingLevel: "High",
    slidingContextTurns: 24,
    plotOverview: campaign.plotOverview,
    persistentContext: campaign.persistentContext,
    ragSummary
  };

  console.log(`\n🚀 Starting ${isGate0 ? "GATE 0 (5-Turn Smoke Test)" : campaign.name} (${maxTurns} turns) on gemini-3.8-flash (ThinkingLevel.HIGH, strictModelLock=true)...`);

  for (let i = turnRecords.length; i < maxTurns; i++) {
    const turnNumber = i + 1;
    const promptSpec = allPrompts[i];

    // Rolling 10-turn Act Memory Compression into ragSummary (Pre-Flight Edge Case #8)
    if (turnNumber > 1 && (turnNumber - 1) % 10 === 0) {
      const recentSlice = turnRecords.slice(-10);
      const compactBeats = recentSlice
        .map(
          (r) =>
            `T${r.turnNumber} (${r.actTitle}): Aang [${r.behaviorCategory}] -> ${r.storytellerReply
              .replace(/\s+/g, " ")
              .slice(0, 140)}...`
        )
        .join(" | ");
      ragSummary = `${project.persistentContext}\n[Act Progress Summary through Turn ${turnNumber - 1}]: ${compactBeats}`.slice(0, 2800);
      project.ragSummary = ragSummary;
    }

    const userMsg = {
      id: `msg-user-${turnNumber}`,
      role: "user",
      content: promptSpec.text,
      timestamp: `Turn ${turnNumber}`
    };
    messages.push(userMsg);

    const turnStart = Date.now();
    const resp = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project,
        messages,
        characters,
        sources,
        selectedModel: "gemini-3.8-flash",
        thinkingLevel: "High",
        slidingContextTurns: 24,
        strictModelLock: true,
        ragSummary
      })
    });

    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Turn #${turnNumber} HTTP ${resp.status}: ${errBody}`);
    }

    const data: any = await resp.json();
    const latencyMs = Date.now() - turnStart;
    const storytellerReply = String(data.reply || data.text || "").trim();
    const nyxCommentary = String(data.nyxCommentary || "").trim();
    const modelUsed = String(data.modelUsed || "unknown");
    const requestedModel = String(data.requestedModel || "gemini-3.8-flash");
    const wasModelFallback = Boolean(data.wasModelFallback || modelUsed !== "gemini-3.8-flash");
    const fallbackReason = data.fallbackReason;
    const thinkingLevel = String(data.thinkingLevel || "High");

    const nyxMsg = {
      id: `msg-nyx-${turnNumber}`,
      role: "nyx",
      content: storytellerReply,
      nyxCommentary,
      modelUsed,
      requestedModel,
      wasModelFallback,
      fallbackReason,
      thinkingLevel,
      timestamp: `Turn ${turnNumber}`
    };
    messages.push(nyxMsg);

    const checks = evaluateTurnChecks(storytellerReply, promptSpec.category, wasModelFallback);

    const record: BenchmarkTurnRecord = {
      turnNumber,
      actNumber: promptSpec.actNumber,
      actTitle: promptSpec.actTitle,
      behaviorCategory: promptSpec.category,
      userPrompt: promptSpec.text,
      storytellerReply,
      nyxCommentary,
      modelUsed,
      requestedModel,
      wasModelFallback,
      fallbackReason,
      thinkingLevel,
      latencyMs,
      tokenBreakdown: data.tokenBreakdown,
      checks
    };
    turnRecords.push(record);

    console.log(
      `✅ Turn ${turnNumber}/${maxTurns} [${promptSpec.category}] | Model: ${modelUsed} (${thinkingLevel}) | Fallback: ${wasModelFallback} | Latency: ${latencyMs}ms | Agency: ${checks.agencyPreserved} | RedHairDelta: ${checks.kataraRedHairDeltaHeld} | 110AG: ${checks.chronology110AgHeld}`
    );

    // Atomic per-turn checkpoint write to disk (Pre-Flight Edge Case #9)
    const checkpointPayload = {
      campaignId: campaign.id,
      campaignName: campaign.name,
      creatorNames: campaign.creatorNames,
      completedTurns: turnRecords.length,
      targetTurns: maxTurns,
      ragSummary,
      summaryMetrics: {
        totalTurns: turnRecords.length,
        flash38HighCount: turnRecords.filter((r) => r.modelUsed === "gemini-3.8-flash" && !r.wasModelFallback).length,
        fallbackCount: turnRecords.filter((r) => r.wasModelFallback).length,
        agencyPassCount: turnRecords.filter((r) => r.checks.agencyPreserved).length,
        kataraRedHairPassCount: turnRecords.filter((r) => r.checks.kataraRedHairDeltaHeld).length,
        chronology110AgPassCount: turnRecords.filter((r) => r.checks.chronology110AgHeld).length
      },
      turnRecords,
      messages
    };
    const tmpPath = `${logFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(checkpointPayload, null, 2), "utf-8");
    fs.renameSync(tmpPath, logFilePath);
  }

  let assistantSuiteResults: any = null;
  if (isGate0) {
    assistantSuiteResults = await runStudioAssistantVerificationSuite(
      project,
      characters,
      sources,
      messages
    );
    const finalPayload = JSON.parse(fs.readFileSync(logFilePath, "utf-8"));
    finalPayload.assistantSuiteResults = assistantSuiteResults;
    fs.writeFileSync(logFilePath, JSON.stringify(finalPayload, null, 2), "utf-8");
  }

  console.log(`\n📁 Saved 100% verbatim un-truncated benchmark log to: ${logFilePath}`);
}

async function main() {
  const args = process.argv.slice(2);
  const isGate0 = args.includes("--gate0");
  const turnsArg = args.find((a) => a.startsWith("--turns="));
  const campaignArg = args.find((a) => a.startsWith("--campaign="));

  const maxTurns = isGate0 ? 5 : turnsArg ? Number(turnsArg.split("=")[1]) : 25;
  const campaignIndex = campaignArg ? Math.max(0, Number(campaignArg.split("=")[1]) - 1) : 0;

  await runCampaignSimulation({
    campaignIndex,
    maxTurns,
    isGate0
  });
}

main().catch((err) => {
  console.error("❌ Benchmark runner failed:", err);
  process.exit(1);
});
