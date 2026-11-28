import { CARE_WORDS, type Message } from '../../lib/companion';
import { PATIENT_TZ } from '../../lib/caregiver/config';
export default function ConversationThread({ messages, name, lang }: { messages: Message[]; name: string; lang: 'en' | 'th' }) {
  const groups: { role: Message['role']; messages: Message[] }[] = [];
  messages.forEach(message => {
    const previous = groups.at(-1);
    if (previous?.role === message.role) previous.messages.push(message);
    else groups.push({ role: message.role, messages: [message] });
  });
  const time = (value: string) => new Date(value).toLocaleTimeString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: PATIENT_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return <div className="ai-conversation-thread ai-thread-grouped">{groups.map(group => {
    const first = group.messages[0]; const last = group.messages[group.messages.length - 1];
    return <section className={`ai-turn ${group.role}`} key={first.id}>
      <div className="ai-turn-heading"><span>{group.role === 'assistant' ? CARE_WORDS[lang].nurse : name}</span><time dateTime={first.created_at}>{time(first.created_at)}{time(first.created_at) !== time(last.created_at) && <>–{time(last.created_at)}</>}</time></div>
      {group.messages.map(message => <p key={message.id}>{message.text}</p>)}
    </section>;
  })}</div>;
}
