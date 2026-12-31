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
const COUNT = ['', '一', '兩', '三', '四', '五', '六'];

// `notes` is judge()'s [what, count] list. Returns one line for each.
export const speak = (notes, rnd = Math.random) => notes.map(([what, n]) => {
  const ways = SAID[what];
  return ways[Math.floor(rnd() * ways.length)].replace('{n}', COUNT[n] ?? n);
});
