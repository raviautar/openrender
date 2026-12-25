// The emoji ":" offers in a doc, kept here so it works offline: each with its name first (as other apps call it), then
// words it is also found by. No DOM.

import { oneEmoji } from "./render-icon.js";

const LIST = `😀 grinning smile happy|😃 smiley happy joy|😄 smile happy laugh|😁 grin beam|😆 laughing lol haha|😅 sweat_smile relief phew|🤣 rofl rolling laugh|😂 joy tears laugh lol|🙂 slightly_smiling fine|🙃 upside_down silly
😉 wink|😊 blush smile shy|😇 innocent angel halo|🥰 smiling_hearts love adore|😍 heart_eyes love|🤩 star_struck wow excited|😘 kissing_heart kiss|😋 yum tasty food|😛 tongue playful|😜 winking_tongue crazy
🤪 zany goofy crazy|🤑 money_face rich|🤗 hugs hug|🤭 hand_over_mouth oops giggle|🤫 shushing quiet secret|🤔 thinking hmm consider|🤐 zipper_mouth secret|🤨 raised_eyebrow doubt suspicious|😐 neutral_face meh|😑 expressionless
😶 no_mouth silent|😏 smirk|😒 unamused|🙄 eye_roll rolling_eyes|😬 grimacing awkward yikes|😌 relieved calm|😔 pensive sad|😪 sleepy tired|😴 sleeping zzz tired|😷 mask sick ill
🤒 thermometer_face sick ill fever|🤕 bandage hurt|🤢 nauseated sick|🤮 vomiting sick|🤧 sneezing cold|🥵 hot_face heat|🥶 cold_face freezing|🥴 woozy dizzy|😵 dizzy_face|🤯 exploding_head mind_blown wow
🤠 cowboy|🥳 partying party celebrate birthday|😎 sunglasses cool|🤓 nerd geek|🧐 monocle inspect|😕 confused|😟 worried|🙁 frowning sad|😮 open_mouth wow surprised|😯 hushed
😲 astonished shocked|😳 flushed embarrassed|🥺 pleading please puppy|😢 cry sad tear|😭 sob crying|😱 scream fear shocked|😖 confounded|😞 disappointed sad|😓 sweat hard|😩 weary tired
😫 tired_face|🥱 yawning bored tired|😤 triumph huff|😡 rage angry mad|😠 angry mad|🤬 cursing swearing|😈 smiling_imp devil|💀 skull dead|💩 poop|🤡 clown
👻 ghost halloween|👽 alien|🤖 robot bot agent ai|😺 cat_smile|🙈 see_no_evil monkey|🙉 hear_no_evil monkey|🙊 speak_no_evil monkey|💋 kiss_mark|💯 100 hundred perfect score|💥 boom collision bang
💫 dizzy star|💦 sweat_drops water|💨 dash wind fast|💬 speech_balloon comment chat talk|💭 thought_balloon think|💤 zzz sleep|👋 wave hello hi bye|✋ raised_hand stop high_five|🖐️ hand_splayed five|👌 ok_hand okay perfect
🤏 pinching small tiny|✌️ v peace victory|🤞 crossed_fingers luck hope|🤟 love_you_gesture|🤘 metal rock|🤙 call_me shaka|👈 point_left|👉 point_right|👆 point_up|👇 point_down
☝️ point_up_2 one|👍 +1 thumbsup yes like approve good|👎 -1 thumbsdown no dislike bad|✊ fist power|👊 punch fist_bump|👏 clap applause bravo well_done|🙌 raised_hands hooray praise|👐 open_hands|🤝 handshake deal agree|🙏 pray thanks please thank_you
✍️ writing write|💅 nail_care|💪 muscle strong flex|🧠 brain smart mind|👀 eyes look see watch|👁️ eye see|👂 ear listen|👤 person user silhouette|👥 people users team group|👶 baby
🧑 adult person|👩 woman|👨 man|👴 old_man|👵 old_woman|🙋 raising_hand question me|🤦 facepalm|🤷 shrug dunno whatever|👨‍💻 technologist developer coder|🧑‍🎨 artist designer
🧑‍🏫 teacher|🧑‍⚕️ health_worker doctor nurse|🧑‍🚀 astronaut|🕵️ detective spy investigate|👷 construction_worker builder|🦸 superhero hero|🏃 running run fast|🚶 walking walk|💃 dancer dance party|👪 family
❤️ heart love red|🧡 orange_heart love|💛 yellow_heart love|💚 green_heart love|💙 blue_heart love|💜 purple_heart love|🖤 black_heart|🤍 white_heart|💔 broken_heart|💖 sparkling_heart love
💡 bulb idea light tip|🔥 fire hot lit|✨ sparkles new magic shiny|⭐ star favourite favorite|🌟 glowing_star|🎉 tada party celebrate congratulations launch|🎊 confetti party|🎈 balloon birthday party|🎁 gift present|🏆 trophy win award
🥇 first_place gold medal|🥈 second_place silver medal|🥉 third_place bronze medal|🏅 medal|🎯 dart target goal bullseye|🚀 rocket launch ship fast|✅ white_check_mark check done yes tick complete|☑️ ballot_check done|✔️ heavy_check_mark check tick|❌ x cross no wrong cancel
❎ cross_mark_button|⚠️ warning caution alert|🚨 rotating_light alert emergency urgent|⛔ no_entry stop blocked|🚫 prohibited no forbidden ban|❗ exclamation important|❓ question|❔ grey_question|‼️ bangbang important|⁉️ interrobang
🔴 red_circle stop blocked|🟠 orange_circle|🟡 yellow_circle|🟢 green_circle go ok|🔵 blue_circle|🟣 purple_circle|⚫ black_circle|⚪ white_circle|🟥 red_square|🟩 green_square
➡️ arrow_right next|⬅️ arrow_left back|⬆️ arrow_up|⬇️ arrow_down|↗️ arrow_upper_right|🔄 arrows_counterclockwise refresh sync|🔁 repeat loop|➕ plus add|➖ minus remove|✖️ multiply times
♾️ infinity forever|🆕 new|🆗 ok|🆘 sos help|🔝 top|🔜 soon|ℹ️ information info|©️ copyright|®️ registered|™️ tm trademark
📅 date calendar day|📆 tear_off_calendar schedule|🗓️ spiral_calendar plan schedule|⏰ alarm_clock time deadline|⏱️ stopwatch timer|⏳ hourglass waiting time pending|⌛ hourglass_done time|🕐 clock1 time|🔔 bell notification reminder|🔕 no_bell mute
📌 pushpin pin important|📍 round_pushpin location place|📎 paperclip attachment|🔗 link url chain|✂️ scissors cut|📝 memo note write pencil|✏️ pencil2 edit write|🖊️ pen write|🖍️ crayon|📄 page_facing_up document file
📃 page_with_curl document|📋 clipboard list tasks|📁 file_folder folder|📂 open_file_folder folder|🗂️ card_index_dividers organise|📊 bar_chart chart data stats graph|📈 chart_up growth increase trend|📉 chart_down decrease drop|📚 books library read study|📖 book open_book read
📰 newspaper news|🏷️ label tag price|📦 package box shipment delivery|📫 mailbox mail|✉️ envelope email mail letter|📧 email e-mail|📨 incoming_envelope|📤 outbox upload send|📥 inbox download receive|📣 mega megaphone announce
📢 loudspeaker announcement|💻 computer laptop code work|🖥️ desktop_computer screen|⌨️ keyboard|🖱️ mouse_computer|🖨️ printer print|📱 iphone phone mobile|☎️ phone telephone call|📷 camera photo picture|🎥 movie_camera film video
🎬 clapper action film video|🎤 microphone sing talk|🎧 headphones music listen|🎵 musical_note music song|🎨 art palette design paint|🧩 jigsaw puzzle piece|🎮 video_game game play|🎲 game_die dice chance|🧪 test_tube experiment test|🔬 microscope science research
🔭 telescope space look|🧬 dna science|💊 pill medicine|🩹 adhesive_bandage fix patch|🔧 wrench tool fix|🔨 hammer build tool|🛠️ hammer_and_wrench tools build fix|⚙️ gear settings|🔩 nut_and_bolt|🧰 toolbox tools
🧱 bricks wall build|🧹 broom clean sweep|🪄 magic_wand magic|🔍 mag search find look|🔎 mag_right search find|🔒 lock secure private closed|🔓 unlock open|🔑 key password access|🛡️ shield security protect|🐛 bug error insect
🐞 ladybug beetle bug|💣 bomb|🧨 firecracker|🗑️ wastebasket trash delete bin|💾 floppy_disk save|💿 cd disk|🔋 battery power|🔌 electric_plug power|💰 moneybag money rich budget|💵 dollar money cash
💶 euro money|💷 pound money|💸 money_wings spend cost|💳 credit_card pay card|🧾 receipt bill invoice|⚖️ scales law balance compare|🏠 house home|🏡 house_garden home|🏢 office building work company|🏭 factory industry
🏥 hospital health|🏫 school education|🏦 bank money|🏪 convenience_store shop|🏗️ building_construction in_progress|🏙️ cityscape city|🌍 earth_africa world globe europe|🌎 earth_americas world globe|🌏 earth_asia world globe|🌐 globe web internet world
🗺️ world_map map travel|🧭 compass direction|⛰️ mountain|🏔️ snow_mountain|🏖️ beach holiday vacation|🏝️ island holiday|🏕️ camping tent|🌋 volcano|🚗 car drive|🚕 taxi
🚌 bus|🚆 train|🚇 metro subway|🚲 bike bicycle|🛴 scooter|🚚 truck delivery|✈️ airplane plane flight travel fly|🚢 ship boat|⛵ sailboat boat|🚁 helicopter
🛰️ satellite space|🛸 flying_saucer ufo|🚦 traffic_light|🚧 construction wip work_in_progress|⛽ fuel gas petrol|⚓ anchor|🧳 luggage travel suitcase|☀️ sunny sun weather|🌤️ partly_sunny|☁️ cloud weather
🌧️ rain weather|⛈️ thunderstorm storm|⚡ zap lightning fast energy power|❄️ snowflake cold winter snow|⛄ snowman winter|🌈 rainbow|🌊 ocean wave_water sea|💧 droplet water|🌙 moon night|☂️ umbrella rain
🌱 seedling grow plant start|🌲 evergreen_tree tree|🌳 deciduous_tree tree|🌴 palm_tree tree holiday|🌵 cactus|🍀 four_leaf_clover luck|🍁 maple_leaf autumn|🍂 fallen_leaf autumn|🌸 cherry_blossom flower spring|🌹 rose flower
🌻 sunflower flower|💐 bouquet flowers|🐶 dog puppy|🐱 cat kitten|🐭 mouse|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🦁 lion
🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🐔 chicken|🐧 penguin|🐦 bird|🦅 eagle|🦉 owl night wise|🐝 bee busy
🦋 butterfly|🐢 turtle slow|🐍 snake python|🐙 octopus|🐳 whale docker|🐬 dolphin|🐟 fish|🦄 unicorn magic|🐴 horse|🐘 elephant
🍎 apple fruit|🍊 orange fruit tangerine|🍋 lemon fruit|🍌 banana fruit|🍉 watermelon fruit|🍇 grapes fruit|🍓 strawberry fruit|🍒 cherries fruit|🍑 peach fruit|🍍 pineapple fruit
🥑 avocado|🥕 carrot|🌽 corn|🍞 bread|🧀 cheese|🥚 egg|🍔 hamburger burger food|🍟 fries food|🍕 pizza food lunch|🌭 hotdog food
🌮 taco food|🥗 salad healthy food lunch|🍝 spaghetti pasta food|🍜 ramen noodles food|🍣 sushi food|🍦 icecream|🍩 doughnut donut|🍪 cookie biscuit|🎂 birthday cake|🍰 cake dessert
🍫 chocolate|🍿 popcorn film|☕ coffee tea break hot_drink|🍵 tea green_tea|🥤 cup_with_straw drink|🍺 beer drink|🍻 beers cheers drink|🍷 wine_glass drink|🥂 clinking_glasses cheers celebrate|🍾 champagne celebrate
⚽ soccer football sport|🏀 basketball sport|🏈 american_football sport|🎾 tennis sport|🏐 volleyball sport|🏓 ping_pong table_tennis|🏸 badminton|🥅 goal_net|🏁 checkered_flag finish done race|🚩 triangular_flag flag milestone
🏳️ white_flag|🏴 black_flag|🇪🇺 eu europe flag|🇳🇱 netherlands dutch flag nl|🇬🇧 gb uk britain flag|🇺🇸 us usa america flag|🇩🇪 de germany flag|🇫🇷 fr france flag|🇪🇸 es spain flag|🇮🇹 it italy flag
🇮🇳 india in flag|🇨🇳 cn china flag|🇯🇵 jp japan flag|🇧🇷 br brazil flag|🇨🇦 ca canada flag|🇦🇺 au australia flag
🛒 shopping_cart buy|👨‍🍳 cook chef|👕 shirt clothes|👗 dress clothes fashion|💍 ring jewelry wedding|⛪ church|🗳️ ballot_box vote election|🦷 tooth teeth dentist|🚜 tractor farm|♻️ recycle recycling reuse|🎭 performing_arts theater drama|♟️ chess_pawn chess strategy|🗄️ file_cabinet archive database|🪴 potted_plant plant garden|💼 briefcase business work job|🎟️ ticket event|🧺 basket market laundry|🎓 graduation_cap study graduate school|🕒 clock time hours`;

// What a render is often about, and the emoji for it: found by these too, after the ones that are called so.
const ABOUT = new Map(`garden 🌱 🌻 🥕 🌳|market 🧺 🏪 🛒|club 👥 🎉|meeting 👥 📅 💬|trip 🧳 ✈️ 🗺️|recipe 👨‍🍳 🥗 🍰|cooking 👨‍🍳 🥗|report 📄 📊|sales 📈 💶 🛒|marketing 📣 📈|homework 📚 ✏️|wedding 💍 💐|moving 📦 🚚|finance 💰 📊|legal ⚖️ 📄|contract 📄 🤝|reading 📚 📖|website 🌐 🖥️|roadmap 🗺️ 🎯|strategy ♟️ 🎯|interview 💬 👤|hiring 🤝 💼|onboarding 👋 📋|training 🎓 📚|workshop 🛠️ 👥|customer 👤 🤝|feedback 💬 ⭐|survey 📋 📊|inventory 📦 📋|warehouse 📦 🏭|bakery 🍞 🍰|farm 🚜 🐮 🌽|forest 🌲 🌳|kids 👶|charity ❤️ 🤝|climate 🌍 ☀️|electricity ⚡ 🔋|solar ☀️ 🔋|language 💬 🌍|translation 💬 🌍|festival 🎉 🎵|concert 🎵 🎟️|invitation 🎉|checklist ✅ 📋|timeline 📅 🕒|newsletter 📰 ✉️|sales_pitch 📣 📈|budget 💰 🧾|holiday 🌴 🧳|house 🏠 🔑|repair 🔧 🛠️|cleaning 🧹 🧺|insurance 🛡️ 📄|health ❤️ 🏥|exercise 💪 🏃|nature 🌳 🌻|animals 🐶 🐦|planning 📅 📋|review 🔎 💬|launch 🚀 🎉|press 📰 📣`.split("|").map((x) => { const [word, ...list] = x.split(" "); return [word, list]; }));

export const EMOJI = LIST.split(/[|\n]/).map((x) => { const [ch, name, ...also] = x.trim().split(" "); return { ch, name, also }; });
const COMMON = ["👍", "❤️", "😂", "🎉", "🚀", "✅", "👀", "🙏", "🔥", "💡", "⚠️", "❓"];

// The ones for what is typed after ":", best first; nothing typed: the usual ones.
export function findEmoji(q, n = 8) {
  q = String(q || "").toLowerCase().replace(/[\s-]+(?!\d)/g, "_");
  if (!q) return COMMON.map((c) => EMOJI.find((e) => e.ch === c)).filter(Boolean).slice(0, n);
  const score = (e) => (e.name === q ? 0 : e.also.includes(q) ? 1 : e.name.startsWith(q) ? 2 : e.also.some((w) => w.startsWith(q)) ? 3 : e.name.includes("_" + q) ? 4 : 9);
  const about = [...ABOUT].filter(([w]) => w === q || (q.length > 2 && w.startsWith(q))).flatMap(([, list]) => list);
  const got = EMOJI.map((e, i) => { const k = score(e), at = about.indexOf(e.ch); return k === 9 && at >= 0 ? [5, at, e] : [k, i, e]; }).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n).map(([, , e]) => e);
  return got.length || q.length < 4 || !q.endsWith("s") ? got : findEmoji(q.slice(0, -1), n);      // (meetings, trips)
}
// :name: written out whole.
export const emojiNamed = (name) => EMOJI.find((e) => e.name === name) || EMOJI.find((e) => e.also.includes(name)) || EMOJI.find((e) => e.ch === ABOUT.get(name)?.[0]) || null;
// What was typed or asked for as a render's icon: an emoji as it is, a word as ":" knows it as its emoji ("rocket",
// "chart"); null when it is neither.
export const iconFrom = (v) => oneEmoji(v) || emojiNamed(String(v ?? "").trim().replace(/^:|:$/g, "").toLowerCase().replace(/[\s-]+/g, "_"))?.ch || null;
