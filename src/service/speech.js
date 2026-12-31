// What customers say: a few ways to put each thing judge() finds, so that they do not repeat
// themselves. The balloon holds about nine characters a line, `{n}` is a count.
export const SAID = {
  perfect: ['哇！好好吃喔！', '就是這個味道！', '太幸福了吧～', '好吃到想跳舞！', '我明天還要來！'],
  extra: ['哇！多送我{n}個！', '還多{n}個？好棒！', '多{n}個！賺到啦！'],
  thanks: ['老闆最好了！', '最喜歡你了！', '今天超幸運！'],
  missing: ['咦？還有{n}個呢？', '還差{n}個啦～'],
  unmade: ['哇，還沒做完啦！', '等等，還沒好耶！'],
  open: ['有{n}個忘了蓋啦！', '有{n}個開口笑耶！'],
  flavor: ['咦？我點別的耶！', '哎呀，口味拿錯啦！'],
  mixed: ['咦？口味混到了！', '哇，兩種味道耶！'],
  empty: ['咦？餡料去哪了？', '哇，裡面空空的！'],
  little: ['餡再多一點嘛～', '還想要更多餡！'],
  much: ['哇！餡要爆出來了！', '餡多到咬不下啦！'],
  burnt: ['哇！烤焦了啦！', '哎唷，黑漆漆的！'],
  raw: ['哇，裡面還沒熟！', '再烤一下下嘛！'],
  dark: ['哎呀，烤太久囉！', '我愛再淺一點的！'],
  light: ['再烤香一點嘛～', '我愛再焦一點的！'],
};
// What they cry out when a cake hits them, by what it does; `CALLS` is each animal's own voice.
export const OUCH = {
  redbean: ['豆子下雨啦！', '滿頭都是豆！', '頭上長豆豆！'],
  custard: ['滑滑的好癢～', '變奶油臉了！', '舔一口…好甜！'],
  taro: ['黏住拔不掉！', '變芋頭臉啦！', '別拉我的臉～'],
  peanut: ['哈…哈啾！！', '花生粉，哈啾！', '鼻子好癢…啾！'],
  radish: ['好鹹好鹹喔！', '長出頭髮了？', '菜脯滿天飛！'],
  chocolate: ['我融化了嗎？', '長鬍子了啦！', '一直往下流～'],
  bubbletea: ['珍珠在跳舞！', '咚咚咚！好Q！', '頭上在彈珠！'],
  oreo: ['膨…膨起來了！', '棉花糖爆啦！', '臉變好大顆！'],
  cheesepotato: ['它又彈回來！', '起司放開我～', '牽絲牽好長！'],
  lobster: ['夾到我了啦！', '龍蝦快放手！', '有鉗子！鉗子！'],
  mixed: ['我在轉圈圈～', '好多星星喔～', '這什麼口味？'],
  empty: ['叩！空心的？', '裡面沒料啦！', '敲門請按鈴！'],
  burnt: ['咳咳！變黑炭！', '冒煙了，咳咳！', '誰關的燈？咳！'],
  raw: ['噫～黏糊糊！', '還沒烤啦～噫！', '這是麵糊吧！'],
};
// And when they have had enough: what they leave there and then says the rest.
export const BEG = {
  purse: ['錢包給你啦！', '別丟了，我走！', '救命，錢都給你！', '投降！快收下！', '我錯了，拿去！'],
  bag: ['餅也不要了！', '都還你，別丟！', '餅還你，我走！', '不吃了，救命！'],
  both: ['餅也不要了！', '都給你，別丟！', '錢包和餅都給你！', '不吃了，救命！'],
};
export const CALLS = { cat: '喵！', shiba: '汪！', rabbit: '啾！', capybara: '噗…', penguin: '嘎！', pig: '齁！', sheep: '咩～', koala: '嗚…' };
const COUNT = ['', '一', '兩', '三', '四', '五', '六'];

// `notes` is judge()'s [what, count] list. Returns one line for each.
export const speak = (notes, rnd = Math.random) => notes.map(([what, n]) => {
  const ways = SAID[what];
  return ways[Math.floor(rnd() * ways.length)].replace('{n}', COUNT[n] ?? n);
});
export const beg = (what, kind, rnd = Math.random) => { const ways = BEG[what]; return (CALLS[kind] ?? '') + ways[Math.floor(rnd() * ways.length)]; };
export const wail = (what, kind, rnd = Math.random) => (CALLS[kind] ?? '') + OUCH[what][Math.floor(rnd() * OUCH[what].length)];
