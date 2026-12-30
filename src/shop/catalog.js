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

// Equipment that can be repainted. `original` is what it comes with, free and always there.
// `thin` is the narrow stripe of an awning cloth.
const paints = (part, list) => list.map(([color, name, price, hex, thin]) => ({ id: `paint:${part}:${color}`, part, color, name, price, hex, thin }));
export const PAINT_PARTS = [
  { part: 'grill', name: '烤台', original: { hex: '#55575a' }, colors: paints('grill', [
    ['red', '朱紅', 120, '#a1221a'], ['green', '墨綠', 120, '#1c5039'], ['cream', '奶油白', 100, '#ecdfc0'], ['blue', '靛藍', 120, '#27508f'], ['mustard', '芥黃', 100, '#d49a22'],
  ]) },
  { part: 'pot', name: '麵糊壺', original: { hex: '#6d6c6a' }, colors: paints('pot', [
    ['white', '琺瑯白', 80, '#efe9da'], ['sky', '天空藍', 80, '#5fa3c7'], ['tomato', '番茄紅', 90, '#b0321f'], ['mint', '薄荷綠', 90, '#86c0a0'], ['navy', '深海藍', 90, '#213c78'],
  ]) },
  { part: 'rack', name: '餡料盒', original: { hex: '#55565a' }, colors: paints('rack', [
    ['ochre', '薑黃', 90, '#cf962b'], ['teal', '湖水綠', 90, '#37837b'], ['brick', '磚紅', 90, '#933a28'], ['haze', '霧藍', 90, '#6f90ae'], ['ivory', '象牙白', 80, '#e6dcc6'],
  ]) },
  { part: 'lamp', name: '暖燈', original: { hex: '#b9babb' }, colors: paints('lamp', [
    ['bottle', '復古綠', 80, '#1d5139'], ['red', '正紅', 80, '#93201a'], ['black', '消光黑', 80, '#151617'], ['butter', '奶油黃', 90, '#dcb658'], ['pink', '櫻花粉', 90, '#cf8585'],
  ]) },
  { part: 'awning', name: '遮雨棚', original: { hex: '#c4232b', thin: '#223f96' }, colors: paints('awning', [
    ['green', '青綠', 120, '#24704a', '#c9992c'], ['blue', '藏藍', 120, '#24509a', '#b5362c'], ['orange', '柑橘', 110, '#de6b1e', '#6b3a1c'], ['yellow', '蛋黃', 110, '#e2a81f', '#8a3a1e'], ['purple', '葡萄紫', 120, '#74417f', '#c9992c'],
  ]) },
];
export const ORIGINAL = 'original';
