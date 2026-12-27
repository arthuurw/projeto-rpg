/** In the world, players are told apart from the other things in sight by the first letter of their id. */
export function playerIdOf(characterId: string): string {
  return `p${characterId}`;
}

export function characterIdOf(playerId: string): string {
  return playerId.slice(1);
}
