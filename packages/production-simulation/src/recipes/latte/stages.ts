import { recipeStages } from "../recipe-playback.ts";

export const LATTE_STAGES = recipeStages([
  ["place-cup", 2.4],
  ["espresso-shot", 16],
  ["transfer-cup", 2.2],
  ["grasp-pitcher", 2.6],
  ["steam-stretch", 7.8],
  ["steam-whirlpool", 10],
  ["pour-latte", 12],
  ["return-pitcher", 3],
]);
