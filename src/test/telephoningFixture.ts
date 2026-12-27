import { Day } from '@/content/schema';

const media = (filename: string) => ({ src: `media/fixture/${filename}`, license: { type: 'original' } });
const person = (name: string) => ({ name, portrait: media(`${name}.png`) });
const jo = person('Jo');
const eli = person('Eli');

export function telephoningFixture(id = 'tel-01.d01') {
  const dialogue = [
    { en: "Hi, Eli. It's Jo. Are you at the hall?", ru: 'Привет, Эли. Это Джо. Ты в зале?', speaker: jo, spokenAlternatives: ["Hi Eli, it's Joe. Are you at the hall?"] },
    { en: "Hi, Jo. Yes, I'm by the bikes.", ru: 'Привет, Джо. Да, я у велосипедов.', speaker: eli, spokenAlternatives: ["Hi Joe. Yes, I'm by the bikes."] },
    { en: "I'm at the ticket desk.", ru: 'Я у кассы.', speaker: jo },
    { en: "The ticket desk? OK, I'll come to you.", ru: 'У кассы? Хорошо, я подойду.', speaker: eli },
    { en: 'Great. See you soon.', ru: 'Отлично. До встречи.', speaker: jo },
  ];
  return Day.parse({
    id, title: { en: 'Call fixture' }, estimatedMinutes: 5, tags: [], level: 'A2',
    sections: [
      { id: `${id}.dialogue`, type: 'reading', title: { en: 'Call' }, glossary: [],
        blocks: dialogue.map((line, i) => ({ ...line, id: `${id}.line.${i}`, audio: media(`line-${i}.mp3`) })),
        roleCall: { required: true, callerPrompt: media('caller-wait.mp3'), receiverPrompt: media('receiver-wait.mp3'), callback: media('callback.mp3'), ring: media('ring.wav'), dial: media('dial.wav'), contacts: [person('Ben'), eli] },
      },
      { id: `${id}.practice`, type: 'practice', title: { en: 'Practice' }, exercises: [
        { id: `${id}.choice`, type: 'choice', prompt: 'Choose a word.', options: ['Hello', 'Thanks'], correctIndex: 0, instruction: { en: 'Choose' }, tags: [] },
      ] },
    ],
  });
}
