// One shared ladder definition for browser and authoritative game service.
export const MAX_LEVEL=60;
export const BEGINNER_MAX_LEVEL=12;
export const validLevel=level=>Number.isInteger(level)&&level>=1&&level<=MAX_LEVEL;
export const difficultyPoints=level=>level*100;

// Nominal in-game opponent weight, not a measured human or FIDE rating.
// Beyond the limited-strength engine's supported range, increase slowly with
// the search budget instead of awarding inflated Elo for the label alone.
export const opponentRating=level=>level<=31?difficultyPoints(level):3100+12*(level-31);
