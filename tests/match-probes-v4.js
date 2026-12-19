// bench-v4 probes: the free-text "markings" field. Each text must give exactly the listed coat tags. Invented text only.
import { pathToFileURL } from "node:url";
const M = await import(pathToFileURL(process.argv[2]).href);
const P = [
 // eye wording inside colours/markings is not the coat
 ["white, blue eyes",["white"]],["white cat with big blue eyes",["white"]],["white, yellow eyes",["white"]],["white, amber/orange eyes",["white"]],["white, eyes are blue",["white"]],["white, one blue eye",["white"]],["black, brown eyes",["black"]],
 ["أبيض، عيون عسلية",["white"]],["أبيض وعيونه ذهبية",["white"]],["أبيض، عينه رمادية",["white"]],["safaid, neeli aankhein",["white"]],
 // things it wears
 ["white, wearing a blue bandana",["white"]],["white with a red bow",["white"]],["white, red ribbon",["white"]],["white, collar is red",["white"]],["white, red and black collar",["white"]],["white, black leather collar",["white"]],["white, pink collar with gold bell",["white"]],["white, brown belt",["white"]],
 ["أبيض، طوق لونه أحمر",["white"]],["أبيض، لابس طوق جلد أسود",["white"]],["أبيض وعليه ربطة حمراء",["white"]],["أبيض، طوقه أحمر",["white"]],["أبيض، قلادة ذهبية",["white"]],["أبيض، الطوق أحمر",["white"]],
 // ordinary words that contain a colour word
 ["أبيض، ضاع من ابني",["white"]],["أبيض، اسمه كريم",["white"]],["أبيض، قرب المستشفى العسكري",["white"]],["أبيض، مبني جديد",["white"]],
 // feminine/plural coat words
 ["قطة حمراء",["orange"]],["قطة حمرا",["orange"]],["مخططة",["tabby"]],["ذهبية",["golden"]],["صفراء",["golden"]],["أصفر",["golden"]],["بنية",["brown"]],["كحلي",["black"]],
 // real coat marks must stay
 ["white with black tail",["black","white"]],["black, white chest and paws",["black","white"]],["أبيض وذيله أسود",["black","white"]],["أسود وصدره أبيض",["black","white"]],["grey, white nose",null]
];
let ok=0; const bad=[];
for(const [t,w] of P){ if(!w) continue; const g=M.colourTags(t); const pass=JSON.stringify(g)===JSON.stringify([...w].sort()); pass?ok++:bad.push(`${t} -> ${JSON.stringify(g)} want ${JSON.stringify(w)}`); }
console.log(`${ok}/${P.filter(x=>x[1]).length}`); console.log(bad.join("\n"));
