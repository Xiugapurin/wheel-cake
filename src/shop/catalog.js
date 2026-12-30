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
