import { COURSE_SCENARIOS } from './guidedCourseRemaining.js';

export type GoalDefinition = {
  id: string; title: string; hint: string; example?: string; hintContext?: { requires: string[]; fallback: string }; criterion: string;
  evidence?: string; fallbackEvidence?: string; after?: string[]; dependsOn?: string[]; reply: string; required?: string[]; prompt: string;
};
export type GuidedScenario = {
  id: string; day: string; peer: string; portrait: string; brief: string; briefEn: string;
  level?: 'A2' | 'B1' | 'B2' | 'C1';
  facts: string; peerFacts: string; outcome: string; goals: GoalDefinition[]; extras: GoalDefinition[];
};

const wait = { id: 'wait', title: 'Попросить друга подождать', hint: 'Можно сказать “Stay there”.', example: "Could you wait there for me?", criterion: 'Ask the friend to stay or wait at the agreed place.', evidence: 'stay|wait|don.t move', reply: "OK, I'll wait here.", required: ['wait|stay'], prompt: 'Shall I wait here?' };
const thanks = { id: 'thanks', title: 'Поблагодарить за помощь', hint: 'Используйте “Thanks” или “Thank you”.', example: "Thanks for your help!", criterion: 'Thank the friend for their help or clarification.', evidence: 'thanks|thank you|thank', reply: 'No problem!', prompt: 'Anything else?' };

const SCENARIOS: GuidedScenario[] = [
  {
    id: 'eli-entrance', day: 'tel-01.d01', peer: 'Eli', portrait: 'media/images/eli-4735cef2.png',
    brief: 'Вы у велопарковки возле концертного зала. Позвоните Эли, выясните, у какого входа он ждёт, и предложите подойти к нему.',
    briefEn: 'You are by the bike racks outside the hall. Call Eli, find out which entrance he is at and offer to come to him.',
    facts: 'Eli is at the ticket desk entrance. There is a big poster next to the ticket desk. Learner is by the bike racks. Eli will wait and learner walks to him.',
    peerFacts: "You are Eli, waiting at the ticket desk entrance of the concert hall, by a big poster. You can wait there or discuss where to meet. You do not know where the caller is.",
    outcome: 'У кассы · вы подойдёте к Эли',
    goals: [
      { id: 'own-place', title: 'Сообщить, где вы находитесь', hint: 'Начните с “I’m by the…”', example: "Hi, Eli! I'm by the bike racks.", criterion: 'State the learner’s own current location in a meaningful way, even if it differs from the suggested situation. Accept being outside the hall, at an entrance, near the bike or cycle racks, at a parking area, or another concrete location. A vague “I’m here” alone is insufficient.', reply: "Okay, thanks for letting me know.", prompt: 'Hi! Where are you?' },
      { id: 'ask-place', title: 'Уточнить, у какого входа ждёт Эли', hint: 'Спросите “Which entrance are you at?”', example: "Which entrance are you at?", criterion: 'Ask where Eli is or which entrance he is at.', reply: "I'm by the ticket desk.", required: ['ticket desk|ticket office|box office'], prompt: "I'm waiting at the hall." },
      { id: 'move', title: 'Предложить подойти к Эли', hint: 'Скажите “I’ll come to you”.', example: "I'll come to you", criterion: 'Clearly offer that the learner will walk to Eli, including “I’m coming”, “I’m on my way”, or a clear acceptance of Eli’s invitation, rather than Eli coming to the learner.', reply: "Great, I'll wait by the ticket desk.", prompt: 'Can you come to me?' },
    ],
    extras: [
      { id: 'landmark', title: 'Уточнить ориентир рядом со входом', hint: 'Спросите “What’s next to it?”', example: "What's next to it?", criterion: 'Ask for a nearby identifying landmark.', reply: "There's a big poster next to the ticket desk.", required: ['poster','ticket desk|ticket office|box office'], prompt: 'Do you need a landmark?' },
      thanks,
    ],
  },
  {
    id: 'max-cafe', day: 'tel-01.d02', peer: 'Max', portrait: 'media/images/max-cf480cce.png',
    brief: 'Вы у запертой боковой двери кафе. Позвоните Максу, уточните другую точку встречи, повторите её и договоритесь, что вы подойдёте туда.',
    briefEn: 'The café side door is locked. Call Max, ask where to meet, repeat the new meeting point and agree to walk there.',
    facts: 'Max is outside by the big café window. The side door is locked. The window is next to a green sign. Max stays outside and the learner walks there.',
    peerFacts: "You are Max at the café. The side door is locked; you are outside by the big café window next to a green sign. You can wait by the window. Find out where the caller is if needed.",
    outcome: 'У большого окна кафе · вы подойдёте к Максу',
    goals: [
      { id: 'ask-place', title: 'Спросить о новом месте встречи', hint: '“Where shall we meet?”', example: "Where shall we meet?", criterion: 'Ask where to meet or where Max is now.', reply: "Let's meet outside by the big café window.", required: ['window','outside'], prompt: 'Hi! The side door won’t open.' },
      { id: 'repeat-place', title: 'Повторить новое место встречи', hint: 'Повторите ориентир, который назвал Макс.', example: "So we're meeting outside by the big café window?", hintContext: { requires: ["\\bwindow\\b"], fallback: "Where exactly shall we meet?" }, criterion: 'Repeat back the café window as the new meeting point, not a guess before it was given.', evidence: 'window', after: ['ask-place'], reply: "Yes, that's right.", prompt: 'Did you get the new meeting point?' },
      { id: 'move', title: 'Договориться, что вы подойдёте', hint: '“I’ll come round.”', example: "I'll come round.", criterion: 'Say the learner will come to Max or walk around to the window, including “I’m coming”, “I’m on my way”, or a clear acceptance of Max’s invitation.', reply: "Great, I'll wait by the window.", prompt: 'Can you come round?' },
    ], extras: [
      { id: 'door', title: 'Объяснить, что боковая дверь закрыта', hint: '“The side door is locked.”', example: "The side door is locked.", criterion: 'Mention the side door is locked or closed.', evidence: 'lock|clos|won.t open|can.t get in', reply: 'Yes, I could not get in either.', prompt: 'Anything else?' },
      { id: 'sign', title: 'Попросить дополнительный ориентир', hint: '“Is there a sign near the window?”', example: "Is there a sign near the window?", criterion: 'Ask for an identifying sign or landmark.', reply: "There's a green sign next to the window.", required: ['green','sign','window'], prompt: 'Do you need a landmark?' },
    ],
  },
  {
    id: 'dan-library', day: 'tel-01.d03', peer: 'Dan', portrait: 'media/images/dan-0845cd3a.png',
    brief: 'Вы у главного входа в библиотеку, но дверь заперта. Дэн ждёт у другого входа. Узнайте, где он, повторите ориентир и предложите подойти к нему.',
    briefEn: 'You are at the locked front entrance of the library. Dan is waiting at a different entrance. Find out where he is, repeat the landmark and offer to come over.',
    facts: 'Dan is by the side entrance near the bus stop. Dan has his bicycle and will wait. Learner is at the locked front entrance and will come to Dan.',
    peerFacts: "You are Dan, by the side entrance of the library near the bus stop with your bicycle. You can wait there. You do not know the caller’s location or whether they are coming.",
    outcome: 'Боковой вход у остановки · вы подойдёте к Дэну',
    goals: [
      { id: 'ask-place', title: 'Уточнить, у какого входа Дэн', hint: '“Are you at the front entrance?” или “Where are you?”', example: "Hi, Dan! Which entrance are you at?", criterion: 'Ask where Dan is or check his location, including confirming the side entrance or bus stop in an elliptical statement like “you by the side entrance” without a question mark. Credit the location check even when the same utterance also says the learner is coming.', fallbackEvidence: '(?:^|[,.!?;]\\s*)\\s*(?:so\\s+)?(?:are\\s+you|you(?:[\'’]re|\\s+are)?)\\s+(?:by|at|near|next\\s+to)\\s+(?:the\\s+)?(?:side\\s+(?:entrance|door)|bus\\s+stop)\\b', reply: "I'm by the side entrance, near the bus stop.", required: ['side entrance|side door','bus stop'], prompt: "Hi! I can't see you." },
      { id: 'confirm', title: 'Повторить вход и ориентир', hint: 'Подтвердите место, которое Дэн назвал.', example: "So you're by the side entrance near the bus stop?", hintContext: { requires: ["side (?:entrance|door)", "bus stop"], fallback: "Which entrance are you at, and what is it near?" }, criterion: 'Repeat both the side entrance and bus stop accurately after Dan has given his location. A single utterance may also check the location and agree to come.', evidence: '(side entrance|side door).*bus stop|bus stop.*(side entrance|side door)', reply: "That's right, next to the bus stop.", prompt: 'Did you get where I am?' },
      { id: 'move', title: 'Согласовать, что вы подойдёте к Дэну', hint: '“Stay there. I’ll come to you.”', example: "Stay there. I'll come to you.", criterion: 'Say the learner will come to Dan or ask Dan to stay while the learner comes. Recognize “I’m coming”, “I’m on my way”, “I’ll be there”, and understandable spelling or grammar mistakes, even when combined with a location check.', reply: "OK, I'll wait by the side entrance.", prompt: 'Can you come to me?' },
    ], extras: [
      { id: 'locked', title: 'Сообщить, что главный вход заперт', hint: '“The front door is locked.”', example: "The front door is locked.", criterion: 'Say that the learner is at the locked front entrance.', evidence: 'lock|clos|won.t open', reply: 'I see. We can use the side entrance.', required: ['side entrance|side door'], prompt: 'Is the front door open?' },
      wait,
    ],
  },
  {
    id: 'leo-train', day: 'tel-02.d02', peer: 'Leo', portrait: 'media/images/leo-14737ebc.png',
    brief: 'Лео едет в поезде и собирается перезвонить позже. Вы работаете до 18:00. Согласуйте время на вечер и договоритесь, что вы позвоните сами.',
    briefEn: 'Leo is on the train and wants to ring later. You work until 6 p.m. Agree on an evening time and arrange to call him yourself.',
    facts: 'Leo caught the train just in time. He initially offers five, but the learner is busy until six. Leo will be free at seven in the evening. Learner should call Leo at seven, not Leo calling learner. No other time is confirmed.',
    peerFacts: "You are Leo, a friend who caught the train just in time. You can only talk briefly on the train. You are available at five and at seven this evening, and can either call or receive a call. Start by offering five if arranging a callback; learn the caller’s availability from them. Treat your schedule as fixed and any plan as tentative until both agree.",
    outcome: '19:00 · вы позвоните Лео',
    goals: [
      { id: 'reject', title: 'Объяснить, что предложенное время неудобно', hint: '“I’ll still be at work at five.”', example: "I'll still be at work at five.", criterion: 'Reject the offered five or explain they are busy/at work until six.', evidence: 'busy|work|can.t|cannot|not free|doesn.t work|finish', reply: "No problem. I'll be home and free at seven.", required: ['seven|7(?::00)?|19:00'], prompt: "I can't talk on the train. Shall I call you at five?" },
      { id: 'time', title: 'Согласовать новое время', hint: 'Предложите время, когда Лео свободен.', example: "Could we talk at seven instead?", criterion: 'Clearly propose seven in the evening or explicitly accept a preceding offer of seven.', evidence: '\\b(seven|7(?::00)?|19:00|yes|sure|okay|ok)\\b', dependsOn: ['reject'], reply: 'Seven works for me.', required: ['seven|7(?::00)?|19:00'], prompt: 'What about seven instead?' },
      { id: 'caller', title: 'Уточнить, что вы сами позвоните', hint: '“Let me call you.”', example: "Let me call you.", criterion: 'The learner explicitly offers to call Leo, not asking Leo to call them.', evidence: 'call|ring|phone', dependsOn: ['time'], reply: "Great, I'll wait for your call at seven.", required: ['wait for your call|you can call me|call me','seven|7(?::00)?|19:00'], prompt: 'Shall I call you, or will you call me?' },
    ], extras: [
      { id: 'train', title: 'Спросить, успел ли Лео на поезд', hint: '“Did you catch the train?”', example: "Did you catch the train?", criterion: 'Ask if Leo caught the train.', evidence: 'train', reply: 'Just in time!', required: ['just in time|made it|caught'], prompt: 'Anything else?' },
      { id: 'availability', title: 'Уточнить, удобно ли сейчас говорить', hint: '“Can you talk now?”', example: "Can you talk now?", criterion: 'Ask if Leo can talk now.', reply: "Only for a minute. I'm on the train.", required: ['train'], prompt: 'Do you need anything before I go?' },
    ],
  },
  {
    id: 'dan-class', day: 'tel-02.d03', peer: 'Dan', portrait: 'media/images/dan-0845cd3a.png',
    brief: 'Ваш с Дэном звонок был запланирован на 19:00, но его занятие затянулось. Вы будете дома после 20:00. У Дэна новый номер, поэтому он должен перезвонить вам.',
    briefEn: 'You planned to speak at seven, but Dan’s class is running late. You will be home after eight. Dan has a new number, so he must ring you.',
    facts: 'Dan’s class now finishes at eight. The old seven o’clock call no longer works. Dan has a new number and must call learner. New time is eight in the evening.',
    peerFacts: "You are Dan; your class now finishes at eight in the evening. A previously planned seven o’clock call is no longer possible. Your phone number changed, so you can call the friend from the new number at eight or ask when works. You do not know when they will be home.",
    outcome: '20:00 · Дэн позвонит вам',
    goals: [
      { id: 'change', title: 'Выяснить, когда закончится занятие', hint: '“What time do you finish?”', example: "What time do you finish?", criterion: 'Ask when Dan or his class finishes or what has changed with the scheduled call.', reply: 'My class now finishes at eight, not seven.', required: ['eight|20:00|8(?::00)?'], prompt: "Sorry, my class is running late." },
      { id: 'time', title: 'Перенести звонок на восемь', hint: '“What about eight instead?”', example: "What about eight instead?", criterion: 'Propose eight in the evening or explicitly accept a preceding offer of eight.', evidence: '\\b(eight|8(?::00)?|20:00|yes|sure|okay|ok)\\b', dependsOn: ['change'], reply: 'Eight works for me.', required: ['eight|20:00|8(?::00)?'], prompt: 'Can we talk at eight instead?' },
      { id: 'caller', title: 'Попросить Дэна перезвонить вам', hint: '“Can you ring me?”', example: "Can you ring me?", criterion: 'Ask Dan to call the learner or explicitly accept Dan calling, because Dan has a new number.', evidence: 'call|ring|phone|yes|okay|ok|great|works', dependsOn: ['time'], reply: "I'll ring you at eight from my new number.", required: ['i.ll (ring|call|phone) you','eight|20:00|8(?::00)?'], prompt: 'Shall I ring you from my new number?' },
    ], extras: [
      { id: 'home', title: 'Сообщить, что в восемь будете дома', hint: '“I’ll be home then.”', example: "I'll be home then.", criterion: 'Tell Dan the learner will be home at the new time.', evidence: 'home', reply: 'Perfect!', prompt: 'Will you be home then?' },
      { id: 'number', title: 'Уточнить, сменился ли номер Дэна', hint: '“Have you got a new number?”', example: "Have you got a new number?", criterion: 'Ask about whether Dan has a new phone number or mention that the learner needs it.', evidence: 'number', reply: "Yes, it's new. I'll call from it.", required: ['new','call'], prompt: 'Anything else?' },
    ],
  },
  {
    "id": "dan-bridge",
    "day": "tel-03.d01",
    "peer": "Dan",
    "portrait": "media/images/dan-0845cd3a.png",
    "brief": "Вы услышали время встречи — шесть часов, но плохо расслышали название места: Дэн говорил тихо, затем связь прервалась. Позвоните Дэну, попросите говорить громче или повторить место медленнее и подтвердите договорённость.",
    "briefEn": "You heard six o’clock but missed the place: Dan’s voice was quiet and then the call dropped. Call Dan, ask him to speak up or repeat the place more slowly, and confirm the meeting.",
    "facts": "Meeting time is six in the evening. Meeting point is the little bridge near the garden. The bridge is by the garden entrance. Learner missed the place and must ask to repeat it. Dan will wait at the little bridge. Learner had difficulty hearing the place: low volume or dropped connection. Dan can speak more clearly and repeat just the place. If asked for another contact, Dan can use fictional number 555 0184.",
    "peerFacts": "You are Dan. The meeting is at six this evening at the little bridge by the garden entrance. Your connection was poor; you can repeat or speak more clearly when asked. You will wait by the bridge. If asked for another contact, your fictional alternate number is 555 0184.",
    "outcome": "18:00 · у маленького моста",
    "goals": [
      {
        "id": "repeat",
        "title": "Попросить говорить громче или повторить место медленнее",
        "hint": "“Could you speak up a little?” / “Could you repeat the place more slowly?”",
        "example": "Could you speak up a little?",
        "criterion": "Request clarification of the missed place, ask the speaker to speak up or slow down, or explicitly ask them to repeat the last word or place. Accept natural descriptions of an audible/fast/unclear message and the clarification request. Do not require a fixed expression.",
        "reply": "The little bridge, near the garden.",
        "required": [
          "bridge",
          "garden"
        ],
        "prompt": "Did you hear where we’re meeting?"
      },
      {
        "id": "place",
        "title": "Повторить правильное место",
        "hint": "Повторите название места, которое услышали.",
        "example": "So we are meeting by the little bridge?",
        "hintContext": { "requires": ["little bridge"], "fallback": "Could you tell me where we are meeting?" },
        "criterion": "Repeat back the little bridge accurately.",
        "evidence": "bridge",
        "after": [
          "repeat"
        ],
        "reply": "Yes, the little bridge.",
        "required": [
          "bridge"
        ],
        "prompt": "Did you get the place this time?"
      },
      {
        "id": "time",
        "title": "Подтвердить встречу в шесть",
        "hint": "“See you at six.”",
        "example": "Six o’clock works for me.",
        "criterion": "Confirm the meeting time is six, including saying “See you at six” or a clear acceptance of a preceding confirmation request for six, without proposing another time.",
        "evidence": "\\b(six|6(?::00)?|18:00|yes|sure|okay|ok)\\b",
        "fallbackEvidence": "^see you at (six|6(?::00)?|18:00)[.!]?$",
        "dependsOn": [
          "repeat"
        ],
        "reply": "Great, see you at six by the bridge.",
        "required": [
          "six|6(?::00)?|18:00",
          "bridge"
        ],
        "prompt": "And six still works for you?"
      }
    ],
    "extras": [
      {
        "id": "hear",
        "title": "Проверить, слышит ли вас Дэн",
        "hint": "“Can you hear me now?”",
        "example": "Can you hear me now?",
        "criterion": "Check whether Dan can hear learner now.",
        "evidence": "hear|connection|signal",
        "reply": "Yes, I can hear you clearly now.",
        "required": [
          "hear"
        ],
        "prompt": "Anything else?"
      },
      {
        "id": "alternate-number",
        "title": "Уточнить альтернативный номер для связи",
        "hint": "“Can I call you on another number?”",
        "example": "Can I call you on another number?",
        "criterion": "Ask Dan for another number or whether he can be reached on an alternative contact.",
        "reply": "Yes, you can reach me on five five five, oh one eight four.",
        "prompt": "Do you need another contact number?"
      }
    ]
  },
  {
    id: 'tom-market', day: 'tel-03.d02', peer: 'Tom', portrait: 'media/images/tom-5a9c12e4.png',
    brief: 'Вы с Томом договорились встретиться у цветочного киоска на рынке, но связь оборвалась. Перезвоните, уточните новое место и попросите Тома дождаться вас.',
    briefEn: 'You and Tom planned to meet by the flower stall, but the call dropped. Ring back, check the new meeting point and ask Tom to wait for you.',
    facts: 'The call was cut off. The flower stall is closed. Tom moved to the east gate of the market; there is a red sign above it. Tom stays at the east gate and learner walks there.',
    peerFacts: "You are Tom. A previous call dropped and the flower stall is closed; you moved to the east gate of the market, under a red sign. You can wait there. Ask where the caller is if relevant.",
    outcome: 'Восточные ворота рынка · вы подойдёте к Тому',
    goals: [
      { id: 'reconnect', title: 'Сообщить об обрыве связи', hint: '“We got cut off.”', example: "We got cut off.", criterion: 'Say the call was disconnected or that the learner is calling back after losing the connection.', evidence: 'cut off|disconnect|dropped|lost|call.{0,8}back|ring.{0,8}back|connection', reply: "Yes, sorry about that.", prompt: "Hi again! Can you hear me now?" },
      { id: 'ask-place', title: 'Уточнить изменившееся место встречи', hint: '“Did you say the flower stall?” или “Where are you now?”', example: "Where are you now?", criterion: 'Ask where Tom is now or confirm whether the old flower-stall meeting point is still valid, including “Did you say the flower stall?” as a request for clarification.', fallbackEvidence: '^did you say (the )?flower stall[?!.]?$', reply: "The flower stall's closed. I'm at the east gate now.", required: ['flower stall','clos','east gate'], prompt: 'The plan has changed.' },
      { id: 'confirm', title: 'Повторить новое место и попросить Тома подождать', hint: 'Назовите новый ориентир и скажите “Stay there, I’ll come to you.”', example: "You're at the east gate? Stay there, I'll come to you.", hintContext: { requires: ["east gate"], fallback: "Where are you now? Could you wait for me?" }, criterion: 'Accurately repeat the east gate and ask Tom to wait or say learner will come to Tom.', evidence: 'east gate.*(wait|stay|come|walk)|(wait|stay|come|walk).*east gate', after: ['ask-place'], reply: "OK, I'll wait at the east gate.", required: ['wait|stay','east gate'], prompt: 'Did you get the new place? Who will come over?' },
    ], extras: [
      { id: 'sign', title: 'Попросить дополнительное описание ворот', hint: '“Is there a sign?”', example: "Is there a sign?", criterion: 'Ask for a landmark or description of the east gate.', reply: "There's a red sign above the east gate.", required: ['red','sign','east gate'], prompt: 'Do you need a landmark?' },
      { id: 'battery', title: 'Предупредить, что телефон разряжается', hint: '“My battery is low.”', example: "My battery is low.", criterion: 'Warn Tom the learner has a low phone battery.', evidence: 'battery|phone.{0,20}(dying|low|charge)', reply: 'No worries, we know where to meet.', prompt: 'Anything else?' },
    ],
  },
  {
    id: 'tom-platform', day: 'tel-03.d03', peer: 'Tom', portrait: 'media/images/tom-5a9c12e4.png',
    brief: 'Ваш поезд в девять часов перевели с четвёртой платформы на пятую. Том ещё у часов на старой платформе. Позвоните, сообщите новый номер, попросите повторить его и согласуйте встречу у часов на пятой платформе.',
    briefEn: 'Your nine o’clock train has moved from platform four to platform five. Tom is still by the clock on the old platform. Call him, tell him the new number, ask him to repeat it and agree to meet by the clock on platform five.',
    facts: 'Train leaves at nine. Platform changed from four to five, never fourteen. Tom starts at the clock on platform four. Learner must tell him about the change; Tom will go to platform five and wait by the clock there.',
    peerFacts: "You are Tom, at the clock on platform four; the train leaves at nine. You have not heard any platform change. You can move to a new platform if the caller tells you the train has changed, and wait by its clock. Clarify a confusing number.",
    outcome: 'Платформа 5 · встреча у часов',
    goals: [
      { id: 'platform', title: 'Сообщить новый номер платформы', hint: '“It’s platform five now.”', example: "It's platform five now.", criterion: 'Clearly say the new platform is five, not four or fourteen.', evidence: 'platform.{0,20}(five|5)\\b|\\b(five|5).{0,20}platform', reply: 'Oh, the platform has changed?', prompt: "Hi! I'm still at platform four. Has something changed?" },
      { id: 'repeat', title: 'Попросить Тома повторить номер', hint: '“Can you say the number back?”', example: "Can you say the number back?", criterion: 'Require Tom to repeat or confirm the new platform number.', evidence: 'repeat|say.{0,16}back|confirm|did you get|right number|what platform', dependsOn: ['platform'], reply: 'Platform five, got it.', required: ['platform (five|5)'], prompt: 'I want to make sure I have the right number.' },
      { id: 'meeting', title: 'Подтвердить встречу у часов на пятой платформе', hint: '“Let’s meet by the clock on platform five.”', example: "Let's meet by the clock on platform five.", criterion: 'Confirm the meeting at the clock on platform five, not on the old platform.', evidence: 'clock.*(platform.{0,20}(five|5)|(five|5).{0,20}platform)|(platform.{0,20}(five|5)|(five|5).{0,20}platform).*clock', after: ['repeat'], reply: "I'll wait by the clock on platform five. See you there!", required: ['clock','platform (five|5)'], prompt: 'Where exactly shall we meet on the new platform?' },
    ], extras: [
      { id: 'time', title: 'Напомнить время отправления поезда', hint: '“The train leaves at nine.”', example: "The train leaves at nine.", criterion: 'Remind Tom the train leaves at nine.', evidence: '\\b(nine|9(?::00)?)\\b', reply: 'Nine, understood.', required: ['nine|9'], prompt: 'Is the departure time the same?' },
      wait,
    ],
  },
  {
    id: 'eli-hotel-name', day: 'tel-04.d01', peer: 'Eli', portrait: 'media/images/eli-4735cef2.png',
    brief: 'Позвоните в отель и уточните бронь на пятницу. Ваша фамилия Moore. Назовите её по буквам и уточните количество букв O, когда Эли переспросит.',
    briefEn: 'Call the hotel about your Friday booking. Your surname is Moore. Spell it and clarify the number of Os when Eli asks.',
    facts: 'Eli works at hotel reception. The booking is for Friday under Moore (M O O R E). Eli asks whether there is one O or two after hearing the spelling. There are two. The learner may ask to have the name read back.',
    peerFacts: "You are Eli at hotel reception. The Friday booking system has a surname Moore, with two Os, but you must identify the caller by their name/spelling before confirming their reservation. If a name sounds unclear, ask whether it has one O or two; read details back when requested.",
    outcome: 'Бронь на пятницу · Moore',
    goals: [
      { id: 'name', title: 'Назвать фамилию Moore', hint: '“The name is Moore.”', example: "The name is Moore.", criterion: 'Give surname Moore (or its exact spelling).', evidence: '\\bmoore\\b|\\bm[\\s.,-]*(?:o[\\s.,-]*o|double[\\s.,-]*o)[\\s.,-]*r[\\s.,-]*e\\b', reply: 'Let me check.', prompt: 'Hello, hotel reception. What name is the booking under?' },
      { id: 'spell', title: 'Продиктовать Moore по буквам', hint: '“M, double O, R, E.”', example: "It's M, double O, R, E.", criterion: 'Explicitly spell M O O R E, or M double O R E. The full word alone is insufficient.', evidence: '\\bm[\\s.,-]*(?:o[\\s.,-]*o|double[\\s.,-]*o)[\\s.,-]*r[\\s.,-]*e\\b', dependsOn: ['name'], reply: 'Thanks.', prompt: 'Could you spell your surname, please?' },
      { id: 'double-o', title: 'Подтвердить, что в фамилии две O', hint: '“Two Os. Double O.”', example: "That's two Os, double O.", criterion: 'After Eli asks, confirm exactly two Os, or double O, or repeat the correct full spelling. Do not accept one O.', evidence: '\\b(?:two|2|double)[\\s.,-]*o(?:s|\\b)|\\bm[\\s.,-]*o[\\s.,-]*o[\\s.,-]*r[\\s.,-]*e\\b', after: ['spell'], reply: "Perfect, I've found your booking for Friday.", required: ['booking','friday'], prompt: 'Sorry, was that one O or two?' },
    ],
    extras: [
      { id: 'read-back', title: 'Попросить прочитать фамилию обратно', hint: '“Could you read the name back to me?”', example: "Could you read the name back to me?", criterion: 'Ask Eli to repeat or read back the recorded name.', evidence: 'repeat|read.{0,25}back|say.{0,25}back', reply: 'Moore. M, O, O, R, E.', required: ['moore'], prompt: 'Would you like to check the spelling?' },
      thanks,
    ],
  },
  {
    id: 'leo-workshop-name', day: 'tel-04.d02', peer: 'Leo', portrait: 'media/images/leo-14737ebc.png',
    brief: 'Вы записались на субботнее занятие под фамилией Bell. Позвоните, продиктуйте фамилию и исправьте Лео, если он услышит P вместо B.',
    briefEn: 'You signed up for the Saturday workshop under the name Bell. Call, spell your surname, and correct Leo if he hears P instead of B.',
    facts: 'Leo handles workshop registration. The learner is on the Saturday list under Bell (B E L L). Leo mishears B as P after the learner spells the name. The workshop starts at ten.',
    peerFacts: "You are Leo at the Saturday workshop registration desk. The list has Bell and the workshop starts at ten. Learn the caller’s name before identifying their booking. If they say Bell or spell B, initially mishear B as P; accept any clear correction and confirm the matching record.",
    outcome: 'Субботнее занятие · Bell в списке',
    goals: [
      { id: 'name', title: 'Назвать фамилию Bell', hint: '“My last name is Bell.”', example: "My last name is Bell.", criterion: 'Give the surname Bell or its exact spelling.', evidence: '\\bbell\\b|\\bb[\\s.,-]*e[\\s.,-]*(?:l[\\s.,-]*l|double[\\s.,-]*l)\\b', reply: 'Let me look.', prompt: 'Hello! What name are you registered under?' },
      { id: 'spell', title: 'Произнести Bell по буквам', hint: '“B, E, double L.”', example: "It's B, E, double L.", criterion: 'Explicitly spell B E L L or B E double L; the whole word alone is insufficient.', evidence: '\\bb[\\s.,-]*e[\\s.,-]*(?:l[\\s.,-]*l|double[\\s.,-]*l)\\b', dependsOn: ['name'], reply: 'Just a moment.', prompt: 'Could you spell that, please?' },
      { id: 'correct-b', title: 'Исправить P на B с помощью слова-примера', hint: '“No, B as in Ben.”', example: "No, B as in Ben.", criterion: 'Correct the initial letter to B by using a word beginning with B as an example, such as Ben or book.', evidence: '\\bb\\s+(?:as\\s+in|for|like)\\s+b\\w+', after: ['spell'], reply: "Bell with a B. Yes, you're on the list.", required: ['bell','list'], prompt: 'Did you say P as in Peter?' },
    ],
    extras: [
      { id: 'time', title: 'Узнать время начала занятия', hint: '“What time does the workshop start?”', example: "What time does the workshop start?", criterion: 'Ask what time the workshop starts.', evidence: 'time|when', reply: 'It starts at ten on Saturday.', required: ['ten|10'], prompt: 'Do you need the start time?' },
      thanks,
    ],
  },
  {
    id: 'tom-appointment-name', day: 'tel-04.d03', peer: 'Tom', portrait: 'media/images/tom-5a9c12e4.png',
    brief: 'Уточните запись на четверг под фамилией Greene. Продиктуйте её по буквам, затем исправьте написание, когда Том пропустит последнюю E.',
    briefEn: 'Check your Thursday appointment under the surname Greene. Spell it, then correct the spelling when Tom misses the final E.',
    facts: 'Tom handles appointments. The learner is booked for Thursday at four under Greene (G R E E N E). Tom initially writes Green after the spelling, without the final E. The learner must clarify the final E.',
    peerFacts: "You are Tom at appointments. The Thursday four o’clock booking is under Greene, with a final E. Identify the caller before confirming. You may initially hear Green; accept a correction or ask how to spell it.",
    outcome: 'Запись на четверг · Greene',
    goals: [
      { id: 'name', title: 'Назвать фамилию Greene', hint: '“My last name is Greene.”', example: "My last name is Greene.", criterion: 'Give surname Greene or Green (homophones), or its exact spelling.', evidence: '\\bgreene?\\b|\\bg[\\s.,-]*r[\\s.,-]*(?:e[\\s.,-]*e|double[\\s.,-]*e)[\\s.,-]*n[\\s.,-]*e\\b', reply: 'Let me check the schedule.', prompt: 'Hello! What is your last name?' },
      { id: 'spell', title: 'Продиктовать Greene по буквам', hint: '“G, R, double E, N, E.”', example: "It's G, R, double E, N, E.", criterion: 'Explicitly spell G R E E N E, including the final E. The whole word alone is insufficient.', evidence: '\\bg[\\s.,-]*r[\\s.,-]*(?:e[\\s.,-]*e|double[\\s.,-]*e)[\\s.,-]*n[\\s.,-]*e\\b', dependsOn: ['name'], reply: 'Thanks.', prompt: 'Could you spell your last name?' },
      { id: 'final-e', title: 'Уточнить, что в конце есть E', hint: '“There’s an E at the end.”', example: "There's an E at the end.", criterion: 'Explicitly correct the omission of the final E, or repeat the correct full spelling.', evidence: '\\be\\b.{0,28}\\b(?:end|last|final)\\b|\\b(?:end|last|final)\\b.{0,28}\\be\\b|\\bwith\\s+(?:an?\\s+)?e\\b|\\bg[\\s.,-]*r[\\s.,-]*(?:e[\\s.,-]*e|double[\\s.,-]*e)[\\s.,-]*n[\\s.,-]*e\\b', after: ['spell'], reply: "Greene with an E. I've found your Thursday appointment.", required: ['green','e','thursday'], prompt: 'So that is Green, ending in N?' },
    ],
    extras: [
      { id: 'time', title: 'Уточнить время записи', hint: '“What time is my appointment?”', example: "What time is my appointment?", criterion: 'Ask for the appointment time.', evidence: 'time|when', reply: 'Thursday at four.', required: ['four|4'], prompt: 'Would you like to check the time?' },
      thanks,
    ],
  },
];

export const GUIDED_SCENARIOS = [...SCENARIOS, ...COURSE_SCENARIOS].map(scenario => ({
  ...scenario, extras: scenario.extras.map(goal => ({ ...goal, id: `${scenario.id}-${goal.id}` })),
}));

export function getGuidedScenario(id: string): GuidedScenario | undefined {
  return GUIDED_SCENARIOS.find(scenario => scenario.id === id);
}
