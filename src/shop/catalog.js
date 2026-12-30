// Everything money can buy. Ids are what the save file holds, so they must never change.
export const FLAVORS_FOR_SALE = [
  { id: 'flavor:bubbletea', flavor: 'bubbletea', name: '珍珠奶茶', price: 150 },
  { id: 'flavor:oreo', flavor: 'oreo', name: 'OREO 棉花糖', price: 180 },
  { id: 'flavor:cheesepotato', flavor: 'cheesepotato', name: '起司薯泥', price: 200 },
  { id: 'flavor:lobster', flavor: 'lobster', name: '龍蝦沙拉', price: 320 },
];

export const SPICES = [
  { id: 'spice:chili', spice: 'chili', name: '辣粉', price: 60 },
  { id: 'spice:pepper', spice: 'pepper', name: '黑胡椒', price: 60 },
  { id: 'spice:sesame', spice: 'sesame', name: '芝麻', price: 60 },
  { id: 'spice:cilantro', spice: 'cilantro', name: '香菜', price: 80 },
];

// What a cake of each flavour sells for; a mixed cake goes by its flavours' shares.
export const CAKE_PRICE = {
  redbean: 15, custard: 15, taro: 15, peanut: 15, radish: 15, chocolate: 15,
  bubbletea: 20, oreo: 20, cheesepotato: 25, lobster: 35,
};

// Equipment that can be given another look. `original` is what it comes with, free and always there.
// `thin` is the narrow stripe of an awning cloth. A `retired` look is no longer for sale, but whoever
// has bought it keeps it. The rest of a finish is explained in finish.js.
const plain = (color, name, price, hex, more) => ({ color, name, price, hex, ...more });
const finish = (color, name, price, kind, tones, more) => ({ color, name, price, kind, tones, hex: tones[0], ...more });
const retired = { retired: true };
const looks = (part, list) => list.map((l) => ({ id: `paint:${part}:${l.color}`, part, ...l }));
export const PAINT_PARTS = [
  { part: 'grill', name: '烤台', original: { hex: '#55575a' }, colors: looks('grill', [
    finish('sunset', '夕陽漸層', 180, 'blend', ['#3b1d6e', '#b3245f', '#e8622a', '#f5b942']),
    finish('aurora', '極光變色', 260, 'flow', ['#12b886', '#1c7ed6', '#7a3bd1', '#d6317f']),
    finish('copper', '鎚紋紅銅', 220, 'dents', ['#f0936a', '#8a3f22'], { metal: 0.85, rough: 0.3, bump: 0.6, size: 0.014, wear: 0 }),
    finish('marble', '黑金大理石', 240, 'marble', ['#0d0e11', '#c9c5bc', '#d9a441'], { rough: 0.12, wear: 0 }),
    finish('beetle', '幻彩金龜', 240, 'shift', ['#0f9a5c', '#1f66c8', '#8d28b8', '#d8951f'], { metal: 0.55, rough: 0.2, bump: 1.2, wear: 0.4 }),
    plain('red', '朱紅', 120, '#a1221a'), plain('blue', '靛藍', 120, '#27508f'),
    plain('green', '墨綠', 120, '#1c5039', retired), plain('cream', '奶油白', 100, '#ecdfc0', retired), plain('mustard', '芥黃', 100, '#d49a22', retired),
  ]) },
  { part: 'pot', name: '麵糊壺', original: { hex: '#6d6c6a' }, colors: looks('pot', [
    finish('peach', '蜜桃漸層', 150, 'blend', ['#e8573f', '#f0956a', '#f6d9b0', '#8fd0c4']),
    finish('galaxy', '閃爍星空', 200, 'stars', ['#0a0f2c', '#1d2a6b', '#5a2a86'], { size: 0.0055, rough: 0.16 }),
    finish('enamel', '灑點琺瑯', 160, 'specks', ['#e9e4d6', '#1d2d55', '#9c2f22'], { size: 0.007 }),
    finish('celadon', '青瓷冰裂', 190, 'cracks', ['#7fb5a0', '#a9d0bb', '#4a4632'], { size: 0.016, rough: 0.1, wear: 0 }),
    finish('pearl', '珍珠幻彩', 210, 'shift', ['#f0d9e2', '#b9a5e6', '#86c9e0', '#e9e3b4'], { metal: 0.35, rough: 0.18, bump: 1, wear: 0.4 }),
    plain('white', '琺瑯白', 80, '#efe9da'), plain('navy', '深海藍', 90, '#213c78'),
    plain('sky', '天空藍', 80, '#5fa3c7', retired), plain('tomato', '番茄紅', 90, '#b0321f', retired), plain('mint', '薄荷綠', 90, '#86c0a0', retired),
  ]) },
  { part: 'rack', name: '餡料盒', original: { hex: '#55565a' }, colors: looks('rack', [
    finish('ocean', '海洋漸層', 160, 'blend', ['#0e2f6b', '#1577a8', '#3fc1b0', '#d8efc0']),
    finish('neon', '霓虹變色', 240, 'flow', ['#d6248a', '#6a35d9', '#1590d6', '#17b890']),
    finish('walnut', '胡桃木紋', 180, 'wood', ['#a36a3a', '#3f2010'], { rough: 0.42, wear: 0 }),
    finish('carbon', '碳纖維', 210, 'weave', ['#0b0c0e', '#4a4e55'], { metal: 0.4, rough: 0.22, bump: 0.5, size: 0.0045, wear: 0 }),
    finish('terrazzo', '水磨石', 190, 'terrazzo', ['#d9d3c5', '#b4553a', '#2f6f6a', '#d7a23c'], { size: 0.012, rough: 0.25, wear: 0 }),
    plain('teal', '湖水綠', 90, '#37837b'), plain('ochre', '薑黃', 90, '#cf962b'),
    plain('brick', '磚紅', 90, '#933a28', retired), plain('haze', '霧藍', 90, '#6f90ae', retired), plain('ivory', '象牙白', 80, '#e6dcc6', retired),
  ]) },
  { part: 'lamp', name: '暖燈', original: { hex: '#b9babb' }, colors: looks('lamp', [
    finish('candy', '糖果漸層', 150, 'blend', ['#f2c230', '#ee6a5b', '#c23b8a', '#4b3bb0']),
    finish('rainbow', '彩虹變色', 240, 'flow', ['#d8322c', '#e0a21a', '#1fa35a', '#2f5fd0']),
    finish('brass', '鎚紋黃銅', 200, 'dents', ['#d9a441', '#7a4a16'], { metal: 0.8, rough: 0.25, bump: 0.45, size: 0.013, wear: 0 }),
    finish('titanium', '燒藍鈦', 220, 'blend', ['#3557c9', '#7a3fb0', '#c0702e', '#cfc2a4'], { metal: 0.8, rough: 0.22, wear: 0 }),
    finish('teak', '柚木紋', 170, 'wood', ['#c08a4a', '#5e3216'], { rough: 0.4, wear: 0 }),
    plain('bottle', '復古綠', 80, '#1d5139'), plain('red', '正紅', 80, '#93201a'),
    plain('black', '消光黑', 80, '#151617', retired), plain('butter', '奶油黃', 90, '#dcb658', retired), plain('pink', '櫻花粉', 90, '#cf8585', retired),
  ]) },
  { part: 'awning', name: '遮雨棚', original: { hex: '#c4232b', thin: '#223f96' }, colors: looks('awning', [
    finish('rainbow', '彩虹漸層', 200, 'blend', ['#e23a34', '#f2b324', '#22b573', '#3f62e0']),
    finish('dusk', '晚霞漸層', 180, 'blend', ['#3a36a8', '#c23a94', '#f0703e', '#f8bd4c']),
    finish('neon', '霓虹變色', 260, 'flow', ['#e02f86', '#7a3ae0', '#1c8fe0', '#18b88a']),
    finish('satin', '幻彩緞面', 240, 'shift', ['#d85fc4', '#5a74f0', '#26c0b4', '#e8c04a'], { satin: true }),
    finish('tartan', '蘇格蘭格紋', 190, 'plaid', ['#a3221f'], { thin: '#173a2c', cream: '#e7dcc0' }),
    plain('green', '青綠', 120, '#24704a', { thin: '#c9992c' }), plain('blue', '藏藍', 120, '#24509a', { thin: '#b5362c' }),
    plain('orange', '柑橘', 110, '#de6b1e', { thin: '#6b3a1c', ...retired }), plain('yellow', '蛋黃', 110, '#e2a81f', { thin: '#8a3a1e', ...retired }), plain('purple', '葡萄紫', 120, '#74417f', { thin: '#c9992c', ...retired }),
  ]) },
];
export const ORIGINAL = 'original';
