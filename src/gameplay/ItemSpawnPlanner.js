const BLOCKED_ROOMS = new Set(['atticaccess', 'blockedattic']);

function normalized(value) {
  return String(value ?? '').replace(/[\s_-]/g, '').toLowerCase();
}

export function isSpawnLocationValid(itemId, location) {
  if (!location || location.reachable === false || location.blocked === true) return false;
  const room = normalized(location.room);
  const locationId = normalized(location.id);
  if (BLOCKED_ROOMS.has(room) || locationId === 'uatticcrates') return false;

  const requiredItem = normalized(location.requiresItem ?? location.requiredItem);
  const door = normalized(location.behindDoor ?? location.doorId);
  if (normalized(itemId) === 'energykey' && (room === 'energy' || requiredItem === 'energykey' || door === 'energydoor')) {
    return false;
  }
  return true;
}

function shuffled(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

export function planItemSpawns({ itemIds, locations, difficulty = 'normal', random = Math.random }) {
  if (!Array.isArray(itemIds) || !Array.isArray(locations)) throw new TypeError('ItemSpawnPlanner requer itens e locais.');
  const available = shuffled(locations, random);
  const placements = [];

  itemIds.forEach((itemId, index) => {
    const validIndexes = available
      .map((location, locationIndex) => (isSpawnLocationValid(itemId, location) ? locationIndex : -1))
      .filter((locationIndex) => locationIndex >= 0);
    if (!validIndexes.length) throw new Error(`Nenhum local acessível disponível para ${itemId}.`);

    const preferEasy = difficulty === 'easy' && index < 2;
    const selectedIndex = preferEasy
      ? validIndexes.find((locationIndex) => available[locationIndex].easy) ?? validIndexes[0]
      : validIndexes[0];
    const [location] = available.splice(selectedIndex, 1);
    placements.push({ itemId, location });
  });

  return placements;
}

export default planItemSpawns;
