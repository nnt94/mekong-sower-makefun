// Mekong Sower — campaign data: 18 sorties, 9 winds, 6 refits.
// Every sortie marks 12 gold paddies, so the campaign holds
// 18 x 12 = 216 target fields, as the title promises.

// Nine named winds. drift is lateral spray drift in field lanes;
// push is how hard the airframe itself gets shoved sideways.
export const WINDS = [
  { name: 'Mirror Calm', drift: 0.00, push: 0.00 },
  { name: 'Palm Breeze', drift: 0.10, push: 0.04 },
  { name: 'Canal Draft', drift: -0.14, push: -0.05 },
  { name: 'Lotus Crosswind', drift: 0.22, push: 0.09 },
  { name: 'Sampan Gusts', drift: -0.26, push: -0.11 },
  { name: 'Karst Rotor', drift: 0.34, push: 0.15 },
  { name: 'Mangrove Shear', drift: -0.38, push: -0.17 },
  { name: 'Storm-Light Squall', drift: 0.46, push: 0.22 },
  { name: 'The Ninth Wind', drift: -0.52, push: -0.26 },
];

// Sky and water palettes by time of day. The delta is flown from first
// gold light to a violet storm-light finale.
export const SKIES = {
  gold:   { top: '#2e6ea8', mid: '#7fb6d9', low: '#f6d9a0', sun: '#fff3c4', hillFar: '#5d84a0', hillNear: '#33566b', water: '#9fd4e8' },
  noon:   { top: '#1f7fc4', mid: '#62b6e6', low: '#d9f2f2', sun: '#ffffff', hillFar: '#6b9db8', hillNear: '#3d6b84', water: '#8fd8ee' },
  jade:   { top: '#2a7d8c', mid: '#6fc2b4', low: '#e8f0c0', sun: '#fff8d0', hillFar: '#55857c', hillNear: '#2f5a52', water: '#93e0d2' },
  amber:  { top: '#3a5f9e', mid: '#c98d5f', low: '#ffd9a3', sun: '#ffe9b0', hillFar: '#6d6a8a', hillNear: '#40456b', water: '#c9c9a8' },
  violet: { top: '#2c2a5e', mid: '#7a5f9e', low: '#f0b28a', sun: '#ffd9a8', hillFar: '#4c4478', hillNear: '#2c2850', water: '#a8a8d8' },
};

// Paddy surface kinds, painted as a patchwork either side of the canal.
export const FIELD_KINDS = [
  { id: 'mirror', base: '#a8d8e8', edge: '#6fae9e' },  // flooded, reflects sky
  { id: 'young',  base: '#7ec850', edge: '#4e9e3e' },  // new rice, bright green
  { id: 'deep',   base: '#3e9e4e', edge: '#2c7a3a' },  // established crop
  { id: 'ripe',   base: '#e8c85a', edge: '#c4a03e' },  // golden, near harvest
  { id: 'lotus',  base: '#5fb8a8', edge: '#3e8e7e' },  // lotus pond
  { id: 'fallow', base: '#b8a878', edge: '#94855c' },  // resting mud
];

// 18 sorties over named delta districts. hazards scales egret flocks
// and palm crowns; light is the sortie clock in seconds.
export const SORTIES = [
  { name: 'An Long Mirror Fields', sky: 'gold',   wind: 0, hazards: 0.5, light: 190 },
  { name: 'Ben Tre Palm Rows',     sky: 'noon',   wind: 1, hazards: 0.7, light: 185 },
  { name: 'Cai Be Sampan Canal',   sky: 'jade',   wind: 2, hazards: 0.8, light: 185 },
  { name: 'Dong Thap Lotus Flats', sky: 'noon',   wind: 1, hazards: 0.9, light: 180 },
  { name: 'Vinh Long Stilt Town',  sky: 'gold',   wind: 3, hazards: 1.0, light: 180 },
  { name: 'Can Tho Karst Gate',    sky: 'jade',   wind: 2, hazards: 1.0, light: 175 },
  { name: 'Soc Trang Egret Roost', sky: 'amber',  wind: 4, hazards: 1.3, light: 175 },
  { name: 'Tra Vinh Mangrove Edge',sky: 'jade',   wind: 3, hazards: 1.1, light: 170 },
  { name: 'Long Xuyen Floodplain', sky: 'noon',   wind: 5, hazards: 1.2, light: 170 },
  { name: 'Chau Doc Buffalo Flats',sky: 'gold',   wind: 4, hazards: 1.2, light: 165 },
  { name: 'Rach Gia Salt Pans',    sky: 'noon',   wind: 6, hazards: 1.3, light: 165 },
  { name: 'My Tho Orchard Bend',   sky: 'jade',   wind: 5, hazards: 1.4, light: 160 },
  { name: 'Sa Dec Flower Fields',  sky: 'amber',  wind: 6, hazards: 1.4, light: 160 },
  { name: 'Ha Tien Limestone Coast',sky: 'noon',  wind: 7, hazards: 1.5, light: 155 },
  { name: 'Bac Lieu Wind Farm',    sky: 'amber',  wind: 7, hazards: 1.6, light: 155 },
  { name: 'Ca Mau Cape Mangroves', sky: 'violet', wind: 6, hazards: 1.7, light: 150 },
  { name: 'Phu Quoc Strait Crossing', sky: 'violet', wind: 8, hazards: 1.8, light: 150 },
  { name: 'The Ninth Wind Finale', sky: 'violet', wind: 8, hazards: 2.0, light: 145 },
];

export const TARGETS_PER_SORTIE = 12;
export const TOTAL_PADDIES = SORTIES.length * TARGETS_PER_SORTIE; // 216

// Six refits, four tiers each. costs[tier] buys the step to tier+1.
export const REFITS = [
  { id: 'tank',   name: 'Hopper Tank',  blurb: '+35% spray capacity',      costs: [120, 260, 480] },
  { id: 'nozzle', name: 'Nozzle Array', blurb: 'fields fill 25% faster',    costs: [110, 240, 450] },
  { id: 'engine', name: 'Engine',       blurb: 'faster cruise and boost',   costs: [100, 220, 420] },
  { id: 'wing',   name: 'Wing Kit',     blurb: 'climb and turn sharper',    costs: [90, 200, 390] },
  { id: 'rudder', name: 'Rudder Trim',  blurb: 'wind pushes you less',      costs: [80, 180, 350] },
  { id: 'bar',    name: 'Spray Bar',    blurb: 'wider spray footprint',     costs: [130, 280, 520] },
];

// Derived flight numbers for a set of refit tiers (0..3 each).
export function flightNumbers(tiers) {
  return {
    tankMax: 100 * Math.pow(1.35, tiers.tank),
    fillRate: 1.15 * Math.pow(1.25, tiers.nozzle),   // coverage per second
    drainRate: 9.5,                                   // tank units per second spraying
    cruise: 46 + tiers.engine * 4,                     // m/s
    boost: 74 + tiers.engine * 6,                      // m/s
    climb: 15 + tiers.wing * 3.5,                      // m/s vertical
    turn: 1.15 + tiers.wing * 0.22,                    // lanes per second
    windResist: Math.pow(0.62, tiers.rudder),
    sprayWidth: 0.62 + tiers.bar * 0.16,               // lanes of tolerance
  };
}
